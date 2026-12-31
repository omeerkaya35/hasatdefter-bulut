  // Tedarik kaydı: tek ürün ve parti alımı, düzeltme, silme, ortak nakliye payı ve parti bilgisi.

  // Yarım kalan değişikliği çağıran geri alır; stok işlevleri sorun yoksa boş metin, varsa gerekçe döner.
  const STEP_TOLERANCE = 0.000001;
  const fitsStep = (qty, step) => Math.abs(qty / step - Math.round(qty / step)) <= STEP_TOLERANCE;
  const costBasisChanged = (a, b) => Number(a.qty) !== Number(b.qty) || Number(a.goodsCost) !== Number(b.goodsCost) ||
    Number(a.shipCost || 0) !== Number(b.shipCost || 0) || Number(a.pkgCost || 0) !== Number(b.pkgCost || 0);
  const replaceProcurement = (book, record) => { book.procurements[book.procurements.findIndex(item => item.id === record.id)] = record; };

  function procurementBatchCode(state, record, definition) {
    if (definition.legacy) return HasatLogic.getProcurementBatchCode(state.procurements, record.product, record.procurementDate);
    const prefix = definition.batchPrefix || 'PRD';
    const max = procurementList(state).filter(item => item && (item.productId === definition.id ||
      (!item.productId && productCatalogEntry(state, item.product, { includeArchived: true })?.id === definition.id))).reduce((value, item) => {
      const code = String(item.batchCode || ''), digits = code.startsWith(prefix) ? Number(code.slice(prefix.length)) : 0;
      return Number.isFinite(digits) ? Math.max(value, digits) : value;
    }, 0);
    return prefix + String(max + 1).padStart(2, '0');
  }

  function newProcurementId(book, now) {
    const base = 'p_' + now.getTime(), used = new Set(procurementList(book).map(record => String(record && record.id || '')));
    const taken = id => used.has(id) || (book.stock || []).some(batch => String(batch && batch.procurementId || '') === id || String(batch && batch.id || '') === 'stock_' + id);
    let id = base, suffix = 0;
    while (taken(id)) id = base + '_' + (suffix += 1);
    return id;
  }

  // Her tedarik tek bir FIFO partisi oluşturur; miktar ve maliyet stok birimine bir kez çevrilir.
  function addProcurementStock(book, record, now) {
    const batchId = 'stock_' + record.id, definition = procurementProduct(book, record), qty = positive(record.qty);
    if ((book.stock || []).some(item => item.id === batchId)) return 'Bu tedarik kaydının stok parti kimliği zaten mevcut. Olası çift kayıt nedeniyle işlem durduruldu.';
    if (!definition) return 'Tedarik ürününün katalog tanımı bulunamadı.';
    if (qty <= 0) return 'Tedarik miktarı sıfırdan büyük olmalıdır.';
    const stockQty = HasatProductCatalog.toStockQuantity(definition, qty, 'purchase');
    if (stockQty <= 0) return 'Tedarik miktarı stok birimine çevrilemedi.';
    record.productId = definition.id;
    record.purchaseUnitSnapshot = definition.purchaseUnit;
    record.purchaseToStockFactorSnapshot = Number(definition.purchaseToStockFactor) || 1;
    record.stockUnitSnapshot = definition.stockUnit;
    record.stockQtyAdded = stockQty;
    record.procurementDate = record.procurementDate || HasatLogic.toLocalDateKey(now);
    record.batchCode = record.batchCode || procurementBatchCode(book, record, definition);
    record.batchName = String(record.batchName || '').trim() || (record.supplier || 'Üretici') + ' · ' + record.procurementDate;
    book.stock.push({
      id: batchId, productId: definition.id, name: record.batchCode + ' · ' + record.batchName, category: record.product, unit: definition.stockUnit,
      qty: stockQty, cost: Number((procurementTotal(record) / stockQty).toFixed(4)), procurementId: record.id, batchCode: record.batchCode, batchName: record.batchName,
      supplier: record.supplier || 'Üretici', procurementDate: record.procurementDate, createdAt: record.procurementDate
    });
    record.stockBatchId = batchId;
    return '';
  }

  function removeProcurementStock(book, record) {
    const batch = findProcurementStockBatch(book, record);
    if (!batch || (batch.procurementId && batch.procurementId !== record.id)) {
      return 'Bu tedarik kaydının stok partisi kimliği doğrulanamadı. Stok güvenliği için silme engellendi; mevcut kayıt korundu.';
    }
    const consumed = Math.max(0, positive(stockQtyOf(record)) - positive(batch.qty));
    if (consumed > STEP_TOLERANCE) return 'Bu tedarik partisinden ' + num(consumed) + ' stok birimi tüketilmiş. Geçmiş satışların stok izi korunacağı için tedarik kaydı silinemez.';
    book.stock = book.stock.filter(item => item.id !== batch.id);
    return '';
  }

  function reviseProcurementStock(book, oldRecord, record) {
    const batch = findProcurementStockBatch(book, oldRecord), oldDefinition = procurementProduct(book, oldRecord), definition = procurementProduct(book, record);
    if (!oldDefinition || !definition || oldDefinition.id !== definition.id) return 'Mevcut tedarik kaydının ürün kimliği değiştirilemez. Başka ürün için yeni tedarik kaydı açın.';
    if (!batch) return costBasisChanged(oldRecord, record) ? 'Bu eski tedarik kaydının stok partisi kesin olarak belirlenemiyor. Miktar veya maliyet değişikliği engellendi; stok ve kayıt korunuyor.' : '';
    if (batch.procurementId && batch.procurementId !== oldRecord.id) return 'Tedarik kaydı ile stok partisi farklı kimliklere bağlı. Değişiklik güvenlik nedeniyle engellendi.';

    const oldFactor = Number(oldRecord.purchaseToStockFactorSnapshot) || Number(oldDefinition.purchaseToStockFactor) || 1, factor = Number(definition.purchaseToStockFactor) || 1;
    const added = positive(Number(oldRecord.stockQtyAdded) || HasatProductCatalog.toStockQuantity(oldDefinition, Number(oldRecord.qty) || 0, 'purchase')), remaining = positive(batch.qty);
    if (remaining > added + 0.001) return 'Stok partisi kalan miktarı başlangıç miktarını aşıyor. Önce stok mutabakatı yapılmalı; tedarik düzenlemesi durduruldu.';
    const consumed = Math.max(0, added - remaining);
    const locked = costBasisChanged(oldRecord, record) || Math.abs(oldFactor - factor) > 0.0000001 ||
      String(oldRecord.purchaseUnitSnapshot || oldDefinition.purchaseUnit) !== String(definition.purchaseUnit) ||
      String(oldRecord.procurementDate || '') !== String(record.procurementDate || '');
    if (consumed > STEP_TOLERANCE && locked) {
      return 'Bu tedarik partisinden satış veya çıkış yapılmış. Geçmiş satış maliyetlerini değiştirmemek için miktar, maliyet, birim dönüşümü ve tedarik tarihi kilitlendi; yalnızca açıklama ve ödeme bilgileri düzenlenebilir. Miktar, tarih, alış bedeli, nakliye ve ambalajı, partinin satırındaki “Partiyi düzelt” düğmesinden düzeltebilirsiniz.';
    }
    const stockQty = HasatProductCatalog.toStockQuantity(definition, positive(record.qty), 'purchase');
    if (stockQty <= 0 || stockQty + STEP_TOLERANCE < consumed) return 'Yeni tedarik miktarı, bu partiden daha önce tüketilmiş stok miktarından düşük olamaz.';

    record.productId = definition.id;
    record.purchaseUnitSnapshot = definition.purchaseUnit;
    record.purchaseToStockFactorSnapshot = factor;
    record.stockUnitSnapshot = definition.stockUnit;
    record.procurementDate = record.procurementDate || oldRecord.procurementDate || '';
    record.batchCode = oldRecord.batchCode || procurementBatchCode(book, record, definition);
    record.batchName = String(record.batchName || oldRecord.batchName || '').trim() || (record.supplier || 'Üretici') + (record.procurementDate ? ' · ' + record.procurementDate : '');
    record.stockBatchId = batch.id;
    record.stockQtyAdded = stockQty;
    Object.assign(batch, {
      qty: Number((stockQty - consumed).toFixed(3)), cost: Number((procurementTotal(record) / stockQty).toFixed(4)), productId: definition.id, unit: definition.stockUnit,
      // Adı değişen ürün partinin ilk etiketini korur; bağlantı kalıcı ürün kimliğiyledir.
      name: oldRecord.product === record.product ? record.batchCode + ' · ' + record.batchName : batch.name,
      batchCode: record.batchCode, batchName: record.batchName, supplier: record.supplier || 'Üretici', procurementDate: record.procurementDate, createdAt: record.procurementDate
    });
    return '';
  }

  // ---- Partinin ortak nakliyesi ----

  function shipmentRecords(state, shipmentId) {
    return shipmentId ? procurementList(state).filter(record => record.shipmentId === shipmentId) : [];
  }

  // Ortak nakliye yalnızca birden çok ürünlü ve payları elle girilmemiş partide otomatik bölünür.
  function hasSharedFreight(state, record) {
    const records = shipmentRecords(state, record && record.shipmentId);
    return records.length > 1 && !records.some(item => item.shipmentFreightManual);
  }

  const sumOf = (records, read) => cents(records.reduce((total, record) => total + read(record), 0));
  const freightTotalOf = records => ({ freight: sumOf(records, freightOf), handling: sumOf(records, handlingOf) });

  // Miktar değişince veya partiden ürün silinince toplam nakliye korunur, paylar yeniden dağıtılır.
  // Satışı yapılmış ürünün payı kilitlidir; kalan nakliye diğer ürünlere ağırlıkla bölünür.
  function rebalanceShipmentFreight(book, total, records) {
    const locked = records.filter(record => isProcurementUsed(book, record)), open = records.filter(record => !locked.includes(record));
    const left = (amount, read) => cents(amount - locked.reduce((sum, record) => sum + read(record), 0));
    const weights = open.map(record => procurementWeightKg(book, record)), freight = left(total.freight, freightOf), handling = left(total.handling, handlingOf);
    if (!open.length || weights.some(weight => !(weight > 0))) return freight + handling <= 0.005;
    const freightShares = HasatLogic.allocateByWeight(freight, weights), handlingShares = HasatLogic.allocateByWeight(handling, weights);
    for (let i = 0; i < open.length; i++) {
      const updated = withFreight(open[i], freightShares[i], handlingShares[i]);
      if (Number(open[i].shipCost) === updated.shipCost && handlingOf(open[i]) === handlingOf(updated)) continue;
      if (reviseProcurementStock(book, open[i], updated)) return false;
      replaceProcurement(book, updated);
    }
    return true;
  }

  // ---- Tek ürün ----

  function readProcurementForm(book, input, oldRecord) {
    const definition = productCatalogEntry(book, input.product, { includeArchived: true });
    if (!definition || (!definition.active && !input.editingId)) return refuse('Yeni tedarik için aktif ürün seçilmelidir.');
    const text = key => String(input[key] || '').trim(), amount = key => text(key) ? Number(text(key)) : 0;
    // Formda yalnız nakliye görünür; kaydın hamaliye payı korunur.
    const qty = Number(text('qty')), goodsCost = Number(text('goodsCost')), handling = handlingOf(oldRecord), note = text('note');
    const shipCost = withFreight({}, amount('shipCost'), handling).shipCost, pkgCost = amount('pkgCost'), paid = amount('paid'), overpaid = amount('overpaid');
    const extraStatus = ['Karar bekliyor', 'Geri istenmeyecek'].find(value => value === input.extraChoice) || '';
    const advance = extraStatus && overpaid >= 0 ? 0 : overpaid; // Geçersiz tutar aşağıdaki denetimde yakalanır.
    const valid = (value, least = 0) => Number.isFinite(value) && value >= least;
    if (!text('qty') || !Number.isFinite(qty) || qty <= 0 || !fitsStep(qty, Number(definition.quantityStep) || 1)) return refuse('Tedarik miktarı ürün tanımındaki alış miktar adımına uygun olmalıdır.', 'qty');
    if (!text('goodsCost') || !valid(goodsCost)) return refuse('Ham ürün bedeli sıfır veya pozitif, geçerli bir tutar olmalıdır.', 'goodsCost');
    if (!valid(shipCost, handling) || !valid(pkgCost) || !valid(paid) || !valid(advance)) return refuse('Nakliye, ambalaj, üretici ödemesi ve avans alanları sıfır veya pozitif, geçerli tutarlar olmalıdır.');
    if (advance > 0 && !note) return refuse('Fazla ödeme / avans kaydı için açıklama girilmelidir.', 'note');
    if (paid > goodsCost + 0.005) return refuse('Üreticiye yapılan ödeme ham ürün bedelini aşamaz. Nakliye ve ambalaj giderleri ayrı izlenir.');
    return { ok: true, definition, supplier: text('supplier') || 'Üretici', qty, goodsCost, shipCost, pkgCost, paid, paidTyped: text('paid') !== '', overpaid, extraStatus, advance, note };
  }

  function supplierAdvanceProblem(book, oldRecord, next) {
    if (!oldRecord) return '';
    const used = getSupplierAdvanceUsed(book, oldRecord), applied = getSupplierAdvanceApplied(oldRecord), moved = name => supplierNameKey(name) !== supplierNameKey(next.supplier);
    if ((getSupplierAdvance(book, oldRecord) > 0.005 || used > 0.005) && moved(oldRecord.supplierAdvanceRecipient || oldRecord.supplier)) return 'Bu tedarikçinin avansından sonraki alımlarda mahsup yapılmış. Avans kaynağının tedarikçisi değiştirilemez.';
    if (next.advance + 0.005 < used) return 'Bu avansın bir kısmı sonraki alımlarda kullanılmış. Avans tutarı kullanılan toplamın altına indirilemez.';
    if (next.paid + applied > next.goodsCost + 0.005) return 'Üreticiye nakit ödeme ile mahsup edilen eski avansın toplamı ham ürün bedelini aşamaz.';
    if (applied > 0.005 && moved(oldRecord.supplier)) return 'Bu alımda daha önce mahsup edilmiş avans var. Tedarikçi değiştirilemez.';
    return '';
  }

  // Yeni alım veya kayıtlı alımın düzeltmesi. input alanları formdaki metinlerdir.
  function recordProcurement(state, input) {
    return change(state, book => {
      const list = book.procurements = Array.isArray(book.procurements) ? book.procurements : [];
      const oldRecord = input.editingId ? findProcurement(book, input.editingId) || null : null, next = readProcurementForm(book, input, oldRecord);
      if (!next.ok) return next;
      const problem = supplierAdvanceProblem(book, oldRecord, next);
      if (problem) return refuse(problem);

      const { supplier, qty, goodsCost, paid, advance, overpaid, extraStatus, note } = next;
      const applications = oldRecord ? advanceApplicationsOf(oldRecord) : buildSupplierAdvanceApplications(book, supplier, Math.max(0, goodsCost - paid), input.now);
      const record = {
        ...oldRecord, id: oldRecord ? oldRecord.id : newProcurementId(book, input.now), supplier, product: input.product, productId: next.definition.id,
        qty, goodsCost, shipCost: next.shipCost, pkgCost: next.pkgCost, dueDate: input.dueDate || '',
        procurementDate: input.date || (oldRecord ? oldRecord.procurementDate || '' : HasatLogic.toLocalDateKey(input.now)),
        batchName: String(input.batchName || '').trim() || (oldRecord && oldRecord.batchName) || ''
      };
      // Eski kayıttaki genel ödeme üretici ödemesi sayılmaz; yazılan her tutar (0 dahil) kullanıcının yanıtıdır.
      if (!oldRecord || hasSupplierPayment(oldRecord) || next.paidTyped) record.supplierPaidAmount = paid;
      record.supplierAdvanceAmount = cents(advance);
      record.supplierAdvanceRecipient = advance > 0 ? supplier : '';
      record.supplierAdvanceNote = advance > 0 ? note : '';
      record.supplierAdvanceConfirmed = advance > 0;
      ['supplierExtraAmount', 'supplierExtraStatus', 'supplierExtraNote'].forEach(key => { delete record[key]; });
      if (extraStatus && overpaid > 0) Object.assign(record, { supplierExtraAmount: cents(overpaid), supplierExtraStatus: extraStatus, supplierExtraNote: note });
      record.supplierAdvanceApplications = applications;
      record.supplierAdvanceAppliedAmount = cents(appliedTotal(applications));

      const shared = !!oldRecord && hasSharedFreight(book, oldRecord), redistribute = shared && Number(oldRecord.qty) !== qty;
      const total = shared ? freightTotalOf(shipmentRecords(book, oldRecord.shipmentId)) : null;
      if (shared) record.shipCost = Number(oldRecord.shipCost) || 0;
      if (redistribute && Number(oldRecord.shipmentWeightKg) > 0) record.shipmentWeightKg = Number((oldRecord.shipmentWeightKg * qty / Number(oldRecord.qty)).toFixed(3));
      const stockProblem = oldRecord ? reviseProcurementStock(book, oldRecord, record) : addProcurementStock(book, record, input.now);
      if (stockProblem) return refuse(stockProblem);
      if (oldRecord) replaceProcurement(book, record); else list.unshift(record);
      if (redistribute && !rebalanceShipmentFreight(book, total, shipmentRecords(book, record.shipmentId))) return refuse('Ortak nakliye yeniden paylaştırılamadı; kayıt değiştirilmedi.');
      return done(redistribute ? 'Tedarik kaydı güncellendi; partinin nakliye payları yeniden hesaplandı.' : oldRecord ? 'Tedarik kaydı güncellendi; stok partisi düzeltildi.' : 'Tedarik kaydedildi; ayrı bir stok partisi oluşturuldu.');
    });
  }

  // ---- Parti alımı: birden çok ürün tek nakliyeyle gelir, her ürün kendi kaydını ve stok partisini alır ----

  function shipmentLineIsEmpty(line) {
    return ['qty', 'goodsCost', 'unitPrice', 'pkgCost', 'paid', 'weightKg'].every(key => String(line[key]).trim() === '');
  }

  // Boş satırlar atlanır; ortak nakliye ve hamaliye ağırlığa göre paylaştırılıp shipCost alanına yazılır.
  function shipmentRows(state, { lines, freight, handling }) {
    const rows = lines.filter(line => !shipmentLineIsEmpty(line)).map(line => {
      const definition = productCatalogEntry(state, line.product), qty = Number(line.qty) || 0;
      return { line, definition, qty, goodsCost: Number(line.goodsCost) || 0, pkgCost: Number(line.pkgCost) || 0, weightKg: purchaseWeightKg(definition, qty, line.weightKg) };
    });
    const split = amount => HasatLogic.allocateByWeight(Number(amount) || 0, rows.map(row => row.weightKg));
    const freightShares = split(freight), handlingShares = split(handling);
    return rows.map((row, i) => {
      const shares = withFreight({}, freightShares[i], handlingShares[i]), total = cents(row.goodsCost + row.pkgCost + shares.shipCost);
      const stockQty = row.definition && row.qty > 0 ? HasatProductCatalog.toStockQuantity(row.definition, row.qty, 'purchase') : 0;
      return { ...row, ...shares, total, stockQty, unitCost: stockQty > 0 ? total / stockQty : 0 };
    });
  }

  function shipmentRowProblem(row, sharedCost) {
    const { line, definition } = row, step = definition ? Number(definition.quantityStep) || 1 : 1;
    if (!definition || !definition.active) return 'etkin bir ürün seçin.';
    if (!(row.qty > 0) || !fitsStep(row.qty, step)) return 'miktar ' + num(step, 3) + ' ' + definition.purchaseUnit + ' adımlarına uygun ve sıfırdan büyük olmalıdır.';
    if (String(line.goodsCost).trim() === '') return 'ürün bedelini veya alış fiyatını girin.';
    if (['goodsCost', 'pkgCost', 'paid'].some(key => { const value = Number(line[key]); return !Number.isFinite(value) || value < 0; })) return 'tutarlar sıfır veya pozitif olmalıdır.';
    if (Number(line.paid) > row.goodsCost + 0.005) return 'üreticiye ödenen, ürün bedelini aşamaz. Fazla ödeme (avans) için “Tek ürün” formunu kullanın.';
    if (sharedCost > 0 && !(row.weightKg > 0)) return 'nakliye ve hamaliyenin paylaştırılması için toplam ağırlığı kg olarak girin.';
    return '';
  }

  function recordShipment(state, input) {
    return change(state, book => {
      const typed = value => { const text = String(value).trim(); return text ? Number(text) : 0; }, freight = typed(input.freight), handling = typed(input.handling);
      const rows = shipmentRows(book, input), bad = value => !Number.isFinite(value) || value < 0;
      if (!rows.length) return refuse('En az bir ürünün miktarını ve bedelini girin.');
      if (bad(freight)) return refuse('Toplam nakliye sıfır veya pozitif bir tutar olmalıdır.');
      if (bad(handling)) return refuse('Nakliye hamaliyesi sıfır veya pozitif bir tutar olmalıdır.');
      for (const row of rows) {
        const problem = shipmentRowProblem(row, freight + handling);
        if (problem) return refuse(row.line.product + ': ' + problem);
      }
      const shipmentName = String(input.name || '').trim(), shipmentId = 'ship_' + newProcurementId(book, input.now);
      book.procurements = Array.isArray(book.procurements) ? book.procurements : [];
      for (const row of rows) {
        const supplier = row.line.supplier.trim() || 'Üretici', supplierPaidAmount = Number(row.line.paid) || 0;
        // Her kayıt sıradakinden önce eklenir; böylece eski avans iki ürüne birden mahsup edilmez.
        const applications = buildSupplierAdvanceApplications(book, supplier, Math.max(0, row.goodsCost - supplierPaidAmount), input.now);
        const record = {
          id: newProcurementId(book, input.now), supplier, product: row.definition.name, productId: row.definition.id,
          qty: row.qty, goodsCost: row.goodsCost, shipCost: row.shipCost, pkgCost: row.pkgCost,
          dueDate: input.dueDate || '', procurementDate: input.date || HasatLogic.toLocalDateKey(input.now), batchName: shipmentName,
          shipmentId, shipmentName, supplierPaidAmount,
          supplierAdvanceAmount: 0, supplierAdvanceRecipient: '', supplierAdvanceNote: '', supplierAdvanceConfirmed: false,
          supplierAdvanceApplications: applications, supplierAdvanceAppliedAmount: cents(appliedTotal(applications))
        };
        if (row.handlingCost > 0) record.handlingCost = row.handlingCost;
        if (needsManualWeight(row.definition)) record.shipmentWeightKg = row.weightKg;
        const problem = addProcurementStock(book, record, input.now);
        if (problem) return refuse(problem);
        book.procurements.unshift(record);
      }
      return done('Parti kaydedildi: ' + rows.length + ' ürün, nakliye payları dahil birim maliyetleriyle stoğa girdi.');
    });
  }

  // ---- Silme ve parti bilgisi ----

  function deleteProcurement(state, id) {
    return change(state, book => {
      const target = findProcurement(book, id);
      if (!target) return refuse('');
      if (getSupplierAdvanceUsed(book, target) > 0.005 || getSupplierAdvance(book, target) > 0.005) return refuse('Bu tedarik kaydında kullanılmamış veya sonraki alımlara mahsup edilmiş avans bulunuyor. Finansal alacak kaybolmaması için kaynak kayıt silinemez.');
      const shared = hasSharedFreight(book, target), total = freightTotalOf(shipmentRecords(book, target.shipmentId)), problem = removeProcurementStock(book, target);
      if (problem) return refuse(problem);
      book.procurements = book.procurements.filter(record => record.id !== id);
      const siblings = shared ? shipmentRecords(book, target.shipmentId) : [];
      // Kalan ürünlerin hepsinden satış yapıldıysa silinen pay kimseye yüklenemez; silme yine de yapılır.
      const rebalanced = siblings.length > 0 && total.freight + total.handling > 0 && rebalanceShipmentFreight(book, total, siblings);
      return done(rebalanced ? 'Tedarik kaydı silindi; ortak nakliye partide kalan ürünlere yeniden paylaştırıldı.'
        : siblings.length && Number(target.shipCost) > 0 ? 'Tedarik kaydı silindi. Kalan ürünlerden satış yapıldığı için ' + money(target.shipCost) + ' nakliye ve hamaliye payı dağıtılamadı.'
        : 'Tedarik kaydı silindi; yalnızca partinin kalan stoğu kaldırıldı.');
    });
  }

  // Hasat, asit, dolum ve son tüketim: hepsi isteğe bağlıdır, boş yanıt alanı siler.
  function batchInfoKeys(record) {
    const isOil = record.productId === 'prd_oil' || record.product === 'Zeytinyağı';
    return ['harvestYear', ...(isOil ? ['acidity'] : []), 'fillingDate', 'bestBefore'];
  }

  function setBatchInfo(state, id, read, now) {
    return change(state, book => {
      const record = findProcurement(book, id), next = {};
      if (!record) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      for (const key of batchInfoKeys(record)) {
        const answer = read(key, String(record[key] ?? ''));
        if (answer === null) return refuse('');
        const text = String(answer).trim().replace(',', '.');
        next[key] = text !== '' && (key === 'harvestYear' || key === 'acidity') ? Number(text) : text;
      }
      const lastYear = now.getFullYear() + 1, { harvestYear, acidity = '' } = next;
      if (harvestYear !== '' && !(Number.isInteger(harvestYear) && harvestYear >= 2000 && harvestYear <= lastYear)) return refuse('Hasat yılı 2000 ile ' + lastYear + ' arasında olmalıdır.');
      if (acidity !== '' && !(acidity >= 0 && acidity <= 20)) return refuse('Asit oranı 0 ile 20 arasında olmalıdır. Örnek: 0,4');
      if (next.fillingDate && next.bestBefore && next.bestBefore <= next.fillingDate) return refuse('Son tüketim tarihi dolum tarihinden sonra olmalıdır.');
      for (const key of Object.keys(next)) if (next[key] === '') delete record[key]; else record[key] = next[key];
      return done('Parti bilgisi güncellendi.');
    });
  }

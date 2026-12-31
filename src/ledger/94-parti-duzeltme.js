  // Parti düzeltme: miktar, alış bedeli, nakliye, hamaliye, ambalaj ve tarih birlikte değişir; geçmiş satışların maliyetine de işler.

  const procurementDay = record => String(record.procurementDate || '');

  // Düzeltme penceresinin açılış değerleri.
  function partyCorrection(state, key) {
    const records = partyRecords(state, key), several = records.length > 1;
    if (!records.length) return null;
    return {
      records, several, ...freightTotalOf(records), used: records.filter(record => isProcurementUsed(state, record)),
      mode: !several || hasSharedFreight(state, records[0]) ? 'weight' : 'each',
      oneDate: records.every(record => procurementDay(record) === procurementDay(records[0]))
    };
  }

  /* Miktar, alış bedeli, nakliye ve ambalaj düzeltmesi geçmişe de işler: partinin stok maliyetiyle birlikte o partiden yapılmış
     satış, konsinye ve fire/hediye çıkışlarının kayıtlı maliyeti de değişir. Satılan miktarlara dokunulmaz; alış miktarındaki fark
     yalnızca kalan stoğa işlenir. { ok, record } veya ret döner; yarım kalan değişikliği çağıran geri alır. */
  function repriceProcurement(book, record, costs, effect) {
    const definition = procurementProduct(book, record), batch = findProcurementStockBatch(book, record), batchId = String(batch ? batch.id : record.stockBatchId || '');
    const name = record.batchCode || record.product, oldQty = Number(record.qty) || 0, updated = { ...record, ...costs };
    const added = Number(record.stockQtyAdded) || (definition ? HasatProductCatalog.toStockQuantity(definition, oldQty, 'purchase') : 0);
    if (!batchId || !(added > 0)) return refuse(name + ': stok partisi bağlantısı bulunamadığı için tutarlar düzeltilemedi; hiçbir kayıt değişmedi.');
    let newAdded = added, remaining = null;
    if (updated.qty !== oldQty) {
      if (!batch || !(oldQty > 0) || Number(batch.qty) > added + 0.001) return refuse(name + ': kalan stok kesin doğrulanamadığı için miktar düzeltilemedi; hiçbir kayıt değişmedi.');
      const consumed = Math.max(0, added - (Number(batch.qty) || 0));
      newAdded = Number((added * updated.qty / oldQty).toFixed(3));
      remaining = Number((newAdded - consumed).toFixed(3));
      if (remaining < 0) return refuse(name + ': bu üründen ' + num(consumed * oldQty / added, 3) + ' ' + procurementUnit(book, record) + ' satılmış veya çıkmış; yeni miktar bunun altına inemez.');
      updated.stockQtyAdded = newAdded;
      if (Number(record.shipmentWeightKg) > 0) updated.shipmentWeightKg = Number((record.shipmentWeightKg * updated.qty / oldQty).toFixed(3));
    }
    const oldUnit = procurementTotal(record) / added, newUnit = procurementTotal(updated) / newAdded, before = Number(oldUnit.toFixed(4)), after = Number(newUnit.toFixed(4));
    const known = [before, batch ? Number(batch.cost) : before], ofBatch = movement => movement && String(movement.stockId || '') === batchId;
    // Partinin maliyetiyle kaydedilmiş hareket yeni maliyeti alır; farklı maliyetli eski harekete yalnızca aradaki fark işlenir.
    // Bedeli girilmeden satılmış ürünün maliyetsiz hareketi, bedel girilince gerçek maliyetini alır.
    const reprice = movements => (Array.isArray(movements) ? movements : []).filter(ofBatch).reduce((delta, movement) => {
      const old = Number(movement.cost) || 0, unpriced = movement.missingCost || !(old > 0);
      if (unpriced && !(Number(updated.goodsCost) > 0)) return delta;
      delete movement.missingCost;
      movement.cost = unpriced || known.some(value => Math.abs(value - old) < 0.0051) ? after : Number(Math.max(0, old + (newUnit - oldUnit)).toFixed(4));
      return delta + (movement.cost - old) * (Number(movement.qty) || 0);
    }, 0);
    const touched = list => (list || []).filter(item => (item.stockMovements || []).some(ofBatch));
    for (const item of book.customerReturns || []) if (item.undo) reprice(item.undo.order.stockMovements);
    for (const order of touched(book.orders)) { effect.records.add(order.id); effect.cost += reprice(order.stockMovements); }
    for (const item of touched(book.consignments)) {
      const soldCost = () => HasatLogic.consignmentRecords(item, book).sales.reduce((sum, sale) => sum + movementCost(sale.stockMovements), 0), old = soldCost();
      effect.records.add(item.id);
      reprice(item.stockMovements); reprice(item.returnedStockMovements);
      effect.cost += soldCost() - old;
    }
    for (const item of touched(book.wasteLogs)) {
      const delta = reprice(item.stockMovements);
      effect.records.add(item.id);
      effect.cost += delta;
      if (Number.isFinite(Number(item.productCostImpact))) item.productCostImpact = cents(Number(item.productCostImpact) + delta);
      item.costImpact = cents(Math.max(0, (Number(item.costImpact) || 0) + delta));
    }
    if (batch) batch.cost = after;
    if (batch && remaining !== null) batch.qty = remaining;
    return { ok: true, record: updated };
  }

  // Tarih düzeltmesi stok partisine ve o partiden yapılmış çıkışların parti bilgisine işler. Geçmiş çıkışların hangi
  // partiden yapıldığı, miktarlar ve maliyetler değişmez; yeni sıra sonraki satışlarda geçerlidir.
  function redateProcurement(book, record, date, effect) {
    const batch = findProcurementStockBatch(book, record), batchId = String(batch ? batch.id : record.stockBatchId || ''), oldDate = procurementDay(record);
    // Parti adı elle verilmediyse tarihi içinde taşır.
    const rename = value => oldDate && String(value || '').endsWith(' · ' + oldDate) ? String(value).slice(0, -oldDate.length) + date : value;
    const relabel = row => { for (const key of ['name', 'batchName']) if (row[key]) row[key] = rename(row[key]); };
    if (batch) { Object.assign(batch, { procurementDate: date, createdAt: date }); relabel(batch); }
    const apply = (item, movements, itemDate) => {
      const own = (Array.isArray(movements) ? movements : []).filter(movement =>
        movement && (batchId && String(movement.stockId || '') === batchId || String(movement.procurementId || '') === String(record.id)));
      for (const movement of own) { movement.procurementDate = date; relabel(movement); }
      if (own.length && itemDate && String(itemDate).slice(0, 10) < date) effect.early.add(item.id);
    };
    for (const item of book.customerReturns || []) if (item.undo) apply(item, item.undo.order.stockMovements);
    for (const order of book.orders || []) apply(order, order.stockMovements, order.orderDate);
    for (const item of book.consignments || []) { apply(item, item.stockMovements, item.date); apply(item, item.returnedStockMovements); }
    for (const item of book.wasteLogs || []) apply(item, item.stockMovements, item.date);
    return { ...record, procurementDate: date, ...(record.batchName ? { batchName: rename(record.batchName) } : {}) };
  }

  // Alış bedeli ödenenin altına inemez; fazla ödeme sessizce kaybolmasın.
  function goodsCostProblem(record, amount) {
    if (!Number.isFinite(amount) || amount <= 0) return 'alış bedeli sıfırdan büyük olmalıdır.';
    const explicit = hasSupplierPayment(record);
    const settled = explicit ? (Number(record.supplierPaidAmount) || 0) + getSupplierAdvanceApplied(record) : Number(record.paidAmount) || 0;
    const payable = explicit ? amount : amount + (Number(record.shipCost) || 0) + (Number(record.pkgCost) || 0);
    return settled > payable + 0.005 ? 'bu alım için ' + money(settled) + ' ödeme kayıtlı; yeni bedel bunun altında kalıyor. Önce “Düzenle” ile ödenen tutarı düzeltin, fazla ödediyseniz farkı avans olarak girin.' : '';
  }

  // Yanıtları sırayla okur ve denetler. { ok, mode, freights, packaging, goods, quantities, dates, handling } veya ret döner.
  function readPartyCorrection(state, party, read, now) {
    const { records, several, oneDate } = party, next = { ok: true, freights: [], packaging: [], goods: [], quantities: [], dates: [] };
    const readMoney = (key, value) => { const answer = read(key, String(value)); return answer === null ? null : cents(HasatLogic.parseDecimal(answer)); };
    const bad = amount => !Number.isFinite(amount) || amount < 0;
    next.mode = several ? read('mode', party.mode) : 'weight';
    if (next.mode === null) return refuse('');
    for (const record of next.mode === 'each' ? records : [null]) {
      const amount = record ? readMoney('ship_' + record.id, freightOf(record)) : readMoney('ship', party.freight);
      if (amount === null) return refuse('');
      if (bad(amount)) return refuse('Nakliye sıfır veya pozitif bir tutar olmalıdır.');
      next.freights.push(amount);
    }
    for (const record of records) {
      const amount = readMoney('pkg_' + record.id, Number(record.pkgCost) || 0);
      if (amount === null) return refuse('');
      if (bad(amount)) return refuse('Ambalaj sıfır veya pozitif bir tutar olmalıdır.');
      next.packaging.push(amount);
    }
    for (const record of records) {
      const old = Number(record.goodsCost) || 0, amount = readMoney('goods_' + record.id, old);
      if (amount === null) return refuse('');
      const problem = amount !== old ? goodsCostProblem(record, amount) : '';
      if (problem) return refuse(procurementLabel(record) + ': ' + problem);
      next.goods.push(amount);
    }
    for (const record of records) {
      const old = Number(record.qty) || 0, answer = read('qty_' + record.id, String(old));
      if (answer === null) return refuse('');
      const qty = HasatLogic.parseDecimal(answer), step = Number(procurementProduct(state, record)?.quantityStep) || 1;
      if (qty !== old && (!Number.isFinite(qty) || qty <= 0 || !fitsStep(qty, step))) return refuse(procurementLabel(record) + ': miktar sıfırdan büyük ve ' + num(step, 3) + ' ' + procurementUnit(state, record) + ' adımına uygun olmalıdır.');
      next.quantities.push(qty);
    }
    for (const record of oneDate ? [records[0]] : records) {
      const old = procurementDay(record), answer = read(oneDate ? 'date' : 'date_' + record.id, old);
      if (answer === null) return refuse('');
      const date = String(answer).trim(), parsed = new Date(date + 'T00:00:00Z');
      if (date !== old && (!isDay(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)) return refuse('Geçerli bir tedarik tarihi seçin.');
      if (date !== old && date > HasatLogic.toLocalDateKey(now)) return refuse('Tedarik tarihi bugünden ileri olamaz.');
      next.dates.push(date);
    }
    if (oneDate) next.dates = records.map(() => next.dates[0]);
    next.handling = readMoney('handling', party.handling);
    if (next.handling === null) return refuse('');
    return bad(next.handling) ? refuse('Nakliye hamaliyesi sıfır veya pozitif bir tutar olmalıdır.') : next;
  }

  // Her ürünün nakliye ve hamaliye payı. Kilosu veya toplamı değişmeyen partide mevcut paylar olduğu gibi kalır.
  function correctedShares(state, party, next) {
    const { records } = party, { freights, handling, quantities } = next;
    if (!party.several) return { ok: true, freights, handlings: [handling] };
    const qtyChanged = records.some((record, i) => (Number(record.qty) || 0) !== quantities[i]);
    const weights = records.map((record, i) => purchaseWeightKg(procurementProduct(state, record), quantities[i], (Number(record.shipmentWeightKg) || 0) * quantities[i] / (Number(record.qty) || quantities[i])));
    const unknown = weights.some(weight => !(weight > 0)), keepHandling = !qtyChanged && handling === party.handling;
    if (!keepHandling && handling > 0 && unknown) return refuse('Partideki bir ürünün ağırlığı bilinmiyor; hamaliye paylaştırılamadı.');
    const handlings = keepHandling ? records.map(handlingOf) : HasatLogic.allocateByWeight(handling, weights);
    if (next.mode === 'each') return { ok: true, freights, handlings };
    if (party.mode === 'weight' && !qtyChanged && freights[0] === party.freight) return { ok: true, freights: records.map(freightOf), handlings };
    if (freights[0] > 0 && unknown) return refuse('Partideki bir ürünün ağırlığı bilinmiyor; nakliyeyi ürün ürün girin.');
    return { ok: true, freights: HasatLogic.allocateByWeight(freights[0], weights), handlings };
  }

  function partyCorrectionText({ dateOnly, qtyChanged, effect, debt }) {
    const cost = cents(effect.cost);
    return (dateOnly ? 'Tedarik tarihi düzeltildi; partiler tarihe göre yeniden sıralandı.' : qtyChanged ? 'Düzeltme kaydedildi; kalan stok ve birim maliyetler güncellendi.' : 'Tutarlar kaydedildi; birim maliyetler güncellendi.') +
      (effect.records.size ? ' ' + effect.records.size + ' satış/çıkış kaydı yeniden maliyetlendi' + (cost ? '; geçmiş net kâr ' + money(Math.abs(cost)) + (cost > 0 ? ' azaldı.' : ' arttı.') : '.') : '') +
      (debt ? ' Üretici borcu ' + money(Math.abs(debt)) + (debt > 0 ? ' arttı.' : ' azaldı.') : '') +
      (effect.early.size ? ' Dikkat: ' + effect.early.size + ' satış/çıkış kaydı yeni tedarik tarihinden önce görünüyor.' : '');
  }

  function correctParty(state, key, read, now) {
    return change(state, book => {
      const party = partyCorrection(book, key);
      if (!party) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      const next = readPartyCorrection(book, party, read, now), shares = next.ok ? correctedShares(book, party, next) : next;
      if (!shares.ok) return shares;
      const { records } = party, effect = { records: new Set(), cost: 0, early: new Set() };
      const debtOf = () => partyRecords(book, key).reduce((sum, record) => sum + getSupplierPayable(record), 0), oldDebt = debtOf();
      let costChanged = false, dateChanged = false;
      for (let i = 0; i < records.length; i++) {
        const record = records[i], freight = shares.freights[i], handling = shares.handlings[i];
        const costs = { qty: next.quantities[i], goodsCost: next.goods[i], shipCost: withFreight({}, freight, handling).shipCost, pkgCost: next.packaging[i] };
        const moved = Object.keys(costs).some(field => (Number(record[field]) || 0) !== costs[field]), priced = moved ? repriceProcurement(book, record, costs, effect) : { ok: true, record };
        if (!priced.ok) return priced;
        let updated = withFreight(priced.record, freight, handling);
        costChanged = costChanged || moved || handlingOf(record) !== handling;
        if (procurementDay(updated) !== next.dates[i]) { dateChanged = true; updated = redateProcurement(book, updated, next.dates[i], effect); }
        if (party.several) { if (next.mode === 'each') updated.shipmentFreightManual = true; else delete updated.shipmentFreightManual; }
        replaceProcurement(book, updated);
      }
      const qtyChanged = records.some((record, i) => (Number(record.qty) || 0) !== next.quantities[i]);
      return done(partyCorrectionText({ dateOnly: dateChanged && !costChanged, qtyChanged, effect, debt: cents(debtOf() - oldDebt) }));
    });
  }

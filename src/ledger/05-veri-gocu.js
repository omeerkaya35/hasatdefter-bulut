  // Boş kayıt ve veri göçü: eski sürümlerin, yedeklerin ve bulutun kaydını bugünkü düzene çevirir. Yazılmış miktar ve tutarı korur.
  // Her adım ya bir kez çalışır (şema numarasına bakar) ya da yinelenince sonucu değiştirmez.

  const LAST_SCHEMA = 12;
  const LIST_KEYS = ['stock', 'stockAuditIssues', 'legacyPackagingBalances', 'tasks', 'customers', 'orders', 'weeklyClosings', 'consignments', 'procurements', 'packagingPurchases',
    'packageStockAdjustments', 'operatingExpenses', 'wasteLogs', 'customerGroups', 'reminders', 'returnableContainerAssets'];
  const listOf = value => Array.isArray(value) ? value : [];

  function defaultState(now) {
    const pkgCosts = { '750 ml Cam Şişe': 48, '1L Cam Şişe': 0, '1L PET Şişe': 26, '3L PET Şişe': 55, '3L Teneke': 110, '5L PET Şişe': 75, '5L Teneke': 145,
      '500g Sızdırmaz Kap': 22, '1 kg Sızdırmaz Kap': 34, '2 kg Sızdırmaz Kap': 52, 'Poşet': 8 };
    return {
      productCatalog: [], stock: [], stockAuditIssues: [], legacyPackagingBalances: [],
      calc: { raw: 1550, pack: 145, label: 18, shipping: 135, price: 2350 },
      tasks: [], taskFilter: 'all',
      pkgCosts, pkgStock: Object.fromEntries(Object.keys(pkgCosts).map(name => [name, 0])),
      oilKgPerLiter: HasatLogic.DEFAULT_OIL_KG_PER_LITRE,
      listPrices: { 'Zeytinyağı': 425, 'ZeytinyağıBulk': 400, 'Kuru İncir Duble Premium': 890, 'Kuru İncir A3': 620, 'Ceviz': 690 },
      customers: [], minStockThreshold: 25, pkgAlertThreshold: 25,
      activeWeek: HasatLogic.getISOWeekKey(now), weekReceiptPrinted: false, weeklyClosings: [],
      consignments: [], procurements: [], packagingPurchases: [], packageStockAdjustments: [], operatingExpenses: [], wasteLogs: [],
      customerGroups: [], reminders: [], orderPeriod: 'all', orders: [], returnableContainerAssets: []
    };
  }

  // Verilen kayda dokunmaz. Daha yeni bir şemanın kaydını çevirmeye çalışmaz, hata verir.
  function normalizeState(parsed, now) {
    const isRecord = value => value && typeof value === 'object' && !Array.isArray(value), from = Number(isRecord(parsed) && parsed.schemaVersion) || 0;
    if (from > LAST_SCHEMA) throw new Error('Bu yedek ' + from + '. veri şemasını kullanıyor; bu uygulama yalnızca ' + LAST_SCHEMA + '. şemayı destekliyor. Veri geriye dönük dönüştürülmedi.');
    const source = isRecord(parsed) ? structuredClone(parsed) : {}, base = defaultState(now), book = { ...base, ...source };
    for (const key of ['calc', 'pkgCosts', 'pkgStock', 'listPrices']) book[key] = { ...base[key], ...(source[key] && typeof source[key] === 'object' ? source[key] : {}) };
    for (const key of LIST_KEYS) book[key] = listOf(source[key]).filter(isRecord);
    const factor = Number(book.oilKgPerLiter);
    book.oilKgPerLiter = Number.isFinite(factor) && factor >= 0.5 && factor <= 1.0 ? factor : HasatLogic.DEFAULT_OIL_KG_PER_LITRE;
    book.productCatalog = HasatProductCatalog.seedCatalog(source.productCatalog, { oilKgPerLiter: book.oilKgPerLiter, listPrices: book.listPrices });
    addNewPackagesOnce(book);
    // Ürün kimliği, tek kalemli siparişin başlığı değişmeden önce ilk yazılan adlardan bağlanır.
    HasatProductCatalog.attachProductIds(book, book.productCatalog);
    book.minStockThreshold = positive(book.minStockThreshold);
    book.pkgAlertThreshold = positive(book.pkgAlertThreshold);
    book.orders = book.orders.map(order => normalizeOrder(book, order, from));

    const consignmentPackagingMigration = deductConsignmentPackages(book), orderCount = book.orders.length;
    if (from < 6) book.orders = HasatLogic.mergeHistoricalOrders(book.orders, 3);
    const historicalOrderGroupingMigration = book.orders.length < orderCount, procurementStockLinkMigration = linkProcurementStock(book);
    if (from < 7) separateFigGrades(book);
    const returnableContainerMigration = from < 8 && !listOf(source.returnableContainerAssets).length;
    if (returnableContainerMigration) book.returnableContainerAssets = containersFromOrders(book);
    const procurementBatchCodeMigration = from < 10 && book.procurements.length > 0;
    if (procurementBatchCodeMigration) assignBatchCodes(book);
    HasatProductCatalog.attachProductIds(book, book.productCatalog);
    return Object.assign(book, { schemaVersion: LAST_SCHEMA, consignmentPackagingMigration, historicalOrderGroupingMigration, inventoryClassificationMigration: from < 7,
      returnableContainerMigration, procurementBatchCodeMigration, procurementStockLinkMigration });
  }

  // Göç işaretlerini ve eski bağlantı alanlarını ayıklar; migrated, çevrilmiş kaydın buluta yazılması gerektiğini söyler.
  function settleMigration(state) {
    const { consignmentPackagingMigration, historicalOrderGroupingMigration, inventoryClassificationMigration, returnableContainerMigration,
      procurementBatchCodeMigration, procurementStockLinkMigration, cloudLabel, supabaseUrl, lastCloudSync, ...book } = state;
    return { state: book, migrated: [consignmentPackagingMigration, historicalOrderGroupingMigration, inventoryClassificationMigration, returnableContainerMigration,
      procurementBatchCodeMigration, procurementStockLinkMigration].includes(true) };
  }

  // Sonradan gelen hazır ambalaj, kendi listesi olan ürüne bir kez eklenir; kullanıcı kaldırırsa geri gelmez.
  function addNewPackagesOnce(book) {
    const add = (id, item) => { book.productCatalog = HasatProductCatalog.ensurePackage(book.productCatalog, id, item); };
    if (book.glassLitrePackageAdded !== true) {
      add('prd_oil', { id: 'pkg_oil_glass_1l', name: '1L Cam Şişe', capacity: 1, unit: 'L', cost: 0 });
      book.glassLitrePackageAdded = true;
    }
    if (book.figBagPackageAdded !== true) {
      for (const id of ['prd_fig_duble', 'prd_fig_a3']) add(id, { id: 'pkg_fig_bag', name: 'Poşet', capacity: 5, unit: 'kg', cost: positive(book.pkgCosts.Poşet) });
      book.figBagPackageAdded = true;
    }
  }

  // ---- Sipariş: kalemler, birim, tahsilat ve teslim durumu ----

  function normalizeOrder(book, original, from) {
    const order = { ...original }, prices = book.listPrices;
    order.lines = (listOf(order.lines).length ? order.lines.map(line => ({ ...line })) : [{
      product: order.product, qty: order.qty, qtyUnit: order.qtyUnit, pkg: order.pkg, effectiveQty: order.effectiveQty,
      unitPrice: order.unitPrice, pkgCount: order.pkgCount, listUnitPriceSnapshot: order.listUnitPriceSnapshot, discountPct: order.discountPct
    }]).map(line => {
      const product = line.product || order.product;
      // Zeytinyağı siparişte litre, stokta kilogramdır (şema 4).
      if (product === 'Zeytinyağı') return Object.assign(line, HasatLogic.migrateOilOrderLine(line, order, from, prices));
      // Adetle satılan özel ürünün birimi her açılışta kg'a çevrilmesin.
      line.qtyUnit = line.saleUnitSnapshot || 'kg';
      line.qty = positive(line.qty);
      if (!(Number(line.listUnitPriceSnapshot) > 0)) line.listUnitPriceSnapshot = Number(prices[product]) || Number(line.unitPrice) || 0;
      return line;
    });
    if (order.lines.length === 1) {
      const [line] = order.lines;
      order.product = line.product || order.product;
      order.qty = line.qty;
      order.qtyUnit = line.qtyUnit || (order.product === 'Zeytinyağı' ? 'L' : 'kg');
      if (line.pkg !== undefined) order.pkg = line.pkg;
      if (line.pkgCount !== undefined) order.pkgCount = line.pkgCount;
    }
    normalizeOrderPayment(order);
    if (!['Teslim Edildi', 'Teslim Edilmedi'].includes(order.delivery)) {
      order.delivery = order.delivery === 'Kısmen Teslim' && Number(order.deliveredQty) >= Number(order.qty) ? 'Teslim Edildi' : 'Teslim Edilmedi';
    }
    return order;
  }

  // Şema 9: eski sürümün ayrı alanda tuttuğu kısmi tahsilat asıl alana geçer; tahsil edilen toplam değişmez.
  function normalizeOrderPayment(order) {
    const total = positive(order.saleTotal), written = positive(order.collectedAmount), legacy = positive(order.legacyPartialCollectedAmount);
    if (order.payment === 'Ödendi') order.collectedAmount = total;
    else {
      const partial = Math.min(total, order.payment === 'Kısmen Ödendi' ? (written || legacy) : (legacy || written));
      order.payment = HasatLogic.normalizePayment(partial > 0 ? 'Kısmen Ödendi' : 'Ödenmedi', total, partial);
      order.collectedAmount = order.payment === 'Ödendi' ? total : order.payment === 'Kısmen Ödendi' ? Number(partial.toFixed(2)) : 0;
    }
    delete order.legacyPartialCollectedAmount;
  }

  // ---- Stok bağlantıları ----

  // Şema 5: eski konsinye çıkışının ambalajı stoktan bir kez düşülür; stok yetmezse bekler.
  function deductConsignmentPackages(book) {
    let changed = false;
    for (const consignment of book.consignments) {
      if (consignment.packageStockDeducted === true) continue;
      const label = String(consignment.package || ''), count = Math.floor(positive(consignment.packageCount));
      if (label && count > 0) {
        const available = positive(book.pkgStock[label]);
        if (available < count) { consignment.packageStockMigrationPending = true; continue; }
        book.pkgStock[label] = available - count;
      }
      consignment.packageStockDeducted = true;
      delete consignment.packageStockMigrationPending;
      changed = true;
    }
    return changed;
  }

  // Eski tedarik ile stok partisi yalnız ilişki tekse bağlanır; çelişen bağlantıya dokunulmaz.
  function linkProcurementStock(book) {
    const { procurements, stock } = book;
    let changed = false;
    for (const record of procurements) {
      if (!record.id) continue;
      const owned = stock.filter(item => String(item.procurementId || '') === String(record.id)), named = record.stockBatchId ? stock.find(item => String(item.id) === String(record.stockBatchId)) : null;
      const conflict = owned.length > 1 || (owned.length === 1 && named && owned[0].id !== named.id) ||
        (!owned.length && named && named.procurementId && String(named.procurementId) !== String(record.id));
      const batch = owned[0] || named;
      if (conflict || !batch) continue;
      if (!record.stockBatchId) { record.stockBatchId = batch.id; changed = true; }
      if (record.stockQtyAdded === undefined || record.stockQtyAdded === null || record.stockQtyAdded === '') { record.stockQtyAdded = positive(record.qty); changed = true; }
      if (!batch.procurementId) { batch.procurementId = record.id; changed = true; }
      if (record.product && batch.category !== record.product) batch.category = record.product;
    }
    // Kimliği hiç yazılmamış eski stok: üründe tek alım ve tek stok satırı varsa birbirinindir.
    const categoryOf = record => HasatLogic.getStockCategory(record.product);
    for (const record of procurements) {
      const category = categoryOf(record);
      if (record.stockBatchId || procurements.filter(item => categoryOf(item) === category).length !== 1) continue;
      const rows = stock.filter(item => item.category === category);
      if (rows.length !== 1 || !rows[0].id) continue;
      record.stockBatchId = rows[0].id;
      record.stockQtyAdded = Number(record.qty) || 0;
      rows[0].procurementId = record.id;
    }
    return changed;
  }

  // ---- Şema 7: incir cinsleri ayrılır, cevize kendiliğinden yazılmış poşet kalkar ----

  function separateFigGrades(book) {
    const sold = book.orders.map(order => ({ id: order.id, qty: returnA3Stock(book, order) })).filter(item => item.qty > 0);
    for (const order of book.orders) removeWalnutBags(book, order);
    if (sold.length && !book.procurements.some(record => record.product === 'Kuru İncir A3') && !book.stock.some(item => item.category === 'Kuru İncir A3' && Number(item.qty) > 0)) {
      book.stockAuditIssues.push({
        id: 'audit_a3_stock_shortage_schema7', product: 'Kuru İncir A3', shortageQty: Number(sold.reduce((sum, item) => sum + item.qty, 0).toFixed(3)), unit: 'kg',
        orderIds: sold.map(item => item.id).filter(Boolean),
        reason: 'A3 satışı kaydedilmiş ancak A3 tedariki/stok partisi bulunmuyor. Premium stoktan yapılan eski düşümler geri alındı; A3 maliyeti doğrulanana kadar kâr hesabı kesinleştirilmez.'
      });
    }
    for (const waste of book.wasteLogs) if (!waste.qtyUnit) waste.qtyUnit = 'kg';
    const bulk = 'Ambalajsız Zeytinyağı';
    if ([book.pkgStock, book.pkgCosts].some(map => Object.prototype.hasOwnProperty.call(map, bulk))) {
      book.legacyPackagingBalances.push({ name: bulk, quantity: Number(book.pkgStock[bulk]) || 0, unitCost: Number(book.pkgCosts[bulk]) || 0,
        note: 'Fiziksel ambalaj olmayan eski sanal stok kalemi; kullanılabilir ambalaj stoğundan çıkarıldı.' });
      delete book.pkgStock[bulk];
      delete book.pkgCosts[bulk];
    }
  }

  // A3 satışının Premium stoktan yapılmış yanlış düşümünü geri koyar; siparişteki A3 miktarını döndürür.
  function returnA3Stock(book, order) {
    const qty = listOf(order.lines).filter(line => line.product === 'Kuru İncir A3').reduce((sum, line) => sum + positive(line.qty), 0);
    if (!(qty > 0)) return 0;
    let remaining = qty;
    order.stockMovements = listOf(order.stockMovements).filter(movement => {
      const ungraded = String(movement.category || '').startsWith('Kuru İncir') && movement.product !== 'Kuru İncir Duble Premium' && movement.product !== 'Kuru İncir A3';
      const moved = positive(movement.qty), restored = ungraded ? Math.min(moved, remaining) : 0;
      if (restored > 0) {
        const batch = book.stock.find(item => item.id === movement.stockId);
        if (batch) batch.qty = Number(((Number(batch.qty) || 0) + restored).toFixed(3));
        movement.qty = Number((moved - restored).toFixed(3));
        remaining = Number((remaining - restored).toFixed(3));
      }
      return Number(movement.qty) > 0.000001;
    });
    order.costExceptions = [...listOf(order.costExceptions),
      { product: 'Kuru İncir A3', qty, reason: 'A3 satışı geçmişte Premium stoktan düşülmüş; A3 için tedarik partisi ve maliyet kaydı bulunmuyor.' }];
    return qty;
  }

  // Poşet yalnız sipariş onu gerçekten düşmüşse stoğa döner.
  function removeWalnutBags(book, order) {
    let bags = 0, cost = 0;
    for (const line of listOf(order.lines).filter(item => item.product === 'Ceviz')) {
      const count = HasatLogic.getWalnutBagCount(positive(line.qty));
      cost += count * positive(book.pkgCosts.Poşet);
      bags += count;
      Object.assign(line, { pkg: '', pkgCount: 0 });
    }
    if (cost > 0) order.pkgCost = positive(((Number(order.pkgCost) || 0) - cost).toFixed(2));
    if (bags > 0 && order.delivery === 'Teslim Edildi' && order.stockDeducted === true) addPackages(book, 'Poşet', bags);
    HasatLogic.applyOrderHeaderSummary(order);
  }

  // ---- Şema 8: müşterideki iade bidonları işletme varlığı olarak kurulur; gider veya ambalaj stoğu değildir ----

  function containersFromOrders(book) {
    const assets = [], note = 'İlk nakliye sırasında işletme adına edinilen tekrar kullanılabilir taşıma bidonu. İlk tedarik/nakliye gideriyle ilişkisi ayrıca doğrulanmalı; bu geçişte ikinci kez maliyet kaydedilmedi.';
    for (const order of book.orders.filter(item => item.delivery === 'Teslim Edildi' && item.stockDeducted === true)) {
      const customer = order.customer || '', orderId = order.id || null, issuedAt = order.deliveryDate || order.orderDate || null;
      for (const line of orderLinesOf(order)) {
        const product = line.product || order.product, label = String(line.pkg || '');
        if (product !== 'Zeytinyağı' || !HasatLogic.isReturnableContainer(label)) continue;
        for (let left = HasatLogic.getPackageCount(product, Number(line.qty) || 0, label); left > 0; left--) assets.push({
          id: 'rc_80l_migrated_' + String(assets.length + 1).padStart(3, '0'), package: label, capacityL: HasatLogic.getOilPkgCapacity(label), status: 'with_customer',
          acquisitionDate: null, acquisitionCost: null, acquisitionNote: note, currentCustomer: customer, currentOrderId: orderId, issuedAt,
          lastCustomer: customer, lastOrderId: orderId, returnedAt: null,
          movements: [{ type: 'acquired', date: null, note }, { type: 'issued', date: issuedAt, customer, orderId, note: 'Mevcut teslim edilmiş siparişten geçmiş hareket olarak aktarıldı.' }]
        });
      }
    }
    return assets;
  }

  // ---- Şema 10: kalıcı parti kodu. İki incir cinsi aynı sırayı paylaşır; miktar ve tutar değişmez ----

  function legacyBatchPrefix(product) {
    const known = { 'Zeytinyağı': 'ZY', 'Kuru İncir Duble Premium': 'İNC', 'Kuru İncir A3': 'İNC', 'Ceviz': 'CVZ' };
    if (Object.prototype.hasOwnProperty.call(known, product)) return known[product];
    return String(product || 'URUN').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '').toUpperCase().slice(0, 8) || 'URUN';
  }

  function assignBatchCodes(book) {
    const counters = Object.create(null), codes = new Map(), dayOf = record => String(record.procurementDate || record.date || '0000-00-00');
    const ordered = [...book.procurements].sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || String(a.id || '').localeCompare(String(b.id || ''), 'en'));
    for (const record of ordered) {
      const prefix = legacyBatchPrefix(record.product), code = prefix + String(counters[prefix] = (counters[prefix] || 0) + 1).padStart(2, '0');
      record.batchCode = code;
      const batch = book.stock.find(item => (record.stockBatchId && item.id === record.stockBatchId) || (record.id && item.procurementId === record.id));
      if (!batch) continue;
      batch.batchCode = code;
      batch.batchName = record.batchName || batch.batchName || record.supplier || 'Üretici';
      batch.name = code + ' · ' + batch.batchName;
      codes.set(batch.id, code);
    }
    for (const movement of book.orders.flatMap(order => listOf(order.stockMovements))) if (codes.has(movement.stockId)) movement.batchCode = codes.get(movement.stockId);
  }

// npm run build üretir, elle düzenlenmez: kaynak src/ledger/ altındadır.
(function (root, factory) {
  const inNode = typeof module === 'object' && module.exports;
  const api = inNode ? factory(require('./app-logic.js'), require('./product-catalog.js')) : factory(root.HasatLogic, root.HasatProductCatalog);
  if (inNode) module.exports = api;
  root.HasatLedger = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (HasatLogic, HasatProductCatalog) {
  'use strict';

  // Defter işlemleri, ortak kısım. Kaydı değiştiren her işlem kopyada çalışır, verilen kayda dokunmaz:
  // { ok: false, message } reddeder ve gerekçesini söyler (boş metin: vazgeçildi veya yapılacak iş yok);
  // { ok: true, state, message } yeni kaydı ve gösterilecek bildirimi verir.
  // Eksik bilgi read(alan, varsayılan) ile sorulur; null yanıt vazgeçmek demektir.

  const num = HasatLogic.formatNumber, money = HasatLogic.formatMoney;
  const refuse = (message, field) => ({ ok: false, message, field: field || '' });
  const done = message => ({ ok: true, message: message || '' });
  function change(state, work) {
    const book = structuredClone(state), result = work(book);
    return result.ok ? { ...result, state: book } : result;
  }
  const positive = value => Math.max(0, Number(value) || 0);
  const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const recordStamp = () => Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const isRecordedCost = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
  const addPackages = (book, name, count) => { book.pkgStock[name] = (Number(book.pkgStock[name]) || 0) + count; };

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

  // Ürün ve ambalaj tanımları, fiyat ve ambalaj maliyeti.

  // Ürün tanımında ambalaj listesi olmayan eski kayıtlar için.
  const PKG_OPTIONS = {
    'Zeytinyağı': ['750 ml Cam Şişe', '1L Cam Şişe', '1L PET Şişe', '3L PET Şişe', '3L Teneke', '5L PET Şişe', '5L Teneke', '80L İade Bidon', 'Ambalajsız'],
    'Kuru İncir Duble Premium': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet'],
    'Kuru İncir A3': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet']
  };

  // ---- Ürün ve ambalaj tanımları ----

  function productCatalogEntry(state, value, options) {
    return HasatProductCatalog.findProduct(state.productCatalog || [], value, options);
  }

  function activeProductDefinitions(state) {
    return HasatProductCatalog.validateCatalog(state.productCatalog || []).filter(product => product.active);
  }

  function productStockReference(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    return product ? { id: product.id, name: product.name, aliases: product.aliases || [] } : value;
  }

  function productSaleUnit(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    return product ? product.saleUnit : (value === 'Zeytinyağı' ? 'L' : 'kg');
  }

  function productQuantityStep(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    return product ? Number(product.quantityStep) || 1 : (String(value || '').startsWith('Kuru İncir') ? 0.5 : 1);
  }

  function productPackageDefinitions(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    if (product && Array.isArray(product.packages) && product.packages.length) {
      return product.packages.filter(item => item.active !== false).map(item => ({
        id: item.id, name: item.name, capacity: Number(item.capacity), unit: item.unit,
        saleUnit: product.saleUnit, cost: Number(item.cost) || 0,
        isPackaging: item.isPackaging !== false, returnable: item.returnable === true
      }));
    }
    const name = product ? product.name : String(value || '');
    const legacyNames = product ? [product.name, ...(product.aliases || [])] : [name];
    const legacyKey = legacyNames.find(key => Object.prototype.hasOwnProperty.call(PKG_OPTIONS, key));
    const options = legacyKey ? PKG_OPTIONS[legacyKey] : [];
    const legacyPackageFamily = product
      ? (product.id === 'prd_oil' ? 'oil' :
        (product.id === 'prd_fig_duble' || product.id === 'prd_fig_a3' ? 'fig' : product.family))
      : (legacyKey === 'Zeytinyağı' ? 'oil' : (legacyKey && legacyKey.startsWith('Kuru İncir') ? 'fig' : 'general'));
    return options.map(label => ({
      name: label,
      capacity: legacyPackageFamily === 'oil' ? HasatLogic.getOilPkgCapacity(label) :
        (legacyPackageFamily === 'fig' ? HasatLogic.getFigPkgCapacity(label) : 1),
      unit: productSaleUnit(state, value),
      saleUnit: productSaleUnit(state, value),
      cost: Number((state.pkgCosts || {})[label]) || 0,
      isPackaging: label !== 'Ambalajsız',
      returnable: HasatLogic.isReturnableContainer(label)
    }));
  }

  // Yalnız ambalajsız satılan cevizde ambalaj seçimi yoktur.
  function productHasPackages(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    return productPackageDefinitions(state, value).length > 0 || !(product && product.id === 'prd_walnut');
  }

  function productPackageDefinition(state, value, label, options) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    if (options && options.includeInactive === true && product) {
      const historical = (product.packages || []).find(item => item && item.name === String(label || ''));
      if (historical) return { ...historical, saleUnit: product.saleUnit };
    }
    return productPackageDefinitions(state, value).find(item => item.name === String(label || '')) || null;
  }

  // Ceviz ve incirde poşet sayısı elle girilmez, miktardan hesaplanır: 5 kg'a kadar bir poşet.
  function isAutoBag(definition, label) {
    return label === 'Poşet' && !!definition && ['prd_walnut', 'prd_fig_duble', 'prd_fig_a3'].includes(definition.id);
  }

  function autoBagCount(state, definition, qty) {
    const own = definition.id === 'prd_walnut' ? null : productPackageDefinition(state, definition.id, 'Poşet', { includeInactive: true });
    return own ? HasatProductCatalog.packageCount(own, qty) : HasatLogic.getWalnutBagCount(qty);
  }

  function productPackageCapacity(state, value, label) {
    const definition = productPackageDefinitions(state, value).find(item => item.name === label);
    if (definition && definition.capacity > 0) {
      return HasatProductCatalog.convertQuantityUnit(
        definition.capacity, definition.unit || definition.saleUnit, definition.saleUnit || definition.unit
      );
    }
    if (value === 'Zeytinyağı') return HasatLogic.getOilPkgCapacity(label);
    if (String(value || '').startsWith('Kuru İncir')) return HasatLogic.getFigPkgCapacity(label);
    return 1;
  }

  function getOrderListUnitPrice(state, product, pkgLabel, quantity) {
    const prices = state.listPrices || {};
    const definition = productCatalogEntry(state, product, { includeArchived: true });
    const name = definition ? definition.name : String(product || '');
    const known = Object.prototype.hasOwnProperty.call(prices, name) ? Number(prices[name]) :
      (Object.prototype.hasOwnProperty.call(prices, product) ? Number(prices[product]) : NaN);
    if (definition) {
      const regularPrice = Number.isFinite(known) ? Math.max(0, known) : Math.max(0, Number(definition.price) || 0);
      const bulkPrice = Math.max(0, Number(definition.bulkPrice) || 0);
      const threshold = Number(definition.bulkPriceThreshold) || 0;
      const requested = Number(quantity);
      return bulkPrice > 0 && threshold > 0 && Number.isFinite(requested) && requested >= threshold
        ? bulkPrice : regularPrice;
    }
    if (product === 'Zeytinyağı') return HasatLogic.getOrderListUnitPrice(product, pkgLabel, quantity, prices);
    return Number.isFinite(known) ? Math.max(0, known) : HasatLogic.getOrderListUnitPrice(product, pkgLabel, quantity, prices);
  }

  function calcOrderPkgCost(state, product, qty, pkgLabel) {
    const costs = state.pkgCosts || {};
    const n = Math.max(0, Number(qty) || 0);
    const packages = productPackageDefinitions(state, product);
    const chosen = packages.find(item => item.name === pkgLabel);
    const packageKey = chosen && chosen.isPackaging !== false ? chosen.name : null;
    const count = packageKey ? HasatProductCatalog.packageCount(chosen, n) : 0;
    const configuredCost = packageKey && Object.prototype.hasOwnProperty.call(costs, packageKey)
      ? Number(costs[packageKey]) : Number(chosen && chosen.cost) || 0;
    const unitCost = Number.isFinite(configuredCost) && configuredCost >= 0 ? configuredCost : 0;
    const totalPkg = packageKey && !(chosen.returnable || HasatLogic.isReturnableContainer(chosen.name))
      ? Number((count * unitCost).toFixed(2)) : 0;
    return { bags: count, totalPkg, packageKey, count, returnable: !!(chosen && (chosen.returnable || HasatLogic.isReturnableContainer(chosen.name))) };
  }

  // Ürün tanımı, liste fiyatı ve zeytinyağı katsayısı. Aynı değer iki yerde durduğu için hepsi birlikte yazılır:
  // fiyat `listPrices` ile ürün tanımında, katsayı `oilKgPerLiter` ile zeytinyağı tanımında.

  // Ürün tanımı kuralları hata atar; defterde bu, gerekçeli rettir.
  function changeCatalog(state, work) {
    return change(state, book => {
      book.productCatalog = book.productCatalog || [];
      book.listPrices = book.listPrices || {};
      try { return work(book); } catch (error) { return refuse(error.message || 'Ürün tanımı kaydedilemedi.'); }
    });
  }

  // id boşsa yeni ürün açılır. Adı değişen ürünün eski ada yazılmış fiyatı geçmiş için kalır.
  function saveProduct(state, id, fields) {
    if (id === 'prd_oil' && !isOilFactor(fields.saleToStockFactor)) {
      return refuse('Zeytinyağında "Satış → Stok" katsayısı 1 litrenin kaç kg olduğunu gösterir; 0,500 ile 1,000 arasında yazın. Ürün kaydedilmedi.');
    }
    return changeCatalog(state, book => {
      book.productCatalog = id ? HasatProductCatalog.updateProduct(book.productCatalog, id, fields) : HasatProductCatalog.createProduct(book.productCatalog, fields);
      const product = productCatalogEntry(book, id || fields.name);
      if (product) book.listPrices[product.name] = product.price;
      if (product && product.id === 'prd_oil') {
        book.oilKgPerLiter = product.saleToStockFactor;
        book.listPrices.ZeytinyağıBulk = product.bulkPrice;
      }
      return done(id ? 'Ürün tanımı güncellendi; ürün kimliği korundu.' : 'Yeni ürün tanımı oluşturuldu.');
    });
  }

  function archiveProduct(state, id) {
    return changeCatalog(state, book => {
      book.productCatalog = HasatProductCatalog.archiveProduct(book.productCatalog, id);
      return done('Ürün arşivlendi; geçmiş kayıtları korunuyor.');
    });
  }

  function restoreProduct(state, id) {
    return changeCatalog(state, book => {
      book.productCatalog = HasatProductCatalog.updateProduct(book.productCatalog, id, { active: true, archivedAt: null });
      return done('Ürün yeniden etkinleştirildi.');
    });
  }

  const isOilFactor = value => value >= 0.5 && value <= 1;

  // Yalnız yeni siparişlere uygulanır; eski kayıtlar kendi katsayısını saklar.
  function setOilFactor(state, value) {
    if (!isOilFactor(value)) return refuse('Dönüşüm katsayısı 0,500–1,000 kg/L arasında olmalıdır.');
    return changeCatalog(state, book => {
      book.oilKgPerLiter = Number(value.toFixed(3));
      if (productCatalogEntry(book, 'prd_oil', { includeArchived: true })) book.productCatalog = HasatProductCatalog.updateProduct(book.productCatalog, 'prd_oil', { saleToStockFactor: book.oilKgPerLiter });
      return done('Zeytinyağı dönüşüm katsayısı ' + num(book.oilKgPerLiter, 3, 3) + ' kg/L olarak kaydedildi.');
    });
  }

  // key: ürün adı veya zeytinyağının toptan fiyatı için "ZeytinyağıBulk".
  const priceOwner = (state, key) => productCatalogEntry(state, key === 'ZeytinyağıBulk' ? 'prd_oil' : key, { includeArchived: true });

  // Fiyat kutusunda, siparişe gerçekten uygulanan fiyat görünür.
  function listPriceOf(state, key) {
    const product = priceOwner(state, key);
    if (!product || key !== 'ZeytinyağıBulk') return getOrderListUnitPrice(state, key, '', 0);
    return product.bulkPrice > 0 && product.bulkPriceThreshold > 0 ? product.bulkPrice : getOrderListUnitPrice(state, 'prd_oil', '', 0);
  }

  function setListPrice(state, key, value) {
    return changeCatalog(state, book => {
      const price = positive(value), product = priceOwner(book, key), bulk = key === 'ZeytinyağıBulk';
      book.listPrices[key] = price;
      if (!product) return done();
      if (!bulk) book.listPrices[product.name] = price;
      book.productCatalog = HasatProductCatalog.updateProduct(book.productCatalog, product.id, bulk ? { bulkPrice: price, bulkPriceThreshold: product.bulkPriceThreshold || 3 } : { price });
      return done();
    });
  }

  // Stok hareketi ve geri dönüşlü bidonlar.

  function getStockMatches(state, product) {
    return HasatLogic.stockMatches(state.stock, productStockReference(state, product));
  }

  // Oil orders are entered in litres, while inventory and procurement are kept in kg.
  function orderLineStockQty(state, line) {
    const product = productCatalogEntry(state, line && (line.productId || line.product), { includeArchived: true });
    if (!product) return HasatLogic.orderLineStockQty(line, state.oilKgPerLiter);
    const quantity = Math.max(0, Number(line && line.qty) || 0);
    const unit = String(line && line.qtyUnit || product.saleUnit);
    if (product.id === 'prd_oil' && unit !== 'L' && !line.saleToStockFactorSnapshot) {
      return HasatLogic.orderLineStockQty(line, state.oilKgPerLiter);
    }
    const factor = Number(line && line.saleToStockFactorSnapshot) ||
      (product.id === 'prd_oil' ? Number(state.oilKgPerLiter) : Number(product.saleToStockFactor)) || 1;
    return Number((quantity * factor).toFixed(6));
  }

  function applyFifoStockDelta(state, product, qty, sign, movementLog) {
    return HasatLogic.applyFifoStockDelta(state.stock, productStockReference(state, product), qty, sign, movementLog);
  }

  function restoreOrderStockMovements(state, movements) {
    const rows = Array.isArray(movements) ? movements : [];
    // Validate the complete ledger before changing any batch. Never invent a new
    // identity for a movement that cannot be traced to its original stock row.
    if (!rows.length || rows.some(movement =>
      !movement || !String(movement.stockId || '').trim() ||
      !(Number(movement.qty) > 0) || !Number.isFinite(Number(movement.qty)) ||
      !String(movement.category || '').trim()
    )) return false;
    for (const movement of rows) {
      const batch = state.stock.find(item => item.id === movement.stockId);
      if (!batch) continue;
      const batchCategory = String(batch.category || '').trim();
      const movementProduct = String(movement.product || movement.category || '').trim();
      const stableIdMatches = movement.productId && batch.productId
        ? String(movement.productId) === String(batch.productId) : false;
      if (movement.productId && batch.productId && !stableIdMatches) return false;
      const categoryMatches = stableIdMatches || (batchCategory && movementProduct && (
        batchCategory === movementProduct ||
        HasatLogic.stockMatches([batch], productStockReference(state, movement.productId || movementProduct)).length > 0 ||
        HasatLogic.stockMatches([{
          productId: movement.productId || null,
          category: movementProduct,
          name: movement.batchName || movement.name || movementProduct
        }], productStockReference(state, batch.productId || batchCategory)).length > 0
      ));
      if (!categoryMatches) return false;
      // A movement with a recorded procurement identity must still point to
      // that exact source batch owner. Missing/changed ownership is not inferred.
      if (movement.procurementId &&
          String(batch.procurementId || '') !== String(movement.procurementId)) return false;
    }
    for (const movement of rows) {
      let batch = state.stock.find(item => item.id === movement.stockId);
      if (!batch) {
        batch = {
          id: movement.stockId,
          productId: movement.productId || null,
          name: movement.batchName || movement.name || movement.category,
          category: movement.product || movement.category,
          qty: 0,
          cost: Number(movement.cost) || 0,
          procurementId: movement.procurementId || null,
          batchCode: movement.batchCode || null,
          batchName: movement.batchName || movement.name || null,
          procurementDate: movement.procurementDate || null,
          supplier: movement.supplier || null
        };
        state.stock.push(batch);
      }
      batch.qty = Number(((Number(batch.qty) || 0) + Number(movement.qty)).toFixed(3));
    }
    return true;
  }

  function returnableContainerRequirements(state, order) {
    const requirements = {};
    if (!order) return requirements;
    for (const line of orderLinesOf(order)) {
      const product = line.product || order.product;
      const productId = String(line.productId || order.productId || '').trim();
      const packageLabel = String(line.pkg || '');
      const packageDefinition = productPackageDefinition(state,
        productId || product, packageLabel, { includeInactive: true }
      );
      const isReturnable = line.packageReturnableSnapshot === true ||
        !!(packageDefinition && packageDefinition.returnable) ||
        HasatLogic.isReturnableContainer(packageLabel);
      if (!isReturnable) continue;
      if (!packageDefinition && line.packageReturnableSnapshot === true) return null;
      const resolvedProduct = productCatalogEntry(state, productId || product, { includeArchived: true });
      const stableProductId = String(productId || (resolvedProduct && resolvedProduct.id) || '').trim();
      if (!stableProductId) return null;
      const packageId = packageDefinition && packageDefinition.id
        ? String(packageDefinition.id) : null;
      // Legacy 80L oil assets predate product/package IDs; keep their exact
      // label mapping while all catalog-defined reusable packages use both IDs.
      if (!packageId && !(stableProductId === 'prd_oil' && HasatLogic.isReturnableContainer(packageLabel))) return null;
      const hasPackageCountSnapshot = line.pkgCount !== null && line.pkgCount !== undefined &&
        line.pkgCount !== '' && Number.isFinite(Number(line.pkgCount)) && Number(line.pkgCount) >= 0;
      const count = hasPackageCountSnapshot
        ? Number(line.pkgCount)
        : (packageDefinition
          ? HasatProductCatalog.packageCount(
            packageDefinition, Number(line.qty) || 0,
            line.saleUnitSnapshot || line.qtyUnit || packageDefinition.saleUnit
          )
          : HasatLogic.getPackageCount(product, Number(line.qty) || 0, packageLabel));
      if (count <= 0) return null;
      const key = stableProductId + '::' + (packageId || ('legacy:' + packageLabel));
      const entry = requirements[key] || (requirements[key] = {
        productId: stableProductId, packageId, package: packageLabel, count: 0
      });
      entry.count += count;
    }
    return Object.values(requirements);
  }

  function returnableAssetMatchesRequirement(asset, requirement) {
    if (!asset || !requirement || asset.package !== requirement.package) return false;
    if (asset.productId || asset.packageId) {
      return String(asset.productId || '') === requirement.productId &&
        String(asset.packageId || '') === String(requirement.packageId || '');
    }
    // Legacy asset rows are intentionally matched by label only for the
    // historical 80L oil returnable-container type.
    return requirement.productId === 'prd_oil' && !requirement.packageId &&
      HasatLogic.isReturnableContainer(requirement.package);
  }

  function returnableAssetsForOrder(state, order) {
    if (!order || !order.id) return [];
    return (state.returnableContainerAssets || []).filter(asset =>
      asset && asset.status === 'with_customer' && asset.currentOrderId === order.id);
  }

  function hasOutstandingReturnableContainersForOrder(state, order) {
    return returnableAssetsForOrder(state, order).length > 0;
  }

  // Sorun yoksa boş metin, varsa gerekçe döner; yarım kalan atamayı çağıran geri alır.
  function assignReturnableContainersForOrder(state, order) {
    const requirements = returnableContainerRequirements(state, order);
    if (!requirements) {
      return 'İade edilebilir ambalajın ürün tanımı veya kapasitesi çözümlenemedi. Sipariş varlık hareketi güvenlik nedeniyle durduruldu.';
    }
    const assets = state.returnableContainerAssets || (state.returnableContainerAssets = []);
    for (const requirement of requirements) {
      const { package: packageLabel, count: required } = requirement;
      const assigned = assets.filter(asset =>
        returnableAssetMatchesRequirement(asset, requirement) &&
        asset.status === 'with_customer' && asset.currentOrderId === order.id).length;
      const missing = Math.max(0, required - assigned);
      const available = assets.filter(asset =>
        returnableAssetMatchesRequirement(asset, requirement) && asset.status === 'available');
      if (available.length < missing) {
        return `${packageLabel} (${requirement.productId}) mevcut işletme varlığında yetersiz. Kullanılabilir: ${available.length}, gerekli: ${missing}. Önce aynı ürün ve ambalaja ait varlığı kaydedin veya iadesini alın.`;
      }
      for (const asset of available.slice(0, missing)) {
        const issuedAt = order.deliveryDate || order.orderDate || HasatLogic.toLocalDateKey(new Date());
        asset.status = 'with_customer';
        asset.currentCustomer = order.customer || '';
        asset.currentOrderId = order.id || null;
        asset.issuedAt = issuedAt;
        asset.returnedAt = null;
        asset.lastCustomer = order.customer || '';
        asset.lastOrderId = order.id || null;
        asset.movements = Array.isArray(asset.movements) ? asset.movements : [];
        asset.movements.push({ type: 'issued', date: issuedAt, customer: order.customer || '',
          orderId: order.id || null, note: 'Sipariş tesliminde işletme malı geri dönüşlü ambalaj müşteriye verildi.' });
      }
    }
    return '';
  }

  // Siparişin stok hareketi, teslimat miktarı ve kârı.

  function orderLinesOf(order) {
    if (Array.isArray(order.lines) && order.lines.length) return order.lines;
    return [{ product: order.product, qty: order.qty, pkg: order.pkg, effectiveQty: order.effectiveQty }];
  }

  // Satış, ürün teslim edilince (konsinyede bayi satışı bildirince) doğar; bütün ekranlar ciro ve alacakta bu tek kuralı kullanır.
  // Konsinye satırları kayıttan türetilir: kayıtta yoktur, kimlikleriyle sipariş aranmaz.
  function salesOrders(state) {
    return HasatLogic.salesRecords(state).filter(order => order.delivery === 'Teslim Edildi');
  }

  function orderParts(state, order) {
    return order.orderGroupId ? state.orders.filter(item => item.orderGroupId === order.orderGroupId) : [order];
  }

  // sign -1 stoktan düşer, 1 geri koyar. { ok, message } döner; olmazsa hiçbir şey değişmez.
  function applyOrderStockDelta(state, order, sign) {
    if (!order || (sign !== 1 && sign !== -1)) return { ok: false, message: '' };
    // Make repeated delivery/edit/delete callbacks idempotent.
    if (sign > 0 && order.stockDeducted !== true) return { ok: true };
    if (sign < 0 && order.stockDeducted === true) return { ok: true };

    const previousStock = structuredClone(state.stock || []);
    const previousPkgStock = structuredClone(state.pkgStock || {});
    const previousReturnableAssets = structuredClone(state.returnableContainerAssets || []);
    const previousMovements = Array.isArray(order.stockMovements)
      ? structuredClone(order.stockMovements) : null;
    const previousDeducted = order.stockDeducted;
    const rollback = () => {
      state.stock = previousStock;
      state.pkgStock = previousPkgStock;
      state.returnableContainerAssets = previousReturnableAssets;
      order.stockDeducted = previousDeducted;
      if (previousMovements) order.stockMovements = previousMovements;
      else delete order.stockMovements;
    };
    const fail = message => { rollback(); return { ok: false, message }; };

    try {
      if (sign > 0 && hasOutstandingReturnableContainersForOrder(state, order)) {
        return fail('Bu siparişin iade bidonu hâlâ müşteride. Önce fiziksel bidon iadesini kaydedin; ardından sipariş düzenlenebilir veya geri alınabilir.');
      }
      const lines = orderLinesOf(order);
      const stockNeeds = new Map();
      const stockLabels = new Map();
      const packageNeeds = new Map();
      for (const line of lines) {
        const product = line.product || order.product;
        const definition = productCatalogEntry(state, line.productId || product, { includeArchived: true });
        const productKey = definition ? definition.id : HasatLogic.getStockCategory(product);
        const stockQty = orderLineStockQty(state, line);
        stockNeeds.set(productKey, (stockNeeds.get(productKey) || 0) + stockQty);
        stockLabels.set(productKey, definition ? definition.name : product);
        const packageLabel = String(line.pkg || '');
        const pkg = calcOrderPkgCost(state, product, line.qty, packageLabel);
        const packageDefinition = productPackageDefinition(state,
          line.productId || product, packageLabel, { includeInactive: true }
        );
        const isReturnable = line.packageReturnableSnapshot === true ||
          !!(packageDefinition && packageDefinition.returnable) ||
          HasatLogic.isReturnableContainer(packageLabel);
        const isPackaging = line.packageIsPackagingSnapshot === undefined
          ? !!packageLabel && packageLabel !== 'Ambalajsız' &&
            !(packageDefinition && packageDefinition.isPackaging === false)
          : line.packageIsPackagingSnapshot === true;
        const hasPackageCountSnapshot = line.pkgCount !== null && line.pkgCount !== undefined &&
          line.pkgCount !== '' && Number.isFinite(Number(line.pkgCount)) && Number(line.pkgCount) >= 0;
        const packageCount = hasPackageCountSnapshot
          ? Number(line.pkgCount)
          : (pkg.count || (packageDefinition
            ? HasatProductCatalog.packageCount(
              packageDefinition, Number(line.qty) || 0,
              line.saleUnitSnapshot || line.qtyUnit || packageDefinition.saleUnit
            ) : 0));
        if (packageLabel && packageCount > 0 && isPackaging && !isReturnable) {
          packageNeeds.set(packageLabel, (packageNeeds.get(packageLabel) || 0) + packageCount);
        }
      }

      if (sign > 0 && Array.isArray(order.stockMovements) && order.stockMovements.length) {
        const restoredByProduct = new Map();
        for (const movement of order.stockMovements) {
          const movementQty = Number(movement && movement.qty);
          if (!Number.isFinite(movementQty) || movementQty <= 0) {
            return fail('Siparişin stok hareketi miktarı geçersiz. Stok güvenliği için geri alma durduruldu.');
          }
          const batch = state.stock.find(item => item.id === movement.stockId);
          const source = batch || {
            productId: movement.productId || null,
            category: movement.category || movement.product,
            name: movement.batchName || movement.name || movement.category || movement.product
          };
          const movementProductId = String(movement.productId || source.productId || '').trim();
          const explicitProduct = String(movement.product || movement.category || '').trim();
          const candidates = [...stockNeeds.keys()].filter(productKey => {
            if (movementProductId && movementProductId !== productKey) return false;
            if (!movementProductId && explicitProduct) {
              const explicitDefinition = productCatalogEntry(state, explicitProduct, { includeArchived: true });
              if (explicitDefinition ? explicitDefinition.id !== productKey : explicitProduct !== productKey) return false;
            }
            return HasatLogic.stockMatches([source], productStockReference(state, productKey)).length > 0;
          });
          if (candidates.length !== 1) {
            return fail('Siparişin stok hareketi ürün kalemleriyle kesin eşleşmiyor. Stok güvenliği için geri alma durduruldu.');
          }
          const product = candidates[0];
          restoredByProduct.set(product, (restoredByProduct.get(product) || 0) + movementQty);
        }
        const quantityMatches = [...stockNeeds.entries()].every(([product, required]) =>
          Math.abs((restoredByProduct.get(product) || 0) - required) <= 0.001) &&
          [...restoredByProduct.keys()].every(product => stockNeeds.has(product));
        if (!quantityMatches) {
          return fail('Siparişin stok hareketi miktarları sipariş kalemleriyle uyuşmuyor. Stok güvenliği için geri alma durduruldu.');
        }
      }

      if (sign < 0) {
        for (const [productKey, required] of stockNeeds) {
          const available = getStockMatches(state, productKey).reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
          if (available + 0.000001 < required) {
            const category = stockLabels.get(productKey) || productKey;
            return fail(category + ' stoğu yetersiz (' + HasatLogic.formatNumber(available) + ' stok birimi / ' + HasatLogic.formatNumber(required) + ' stok birimi). Teslim kaydedilmedi.');
          }
        }
        for (const [key, required] of packageNeeds) {
          const available = Number((state.pkgStock || {})[key]) || 0;
          if (available < required) {
            return fail(`${key} ambalaj stoğu yetersiz (${available} / ${required}). Teslim kaydedilmedi.`);
          }
        }
      }

      if (sign > 0 && Array.isArray(order.stockMovements) && order.stockMovements.length) {
        if (!restoreOrderStockMovements(state, order.stockMovements)) {
          return fail('Siparişin parti bilgileri doğrulanamadı. Stok güvenliği için işlem durduruldu.');
        }
      } else {
        const movements = [];
        for (const line of lines) {
          const product = line.product || order.product;
          const definition = productCatalogEntry(state, line.productId || product, { includeArchived: true });
          const productKey = definition ? definition.id : product;
          const stockQty = orderLineStockQty(state, line);
          if (stockQty > 0 && !applyFifoStockDelta(state, productKey, stockQty, sign, sign < 0 ? movements : undefined)) {
            return fail((definition ? definition.name : product) + ' stok hareketi uygulanamadı.');
          }
        }
        if (sign < 0) order.stockMovements = movements;
      }

      for (const [key, required] of packageNeeds) {
        state.pkgStock = state.pkgStock || {};
        state.pkgStock[key] = Math.max(0, (Number(state.pkgStock[key]) || 0) + sign * required);
      }
      const containerProblem = sign < 0 ? assignReturnableContainersForOrder(state, order) : '';
      if (containerProblem) return fail(containerProblem);
      order.stockDeducted = sign < 0;
      if (sign > 0) delete order.stockMovements;
      return { ok: true };
    } catch (error) {
            console.error('Sipariş stok hareketi geri alındı:', error);
      return fail('');
    }
  }

  function deliveryQuantityProblem(state, lines, quantities, fromOrderForm) {
    let any = false, all = true;
    for (let i = 0; i < lines.length; i += 1) {
      const total = Number(lines[i].qty) || 0, qty = Number(quantities[i]);
      const step = productQuantityStep(state, lines[i].productId || lines[i].product);
      if (!Number.isFinite(qty) || qty < 0 || qty > total + 0.000001) return (lines[i].product || 'Ürün') + ' için teslim edilen miktar 0 ile ' + HasatLogic.formatNumber(total, 3) + ' arasında olmalıdır.';
      const full = Math.abs(qty - total) < 0.000001;
      if (!full && Math.abs(qty / step - Math.round(qty / step)) > 0.000001) return (lines[i].product || 'Ürün') + ' miktarı ' + HasatLogic.formatNumber(step, 3) + ' ve katları olmalıdır.';
      if (qty > 0) any = true;
      if (!full) all = false;
    }
    return !any ? 'En az bir ürün için teslim edilen miktarı girin.' : (all && fromOrderForm ? 'Tüm miktar teslim edildiyse Teslimat alanında “Tamamı teslim edildi” seçin.' : '');
  }

  // Ambalaj gideri, ambalaj stoktan çıktığı andaki güncel birim maliyetle sabitlenir.
  function splitForDelivery(state, order, quantities, deliveryDate) {
    return HasatLogic.splitOrderForDelivery(order, quantities, {
      deliveryDate, remainingId: newOrderId(),
      packageFor: (line, qty) => {
        const pkg = calcOrderPkgCost(state, line.product || order.product, qty, line.pkg);
        return { count: pkg.count, cost: pkg.totalPkg };
      }
    });
  }

  function computeOrderNetProfit(state, order) {
    const lines = orderLinesOf(order);
    let productCost = 0;
    let calculatedPkgCost = 0;
    let listTotal = 0;
    const hasFifoCostRecord = order.stockDeducted && Array.isArray(order.stockMovements) && order.stockMovements.length > 0;
    // Delivered orders must use their own reconciled FIFO movements. Never
    // substitute today's remaining-stock average for a historical sale.
    if (order.delivery === 'Teslim Edildi' &&
        (!HasatLogic.calculateSalesFinancials([order]).costDataComplete)) {
      const saleTotal = Number(order.saleTotal) || 0;
      const linesTotal = lines.reduce((sum, line) => sum +
        Math.max(0, Number(line.qty) || 0) * Math.max(0, Number(line.listUnitPriceSnapshot) || Number(line.unitPrice) || 0), 0);
      const discountPct = linesTotal > 0 ? Math.max(0, ((linesTotal - saleTotal) / linesTotal) * 100) : 0;
      return { net: null, pkgCost: Number(order.pkgCost) || 0,
        ship: Number(order.shippingCost) || 0, discountPct };
    }
    if (hasFifoCostRecord) {
      productCost = order.stockMovements.reduce((sum, movement) => sum + (Number(movement.qty) || 0) * (Number(movement.cost) || 0), 0);
    }
    for (const line of lines) {
      const product = line.product || order.product;
      const qty = Math.max(0, Number(line.qty) || 0);
      if (!hasFifoCostRecord) {
        const matches = getStockMatches(state, product);
        const stockQty = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
        const stockValue = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.cost) || 0), 0);
        const stockCost = stockQty > 0 ? stockValue / stockQty : 0;
        const physicalQty = HasatLogic.orderLinePhysicalQty(line);
        const kgFactor = product === 'Zeytinyağı' ? (Number(state.oilKgPerLiter) || HasatLogic.DEFAULT_OIL_KG_PER_LITRE) : 1;
        productCost += physicalQty * stockCost * kgFactor;
      }
      calculatedPkgCost += calcOrderPkgCost(state, product, qty, line.pkg).totalPkg;
      const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(state, product, line.pkg, qty) || Number(line.unitPrice) || 0;
      listTotal += qty * listUnit;
    }
    const pkgCost = typeof order.pkgCost === 'number' ? order.pkgCost : calculatedPkgCost;
    const saleTotal = Number(order.saleTotal) || 0;
    const discountPct = listTotal > 0 ? Math.max(0, ((listTotal - saleTotal) / listTotal) * 100) : 0;
    const ship = Number(order.shippingCost) || 0;
    const net = saleTotal - productCost - pkgCost - ship;
    return { net, pkgCost, ship, discountPct };
  }

  function getOrderProductMetrics(state, order, productName) {
    const lines = orderLinesOf(order).filter(line => (line.product || order.product) === productName);
    if (!lines.length) return { revenue: 0, net: 0, discountPct: 0 };
    const allLines = orderLinesOf(order);
    const grossOf = line => Math.max(0, Number(line.qty) || 0) * Math.max(0, Number(line.unitPrice) || 0);
    const allGross = allLines.reduce((sum, line) => sum + grossOf(line), 0);
    const selectedGross = lines.reduce((sum, line) => sum + grossOf(line), 0);
    const orderRevenue = Math.max(0, Number(order.saleTotal) || 0);
    const revenue = allLines.length === 1 ? orderRevenue : (allGross > 0 ? orderRevenue * selectedGross / allGross : 0);
    const selectedQty = lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
    const factor = Number(state.oilKgPerLiter) || HasatLogic.DEFAULT_OIL_KG_PER_LITRE;
    const expectedStockQty = lines.reduce((sum, line) => sum + orderLineStockQty(state, line), 0);
    const movements = Array.isArray(order.stockMovements) ? order.stockMovements : [];
    const matchingMovements = movements.filter(m => {
      const batch = state.stock.find(item => item.id === m.stockId);
      const labels = [m.product, m.name, m.category, batch && batch.name, batch && batch.category]
        .filter(Boolean).map(value => String(value).trim());
      return labels.some(value => value === productName || value.startsWith(productName + ' ('));
    });
    const movedQty = matchingMovements.reduce((sum, m) => sum + Math.max(0, Number(m.qty) || 0), 0);
    const hasProductCostException = (Array.isArray(order.costExceptions) ? order.costExceptions : [])
      .some(issue => !issue.product || issue.product === productName);
    const fifoQtyReconciles = Math.abs(movedQty - expectedStockQty) < 0.001;
    const fifoCostComplete = order.stockDeducted === true && expectedStockQty > 0 &&
      matchingMovements.length > 0 && !hasProductCostException &&
      (order.delivery !== 'Teslim Edildi' || fifoQtyReconciles) &&
      matchingMovements.every(m => !m.missingCost && Number.isFinite(Number(m.cost)) && Number(m.cost) > 0);
    let productCost = 0;
    let productCostComplete = fifoCostComplete;
    if (fifoCostComplete) {
      productCost = matchingMovements.reduce((sum, m) =>
        sum + Math.max(0, Number(m.qty) || 0) * Math.max(0, Number(m.cost) || 0), 0);
    } else if (order.delivery !== 'Teslim Edildi') {
      const matches = getStockMatches(state, productName);
      const stockQty = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
      const stockValue = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.cost) || 0), 0);
      const unitCost = stockQty > 0 ? stockValue / stockQty : 0;
      productCost = lines.reduce((sum, line) => {
        const physical = HasatLogic.orderLinePhysicalQty(line);
        const lineFactor = productName === 'Zeytinyağı' ? factor : 1;
        return sum + physical * unitCost * lineFactor;
      }, 0);
      productCostComplete = unitCost > 0;
    }
    const packageCost = lines.reduce((sum, line) => sum + calcOrderPkgCost(state, productName, Number(line.qty) || 0, line.pkg).totalPkg, 0);
    const shippingShare = orderRevenue > 0 ? (Number(order.shippingCost) || 0) * revenue / orderRevenue : 0;
    const listTotal = lines.reduce((sum, line) => sum + (Number(line.listUnitPriceSnapshot) || Number(line.unitPrice) || 0) * (Number(line.qty) || 0), 0);
    const discountPct = listTotal > 0 ? Math.max(0, (listTotal - revenue) / listTotal * 100) : 0;
    return { revenue, net: productCostComplete ? revenue - productCost - packageCost - shippingShare : null, discountPct, selectedQty, productCostComplete };
  }

  // Sipariş ekleme, düzeltme ve birleştirme.

  const newOrderId = () => 'o_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);

  // Kalemlere bakmadan önce formun kendisi denetlenir; ilk eksik söylenir.
  function orderRequestProblem(state, request) {
    if (!request.customer) return refuse('Siparişi kaydetmeden önce müşteri seçin.');
    if (request.deliveryMode === 'partial') {
      const problem = deliveryQuantityProblem(state, request.lines, request.deliverNow, true);
      if (problem) return refuse(problem);
    }
    if (request.payment === 'Kısmen Ödendi' && (!Number.isFinite(request.partialCollected) || request.partialCollected <= 0)) {
      return refuse('Kısmi ödeme seçildi. Tahsil edilen tutarı sıfırdan büyük girin.', 'collected');
    }
    if (request.promisedDate && request.promisedDate < request.orderDate) return refuse('Söz verilen teslim tarihi sipariş tarihinden önce olamaz.');
    if (!Number.isFinite(request.shippingCost) || request.shippingCost < 0) return refuse('Nakliye gideri sıfır veya pozitif, geçerli bir sayı olmalıdır.');
    return request.lines.length ? null : refuse('En az bir sipariş kalemi ekleyin.');
  }

  // Formdaki kalemi kayda çevirir: o günkü birim, çevrim katsayısı, liste fiyatı ve ambalaj maliyeti satırda sabitlenir.
  function orderLineRecord(state, line, source) {
    const definition = productCatalogEntry(state, line.productId || line.product, { includeArchived: true });
    const qty = Number(line.qty), unitPrice = Number(line.unitPrice);
    const step = definition ? Number(definition.quantityStep) || 1 : 1;
    const validStep = Number.isFinite(qty) && Math.abs(qty / step - Math.round(qty / step)) < 0.000001;
    if (!line.product || !Number.isFinite(qty) || qty <= 0 || !validStep || !definition) {
      return refuse('Ürün, miktar ve ürün tanımındaki miktar adımı birbiriyle uyumlu olmalıdır.');
    }
    if (line.unitPrice === '' || line.unitPrice === null || !Number.isFinite(unitPrice) || unitPrice < 0) {
      return refuse('Birim satış fiyatı sıfır veya pozitif, geçerli bir sayı olmalıdır.');
    }
    const original = source.lines[line.sourceIndex] || null;
    const sameAmount = !!original && Math.abs((Number(original.qty) || 0) - qty) < 0.000001 && String(original.pkg || '') === String(line.pkg || '');
    const samePackage = sameAmount && String(original.productId || original.product || source.order.product) === String(definition.id);
    const chosen = productPackageDefinition(state, definition.id, line.pkg);
    const pkg = calcOrderPkgCost(state, line.product, qty, line.pkg);
    // Yeni siparişte ambalaj maliyeti satış günündeki fiyattır. Düzeltmede değişmeyen kalem eski maliyetini korur;
    // maliyeti satır satır yazılmamış eski siparişte ise siparişin eski toplamı geçerli kalır.
    const pkgCostSnapshot = !source.editing ? pkg.totalPkg
      : source.costsRecorded
        ? (sameAmount && String(original.product || source.order.product) === String(line.product) ? Number(original.pkgCostSnapshot) : pkg.totalPkg)
        : (line.pkgCostSnapshot !== undefined && line.pkgCostSnapshot !== null ? Number(line.pkgCostSnapshot) : null);
    const record = {
      ...line,
      productId: definition.id,
      qty: Number(qty.toFixed(3)),
      qtyUnit: definition.saleUnit,
      saleUnitSnapshot: definition.saleUnit,
      saleToStockFactorSnapshot: Number(definition.id === 'prd_oil' ? state.oilKgPerLiter : definition.saleToStockFactor) || 1,
      stockUnitSnapshot: definition.stockUnit,
      listUnitPriceSnapshot: Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(state, line.product, line.pkg, qty),
      pkg: definition.id === 'prd_walnut' ? '' : line.pkg,
      packageIsPackagingSnapshot: samePackage && original.packageIsPackagingSnapshot !== undefined
        ? original.packageIsPackagingSnapshot === true
        : !!(chosen ? chosen.isPackaging !== false : line.pkg && line.pkg !== 'Ambalajsız'),
      packageReturnableSnapshot: samePackage && original.packageReturnableSnapshot !== undefined
        ? original.packageReturnableSnapshot === true
        : !!(chosen && chosen.returnable || HasatLogic.isReturnableContainer(line.pkg)),
      pkgCount: pkg.count,
      pkgCostSnapshot
    };
    delete record.deliverNow;
    delete record.sourceIndex;
    if (definition.id === 'prd_oil') record.effectiveQty = record.qty;
    return { ok: true, line: record };
  }

  function dayNumber(key) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return NaN;
    const [y, m, d] = key.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  }

  // Birleştirme yalnız kullanıcı isterse yapılır; aynı gün, yoksa bir gün önceki teslim edilmiş sipariş önerilir.
  // Bekleyen veya parçalı siparişler önerilmez; yoksa teslimat ilerlemesi karışırdı.
  function recentOrderToMerge(state, { customer, orderDate, dealerSale }) {
    const nameKey = value => String(value || '').trim().toLocaleLowerCase('tr-TR'), wanted = nameKey(customer), newDay = dayNumber(orderDate);
    const find = daysAgo => state.orders.findIndex(item => {
      if (dealerSale ? (!item.dealerSale || nameKey(item.dealerName) !== wanted) : !!item.dealerSale) return false;
      if (nameKey(item.customer) !== wanted) return false;
      if (item.delivery !== 'Teslim Edildi' || item.orderGroupId || !item.stockDeducted) return false;
      return newDay - dayNumber(item.orderDate || (item.createdAt || '').slice(0, 10)) === daysAgo;
    });
    const sameDay = find(0), index = sameDay >= 0 ? sameDay : find(1);
    return index >= 0 ? { index, order: state.orders[index], sameDay: sameDay >= 0 } : null;
  }

  // Tahsil edilen toplam: düzeltmede yazılan tutar geçerlidir, birleştirmede önceki tahsilata eklenir.
  function orderCollection(request, saleTotal, incomingTotal, alreadyCollected) {
    const paidOf = total => request.payment === 'Ödendi' ? total : (request.payment === 'Kısmen Ödendi' ? request.partialCollected : 0);
    const amount = request.editing ? paidOf(saleTotal) : Math.min(saleTotal, alreadyCollected + paidOf(incomingTotal));
    if (!Number.isFinite(amount) || amount < 0 || amount > saleTotal + 0.005) return refuse('Tahsil edilen tutar sipariş toplamı ile uyumlu olmalıdır.');
    if (request.payment === 'Kısmen Ödendi' && (amount <= 0 || amount + 0.005 >= saleTotal)) {
      return refuse(request.editing
        ? 'Kısmi ödeme, sipariş toplamından düşük olmalıdır. Tamamı tahsil edildiyse Ödendi seçin.'
        : 'Kısmi ödeme tutarı, mevcut tahsilatla birlikte sipariş toplamından düşük olmalıdır. Tamamı tahsil edildiyse Ödendi seçin.', 'collected');
    }
    return { ok: true, amount, payment: amount + 0.005 >= saleTotal ? 'Ödendi' : (amount > 0 ? 'Kısmen Ödendi' : 'Ödenmedi') };
  }

  // Düzeltmede yazılan tarih geçerlidir; birleştirmede önceki siparişin tarihi korunur.
  function orderDates(request, oldOrder) {
    const saved = oldOrder && oldOrder.orderDate || '';
    const orderDate = request.editing && request.typedOrderDate ? request.typedOrderDate : saved || request.orderDate;
    const start = oldOrder && (oldOrder.mergeWindowStart || saved) || request.orderDate;
    const end = oldOrder && (oldOrder.mergeWindowEnd || saved) || request.orderDate;
    if (request.editing && start === end) return { orderDate, mergeWindowStart: orderDate, mergeWindowEnd: orderDate };
    const added = request.editing ? orderDate : request.orderDate;
    return { orderDate, mergeWindowStart: [start, added].sort()[0], mergeWindowEnd: [end, added].sort()[1] };
  }

  function buildOrder(state, request, lines, oldOrder) {
    const joined = oldOrder && !request.editing ? oldOrder : null; // birleştirilen önceki sipariş
    const incomingTotal = Number(lines.reduce((sum, line) => sum + (Number(line.qty) || 0) * (Number(line.unitPrice) || 0), 0).toFixed(2));
    const saleTotal = Number(((joined ? Number(joined.saleTotal) || 0 : 0) + incomingTotal).toFixed(2));
    const collection = orderCollection(request, saleTotal, incomingTotal, oldOrder ? HasatLogic.getOrderCollected(oldOrder) : 0);
    if (!collection.ok) return collection;
    const incomingPkgCost = lines.reduce((sum, line) => sum + (Number.isFinite(Number(line.pkgCostSnapshot))
      ? Math.max(0, Number(line.pkgCostSnapshot)) : calcOrderPkgCost(state, line.product, line.qty, line.pkg).totalPkg), 0);
    // Satır maliyeti yazılmamış eski siparişin toplamı, yalnız düzeltildi diye yeniden hesaplanmaz.
    const pkgCost = request.editing && oldOrder && !lines.every(line => isRecordedCost(line.pkgCostSnapshot))
      ? (Number(oldOrder.pkgCost) || 0) : (joined ? Number(joined.pkgCost) || 0 : 0) + incomingPkgCost;
    const allLines = joined ? [...orderLinesOf(joined), ...lines] : lines, first = allLines[0];
    const firstProduct = productCatalogEntry(state, first.product, { includeArchived: true }) || {};
    const dates = orderDates(request, oldOrder), delivered = request.deliveryMode !== 'none';
    const order = {
      ...(oldOrder || {}),
      id: oldOrder ? oldOrder.id : newOrderId(),
      customer: request.customer,
      note: request.editing ? request.note : [oldOrder && oldOrder.note, request.note].filter(Boolean).join(' | ').slice(0, 200),
      lines: allLines,
      product: first.product,
      productId: first.productId || firstProduct.id || null,
      qty: Number(first.qty) || 0,
      qtyUnit: first.qtyUnit || productSaleUnit(state, first.product),
      saleUnitSnapshot: first.saleUnitSnapshot || first.qtyUnit || productSaleUnit(state, first.product),
      saleToStockFactorSnapshot: Number(first.saleToStockFactorSnapshot) || 1,
      stockUnitSnapshot: first.stockUnitSnapshot || firstProduct.stockUnit || 'kg',
      pkg: first.product === 'Ceviz' ? 'Ambalaj seçimi yok' : (first.pkg || 'Standart'),
      pkgCount: allLines.reduce((sum, line) => sum + (Number(line.pkgCount) || 0), 0),
      pkgCost,
      shippingCost: (joined ? Number(joined.shippingCost) || 0 : 0) + request.shippingCost,
      ...dates,
      deliveryDate: delivered ? (request.deliveryDate || (oldOrder && oldOrder.deliveryDate) || request.orderDate) : '',
      delivery: delivered ? 'Teslim Edildi' : 'Teslim Edilmedi',
      payment: collection.payment,
      saleTotal,
      collectedAmount: Number(collection.amount.toFixed(2)),
      discountPct: 0,
      stockDeducted: oldOrder ? !!oldOrder.stockDeducted : false,
      createdAt: oldOrder && oldOrder.createdAt ? oldOrder.createdAt : request.now.toISOString(),
      ...(request.dealerMeta || {})
    };
    if (!delivered) order.awaitingDelivery = true; else delete order.awaitingDelivery;
    if (request.promisedDate) order.promisedDate = request.promisedDate;
    else if (request.deliveryMode !== 'full') delete order.promisedDate;
    HasatLogic.setOrderCollected(order, collection.amount,
      { date: request.editing ? HasatLogic.toLocalDateKey(request.now) : request.orderDate }, oldOrder);
    HasatLogic.applyOrderHeaderSummary(order);
    return { ok: true, order };
  }

  // Yeni sipariş, düzeltme ve birleştirme. Verilen kayda dokunmaz; üç yanıttan biri döner:
  // { ok: false, message, field }: kaydedilmedi, gerekçesi budur.
  // { ok: false, ask: { order, sameDay } }: önceki siparişe eklensin mi diye kullanıcıya sorulmalı.
  // { ok: true, state, message, order, remaining, outcome }: yeni kayıt; outcome 'new', 'edited' veya 'merged'.
  function placeOrder(state, input) {
    const now = input.now || new Date(), deliveryMode = input.deliveryMode, lines = Array.isArray(input.lines) ? input.lines : [];
    const request = {
      ...input, now, lines,
      editing: !!input.editingOrderId,
      customer: String(input.customer || '').trim(),
      note: String(input.note || '').trim().slice(0, 100),
      deliverNow: lines.map(line => Number(line.deliverNow) || 0),
      payment: ['Kısmen Ödendi', 'Ödendi'].includes(input.payment) ? input.payment : 'Ödenmedi',
      partialCollected: Number(input.partialCollected),
      shippingCost: Number(input.shippingCost),
      orderDate: input.typedOrderDate || HasatLogic.toLocalDateKey(now),
      promisedDate: deliveryMode === 'full' ? '' : input.promisedDate
    };
    const problem = orderRequestProblem(state, request);
    if (problem) return problem;

    let index = request.editing ? state.orders.findIndex(item => item.id === input.editingOrderId) : -1;
    const edited = index >= 0 ? state.orders[index] : null, editedLines = edited ? orderLinesOf(edited) : [];
    const source = {
      editing: request.editing, order: edited, lines: editedLines,
      costsRecorded: editedLines.length > 0 && editedLines.every(line => isRecordedCost(line.pkgCostSnapshot))
    };
    const records = [];
    for (const line of lines) {
      const result = orderLineRecord(state, line, source);
      if (!result.ok) return result;
      records.push(result.line);
    }

    let outcome = edited ? 'edited' : 'new';
    const recent = !edited && deliveryMode === 'full'
      ? recentOrderToMerge(state, { ...request, dealerSale: !!(input.dealerMeta && input.dealerMeta.dealerSale) }) : null;
    if (recent) {
      const answer = input.mergeAnswer;
      if (!answer || answer.id !== recent.order.id) return { ok: false, message: '', ask: { order: recent.order, sameDay: recent.sameDay } };
      if (answer.merge) { index = recent.index; outcome = 'merged'; }
    }

    const book = structuredClone(state), oldOrder = index >= 0 ? book.orders[index] : null;
    const savedDate = oldOrder && oldOrder.orderDate || '';
    const built = buildOrder(book, request, records, oldOrder);
    if (!built.ok) return built;
    let order = built.order, remaining = null;
    if (oldOrder && oldOrder.stockDeducted) {
      if (!applyOrderStockDelta(book, oldOrder, 1).ok) return refuse('Eski siparişin stok hareketi geri alınamadı; kayıt değiştirilmedi.');
      // Yeni kayıt eskisinden kopyalandı; eski düşüm işareti silinir ki kalemler stoktan bir kez düşsün.
      order.stockDeducted = false;
      delete order.stockMovements;
    }
    if (deliveryMode === 'partial') {
      const parts = splitForDelivery(book, order, request.deliverNow, order.deliveryDate);
      order = parts.delivered;
      remaining = parts.remaining;
    }
    if (deliveryMode === 'none') {
      order.stockDeducted = false;
      delete order.stockMovements;
    } else {
      const moved = applyOrderStockDelta(book, order, -1);
      if (!moved.ok) return refuse(moved.message);
    }
    if (oldOrder) book.orders[index] = order; else book.orders.unshift(order);
    if (remaining) book.orders.splice(book.orders.indexOf(order) + 1, 0, remaining);
    // Parçalı teslimatın kayıtları tek siparişe aittir; düzeltilen sipariş tarihi hepsine yazılır.
    if (request.editing && order.orderDate !== savedDate) orderParts(book, order).forEach(part => { part.orderDate = order.orderDate; });
    return { ok: true, state: book, order, remaining, outcome, message: orderSavedText(state, request, outcome, !!remaining) };
  }

  function orderSavedText(state, request, outcome, split) {
    const dealer = !!(request.dealerMeta && request.dealerMeta.dealerSale), estimate = estimateOrder(state, request);
    const text = split ? 'Teslim edilen kısım stoktan düşüldü; kalan kısım bekleyen teslimat olarak kaydedildi.'
      : request.deliveryMode === 'none' ? 'Sipariş, teslim bekliyor olarak kaydedildi; stok düşülmedi.'
        : outcome === 'new' ? (dealer ? 'Bayi net satışı sipariş olarak kaydedildi.' : 'Sipariş kaydedildi; stok güncellendi.')
          : outcome === 'merged' ? (dealer ? 'Bayi net satışı, bayinin önceki siparişine eklendi.' : 'Kalemler, müşterinin önceki siparişine eklendi.')
            : dealer ? 'Bayi satışı düzeltildi; stok ve tutar güncellendi.' : 'Sipariş güncellendi.';
    return text + (estimate.known && estimate.profit < -0.005 ? ' Dikkat: bu satış ' + money(-estimate.profit) + ' zararına.' : '');
  }

  // Kaydedilmemiş siparişin tahmini kârı; kayıttaki miktar çevrimi, FIFO sırası ve ambalaj hesabıyla aynıdır.
  function estimateOrder(state, { lines, shippingCost, editingOrderId }) {
    const editing = editingOrderId ? findOrder(state, editingOrderId) : null;
    return HasatLogic.estimateOrderProfit({
      stock: state.stock, shipping: Number(shippingCost) || 0, returned: editing && editing.stockDeducted ? editing.stockMovements : [],
      lines: lines.map(line => {
        const reference = line.productId || line.product, pack = calcOrderPkgCost(state, line.product, line.qty, line.pkg), saved = editing && Number.isFinite(line.pkgCostSnapshot);
        const packageCost = saved ? line.pkgCostSnapshot : pack.totalPkg, spent = pack.packageKey && !pack.returnable && pack.count > 0;
        return { product: productStockReference(state, reference), label: productCatalogEntry(state, reference, { includeArchived: true })?.name || line.product, qty: Number(line.qty) || 0, stockQty: orderLineStockQty(state, line),
          revenue: (Number(line.qty) || 0) * (Number(line.unitPrice) || 0), packageLabel: line.pkg, packageCost: spent && !(packageCost > 0) ? null : packageCost };
      })
    });
  }

  // Kayıtlı siparişin düzenleme taslağı: formun ve bayi satışı düzeltmesinin başlangıç değerleri.
  function orderDraft(state, order) {
    if (hasOutstandingReturnableContainersForOrder(state, order)) return refuse('Bu siparişteki 80L iade bidonu henüz müşteride. Önce bidon iadesini kaydedin; sonra siparişi düzenleyebilirsiniz.');
    const saved = orderLinesOf(order), qtyOf = line => Number(line.qty) || Number(order.qty) || 1;
    // Fiyatı yazılmamış eski kalem, toplamın açıklanmayan kısmını alır; toplam tamsa 0 TL hediye fiyatıdır.
    const unpriced = (Number(order.saleTotal) || 0) - saved.reduce((sum, line) => sum + qtyOf(line) * (Number(line.unitPrice) || 0), 0);
    const lines = saved.map((line, sourceIndex) => {
      const product = line.product || order.product, qty = qtyOf(line), pkg = line.pkg || '';
      const unitPrice = Number(line.unitPrice) || (unpriced > 0.01 ? unpriced / Math.max(1, qty) : 0);
      return { ...line, sourceIndex, product, qty, qtyUnit: line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg'), pkg, unitPrice,
        listUnitPriceSnapshot: Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(state, product, pkg, qty), discountPct: unitPrice === 0 ? 100 : Number(line.discountPct) || 0 };
    });
    return { ok: true, lines, customer: order.customer || '', note: order.note || '', payment: order.payment || 'Ödenmedi',
      partialCollected: HasatLogic.getOrderCollected(order).toFixed(2), shippingCost: order.shippingCost || 0,
      typedOrderDate: order.orderDate || (order.createdAt || '').slice(0, 10), deliveryDate: order.deliveryDate || '', promisedDate: HasatLogic.promisedDay(order),
      deliveryMode: order.delivery === 'Teslim Edildi' ? 'full' : 'none' };
  }

  // Kayıtlı siparişte teslimat, söz verilen gün, tahsilat, bidon iadesi ve silme.

  const findOrder = (state, orderId) => (state.orders || []).find(item => item.id === orderId);

  // Teslim edilen miktar siparişin tamamı değilse kalan kısım bekleyen ayrı kayıt olur.
  function deliverOrder(state, orderId, { quantities, date, promisedDate }) {
    return change(state, book => {
      const index = book.orders.findIndex(item => item.id === orderId), order = book.orders[index];
      if (!order || order.stockDeducted) return refuse('');
      const problem = deliveryQuantityProblem(book, orderLinesOf(order), quantities);
      if (problem) return refuse(problem);
      const { delivered, remaining } = splitForDelivery(book, order, quantities, date);
      if (remaining) { if (promisedDate) remaining.promisedDate = promisedDate; else delete remaining.promisedDate; }
      const moved = applyOrderStockDelta(book, delivered, -1);
      if (!moved.ok) return refuse(moved.message);
      book.orders.splice(index, 1, ...[delivered, remaining].filter(Boolean));
      return done(remaining ? 'Kısmi teslimat kaydedildi; kalan kısım bekliyor.' : 'Teslimat kaydedildi; stok güncellendi.');
    });
  }

  function undoDelivery(state, orderId) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order || !order.stockDeducted) return refuse('');
      const moved = applyOrderStockDelta(book, order, 1);
      if (!moved.ok) return refuse(moved.message);
      order.delivery = 'Teslim Edilmedi';
      order.awaitingDelivery = true;
      order.deliveryDate = '';
      return done('Teslimat geri alındı; ürün ve ambalaj stoğa döndü.');
    });
  }

  function setPromisedDate(state, orderId, day) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      if (day && !isDay(day)) return refuse('Geçerli bir tarih seçin.');
      if (day && day < String(order.orderDate || '')) return refuse('Söz verilen teslim tarihi sipariş tarihinden önce olamaz.');
      if (day) order.promisedDate = day; else delete order.promisedDate;
      return done(day ? 'Söz verilen teslim tarihi: ' + HasatLogic.formatDate(day) + '.' : 'Söz verilen teslim tarihi kaldırıldı.');
    });
  }

  function setDeliveryDate(state, orderId, day) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      order.deliveryDate = day;
      return done();
    });
  }

  // Parçalı siparişte önce teslim edilmiş kısmın alacağı kapanır; artan tutar bekleyen kısma ön ödeme olur.
  function addOrderPayment(state, orderId, { amount, date, note }) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      const parts = orderParts(book, order), receivable = HasatLogic.summarizeOrderParts(parts).receivable, paid = Math.round(Number(amount) * 100) / 100;
      if (!Number.isFinite(paid) || paid <= 0 || paid > receivable + 0.004) return refuse('Tutar sıfırdan büyük olmalı ve kalan ' + money(receivable) + ' tutarını aşmamalıdır.');
      let left = paid;
      for (const part of parts.sort((a, b) => (a.delivery === 'Teslim Edildi' ? 0 : 1) - (b.delivery === 'Teslim Edildi' ? 0 : 1))) {
        const collected = HasatLogic.getOrderCollected(part), share = Math.min(left, Math.max(0, (Number(part.saleTotal) || 0) - collected));
        if (share < 0.005) continue;
        HasatLogic.setOrderCollected(part, collected + share, { date, note: String(note || '').trim() });
        left -= share;
      }
      return done('Tahsilat kaydedildi: ' + money(paid));
    });
  }

  function setOrderPaymentStatus(state, orderId, status) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      const collected = HasatLogic.getOrderCollected(order), total = Number(order.saleTotal) || 0;
      if (status === 'Kısmen Ödendi' && (collected <= 0 || collected + 0.005 >= total)) {
        return refuse('Kısmen ödendi durumunu seçmek için önce Tahsil Edilen alanına geçerli bir tutar girin.');
      }
      HasatLogic.setOrderCollected(order, status === 'Ödendi' ? total : (status === 'Kısmen Ödendi' ? collected : 0));
      order.payment = status;
      return done();
    });
  }

  function setOrderCollectedTotal(state, orderId, amount) {
    return change(state, book => {
      const order = findOrder(book, orderId), total = Number(amount);
      if (!order) return refuse('');
      if (!Number.isFinite(total) || total < 0 || total > positive(order.saleTotal) + 0.005) return refuse('Tahsilat tutarı sıfır ile sipariş toplamı arasında olmalıdır.');
      HasatLogic.setOrderCollected(order, total);
      return done();
    });
  }

  function returnContainers(state, orderId, day) {
    return change(state, book => {
      const order = findOrder(book, orderId), assets = returnableAssetsForOrder(book, order);
      if (!assets.length) return refuse('Bu siparişe bağlı, müşteride görünen iade bidonu bulunamadı.');
      for (const asset of assets) {
        Object.assign(asset, { status: 'available', returnedAt: day, lastCustomer: asset.currentCustomer || order.customer || '', lastOrderId: order.id,
          currentCustomer: null, currentOrderId: null, issuedAt: null, movements: Array.isArray(asset.movements) ? asset.movements : [] });
        asset.movements.push({ type: 'returned', date: day, customer: order.customer || '', orderId: order.id, note: 'Müşteriden fiziksel iade alındı.' });
      }
      return done('İade bidonu depoya geri alındı olarak kaydedildi.');
    });
  }

  function deleteOrder(state, orderId) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      if (hasOutstandingReturnableContainersForOrder(book, order)) return refuse('Sipariş silinemez: 80L iade bidonu hâlâ müşteride. Önce fiziksel iade kaydını yapın.');
      if (order.stockDeducted && !applyOrderStockDelta(book, order, 1).ok) return refuse('Sipariş silinmedi; stok geri yükleme işlemi başarısız.');
      book.orders = book.orders.filter(item => item.id !== orderId);
      return done(order.dealerSale ? 'Bayi satışı silindi; ürün ve ambalaj stoğa geri alındı.' : 'Sipariş silindi.');
    });
  }

  // Müşteri iadesi: satılabilir ürün aynı partiye ve ambalaj stoğuna döner, satılamayan ürün fire kaydı olur.

  const packageCountOf = (state, order) => (line, qty) => calcOrderPkgCost(state, line.product || order.product, qty, line.pkg).count;

  // İadeden önce: siparişin kalemleri ve stok izi olmadığı için partisi kullanıcıya sorulacak olanlar.
  function returnSource(state, orderId) {
    const order = findOrder(state, orderId);
    if (!order || order.delivery !== 'Teslim Edildi') return refuse('');
    if (hasOutstandingReturnableContainersForOrder(state, order)) return refuse('Bu siparişin iade bidonu müşteride görünüyor. Önce “Bidon iade alındı” kaydını yapın.');
    const lines = orderLinesOf(order), untraced = [];
    try {
      HasatLogic.splitOrderForReturn(order, lines.map(line => line.qty), { stockQtyOf: line => orderLineStockQty(state, line),
        untracedMovement: (line, qty) => { untraced.push(line); return { stockId: 'deneme', qty }; } });
    } catch (error) { return refuse(error.message); }
    const toAsk = (order.stockDeducted === true ? untraced : []).map(line => ({ line, batches: getStockMatches(state, line.productId || line.product || order.product) }));
    const noBatch = toAsk.find(item => !item.batches.length);
    if (noBatch) return refuse((noBatch.line.product || order.product) + ' için iadenin bağlanacağı stok partisi yok. Önce bu ürünün tedarik kaydını ekleyin.');
    return { ok: true, order, lines, untraced: toAsk };
  }

  // batches: partisi bilinmeyen ürünün anahtarı → seçilen stok partisinin kimliği.
  function returnItems(state, orderId, quantities, { resellable, date, reason, batches = new Map() }) {
    return change(state, book => {
      const index = book.orders.findIndex(item => item.id === orderId), order = book.orders[index];
      if (!order || order.delivery !== 'Teslim Edildi') return refuse('');
      const tracked = order.stockDeducted === true, lines = orderLinesOf(order), countOf = packageCountOf(book, order);
      const problem = deliveryQuantityProblem(book, lines, quantities);
      if (problem) return refuse(problem.replace('teslim edilen miktarı', 'iade miktarını').replace('teslim edilen miktar', 'iade miktarı'));
      const broken = lines.find((line, i) => quantities[i] > 0 && line.productId !== 'prd_walnut' && line.product !== 'Ceviz' &&
        countOf(line, quantities[i]) + countOf(line, Number(line.qty) - quantities[i]) !== countOf(line, line.qty));
      if (broken) return refuse((broken.product || 'Ürün') + ' için iade miktarı tam ambalaj olmalıdır (' + broken.pkg + ').');
      const untracedMovement = (line, qty) => {
        if (!tracked) return { stockId: 'stok-dışı', qty, cost: 0 };
        const batch = book.stock.find(item => item.id === batches.get(line.productId || line.product));
        return batch ? { stockId: batch.id, productId: batch.productId || line.productId || null, name: batch.name, category: batch.category, cost: Number(batch.cost) || 0, qty,
          procurementId: batch.procurementId || null, batchCode: batch.batchCode || null, batchName: batch.batchName || batch.name || null, procurementDate: batch.procurementDate || null, supplier: batch.supplier || null } : null;
      };
      let parts;
      try { parts = HasatLogic.splitOrderForReturn(order, quantities, { date, stockQtyOf: line => orderLineStockQty(book, line), packageCountOf: countOf, untracedMovement }); }
      catch (error) { return refuse(error.message); }

      const stamp = recordStamp(), restored = tracked && resellable ? parts.returnedLines.flatMap(item => item.stockMovements) : [];
      const undo = { order: structuredClone(order), index, restored: structuredClone(restored), packages: [], wasteLogs: [], expenseId: '', kept: null };
      if (restored.length && !restoreOrderStockMovements(book, restored)) return refuse('İade edilen ürünün stok partisi doğrulanamadı; hiçbir kayıt değişmedi.');
      const summary = [];
      parts.returnedLines.forEach((item, i) => {
        const { line, qty } = item, count = returnedPackageCount(book, order, item);
        summary.push((line.product || order.product) + ' ' + num(qty, 3) + ' ' + (line.qtyUnit || productSaleUnit(book, line.product || order.product)) + (line.pkg ? ' (' + line.pkg + ')' : ''));
        if (!tracked) return;
        if (!resellable) { undo.wasteLogs.push(returnedAsWaste(book, order, item, count, date, 'w_' + stamp + '_' + i)); return; }
        if (count > 0) { addPackages(book, line.pkg, count); undo.packages.push([line.pkg, count]); }
      });
      const shipping = Number(order.shippingCost) || 0;
      // Tüm sipariş iade edilirse satış kalkar, ama ödenmiş kargo gerçek bir giderdir ve kaybolmaz.
      if (!parts.kept && shipping > 0) {
        book.operatingExpenses = book.operatingExpenses || [];
        undo.expenseId = 'expense_' + stamp;
        book.operatingExpenses.push({ id: undo.expenseId, date, name: 'İade edilen siparişin kargosu', amount: shipping, note: order.customer || '' });
      }
      if (parts.kept) undo.kept = { mark: orderMark(parts.kept), paymentIds: (parts.kept.payments || []).map(row => row.id) };
      book.customerReturns = [{ id: 'ret_' + stamp, orderId, orderDate: order.orderDate || '', date, customer: order.customer || '', summary: summary.join(' + '), amount: parts.amount, refund: parts.refund, resellable,
        stockChanged: tracked, full: !parts.kept, reason: String(reason || '').trim().slice(0, 100), undo }, ...(Array.isArray(book.customerReturns) ? book.customerReturns : [])];
      book.orders.splice(index, 1, ...(parts.kept ? [parts.kept] : []));
      return done('İade: ' + money(parts.amount) + ' satıştan düştü' + (parts.refund > 0 ? '; müşteriye geri ödenen ' + money(parts.refund) : '') +
        (!tracked ? '. Stok değişmedi.' : resellable ? '. Ürün stoğa döndü.' : '. Ürün fireye yazıldı.'));
    });
  }

  function returnedPackageCount(state, order, { line, packageCount }) {
    const pack = productPackageDefinition(state, line.productId || line.product || order.product, line.pkg || '', { includeInactive: true });
    const returnable = line.packageReturnableSnapshot === true || !!(pack && pack.returnable) || HasatLogic.isReturnableContainer(line.pkg || '');
    const isPackaging = !!line.pkg && line.pkg !== 'Ambalajsız' && (line.packageIsPackagingSnapshot === undefined ? !(pack && pack.isPackaging === false) : line.packageIsPackagingSnapshot === true);
    return isPackaging && !returnable ? packageCount : 0;
  }

  // Stok zaten satışta düşmüştü; çıkış hareketi siparişten fire kaydına taşınır, stok ikinci kez düşmez.
  function returnedAsWaste(book, order, { line, qty, stockMovements, packageCost }, count, date, id) {
    const product = line.product || order.product, unit = line.qtyUnit || productSaleUnit(book, product);
    const definition = productCatalogEntry(book, line.productId || product, { includeArchived: true });
    const productCost = stockMovements.reduce((sum, row) => sum + Number(row.qty) * (Number(row.cost) || 0), 0);
    const factor = Number(line.saleToStockFactorSnapshot) || (definition && definition.id === 'prd_oil' ? Number(book.oilKgPerLiter) : Number(definition && definition.saleToStockFactor)) || 1;
    const log = {
      id, date, type: 'Fire', personName: (order.customer || 'Müşteri') + ' (iade)', product, productId: definition ? definition.id : null,
      saleUnitSnapshot: unit, saleToStockFactorSnapshot: factor, stockUnitSnapshot: definition ? definition.stockUnit : 'kg',
      package: count > 0 ? line.pkg : 'Ambalajsız', packageCount: count, qty, qtyUnit: unit,
      stockQty: Number(stockMovements.reduce((sum, row) => sum + Number(row.qty), 0).toFixed(3)),
      costImpact: Number((productCost + packageCost).toFixed(2)), productCostImpact: Number(productCost.toFixed(2)), packageCostImpact: packageCost,
      stockMovements: stockMovements.map(row => ({ ...row }))
    };
    book.wasteLogs = [log, ...(book.wasteLogs || [])];
    return { id, mark: wasteMark(log) };
  }

  // İadeyi geri alma: iade edilen miktar, tutar, ambalaj ve fire kaydı birebir eski hâline döner.
  // İadeden sonra ilgili kayıt değiştiyse tahmin yürütülmez, işlem durur.
  function movementMark(rows) {
    return (rows || []).reduce((map, row) => ({ ...map, [row.stockId]: Number(((map[row.stockId] || 0) + Number(row.qty)).toFixed(3)) }), {});
  }
  function orderMark(order) {
    return JSON.stringify([order.delivery, Number(order.saleTotal), orderLinesOf(order).map(line => [line.product, line.pkg || '', Number(line.qty)]), Object.entries(movementMark(order.stockMovements)).sort()]);
  }
  function wasteMark(log) {
    return JSON.stringify([log.product, Number(log.qty), Number(log.packageCount), Object.entries(movementMark(log.stockMovements)).sort()]);
  }

  function undoReturn(state, returnId) {
    return change(state, book => {
      const record = (book.customerReturns || []).find(item => item.id === returnId), undo = record && record.undo;
      if (!undo) return refuse('');
      const stop = message => refuse('İade geri alınamadı: ' + message + ' Hiçbir kayıt değişmedi.');
      const index = book.orders.findIndex(item => item.id === record.orderId), current = book.orders[index];
      if (undo.kept ? !current || orderMark(current) !== undo.kept.mark : current) return stop('sipariş iadeden sonra değişmiş. Aynı siparişte daha yeni bir iade varsa önce onu geri alın.');
      const batchOf = id => book.stock.find(item => item.id === id), needs = Object.entries(movementMark(undo.restored));
      if (needs.some(([id, qty]) => !(Number((batchOf(id) || {}).qty) + 0.0005 >= qty))) return stop('stoğa dönen ürün yeniden satılmış veya partisi değişmiş.');
      const packs = undo.packages.reduce((map, [name, count]) => ({ ...map, [name]: (map[name] || 0) + count }), {});
      if (Object.entries(packs).some(([name, count]) => !(Number(book.pkgStock[name]) >= count))) return stop('stoğa dönen ambalaj yeniden kullanılmış.');
      const logs = undo.wasteLogs.map(item => ({ ...item, log: (book.wasteLogs || []).find(log => log.id === item.id) }));
      if (logs.some(item => !item.log || wasteMark(item.log) !== item.mark)) return stop('iadenin fire kaydı sonradan düzenlenmiş.');

      const restored = structuredClone(undo.order);
      for (const [id, qty] of needs) { const batch = batchOf(id); batch.qty = Math.max(0, Number((Number(batch.qty) - qty).toFixed(3))); }
      for (const [name, count] of Object.entries(packs)) book.pkgStock[name] -= count;
      book.wasteLogs = (book.wasteLogs || []).filter(log => !undo.wasteLogs.some(item => item.id === log.id));
      if (undo.expenseId) book.operatingExpenses = (book.operatingExpenses || []).filter(item => item.id !== undo.expenseId);
      if (current) {
        // İadeden sonra yazılan not, tarih ve tahsilatlar korunur.
        for (const key of ['customer', 'note', 'shippingCost', 'orderDate', 'deliveryDate', 'paymentTerm', 'dueDate']) if (key in current) restored[key] = current[key];
        for (const row of HasatLogic.getOrderPayments(current).filter(row => !undo.kept.paymentIds.includes(row.id))) {
          HasatLogic.setOrderCollected(restored, HasatLogic.getOrderCollected(restored) + Number(row.amount), row);
        }
        book.orders[index] = restored;
      } else book.orders.splice(Math.min(undo.index, book.orders.length), 0, restored);
      book.customerReturns = book.customerReturns.filter(item => item.id !== returnId);
      return done('İade geri alındı; sipariş, tahsilat ve stok iade öncesine döndü.');
    });
  }

  // Satış dışı çıkışlar: fire, numune, hediye.

  const WASTE_TYPES = ['Fire', 'Hediye', 'Numune'], EMPTY_BOTTLE = 'Boş 750 ml Cam Şişe', EMPTY_BOTTLE_ID = '__empty_bottle__';
  const movementCost = movements => movements.reduce((sum, movement) => sum + (Number(movement.qty) || 0) * (Number(movement.cost) || 0), 0);
  const saleFactor = (state, definition) => Number(definition.id === 'prd_oil' ? state.oilKgPerLiter : definition.saleToStockFactor) || 1;

  // Poşetin içi değişir; fire ve hediye çıkışında poşetli miktar elle yazılır.
  function wastePackageCapacity(name) { return name === 'Poşet' ? 0 : HasatLogic.knownPackageCapacity(name); }

  function recordWaste(state, input) {
    return change(state, book => {
      const { type, product } = input, qty = Number(input.qty), pkg = input.package || 'Ambalajsız', personName = String(input.personName || '').trim();
      const definition = productCatalogEntry(book, product, { includeArchived: true }), isEmptyBottle = type === 'Hediye' && product === EMPTY_BOTTLE;
      const packageCount = pkg === 'Ambalajsız' ? 0 : (isAutoBag(definition, pkg) ? autoBagCount(book, definition, qty) : Math.max(1, Math.floor(Number(input.packageCount) || 0)));
      const step = definition ? Number(definition.quantityStep) || 1 : 1, validStep = packageCount > 0 || Math.abs(qty / step - Math.round(qty / step)) < 0.000001;
      if (!personName || !Number.isFinite(qty) || qty <= 0 || !validStep || (!isEmptyBottle && !definition)) return refuse('İlgili kişi, ürün ve ürün tanımındaki miktar adımını kontrol edin.');
      const inStock = Number((book.pkgStock || {})[pkg]) || 0;
      if (packageCount > 0 && inStock < packageCount) return refuse(pkg + ' ambalaj stoğu yetersiz (' + inStock + ' / ' + packageCount + '). Çıkış kaydedilmedi.');

      const stockQty = isEmptyBottle ? 0 : HasatProductCatalog.toStockQuantity(definition, qty, 'sale'), movements = [];
      if (!isEmptyBottle && !applyFifoStockDelta(book, definition.id, stockQty, -1, movements)) return refuse('Yetersiz ürün stoğu. Fire/hediye/numune kaydı oluşturulmadı.');
      if (packageCount > 0) addPackages(book, pkg, -packageCount);
      const productCost = movementCost(movements), packageCost = packageCount * (Number((book.pkgCosts || {})[pkg]) || 0);
      const qtyUnit = isEmptyBottle ? 'adet' : definition.saleUnit;
      book.wasteLogs = [{
        id: 'w_' + input.now.getTime(), date: HasatLogic.toLocalDateKey(input.now), type, personName, product,
        productId: definition ? definition.id : null, saleUnitSnapshot: qtyUnit,
        saleToStockFactorSnapshot: definition ? saleFactor(book, definition) : 1,
        stockUnitSnapshot: definition ? definition.stockUnit : 'adet', package: pkg,
        packageCount, qty, qtyUnit, stockQty, costImpact: Number((productCost + packageCost).toFixed(2)),
        productCostImpact: Number(productCost.toFixed(2)), packageCostImpact: Number(packageCost.toFixed(2)), stockMovements: movements
      }, ...(book.wasteLogs || [])];
      return done(type + ' çıkışı ürün ve ambalaj stoğundan düşüldü.');
    });
  }

  function wasteEditProducts(state, item) {
    const current = productCatalogEntry(state, item.productId || item.product, { includeArchived: true }), products = activeProductDefinitions(state).slice();
    if (current && !products.some(product => product.id === current.id)) products.unshift(current);
    return [...products.map(product => ({ id: product.id, name: product.name, unit: product.saleUnit })), { id: EMPTY_BOTTLE_ID, name: EMPTY_BOTTLE, unit: 'adet' }];
  }

  function wasteEditPackages(state, item, choice) {
    if (choice.id === EMPTY_BOTTLE_ID) return ['750 ml Cam Şişe', 'Ambalajsız'];
    const names = productPackageDefinitions(state, choice.id).map(pkg => pkg.name);
    if (choice.id === 'prd_walnut' && !names.includes('Poşet')) names.push('Poşet');
    if (!names.includes('Ambalajsız')) names.push('Ambalajsız');
    if (item.productId === choice.id && item.package && !names.includes(item.package)) names.unshift(item.package);
    return names;
  }

  // Düzeltme yanıtlarını okur ve denetler. { ok: true, type, person, definition, ... } veya ret döner.
  function readWasteEdit(state, item, read) {
    const typeInput = read('type', String(Math.max(0, WASTE_TYPES.indexOf(item.type)) + 1));
    if (typeInput === null) return refuse('');
    const type = WASTE_TYPES[Number(typeInput) - 1];
    if (!type) return refuse('Geçersiz çıkış türü.');

    const current = productCatalogEntry(state, item.productId || item.product, { includeArchived: true }), products = wasteEditProducts(state, item);
    const currentKey = current ? current.id : (item.product === EMPTY_BOTTLE ? EMPTY_BOTTLE_ID : item.product);
    const productInput = read('product', String(Math.max(0, products.findIndex(choice => choice.id === currentKey || choice.name === item.product)) + 1));
    if (productInput === null) return refuse('');
    const choice = products[Number(productInput) - 1];
    if (!choice) return refuse('Geçersiz ürün seçimi.');
    const isEmptyBottle = choice.id === EMPTY_BOTTLE_ID, definition = isEmptyBottle ? null : productCatalogEntry(state, choice.id, { includeArchived: true });
    if (!isEmptyBottle && !definition) return refuse('Ürün tanımı bulunamadı; düzeltme yapılmadı.');
    if (type !== 'Hediye' && isEmptyBottle) return refuse('Boş şişe yalnızca hediye çıkışı olarak kaydedilebilir.');

    const person = read('person', item.personName || item.name || '');
    if (person === null) return refuse('');
    if (!person.trim()) return refuse('İlgili kişi / alıcı adı boş bırakılamaz.');

    const packages = wasteEditPackages(state, item, choice), packageInput = read('package', String(Math.max(0, packages.indexOf(item.package || 'Ambalajsız')) + 1));
    if (packageInput === null) return refuse('');
    const pkg = packages[Number(packageInput) - 1];
    if (!pkg) return refuse('Geçersiz ambalaj seçimi.');
    // Kapatılmış ambalaj yalnız kaydın kendi ambalajıysa geçerlidir.
    const packageDefinition = isEmptyBottle ? null : productPackageDefinitions(state, definition.id).find(entry => entry.name === pkg) ||
      (current && current.id === definition.id && item.package === pkg ? (definition.packages || []).find(entry => entry && entry.name === pkg) : null) || null;
    const unpackaged = pkg === 'Ambalajsız' || !!(packageDefinition && packageDefinition.isPackaging === false), autoBag = isAutoBag(definition, pkg);
    const countInput = unpackaged || autoBag ? '0' : read('count', String(Math.max(1, Number(item.packageCount) || 1)));
    if (countInput === null) return refuse('');
    const count = HasatLogic.parseDecimal(countInput);
    if (!Number.isInteger(count) || (!unpackaged && !autoBag && count < 1)) return refuse('Ambalaj adedi geçersiz.');

    const unit = isEmptyBottle ? 'adet' : definition.saleUnit;
    const declared = packageDefinition && Number(packageDefinition.capacity) > 0
      ? HasatProductCatalog.convertQuantityUnit(Number(packageDefinition.capacity), packageDefinition.unit || unit, unit) : 0;
    const capacity = isEmptyBottle ? 1 : (declared || wastePackageCapacity(pkg) || 0), filled = !unpackaged && !autoBag && capacity > 0;
    const packedQty = capacity > 0 ? Number((capacity * Math.max(1, count)).toFixed(3)) : Number(item.qty) || 1;
    const qtyInput = filled ? (isEmptyBottle ? String(count) : String(packedQty)) : read('qty', String(Number(item.qty) || packedQty));
    if (qtyInput === null) return refuse('');
    const qty = HasatLogic.parseDecimal(qtyInput), step = isEmptyBottle ? 1 : Number(definition.quantityStep) || 1;
    if (!Number.isFinite(qty) || qty <= 0 || (!isEmptyBottle && !filled && Math.abs(qty / step - Math.round(qty / step)) > 0.000001)) {
      return refuse('Çıkış miktarı geçersiz; ürünün miktar adımını kontrol edin.');
    }
    if (filled && !isEmptyBottle && Math.abs(qty - capacity * count) > 0.001) return refuse('Miktar, ambalaj kapasitesi ile ambalaj adedine eşit olmalıdır.');
    if (isEmptyBottle && qty !== count) return refuse('Boş şişe adedi ile çıkış miktarı aynı olmalıdır.');
    const returnable = !!(packageDefinition && packageDefinition.returnable) || HasatLogic.isReturnableContainer(pkg);
    if (returnable && type === 'Hediye') return refuse('İade edilebilir ambalajlı hediye, müşteri iade takibi olan sipariş üzerinden kaydedilmelidir.');
    return { ok: true, type, person: person.trim(), product: isEmptyBottle ? EMPTY_BOTTLE : definition.name, definition, unit, pkg, packageDefinition, unpackaged, returnable,
      packageCount: autoBag ? autoBagCount(state, definition, qty) : (unpackaged ? 0 : count), qty };
  }

  // Kayıtlı çıkışın ürününü ve ambalajını stoğa geri koyar; ret metni veya boş metin döner.
  function restoreWaste(book, item) {
    const stockQty = HasatLogic.getWasteStockQty(item, book.oilKgPerLiter), movements = Array.isArray(item.stockMovements) ? item.stockMovements : [];
    if (!(item.type === 'Hediye' && item.product === EMPTY_BOTTLE) && stockQty > 0) {
      if (movements.length) {
        const moved = movements.reduce((sum, movement) => sum + positive(movement && movement.qty), 0);
        if (movements.some(movement => !movement || !String(movement.stockId || '').trim() || !book.stock.some(batch => batch.id === movement.stockId)) ||
            Math.abs(moved - stockQty) > 0.002 || !restoreOrderStockMovements(book, movements)) return 'Eski stok hareketi doğrulanamadı; düzeltme uygulanmadı.';
      } else {
        const current = productCatalogEntry(book, item.productId || item.product, { includeArchived: true });
        if (!applyFifoStockDelta(book, item.productId || (current && current.id) || item.product, stockQty, 1)) return 'Eski ürün stoğu güvenle geri yüklenemedi; düzeltme uygulanmadı.';
      }
    }
    const pkg = item.package || 'Ambalajsız', count = positive(item.packageCount);
    if (count > 0 && pkg !== 'Ambalajsız' && !item.packageReturnableSnapshot && !HasatLogic.isReturnableContainer(pkg)) addPackages(book, pkg, count);
    return '';
  }

  // Düzeltme: eski çıkış stoğa geri alınır, düzeltilmiş çıkış aynı FIFO kurallarıyla yeniden düşülür.
  function correctWaste(state, wasteId, read) {
    return change(state, book => {
      const item = (book.wasteLogs || []).find(row => row.id === wasteId);
      if (!item) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      const next = readWasteEdit(book, item, read);
      if (!next.ok) return next;
      const problem = restoreWaste(book, item);
      if (problem) return refuse(problem);

      const { definition, pkg } = next, packages = !next.unpackaged && !next.returnable ? next.packageCount : 0;
      if (packages > 0 && (Number((book.pkgStock || {})[pkg]) || 0) < packages) return refuse(pkg + ' ambalaj stoğu yetersiz. Düzeltme uygulanmadı.');
      const stockQty = definition ? HasatProductCatalog.toStockQuantity(definition, next.qty, 'sale') : 0, movements = [];
      if (stockQty > 0 && !applyFifoStockDelta(book, definition.id, stockQty, -1, movements)) return refuse('Düzeltilen ürün için yeterli stok yok. Düzeltme uygulanmadı.');
      if (packages > 0) addPackages(book, pkg, -packages);
      const costs = book.pkgCosts || {}, unitCost = Object.prototype.hasOwnProperty.call(costs, pkg) ? costs[pkg] : next.packageDefinition && next.packageDefinition.cost;
      const productCost = movementCost(movements), packageCost = Number((packages * positive(unitCost)).toFixed(2));
      Object.assign(item, {
        type: next.type, personName: next.person, product: next.product,
        productId: definition ? definition.id : null, saleUnitSnapshot: next.unit,
        saleToStockFactorSnapshot: definition ? saleFactor(book, definition) : 1,
        stockUnitSnapshot: definition ? definition.stockUnit : 'adet',
        package: pkg, packageCount: next.packageCount, qty: next.qty, qtyUnit: next.unit, stockQty,
        packageIsPackagingSnapshot: next.unpackaged ? false : !next.returnable, packageReturnableSnapshot: next.returnable,
        productCostImpact: Number(productCost.toFixed(2)), packageCostImpact: packageCost,
        costImpact: Number((productCost + packageCost).toFixed(2)), stockMovements: movements
      });
      return done('Satış dışı çıkış düzeltildi; stok, maliyet ve analizler güncellendi.');
    });
  }

  // Konsinye: bayiye verilen, satılan ve geri alınan ürün; stok, ambalaj ve ödeme.

  function consignmentSaleUnit(state, c) {
    const product = productCatalogEntry(state, c && (c.productId || c.product), { includeArchived: true });
    return String(c && c.saleUnitSnapshot || (product && product.saleUnit) ||
      (c && c.qtyUnit) || (c && c.product === 'Zeytinyağı' ? 'L' : 'kg'));
  }

  function consignmentStockQuantity(state, c, quantity) {
    const product = productCatalogEntry(state, c && (c.productId || c.product), { includeArchived: true });
    const qty = Math.max(0, Number(quantity) || 0);
    const isOil = c && (c.productId === 'prd_oil' || (product && product.id === 'prd_oil') || c.product === 'Zeytinyağı');
    if (isOil && c.qtyUnit === 'kg') return Number(qty.toFixed(3));
    if (!product) return isOil ? HasatLogic.oilLitresToKg(qty, state.oilKgPerLiter) : qty;
    const snapshot = Number(c && c.saleToStockFactorSnapshot);
    const factor = Number.isFinite(snapshot) && snapshot > 0
      ? snapshot
      : (product.id === 'prd_oil' && !c?.productId
        ? Number(state.oilKgPerLiter) || Number(product.saleToStockFactor) || 1
        : Number(product.saleToStockFactor) || 1);
    return Number((qty * factor).toFixed(6));
  }

  function getConsignmentOutstandingMovements(state, c) {
    if (!c || c.stockMovementsComplete !== true || !Array.isArray(c.stockMovements)) return null;
    const ledgerTotal = c.stockMovements.reduce((sum, movement) =>
      sum + Math.max(0, Number(movement && movement.qty) || 0), 0);
    const recordedTotal = Number(c.stockQty) || consignmentStockQuantity(state, c, Number(c.sentQty) || 0);
    if (Math.abs(ledgerTotal - recordedTotal) > 0.002) return null;
    const soldStockQty = consignmentStockQuantity(state, c, Number(c.soldQty) || 0);
    const afterSales = HasatLogic.splitStockMovements(c.stockMovements, soldStockQty);
    if (!afterSales) return null;
    const returned = Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : [];
    if ((Number(c.returnedQty) || 0) > 0 && !Array.isArray(c.returnedStockMovements)) return null;
    const outstanding = HasatLogic.subtractStockMovements(afterSales.remaining, returned);
    if (!outstanding) return null;
    const expectedOutstanding = consignmentStockQuantity(state, c,
      Math.max(0, (Number(c.sentQty)||0) - (Number(c.soldQty)||0) - (Number(c.returnedQty)||0)));
    const actualOutstanding = outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0);
    return Math.abs(actualOutstanding - expectedOutstanding) <= 0.002 ? outstanding : null;
  }

  function restoreConsignmentStock(state, c, stockQty) {
    const quantity = Number(stockQty) || 0;
    if (quantity <= 0.000001) return true;
    if (c && c.stockMovementsComplete === true) {
      const outstanding = getConsignmentOutstandingMovements(state, c);
      const outstandingTotal = Array.isArray(outstanding)
        ? outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;
      return outstanding && Math.abs(outstandingTotal - quantity) <= 0.002 &&
        restoreOrderStockMovements(state, outstanding);
    }
    // Historical consignments predate batch-level movement snapshots. Preserve
    // their existing recovery path, but never fabricate historical batch links.
    if (c && Object.prototype.hasOwnProperty.call(c, 'stockMovements')) return false;
    return applyFifoStockDelta(state, c.productId || c.product, quantity, 1);
  }

  function consignmentPackageDefinition(state, c) {
    const product = productCatalogEntry(state, c && (c.productId || c.product), { includeArchived: true });
    if (!product || !c || !c.package) return null;
    return (product.packages || []).find(item => item && item.name === String(c.package)) || null;
  }

  function consignmentPackageCapacity(state, c) {
    const product = productCatalogEntry(state, c && (c.productId || c.product), { includeArchived: true });
    const packageDefinition = consignmentPackageDefinition(state, c);
    if (packageDefinition && Number(packageDefinition.capacity) > 0) {
      const unit = consignmentSaleUnit(state, c) || String((product && product.saleUnit) || packageDefinition.unit || '');
      return HasatProductCatalog.convertQuantityUnit(
        Number(packageDefinition.capacity), packageDefinition.unit || unit, unit
      );
    }
    return HasatLogic.knownPackageCapacity(c && c.package);
  }

  function consignmentPackageIsReturnable(state, c) {
    const packageDefinition = consignmentPackageDefinition(state, c);
    return !!(packageDefinition && packageDefinition.returnable) ||
      HasatLogic.isReturnableContainer(c && c.package);
  }

  function consignmentPackageStockCount(state, c) {
    if (!c || c.packageStockDeducted !== true || !c.package ||
        c.package === 'Ambalajsız' || consignmentPackageIsReturnable(state, c)) return 0;
    const packageDefinition = consignmentPackageDefinition(state, c);
    if (packageDefinition && packageDefinition.isPackaging === false) return 0;
    return Math.max(0, Number(c.packageCount) || 0);
  }

  // Kalan ürün geri alınınca dönecek ambalaj: satışta açılanlar ve daha önce dönenler dışındakilerin hepsi.
  function consignmentUnusedPackageCount(state, c) {
    const stockCount = consignmentPackageStockCount(state, c), sold = Number(c && c.soldQty) || 0, capacity = consignmentPackageCapacity(state, c);
    if (stockCount <= 0 || (sold > 0 && !(capacity > 0))) return 0; // Eski kayıtta ambalaj büyüklüğü bilinmiyorsa kaçının açıldığı tahmin edilmez.
    const used = sold > 0 ? Math.ceil(sold / capacity - 0.0000001) : 0;
    return Math.max(0, stockCount - used - Math.max(0, Number(c.returnedPackageCount) || 0));
  }

  // Bayiden şimdi istenecek para: satılanın kalan bedeli; satış bildirilmediyse teslim edilen ürünün bedeli.
  function consignmentAmountDue(c) {
    const sums = HasatLogic.consignmentMoney(c);
    return Number(c.soldQty) > 0 ? sums.due : Math.max(0, Number((sums.total - sums.paid).toFixed(2)));
  }

  const findConsignment = (state, id) => (state.consignments || []).find(item => item.id === id);
  const consignmentRemaining = c => Math.max(0, (Number(c.sentQty) || 0) - (Number(c.soldQty) || 0) - (Number(c.returnedQty) || 0));
  const movedTotal = movements => Array.isArray(movements) ? movements.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;

  // Bayi formunda (konsinye ve net satış) ortak zorunlu bilgiler.
  function dealerFormValid(state, form) {
    const chosen = productPackageDefinition(state, form.product, form.package), needsChoice = productPackageDefinitions(state, form.product).some(item => item.isPackaging !== false);
    const needsCount = !!form.package && form.package !== 'Ambalajsız' && (chosen ? chosen.isPackaging !== false : true);
    return !!form.partner && form.qty > 0 && form.unitPrice > 0 && !(form.paymentTerm === 'Vadeli' && !form.dueDate) && !(needsChoice && !form.package) && !(needsCount && form.packageCount <= 0);
  }
  function readDealerForm(input) {
    return { ...input, partner: String(input.partner || '').trim(), package: input.package || '', dueDate: input.dueDate || '',
      packageCount: positive(input.packageCount), qty: positive(input.qty), unitPrice: positive(input.unitPrice) };
  }

  function sendConsignment(state, input) {
    return change(state, book => {
      const form = readDealerForm(input), { product, unitPrice, date } = form, label = form.package;
      if (!dealerFormValid(book, form)) return refuse('Bayi, miktar, ambalaj ve birim fiyat bilgilerini kontrol edin.');
      const definition = productCatalogEntry(book, product);
      if (!definition) return refuse('Konsinye için aktif ürün seçilmelidir.');
      const chosen = productPackageDefinition(book, definition.id, label);
      if ((chosen && chosen.returnable) || HasatLogic.isReturnableContainer(label)) {
        return refuse('İade edilebilir ambalajlı konsinye henüz fiziksel varlık takibine bağlı değil. Bu ambalaj türünü sipariş teslimatında kullanın.');
      }
      const packages = label && label !== 'Ambalajsız' && !(chosen && chosen.isPackaging === false) ? form.packageCount : 0;
      if (packages > 0 && (Number((book.pkgStock || {})[label]) || 0) < packages) return refuse(label + ' ambalaj stoğu yetersiz.');
      const factor = saleFactor(book, definition), stockMovements = [];
      const stockQty = consignmentStockQuantity(book, { product, productId: definition.id, saleToStockFactorSnapshot: factor }, form.qty);
      if (!applyFifoStockDelta(book, definition.id, stockQty, -1, stockMovements)) return refuse('Konsinye çıkışı yapılamadı; yeterli stok bulunmuyor.');
      if (packages > 0) addPackages(book, label, -packages);
      const packageUnitCost = Number((book.pkgCosts || {})[label]), total = Number((form.qty * unitPrice).toFixed(2)), stamp = form.now.getTime();
      book.consignments = [{
        id: 'cn_' + stamp, partner: form.partner, product, productId: definition.id, package: label,
        packageCount: packages, sentQty: form.qty, stockQty, qtyUnit: definition.saleUnit,
        saleUnitSnapshot: definition.saleUnit, saleToStockFactorSnapshot: factor, stockUnitSnapshot: definition.stockUnit,
        stockMovements, stockMovementsComplete: true, returnedStockMovements: [],
        unitPrice, total, payment: form.payment, paymentTerm: form.paymentTerm, dueDate: form.dueDate, date,
        soldQty: 0, returnedQty: 0, returnedPackageCount: 0, packageStockDeducted: packages > 0,
        ...(packages > 0 && packageUnitCost > 0 ? { packageUnitCostSnapshot: packageUnitCost } : {}),
        sales: [], payments: form.payment === 'Ödendi' ? [{ id: 'pay_' + stamp, date, amount: total }] : [],
        createdAt: form.now.toISOString()
      }, ...(book.consignments || [])];
      return done('Konsinye çıkışı kaydedildi; ürün en eski partiden düşüldü.');
    });
  }

  // Tek dokunuş: istenecek tutarın tamamı bugün alınmış yazılır; farklı tutar düzeltme penceresinden girilir.
  function collectConsignment(state, id) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('');
      const amount = consignmentAmountDue(c);
      if (!(amount > 0)) return refuse('Bu kayıtta alınacak ödeme yok.');
      HasatLogic.setConsignmentPaid(c, HasatLogic.consignmentMoney(c).paid + amount);
      return done('Bayi ödemesi alındı olarak kaydedildi: ' + money(amount) + '.');
    });
  }

  // Bugüne kadarki toplam satış yazılır; yeni satılan bölüm verilen günde ciroya girer.
  function reportConsignmentSale(state, id, { sold, day }) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('Bu konsinye kaydı artık yok; değişiklik uygulanmadı.');
      const soldQty = HasatLogic.parseDecimal(sold), before = Number(c.soldQty) || 0;
      if (!Number.isFinite(soldQty) || soldQty < 0 || soldQty + (Number(c.returnedQty) || 0) > (Number(c.sentQty) || 0) + 0.000001) {
        return refuse('Satılan miktar ile iade edilen miktar, verilen miktarı aşamaz.');
      }
      if (isDay(day) && c.date && day < c.date && soldQty > before) return refuse('Satış tarihi, ürünün bayiye verildiği tarihten (' + HasatLogic.formatDate(c.date) + ') önce olamaz.');
      HasatLogic.setConsignmentSold(c, soldQty, isDay(day) ? day : '');
      return done('Bayi satışı kaydedildi; ciro ve alacak güncellendi.');
    });
  }

  function toggleConsignmentCount(state, id) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('');
      c.countInSales = !HasatLogic.countsAsSale(c);
      return done(c.countInSales ? 'Bu bayi satışı ciroya katıldı.' : 'Bu bayi satışı cirodan çıkarıldı.');
    });
  }

  // Bayide kalan ürün ve açılmamış ambalajı stoğa döner; satılan bölüm ciroda kalır.
  function returnConsignment(state, id) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('');
      if (consignmentPackageIsReturnable(book, c)) return refuse('İade edilebilir ambalaj için fiziksel varlık takibi tamamlanmadan konsinye iadesi yapılamaz.');
      const remaining = consignmentRemaining(c);
      if (remaining <= 0) return refuse('İade alınacak kalan ürün yok.');
      const stockQty = consignmentStockQuantity(book, c, remaining), packages = consignmentUnusedPackageCount(book, c);
      if (c.stockMovementsComplete === true) {
        const outstanding = getConsignmentOutstandingMovements(book, c);
        if (!outstanding || Math.abs(movedTotal(outstanding) - stockQty) > 0.002 || !restoreOrderStockMovements(book, outstanding)) return refuse('İade stoğu geldiği partilere güvenle aktarılamadı.');
        c.returnedStockMovements = [...(Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : []), ...outstanding.map(movement => ({ ...movement }))];
      } else if (!restoreConsignmentStock(book, c, stockQty)) return refuse('İade stoğu güvenle aktarılamadı.');
      if (c.package && packages > 0) {
        addPackages(book, c.package, packages);
        c.returnedPackageCount = (Number(c.returnedPackageCount) || 0) + packages;
      }
      c.returnedQty = (Number(c.returnedQty) || 0) + remaining;
      if (Array.isArray(c.payments)) c.payment = HasatLogic.consignmentMoney(c).status;
      return done('Kalan konsinye ürün stoğa iade edildi.');
    });
  }

  // Kaydı siler. Satış bildirilmişse satış da cirodan çıkar ve ürünün tamamı stoğa döner.
  function deleteConsignment(state, id) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('');
      if (consignmentPackageIsReturnable(book, c)) return refuse('İade edilebilir ambalaj için konsinye kayıt silme işlemi desteklenmiyor; fiziksel varlık takibi korunuyor.');
      const sold = Number(c.soldQty) || 0;
      if (sold > 0) {
        const movements = c.stockMovementsComplete === true ? HasatLogic.subtractStockMovements(c.stockMovements, Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : []) : null;
        const restored = c.stockMovementsComplete === true ? !!movements && restoreOrderStockMovements(book, movements)
          : restoreConsignmentStock(book, c, consignmentStockQuantity(book, c, positive((Number(c.sentQty) || 0) - (Number(c.returnedQty) || 0))));
        if (!restored) return refuse('Ürün, çıktığı stok partilerine güvenle geri alınamadı; kayıt silinmedi.');
      } else {
        const remaining = consignmentRemaining(c);
        if (remaining > 0.000001 && !restoreConsignmentStock(book, c, consignmentStockQuantity(book, c, remaining))) return refuse('Konsinye stoğu geldiği partilere güvenle iade edilemedi; kayıt silinmedi.');
      }
      const packages = sold > 0 ? Math.max(0, consignmentPackageStockCount(book, c) - (Number(c.returnedPackageCount) || 0)) : consignmentUnusedPackageCount(book, c);
      if (packages > 0) addPackages(book, c.package, packages);
      book.consignments = book.consignments.filter(item => item.id !== id);
      return done(sold > 0 ? 'Konsinye kaydı silindi; ürünün tamamı stoğa geri alındı ve satış cirodan çıktı.' : 'Konsinye kaydı silindi; ürün ve ambalaj stoğa geri alındı.');
    });
  }

  function consignmentEditPackages(state, c, definition) {
    const definitions = productPackageDefinitions(state, definition.id), choices = definitions.map(item => item.name);
    if (c.package && !choices.includes(c.package)) choices.unshift(c.package);
    if (choices.length && !choices.includes('Ambalajsız')) choices.push('Ambalajsız');
    return { choices, selectable: choices.length > 1 && (definitions.some(item => item.isPackaging !== false) || Boolean(c.package)) };
  }

  // Düzeltme yanıtlarını okur ve denetler; stok ve ambalaj değişikliği correctConsignment içindedir.
  function readConsignmentEdit(state, c, definition, read) {
    const partner = read('partner', c.partner || ''), date = partner === null ? null : read('date', c.date || '');
    if (date === null) return refuse('');
    const unit = consignmentSaleUnit(state, c), { choices, selectable } = consignmentEditPackages(state, c, definition);
    let label = c.package || '';
    if (selectable) {
      const picked = read('package', String(Math.max(0, choices.indexOf(label || 'Ambalajsız')) + 1));
      if (picked === null) return refuse('');
      label = choices[Number(picked) - 1];
      if (!label) return refuse('Geçersiz ambalaj seçimi.');
    }
    const chosen = productPackageDefinitions(state, definition.id).find(item => item.name === label) || (definition.packages || []).find(item => item && item.name === label) || null;
    const unpackaged = !label || label === 'Ambalajsız' || !!(chosen && chosen.isPackaging === false);
    if ((chosen && chosen.returnable) || HasatLogic.isReturnableContainer(label)) {
      return refuse('İade edilebilir ambalajlı konsinye henüz fiziksel varlık takibine bağlı değil. Kayıt düzenlenmedi.');
    }
    const capacity = unpackaged ? 0 : chosen && Number(chosen.capacity) > 0
      ? HasatProductCatalog.convertQuantityUnit(Number(chosen.capacity), chosen.unit || unit, unit) : HasatLogic.knownPackageCapacity(label) || 0;
    const autoBag = isAutoBag(definition, label);
    let packageCount = 0, sentQty;
    if (unpackaged || autoBag || !capacity) {
      const answer = read('qty', String(Number(c.sentQty) || 0));
      if (answer === null) return refuse('');
      sentQty = HasatLogic.parseDecimal(answer);
      if (unpackaged) label = label || 'Ambalajsız';
      if (!Number.isFinite(sentQty) || sentQty <= 0) return refuse('Miktar sıfırdan büyük olmalı.');
      if (autoBag) packageCount = autoBagCount(state, definition, sentQty);
    } else {
      const answer = read('count', String(Number(c.packageCount) || 1));
      if (answer === null) return refuse('');
      packageCount = HasatLogic.parseDecimal(answer);
      if (!Number.isInteger(packageCount) || packageCount < 1) return refuse('Ambalaj adedi en az 1 olmalı.');
      sentQty = Number((packageCount * capacity).toFixed(3));
    }

    const soldInput = read('sold', String(Number(c.soldQty) || 0));
    if (soldInput === null) return refuse('');
    const soldQty = HasatLogic.parseDecimal(soldInput), returnedQty = Number(c.returnedQty) || 0;
    if (!Number.isFinite(soldQty) || soldQty < 0 || sentQty + 0.000001 < soldQty + returnedQty) return refuse('Satılan + iade edilen miktar, verilen miktarı aşamaz.');
    const priceInput = read('price', String(c.unitPrice || 0));
    if (priceInput === null) return refuse('');
    const unitPrice = HasatLogic.parseDecimal(priceInput);
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return refuse('Birim fiyat sıfırdan büyük olmalı.');
    const term = read('term', c.paymentTerm === 'Vadeli' ? '2' : '1');
    if (term === null) return refuse('');
    if (!['1', '2'].includes(term.trim())) return refuse('Ödeme anlaşması için 1 veya 2 girin.');
    const onCredit = term.trim() === '2', dueDate = onCredit ? read('due', c.dueDate || '') : '';
    if (onCredit && !dueDate) return refuse('Vade tarihi girin.');

    const before = HasatLogic.consignmentMoney(c), paymentInput = read('payment', { 'Ödendi': '2', 'Kısmen Ödendi': '3' }[before.status] || '1');
    if (paymentInput === null) return refuse('');
    const payment = paymentInput.trim();
    if (!['1', '2', '3'].includes(payment)) return refuse('Ödeme durumu için 1, 2 veya 3 girin.');
    const netTotal = Number((Math.max(0, sentQty - returnedQty) * unitPrice).toFixed(2)), paid = payment === '3' ? HasatLogic.parseDecimal(read('paid', String(before.paid))) : 0;
    if (!Number.isFinite(paid) || paid < 0 || (paid > netTotal + 0.005 && paid > before.paid + 0.005)) return refuse('Alınan ödeme, bayideki ürünün toplam bedelini (' + money(netTotal) + ') aşamaz.');
    const counted = String(read('counted', HasatLogic.countsAsSale(c) ? '1' : '2') || '').trim();
    return { ok: true, partner: partner.trim(), date, unit, label, packageCount, stockPackages: unpackaged ? 0 : packageCount, sentQty, soldQty, unitPrice,
      paymentTerm: onCredit ? 'Vadeli' : 'Peşin', dueDate, payment, paid, counted };
  }

  // Verilen miktar değişince yalnız bayideki (satılmamış, geri alınmamış) bölümün farkı stoktan düşer veya stoğa döner.
  function moveConsignmentStock(book, c, reference, record, sentQty) {
    const settled = Number((positive(c.soldQty) + positive(c.returnedQty)).toFixed(3));
    if (sentQty + 0.000001 < settled) return 'Verilen miktar, satılmış ve iade edilmiş miktarın altına düşemez.';
    const oldStock = consignmentStockQuantity(book, record, positive((Number(c.sentQty) || 0) - settled)), newStock = consignmentStockQuantity(book, record, positive(sentQty - settled));
    const delta = Number((newStock - oldStock).toFixed(6)), short = 'Miktar artırılamadı; yeterli stok bulunmuyor.';
    if (c.stockMovementsComplete !== true) {
      // Eski kaydın parti izi yoktur; yalnız fark işlenir, geçmişe parti uydurulmaz.
      if (delta > 0 && !applyFifoStockDelta(book, reference, delta, -1)) return short;
      return delta < 0 && !applyFifoStockDelta(book, reference, -delta, 1) ? 'Stok düzeltmesi yapılamadı.' : '';
    }
    const outstanding = getConsignmentOutstandingMovements(book, c);
    if (!outstanding || Math.abs(movedTotal(outstanding) - oldStock) > 0.002) return 'Konsinye stok hareketleri satılmamış/iade edilmemiş miktarla uyuşmuyor. Veri güvenliği için düzeltme durduruldu.';
    if (delta > 0) {
      const added = [];
      if (!applyFifoStockDelta(book, reference, delta, -1, added)) return short;
      c.stockMovements = [...c.stockMovements, ...added];
    } else if (delta < 0) {
      const split = HasatLogic.splitStockMovements(outstanding, Number((-delta).toFixed(3)), true), kept = split && HasatLogic.subtractStockMovements(c.stockMovements, split.taken);
      if (!split || !split.taken.length || !kept || !restoreOrderStockMovements(book, split.taken)) return 'Parti dağılımı güvenle düzeltilemedi; işlem geri alındı.';
      c.stockMovements = kept;
    }
    return '';
  }

  // Bayiden geri alınmış ambalaj zaten stoktadır; ne ikinci kez eklenir ne de yeniden düşülür.
  function moveConsignmentPackages(book, c, next) {
    const { label, stockPackages, sentQty } = next, oldLabel = String(c.package || ''), same = oldLabel === label;
    const oldCount = consignmentPackageStockCount(book, c), oldReturned = Math.min(oldCount, positive(c.returnedPackageCount));
    const returned = same ? Math.min(oldReturned, stockPackages) : (stockPackages > 0 ? Math.floor((Number(c.returnedQty) || 0) * stockPackages / sentQty + 0.0000001) : 0);
    const needed = (stockPackages - returned) - (same ? oldCount - oldReturned : 0), inStock = Number(book.pkgStock[label]) || 0;
    if (needed > 0 && inStock < needed) return label + ' stoğu yetersiz: ' + num(needed) + ' adet gerekiyor, stokta ' + num(inStock) + ' var. Önce Ambalaj bölümünden alımını girin; düzeltme uygulanmadı.';
    if (!same && oldCount > oldReturned) addPackages(book, oldLabel, oldCount - oldReturned);
    const unitCost = Number((book.pkgCosts || {})[label]) || 0;
    if (!(stockPackages > 0) || (!same && !(unitCost > 0))) delete c.packageUnitCostSnapshot;
    else if (unitCost > 0 && (!same || !(Number(c.packageUnitCostSnapshot) > 0))) c.packageUnitCostSnapshot = unitCost;
    if (needed !== 0 && label) book.pkgStock[label] = positive(inStock - needed);
    Object.assign(c, { package: label, packageCount: next.packageCount, packageStockDeducted: stockPackages > 0, returnedPackageCount: returned });
    return '';
  }

  // "Ödendi" değiştirilmediyse ödenen miktar korunur: fiyat düzeltmesi tutarı izler, yeni satış ödenmiş sayılmaz.
  function correctedConsignmentPaid(before, after, { payment, paid, soldQty }) {
    if (payment === '1') return 0;
    if (payment === '3') return paid;
    if (before.status !== 'Ödendi') return Math.max(soldQty > 0 ? after.soldValue : after.total, Math.min(before.paid, after.total));
    if (before.paid + 0.005 >= before.total) return after.total;
    return Math.min(after.total, before.price > 0 ? before.paid * after.price / before.price : before.paid);
  }

  function correctConsignment(state, id, read) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('Bu konsinye kaydı artık yok; değişiklik uygulanmadı.');
      const definition = productCatalogEntry(book, c.productId || c.product, { includeArchived: true });
      if (!definition) return refuse('Konsinye ürün tanımı bulunamadı; kayıt değiştirilemedi.');
      const next = readConsignmentEdit(book, c, definition, read);
      if (!next.ok) return next;
      const factor = Number(c.saleToStockFactorSnapshot) > 0 ? Number(c.saleToStockFactorSnapshot)
        : (definition.id === 'prd_oil' && !c.productId ? Number(book.oilKgPerLiter) || Number(definition.saleToStockFactor) || 1 : Number(definition.saleToStockFactor) || 1);
      const record = { ...c, productId: c.productId || definition.id, saleUnitSnapshot: c.saleUnitSnapshot || next.unit, saleToStockFactorSnapshot: factor };
      const before = HasatLogic.consignmentMoney(c);
      const problem = moveConsignmentStock(book, c, c.productId || definition.id, record, next.sentQty) || moveConsignmentPackages(book, c, next);
      if (problem) return refuse(problem);
      if (!next.partner || !isDay(next.date)) return refuse('Bayi adı veya tarih geçersiz.');

      Object.assign(c, {
        partner: next.partner, date: next.date, payments: before.payments, sentQty: next.sentQty, stockQty: consignmentStockQuantity(book, record, next.sentQty),
        productId: record.productId, saleUnitSnapshot: record.saleUnitSnapshot, saleToStockFactorSnapshot: factor, stockUnitSnapshot: c.stockUnitSnapshot || definition.stockUnit,
        qtyUnit: next.unit, unitPrice: next.unitPrice, total: Number((next.sentQty * next.unitPrice).toFixed(2))
      });
      HasatLogic.setConsignmentSold(c, next.soldQty);
      HasatLogic.setConsignmentPaid(c, correctedConsignmentPaid(before, HasatLogic.consignmentMoney(c), next));
      if (next.counted === '2') c.countInSales = false;
      else if (next.counted === '1') { if (c.historicalRecovered === true) c.countInSales = true; else delete c.countInSales; }
      c.paymentTerm = next.paymentTerm;
      c.dueDate = next.dueDate;
      return done('Konsinye kaydı düzeltildi; stok farkı otomatik işlendi.');
    });
  }

  // Bayi net satışı: sipariş olarak yazılır; stok, ambalaj, tutar ve tahsilat placeOrder içinde hesaplanır.

  // Bayi müşteri kaydı yoksa eklenir; satış kaydedilmezse yeni müşteri de yazılmaz.
  function withDealer(state, name) {
    const known = (state.customers || []).find(item => HasatLogic.customerKey(item.name) === HasatLogic.customerKey(name));
    if (known) return { book: state, buyer: known };
    const buyer = { id: 'c_' + Date.now(), name, note: 'Bayi' };
    return { book: { ...state, customers: [...(state.customers || []), buyer] }, buyer };
  }

  function sellToDealer(state, input) {
    const form = readDealerForm(input), { product, unitPrice, date } = form;
    if (!dealerFormValid(state, form)) return refuse('Bayi, miktar, ambalaj, fiyat ve vade bilgilerini kontrol edin.');
    const definition = productCatalogEntry(state, product);
    if (!definition) return refuse('Seçilen ürün aktif katalogda bulunamadı.');
    const { book, buyer } = withDealer(state, form.partner), listPrice = getOrderListUnitPrice(state, product, form.package, form.qty) || unitPrice;
    const result = placeOrder(book, {
      customer: buyer.name, note: 'Bayi net satışı', deliveryMode: 'full', payment: form.payment, partialCollected: '0', shippingCost: '0',
      typedOrderDate: date, deliveryDate: date, promisedDate: '', editingOrderId: null, mergeAnswer: form.mergeAnswer, now: form.now,
      lines: [{ product, productId: definition.id, qty: Number(form.qty.toFixed(3)), qtyUnit: definition.saleUnit, pkg: productHasPackages(state, product) ? form.package : '', unitPrice,
        listUnitPriceSnapshot: listPrice, discountPct: Math.max(0, (listPrice - unitPrice) / listPrice * 100) }],
      dealerMeta: { dealerSale: true, dealerName: buyer.name, paymentTerm: form.paymentTerm, dueDate: form.paymentTerm === 'Vadeli' ? form.dueDate : '' }
    });
    return result.ok || result.ask ? result : refuse(result.message ? result.message + ' Bayi satışı kaydedilmedi.' : 'Bayi satışı kaydedilemedi; stok değişmedi.');
  }

  // Düzeltme penceresindeki bir satır: seçilebilen ambalajlar ve her ambalajın aldığı miktar (0: miktar elle yazılır).
  function dealerSaleLine(state, line, order) {
    const product = line.product || order.product, reference = line.productId || product, definition = productCatalogEntry(state, reference, { includeArchived: true });
    const choices = definition && definition.id === 'prd_walnut' ? [] : productPackageDefinitions(state, reference).map(item => item.name);
    const current = line.pkg || (choices.length ? 'Ambalajsız' : '');
    if (choices.length && !choices.includes(current)) choices.unshift(current);
    const unit = line.qtyUnit || (definition ? definition.saleUnit : productSaleUnit(state, product));
    const capacity = name => {
      const pkg = productPackageDefinition(state, reference, name, { includeInactive: true });
      if (!name || name === 'Ambalajsız' || isAutoBag(definition, name) || !pkg || pkg.isPackaging === false || !(Number(pkg.capacity) > 0)) return 0;
      return HasatProductCatalog.convertQuantityUnit(Number(pkg.capacity), pkg.unit || unit, unit);
    };
    return { product, reference, choices, unit, capacity, pkg: current, qty: Number(line.qty) || Number(order.qty) || 0, unitPrice: Number(line.unitPrice) || 0 };
  }

  // Bir satırın yeni ambalajı, miktarı ve fiyatı; hiçbir şey değişmediyse changed false olur.
  function readDealerLine(row, i, read) {
    const pkg = row.choices.length > 1 ? row.choices[Number(read('pkg' + i, String(Math.max(0, row.choices.indexOf(row.pkg)) + 1))) - 1] : row.pkg;
    if (pkg === undefined) return refuse('Geçersiz ambalaj seçimi.');
    const capacity = row.capacity(pkg);
    let qty = row.qty;
    if (capacity > 0) {
      const before = pkg === row.pkg ? Math.ceil(row.qty / capacity - 0.0000001) : 0, count = HasatLogic.parseDecimal(read('count' + i, String(before || 1)));
      if (!Number.isInteger(count) || count < 1) return refuse('Ambalaj adedi en az 1 olmalı.');
      if (count !== before) qty = Number((count * capacity).toFixed(3));
    } else qty = HasatLogic.parseDecimal(read('qty' + i, String(row.qty)));
    const unitPrice = HasatLogic.parseDecimal(read('price' + i, String(row.unitPrice)));
    if (!(qty > 0) || !(unitPrice > 0) || !Number.isFinite(qty * unitPrice)) return refuse('Miktar ve birim fiyat sıfırdan büyük olmalı.');
    return { ok: true, pkg, qty, unitPrice, changed: pkg !== row.pkg || qty !== row.qty || unitPrice !== row.unitPrice };
  }

  function correctDealerSale(state, orderId, answer, now) {
    const order = findOrder(state, orderId), read = (key, fallback) => String(answer(key, fallback) ?? '').trim();
    if (!order || !order.dealerSale) return refuse('Bu bayi satışı artık yok; değişiklik uygulanmadı.');
    const savedDate = order.orderDate || (order.createdAt || '').slice(0, 10);
    const partner = read('partner', order.dealerName || order.customer || ''), date = read('date', savedDate);
    if (!partner || !isDay(date)) return refuse('Bayi adı veya tarih geçersiz.');
    const changes = [];
    for (const [i, line] of orderLinesOf(order).entries()) {
      const next = readDealerLine(dealerSaleLine(state, line, order), i, read);
      if (!next.ok) return next;
      changes.push(next);
    }
    const term = read('term', order.paymentTerm === 'Vadeli' ? '2' : '1'), dueDate = term === '2' ? read('due', order.dueDate || '') : '';
    if (!['1', '2'].includes(term) || (term === '2' && !dueDate)) return refuse('Vade tarihi girin.');
    const payment = { 1: 'Ödenmedi', 2: 'Ödendi', 3: 'Kısmen Ödendi' }[read('payment', { 'Ödendi': '2', 'Kısmen Ödendi': '3' }[order.payment] || '1')];
    if (!payment) return refuse('Ödeme durumunu seçin.');
    const paid = payment === 'Kısmen Ödendi' ? HasatLogic.parseDecimal(read('paid', String(HasatLogic.getOrderCollected(order)))) : 0;
    const draft = orderDraft(state, order);
    if (!draft.ok) return draft;
    const { book, buyer } = withDealer(state, partner);
    const result = placeOrder(book, {
      ...draft, customer: buyer.name, payment, partialCollected: paid, deliveryMode: 'full', editingOrderId: orderId, now,
      ...(date !== savedDate ? { typedOrderDate: date, deliveryDate: date } : {}),
      lines: draft.lines.map((line, i) => {
        const { changed, pkg, qty, unitPrice } = changes[i];
        if (!changed) return line;
        const listPrice = getOrderListUnitPrice(state, line.product, pkg, qty) || unitPrice;
        return { ...line, pkg, qty, unitPrice, listUnitPriceSnapshot: listPrice, discountPct: Math.max(0, (listPrice - unitPrice) / listPrice * 100) };
      }),
      dealerMeta: { dealerSale: true, dealerName: buyer.name, paymentTerm: term === '2' ? 'Vadeli' : 'Peşin', dueDate }
    });
    return result.ok ? result : refuse(result.message ? result.message + ' Düzeltme uygulanmadı.' : 'Bayi satışı düzeltilemedi; kayıt ve stok değişmedi.');
  }

  function collectDealerSale(state, orderId, day) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order || !order.dealerSale) return refuse('');
      HasatLogic.setOrderCollected(order, Number(order.saleTotal) || 0);
      order.paidAt = day;
      return done('Bayi net satış ödemesi alındı olarak kaydedildi.');
    });
  }

  // Tedarik kaydının tutarları: nakliye ve hamaliye payı, ağırlık, üretici ödemesi, avans, borç ve stok partisi.

  const cents = value => Number(value.toFixed(2));
  const procurementList = state => state.procurements || [];
  const findProcurement = (state, id) => procurementList(state).find(record => record.id === id);
  const procurementProduct = (state, record) => productCatalogEntry(state, record.productId || record.product, { includeArchived: true });
  const procurementLabel = record => (record.batchCode ? record.batchCode + ' · ' : '') + record.product;

  function procurementTotal(record) {
    return (Number(record.goodsCost) || 0) + (Number(record.shipCost) || 0) + (Number(record.pkgCost) || 0);
  }

  // Hamaliye payı shipCost'un içindedir, handlingCost yalnız bu payın ne kadar olduğunu söyler. Böylece maliyet
  // toplamları ve eski sürümlü cihazlar aynı sonucu verir; nakliyenin kendisi shipCost - handlingCost'tur.
  function handlingOf(record) {
    return Math.min(positive(record && record.handlingCost), positive(record && record.shipCost));
  }

  function freightOf(record) {
    const handling = handlingOf(record), ship = Number(record && record.shipCost) || 0;
    return handling > 0 ? cents(ship - handling) : ship;
  }

  function withFreight(record, freight, handling) {
    const updated = { ...record, shipCost: handling > 0 ? cents(freight + handling) : freight };
    if (handling > 0) updated.handlingCost = handling; else delete updated.handlingCost;
    return updated;
  }

  // ---- Ağırlık ve birim ----

  const isMassUnit = unit => unit === 'kg' || unit === 'g';

  function procurementUnit(state, record) {
    return record.purchaseUnitSnapshot || procurementProduct(state, record)?.purchaseUnit || 'kg';
  }

  // Ağırlık alış ya da stok biriminden bulunur; adetle alınan ürünlerde kullanıcı kg yazar.
  function purchaseWeightKg(definition, qty, manualKg) {
    if (!definition || !(qty > 0)) return 0;
    if (isMassUnit(definition.purchaseUnit)) return HasatProductCatalog.convertQuantityUnit(qty, definition.purchaseUnit, 'kg');
    if (isMassUnit(definition.stockUnit)) return HasatProductCatalog.convertQuantityUnit(HasatProductCatalog.toStockQuantity(definition, qty, 'purchase'), definition.stockUnit, 'kg');
    return positive(manualKg);
  }

  function needsManualWeight(definition) {
    return !!definition && ![definition.purchaseUnit, definition.stockUnit].some(isMassUnit);
  }

  function procurementWeightKg(state, record) {
    return purchaseWeightKg(procurementProduct(state, record), Number(record.qty) || 0, record.shipmentWeightKg);
  }

  // ---- Üretici ödemesi ve avans: avans yalnız sonraki borcu azaltır, stok maliyetine karışmaz ----

  const hasSupplierPayment = record => Object.prototype.hasOwnProperty.call(record, 'supplierPaidAmount');
  const advanceApplicationsOf = record => Array.isArray(record && record.supplierAdvanceApplications) ? record.supplierAdvanceApplications : [];
  const appliedTotal = applications => applications.reduce((sum, app) => sum + positive(app && app.amount), 0);

  function supplierNameKey(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');
  }

  function getSupplierAdvanceApplied(record) {
    return appliedTotal(advanceApplicationsOf(record));
  }

  function getSupplierAdvanceUsed(state, record) {
    const sourceId = String(record && record.id || '');
    if (!sourceId) return 0;
    return procurementList(state).reduce((sum, target) =>
      sum + appliedTotal(advanceApplicationsOf(target).filter(app => String(app && app.sourceProcurementId || '') === sourceId)), 0);
  }

  function getSupplierAdvance(state, record) {
    return Math.max(0, cents((Number(record && record.supplierAdvanceAmount) || 0) - getSupplierAdvanceUsed(state, record)));
  }

  function getSupplierPayable(record) {
    if (!record || !hasSupplierPayment(record)) return 0;
    return Math.max(0, cents((Number(record.goodsCost) || 0) - (Number(record.supplierPaidAmount) || 0) - getSupplierAdvanceApplied(record)));
  }

  // Avans olmayan fazla ödeme: borca, sonraki alımlara, maliyete ve kâra karışmaz; kararı kullanıcı verir.
  function getSupplierExtra(record) {
    return positive(record && record.supplierExtraAmount);
  }

  function getLegacyUnallocatedBalance(record) {
    if (!record || hasSupplierPayment(record)) return 0;
    return Math.max(0, procurementTotal(record) - (Number(record.paidAmount) || 0));
  }

  const advanceSources = (state, supplier) => {
    const key = supplierNameKey(supplier);
    return !key ? [] : procurementList(state).filter(source =>
      source && source.supplierAdvanceConfirmed === true && supplierNameKey(source.supplierAdvanceRecipient || source.supplier) === key);
  };

  function getAvailableSupplierAdvance(state, supplier, excludeProcurementId) {
    return cents(advanceSources(state, supplier).filter(source => String(source.id || '') !== String(excludeProcurementId || ''))
      .reduce((sum, source) => sum + getSupplierAdvance(state, source), 0));
  }

  // Eski avanslar eskiden yeniye, üreticiye kalan borç kadar mahsup edilir.
  function buildSupplierAdvanceApplications(state, supplier, maximumAmount, now) {
    const applications = [], day = source => String(source.procurementDate || source.date || '');
    let remaining = positive(maximumAmount);
    for (const source of advanceSources(state, supplier).sort((a, b) => day(a).localeCompare(day(b)) || String(a.id || '').localeCompare(String(b.id || '')))) {
      if (remaining <= 0.005) break;
      const available = getSupplierAdvance(state, source), amount = cents(Math.min(available, remaining));
      if (available <= 0.005 || amount <= 0) continue;
      applications.push({ sourceProcurementId: String(source.id), sourceBatchCode: source.batchCode || '', supplier: String(supplier || '').trim(), amount, appliedAt: now.toISOString() });
      remaining = cents(remaining - amount);
    }
    return applications;
  }

  // Tek ürün formundaki avans kutusu: kayıtlı alımda eski mahsup korunur, yeni alımda kalan borca göre bulunur.
  function supplierAdvancePreview(state, { supplier, goodsCost, paid, editingId }) {
    const current = editingId ? findProcurement(state, editingId) : null, available = getAvailableSupplierAdvance(state, supplier, editingId);
    const applied = current ? getSupplierAdvanceApplied(current) : Math.min(available, Math.max(0, goodsCost - paid));
    return { existing: !!current, available, applied, remaining: current ? available : Math.max(0, available - applied) };
  }

  // ---- Tedarikin stok partisi ----

  // Kayıt ile parti birbirini doğrulamıyorsa eşleştirme yapılmaz.
  function findProcurementStockBatch(state, record) {
    if (!record || !record.id) return null;
    const stock = state.stock || [], owned = stock.filter(item => item && String(item.procurementId || '') === String(record.id));
    const explicit = record.stockBatchId ? stock.find(item => item && String(item.id) === String(record.stockBatchId)) : null;
    if (owned.length > 1 || (owned.length === 1 && explicit && owned[0].id !== explicit.id) ||
        (owned.length === 0 && explicit && explicit.procurementId && String(explicit.procurementId) !== String(record.id))) return null;
    return owned[0] || explicit || null;
  }

  const stockQtyOf = record => Number(record.stockQtyAdded) || Number(record.qty) || 0;

  // Partisi bulunamayan veya bir kısmı çıkmış alım: maliyeti artık satışlara da işlemiştir.
  function isProcurementUsed(state, record) {
    const batch = findProcurementStockBatch(state, record);
    return !batch || stockQtyOf(record) - (Number(batch.qty) || 0) > 0.000001;
  }

  function batchMovementQty(records, batchId, field) {
    return (Array.isArray(records) ? records : []).reduce((total, record) => total + (Array.isArray(record && record[field]) ? record[field] : [])
      .reduce((sum, movement) => String(movement && movement.stockId || '') === String(batchId) ? sum + positive(movement && movement.qty) : sum, 0), 0);
  }

  // Partiden çıkan miktarın kayıtlarla mutabakatı.
  function procurementOutflow(state, record) {
    const batch = findProcurementStockBatch(state, record), moved = (list, field = 'stockMovements') => batch ? batchMovementQty(list, batch.id, field) : 0;
    const remaining = batch ? positive(batch.qty) : 0, added = positive(stockQtyOf(record)), consumed = Math.max(0, added - remaining);
    const orders = moved(state.orders), waste = moved(state.wasteLogs);
    const consignments = Math.max(0, moved(state.consignments) - moved(state.consignments, 'returnedStockMovements')), recorded = orders + waste + consignments;
    return { batch, added, remaining, consumed, orders, waste, consignments, recorded, gap: Number((consumed - recorded).toFixed(3)) };
  }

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

  // Tedarik partileri: kayıtlardan türetilir, bağlanır, birleştirilir, ayrılır ve adlandırılır. Hiçbiri tutar, miktar ve stoğa dokunmaz.

  const partyNameOf = party => party.records.map(record => record.shipmentName).find(Boolean) || '';

  // Numara tedarik tarihine göre verilir, saklanmaz. shipmentId taşımayan kayıt tek başına bir partidir; ürün kodları (ZY01…) hiç değişmez.
  function procurementParties(list) {
    const groups = new Map();
    list.forEach((record, index) => {
      const key = record.shipmentId || 'single:' + record.id, date = String(record.procurementDate || record.date || '');
      if (!groups.has(key)) groups.set(key, { key, records: [], order: 0, date: '' });
      const party = groups.get(key);
      party.records.push(record);
      party.order = index; // Liste yeniden eskiye dizilidir; büyük sıra daha eski kayıttır.
      if (date && (!party.date || date < party.date)) party.date = date;
    });
    const parties = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || b.order - a.order);
    parties.forEach((party, i) => { party.number = i + 1; });
    return parties.reverse();
  }

  function partyRecords(state, key) {
    return String(key).startsWith('single:') ? procurementList(state).filter(record => 'single:' + record.id === key) : shipmentRecords(state, key);
  }

  function shipmentIdMaker(state, now) {
    const used = new Set(procurementList(state).map(record => record.shipmentId).filter(Boolean)), base = 'ship_link_' + now.getTime();
    return () => {
      let id = base, i = 0;
      while (used.has(id)) id = base + '_' + (i += 1);
      used.add(id);
      return id;
    };
  }

  // ---- Tek duran kayıtları bağlama ----

  // Yalnız duran kayıtlar bağlanabilir; hiç karara bağlanmamış aynı tarihli kayıtlar önerilir.
  function linkableProcurements(state) {
    const records = procurementParties(procurementList(state)).filter(party => party.records.length === 1).map(party => party.records[0]), days = {};
    for (const record of records) if (!record.shipmentId && record.procurementDate) days[record.procurementDate] = (days[record.procurementDate] || 0) + 1;
    return { records, suggested: records.filter(record => !record.shipmentId && days[record.procurementDate] > 1) };
  }

  // Seçenekler: ayrı kalsın, aynı günün partisi, yeni parti (tarihi boş veya farklı kayıtlar da birlikte gelmiş olabilir) veya var olan parti.
  function partyLinkChoices(state) {
    const { records, suggested } = linkableProcurements(state);
    const days = [...new Set(records.map(record => record.procurementDate).filter(Boolean))].sort();
    return {
      records, suggested,
      choices: [{ value: 'solo', type: 'solo' }, ...days.map(day => ({ value: 'day:' + day, type: 'day', day })),
        ...Array.from({ length: Math.floor(records.length / 2) }, (_, i) => ({ value: 'new:' + (i + 1), type: 'new', number: i + 1 })),
        ...procurementParties(procurementList(state)).filter(party => party.records.length > 1).map(party => ({ value: 'ship:' + party.key, type: 'party', party }))],
      initial: record => suggested.includes(record) ? 'day:' + record.procurementDate : 'solo'
    };
  }

  function linkParties(state, read, now) {
    return change(state, book => {
      const { records, choices, initial } = partyLinkChoices(book), picked = [];
      for (const record of records) {
        const choice = read('party_' + record.id, initial(record));
        if (choice === null) return refuse('');
        if (!choices.some(option => option.value === choice)) return refuse('Geçersiz parti seçimi.');
        picked.push(choice);
      }
      const lonely = picked.find(choice => choice.startsWith('new:') && picked.filter(other => other === choice).length < 2);
      if (lonely) return refuse('Yeni parti ' + lonely.slice(4) + ' için en az iki ürün seçin.');
      const newId = shipmentIdMaker(book, now), shared = {}, target = new Map();
      records.forEach((record, i) => {
        const choice = picked[i];
        target.set(record.id, choice.startsWith('ship:') ? choice.slice(5) : choice === 'solo' ? record.shipmentId || newId() : shared[choice] = shared[choice] || newId());
      });
      const touched = new Set(target.values());
      // Elle girilmiş paylar korunur: bağlama hiçbir tutarı ve stok maliyetini değiştirmez.
      book.procurements = book.procurements.map(record => target.has(record.id) ? { ...record, shipmentId: target.get(record.id), shipmentFreightManual: true }
        : touched.has(record.shipmentId) && !record.shipmentFreightManual ? { ...record, shipmentFreightManual: true } : record);
      return done('Partiler oluşturuldu; girdiğiniz nakliye, ambalaj ve maliyetler aynen korundu.');
    });
  }

  function detachFromParty(state, id, now) {
    return change(state, book => {
      const record = findProcurement(book, id);
      if (!record || shipmentRecords(book, record.shipmentId).length < 2) return refuse('');
      const { shipmentOrigins, ...kept } = record;
      replaceProcurement(book, { ...kept, shipmentId: shipmentIdMaker(book, now)(), shipmentName: '', shipmentFreightManual: true });
      return done('Ürün partiden ayrıldı; nakliye payı ve maliyeti kendisinde kaldı.');
    });
  }

  // ---- Birleştirme ve taşıma: partinin tamamı (recordId yoksa) veya tek ürünü ----

  function partyMove(state, key, recordId) {
    const parties = procurementParties(procurementList(state)), source = parties.find(party => party.key === key), targets = parties.filter(party => party.key !== key);
    const moving = !source ? [] : recordId ? source.records.filter(record => record.id === recordId) : source.records;
    return moving.length && targets.length ? { source, moving, targets, whole: !recordId } : null;
  }

  function partyMoveName(move, targetKey) {
    const target = move.targets.find(party => party.key === targetKey);
    return target && partyNameOf(target) || (move.whole ? partyNameOf(move.source) : '');
  }

  // Taşımadan sonraki kayıtlar ve taşınanların bulunduğu parti; hedef yoksa null.
  function movedParty(state, move, targetKey, name, now) {
    const next = move.targets.some(party => party.key === targetKey) &&
      HasatLogic.movePartyRecords(procurementList(state), move.moving.map(record => record.id), targetKey, name, shipmentIdMaker(state, now)());
    return next ? { next, party: procurementParties(next).find(party => party.records.some(record => record.id === move.moving[0].id)) } : null;
  }

  function moveParty(state, key, recordId, read, now) {
    return change(state, book => {
      const move = partyMove(book, key, recordId), target = move && read('target', move.targets[0].key), name = target && read('name', partyMoveName(move, target));
      if (!move || target === null || name === null) return refuse('');
      const result = movedParty(book, move, target, name, now);
      if (!result) return refuse('Geçersiz parti seçimi.');
      book.procurements = result.next;
      return { ...done((recordId ? 'Ürün taşındı' : 'Partiler birleşti') + '; yeni numarası: Parti ' + result.party.number + '. Maliyet ve stok değişmedi.'), openKey: result.party.key };
    });
  }

  function splitParty(state, key, groupId) {
    return change(state, book => {
      const next = HasatLogic.splitPartyGroup(procurementList(book), key, groupId);
      if (!next) return refuse('Geçersiz parti seçimi.');
      book.procurements = next;
      return done('Birleştirme çözüldü; ürünler geldikleri partiye döndü. Maliyet ve stok değişmedi.');
    });
  }

  function renameParty(state, key, read) {
    return change(state, book => {
      const records = partyRecords(book, key), answer = records.length ? read('name', partyNameOf({ records })) : null;
      if (answer === null) return refuse('');
      const name = String(answer).trim().slice(0, 80);
      for (const record of records) record.shipmentName = name;
      return done(name ? 'Parti adı kaydedildi.' : 'Parti adı kaldırıldı.');
    });
  }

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

  // Ambalaj: tür ekleme, birim maliyet, stok ve ad düzeltme, sayım ve geri dönüşlü varlık kaydı.

  const packageStockOf = (state, name) => Number((state.pkgStock || {})[name]) || 0;
  const packageCostOf = (state, name) => Number((state.pkgCosts || {})[name]) || 0;
  const packagePurchaseList = state => state.packagingPurchases || [];
  const hasPackageType = (state, name) => Object.prototype.hasOwnProperty.call(state.pkgCosts || {}, name);

  // Ürün stoğu ile ambalaj stoğunun parasal değeri; bütün ekranlar buradan okur.
  function stockWorth(state) {
    return {
      products: (state.stock || []).reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.cost) || 0), 0),
      packages: Object.keys(state.pkgCosts || {}).reduce((sum, name) => sum + packageCostOf(state, name) * packageStockOf(state, name), 0)
    };
  }

  // Stok, sebebini söyleyen bir iz bırakarak değişir.
  function setPackageStock(book, name, newQty, source, id, now) {
    const previousQty = packageStockOf(book, name);
    book.pkgStock[name] = newQty;
    book.packageStockAdjustments = [...(Array.isArray(book.packageStockAdjustments) ? book.packageStockAdjustments : []),
      { id: 'pkg_adj_' + now.getTime() + '_' + id, date: now.toISOString(), name, previousQty, newQty, delta: newQty - previousQty, source }];
  }
  const randomTail = () => Math.random().toString(36).slice(2, 6);

  // 1L cam şişe 0 TL ile tanımlandı. Gerçek maliyet girilince yalnızca maliyeti 0 kalmış
  // 1L cam şişe satırları tamamlanır; başka ambalajın veya dolu bir maliyetin kaydı değişmez.
  function fillMissingGlassLitreCost(book) {
    const name = '1L Cam Şişe', unitCost = packageCostOf(book, name);
    if (!(unitCost > 0)) return;
    for (const order of book.orders || []) {
      let added = 0;
      for (const line of Array.isArray(order.lines) ? order.lines : []) {
        if (line.pkg !== name || line.pkgCostSnapshot !== 0 || !(Number(line.pkgCount) > 0)) continue;
        line.pkgCostSnapshot = cents(Number(line.pkgCount) * unitCost);
        added += line.pkgCostSnapshot;
      }
      if (added > 0) order.pkgCost = cents((Number(order.pkgCost) || 0) + added);
    }
  }
  // Ambalajı değiştiren her işlem böyle biter; message, tamamlama yapılmadan önce hazırlanmış olur.
  const packageDone = (book, message) => { fillMissingGlassLitreCost(book); return done(message); };

  // ---- Ambalajın kullanımı ----

  // O günden bugüne sipariş, fire ve konsinyeyle çıkan net adet.
  function packageUsedSince(state, name, purchase) {
    const day = String(purchase.date || '').slice(0, 10), since = value => String(value || '').slice(0, 10) >= day;
    let moved = 0;
    for (const order of state.orders || []) if (order.stockDeducted === true && since(order.deliveryDate || order.orderDate)) {
      for (const line of orderLinesOf(order)) if (line.pkg === name) moved += positive(line.pkgCount);
    }
    for (const log of state.wasteLogs || []) if (log.package === name && since(log.date)) moved += positive(log.packageCount);
    for (const c of state.consignments || []) if (c.package === name && since(c.date)) moved += Math.max(0, consignmentPackageStockCount(state, c) - positive(c.returnedPackageCount));
    return moved;
  }

  // Alımdan sonra stoktan net çıkan adet: kullanım ile sonradan elle yapılan stok düzeltmeleri.
  function packageMovedSince(state, name, purchase) {
    const stamp = Number((/^pkg_(\d{13})/.exec(purchase.id) || [])[1]) || Date.parse(String(purchase.date || '').slice(0, 10)) || 0;
    return (state.packageStockAdjustments || []).reduce((moved, row) =>
      row.name === name && Date.parse(row.date) > stamp ? moved - (Number(row.delta) || 0) : moved, packageUsedSince(state, name, purchase));
  }

  function repricePackage(book, name, unitOf) {
    return HasatLogic.repricePackageUse(book, name, unitOf, line => calcOrderPkgCost(book, line.productId || line.product, line.qty, name).count);
  }

  function packageEffectText(effect) {
    const parts = [effect.orders && effect.orders + ' sipariş', effect.waste && effect.waste + ' fire/hediye kaydı', effect.consignments && effect.consignments + ' konsinye kaydı'].filter(Boolean);
    return (parts.length ? ' ' + parts.join(' ve ') + ' güncellendi (ambalaj maliyeti ' + (effect.difference > 0 ? '+' : '') + money(effect.difference) + ').' : '') +
      (effect.skipped ? ' Satır maliyeti kayıtlı olmayan ' + effect.skipped + ' eski sipariş değişmedi.' : '');
  }

  // Stoğu eskiden elle yazılmış ambalajlar: kullanılıyor ya da stokta duruyor ama hiç alım kaydı yok.
  function unrecordedPackages(state) {
    const recorded = new Set(packagePurchaseList(state).map(record => record.name)), used = HasatLogic.usedPackageNames(state);
    return Object.keys(state.pkgCosts || {}).filter(name => used.has(name) && !recorded.has(name));
  }

  // ---- Tür ekleme ve düzeltme ----

  function addPackageType(state, input) {
    return change(state, book => {
      const name = String(input.name || '').trim(), qty = Math.max(0, parseInt(input.qty, 10) || 0);
      if (!name) return refuse('');
      book.pkgCosts[name] = Math.max(0, parseFloat(input.cost) || 0);
      if (qty > 0) setPackageStock(book, name, packageStockOf(book, name) + qty, 'package_type_opening_or_addition', randomTail(), input.now);
      else book.pkgStock[name] = packageStockOf(book, name);
      return packageDone(book, 'Ambalaj kalemi eklendi/güncellendi.');
    });
  }

  // Siparişler ambalaja adıyla bağlıdır; ad değişince bağlı kayıtların hepsi birlikte değişir.
  function renamePackage(book, from, to) {
    const swap = (row, field) => { if (row && row[field] === from) row[field] = to; };
    const fixOrder = order => { swap(order, 'pkg'); swap(order, 'package'); (order.lines || []).forEach(line => swap(line, 'pkg')); };
    const returns = (book.customerReturns || []).filter(item => item.undo);
    // Sonradan değişmemiş siparişin iadesi, ad değişse de geri alınabilir kalır.
    const marked = returns.filter(item => item.undo.kept).map(item => ({ undo: item.undo, order: findOrder(book, item.orderId) }))
      .filter(item => item.order && orderMark(item.order) === item.undo.kept.mark);
    for (const map of [book.pkgCosts, book.pkgStock]) if (Object.prototype.hasOwnProperty.call(map, from)) { map[to] = map[from]; delete map[from]; }
    (book.orders || []).forEach(fixOrder);
    for (const { undo } of returns) {
      if (undo.order) fixOrder(undo.order);
      for (const pair of undo.packages || []) if (pair[0] === from) pair[0] = to;
    }
    for (const item of marked) item.undo.kept.mark = orderMark(item.order);
    for (const row of [...(book.consignments || []), ...(book.wasteLogs || []), ...(book.returnableContainerAssets || [])]) swap(row, 'package');
    for (const row of [...packagePurchaseList(book), ...(book.packageStockAdjustments || [])]) swap(row, 'name');
    for (const product of book.productCatalog || []) (product.packages || []).forEach(item => swap(item, 'name'));
  }

  // fixedName: hazır ambalajların litre/kg kapasitesi ada bağlıdır; ad yalnız sonradan eklenenlerde değişir.
  function correctPackage(state, name, fixedName, read, now) {
    return change(state, book => {
      if (!hasPackageType(book, name)) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      const answers = [], ask = (key, fallback) => { const answer = answers.includes(null) ? null : read(key, fallback); answers.push(answer); return answer; };
      const stock = packageStockOf(book, name), nextName = fixedName ? name : ask('name', name), costText = ask('cost', String(packageCostOf(book, name)));
      const stockText = ask('stock', String(stock)), reflect = ask('reflect', '1'), from = reflect === '2' ? ask('from', HasatLogic.toLocalDateKey(now)) : '';
      if (answers.includes(null)) return refuse('');
      const target = nextName.trim(), cost = HasatLogic.parseDecimal(costText), newStock = HasatLogic.parseDecimal(stockText), key = text => text.toLocaleLowerCase('tr-TR');
      if (!target || !Number.isFinite(cost) || cost < 0 || !Number.isInteger(newStock) || newStock < 0 || (reflect === '2' && !isDay(from))) return refuse('Ad, birim maliyet, stok adedi ve tarihi kontrol edin.');
      if (target !== name && (target === 'Ambalajsız' || Object.keys(book.pkgCosts).some(other => other !== name && key(other) === key(target)))) return refuse('Bu adla başka bir ambalaj var.');
      if (reflect !== '1' && !(cost > 0)) return refuse('Eski siparişlere yansıtmak için birim maliyet sıfırdan büyük olmalı.');

      book.pkgCosts[name] = Number(cost.toFixed(4));
      if (newStock !== stock) setPackageStock(book, name, newStock, 'manual_stock_adjustment', randomTail(), now);
      const effect = reflect === '1' ? { difference: 0 } : repricePackage(book, name, date => reflect === '3' || date >= from ? cost : null);
      if (target !== name) renamePackage(book, name, target);
      return { ...packageDone(book, target + ' güncellendi.' + packageEffectText(effect)), name: target };
    });
  }

  // ---- Sayım ----

  // counts: [ambalaj, yazılan adet]. Boş satır sayılmamış demektir.
  function packageCountRows(state, counts) {
    return counts.filter(([name, text]) => hasPackageType(state, name) && String(text ?? '').trim() !== '')
      .map(([name, text]) => ({ name, counted: Number(text), stock: packageStockOf(state, name), cost: packageCostOf(state, name) }));
  }

  function countDifference(value) {
    return (value > 0 ? '+' : '−') + num(Math.abs(value));
  }

  // Yalnız yazılan satırlar değişir, her fark iz bırakır; maliyete dokunulmaz.
  function countPackages(state, counts, now) {
    return change(state, book => {
      const rows = packageCountRows(book, counts), different = rows.filter(row => row.counted !== row.stock), wrong = rows.find(row => !Number.isInteger(row.counted) || row.counted < 0);
      if (!rows.length) return refuse('Saydığınız en az bir ambalajın adedini yazın.');
      if (wrong) return refuse(wrong.name + ': adet sıfır veya daha büyük bir tam sayı olmalı.');
      if (!different.length) return { ...refuse(rows.length + ' ambalaj sayıldı, hepsi tutuyor. Stok değişmedi.'), matches: true };
      different.forEach((row, i) => setPackageStock(book, row.name, row.counted, 'stock_count', i, now));
      const text = different.slice(0, 3).map(row => row.name + ' ' + countDifference(row.counted - row.stock)).join(', ') + (different.length > 3 ? ' ve ' + (different.length - 3) + ' ambalaj daha' : '');
      return packageDone(book, 'Sayım kaydedildi: ' + rows.length + ' ambalaj sayıldı, ' + different.length + ' fark düzeltildi (' + text + ').');
    });
  }

  // ---- Geri dönüşlü varlık: gider ya da stok maliyeti oluşturmaz ----

  function returnablePackageChoices(state) {
    const choices = activeProductDefinitions(state).flatMap(product => (product.packages || [])
      .filter(item => item && item.active !== false && item.returnable === true && item.isPackaging !== false)
      .map(item => ({ productId: product.id, product: product.name, packageId: item.id, package: item.name, capacity: Number(item.capacity), capacityUnit: item.unit || product.saleUnit })));
    const isOilDrum = item => item.package === '80L İade Bidon' && item.productId === 'prd_oil';
    if (!choices.some(isOilDrum)) choices.push({ productId: 'prd_oil', product: productCatalogEntry(state, 'prd_oil', { includeArchived: true })?.name || 'Zeytinyağı', packageId: null, package: '80L İade Bidon', capacity: 80, capacityUnit: 'L' });
    return { choices, initial: String(choices.findIndex(isOilDrum) + 1) };
  }

  function addReturnableAssets(state, read, now) {
    return change(state, book => {
      const { choices, initial } = returnablePackageChoices(book), picked = read('package', initial);
      if (picked === null) return refuse('');
      const choice = choices[Number(picked) - 1];
      if (!choice) return refuse('Geçersiz geri dönüşlü ambalaj seçimi.');
      const answer = read('count', '1'), count = answer === null ? 0 : HasatLogic.parseDecimal(answer);
      if (answer === null) return refuse('');
      if (!Number.isInteger(count) || count < 1 || count > 500) return refuse('Varlık adedi 1 ile 500 arasında tam sayı olmalıdır.');
      const assets = book.returnableContainerAssets = Array.isArray(book.returnableContainerAssets) ? book.returnableContainerAssets : [];
      const existing = assets.filter(asset => returnableAssetMatchesRequirement(asset, choice)).length, date = HasatLogic.toLocalDateKey(now), plain = value => String(value).replace(/[^A-Za-z0-9_-]/g, '');
      for (let i = 1; i <= count; i++) {
        assets.push({
          id: 'rc_' + plain(choice.productId) + '_' + plain(choice.packageId || 'legacy') + '_' + now.getTime().toString(36) + '_' + (existing + i),
          productId: choice.productId, packageId: choice.packageId || null, product: choice.product, package: choice.package,
          capacity: choice.capacity, capacityUnit: choice.capacityUnit, ...(choice.package === '80L İade Bidon' ? { capacityL: 80 } : {}),
          status: 'available', acquisitionDate: date, acquisitionCost: null,
          acquisitionNote: 'İşletmeye ait geri dönüşlü ambalaj fiziksel varlığı. Kayıt tek başına yeni gider veya stok maliyeti oluşturmaz.',
          currentCustomer: null, currentOrderId: null, issuedAt: null, returnedAt: null,
          movements: [{ type: 'acquired', date, note: 'İşletme varlığı olarak kaydedildi; ayrıca maliyet yazılmadı.' }]
        });
      }
      return done(count + ' adet ' + choice.package + ' işletme varlığı olarak kaydedildi.');
    });
  }

  // Ambalaj alımı: tek alım, parti, eski alım, düzeltme ve silme. Stok, ortalama maliyet ve istenirse eski siparişler birlikte değişir.

  const isPastPurchase = record => Number.isFinite(record.stockPool);
  const namedPurchases = (book, name) => packagePurchaseList(book).filter(item => item.name === name);

  function addPackagePurchase(book, row) {
    const { name } = row, beforeQty = packageStockOf(book, name), beforeCost = packageCostOf(book, name);
    (book.packagingPurchases = packagePurchaseList(book)).push({ ...row, total: HasatLogic.packagePurchaseTotal(row), beforeQty, beforeCost });
    book.pkgStock[name] = beforeQty + row.qty;
    book.pkgCosts[name] = HasatLogic.averagePackageCost(beforeQty, beforeCost, row.qty, HasatLogic.packagePurchaseUnitCost(row));
  }

  // Adedi stokta zaten sayılı olan eski alımı tarih sırasındaki yerine koyar; stok ve maliyet henüz değişmez.
  function placePastPackagePurchase(book, row) {
    const { name } = row, list = book.packagingPurchases = packagePurchaseList(book);
    const { record, nextId } = HasatLogic.pastPackagePurchase({ purchases: namedPurchases(book, name), row, stock: packageStockOf(book, name), cost: packageCostOf(book, name),
      used: packageUsedSince(book, name, row), movedSince: purchase => packageMovedSince(book, name, purchase) });
    list.splice(nextId ? list.findIndex(item => item.id === nextId && item.name === name) : list.length, 0, record);
  }

  // Alımın eski ortalamasıyla yazılmış kullanımları bulur; başka fiyatla yazılmış kayda dokunmaz.
  const purchaseUnitOf = changes => (date, old, count) => {
    const match = changes.filter(item => date >= item.date && Math.abs(old - count * item.from) <= 0.011).pop();
    return match ? match.to : null;
  };

  // Değişikliği adımlara çevirir: ambalaj türü değiştiyse yeni türe eklenir, eski türden çıkar.
  // Stok ara adımda eksiye inmesin diye artanlar önce, azalanlar sonra uygulanır.
  function packageChangeSteps(book, changes) {
    return changes.flatMap(({ id, next }) => {
      const record = book.packagingPurchases.find(item => item.id === id), { name } = record, past = isPastPurchase(record);
      if (next && next.name !== name) {
        const leave = { id, name, next: null, delta: past ? 0 : -record.qty };
        if (!past) { addPackagePurchase(book, { ...record, ...next }); return leave; }
        placePastPackagePurchase(book, { ...record, ...next });
        return [leave, { id, name: next.name, next, delta: 0 }];
      }
      const same = next && next.date === record.date && ['qty', 'unitPrice', 'shipCost'].every(key => (Number(next[key]) || 0) === (Number(record[key]) || 0));
      return same ? [] : { id, name, next, delta: past ? 0 : (next ? next.qty : 0) - record.qty };
    }).sort((a, b) => b.delta - a.delta);
  }

  // next null ise alım silinir. Kaydı yerinde değiştirir; stok eksisini çağıran en sonda denetler.
  function applyPackageChanges(book, changes, reflect) {
    const steps = packageChangeSteps(book, changes), kept = new Set(), skipped = new Map(), others = new Set();
    const find = (id, name) => book.packagingPurchases.find(item => item.id === id && item.name === name);
    let difference = 0;
    for (const { id, name, next } of steps) {
      const record = find(id, name);
      const result = HasatLogic.revisePackagePurchase({ purchases: namedPurchases(book, name), id, next, stock: packageStockOf(book, name), cost: packageCostOf(book, name),
        movedSince: purchase => packageMovedSince(book, name, purchase) });
      book.pkgStock[name] = result.stock;
      book.pkgCosts[name] = result.cost;
      for (const { id: snapshotId, beforeQty, beforeCost } of result.snapshots) Object.assign(find(snapshotId, name), { beforeQty, beforeCost });
      if (result.kept) kept.add(name);
      if (reflect) {
        const effect = repricePackage(book, name, purchaseUnitOf(result.changes));
        difference += effect.difference;
        skipped.set(name, effect.skipped);
      }
      // Eski alım girilirken başka birim maliyetle yazılmış siparişler değişmez; sayısı kullanıcıya söylenir.
      if (reflect && next && isPastPurchase(record) && result.changes.length) for (const order of book.orders) {
        const differs = line => line.pkg === name && Number(line.pkgCount) > 0 && Number.isFinite(line.pkgCostSnapshot) &&
          !result.changes.some(item => Math.abs(line.pkgCostSnapshot - line.pkgCount * item.to) <= 0.011);
        if (String(order.orderDate || order.deliveryDate || '').slice(0, 10) >= next.date && (order.lines || []).some(differs)) others.add(order.id);
      }
      if (next) Object.assign(record, next, { total: HasatLogic.packagePurchaseTotal(next) });
      else book.packagingPurchases = book.packagingPurchases.filter(item => item !== record);
    }
    return { kept, difference, others: others.size, skipped: [...skipped.values()].reduce((sum, count) => sum + count, 0), names: [...new Set(steps.map(step => step.name))] };
  }

  function packageShortageText(book, names) {
    const name = names.find(item => book.pkgStock[item] < 0);
    return name ? name + ': bu alımın bir kısmı kullanılmış, değişiklik stoğu ' + num(-book.pkgStock[name]) + ' adet eksiye düşürüyor. Adedi artırın veya önce ambalajın yanındaki Düzenle ile stoğu düzeltin.' : '';
  }

  function packageChangeText(before, book, result) {
    const differs = (list, old, key) => (list || []).filter((row, i) => row[key] !== (old || [])[i]?.[key]).length, priceOf = (source, name) => money(packageCostOf(source, name));
    const moved = Object.keys(book.pkgCosts).filter(name => Math.abs(packageCostOf(book, name) - packageCostOf(before, name)) >= 0.005), kept = [...result.kept].filter(name => !moved.includes(name));
    return (moved.length > 3 ? ' ' + moved.length + ' ambalajın birim maliyeti yeniden hesaplandı.'
      : moved.map(name => ' ' + name + ' birim maliyeti ' + (packageCostOf(before, name) > 0 ? priceOf(before, name) + ' → ' : '') + priceOf(book, name) + '.').join('')) +
      (kept.length ? ' ' + kept.map(name => name + ' (' + priceOf(book, name) + ')').join(', ') + ' birim maliyeti olduğu gibi kaldı; ambalajın yanındaki Düzenle ile değiştirebilirsiniz.' : '') +
      packageEffectText({ orders: differs(book.orders, before.orders, 'pkgCost'), waste: differs(book.wasteLogs, before.wasteLogs, 'packageCostImpact'),
        consignments: differs(book.consignments, before.consignments, 'packageUnitCostSnapshot'), difference: result.difference, skipped: result.skipped }) +
      (result.others ? ' ' + result.others + ' sipariş başka bir birim maliyetle yazıldığı için değişmedi; ambalajın yanındaki Düzenle ile seçtiğiniz tarihten sonrasına işleyebilirsiniz.' : '');
  }

  // ---- Tek alımı düzeltme, silme ----

  function purchasePackageNames(state, record) {
    return [...new Set([...Object.keys(state.pkgCosts || {}), record.name])];
  }

  function correctPackagePurchase(state, id, read) {
    return change(state, book => {
      const record = packagePurchaseList(book).find(item => item.id === id);
      if (!record) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      const names = purchasePackageNames(book, record), answers = {};
      for (const [key, fallback] of [['name', String(names.indexOf(record.name) + 1)], ['date', record.date || ''], ['qty', String(record.qty)], ['price', String(record.unitPrice)], ['ship', String(Number(record.shipCost) || 0)], ['reflect', '1']]) {
        answers[key] = read(key, fallback);
        if (answers[key] === null) return refuse('');
      }
      const next = { name: names[Number(answers.name) - 1], date: answers.date, qty: HasatLogic.parseDecimal(answers.qty), unitPrice: HasatLogic.parseDecimal(answers.price),
        shipCost: String(answers.ship).trim() === '' ? 0 : HasatLogic.parseDecimal(answers.ship) };
      if (!next.name || !isDay(next.date) || !Number.isInteger(next.qty) || next.qty < 1 || !Number.isFinite(next.unitPrice) || next.unitPrice <= 0 || !Number.isFinite(next.shipCost) || next.shipCost < 0) {
        return refuse('Ambalaj, tarih, adet (tam sayı), alış fiyatı ve nakliyeyi kontrol edin.');
      }
      return revisePurchases(state, book, [{ id, next }], String(answers.reflect) === '1', 'Ambalaj alımı düzeltildi.');
    });
  }

  function revisePurchases(before, book, changes, reflect, message) {
    const result = applyPackageChanges(book, changes, reflect), shortage = packageShortageText(book, result.names);
    return shortage ? refuse(shortage) : packageDone(book, message + packageChangeText(before, book, result));
  }

  function deletePackagePurchases(state, ids, reflect, message) {
    return change(state, book => {
      const found = ids.filter(id => packagePurchaseList(book).some(item => item.id === id));
      return found.length ? revisePurchases(state, book, found.map(id => ({ id, next: null })), reflect, message) : refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
    });
  }

  // ---- Parti: alımlar ortak `shipmentId` taşır; her satır ayrı kayıttır ve nakliye payını kendi üstünde tutar ----

  function packagePurchaseGroups(state) {
    const groups = new Map();
    for (const record of packagePurchaseList(state)) {
      const key = record.shipmentId || record.id;
      if (!groups.has(key)) groups.set(key, { key, party: !!record.shipmentId, records: [] });
      groups.get(key).records.push(record);
    }
    return [...groups.values()];
  }

  // Nakliyesiz tutar, nakliye ve toplam.
  function packageGroupTotals(group) {
    const sum = read => group.records.reduce((total, record) => total + read(record), 0), freight = sum(record => Number(record.shipCost) || 0), total = sum(HasatLogic.packagePurchaseTotal);
    return { goods: total - freight, freight, total };
  }

  function dissolvePackageParty(state, key) {
    return change(state, book => {
      const group = packagePurchaseGroups(book).find(item => item.key === key);
      if (!group) return refuse('');
      for (const record of group.records) { delete record.shipmentId; delete record.shipmentName; }
      return packageDone(book, 'Parti dağıtıldı. Alımlar ve nakliye payları aynen kaldı.');
    });
  }

  // ---- Alım formu: yeni alım da, kayıtlı alımların düzeltilip tek partide toplanması da aynı satırları kullanır ----

  // past: adedi stokta zaten sayılı eski alım. picked: listeden seçildiği için boş bırakılırsa sessizce atlanmaz.
  function packageLineIsEmpty(line) {
    return !line.id && !line.picked && ['qty', 'unitPrice', 'amount'].every(key => String(line[key]).trim() === '');
  }

  // Son yazılan alan esastır: tutar yazıldıysa birim fiyat ondan bulunur.
  function packageLineUnit(line) {
    if (line.by !== 'amount') return Number(line.unitPrice) || 0;
    return Number(line.qty) > 0 ? Number(((Number(line.amount) || 0) / Number(line.qty)).toFixed(8)) : 0;
  }

  function packageFormRows(lines, freight) {
    return HasatLogic.packageBatchRows(lines.filter(line => !packageLineIsEmpty(line)).map(line =>
      ({ line, id: line.id, past: !line.id && line.past, name: line.name, qty: Number(line.qty) || 0, unitPrice: packageLineUnit(line) })), Number(freight) || 0);
  }

  // Form açıkken kayıtlar başka yerde değiştiyse anlaşılsın.
  function packagePurchaseStamp(records) {
    return JSON.stringify(records.map(record => [record.id, record.name, record.date, record.qty, record.unitPrice, record.shipCost, record.shipmentId, record.shipmentName]));
  }

  function packageFormProblem(rows, { ids, date, freight }) {
    const ship = Number(String(freight).trim());
    if (!rows.length) return ids.length ? 'Partide en az bir ambalaj kalmalı. Tümünü silmek için listedeki Sil’i kullanın.' : 'En az bir ambalaj, adet ve fiyat yazın.';
    if (rows.some(row => !row.name || !Number.isInteger(row.qty) || row.qty < 1 || !(row.unitPrice > 0) || !Number.isFinite(row.unitPrice))) return 'Her satırda ambalajı seçin; adedi (tam sayı) ve fiyatı yazın.';
    if (!Number.isFinite(ship) || ship < 0) return 'Toplam nakliyeyi kontrol edin.';
    return (date ? !isDay(date) : !ids.length || rows.some(row => !row.id)) ? 'Alış tarihini seçin.' : '';
  }

  // input: { ids, stamp, shipmentId, deleted, lines, title, date, freight, reflect, now }. Partiden çıkarılan alım nakliyesiz tek alım olur.
  function recordPackagePurchase(state, input) {
    return change(state, book => {
      const { ids, deleted, date } = input, title = String(input.title || '').trim(), stamp = input.now.getTime(), rows = packageFormRows(input.lines, input.freight);
      const records = ids.map(id => packagePurchaseList(book).find(record => record.id === id));
      if (ids.length && (records.some(record => !record) || packagePurchaseStamp(records) !== input.stamp)) return refuse('Bu alımlar siz düzeltirken değişmiş. Listeden yeniden açın.', 'stale');
      const problem = packageFormProblem(rows, input);
      if (problem) return refuse(problem);

      const values = row => ({ name: row.name, qty: row.qty, unitPrice: row.unitPrice, shipCost: row.shipCost }), byId = new Map(rows.map(row => [row.id, row]));
      const fresh = rows.filter(row => !row.id), past = fresh.filter(row => row.past);
      fresh.forEach((row, i) => { row.id = (row.past ? 'pkgs_' : 'pkg_') + stamp + (i ? '_' + i : ''); });
      for (const row of fresh) if (!row.past) addPackagePurchase(book, { id: row.id, date, ...values(row) });
      for (const row of past) placePastPackagePurchase(book, { id: row.id, date, ...values(row) });
      const nextOf = record => byId.has(record.id) ? { ...values(byId.get(record.id)), date: date || record.date }
        : deleted.includes(record.id) ? null : { name: record.name, date: record.date, qty: record.qty, unitPrice: record.unitPrice, shipCost: 0 };
      const result = applyPackageChanges(book, [...past.map(row => ({ id: row.id, next: { ...values(row), date } })), ...records.map(record => ({ id: record.id, next: nextOf(record) }))], input.reflect);
      const shortage = packageShortageText(book, result.names);
      if (shortage) return refuse(shortage);

      const party = rows.length > 1 || title ? input.shipmentId || 'pkgp_' + stamp : '', members = new Set(rows.map(row => row.id));
      for (const record of book.packagingPurchases) {
        if (!members.has(record.id) && !ids.includes(record.id)) continue;
        delete record.shipmentId; delete record.shipmentName;
        if (party && members.has(record.id)) Object.assign(record, { shipmentId: party }, title ? { shipmentName: title } : {});
      }
      const total = money(rows.reduce((sum, row) => sum + row.total, 0)), [first] = rows;
      const message = ids.length ? 'Ambalaj partisi düzeltildi.' : past.length === rows.length ? 'Eski ambalaj alımı kaydedildi: toplam ' + total + '. Stok sayısı değişmedi.'
        : rows.length > 1 ? 'Ambalaj partisi kaydedildi: ' + rows.length + ' ambalaj, toplam ' + total + '.' : first.name + ' alımı kaydedildi: stok ' + num(book.pkgStock[first.name]) + ' adet.';
      return packageDone(book, message + packageChangeText(state, book, result));
    });
  }

  // İşletme giderleri: ekleme, düzeltme, silme.

  function readExpense({ name, date, amount, note }) {
    const expense = { date: String(date), name: String(name).trim(), amount: cents(Number(amount)), note: String(note || '').trim() };
    return expense.name && isDay(expense.date) && expense.amount > 0 ? expense : null;
  }

  function addExpense(state, input) {
    return change(state, book => {
      const expense = readExpense(input);
      if (!expense) return refuse('Gider bilgilerini kontrol edin.');
      (book.operatingExpenses = listOf(book.operatingExpenses)).push({ id: 'expense_' + input.now.getTime(), ...expense });
      return done('Gider kaydedildi.');
    });
  }

  function correctExpense(state, id, read) {
    return change(state, book => {
      const record = listOf(book.operatingExpenses).find(item => item.id === id), answers = {};
      if (!record) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      for (const [key, fallback] of [['name', record.name || ''], ['date', record.date || ''], ['amount', String(record.amount)], ['note', record.note || '']]) {
        answers[key] = read(key, fallback);
        if (answers[key] === null) return refuse('');
      }
      const expense = readExpense({ ...answers, amount: HasatLogic.parseDecimal(answers.amount) });
      if (!expense) return refuse('Gider adı, tarih ve tutarı kontrol edin.');
      Object.assign(record, expense);
      return done('Gider düzeltildi.');
    });
  }

  function deleteExpense(state, id) {
    return change(state, book => {
      const list = listOf(book.operatingExpenses);
      if (!list.some(item => item.id === id)) return refuse('');
      book.operatingExpenses = list.filter(item => item.id !== id);
      return done('Gider silindi.');
    });
  }

  // Haftalık toplamlar ve hafta kapanışı. Satışın haftası teslim gününe göredir; geç teslim edilen sipariş kapanmış haftada kaybolmaz.

  function weekTotals(state, week) {
    const rows = salesOrders(state).filter(order => { const day = HasatLogic.saleDateKey(order); return day && HasatLogic.getISOWeekKey(day) === week; });
    const sum = (list, read) => list.reduce((total, order) => total + read(order), 0), sale = order => Number(order.saleTotal) || 0;
    const revenue = sum(rows, sale), collected = sum(rows, HasatLogic.getOrderCollected), dealer = rows.filter(order => order.consignmentSale);
    return { week, revenue, collected, receivable: Math.max(0, revenue - collected),
      // Kasaya giren paraya, satışın haftasına değil ödemenin gününe göre bakılır.
      cashReceived: HasatLogic.sumReceipts(HasatLogic.cashRecords(state), day => HasatLogic.getISOWeekKey(day) === week),
      orderCount: rows.length - dealer.length, dealerSaleCount: dealer.length, dealerRevenue: sum(dealer, sale) };
  }

  const isClosed = closing => !!closing && closing.voided !== true;

  function closedWeeks(state, currentWeek) {
    return listOf(state.weeklyClosings).filter(item => isClosed(item) && item.week < currentWeek);
  }

  // Biten haftaları kapatır; kapanmış hafta yeniden hesaplanmaz. Yapılacak iş yoksa boş ret döner.
  function closeElapsedWeeks(state, now) {
    const currentWeek = HasatLogic.getISOWeekKey(now), isEarly = closing => isClosed(closing) && closing.week >= currentWeek;
    if (!currentWeek || (state.activeWeek === currentWeek && state.weekReceiptPrinted === false && !listOf(state.weeklyClosings).some(isEarly))) return refuse('');
    return change(state, book => {
      const closings = book.weeklyClosings = listOf(book.weeklyClosings);
      for (const closing of closings.filter(isEarly)) Object.assign(closing, { voided: true, voidReason: 'Hafta bitmeden manuel geçişle oluşturulmuş kayıt' });
      const last = closedWeeks(book, currentWeek).map(item => item.week).sort().pop();
      let week = book.activeWeek;
      if (!/^\d{4}-W\d{2}$/.test(String(week || '')) || week > currentWeek) week = last ? HasatLogic.addISOWeeks(last, 1) : currentWeek;
      for (; week < currentWeek; week = HasatLogic.addISOWeeks(week, 1)) {
        if (closings.some(item => isClosed(item) && item.week === week)) continue;
        const { revenue, collected, receivable, cashReceived, orderCount } = weekTotals(book, week);
        closings.push({ week, revenue, collected, receivable, cashReceived, orderCount, autoClosed: true, forced: false, basis: 'delivery', closedAt: now.toISOString() });
      }
      Object.assign(book, { activeWeek: currentWeek, weekReceiptPrinted: false });
      return done();
    });
  }

  // Geçen hafta kapandıktan sonra o haftaya girilen veya düzeltilen satışın tutarı; cari raporda ayrı yazılır.
  function lateChangeOfLastWeek(state, currentWeek) {
    const last = closedWeeks(state, currentWeek).find(item => item.basis === 'delivery' && item.week === HasatLogic.addISOWeeks(currentWeek, -1));
    const change = last ? cents(weekTotals(state, last.week).revenue - (Number(last.revenue) || 0)) : 0;
    return Math.abs(change) > 0.01 ? { week: last.week, change } : null;
  }

  // Müşteri, grup, hatırlatma, görev ve uyarı sınırları. Siparişler müşteriye adıyla bağlıdır; ad burada değişmez.

  const sameText = (a, b) => String(a || '').trim().toLocaleLowerCase('tr-TR') === String(b || '').trim().toLocaleLowerCase('tr-TR');
  const customerOf = (state, name) => listOf(state.customers).find(item => HasatLogic.customerKey(item.name) === HasatLogic.customerKey(name));
  const PHONE_PROBLEM = 'Telefon numarası tanınmadı. Örnek: 0532 123 45 67';
  const badPhone = phone => !!phone && !HasatLogic.normalizePhone(phone);

  function addCustomer(state, input) {
    return change(state, book => {
      const [name, note, phone, address] = ['name', 'note', 'phone', 'address'].map(key => String(input[key] || '').trim());
      if (!name) return refuse('');
      // Aynı adla ikinci kayıt alacakları birbirine karıştırır.
      if (listOf(book.customers).some(item => sameText(item.name, name))) return refuse('Bu adla kayıtlı bir müşteri var. Listeden seçin veya ayırt edici bir ad yazın.');
      if (badPhone(phone)) return refuse(PHONE_PROBLEM);
      book.customers.push({ id: 'c_' + input.now.getTime(), name, note, ...(phone && { phone }), ...(address && { address }) });
      return done('Müşteri kaydedildi.');
    });
  }

  // Yalnız siparişte adı geçen kişi, bilgileri yazılınca müşteri olarak kaydedilir. Bayi işareti nottadır; bayinin notu sorulmaz.
  function isDealer(customer) { return String(customer && customer.note || '').trim() === 'Bayi'; }

  function correctCustomer(state, name, read, now) {
    return change(state, book => {
      const record = customerOf(book, name) || {}, answers = {};
      for (const key of isDealer(record) ? ['phone', 'address'] : ['phone', 'note', 'address']) {
        const answer = read(key, record[key] || '');
        if (answer === null) return refuse('');
        answers[key] = answer.trim();
      }
      if (badPhone(answers.phone)) return refuse(PHONE_PROBLEM);
      if (!record.id && !record.name) book.customers.push(Object.assign(record, { id: 'c_' + now.getTime(), name }));
      Object.assign(record, { phone: answers.phone, note: answers.note ?? String(record.note).trim(), address: answers.address });
      return done();
    });
  }

  // key, "Aramanın zamanı geldi" listesindeki satırdır. Müşteri sipariş vermezse bir süre sonra yeniden listeye girer.
  function markCustomerCalled(state, key, now) {
    return change(state, book => {
      const today = HasatLogic.toLocalDateKey(now), row = HasatLogic.customersToCall(book, today).find(item => item.key === key), customer = row && customerOf(book, row.name);
      if (!customer) return refuse('');
      customer.lastContactAt = today;
      return done(row.name + ' listeden çıktı. Sipariş vermezse ' + row.quiet + ' gün sonra yeniden görünür.');
    });
  }

  function addCustomerGroup(state, name, now) {
    return change(state, book => {
      const text = String(name || '').trim(), groups = book.customerGroups = listOf(book.customerGroups);
      if (!text) return refuse('');
      if (groups.some(group => sameText(group.name, text))) return refuse('Bu adla bir müşteri grubu zaten var.');
      groups.push({ id: 'g_' + now.getTime(), name: text, members: [] });
      return done('Grup eklendi.');
    });
  }

  function setGroupMember(state, groupId, customer, isMember) {
    return change(state, book => {
      const group = listOf(book.customerGroups).find(item => item.id === groupId);
      if (!group) return refuse('');
      const others = listOf(group.members).filter(name => name !== customer), had = others.length < listOf(group.members).length;
      if (!isMember || !had) group.members = isMember ? [...others, customer] : others;
      return done();
    });
  }

  function addReminder(state, { groupName, product, periodDays, now }) {
    return change(state, book => {
      const days = parseInt(periodDays, 10) || 30, nextDate = HasatLogic.toLocalDateKey(new Date(now.getTime() + days * 86400000));
      book.reminders.unshift({ id: 'r_' + now.getTime(), groupName: groupName || 'Genel', product, periodDays: days, nextDate });
      return done('Hatırlatma eklendi.');
    });
  }

  function deleteReminder(state, id) {
    return change(state, book => { book.reminders = book.reminders.filter(item => item.id !== id); return done('Hatırlatma silindi.'); });
  }

  // ---- Görevler, hesaplayıcı ve uyarı sınırları ----

  function addTask(state, text, message, now) {
    return change(state, book => {
      const line = String(text || '').trim();
      if (!line) return refuse('');
      book.tasks.unshift({ id: 't_' + now.getTime(), text: line, done: false });
      return done(message);
    });
  }

  function setTaskDone(state, id, isDone) {
    return change(state, book => {
      const task = book.tasks.find(item => item.id === id);
      if (!task) return refuse('');
      task.done = isDone;
      return done();
    });
  }

  function deleteTask(state, id) {
    return change(state, book => { book.tasks = book.tasks.filter(item => item.id !== id); return done(); });
  }

  function setCalculator(state, values) {
    return change(state, book => { book.calc = { ...values }; return done(); });
  }

  // key: minStockThreshold (ürün) veya pkgAlertThreshold (ambalaj).
  function setAlertThreshold(state, key, value) {
    return change(state, book => { book[key] = Math.max(0, parseFloat(value) || 0); return done(); });
  }

  return Object.freeze({
    change,
    defaultState,
    normalizeState,
    settleMigration,
    addNewPackagesOnce,
    normalizeOrder,
    normalizeOrderPayment,
    deductConsignmentPackages,
    linkProcurementStock,
    separateFigGrades,
    returnA3Stock,
    removeWalnutBags,
    containersFromOrders,
    legacyBatchPrefix,
    assignBatchCodes,
    productCatalogEntry,
    activeProductDefinitions,
    productStockReference,
    productSaleUnit,
    productQuantityStep,
    productPackageDefinitions,
    productHasPackages,
    productPackageDefinition,
    isAutoBag,
    autoBagCount,
    productPackageCapacity,
    getOrderListUnitPrice,
    calcOrderPkgCost,
    changeCatalog,
    saveProduct,
    archiveProduct,
    restoreProduct,
    setOilFactor,
    listPriceOf,
    setListPrice,
    getStockMatches,
    orderLineStockQty,
    applyFifoStockDelta,
    restoreOrderStockMovements,
    returnableContainerRequirements,
    returnableAssetMatchesRequirement,
    returnableAssetsForOrder,
    hasOutstandingReturnableContainersForOrder,
    assignReturnableContainersForOrder,
    orderLinesOf,
    salesOrders,
    orderParts,
    applyOrderStockDelta,
    deliveryQuantityProblem,
    splitForDelivery,
    computeOrderNetProfit,
    getOrderProductMetrics,
    orderRequestProblem,
    orderLineRecord,
    dayNumber,
    recentOrderToMerge,
    orderCollection,
    orderDates,
    buildOrder,
    placeOrder,
    orderSavedText,
    estimateOrder,
    orderDraft,
    deliverOrder,
    undoDelivery,
    setPromisedDate,
    setDeliveryDate,
    addOrderPayment,
    setOrderPaymentStatus,
    setOrderCollectedTotal,
    returnContainers,
    deleteOrder,
    returnSource,
    returnItems,
    returnedPackageCount,
    returnedAsWaste,
    movementMark,
    orderMark,
    wasteMark,
    undoReturn,
    wastePackageCapacity,
    recordWaste,
    wasteEditProducts,
    wasteEditPackages,
    readWasteEdit,
    restoreWaste,
    correctWaste,
    consignmentSaleUnit,
    consignmentStockQuantity,
    getConsignmentOutstandingMovements,
    restoreConsignmentStock,
    consignmentPackageDefinition,
    consignmentPackageCapacity,
    consignmentPackageIsReturnable,
    consignmentPackageStockCount,
    consignmentUnusedPackageCount,
    consignmentAmountDue,
    dealerFormValid,
    readDealerForm,
    sendConsignment,
    collectConsignment,
    reportConsignmentSale,
    toggleConsignmentCount,
    returnConsignment,
    deleteConsignment,
    consignmentEditPackages,
    readConsignmentEdit,
    moveConsignmentStock,
    moveConsignmentPackages,
    correctedConsignmentPaid,
    correctConsignment,
    withDealer,
    sellToDealer,
    dealerSaleLine,
    readDealerLine,
    correctDealerSale,
    collectDealerSale,
    procurementTotal,
    handlingOf,
    freightOf,
    withFreight,
    procurementUnit,
    purchaseWeightKg,
    needsManualWeight,
    procurementWeightKg,
    supplierNameKey,
    getSupplierAdvanceApplied,
    getSupplierAdvanceUsed,
    getSupplierAdvance,
    getSupplierPayable,
    getSupplierExtra,
    getLegacyUnallocatedBalance,
    getAvailableSupplierAdvance,
    buildSupplierAdvanceApplications,
    supplierAdvancePreview,
    findProcurementStockBatch,
    isProcurementUsed,
    batchMovementQty,
    procurementOutflow,
    procurementBatchCode,
    newProcurementId,
    addProcurementStock,
    removeProcurementStock,
    reviseProcurementStock,
    shipmentRecords,
    hasSharedFreight,
    rebalanceShipmentFreight,
    readProcurementForm,
    supplierAdvanceProblem,
    recordProcurement,
    shipmentLineIsEmpty,
    shipmentRows,
    shipmentRowProblem,
    recordShipment,
    deleteProcurement,
    batchInfoKeys,
    setBatchInfo,
    procurementParties,
    partyRecords,
    shipmentIdMaker,
    linkableProcurements,
    partyLinkChoices,
    linkParties,
    detachFromParty,
    partyMove,
    partyMoveName,
    movedParty,
    moveParty,
    splitParty,
    renameParty,
    partyCorrection,
    repriceProcurement,
    redateProcurement,
    goodsCostProblem,
    readPartyCorrection,
    correctedShares,
    partyCorrectionText,
    correctParty,
    stockWorth,
    setPackageStock,
    fillMissingGlassLitreCost,
    packageUsedSince,
    packageMovedSince,
    repricePackage,
    packageEffectText,
    unrecordedPackages,
    addPackageType,
    renamePackage,
    correctPackage,
    packageCountRows,
    countDifference,
    countPackages,
    returnablePackageChoices,
    addReturnableAssets,
    addPackagePurchase,
    placePastPackagePurchase,
    packageChangeSteps,
    applyPackageChanges,
    packageShortageText,
    packageChangeText,
    purchasePackageNames,
    correctPackagePurchase,
    revisePurchases,
    deletePackagePurchases,
    packagePurchaseGroups,
    packageGroupTotals,
    dissolvePackageParty,
    packageLineIsEmpty,
    packageLineUnit,
    packageFormRows,
    packagePurchaseStamp,
    packageFormProblem,
    recordPackagePurchase,
    readExpense,
    addExpense,
    correctExpense,
    deleteExpense,
    weekTotals,
    closedWeeks,
    closeElapsedWeeks,
    lateChangeOfLastWeek,
    addCustomer,
    isDealer,
    correctCustomer,
    markCustomerCalled,
    addCustomerGroup,
    setGroupMember,
    addReminder,
    deleteReminder,
    addTask,
    setTaskDone,
    deleteTask,
    setCalculator,
    setAlertThreshold
  });
});

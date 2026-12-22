/* HasatDefter dynamic product catalog domain module. */
(function attachProductCatalog(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HasatProductCatalog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createProductCatalog() {
  'use strict';

  const LEGACY_PRODUCTS = Object.freeze([
    { id: 'prd_oil', name: 'Zeytinyağı', aliases: ['Zeytinyağ'], family: 'oil', purchaseUnit: 'kg', saleUnit: 'L', stockUnit: 'kg', purchaseToStockFactor: 1, saleToStockFactor: 0.910, quantityStep: 1, price: 425, bulkPrice: 400, batchPrefix: 'ZY', active: true, legacy: true },
    { id: 'prd_fig_duble', name: 'Kuru İncir Duble Premium', aliases: ['Kuru İncir Duble'], family: 'fig', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg', purchaseToStockFactor: 1, saleToStockFactor: 1, quantityStep: 0.5, price: 890, batchPrefix: 'İNC', active: true, legacy: true },
    { id: 'prd_fig_a3', name: 'Kuru İncir A3', aliases: [], family: 'fig', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg', purchaseToStockFactor: 1, saleToStockFactor: 1, quantityStep: 0.5, price: 620, batchPrefix: 'İNC', active: true, legacy: true },
    { id: 'prd_walnut', name: 'Ceviz', aliases: [], family: 'general', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg', purchaseToStockFactor: 1, saleToStockFactor: 1, quantityStep: 1, price: 690, batchPrefix: 'CVZ', active: true, legacy: true }
  ]);

  const clean = value => String(value == null ? '' : value).trim();
  const validUnit = value => ['kg', 'g', 'L', 'ml', 'adet', 'koli', 'paket'].includes(value);
  const round = value => Math.round((Number(value) + Number.EPSILON) * 1000000) / 1000000;

  function normalizeProduct(input) {
    const p = input && typeof input === 'object' ? input : {};
    const id = clean(p.id);
    const name = clean(p.name);
    const purchaseUnit = clean(p.purchaseUnit || 'kg');
    const saleUnit = clean(p.saleUnit || purchaseUnit);
    const stockUnit = clean(p.stockUnit || purchaseUnit);
    const purchaseToStockFactor = Number(p.purchaseToStockFactor === undefined ? 1 : p.purchaseToStockFactor);
    const saleToStockFactor = Number(p.saleToStockFactor === undefined ? 1 : p.saleToStockFactor);
    const quantityStep = Number(p.quantityStep === undefined ? 1 : p.quantityStep);
    if (!id || !name) throw new Error('Ürün kimliği ve adı zorunludur.');
    if (![purchaseUnit, saleUnit, stockUnit].every(validUnit)) throw new Error('Geçersiz ürün birimi.');
    if (![purchaseToStockFactor, saleToStockFactor].every(x => Number.isFinite(x) && x > 0)) {
      throw new Error('Alış ve satış stok dönüşüm katsayıları sıfırdan büyük olmalıdır.');
    }
    if (!Number.isFinite(quantityStep) || quantityStep <= 0) throw new Error('Miktar adımı sıfırdan büyük olmalıdır.');
    const aliases = [];
    const aliasKeys = new Set([name.toLocaleLowerCase('tr-TR')]);
    for (const rawAlias of (Array.isArray(p.aliases) ? p.aliases : [])) {
      const alias = clean(rawAlias);
      const key = alias.toLocaleLowerCase('tr-TR');
      if (alias && !aliasKeys.has(key)) { aliases.push(alias); aliasKeys.add(key); }
    }
    const family = clean(p.family || 'general');
    const price = Number(p.price === undefined ? 0 : p.price);
    const bulkPrice = Number(p.bulkPrice === undefined ? 0 : p.bulkPrice);
    const bulkPriceThreshold = Number(p.bulkPriceThreshold === undefined
      ? (family === 'oil' ? 3 : 0) : p.bulkPriceThreshold);
    if (![price, bulkPrice].every(x => Number.isFinite(x) && x >= 0)) {
      throw new Error('Ürün satış fiyatları sıfır veya pozitif, geçerli sayılar olmalıdır.');
    }
    if (!Number.isFinite(bulkPriceThreshold) || bulkPriceThreshold < 0 ||
        (bulkPrice > 0 && bulkPriceThreshold <= 0)) {
      throw new Error('Toplu satış fiyatı için pozitif bir miktar eşiği tanımlanmalıdır.');
    }
    const packages = (Array.isArray(p.packages) ? p.packages : []).map(x => {
      const packageCost = Number(x && x.cost === undefined ? 0 : x && x.cost);
      const item = {
        id: clean(x && x.id),
        name: clean(x && x.name),
        capacity: Number(x && x.capacity),
        unit: clean(x && x.unit || saleUnit),
        cost: packageCost,
        active: !x || x.active !== false,
        isPackaging: !(x && x.isPackaging === false) && clean(x && x.name) !== 'Ambalajsız',
        returnable: !!(x && x.returnable)
      };
      if (!item.id || !item.name || !Number.isFinite(item.capacity) || item.capacity <= 0 || !validUnit(item.unit) || !Number.isFinite(item.cost) || item.cost < 0) {
        throw new Error('Ürün ambalaj tanımı geçersiz; kimlik, ad, kapasite ve birim kontrol edilmelidir.');
      }
      return item;
    });
    const ids = new Set();
    const packageNames = new Set();
    for (const item of packages) {
      if (ids.has(item.id) || packageNames.has(item.name.toLocaleLowerCase('tr-TR'))) {
        throw new Error('Ürün ambalajlarında tekrar eden kimlik veya ad bulunamaz.');
      }
      ids.add(item.id);
      packageNames.add(item.name.toLocaleLowerCase('tr-TR'));
    }
    return {
      ...p,
      id, name, family, purchaseUnit, saleUnit, stockUnit,
      purchaseToStockFactor: round(purchaseToStockFactor),
      saleToStockFactor: round(saleToStockFactor),
      quantityStep: round(quantityStep),
      price,
      bulkPrice,
      bulkPriceThreshold,
      batchPrefix: clean(p.batchPrefix || 'PRD').toLocaleUpperCase('tr-TR'),
      active: p.active !== false, legacy: p.legacy === true, aliases, packages,
      createdAt: p.createdAt || null, updatedAt: p.updatedAt || null,
      archivedAt: p.archivedAt || null
    };
  }

  function seedCatalog(existing, options) {
    const source = Array.isArray(existing) ? existing : [];
    const opts = options && typeof options === 'object' ? options : {};
    const byId = new Map(source.filter(x => x && x.id).map(x => [String(x.id), x]));
    const listPrices = opts.listPrices && typeof opts.listPrices === 'object' ? opts.listPrices : {};
    const oilFactor = Number(opts.oilKgPerLiter);
    const rows = LEGACY_PRODUCTS.map(base => {
      const saved = byId.get(base.id) || {};
      const price = base.id === 'prd_oil' ? Number(listPrices['Zeytinyağı']) :
        base.id === 'prd_fig_duble' ? Number(listPrices['Kuru İncir Duble Premium']) :
        base.id === 'prd_fig_a3' ? Number(listPrices['Kuru İncir A3']) :
        base.id === 'prd_walnut' ? Number(listPrices['Ceviz']) : NaN;
      const bulkPrice = base.id === 'prd_oil' ? Number(listPrices.ZeytinyağıBulk) : NaN;
      return normalizeProduct({
        ...base,
        ...(Number.isFinite(price) && price > 0 ? { price } : {}),
        ...(Number.isFinite(bulkPrice) && bulkPrice > 0 ? { bulkPrice } : {}),
        ...saved,
        ...(base.id === 'prd_oil' && Number.isFinite(oilFactor) && oilFactor >= 0.5 && oilFactor <= 1 ? { saleToStockFactor: oilFactor } : {}),
        id: base.id
      });
    });
    const extras = source.filter(x => x && x.id && !LEGACY_PRODUCTS.some(base => base.id === x.id)).map(normalizeProduct);
    return validateCatalog([...rows, ...extras]);
  }

  function validateCatalog(products) {
    const rows = (Array.isArray(products) ? products : []).map(normalizeProduct);
    const ids = new Set();
    const names = new Map();
    const aliases = new Map();
    rows.forEach(p => {
      if (ids.has(p.id)) throw new Error('Tekrarlanan ürün kimliği: ' + p.id);
      ids.add(p.id);
      if (!p.active) return;
      const nameKey = p.name.toLocaleLowerCase('tr-TR');
      if (names.has(nameKey)) throw new Error('Aynı isimde birden fazla aktif ürün olamaz: ' + p.name);
      names.set(nameKey, p.id);
      for (const alias of p.aliases) {
        const key = alias.toLocaleLowerCase('tr-TR');
        if (key === nameKey) continue;
        if ((names.has(key) && names.get(key) !== p.id) || (aliases.has(key) && aliases.get(key) !== p.id)) {
          throw new Error('Ürün adı veya eski adı başka bir aktif üründe kullanılıyor: ' + alias);
        }
        aliases.set(key, p.id);
      }
    });
    for (const [key, id] of names) {
      if (aliases.has(key) && aliases.get(key) !== id) throw new Error('Ürün adı başka bir ürünün eski adı olarak kullanılıyor: ' + key);
    }
    return rows;
  }

  function createProduct(products, input, options) {
    const rows = validateCatalog(products);
    const opts = options || {};
    const id = clean(input && input.id) || (typeof opts.idFactory === 'function'
      ? clean(opts.idFactory()) : ('prd_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)));
    if (!id || rows.some(p => p.id === id)) throw new Error('Bu ürün kimliği zaten kullanılıyor veya üretilemedi.');
    const product = normalizeProduct({ ...input, id, active: true, legacy: false, createdAt: new Date().toISOString() });
    return validateCatalog([...rows, product]);
  }

  function renameProduct(products, id, newName) {
    const name = clean(newName);
    if (!name) throw new Error('Ürün adı boş bırakılamaz.');
    const rows = validateCatalog(products);
    const target = rows.find(p => p.id === id);
    if (!target) throw new Error('Ürün bulunamadı.');
    if (rows.some(p => p.active && p.id !== id &&
        [p.name, ...(p.aliases || [])].some(value => value.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR')))) {
      throw new Error('Bu isim başka bir aktif üründe veya eski ürün adında kullanılıyor.');
    }
    const aliases = [...new Set([...(target.aliases || []), target.name].filter(x => x !== name))];
    return validateCatalog(rows.map(p => p.id === id
      ? normalizeProduct({ ...p, name, aliases, updatedAt: new Date().toISOString() }) : p));
  }

  function updateProduct(products, id, patch) {
    const rows = validateCatalog(products);
    const target = rows.find(p => p.id === id);
    if (!target) throw new Error('Ürün bulunamadı.');
    if (Object.prototype.hasOwnProperty.call(patch || {}, 'id')) throw new Error('Ürün kimliği değiştirilemez.');
    const changes = { ...(patch || {}) };
    let nextRows = rows;
    if (Object.prototype.hasOwnProperty.call(changes, 'name')) {
      const nextName = changes.name;
      delete changes.name;
      nextRows = renameProduct(nextRows, id, nextName);
    }
    return validateCatalog(nextRows.map(p => p.id === id
      ? normalizeProduct({ ...p, ...changes, id, updatedAt: new Date().toISOString() }) : p));
  }

  function archiveProduct(products, id) {
    const rows = validateCatalog(products);
    if (!rows.some(p => p.id === id)) throw new Error('Ürün bulunamadı.');
    return rows.map(p => p.id === id
      ? normalizeProduct({ ...p, active: false, archivedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }) : p);
  }

  function findProduct(products, value, options) {
    const key = clean(value).toLocaleLowerCase('tr-TR');
    const includeArchived = !!(options && options.includeArchived);
    return (Array.isArray(products) ? products : []).find(p =>
      p && (includeArchived || p.active !== false) &&
      (p.id === clean(value) || p.name.toLocaleLowerCase('tr-TR') === key ||
        (Array.isArray(p.aliases) && p.aliases.some(a => a.toLocaleLowerCase('tr-TR') === key)))) || null;
  }

  // Adds a built-in package to a product that keeps its own package list. Products without
  // a list use the app's default options, and an existing package of that name is left alone.
  function ensurePackage(products, productId, input) {
    return (Array.isArray(products) ? products : []).map(p => {
      if (!p || p.id !== productId || !Array.isArray(p.packages) || !p.packages.length) return p;
      const key = clean(input.name).toLocaleLowerCase('tr-TR');
      if (p.packages.some(x => x.id === input.id || clean(x.name).toLocaleLowerCase('tr-TR') === key)) return p;
      return normalizeProduct({ ...p, packages: [...p.packages, { ...input }] });
    });
  }

  function findPackage(product, packageName, options) {
    const p = normalizeProduct(product);
    const name = clean(packageName);
    const includeInactive = !options || options.includeInactive !== false;
    const item = p.packages.find(row => row.name === name && (includeInactive || row.active));
    return item ? { ...item, saleUnit: p.saleUnit } : null;
  }

  function convertQuantityUnit(quantity, fromUnit, toUnit) {
    const qty = Number(quantity);
    const from = clean(fromUnit);
    const to = clean(toUnit);
    if (!Number.isFinite(qty) || !from || !to) throw new Error('Ambalaj miktar birimi geçersiz.');
    if (from === to) return qty;
    const units = {
      kg: { family: 'mass', factor: 1000 },
      g: { family: 'mass', factor: 1 },
      L: { family: 'volume', factor: 1000 },
      ml: { family: 'volume', factor: 1 },
      adet: { family: 'count', factor: 1 },
      koli: { family: 'count', factor: 1 },
      paket: { family: 'count', factor: 1 }
    };
    const a = units[from], b = units[to];
    if (!a || !b || a.family !== b.family) {
      throw new Error('Satış birimi ile ambalaj kapasite birimi dönüştürülemiyor: ' + from + ' → ' + to + '.');
    }
    if (a.family === 'count') throw new Error('Adet, koli ve paket birimleri arasında otomatik dönüşüm yapılamaz.');
    return qty * a.factor / b.factor;
  }

  function packageCount(packageDefinition, quantity, quantityUnit) {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0 || !packageDefinition ||
        packageDefinition.isPackaging === false) return 0;
    const capacity = Number(packageDefinition.capacity);
    if (!Number.isFinite(capacity) || capacity <= 0) {
      throw new Error('Ambalaj kapasitesi geçersiz; adet hesaplanamadı.');
    }
    const fromUnit = clean(quantityUnit || packageDefinition.saleUnit || packageDefinition.unit);
    const toUnit = clean(packageDefinition.unit || fromUnit);
    const comparableQty = convertQuantityUnit(qty, fromUnit, toUnit);
    return Math.ceil((comparableQty / capacity) - 0.0000001);
  }

  function toStockQuantity(product, quantity, source) {
    const p = normalizeProduct(product);
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty < 0) throw new Error('Miktar sıfır veya daha büyük olmalıdır.');
    const mode = source || 'sale';
    if (!['purchase', 'sale', 'stock'].includes(mode)) throw new Error('Stok dönüşüm yönü purchase, sale veya stock olmalıdır.');
    const factor = mode === 'purchase' ? p.purchaseToStockFactor :
      mode === 'stock' ? 1 : p.saleToStockFactor;
    return round(qty * factor);
  }

  function attachProductIds(state, products) {
    const result = state && typeof state === 'object' ? state : {};
    const lookup = value => findProduct(products, value, { includeArchived: true });
    const link = (record, value) => {
      if (!record || typeof record !== 'object') return null;
      const product = record.productId
        ? (Array.isArray(products) ? products.find(item => item && item.id === record.productId) : null)
        : lookup(value);
      if (product && !record.productId) record.productId = product.id;
      return product || null;
    };
    const conversion = product => product && product.id === 'prd_oil'
      ? Number(result.oilKgPerLiter) || Number(product.saleToStockFactor) || 0.910
      : Number(product && product.saleToStockFactor) || 1;
    for (const row of Array.isArray(result.stock) ? result.stock : []) {
      const product = link(row, row.category || row.product);
      if (product && !row.productUnitSnapshot) row.productUnitSnapshot = product.stockUnit;
    }
    for (const row of Array.isArray(result.procurements) ? result.procurements : []) {
      const product = link(row, row.product);
      if (product) {
        if (!row.purchaseUnitSnapshot) row.purchaseUnitSnapshot = product.purchaseUnit;
        if (!(Number(row.purchaseToStockFactorSnapshot) > 0)) row.purchaseToStockFactorSnapshot = Number(product.purchaseToStockFactor) || 1;
        if (!row.stockUnitSnapshot) row.stockUnitSnapshot = product.stockUnit;
        if (!(Number(row.stockQtyAdded) > 0)) row.stockQtyAdded = Number(row.qty) || 0;
      }
    }
    for (const row of Array.isArray(result.consignments) ? result.consignments : []) {
      const product = link(row, row.product);
      if (product) {
        if (!row.saleUnitSnapshot) row.saleUnitSnapshot = row.qtyUnit || product.saleUnit;
        if (!(Number(row.saleToStockFactorSnapshot) > 0)) row.saleToStockFactorSnapshot = conversion(product);
        if (!row.stockUnitSnapshot) row.stockUnitSnapshot = product.stockUnit;
      }
    }
    for (const row of Array.isArray(result.wasteLogs) ? result.wasteLogs : []) {
      const product = link(row, row.product);
      if (product) {
        if (!row.saleUnitSnapshot) row.saleUnitSnapshot = row.qtyUnit || product.saleUnit;
        if (!(Number(row.saleToStockFactorSnapshot) > 0)) row.saleToStockFactorSnapshot = conversion(product);
        if (!row.stockUnitSnapshot) row.stockUnitSnapshot = product.stockUnit;
      }
    }
    for (const row of Array.isArray(result.reminders) ? result.reminders : []) link(row, row.product);
    for (const order of Array.isArray(result.orders) ? result.orders : []) {
      const lines = Array.isArray(order.lines) ? order.lines : [];
      for (const line of lines) {
        const product = link(line, line.product);
        if (product) {
          if (!line.saleUnitSnapshot) line.saleUnitSnapshot = line.qtyUnit || product.saleUnit;
          if (!(Number(line.saleToStockFactorSnapshot) > 0)) line.saleToStockFactorSnapshot = conversion(product);
          if (!line.stockUnitSnapshot) line.stockUnitSnapshot = product.stockUnit;
        }
      }
      const headerProduct = link(order, order.product);
      if (headerProduct) {
        if (!order.saleUnitSnapshot) order.saleUnitSnapshot = order.qtyUnit || headerProduct.saleUnit;
        if (!(Number(order.saleToStockFactorSnapshot) > 0)) order.saleToStockFactorSnapshot = conversion(headerProduct);
        if (!order.stockUnitSnapshot) order.stockUnitSnapshot = headerProduct.stockUnit;
      }
      for (const movement of Array.isArray(order.stockMovements) ? order.stockMovements : []) link(movement, movement.product || movement.category);
      for (const exception of Array.isArray(order.costExceptions) ? order.costExceptions : []) link(exception, exception.product);
    }
    return result;
  }

  return Object.freeze({
    LEGACY_PRODUCTS, normalizeProduct, seedCatalog, validateCatalog, createProduct,
    renameProduct, updateProduct, archiveProduct, findProduct, findPackage, ensurePackage,
    convertQuantityUnit, packageCount, toStockQuantity, attachProductIds
  });
});

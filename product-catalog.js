/* HasatDefter dynamic product catalog domain module. */
(function attachProductCatalog(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HasatProductCatalog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createProductCatalog() {
  'use strict';

  const LEGACY_PRODUCTS = Object.freeze([
    { id: 'prd_oil', name: 'Zeytinyağı', family: 'oil', purchaseUnit: 'kg', saleUnit: 'L', stockUnit: 'kg', stockFactor: 0.910, price: 425, bulkPrice: 400, batchPrefix: 'ZY', active: true, legacy: true },
    { id: 'prd_fig_duble', name: 'Kuru İncir Duble Premium', family: 'fig', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg', stockFactor: 1, price: 890, batchPrefix: 'İNC', active: true, legacy: true },
    { id: 'prd_fig_a3', name: 'Kuru İncir A3', family: 'fig', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg', stockFactor: 1, price: 620, batchPrefix: 'İNC', active: true, legacy: true },
    { id: 'prd_walnut', name: 'Ceviz', family: 'general', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg', stockFactor: 1, price: 690, batchPrefix: 'CVZ', active: true, legacy: true }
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
    const stockFactor = Number(p.stockFactor);
    if (!id || !name) throw new Error('Ürün kimliği ve adı zorunludur.');
    if (![purchaseUnit, saleUnit, stockUnit].every(validUnit)) throw new Error('Geçersiz ürün birimi.');
    if (!Number.isFinite(stockFactor) || stockFactor <= 0) throw new Error('Stok dönüşüm katsayısı sıfırdan büyük olmalıdır.');
    const aliases = [...new Set((Array.isArray(p.aliases) ? p.aliases : []).map(clean).filter(x => x && x !== name))];
    const packages = (Array.isArray(p.packages) ? p.packages : []).map(x => ({
      id: clean(x && x.id), name: clean(x && x.name), capacity: Number(x && x.capacity),
      unit: clean(x && x.unit || saleUnit), active: x && x.active !== false
    })).filter(x => x.id && x.name && Number.isFinite(x.capacity) && x.capacity > 0 && validUnit(x.unit));
    return {
      id, name, family: clean(p.family || 'general'), purchaseUnit, saleUnit, stockUnit,
      stockFactor: round(stockFactor), price: Math.max(0, Number(p.price) || 0),
      bulkPrice: Math.max(0, Number(p.bulkPrice) || 0), batchPrefix: clean(p.batchPrefix || 'PRD').toLocaleUpperCase('tr-TR'),
      active: p.active !== false, legacy: p.legacy === true, aliases, packages,
      createdAt: p.createdAt || null, updatedAt: p.updatedAt || null
    };
  }

  function seedCatalog(existing) {
    const source = Array.isArray(existing) ? existing : [];
    const byId = new Map(source.filter(x => x && x.id).map(x => [String(x.id), x]));
    return LEGACY_PRODUCTS.map(base => normalizeProduct({ ...base, ...(byId.get(base.id) || {}) }))
      .concat(source.filter(x => x && x.id && !LEGACY_PRODUCTS.some(base => base.id === x.id)).map(normalizeProduct));
  }

  function validateCatalog(products) {
    const rows = (Array.isArray(products) ? products : []).map(normalizeProduct);
    const ids = new Set(), names = new Map();
    rows.forEach(p => {
      if (ids.has(p.id)) throw new Error('Tekrarlanan ürün kimliği: ' + p.id);
      ids.add(p.id);
      if (p.active) {
        const key = p.name.toLocaleLowerCase('tr-TR');
        if (names.has(key)) throw new Error('Aynı isimde birden fazla aktif ürün olamaz: ' + p.name);
        names.set(key, p.id);
      }
    });
    return rows;
  }

  function createProduct(products, input) {
    const rows = validateCatalog(products);
    const id = clean(input && input.id) || ('prd_' + Date.now().toString(36));
    if (rows.some(p => p.id === id)) throw new Error('Bu ürün kimliği zaten kullanılıyor.');
    const product = normalizeProduct({ ...input, id, active: true, legacy: false });
    return validateCatalog([...rows, product]);
  }

  function renameProduct(products, id, newName) {
    const name = clean(newName);
    if (!name) throw new Error('Ürün adı boş bırakılamaz.');
    const rows = validateCatalog(products);
    const target = rows.find(p => p.id === id);
    if (!target) throw new Error('Ürün bulunamadı.');
    if (rows.some(p => p.active && p.id !== id && p.name.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))) {
      throw new Error('Bu isim başka bir aktif üründe kullanılıyor.');
    }
    const aliases = [...new Set([...(target.aliases || []), target.name].filter(x => x !== name))];
    return rows.map(p => p.id === id ? normalizeProduct({ ...p, name, aliases, updatedAt: new Date().toISOString() }) : p);
  }

  function updateProduct(products, id, patch) {
    const rows = validateCatalog(products);
    const target = rows.find(p => p.id === id);
    if (!target) throw new Error('Ürün bulunamadı.');
    if (Object.prototype.hasOwnProperty.call(patch || {}, 'id')) throw new Error('Ürün kimliği değiştirilemez.');
    return validateCatalog(rows.map(p => p.id === id ? normalizeProduct({ ...p, ...patch, id, updatedAt: new Date().toISOString() }) : p));
  }

  function archiveProduct(products, id) {
    const rows = validateCatalog(products);
    if (!rows.some(p => p.id === id)) throw new Error('Ürün bulunamadı.');
    return rows.map(p => p.id === id ? { ...p, active: false, updatedAt: new Date().toISOString() } : p);
  }

  function findProduct(products, value) {
    const key = clean(value).toLocaleLowerCase('tr-TR');
    return (Array.isArray(products) ? products : []).find(p =>
      p && (p.id === value || p.name.toLocaleLowerCase('tr-TR') === key ||
        (Array.isArray(p.aliases) && p.aliases.some(a => a.toLocaleLowerCase('tr-TR') === key))) || null;
  }

  function toStockQuantity(product, quantity) {
    const p = normalizeProduct(product);
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty < 0) throw new Error('Miktar sıfır veya daha büyük olmalıdır.');
    return round(qty * p.stockFactor);
  }

  return Object.freeze({ LEGACY_PRODUCTS, normalizeProduct, seedCatalog, validateCatalog, createProduct, renameProduct, updateProduct, archiveProduct, findProduct, toStockQuantity });
});

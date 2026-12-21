'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Catalog = require('../product-catalog.js');

function seeded(overrides = {}) {
  return Catalog.seedCatalog([], {
    oilKgPerLiter: overrides.oilKgPerLiter || 0.913,
    listPrices: {
      Zeytinyağı: 425,
      ZeytinyağıBulk: 400,
      'Kuru İncir Duble Premium': 890,
      'Kuru İncir A3': 620,
      Ceviz: 690
    }
  });
}

test('legacy product records receive stable IDs and preserve current app prices', () => {
  const rows = seeded();
  assert.deepEqual(rows.map(x => x.id), ['prd_oil', 'prd_fig_duble', 'prd_fig_a3', 'prd_walnut']);
  assert.equal(rows.find(x => x.id === 'prd_oil').saleToStockFactor, 0.913);
  assert.equal(rows.find(x => x.id === 'prd_oil').price, 425);
  assert.equal(rows.find(x => x.id === 'prd_oil').bulkPrice, 400);
});

test('purchase and sale conversion factors are independent', () => {
  const oil = seeded().find(x => x.id === 'prd_oil');
  assert.equal(Catalog.toStockQuantity(oil, 10, 'purchase'), 10);
  assert.equal(Catalog.toStockQuantity(oil, 10, 'sale'), 9.13);
  assert.equal(Catalog.toStockQuantity(oil, 10, 'stock'), 10);
  assert.throws(() => Catalog.toStockQuantity(oil, 10, 'unknown'), /dönüşüm yönü/);
});

test('renaming a product retains its immutable ID and previous names as aliases', () => {
  const before = seeded();
  const after = Catalog.renameProduct(before, 'prd_fig_duble', 'Kuru İncir Seçkin');
  const renamed = Catalog.findProduct(after, 'prd_fig_duble');
  assert.equal(renamed.name, 'Kuru İncir Seçkin');
  assert.equal(renamed.id, 'prd_fig_duble');
  assert.ok(renamed.aliases.includes('Kuru İncir Duble Premium'));
  assert.ok(renamed.aliases.includes('Kuru İncir Duble'));
  assert.equal(Catalog.findProduct(after, 'Kuru İncir Duble Premium').id, 'prd_fig_duble');
});

test('updating product name also retains the historical name', () => {
  const after = Catalog.updateProduct(seeded(), 'prd_walnut', { name: 'Ceviz İçi' });
  assert.equal(Catalog.findProduct(after, 'Ceviz').id, 'prd_walnut');
  assert.equal(Catalog.findProduct(after, 'prd_walnut').name, 'Ceviz İçi');
});

test('new custom products can define units, conversion rules, price, batch prefix and package rules', () => {
  const after = Catalog.createProduct(seeded(), {
    id: 'prd_honey',
    name: 'Çam Balı',
    family: 'honey',
    purchaseUnit: 'kg',
    saleUnit: 'adet',
    stockUnit: 'kg',
    purchaseToStockFactor: 1,
    saleToStockFactor: 0.75,
    quantityStep: 1,
    price: 310,
    batchPrefix: 'BAL',
    packages: [{ id: 'jar-750', name: '750 g Kavanoz', capacity: 0.75, unit: 'kg', cost: 12 }]
  });
  const honey = Catalog.findProduct(after, 'prd_honey');
  assert.equal(Catalog.toStockQuantity(honey, 4, 'sale'), 3);
  assert.equal(honey.packages[0].capacity, 0.75);
  assert.equal(honey.packages[0].cost, 12);
});

test('catalog rejects duplicate IDs, active names, and ambiguous aliases', () => {
  const rows = seeded();
  assert.throws(() => Catalog.createProduct(rows, {
    id: 'prd_oil', name: 'Yeni Yağ', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
    purchaseToStockFactor: 1, saleToStockFactor: 1
  }), /kimliği/);
  assert.throws(() => Catalog.createProduct(rows, {
    id: 'prd_other', name: 'Ceviz', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
    purchaseToStockFactor: 1, saleToStockFactor: 1
  }), /isim/);
  assert.throws(() => Catalog.createProduct(rows, {
    id: 'prd_other', name: 'Yeni Ürün', aliases: ['Ceviz'],
    purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg', purchaseToStockFactor: 1, saleToStockFactor: 1
  }), /eski adı/);
});

test('product ID cannot be changed and archived products are not selected by default', () => {
  const rows = seeded();
  assert.throws(() => Catalog.updateProduct(rows, 'prd_oil', { id: 'prd_changed' }), /değiştirilemez/);
  const archived = Catalog.archiveProduct(rows, 'prd_walnut');
  assert.equal(Catalog.findProduct(archived, 'Ceviz'), null);
  assert.equal(Catalog.findProduct(archived, 'prd_walnut'), null);
  assert.equal(Catalog.findProduct(archived, 'prd_walnut', { includeArchived: true }).active, false);
});

test('legacy records are linked to stable product IDs without rewriting historical names', () => {
  const state = {
    stock: [{ id: 's1', category: 'Zeytinyağı' }, { id: 's2', category: 'Kuru İncir' }],
    procurements: [{ id: 'p1', product: 'Kuru İncir A3' }],
    orders: [{ id: 'o1', product: 'Zeytinyağı', lines: [
      { product: 'Kuru İncir Duble Premium' },
      { product: 'Kuru İncir' }
    ], stockMovements: [{ category: 'Ceviz' }] }],
    consignments: [{ id: 'c1', product: 'Ceviz' }],
    wasteLogs: [{ id: 'w1', product: 'Zeytinyağı' }],
    reminders: [{ id: 'r1', product: 'Kuru İncir A3' }]
  };
  const originalName = state.orders[0].lines[0].product;
  Catalog.attachProductIds(state, seeded());
  assert.equal(state.stock[0].productId, 'prd_oil');
  assert.equal(state.stock[1].productId, undefined, 'ambiguous legacy fig stock must not be assigned to a single grade');
  assert.equal(state.procurements[0].productId, 'prd_fig_a3');
  assert.equal(state.orders[0].productId, 'prd_oil');
  assert.equal(state.orders[0].lines[0].productId, 'prd_fig_duble');
  assert.equal(state.orders[0].lines[1].productId, undefined);
  assert.equal(state.orders[0].stockMovements[0].productId, 'prd_walnut');
  assert.equal(state.consignments[0].productId, 'prd_walnut');
  assert.equal(state.wasteLogs[0].productId, 'prd_oil');
  assert.equal(state.reminders[0].productId, 'prd_fig_a3');
  assert.equal(state.orders[0].lines[0].product, originalName);
});

test('invalid unit, factor, step and package definitions are rejected rather than silently repaired', () => {
  assert.throws(() => Catalog.normalizeProduct({
    id: 'bad', name: 'Hatalı', purchaseUnit: 'invalid', saleUnit: 'kg', stockUnit: 'kg',
    purchaseToStockFactor: 1, saleToStockFactor: 1
  }), /birimi/);
  assert.throws(() => Catalog.normalizeProduct({
    id: 'bad', name: 'Hatalı', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
    purchaseToStockFactor: 0, saleToStockFactor: 1
  }), /katsayıları/);
  assert.throws(() => Catalog.normalizeProduct({
    id: 'bad', name: 'Hatalı', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
    purchaseToStockFactor: 1, saleToStockFactor: 1, quantityStep: 0
  }), /adımı/);
  assert.throws(() => Catalog.normalizeProduct({
    id: 'bad', name: 'Hatalı', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
    purchaseToStockFactor: 1, saleToStockFactor: 1,
    packages: [{ id: 'x', name: 'Kutu', capacity: 1, unit: 'invalid' }]
  }), /ambalaj/);
});


test('bulk sale pricing requires a positive threshold and oil keeps its legacy 3 litre threshold', () => {
  const oil = seeded().find(item => item.id === 'prd_oil');
  assert.equal(oil.bulkPriceThreshold, 3);
  const rows = Catalog.createProduct(seeded(), {
    id: 'prd_honey', name: 'Çam Balı', family: 'honey',
    purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
    price: 300, bulkPrice: 270, bulkPriceThreshold: 5
  });
  const honey = Catalog.findProduct(rows, 'prd_honey');
  assert.equal(honey.bulkPrice, 270);
  assert.equal(honey.bulkPriceThreshold, 5);
  assert.throws(() => Catalog.createProduct(seeded(), {
    id: 'prd_bad_bulk', name: 'Eşik Hatası',
    purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
    price: 300, bulkPrice: 270, bulkPriceThreshold: 0
  }), /eşik/);
});

test('catalog rejects non-finite prices and packaging costs', () => {
  assert.throws(() => Catalog.normalizeProduct({
    id: 'bad-price', name: 'Bozuk Fiyat', price: Infinity,
    purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg'
  }), /fiyatları/);
  assert.throws(() => Catalog.normalizeProduct({
    id: 'bad-package', name: 'Bozuk Ambalaj', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
    packages: [{ id: 'box', name: 'Kutu', capacity: 1, unit: 'kg', cost: Infinity }]
  }), /ambalaj/);
});

test('aliases are normalized case-insensitively and cannot shadow another product', () => {
  const rows = Catalog.createProduct(seeded(), {
    id: 'prd_honey', name: 'Çam Balı', aliases: ['Eski Bal', ' eski bal ', 'ÇAM BALI'],
    purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg'
  });
  const honey = Catalog.findProduct(rows, 'prd_honey');
  assert.deepEqual(honey.aliases, ['Eski Bal']);
  assert.throws(() => Catalog.createProduct(rows, {
    id: 'prd_other', name: 'Yeni Ürün', aliases: ['ceviz'],
    purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg'
  }), /eski adı/);
});

test('package metadata and quantity calculation are product-definition driven', () => {
  const rows = Catalog.createProduct(seeded(), {
    id: 'prd_honey', name: 'Çam Balı',
    purchaseUnit: 'kg', saleUnit: 'adet', stockUnit: 'kg',
    packages: [
      { id: 'jar-750', name: '750 g Kavanoz', capacity: 750, unit: 'g', cost: 12 },
      { id: 'returnable-crate', name: 'İade Kasası', capacity: 6, unit: 'kg', cost: 0, returnable: true },
      { id: 'unpacked', name: 'Ambalajsız', capacity: 1, unit: 'kg', cost: 0, isPackaging: false }
    ]
  });
  const honey = Catalog.findProduct(rows, 'prd_honey');
  const jar = Catalog.findPackage(honey, '750 g Kavanoz');
  const crate = Catalog.findPackage(honey, 'İade Kasası');
  const unpacked = Catalog.findPackage(honey, 'Ambalajsız');
  assert.equal(Catalog.packageCount(jar, 1.6), 3, '1.6 kg must be converted to 1,600 g before package division');
  assert.equal(Catalog.packageCount(crate, 13), 3);
  assert.equal(Catalog.convertQuantityUnit(5, 'L', 'ml'), 5000);
  assert.throws(() => Catalog.packageCount(jar, 5, 'L'), /dönüştürülemiyor/);
  assert.equal(crate.returnable, true);
  assert.equal(Catalog.packageCount(unpacked, 13), 0);
  assert.equal(unpacked.isPackaging, false);
  assert.equal(Catalog.findPackage(honey, 'unknown'), null);
});

test('changing future conversion settings does not rewrite recorded sale snapshots', () => {
  const rows = seeded({ oilKgPerLiter: 0.913 });
  const original = Catalog.findProduct(rows, 'prd_oil');
  const recordedSale = {
    productId: original.id,
    qty: 10,
    saleToStockFactorSnapshot: original.saleToStockFactor
  };
  const changed = Catalog.updateProduct(rows, 'prd_oil', { saleToStockFactor: 0.905 });
  const current = Catalog.findProduct(changed, 'prd_oil');
  assert.equal(Catalog.toStockQuantity(current, 10, 'sale'), 9.05);
  assert.equal(recordedSale.qty * recordedSale.saleToStockFactorSnapshot, 9.13);
});

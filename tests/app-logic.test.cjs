'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Logic = require('../app-logic.js');

test('zeytinyağı stok kilogram, satış litre olarak hesaplanır', () => {
  assert.equal(Logic.oilLitresToKg(5, 0.910), 4.55);
  assert.equal(Logic.oilLitresToKg(10, 0.913), 9.13);
  assert.equal(Logic.oilKgToLitres(9.1, 0.910), 10);
  assert.equal(Logic.orderLineStockQty({ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L' }, 0.910), 4.55);
});

test('eski ambalaj adediyle kaydedilmiş yağ siparişi litreye göç eder ve tutarı korur', () => {
  const oldOrder = { saleTotal: 4000 };
  const migrated = Logic.migrateOilOrderLine({
    product: 'Zeytinyağı', qty: 2, pkg: '5L Teneke', pkgCount: 2, unitPrice: 2000
  }, oldOrder, 3, { Zeytinyağı: 425, ZeytinyağıBulk: 400 });
  assert.equal(migrated.qty, 10);
  assert.equal(migrated.qtyUnit, 'L');
  assert.equal(migrated.effectiveQty, 10);
  assert.equal(migrated.unitPrice, 400);
  assert.equal(Number((migrated.qty * migrated.unitPrice).toFixed(2)), 4000);
});

test('yeni şemadaki yağ siparişini ikinci kez dönüştürmez', () => {
  const current = { product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', unitPrice: 400 };
  const migrated = Logic.migrateOilOrderLine(current, { saleTotal: 2000 }, 4, { ZeytinyağıBulk: 400 });
  assert.equal(migrated.qty, 5);
  assert.equal(migrated.unitPrice, 400);
});

test('ambalaj adetleri ürün ve gerçek miktara göre hesaplanır', () => {
  assert.equal(Logic.getPackageCount('Zeytinyağı', 5, '5L Teneke'), 1);
  assert.equal(Logic.getOilPkgCapacity('3L Teneke'), 3);
  assert.equal(Logic.getPackageCount('Zeytinyağı', 6, '3L Teneke'), 2);
  assert.equal(Logic.getPackageCount('Zeytinyağı', 80, '80L İade Bidon'), 1);
  assert.equal(Logic.getPackageCount('Zeytinyağı', 160, '80L İade Bidon'), 2);
  assert.equal(Logic.getOilPkgCapacity('80L İade Bidon'), 80);
  assert.equal(Logic.isReturnableContainer('80L İade Bidon'), true);
  assert.equal(Logic.getPackageCount('Zeytinyağı', 5, '750 ml Cam Şişe'), 7);
  assert.equal(Logic.getPackageCount('Kuru İncir Duble Premium', 1.2, '1 kg Sızdırmaz Kap'), 2);
  assert.equal(Logic.getPackageCount('Ceviz', 4.5, ''), 0);
  assert.equal(Logic.getPackageCount('Ceviz', 8, ''), 0);
  assert.equal(Logic.getPackageCount('Ceviz', 12, ''), 0);
});

// Keep historical procurement category labels compatible with current order product names.
test('kuru incir stok kategorileri ürün derecesini ayrı korur', () => {
  assert.equal(Logic.getStockCategory('Kuru İncir Duble Premium'), 'Kuru İncir Duble Premium');
  assert.equal(Logic.getStockCategory('Kuru İncir A3'), 'Kuru İncir A3');
  assert.equal(Logic.getStockCategory('Ceviz'), 'Ceviz');
});

test('Duble Premium siparişi eski Duble ve genel Kuru İncir tedarik partilerini birlikte kullanır', () => {
  const stock = [
    { id: 'legacy-duble', name: 'Kuru İncir Duble (Tedarik)', category: 'Kuru İncir Duble', qty: 30, cost: 400 },
    { id: 'current-fig', name: 'Kuru İncir (Tedarik)', category: 'Kuru İncir', qty: 53, cost: 410 }
  ];
  const matches = Logic.stockMatches(stock, 'Kuru İncir Duble Premium');
  assert.equal(matches.reduce((sum, item) => sum + item.qty, 0), 83);
  const movements = [];
  assert.equal(Logic.applyFifoStockDelta(stock, 'Kuru İncir Duble Premium', 10, -1, movements), true);
  assert.equal(stock.reduce((sum, item) => sum + item.qty, 0), 73);
  assert.equal(movements.reduce((sum, item) => sum + item.qty, 0), 10);
});

test('FIFO satış düşümü partileri sırayla tüketir ve parti maliyet izini tutar', () => {
  const stock = [
    { id: 'batch-1', name: 'İlk alım', category: 'Zeytinyağı', qty: 3, cost: 250, batchCode: 'ZY-2026-001', procurementDate: '2026-11-01' },
    { id: 'batch-2', name: 'İkinci alım', category: 'Zeytinyağı', qty: 5, cost: 280, procurementDate: '2026-12-01' }
  ];
  const movements = [];
  assert.equal(Logic.applyFifoStockDelta(stock, 'Zeytinyağı', 4, -1, movements), true);
  assert.equal(stock[0].qty, 0);
  assert.equal(stock[1].qty, 4);
  assert.deepEqual(movements.map((x) => [x.stockId, x.qty, x.cost]), [
    ['batch-1', 3, 250], ['batch-2', 1, 280]
  ]);
  assert.equal(movements[0].batchCode, 'ZY-2026-001');
  assert.equal(movements[0].procurementDate, '2026-11-01');
});

test('FIFO stok dizisi sırası değişse de tedarik tarihine göre eski parti önce tüketilir', () => {
  const stock = [
    { id: 'new', name: 'Yeni parti', category: 'Zeytinyağı', qty: 5, cost: 300, procurementDate: '2026-12-10' },
    { id: 'old', name: 'Eski parti', category: 'Zeytinyağı', qty: 3, cost: 250, procurementDate: '2026-11-01' }
  ];
  const movements = [];
  assert.equal(Logic.applyFifoStockDelta(stock, 'Zeytinyağı', 4, -1, movements), true);
  assert.deepEqual(movements.map(x => [x.stockId, x.qty, x.cost]), [
    ['old', 3, 250], ['new', 1, 300]
  ]);
});

test('tarihi bulunmayan eski stok yeni tarihli tedarikten önce tüketilir', () => {
  const stock = [
    { id: 'new', name: 'Yeni parti', category: 'Zeytinyağı', qty: 4, cost: 320, procurementDate: '2026-12-16' },
    { id: 'legacy', name: 'Eski kayıt', category: 'Zeytinyağı', qty: 2, cost: 240 }
  ];
  const movements = [];
  assert.equal(Logic.applyFifoStockDelta(stock, 'Zeytinyağı', 3, -1, movements), true);
  assert.deepEqual(movements.map(x => [x.stockId, x.qty]), [['legacy', 2], ['new', 1]]);
});

test('tedarik parti numarası ürün ailesine göre ardışık üretilir; incir çeşitleri ortak dizi kullanır', () => {
  const records = [
    { product: 'Zeytinyağı', batchCode: 'ZY01' },
    { product: 'Zeytinyağı', batchCode: 'ZY03' },
    { product: 'Kuru İncir A3', batchCode: 'İNC01' },
    { product: 'Kuru İncir Duble Premium', batchCode: 'İNC02' },
    { product: 'Ceviz', batchCode: 'CVZ01' }
  ];
  assert.equal(Logic.getProcurementBatchCode(records, 'Zeytinyağı'), 'ZY04');
  assert.equal(Logic.getProcurementBatchCode(records, 'Kuru İncir A3'), 'İNC03');
  assert.equal(Logic.getProcurementBatchCode(records, 'Kuru İncir Duble Premium'), 'İNC03');
  assert.equal(Logic.getProcurementBatchCode(records, 'Ceviz'), 'CVZ02');
  assert.equal(Logic.getProcurementBatchCode([
    { product: 'Zeytinyağı', batchCode: 'ZY01' },
    { product: 'Zeytinyağı', procurementDate: '2026-12-01' }
  ], 'Zeytinyağı'), 'ZY03');
});
test('yetersiz stokta FIFO hareketi hiçbir partiyi değiştirmez', () => {
  const stock = [{ id: 'b1', name: 'Parti', category: 'Ceviz', qty: 2, cost: 100 }];
  const before = structuredClone(stock);
  assert.equal(Logic.applyFifoStockDelta(stock, 'Ceviz', 2.5, -1, []), false);
  assert.deepEqual(stock, before);
});

test('kısmi ödeme geçmişi üç durumlu ödeme sisteminde korunur', () => {
  assert.equal(Logic.normalizePayment('Kısmen Ödendi', 1000, 1000), 'Ödendi');
  assert.equal(Logic.normalizePayment('Kısmen Ödendi', 1000, 350), 'Kısmen Ödendi');
  assert.equal(Logic.normalizePayment('Ödenmedi', 1000, 1000), 'Ödenmedi');
});


test('ISO hafta hesabı yıl geçişlerini doğru ele alır', () => {
  assert.equal(Logic.getISOWeekKey('2026-12-14'), '2026-W51');
  assert.equal(Logic.getISOWeekKey('2021-01-01'), '2020-W53');
  assert.equal(Logic.addISOWeeks('2020-W53', 1), '2021-W01');
  assert.equal(Logic.addISOWeeks('2026-W51', 1), '2026-W52');
});

test('kısmi ödeme tutarı tahsilata eklenir ve durum doğru normalize edilir', () => {
  assert.equal(Logic.getOrderCollected({ payment: 'Kısmen Ödendi', saleTotal: 1000, collectedAmount: 350 }), 350);
  assert.equal(Logic.normalizePayment('Kısmen Ödendi', 1000, 350), 'Kısmen Ödendi');
  assert.equal(Logic.normalizePayment('Kısmen Ödendi', 1000, 1000), 'Ödendi');
  assert.equal(Logic.normalizePayment('Kısmen Ödendi', 1000, 0), 'Ödenmedi');
  assert.equal(Logic.getOrderCollected({ payment: 'Ödenmedi', saleTotal: 1000, legacyPartialCollectedAmount: 350 }), 350);
  assert.equal(Logic.getOrderCollected({ payment: 'Ödendi', saleTotal: 1000, legacyPartialCollectedAmount: 350 }), 1000);
  assert.equal(Logic.getOrderCollected({ payment: 'Ödenmedi', saleTotal: 1000 }), 0);
});


test('ürün kârlılığı sabit ürün kimliğiyle eski ve yeni adları tek satırda toplar', () => {
  const catalog = [{
    id: 'prd_oil', name: 'Yeni Hasat Yağı', aliases: ['Zeytinyağı'],
    saleUnit: 'L', saleToStockFactor: 0.905
  }];
  const orders = [
    {
      id: 'old-name', delivery: 'Teslim Edildi', saleTotal: 500, pkgCost: 0,
      lines: [{
        productId: 'prd_oil', product: 'Zeytinyağı', qty: 5, qtyUnit: 'L',
        saleToStockFactorSnapshot: 0.91, saleUnitSnapshot: 'L',
        unitPrice: 100, pkg: 'Ambalajsız', pkgCount: 0,
        packageIsPackagingSnapshot: false, packageReturnableSnapshot: false,
        pkgCostSnapshot: 0
      }],
      stockMovements: [{ productId: 'prd_oil', product: 'Zeytinyağı', qty: 4.55, cost: 200 }]
    },
    {
      id: 'new-name', delivery: 'Teslim Edildi', saleTotal: 550, pkgCost: 0,
      lines: [{
        productId: 'prd_oil', product: 'Yeni Hasat Yağı', qty: 5, qtyUnit: 'L',
        saleToStockFactorSnapshot: 0.9, saleUnitSnapshot: 'L',
        unitPrice: 110, pkg: 'Ambalajsız', pkgCount: 0,
        packageIsPackagingSnapshot: false, packageReturnableSnapshot: false,
        pkgCostSnapshot: 0
      }],
      stockMovements: [{ productId: 'prd_oil', product: 'Yeni Hasat Yağı', qty: 4.5, cost: 300 }]
    }
  ];
  const rows = Logic.aggregateProductProfitability(orders, [], [], {}, catalog);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].productId, 'prd_oil');
  assert.equal(rows[0].product, 'Yeni Hasat Yağı');
  assert.equal(rows[0].saleUnit, 'L');
  assert.equal(rows[0].quantity, 10);
  assert.equal(rows[0].revenue, 1050);
  assert.equal(rows[0].productCost, 2260);
  assert.equal(rows[0].profit, -1210);
});

test('satış stok miktarı tarihsel dönüşüm katsayısı görüntüsünü kullanır', () => {
  assert.equal(Logic.orderLineStockQty({
    product: 'Yeni Ürün', qty: 4, saleToStockFactorSnapshot: 0.75
  }), 3);
});

test('satış toplamları katalog kimliğiyle eski ve yeni ürün adlarını tek grupta toplar', () => {
  const catalog = [{
    id: 'prd_oil', name: 'Yeni Hasat Yağı', aliases: ['Zeytinyağı'], saleUnit: 'L'
  }];
  const rows = Logic.aggregateSalesByProduct([
    { saleTotal: 500, lines: [{
      productId: 'prd_oil', product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', unitPrice: 100
    }] },
    { saleTotal: 550, lines: [{
      productId: 'prd_oil', product: 'Yeni Hasat Yağı', qty: 5, qtyUnit: 'L', unitPrice: 110
    }] }
  ], catalog);
  assert.deepEqual(Object.keys(rows), ['prd_oil']);
  assert.equal(rows.prd_oil.product, 'Yeni Hasat Yağı');
  assert.equal(rows.prd_oil.productId, 'prd_oil');
  assert.equal(rows.prd_oil.quantity, 10);
  assert.equal(rows.prd_oil.revenue, 1050);
});

test('renamed product waste edits recover stock from the recorded sale conversion snapshot', () => {
  assert.equal(Logic.getWasteStockQty({
    productId: 'prd_oil', product: 'Yeni Hasat Yağı', qty: 4,
    qtyUnit: 'L', saleToStockFactorSnapshot: 0.905
  }), 3.62);
  assert.equal(Logic.getWasteStockQty({
    productId: 'prd_oil', product: 'Yeni Hasat Yağı', qty: 4,
    qtyUnit: 'L', saleToStockFactorSnapshot: 0.905, stockQty: 3.5
  }), 3.5, 'an explicit stock-quantity ledger remains authoritative');
  assert.equal(Logic.getWasteStockQty({
    productId: 'prd_oil', product: 'Yeni Hasat Yağı', qty: 1,
    qtyUnit: 'kg', saleToStockFactorSnapshot: 0.905
  }), 1, 'legacy kg-entered exits already use the stock unit and must not be converted again');
});

test('ürün cirosunda gerçekleşen birim fiyat kullanılır, indirim ikinci kez düşülmez', () => {
  const rows = Logic.aggregateSalesByProduct([{
    saleTotal: 800,
    lines: [{ product: 'Kuru İncir Duble Premium', qty: 1, unitPrice: 800, discountPct: 5.88235294117647 }]
  }]);
  assert.equal(rows['Kuru İncir Duble Premium'].revenue, 800);
  assert.equal(rows['Kuru İncir Duble Premium'].quantity, 1);
});

test('aynı müşterinin üç günlük siparişleri ödeme durumları farklı olsa da tahsilat korunarak birleşir', () => {
  const orders = [
    { id: 'unpaid', customer: 'Rukiye Hanım', orderDate: '2026-12-08', delivery: 'Teslim Edildi',
      stockDeducted: true, payment: 'Ödenmedi', saleTotal: 1600, collectedAmount: 0, pkgCost: 10,
      lines: [{ product: 'Kuru İncir Duble Premium', qty: 2, unitPrice: 800 }],
      stockMovements: [{ qty: 2, cost: 566.8675 }] },
    { id: 'paid', customer: 'Rukiye Hanım', orderDate: '2026-12-10', delivery: 'Teslim Edildi',
      stockDeducted: true, payment: 'Ödendi', saleTotal: 2280, collectedAmount: 2280, pkgCost: 32,
      lines: [{ product: 'Zeytinyağı', qty: 6, qtyUnit: 'L', unitPrice: 380 }],
      stockMovements: [{ qty: 5.46, cost: 161.8868 }] }
  ];
  const grouped = Logic.mergeHistoricalOrders(orders, 3);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].saleTotal, 3880);
  assert.equal(grouped[0].payment, 'Kısmen Ödendi');
  assert.equal(grouped[0].collectedAmount, 2280);
  assert.equal(Logic.getOrderCollected(grouped[0]), 2280);
  assert.equal(grouped[0].legacyPartialCollectedAmount, undefined);
  assert.equal(grouped[0].lines.length, 2);
  assert.equal(grouped[0].stockMovements.length, 2);
  assert.equal(grouped[0].pkgCost, 42);
  assert.deepEqual(grouped[0].mergedOrderIds, ['unpaid', 'paid']);
  assert.equal(orders.length, 2, 'source records must not be mutated');
});

test('bayi satışı ile doğrudan müşteri satışı tarihsel birleştirmede ayrı tutulur', () => {
  const common = {
    customer: 'Aynı Müşteri', orderDate: '2026-12-08', delivery: 'Teslim Edildi',
    stockDeducted: true, payment: 'Ödenmedi', saleTotal: 100,
    lines: [{ product: 'Zeytinyağı', qty: 1, qtyUnit: 'L', unitPrice: 100 }]
  };
  const grouped = Logic.mergeHistoricalOrders([
    { ...common, id: 'direct-sale', dealerSale: false },
    { ...common, id: 'dealer-sale', dealerSale: true, dealerName: 'Aynı Müşteri' },
    { ...common, id: 'other-dealer', dealerSale: true, dealerName: 'Başka Bayi' }
  ], 3);
  assert.equal(grouped.length, 3);
  assert.deepEqual(grouped.map(order => order.mergedOrderIds || [order.id]).flat().sort(),
    ['dealer-sale', 'direct-sale', 'other-dealer']);
});

test('üç günlük pencereyi aşan veya teslimat durumu farklı siparişler ayrı kalır', () => {
  const base = { customer: 'Aynı Müşteri', delivery: 'Teslim Edildi', stockDeducted: true,
    payment: 'Ödenmedi', saleTotal: 100, lines: [{ product: 'Ceviz', qty: 1, unitPrice: 100 }] };
  const grouped = Logic.mergeHistoricalOrders([
    { ...base, id: 'a', orderDate: '2026-12-01' },
    { ...base, id: 'b', orderDate: '2026-12-05' },
    { ...base, id: 'c', orderDate: '2026-12-03', delivery: 'Teslim Edilmedi', stockDeducted: false }
  ], 3);
  assert.equal(grouped.length, 3);
});


test('tek satırlı siparişte gerçekleşen birim fiyat ile sipariş toplamı uyuşmazsa fark gizlenmez', () => {
  const rows = Logic.aggregateSalesByProduct([{
    saleTotal: 90,
    lines: [{ product: 'Ceviz', qty: 1, unitPrice: 100, discountPct: 0 }]
  }]);
  assert.equal(rows.Ceviz.revenue, 100);
  assert.notEqual(rows.Ceviz.revenue, 90);
});


test('ürün tanımından gelen tekrar kullanılabilir ambalaj satış maliyetine eklenmez', () => {
  const order = {
    product: 'Çam Balı', saleTotal: 1000, pkgCost: 0,
    lines: [{
      product: 'Çam Balı', qty: 12, pkg: 'İade Kasası',
      packageIsPackagingSnapshot: true, packageReturnableSnapshot: true,
      pkgCostSnapshot: 0
    }]
  };
  assert.equal(Logic.hasRecordedPackageCost(order), true);
});

test('katalogda ambalaj olmadığı kaydedilmiş satışa sonradan ambalaj maliyeti uydurulmaz', () => {
  const order = {
    product: 'Yeni Ürün', saleTotal: 1000, pkgCost: 0,
    lines: [{
      product: 'Yeni Ürün', qty: 4, pkg: 'Ambalajsız',
      packageIsPackagingSnapshot: false, packageReturnableSnapshot: false,
      pkgCostSnapshot: 0
    }]
  };
  assert.equal(Logic.hasRecordedPackageCost(order), true);
});

test('80L iade bidonu tek kullanımlık ambalaj maliyeti sayılmaz', () => {
  const order = {
    product: 'Zeytinyağı', qty: 80, qtyUnit: 'L', pkg: '80L İade Bidon',
    pkgCost: 0,
    lines: [{ product: 'Zeytinyağı', qty: 80, qtyUnit: 'L', pkg: '80L İade Bidon', pkgCostSnapshot: 0 }]
  };
  assert.equal(Logic.hasRecordedPackageCost(order), true);
});

test('ambalaj kullanıldığı halde kayıtlı ambalaj maliyeti sıfırsa net kâr kesinleştirilmez', () => {
  const order = {
    id: 'zero-package-cost', orderDate: '2026-12-08', delivery: 'Teslim Edildi',
    stockDeducted: true, saleTotal: 24000, pkgCost: 0, shippingCost: 0,
    lines: [{ product: 'Zeytinyağı', qty: 80, qtyUnit: 'L', pkg: '5L PET Şişe', unitPrice: 300 }],
    stockMovements: [{ qty: 72.8, cost: 160 }]
  };
  assert.equal(Logic.hasRecordedPackageCost(order), false);
  const financials = Logic.calculateSalesFinancials([order], [], []);
  assert.equal(financials.costDataComplete, false);
  assert.equal(financials.incompleteCostOrders, 1);
  assert.equal(financials.salesProfit, null);
  assert.equal(financials.netProfit, null);
  assert.equal(Logic.aggregateDailySales([order])[0].salesProfit, null);
});


test('FIFO stock matching prefers immutable product IDs and accepts renamed historical aliases', () => {
  const stock = [
    { id: 'new-name', productId: 'prd_fig_duble', category: 'Kuru İncir Duble Premium', name: 'İNC01' },
    { id: 'a3', productId: 'prd_fig_a3', category: 'Kuru İncir A3', name: 'İNC02' },
    { id: 'legacy', category: 'Kuru İncir Duble Premium', name: 'Eski parti' }
  ];
  const renamedPremium = { id: 'prd_fig_duble', name: 'Kuru İncir Seçkin', aliases: ['Kuru İncir Duble Premium'] };
  assert.deepEqual(Logic.stockMatches(stock, renamedPremium).map(row => row.id), ['new-name', 'legacy']);
  assert.deepEqual(Logic.stockMatches(stock, { id: 'prd_fig_a3', name: 'A3 Premium Değil', aliases: ['Kuru İncir A3'] }).map(row => row.id), ['a3']);
  assert.deepEqual(Logic.stockMatches(stock, { id: 'prd_fig_duble', name: 'Kuru İncir Seçkin' }).map(row => row.id), ['new-name']);
});

test('FIFO movement snapshots retain immutable product identity', () => {
  const stock = [
    { id: 'oil-batch', productId: 'prd_oil', name: 'ZY01', category: 'Zeytinyağı', qty: 10, cost: 200 }
  ];
  const movements = [];
  assert.equal(Logic.applyFifoStockDelta(stock, { id: 'prd_oil', name: 'Yeni Yağ Adı', aliases: ['Zeytinyağı'] }, 2, -1, movements), true);
  assert.equal(movements[0].productId, 'prd_oil');
  assert.equal(movements[0].qty, 2);
  assert.equal(stock[0].qty, 8);
});

test('A3 ve Duble Premium ayrı stok havuzlarıdır', () => {
  const batches = [
    { id: 'premium', name: 'Kuru İncir Duble Premium (Tedarik)', category: 'Kuru İncir Duble Premium', qty: 10, cost: 500 },
    { id: 'a3', name: 'Kuru İncir A3 (Tedarik)', category: 'Kuru İncir A3', qty: 2, cost: 400 }
  ];
  assert.deepEqual(Logic.stockMatches(batches, 'Kuru İncir A3').map(x => x.id), ['a3']);
  assert.deepEqual(Logic.stockMatches(batches, 'Kuru İncir Duble Premium').map(x => x.id), ['premium']);
  assert.equal(Logic.applyFifoStockDelta(batches, 'Kuru İncir A3', 3, -1), false);
  assert.equal(batches[0].qty, 10);
});

test('legacy oil waste edit restores the original kilogram quantity, not a litre conversion', () => {
  assert.equal(Logic.getWasteStockQty({
    type: 'Fire', product: 'Zeytinyağı', qty: 1, qtyUnit: 'kg'
  }, 0.91), 1);
  assert.equal(Logic.getWasteStockQty({
    type: 'Fire', product: 'Zeytinyağı', qty: 1, qtyUnit: 'L'
  }, 0.91), 0.91);
  assert.equal(Logic.getWasteStockQty({
    type: 'Fire', product: 'Zeytinyağı', qty: 1, qtyUnit: 'kg', stockQty: 0.97
  }, 0.91), 0.97);
  assert.equal(Logic.getWasteStockQty({
    type: 'Hediye', product: 'Boş 750 ml Cam Şişe', qty: 2, qtyUnit: 'adet'
  }, 0.91), 0);
});

test('ceviz için otomatik poşet maliyeti ve ambalaj adedi hesaplanmaz', () => {
  assert.equal(Logic.getPackageCount('Ceviz', 10, ''), 0);
  assert.equal(Logic.hasRecordedPackageCost({
    pkgCost: 0, lines: [{ product: 'Ceviz', qty: 10, pkg: '', pkgCount: 0 }]
  }), true);
});

test('çok ürünlü siparişte toplam FIFO miktarı tutsa bile ürün bazlı parti kayması maliyeti eksik sayılır', () => {
  const order = {
    delivery: 'Teslim Edildi',
    stockDeducted: true,
    saleTotal: 3000,
    pkgCost: 0,
    lines: [
      { product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: 'Ambalajsız', unitPrice: 400 },
      { product: 'Ceviz', qty: 2, qtyUnit: 'kg', pkg: '', unitPrice: 500 }
    ],
    // Total movement quantity is 6.55 kg, but the product identities are reversed.
    stockMovements: [
      { stockId: 'oil', category: 'Zeytinyağı', qty: 2, cost: 200 },
      { stockId: 'walnut', category: 'Ceviz', qty: 4.55, cost: 300 }
    ]
  };
  assert.equal(Logic.hasRecordedPackageCost(order), true);
  const result = Logic.calculateSalesFinancials([order], [], []);
  assert.equal(result.costDataComplete, false);
  assert.equal(result.incompleteCostOrders, 1);
  assert.equal(result.netProfit, null);
});

test('FIFO maliyet mutabakatı doğru ürün ve miktar eşleşmesinde tamamlanır', () => {
  const order = {
    delivery: 'Teslim Edildi',
    stockDeducted: true,
    saleTotal: 3000,
    pkgCost: 0,
    lines: [
      { product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: 'Ambalajsız', unitPrice: 400 },
      { product: 'Ceviz', qty: 2, qtyUnit: 'kg', pkg: '', unitPrice: 500 }
    ],
    stockMovements: [
      { stockId: 'oil', category: 'Zeytinyağı', qty: 4.55, cost: 200 },
      { stockId: 'walnut', category: 'Ceviz', qty: 2, cost: 300 }
    ]
  };
  const result = Logic.calculateSalesFinancials([order], [], []);
  assert.equal(result.costDataComplete, true);
  assert.equal(result.productCost, 1510);
  assert.equal(result.netProfit, 1490);
});

test('A3 maliyet istisnası bulunan siparişten kesin kâr üretilmez', () => {
  const order = {
    delivery: 'Teslim Edildi', stockDeducted: true, saleTotal: 1000, pkgCost: 0,
    lines: [{ product: 'Kuru İncir A3', qty: 1, qtyUnit: 'kg', unitPrice: 700 }],
    stockMovements: [{ product: 'Ceviz', qty: 1, cost: 200 }],
    costExceptions: [{ product: 'Kuru İncir A3', qty: 1, reason: 'Tedarik kaydı yok' }]
  };
  const result = Logic.calculateSalesFinancials([order], [], []);
  assert.equal(result.costDataComplete, false);
  assert.equal(result.salesProfit, null);
  assert.equal(result.netProfit, null);
});

test('çok kalemli sipariş başlığı ilk satırı toplam sipariş gibi göstermez', () => {
  const order = { lines: [
    { product: 'Ceviz', qty: 2, qtyUnit: 'kg', pkg: '', pkgCount: 0 },
    { product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: 1 }
  ] };
  Logic.applyOrderHeaderSummary(order);
  assert.equal(order.product, 'Çok kalemli sipariş');
  assert.equal(order.qty, null);
  assert.equal(order.qtyUnit, 'karma');
  assert.equal(order.pkg, 'Çoklu ambalaj');
  assert.equal(order.pkgCount, 1);
});


test('legacy generic dried fig waste is consolidated into Premium profitability, never a generic row', () => {
  const rows = Logic.aggregateProductProfitability([], [], [
    { product: 'Kuru İncir', costImpact: 566.87, qty: 1, qtyUnit: 'kg' },
    { product: 'Kuru İncir Duble Premium', costImpact: 100, qty: 1, qtyUnit: 'kg' },
    { product: 'Kuru İncir A3', costImpact: 50, qty: 1, qtyUnit: 'kg' }
  ]);
  assert.equal(rows.some(row => row.product === 'Kuru İncir'), false);
  assert.equal(rows.find(row => row.product === 'Kuru İncir Duble Premium').wasteCost, 666.87);
  assert.equal(rows.find(row => row.product === 'Kuru İncir A3').wasteCost, 50);
});


test('finansal toplamlar ciro, maliyet, tahsilat ve alacak arasında çapraz mutabakat verir', () => {
  const orders = [
    {
      delivery: 'Teslim Edildi', saleTotal: 1000, payment: 'Ödenmedi',
      legacyPartialCollectedAmount: 250, stockDeducted: true,
      lines: [{ product: 'Ceviz', qty: 2, qtyUnit: 'kg', pkg: 'Ambalajsız' }],
      stockMovements: [{ stockId: 'walnut-1', product: 'Ceviz', category: 'Ceviz', qty: 2, cost: 100 }],
      pkgCost: 0, shippingCost: 20
    },
    {
      delivery: 'Teslim Edildi', saleTotal: 500, payment: 'Ödendi',
      stockDeducted: true,
      lines: [{ product: 'Ceviz', qty: 1, qtyUnit: 'kg', pkg: 'Ambalajsız' }],
      stockMovements: [{ stockId: 'walnut-2', product: 'Ceviz', category: 'Ceviz', qty: 1, cost: 100 }],
      pkgCost: 0, shippingCost: 10
    },
    { delivery: 'Teslim Edilmedi', saleTotal: 300, payment: 'Ödenmedi', stockDeducted: false }
  ];
  const metrics = Logic.calculateSalesFinancials(orders, [{ amount: 40 }], [{ costImpact: 15 }]);

  assert.equal(metrics.revenue, 1500);
  assert.equal(metrics.collected, 750);
  assert.equal(metrics.receivable, 750);
  assert.equal(metrics.revenue, metrics.collected + metrics.receivable);
  assert.equal(metrics.undeliveredValue, 300);
  assert.equal(metrics.productCost, 300);
  assert.equal(metrics.packageCost, 0);
  assert.equal(metrics.shippingCost, 30);
  assert.equal(metrics.salesCost, metrics.productCost + metrics.packageCost + metrics.shippingCost);
  assert.equal(metrics.salesProfit, metrics.revenue - metrics.salesCost);
  assert.equal(metrics.totalCost, metrics.salesCost + metrics.operatingExpenseTotal + metrics.wasteCost);
  assert.equal(metrics.netProfit, metrics.revenue - metrics.totalCost);
  assert.equal(metrics.netProfit, 1115);
});


test('FIFO movement stock-card label does not override matching canonical product category in profitability',()=>{
 const order={
  delivery:'Teslim Edildi',stockDeducted:true,saleTotal:3000,pkgCost:0,shippingCost:0,
  lines:[
   {product:'Zeytinyağı',qty:5,qtyUnit:'L',pkg:'Ambalajsız',unitPrice:400},
   {product:'Ceviz',qty:2,qtyUnit:'kg',pkg:'',unitPrice:500}
  ],
  stockMovements:[
   {product:'Zeytinyağı (Tedarik Partisi 001)',category:'Zeytinyağı',name:'Parti 001',qty:4.55,cost:200},
   {product:'Ceviz (Tedarik Partisi 002)',category:'Ceviz',name:'Parti 002',qty:2,cost:300}
  ]
 };
 const rows=Logic.aggregateProductProfitability([order],[],[],{});
 const oil=rows.find(row=>row.product==='Zeytinyağı');
 const walnut=rows.find(row=>row.product==='Ceviz');
 assert.equal(oil.incompleteOrders,0);
 assert.equal(walnut.incompleteOrders,0);
 assert.equal(oil.productCost,910);
 assert.equal(walnut.productCost,600);
 assert.equal(oil.profit,2000-910);
 assert.equal(walnut.profit,1000-600);
});


test('line-level sale-time package cost snapshots satisfy completeness without order-level pkgCost',()=>{
 const order={
  delivery:'Teslim Edildi',stockDeducted:true,saleTotal:2000,shippingCost:0,
  lines:[{product:'Zeytinyağı',qty:5,qtyUnit:'L',pkg:'5L Teneke',pkgCount:1,unitPrice:400,pkgCostSnapshot:120}],
  stockMovements:[{product:'Zeytinyağı',category:'Zeytinyağı',qty:4.55,cost:200}]
 };
 assert.equal(Logic.hasRecordedPackageCost(order),true);
 const rows=Logic.aggregateProductProfitability([order],[],[],{});
 const oil=rows.find(row=>row.product==='Zeytinyağı');
 assert.ok(oil);
 assert.equal(oil.packageCost,120);
 assert.equal(oil.productCost,910);
 assert.equal(oil.incompleteOrders,0);
 assert.equal(oil.profit,970);
});


test('a missing A3 FIFO cost in a mixed order does not hide verified profitability of other products',()=>{
 const order={
  delivery:'Teslim Edildi',stockDeducted:true,saleTotal:4500,pkgCost:0,shippingCost:0,
  lines:[
   {product:'Zeytinyağı',qty:10,qtyUnit:'L',pkg:'Ambalajsız',unitPrice:200,pkgCostSnapshot:0},
   {product:'Kuru İncir Duble Premium',qty:10,qtyUnit:'kg',pkg:'',unitPrice:150,pkgCostSnapshot:0},
   {product:'Ceviz',qty:2,qtyUnit:'kg',pkg:'',unitPrice:300,pkgCostSnapshot:0},
   {product:'Kuru İncir A3',qty:3,qtyUnit:'kg',pkg:'',unitPrice:150,pkgCostSnapshot:0}
  ],
  stockMovements:[
   {product:'Zeytinyağı',category:'Zeytinyağı',qty:9.1,cost:200},
   {product:'Kuru İncir Duble Premium (Parti 01)',category:'Kuru İncir Duble Premium',qty:10,cost:80},
   {product:'Ceviz (Parti 02)',category:'Ceviz',qty:2,cost:120}
  ],
  costExceptions:[{product:'Kuru İncir A3',qty:3,reason:'Historical A3 FIFO cost not attributed'}]
 };
 const rows=Logic.aggregateProductProfitability([order],[],[],{});
 const byName=Object.fromEntries(rows.map(row=>[row.product,row]));
 assert.equal(byName['Zeytinyağı'].incompleteOrders,0);
 assert.equal(byName['Kuru İncir Duble Premium'].incompleteOrders,0);
 assert.equal(byName['Ceviz'].incompleteOrders,0);
 assert.equal(byName['Kuru İncir A3'].incompleteOrders,1);
 assert.ok(Math.abs(byName['Zeytinyağı'].profit - 158.021978) < 0.001);
 assert.ok(Math.abs(byName['Kuru İncir Duble Premium'].profit - 683.516484) < 0.001);
 assert.ok(Math.abs(byName['Ceviz'].profit - 353.406593) < 0.001);
 assert.equal(byName['Kuru İncir A3'].profit,null);
});


test('legacy mixed packaged orders allocate recorded package total by package count and catalog unit cost',()=>{
 const order={
  delivery:'Teslim Edildi',stockDeducted:true,saleTotal:2000,pkgCost:115,shippingCost:0,
  lines:[
   {product:'Zeytinyağı',qty:5,qtyUnit:'L',pkg:'5L Teneke',pkgCount:1,unitPrice:300},
   {product:'Kuru İncir Duble Premium',qty:1,qtyUnit:'kg',pkg:'1 kg Sızdırmaz Kap',pkgCount:1,unitPrice:500}
  ],
  stockMovements:[
   {product:'Zeytinyağı',category:'Zeytinyağı',qty:4.55,cost:100},
   {product:'Kuru İncir Duble Premium',category:'Kuru İncir Duble Premium',qty:1,cost:50}
  ]
 };
 const rows=Logic.aggregateProductProfitability([order],[],[],{'5L Teneke':110,'1 kg Sızdırmaz Kap':8});
 const byName=Object.fromEntries(rows.map(row=>[row.product,row]));
 assert.equal(byName['Zeytinyağı'].incompleteOrders,0);
 assert.equal(byName['Kuru İncir Duble Premium'].incompleteOrders,0);
 assert.ok(Math.abs(byName['Zeytinyağı'].packageCost - 107.2033898) < 0.001);
 assert.ok(Math.abs(byName['Kuru İncir Duble Premium'].packageCost - 7.7966102) < 0.001);
 assert.ok(Math.abs(byName['Zeytinyağı'].packageCost + byName['Kuru İncir Duble Premium'].packageCost - 115) < 0.001);
});


test('sale-time package snapshots remain authoritative after catalog packaging prices change',()=>{
 const order={
  delivery:'Teslim Edildi',stockDeducted:true,saleTotal:1500,pkgCost:17,shippingCost:0,
  lines:[{product:'Kuru İncir Duble Premium',qty:1,qtyUnit:'kg',pkg:'1 kg Sızdırmaz Kap',pkgCount:1,unitPrice:1500,pkgCostSnapshot:17}],
  stockMovements:[{product:'Kuru İncir Duble Premium',category:'Kuru İncir Duble Premium',qty:1,cost:500}]
 };
 const rows=Logic.aggregateProductProfitability([order],[],[],{'1 kg Sızdırmaz Kap':99});
 const row=rows.find(item=>item.product==='Kuru İncir Duble Premium');
 assert.equal(row.incompleteOrders,0);
 assert.equal(row.packageCost,17);
 assert.equal(row.profit,983);
});

test('mixed legacy and new order allocates exact new snapshots separately from legacy package residual',()=>{
 const order={
  delivery:'Teslim Edildi',stockDeducted:true,saleTotal:2000,pkgCost:108,shippingCost:0,
  lines:[
   {product:'Zeytinyağı',qty:5,qtyUnit:'L',pkg:'5L Teneke',pkgCount:1,unitPrice:300},
   {product:'Kuru İncir Duble Premium',qty:1,qtyUnit:'kg',pkg:'1 kg Sızdırmaz Kap',pkgCount:1,unitPrice:500,pkgCostSnapshot:8}
  ],
  stockMovements:[
   {product:'Zeytinyağı',category:'Zeytinyağı',qty:4.55,cost:100},
   {product:'Kuru İncir Duble Premium',category:'Kuru İncir Duble Premium',qty:1,cost:50}
  ]
 };
 const rows=Logic.aggregateProductProfitability([order],[],[],{'5L Teneke':110,'1 kg Sızdırmaz Kap':99});
 const byName=Object.fromEntries(rows.map(row=>[row.product,row]));
 assert.equal(byName['Zeytinyağı'].packageCost,100);
 assert.equal(byName['Kuru İncir Duble Premium'].packageCost,8);
 assert.ok(Math.abs(byName['Zeytinyağı'].packageCost + byName['Kuru İncir Duble Premium'].packageCost - order.pkgCost) < 0.001);
 assert.equal(byName['Zeytinyağı'].incompleteOrders,0);
 assert.equal(byName['Kuru İncir Duble Premium'].incompleteOrders,0);
});


test('delivered multi-product sales aggregate reconciles product rows to order revenue for dashboard charts',()=>{
 const delivered=[
  {delivery:'Teslim Edildi',saleTotal:1000,lines:[
   {product:'Zeytinyağı',qty:2,qtyUnit:'L',unitPrice:300},
   {product:'Ceviz',qty:2,qtyUnit:'kg',unitPrice:200}
  ]},
  {delivery:'Teslim Edildi',saleTotal:700,lines:[
   {product:'Kuru İncir Duble Premium',qty:2,qtyUnit:'kg',unitPrice:250},
   {product:'Kuru İncir A3',qty:1,qtyUnit:'kg',unitPrice:200}
  ]}
 ];
 const rows=Logic.aggregateSalesByProduct(delivered);
 const totalRevenue=Object.values(rows).reduce((sum,row)=>sum+row.revenue,0);
 assert.equal(totalRevenue,1700);
 assert.equal(rows['Zeytinyağı'].quantity,2);
 assert.equal(rows['Ceviz'].quantity,2);
 assert.equal(rows['Kuru İncir Duble Premium'].quantity,2);
 assert.equal(rows['Kuru İncir A3'].quantity,1);
 assert.equal(Logic.aggregateSalesByProduct(delivered.length)['Zeytinyağı'],undefined,
  'passing an order count instead of delivered order rows must not silently create chart data');
});



test('consignment movement split consumes sold stock FIFO and restores remaining lots', () => {
  const original = [
    { stockId: 'batch-a', procurementId: 'proc-a', category: 'Zeytinyağı', qty: 6, cost: 100 },
    { stockId: 'batch-b', procurementId: 'proc-b', category: 'Zeytinyağı', qty: 4, cost: 120 }
  ];
  const afterSold = Logic.splitStockMovements(original, 6);
  assert.deepEqual(afterSold.taken.map(row => row.stockId), ['batch-a']);
  assert.deepEqual(afterSold.remaining.map(row => [row.stockId, row.qty]), [['batch-b', 4]]);
  const returned = Logic.splitStockMovements(afterSold.remaining, 2, true);
  assert.deepEqual(returned.taken.map(row => row.stockId), ['batch-b']);
  assert.equal(returned.taken[0].cost, 120);
  assert.equal(returned.remaining[0].qty, 2);
  assert.equal(original[0].qty, 6, 'source movement ledger must not be mutated');
});

test('consignment movement split can reverse the newest outstanding batches first', () => {
  const original = [
    { stockId: 'batch-a', qty: 6, cost: 100 },
    { stockId: 'batch-b', qty: 4, cost: 120 }
  ];
  const split = Logic.splitStockMovements(original, 2, true);
  assert.deepEqual(split.taken.map(row => [row.stockId, row.qty]), [['batch-b', 2]]);
  assert.deepEqual(split.remaining.map(row => [row.stockId, row.qty]), [['batch-a', 6], ['batch-b', 2]]);
});

test('subtracting returned movement quantities preserves unrelated source lots', () => {
  const source = [
    { stockId: 'batch-a', qty: 6, cost: 100 },
    { stockId: 'batch-b', qty: 4, cost: 120 }
  ];
  const remaining = Logic.subtractStockMovements(source, [{ stockId: 'batch-b', qty: 3 }]);
  assert.deepEqual(remaining.map(row => [row.stockId, row.qty]), [['batch-a', 6], ['batch-b', 1]]);
  assert.equal(Logic.subtractStockMovements(source, [{ stockId: 'missing', qty: 1 }]), null);
});

test('consignment movement split rejects invalid or excessive quantities', () => {
  assert.equal(Logic.splitStockMovements([], 1), null);
  assert.equal(Logic.splitStockMovements([{ stockId: 'a', qty: 1 }], 1.001), null);
  assert.equal(Logic.splitStockMovements([{ stockId: '', qty: 1 }], 0.5), null);
  assert.deepEqual(Logic.splitStockMovements([{ stockId: 'a', qty: 1 }], 0), {
    taken: [], remaining: [{ stockId: 'a', qty: 1 }]
  });
});

test('stok uyarısı ürün toplamına bakar; biten tek parti, arşiv ve hiç kullanılmamış ambalaj uyarı değildir', () => {
  const state = { minStockThreshold: 25, pkgAlertThreshold: 5, productCatalog: [{ id: 'prd_x', name: 'Eski Ürün', active: false }],
    stock: [{ category: 'Zeytinyağı', productId: 'prd_oil', qty: 0 }, { category: 'Zeytinyağı', productId: 'prd_oil', qty: 20 }, { category: 'Zeytinyağı', productId: 'prd_oil', qty: 30 },
      { category: 'Ceviz', productId: 'prd_walnut', qty: 10 }, { category: 'Ceviz', productId: 'prd_walnut', qty: 5 }, { category: 'Eski Ürün', productId: 'prd_x', qty: 0 }],
    orders: [{ lines: [{ pkg: '5L Teneke' }] }], consignments: [{ package: 'Poşet' }], wasteLogs: [{ package: 'Kutu' }], packagingPurchases: [{ name: 'Kap' }],
    pkgStock: { '5L Teneke': 0, 'Poşet': 5, 'Kutu': 1, 'Kap': 0, 'Bol': 90, 'Az': 2, 'Hiç': 0 } };
  const alerts = Logic.stockAlerts(state);
  assert.deepEqual(alerts.products.map(row => [row.name, row.qty]), [['Ceviz', 15]]);
  assert.deepEqual(alerts.packages.map(row => row.name), ['5L Teneke', 'Poşet', 'Kutu', 'Kap', 'Az']);
  assert.deepEqual(Logic.stockAlerts({}), { products: [], packages: [] });
});

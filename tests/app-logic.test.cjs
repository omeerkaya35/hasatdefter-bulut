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
  assert.equal(Logic.getPackageCount('Zeytinyağı', 5, '750 ml Cam Şişe'), 7);
  assert.equal(Logic.getPackageCount('Kuru İncir Duble Premium', 1.2, '1 kg Sızdırmaz Kap'), 2);
  assert.equal(Logic.getPackageCount('Ceviz', 4.5, ''), 1);
  assert.equal(Logic.getPackageCount('Ceviz', 8, ''), 2);
  assert.equal(Logic.getPackageCount('Ceviz', 12, ''), 3);
});

// Keep historical procurement category labels compatible with current order product names.
test('kuru incir çeşitleri ortak stok kategorisine bağlanır', () => {
  assert.equal(Logic.getStockCategory('Kuru İncir Duble Premium'), 'Kuru İncir');
  assert.equal(Logic.getStockCategory('Kuru İncir A3'), 'Kuru İncir');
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
    { id: 'batch-1', name: 'İlk alım', category: 'Zeytinyağı', qty: 3, cost: 250 },
    { id: 'batch-2', name: 'İkinci alım', category: 'Zeytinyağı', qty: 5, cost: 280 }
  ];
  const movements = [];
  assert.equal(Logic.applyFifoStockDelta(stock, 'Zeytinyağı', 4, -1, movements), true);
  assert.equal(stock[0].qty, 0);
  assert.equal(stock[1].qty, 4);
  assert.deepEqual(movements.map((x) => [x.stockId, x.qty, x.cost]), [
    ['batch-1', 3, 250], ['batch-2', 1, 280]
  ]);
});

test('yetersiz stokta FIFO hareketi hiçbir partiyi değiştirmez', () => {
  const stock = [{ id: 'b1', name: 'Parti', category: 'Ceviz', qty: 2, cost: 100 }];
  const before = structuredClone(stock);
  assert.equal(Logic.applyFifoStockDelta(stock, 'Ceviz', 2.5, -1, []), false);
  assert.deepEqual(stock, before);
});

test('kısmi ödeme geçmişi yeni iki durumlu ödeme sistemine çevrilir', () => {
  assert.equal(Logic.normalizePayment('Kısmen Ödendi', 1000, 1000), 'Ödendi');
  assert.equal(Logic.normalizePayment('Kısmen Ödendi', 1000, 350), 'Ödenmedi');
  assert.equal(Logic.normalizePayment('Ödenmedi', 1000, 1000), 'Ödenmedi');
});


test('ISO hafta hesabı yıl geçişlerini doğru ele alır', () => {
  assert.equal(Logic.getISOWeekKey('2026-12-14'), '2026-W51');
  assert.equal(Logic.getISOWeekKey('2021-01-01'), '2020-W53');
  assert.equal(Logic.addISOWeeks('2020-W53', 1), '2021-W01');
  assert.equal(Logic.addISOWeeks('2026-W51', 1), '2026-W52');
});

test('eski kısmi tahsilat tutarı geçmiş raporlarda korunur', () => {
  assert.equal(Logic.getOrderCollected({ payment: 'Ödenmedi', saleTotal: 1000, legacyPartialCollectedAmount: 350 }), 350);
  assert.equal(Logic.getOrderCollected({ payment: 'Ödendi', saleTotal: 1000, legacyPartialCollectedAmount: 350 }), 1000);
  assert.equal(Logic.getOrderCollected({ payment: 'Ödenmedi', saleTotal: 1000 }), 0);
});

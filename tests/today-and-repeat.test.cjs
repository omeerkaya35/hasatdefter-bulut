'use strict';
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

// Uygulama düzeneği runtime-smoke testindekiyle aynıdır; testleri iki kez çalıştırmamak için yalnız düzenek alınır.
const smoke = fs.readFileSync(path.join(__dirname, 'runtime-smoke.test.cjs'), 'utf8');
const createHarness = new Function('require', '__dirname', smoke.slice(0, smoke.indexOf("\ntest('")) + '\nreturn createHarness;')(require, __dirname);

const NOW = new Date('2026-12-23T09:00:00Z');
const order = (id, date, qty, price, extra = {}) => ({
  id, customer: 'Ali', product: 'Zeytinyağı', delivery: 'Teslim Edildi', stockDeducted: true, orderDate: date, deliveryDate: date, saleTotal: qty * price,
  payment: 'Ödenmedi', collectedAmount: 0, lines: [{ product: 'Zeytinyağı', productId: 'prd_oil', qty, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: qty / 5, unitPrice: price }], ...extra
});
const waiting = { delivery: 'Teslim Edilmedi', awaitingDelivery: true, stockDeducted: false, deliveryDate: '' };
const seed = extra => ({
  schemaVersion: 12, procurements: [], customers: [{ id: 'c1', name: 'Ali' }, { id: 'c2', name: 'Veli' }], minStockThreshold: 25, pkgAlertThreshold: 5,
  stock: [{ id: 'b1', name: 'Yağ', category: 'Zeytinyağı', productId: 'prd_oil', qty: 100, cost: 200 }], pkgStock: { '5L Teneke': 40 }, pkgCosts: { '5L Teneke': 145 },
  orders: [order('eski', '2026-11-01', 5, 380), order('g1', '2026-12-10', 10, 390, { orderGroupId: 'g1' }), order('g2', '2026-12-10', 5, 390, { orderGroupId: 'g1', ...waiting })], ...extra
});
const choose = (h, name) => { h.el('orderCustomer').value = name; h.el('orderCustomer').handlers.change({ target: h.el('orderCustomer') }); };
const hidden = (h, id) => h.el(id).classList.contains('hidden');

test('son siparişi tekrarla: parçalı teslimat birleşir, kaydedilen sipariş aynı miktar ve fiyattadır', () => {
  const h = createHarness(seed({ customers: [{ id: 'c1', name: 'Ali' }] }), NOW);
  choose(h, 'Ali');
  assert.equal(hidden(h, 'orderRepeat'), false);
  assert.match(h.el('orderRepeatText').textContent, /10\.12\.2026: Zeytinyağı 15 L/);
  h.el('orderRepeatBtn').handlers.click();
  h.el('orderDate').value = '2026-12-23';
  h.el('orderForm').handlers.submit({ preventDefault() {} });
  const added = h.getState().orders.find(o => o.orderDate === '2026-12-23');
  assert.equal(added.saleTotal, 15 * 390);
  assert.equal(added.lines[0].qty, 15);
  assert.equal(h.getState().orders.length, 4, 'eski siparişler değişmez');
  assert.equal(h.getState().pkgStock['5L Teneke'], 37);
});

test('siparişi olmayan müşteride tekrar düğmesi çıkmaz', () => {
  const h = createHarness(seed(), NOW);
  choose(h, 'Veli');
  assert.equal(hidden(h, 'orderRepeat'), true);
});

test('Bugün: bekleyen teslimat, alacak ve azalan stok gösterilir', () => {
  const h = createHarness(seed({ stock: [{ id: 'b1', name: '<b>Yağ</b>', category: 'Zeytinyağı', productId: 'prd_oil', qty: 20, cost: 200 }] }), NOW);
  assert.equal(h.el('todayDeliveryCount').textContent, '1');
  assert.match(h.el('todayDeliveries').innerHTML, /Zeytinyağı 5 L/);
  assert.equal(h.el('todayReceivable').textContent, '₺5.800,00', 'bekleyen teslimat alacak sayılmaz');
  assert.match(h.el('todayStock').innerHTML, /&lt;b&gt;Yağ/);
});

test('yedek hatırlatması: 30 günü geçince çıkar, yedek alınınca kaybolur, iş kaydına yazılmaz', () => {
  const h = createHarness(seed(), NOW);
  assert.equal(hidden(h, 'todayBackup'), false);
  const before = JSON.stringify(h.getState());
  h.el('todayBackupBtn').handlers.click();
  assert.equal(hidden(h, 'todayBackup'), true);
  assert.equal(h.getStorageItem('hasatdefter_last_backup'), '2026-12-23');
  assert.equal(JSON.stringify(h.getState()), before);
  assert.equal(hidden(createHarness(seed({ orders: [] }), NOW), 'todayBackup'), true);
});

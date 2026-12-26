'use strict';
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const Logic = require('../app-logic.js');
const Catalog = require('../product-catalog.js');
global.HasatLogic = Logic;
const Analytics = require('../analytics-engine.js');

// Uygulama düzeneği runtime-smoke testindekiyle aynıdır; testleri iki kez çalıştırmamak için yalnız düzenek alınır.
const smoke = fs.readFileSync(path.join(__dirname, 'runtime-smoke.test.cjs'), 'utf8');
const createHarness = new Function('require', '__dirname', smoke.slice(0, smoke.indexOf("\ntest('")) + '\nreturn createHarness;')(require, __dirname);

const seed = extra => ({
  schemaVersion: 12, orders: [], procurements: [], customers: [{ id: 'c1', name: 'Ali' }],
  stock: [{ id: 'b1', name: 'Yağ', category: 'Zeytinyağı', productId: 'prd_oil', qty: 100, cost: 200 }],
  pkgStock: { '5L Teneke': 10, '1L Cam Şişe': 20 }, pkgCosts: { '5L Teneke': 145 }, ...extra
});
const click = (h, dataset) => h.el('orderTableBody').handlers.click({ target: { closest: () => ({ dataset }) } });
const line = (h, field, value) => h.el('orderLinesContainer').handlers.input({ target: { value, dataset: { lineIdx: '0', lineField: field } } });
function createPartial(h, { qty = '10', now = '5', payment = 'Ödenmedi', collected = '0' } = {}) {
  h.el('orderCustomer').value = 'Ali';
  h.el('orderDate').value = '2026-12-14';
  line(h, 'qty', qty);
  h.el('orderDeliveryMode').value = 'partial';
  line(h, 'deliverNow', now);
  h.el('orderPayment').value = payment;
  h.el('orderCollectedAmount').value = collected;
  h.el('orderForm').handlers.submit({ preventDefault() {} });
  return h.getState();
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0011, `${a} ≠ ${b}`);

test('kısmi teslimat: yalnız teslim edilen stoktan düşer, tutarlar ve tahsilat bölünür', () => {
  const h = createHarness(seed());
  const s = createPartial(h, { payment: 'Kısmen Ödendi', collected: '2500' });
  assert.equal(s.orders.length, 2);
  const [done, rest] = s.orders;
  assert.equal(done.delivery, 'Teslim Edildi');
  assert.equal(rest.delivery, 'Teslim Edilmedi');
  assert.equal(done.orderGroupId, rest.orderGroupId);
  assert.equal(done.saleTotal + rest.saleTotal, 4000);
  assert.equal(done.collectedAmount, 2000);
  assert.equal(done.payment, 'Ödendi');
  assert.equal(rest.collectedAmount, 500);
  near(s.stock[0].qty, 100 - 5 * 0.91);
  assert.equal(s.pkgStock['5L Teneke'], 9);
  assert.equal(rest.stockDeducted, false);
  assert.equal('deliverNow' in done.lines[0], false);
  const f = Logic.calculateSalesFinancials(s.orders);
  assert.equal(f.revenue, 2000);
  assert.equal(f.undeliveredValue, 2000);
  assert.equal(f.advanceCollected, 500);
  assert.equal(f.costDataComplete, true);
  assert.match(h.el('orderTableBody').innerHTML, /5 \/ 10 L/);
  assert.match(h.el('kpiRevenue').textContent, /2\.000,00/);
  assert.equal(h.el('orderViewCount').textContent, '1 sipariş gösteriliyor.');
});

test('kalan teslimat parça parça tamamlanır; toplamlar ve FIFO tutarlı kalır', () => {
  const h = createHarness(seed());
  let s = createPartial(h, { qty: '15', now: '5' });
  let rest = s.orders.find(o => o.delivery === 'Teslim Edilmedi');
  h.setPromptResponses(['5', '2026-12-16']);
  click(h, { deliverOrder: rest.id });
  s = h.getState();
  assert.equal(s.orders.length, 3);
  assert.equal(new Set(s.orders.map(o => o.id)).size, 3);
  rest = s.orders.find(o => o.delivery === 'Teslim Edilmedi');
  h.setPromptResponses(['5', '2026-12-18']);
  click(h, { deliverOrder: rest.id });
  s = h.getState();
  assert.ok(s.orders.every(o => o.delivery === 'Teslim Edildi' && o.stockDeducted));
  assert.equal(s.orders.reduce((a, o) => a + o.saleTotal, 0), 6000);
  near(s.stock[0].qty, 100 - 15 * 0.91);
  assert.equal(s.pkgStock['5L Teneke'], 7);
  // Bir teslimat geri alınınca stok, ambalaj ve ciro geri döner.
  click(h, { undoDelivery: s.orders[0].id });
  s = h.getState();
  near(s.stock[0].qty, 100 - 10 * 0.91);
  assert.equal(s.pkgStock['5L Teneke'], 8);
  assert.equal(Logic.calculateSalesFinancials(s.orders).revenue, 4000);
});

test('geçersiz teslim miktarı ve yetersiz stok hiçbir kaydı değiştirmez', () => {
  const h = createHarness(seed());
  for (const now of ['0', '11', '-1', '2.5', '10']) assert.equal(createPartial(h, { now }).orders.length, 0, now);
  const s = createPartial(h, { now: '5' });
  const rest = s.orders.find(o => o.delivery === 'Teslim Edilmedi');
  for (const qty of ['6', '0', '']) { h.setPromptResponses([qty, '2026-12-16']); click(h, { deliverOrder: rest.id }); }
  assert.deepEqual(h.getState(), s);
  const low = createHarness(seed({ pkgStock: { '5L Teneke': 0 } }));
  assert.equal(createPartial(low).orders.length, 0);
  near(low.getState().stock[0].qty, 100);
});

test('teslim edilmemiş sipariş stok düşmez, ciroya girmez; sonraki sipariş onunla birleşmez', () => {
  const h = createHarness(seed());
  h.el('orderCustomer').value = 'Ali';
  h.el('orderDate').value = '2026-12-14';
  h.el('orderDeliveryMode').value = 'none';
  h.el('orderForm').handlers.submit({ preventDefault() {} });
  let s = h.getState();
  assert.equal(s.orders[0].delivery, 'Teslim Edilmedi');
  assert.equal(s.stock[0].qty, 100);
  assert.equal(h.el('orderDeliveryMode').value, 'full');
  createPartial(h);
  h.el('orderCustomer').value = 'Ali';
  h.el('orderDate').value = '2026-12-14';
  h.el('orderForm').handlers.submit({ preventDefault() {} });
  s = h.getState();
  assert.equal(s.orders.length, 4);
  assert.equal(s.orders.find(o => !o.orderGroupId && o.delivery === 'Teslim Edildi').qty, 5);
});

test('tahsilat geçmişi: önce teslim edilen kısım kapanır, fazla tutar reddedilir', () => {
  const h = createHarness(seed());
  let s = createPartial(h);
  h.setPromptResponses(['2500', '2026-12-20', 'Havale']);
  click(h, { addPayment: s.orders[0].id });
  s = h.getState();
  assert.deepEqual(s.orders.map(o => [o.collectedAmount, o.payment]), [[2000, 'Ödendi'], [500, 'Kısmen Ödendi']]);
  assert.deepEqual(s.orders[0].payments.map(p => [p.date, p.amount, p.note]), [['2026-12-20', 2000, 'Havale']]);
  h.setPromptResponses(['1500.01', '2026-12-21', '']);
  click(h, { addPayment: s.orders[0].id });
  assert.deepEqual(h.getState(), s);
});

test('eski tahsilat korunur; yeni tahsilat ve düzeltme geçmişe eklenir', () => {
  const order = { id: 'x', saleTotal: 1000, payment: 'Kısmen Ödendi', collectedAmount: 300 };
  assert.deepEqual(Logic.getOrderPayments(order).map(p => [p.date, p.amount, p.note]), [['', 300, 'Önceki tahsilat']]);
  Logic.setOrderCollected(order, 1000, { date: '2026-12-20' });
  assert.equal(order.payment, 'Ödendi');
  assert.deepEqual(order.payments.map(p => p.amount), [300, 700]);
  Logic.setOrderCollected(order, 400, { date: '2026-12-21' });
  assert.deepEqual(order.payments.map(p => p.amount), [300, 700, -600]);
  assert.equal(order.payment, 'Kısmen Ödendi');
  // Eski sürüm yalnızca toplamı değiştirirse geçmiş yine toplamla uyuşur.
  order.collectedAmount = 450;
  assert.equal(Logic.getOrderPayments(order).reduce((a, p) => a + p.amount, 0), 450);
});

test('bölme işlemi kuruş, çok kalem ve düzeltilmiş tahsilatta toplamı korur', () => {
  const order = { id: 'x', saleTotal: 1000.01, shippingCost: 90, payment: 'Kısmen Ödendi', collectedAmount: 700,
    payments: [{ id: 'a', date: '2026-12-01', amount: 900 }, { id: 'b', date: '2026-12-02', amount: -200 }],
    lines: [{ product: 'Zeytinyağı', qty: 3, qtyUnit: 'L', unitPrice: 111.11 }, { product: 'Ceviz', qty: 7, qtyUnit: 'kg', unitPrice: 95.24 }] };
  const before = structuredClone(order);
  const { delivered, remaining } = Logic.splitOrderForDelivery(order, [1, 0], { remainingId: 'y' });
  assert.deepEqual(order, before);
  near(delivered.saleTotal + remaining.saleTotal, 1000.01);
  near(delivered.collectedAmount + remaining.collectedAmount, 700);
  assert.equal(delivered.lines.length, 1);
  assert.deepEqual(remaining.lines.map(l => l.qty), [2, 7]);
  assert.deepEqual([delivered.shippingCost, remaining.shippingCost], [90, 0]);
  for (const part of [delivered, remaining]) near(Logic.getOrderPayments(part).reduce((a, p) => a + p.amount, 0), part.collectedAmount);
});

test('1L cam şişe: kapasite, 0 maliyet/stok ve özel ambalaj listesine bir kez ekleme', () => {
  assert.equal(Logic.getPackageCount('Zeytinyağı', 6, '1L Cam Şişe'), 6);
  const plain = createHarness({ schemaVersion: 12, orders: [], stock: [], customers: [{ id: 'c', name: 'A' }] });
  assert.match(plain.el('orderLinesContainer').innerHTML, /1L Cam Şişe/);
  const grid = plain.el('pkgCostGrid').innerHTML;
  assert.match(grid, /data-pkg-cost="1L Cam Şişe" value="0"/);
  assert.match(grid, /data-pkg-stock="1L Cam Şişe" value="0"/);
  const own = [{ ...Catalog.LEGACY_PRODUCTS[0], packages: [{ id: 'p5', name: '5L Teneke', capacity: 5, unit: 'L', cost: 145 }] }];
  const h = createHarness(seed({ productCatalog: own }));
  assert.match(h.el('orderLinesContainer').innerHTML, /1L Cam Şişe/);
  const removed = createHarness(seed({ productCatalog: own, glassLitrePackageAdded: true }));
  assert.doesNotMatch(removed.el('orderLinesContainer').innerHTML, /1L Cam Şişe/);
  // Kullanıcının girdiği stok ve maliyet varsayılanla ezilmez.
  assert.match(createHarness(seed()).el('pkgCostGrid').innerHTML, /data-pkg-stock="1L Cam Şişe" value="20"/);
});

test('iade bidonu uyarısı listede görünür, çözümlenemeyen eski kayıt listeyi bozmaz', () => {
  const order = { id: 'r1', customer: 'Ali', delivery: 'Teslim Edildi', stockDeducted: true, saleTotal: 100, orderDate: '2026-12-10',
    lines: [{ product: 'Zeytinyağı', productId: 'prd_oil', qty: 80, qtyUnit: 'L', pkg: '80L İade Bidon', pkgCount: 1, unitPrice: 1 }] };
  const broken = { ...order, id: 'r2', customer: 'Veli', lines: [{ product: 'Silinmiş Ürün', qty: 1, pkg: 'Kasa', packageReturnableSnapshot: true }] };
  const h = createHarness(seed({ orders: [order, broken], returnableContainerAssets: [{ id: 'a', package: '80L İade Bidon', status: 'with_customer', currentOrderId: 'r1' }] }));
  assert.match(h.el('orderTableBody').innerHTML, /İade bidonu müşteride: 1 adet/);
  assert.match(h.el('orderTableBody').innerHTML, /Veli/);
});

test('analiz: bekleyen teslimat ciroya girmez ve ayrı yanıtlanır', () => {
  const h = createHarness(seed());
  const s = createPartial(h, { payment: 'Kısmen Ödendi', collected: '2500' });
  const d = Analytics.compute(s);
  assert.deepEqual([d.revenue, d.pendingValue, d.advanceCollected], [2000, 2000, 500]);
  const a = Analytics.answer('Teslim bekleyen siparişlerim hangileri?', s);
  assert.equal(a.intent, 'pending_deliveries');
  assert.match(a.value, /2\.000/);
});

test('1L cam şişe maliyeti sonradan girilince yalnız eksik satırlar tamamlanır ve net kâr açılır', () => {
  const done = (id, pkg, snapshot) => ({ id, customer: 'Ali', delivery: 'Teslim Edildi', stockDeducted: true, saleTotal: 800, orderDate: '2026-12-10', pkgCost: snapshot,
    lines: [{ product: 'Zeytinyağı', productId: 'prd_oil', qty: 2, qtyUnit: 'L', pkg, pkgCount: 2, unitPrice: 400, pkgCostSnapshot: snapshot, saleToStockFactorSnapshot: 0.91 }],
    stockMovements: [{ stockId: 'b1', productId: 'prd_oil', product: 'Zeytinyağı', qty: 1.82, cost: 200 }] });
  const h = createHarness(seed({ orders: [done('a', '1L Cam Şişe', 0), done('b', '1L Cam Şişe', 60), done('c', '1L PET Şişe', 0)] }));
  const target = { value: '45', dataset: { pkgCost: '1L Cam Şişe' } };
  h.el('pkgCostGrid').handlers.input({ target });
  h.el('pkgCostGrid').handlers.change({ target });
  const s = h.getState();
  assert.deepEqual(s.orders.map(o => o.pkgCost), [90, 60, 0]);
  assert.equal(Logic.calculateSalesFinancials(s.orders.slice(0, 2)).costDataComplete, true);
});

test('haftalık rapor önizlemesi sipariş ve tahsilat değişince hemen yenilenir', () => {
  const h = createHarness(seed(), new Date('2026-12-16T09:00:00Z'));
  const preview = () => h.el('weekReceiptPreview').textContent;
  assert.match(preview(), /Teslim edilen sipariş: 0/);
  createPartial(h);
  assert.match(preview(), /Teslim edilen sipariş: 1/);
  assert.match(preview(), /Ciro: ₺2\.000,00 \| Bu siparişlerden tahsil edilen: ₺0,00/);
  const id = h.getState().orders.find(o => o.delivery === 'Teslim Edildi').id;
  h.el('orderTableBody').handlers.change({ target: { value: '750', dataset: { orderCollected: id }, closest: () => null, matches: () => true } });
  assert.match(preview(), /tahsil edilen: ₺750,00 \| Kalan: ₺1\.250,00/);
});

const edit = (h, id) => h.el('orderTableBody').handlers.click({ target: { dataset: { editOrder: id }, closest() { return this; } } });
const submit = h => h.el('orderForm').handlers.submit({ preventDefault() {} });
const gifted = (extra = {}) => ({ id: 'g1', customer: 'Ali', delivery: 'Teslim Edildi', stockDeducted: true, saleTotal: 2000, orderDate: '2026-12-10', deliveryDate: '2026-12-12',
  mergeWindowStart: '2026-12-10', mergeWindowEnd: '2026-12-10', payment: 'Ödenmedi', pkgCost: 290,
  lines: [400, 0].map(unitPrice => ({ product: 'Zeytinyağı', productId: 'prd_oil', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: 1, unitPrice, listUnitPriceSnapshot: 400, discountPct: unitPrice ? 0 : 99, pkgCostSnapshot: 145, saleToStockFactorSnapshot: 0.91 })),
  stockMovements: [{ stockId: 'b1', productId: 'prd_oil', product: 'Zeytinyağı', category: 'Zeytinyağı', qty: 9.1, cost: 200 }], ...extra });

test('0 TL hediye kalemi düzenlemede ücretli olmaz, miktarı değişse de 0 TL kalır', () => {
  const h = createHarness(seed({ orders: [gifted()] }));
  edit(h, 'g1');
  h.el('orderLinesContainer').handlers.input({ target: { value: '10', dataset: { lineIdx: '1', lineField: 'qty' } } });
  submit(h);
  const [saved] = h.getState().orders;
  assert.deepEqual(saved.lines.map(l => [l.qty, l.unitPrice]), [[5, 400], [10, 0]]);
  assert.equal(saved.saleTotal, 2000);
});

test('fiyatı hiç yazılmamış eski kalem, düzenlemede sipariş toplamını korur', () => {
  const old = gifted({ saleTotal: 1500 });
  old.lines = [{ product: 'Zeytinyağı', productId: 'prd_oil', qty: 5, qtyUnit: 'L', pkg: '5L Teneke' }];
  const h = createHarness(seed({ orders: [old] }));
  edit(h, 'g1');
  submit(h);
  assert.equal(h.getState().orders[0].saleTotal, 1500);
});

test('sipariş tarihi düzenlenebilir; teslim tarihi değişmez, parçalı teslimatın kayıtları aynı tarihi taşır', () => {
  const h = createHarness(seed({ orders: [gifted()] }));
  edit(h, 'g1');
  h.el('orderDate').value = '2026-12-05';
  submit(h);
  const [saved] = h.getState().orders;
  assert.deepEqual([saved.orderDate, saved.deliveryDate, saved.mergeWindowStart, saved.mergeWindowEnd], ['2026-12-05', '2026-12-12', '2026-12-05', '2026-12-05']);

  const split = createHarness(seed());
  const rest = createPartial(split).orders[1];
  edit(split, rest.id);
  split.el('orderDate').value = '2026-12-09';
  submit(split);
  assert.deepEqual(split.getState().orders.map(o => o.orderDate), ['2026-12-09', '2026-12-09']);
});

test('miktar yazılınca satır yeniden çizilmez; geçilen alan ve yazılan fiyat korunur', () => {
  const h = createHarness(seed()), box = h.el('orderLinesContainer'), change = (field, value) => box.handlers.change({ target: { value, dataset: { lineIdx: '0', lineField: field } } });
  const drawn = box.innerHTML;
  for (const [field, value] of [['qty', '10'], ['unitPrice', '390'], ['discountPct', '5']]) {
    line(h, field, value);
    box.innerHTML = 'ekrandaki satır';
    change(field, value);
    assert.equal(box.innerHTML, 'ekrandaki satır', field + ' değişince satır yeniden çizilmemeli');
  }
  assert.match(drawn, /data-line-field="unitPrice"/);
});

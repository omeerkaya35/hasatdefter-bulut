'use strict';
// Defter işlemleri ekran, depo ve sayfa düzeneği olmadan denenir.
const test = require('node:test');
const assert = require('node:assert/strict');
const Ledger = require('../ledger.js');
const Catalog = require('../product-catalog.js');

const NOW = new Date('2026-12-20T10:00:00');
const book = extra => ({
  schemaVersion: 12, oilKgPerLiter: 0.91, productCatalog: Catalog.seedCatalog([], { oilKgPerLiter: 0.91, listPrices: {} }),
  listPrices: { 'Zeytinyağı': 400 }, orders: [], returnableContainerAssets: [],
  stock: [{ id: 'b1', name: 'Yağ', category: 'Zeytinyağı', productId: 'prd_oil', qty: 100, cost: 200 }],
  pkgStock: { '5L Teneke': 10 }, pkgCosts: { '5L Teneke': 145 }, ...extra
});
const oil = extra => ({ product: 'Zeytinyağı', productId: 'prd_oil', qty: 5, pkg: '5L Teneke', unitPrice: 400, ...extra });
const request = extra => ({ customer: 'Ali', note: '', lines: [oil()], deliveryMode: 'full', payment: 'Ödenmedi', partialCollected: '0', shippingCost: '0',
  typedOrderDate: '2026-12-20', deliveryDate: '', promisedDate: '', editingOrderId: null, now: NOW, ...extra });
// Dondurulmuş kayıt: işlem verilen kayda dokunursa hata verir.
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const place = (state, extra) => Ledger.placeOrder(freeze(state), request(extra));
const placed = (state, extra) => { const result = place(state, extra); assert.equal(result.ok, true, result.message); return result; };

test('yeni sipariş yeni bir kayıt döndürür; verilen kayda dokunmaz', () => {
  const before = book(), result = placed(before);
  assert.equal(before.orders.length, 0);
  assert.equal(result.outcome, 'new');
  assert.equal(result.state.orders[0], result.order);
  assert.equal(result.order.saleTotal, 2000);
  assert.equal(result.order.pkgCost, 145);
  assert.equal(result.order.collectedAmount, 0);
  assert.equal(result.order.deliveryDate, '2026-12-20');
  assert.equal(result.state.stock[0].qty, 95.45);
  assert.equal(result.state.pkgStock['5L Teneke'], 9);
});

test('eksik veya geçersiz bilgi gerekçesiyle reddedilir', () => {
  const cases = [
    [{ customer: '  ' }, /müşteri seçin/], [{ lines: [] }, /En az bir sipariş kalemi/], [{ shippingCost: '-1' }, /Nakliye gideri/],
    [{ lines: [oil({ qty: 0 })] }, /miktar adımı/], [{ lines: [oil({ unitPrice: '' })] }, /Birim satış fiyatı/],
    [{ lines: [oil({ product: 'Bilinmeyen', productId: null })] }, /miktar adımı/],
    [{ deliveryMode: 'none', promisedDate: '2026-12-01' }, /Söz verilen teslim tarihi/],
    [{ deliveryMode: 'partial' }, /En az bir ürün için teslim edilen/],
    [{ deliveryMode: 'partial', lines: [oil({ deliverNow: 5 })] }, /Tamamı teslim edildi/],
    [{ lines: [oil({ qty: 500 })] }, /Zeytinyağı stoğu yetersiz/], [{ lines: [oil({ qty: 55 })] }, /ambalaj stoğu yetersiz \(10 \/ 11\)/]
  ];
  for (const [extra, message] of cases) {
    const result = place(book(), extra);
    assert.equal(result.ok, false);
    assert.match(result.message, message);
    assert.equal(result.state, undefined);
  }
});

test('kısmi ödeme tutarı satış toplamından küçük olmalıdır; ekrana hangi alan olduğu söylenir', () => {
  for (const partialCollected of ['0', '', '2000']) {
    const result = place(book(), { payment: 'Kısmen Ödendi', partialCollected });
    assert.equal(result.ok, false);
    assert.equal(result.field, 'collected');
  }
  assert.equal(place(book(), { payment: 'Kısmen Ödendi', partialCollected: '5000' }).ok, false);
  const ok = placed(book(), { payment: 'Kısmen Ödendi', partialCollected: '750' });
  assert.equal(ok.order.payment, 'Kısmen Ödendi');
  assert.deepEqual(ok.order.payments.map(row => [row.date, row.amount]), [['2026-12-20', 750]]);
});

test('yakın tarihli sipariş varsa önce sorulur; yanıta göre birleşir veya ayrı kaydedilir', () => {
  const first = placed(book(), { payment: 'Ödendi', typedOrderDate: '2026-12-19' });
  const asked = place(first.state, {});
  assert.equal(asked.ok, false);
  assert.equal(asked.message, '');
  assert.deepEqual([asked.ask.order.id, asked.ask.sameDay], [first.order.id, false]);

  const merged = placed(first.state, { mergeAnswer: { id: first.order.id, merge: true }, note: 'ek' });
  assert.equal(merged.outcome, 'merged');
  assert.equal(merged.state.orders.length, 1);
  assert.equal(merged.order.id, first.order.id);
  assert.equal(merged.order.lines.length, 2);
  assert.deepEqual([merged.order.saleTotal, merged.order.collectedAmount, merged.order.payment], [4000, 2000, 'Kısmen Ödendi']);
  assert.deepEqual([merged.order.orderDate, merged.order.mergeWindowStart, merged.order.mergeWindowEnd], ['2026-12-19', '2026-12-19', '2026-12-20']);
  assert.equal(merged.state.stock[0].qty, 90.9);

  const apart = placed(first.state, { mergeAnswer: { id: first.order.id, merge: false } });
  assert.equal(apart.state.orders.length, 2);
  assert.equal(place(first.state, { mergeAnswer: { id: 'başka', merge: true } }).ask.order.id, first.order.id);
});

test('iki günden eski, parçalı, bekleyen ve bayi siparişi birleştirme için önerilmez', () => {
  const first = placed(book()).state, change = extra => ({ ...structuredClone(first), orders: [{ ...structuredClone(first.orders[0]), ...extra }] });
  for (const extra of [{ orderDate: '2026-12-18' }, { orderGroupId: 'g' }, { delivery: 'Teslim Edilmedi' }, { stockDeducted: false }, { dealerSale: true, dealerName: 'Ali' }, { customer: 'Veli' }]) {
    assert.equal(place(change(extra)).ask, undefined, JSON.stringify(extra));
  }
  assert.ok(place(change({ dealerSale: true, dealerName: 'Ali' }), { dealerMeta: { dealerSale: true, dealerName: 'Ali' } }).ask);
});

test('düzeltme eski stok hareketini geri alır, yeni miktarı bir kez düşer', () => {
  const first = placed(book(), { payment: 'Ödendi' });
  const source = first.order.lines[0];
  const edited = placed(first.state, { editingOrderId: first.order.id, lines: [{ ...source, sourceIndex: 0, qty: 10 }], payment: 'Kısmen Ödendi', partialCollected: '500', typedOrderDate: '2026-12-10' });
  assert.equal(edited.outcome, 'edited');
  assert.equal(edited.order.id, first.order.id);
  assert.equal(edited.state.stock[0].qty, 90.9);
  assert.equal(edited.state.pkgStock['5L Teneke'], 8);
  assert.deepEqual([edited.order.saleTotal, edited.order.collectedAmount, edited.order.orderDate, edited.order.mergeWindowEnd], [4000, 500, '2026-12-10', '2026-12-10']);
  assert.equal('sourceIndex' in edited.order.lines[0], false);
});

test('düzeltmede değişmeyen kalem satış günündeki ambalaj maliyetini korur, değişen kalem bugünküyü alır', () => {
  const first = placed(book()), state = { ...structuredClone(first.state), pkgCosts: { '5L Teneke': 200 } }, line = { ...first.order.lines[0], sourceIndex: 0 };
  assert.equal(placed(state, { editingOrderId: first.order.id, lines: [line] }).order.pkgCost, 145);
  assert.equal(placed(state, { editingOrderId: first.order.id, lines: [{ ...line, qty: 10 }] }).order.pkgCost, 400);
  // Satır maliyeti yazılmamış eski siparişte kayıtlı toplam aynen kalır.
  const old = structuredClone(state);
  old.orders[0].pkgCost = 99;
  delete old.orders[0].lines[0].pkgCostSnapshot;
  const { pkgCostSnapshot, ...bare } = line;
  assert.equal(placed(old, { editingOrderId: first.order.id, lines: [bare] }).order.pkgCost, 99);
});

test('kısmi teslimat iki bağlı kayıt olur; tarih düzeltmesi ikisine de yazılır', () => {
  const split = placed(book(), { deliveryMode: 'partial', lines: [oil({ qty: 10, deliverNow: 5 })], payment: 'Kısmen Ödendi', partialCollected: '2500' });
  assert.equal(split.state.orders.length, 2);
  assert.equal(split.order.orderGroupId, split.remaining.orderGroupId);
  assert.deepEqual([split.order.collectedAmount, split.remaining.collectedAmount], [2000, 500]);
  assert.equal(split.state.stock[0].qty, 95.45);
  assert.equal('deliverNow' in split.order.lines[0], false);
  const moved = placed(split.state, { editingOrderId: split.order.id, lines: [{ ...split.order.lines[0], sourceIndex: 0 }], payment: 'Ödendi', typedOrderDate: '2026-12-12' });
  assert.deepEqual(moved.state.orders.map(order => order.orderDate), ['2026-12-12', '2026-12-12']);
});

test('bekleyen sipariş stoktan düşmez', () => {
  const result = placed(book(), { deliveryMode: 'none', promisedDate: '2026-12-25' });
  assert.deepEqual([result.order.delivery, result.order.awaitingDelivery, result.order.promisedDate, result.order.deliveryDate], ['Teslim Edilmedi', true, '2026-12-25', '']);
  assert.equal(result.state.stock[0].qty, 100);
});

test('iade bidonu müşteriye verilir; bidon dönmeden sipariş düzeltilemez, bidon yoksa satış yazılmaz', () => {
  const line = oil({ qty: 80, pkg: '80L İade Bidon' }), drum = { id: 'd1', package: '80L İade Bidon', status: 'available' };
  const packageId = Ledger.returnableContainerRequirements(book(), { id: 'o', lines: [line] })[0].packageId;
  if (packageId) Object.assign(drum, { productId: 'prd_oil', packageId });
  const sold = placed(book({ returnableContainerAssets: [drum] }), { lines: [line] });
  assert.equal(sold.state.returnableContainerAssets[0].currentOrderId, sold.order.id);
  assert.equal(sold.state.pkgStock['5L Teneke'], 10);
  assert.match(place(sold.state, { editingOrderId: sold.order.id, lines: [{ ...sold.order.lines[0], sourceIndex: 0 }] }).message, /stok hareketi geri alınamadı/);
  assert.match(place(book(), { lines: [line] }).message, /mevcut işletme varlığında yetersiz/);
});

test('stok hareketi yarıda kalırsa ne stok ne sipariş değişir', () => {
  const state = book(), order = { id: 'o1', lines: [oil({ qty: 5 }), oil({ product: 'Ceviz', productId: 'prd_walnut', pkg: '', qty: 3 })] };
  const before = structuredClone({ state, order }), result = Ledger.applyOrderStockDelta(state, order, -1);
  assert.equal(result.ok, false);
  assert.match(result.message, /Ceviz stoğu yetersiz/);
  assert.deepEqual({ state, order: { ...order } }, { ...before, order: { ...before.order, stockDeducted: undefined } });
});

test('teslimi geri almak ürünü çıktığı partiye ve ambalajı stoğa döndürür; ikinci kez uygulanmaz', () => {
  const { state, order } = placed(book({ stock: [{ id: 'a', category: 'Zeytinyağı', productId: 'prd_oil', qty: 2, cost: 100 }, { id: 'b', category: 'Zeytinyağı', productId: 'prd_oil', qty: 50, cost: 300 }] }));
  assert.deepEqual(state.stock.map(item => item.qty), [0, 47.45]);
  assert.equal(Ledger.applyOrderStockDelta(state, order, 1).ok, true);
  assert.equal(Ledger.applyOrderStockDelta(state, order, 1).ok, true);
  assert.deepEqual(state.stock.map(item => item.qty), [2, 50]);
  assert.equal(state.pkgStock['5L Teneke'], 10);
});

test('net kâr siparişin kendi parti maliyetinden hesaplanır', () => {
  const { state, order } = placed(book(), { shippingCost: '50' });
  state.stock[0].cost = 999;
  const { net, pkgCost, ship } = Ledger.computeOrderNetProfit(state, order);
  assert.deepEqual([Number(net.toFixed(2)), pkgCost, ship], [2000 - 4.55 * 200 - 145 - 50, 145, 50]);
});

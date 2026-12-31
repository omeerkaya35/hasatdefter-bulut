'use strict';
// Defter işlemleri ekran, depo ve sayfa düzeneği olmadan denenir.
const test = require('node:test');
const assert = require('node:assert/strict');
const Ledger = require('../ledger.js');
const Catalog = require('../product-catalog.js');
const Logic = require('../app-logic.js');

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

// Defterin ret ve yeni kayıt sözleşmesi bütün işlemlerde aynıdır; verilen kayıt dondurulmuştur.
const run = (name, state, ...args) => Ledger[name](freeze(state), ...args);
const ok = (name, state, ...args) => { const result = run(name, state, ...args); assert.equal(result.ok, true, result.message); return result.state; };
const no = (message, name, state, ...args) => { const result = run(name, state, ...args); assert.equal(result.ok, false); assert.match(result.message, message); assert.equal(result.state, undefined); };
const answers = values => (key, fallback) => key in values ? values[key] : fallback;
const amounts = state => [state.stock.reduce((sum, item) => sum + item.qty, 0), state.pkgStock['5L Teneke']].map(value => Number(value.toFixed(3)));

test('bekleyen sipariş parça parça teslim edilir; geri alınca ürün ve ambalaj döner', () => {
  const { state, order } = placed(book(), { deliveryMode: 'none', lines: [oil({ qty: 15 })] });
  no(/En az bir ürün/, 'deliverOrder', state, order.id, { quantities: [0], date: '2026-12-21' });
  no(/ile 15 arasında/, 'deliverOrder', state, order.id, { quantities: [20], date: '2026-12-21' });
  const partly = ok('deliverOrder', state, order.id, { quantities: [5], date: '2026-12-21', promisedDate: '2026-12-28' });
  assert.deepEqual(partly.orders.map(item => [item.delivery, item.lines[0].qty, item.saleTotal, item.promisedDate]), [['Teslim Edildi', 5, 2000, undefined], ['Teslim Edilmedi', 10, 4000, '2026-12-28']]);
  assert.deepEqual(amounts(partly), [95.45, 9]);
  no(/^$/, 'deliverOrder', partly, order.id, { quantities: [5], date: '2026-12-21' });
  const back = ok('undoDelivery', partly, order.id);
  assert.deepEqual([amounts(back), back.orders[0].deliveryDate, back.orders[0].awaitingDelivery], [[100, 10], '', true]);
  no(/sipariş tarihinden önce/, 'setPromisedDate', back, order.id, '2026-12-01');
  assert.equal(ok('setPromisedDate', back, order.id, '').orders[0].promisedDate, undefined);
});

test('tahsilat önce teslim edilen kısma yazılır; kalanı aşan tutar reddedilir', () => {
  const { state, order } = placed(book(), { deliveryMode: 'partial', lines: [oil({ qty: 15, deliverNow: 5 })] });
  no(/6\.000,00 tutarını aşmamalıdır/, 'addOrderPayment', state, order.id, { amount: '6000.5', date: '2026-12-21' });
  const paid = ok('addOrderPayment', state, order.id, { amount: '2500', date: '2026-12-21', note: ' havale ' });
  assert.deepEqual(paid.orders.map(item => [item.payment, item.collectedAmount, item.payments[0].note]), [['Ödendi', 2000, 'havale'], ['Kısmen Ödendi', 500, 'havale']]);
  no(/önce Tahsil Edilen alanına/, 'setOrderPaymentStatus', paid, paid.orders[0].id, 'Kısmen Ödendi');
  assert.equal(ok('setOrderPaymentStatus', paid, paid.orders[1].id, 'Ödenmedi').orders[1].collectedAmount, 0);
  no(/sıfır ile sipariş toplamı/, 'setOrderCollectedTotal', paid, paid.orders[1].id, '4001');
  assert.equal(ok('setOrderCollectedTotal', paid, paid.orders[1].id, '4000').orders[1].payment, 'Ödendi');
});

test('iade: ürün stoğa döner veya fireye yazılır; geri alınca kayıt birebir eskisi olur', () => {
  const { state, order } = placed(book(), { lines: [oil({ qty: 10 })], payment: 'Ödendi', shippingCost: '40' });
  no(/iade miktarını girin/, 'returnItems', state, order.id, [0], { resellable: true, date: '2026-12-22' });
  no(/tam ambalaj/, 'returnItems', state, order.id, [3], { resellable: true, date: '2026-12-22' });
  const back = ok('returnItems', state, order.id, [5], { resellable: true, date: '2026-12-22', reason: 'fazla' });
  assert.deepEqual([amounts(back), back.orders[0].saleTotal, back.customerReturns[0].refund, back.wasteLogs || []], [[95.45, 9], 2000, 2000, []]);
  const waste = ok('returnItems', state, order.id, [10], { resellable: false, date: '2026-12-22' });
  assert.deepEqual([amounts(waste), waste.orders.length, waste.wasteLogs[0].costImpact, waste.operatingExpenses[0].amount], [amounts(state), 0, 9.1 * 200 + 290, 40]);
  for (const [after, extra] of [[back, { wasteLogs: [] }], [waste, { wasteLogs: [], operatingExpenses: [] }]]) {
    assert.deepEqual(ok('undoReturn', after, after.customerReturns[0].id), { ...state, ...extra, customerReturns: [] });
  }
  no(/sipariş iadeden sonra değişmiş/, 'undoReturn', { ...back, orders: [] }, back.customerReturns[0].id);
});

test('partisi bilinmeyen eski siparişin iadesi yalnız seçilen partiye döner', () => {
  const { state, order } = placed(book());
  const old = structuredClone(state); delete old.orders[0].stockMovements;
  const source = Ledger.returnSource(freeze(old), order.id);
  assert.deepEqual(source.untraced.map(item => item.batches.map(batch => batch.id)), [['b1']]);
  no(/./, 'returnItems', old, order.id, [5], { resellable: true, date: '2026-12-22' });
  assert.deepEqual(amounts(ok('returnItems', old, order.id, [5], { resellable: true, date: '2026-12-22', batches: new Map([['prd_oil', 'b1']]) })), [100, 10]);
});

test('müşterideki bidon geri alınmadan sipariş silinmez', () => {
  const drum = { id: 'd1', package: '80L İade Bidon', status: 'available', productId: 'prd_oil', packageId: null };
  const { state, order } = placed(book({ returnableContainerAssets: [drum] }), { lines: [oil({ qty: 80, pkg: '80L İade Bidon' })] });
  no(/80L iade bidonu hâlâ müşteride/, 'deleteOrder', state, order.id);
  no(/iade bidonu müşteride/, 'returnSource', state, order.id);
  const returned = ok('returnContainers', state, order.id, '2026-12-23');
  assert.deepEqual([returned.returnableContainerAssets[0].status, returned.returnableContainerAssets[0].lastCustomer], ['available', 'Ali']);
  no(/bulunamadı/, 'returnContainers', returned, order.id, '2026-12-23');
  const deleted = ok('deleteOrder', returned, order.id);
  assert.deepEqual([deleted.orders.length, amounts(deleted)], [0, [100, 10]]);
});

test('fire ürünü ve ambalajı düşer; düzeltme eskisini geri koyup yenisini düşer', () => {
  const waste = extra => ({ type: 'Fire', personName: 'Kişi', product: 'Zeytinyağı', package: '5L Teneke', packageCount: '2', qty: '10', now: NOW, ...extra });
  const state = ok('recordWaste', book(), waste());
  assert.deepEqual([amounts(state), state.wasteLogs[0].costImpact, state.wasteLogs[0].date], [[90.9, 8], 9.1 * 200 + 290, '2026-12-20']);
  for (const [extra, message] of [[{ personName: ' ' }, /İlgili kişi/], [{ qty: '0' }, /miktar adımını/], [{ packageCount: '11' }, /yetersiz \(10 \/ 11\)/], [{ qty: '500' }, /Yetersiz ürün stoğu/]]) no(message, 'recordWaste', book(), waste(extra));
  const id = state.wasteLogs[0].id, packages = Ledger.wasteEditPackages(state, state.wasteLogs[0], { id: 'prd_oil' }), pick = name => String(packages.indexOf(name) + 1);
  const fixed = ok('correctWaste', state, id, answers({ count: '1', type: '3' }));
  assert.deepEqual([amounts(fixed), fixed.wasteLogs[0].type, fixed.wasteLogs[0].qty], [[95.45, 9], 'Numune', 5]);
  const loose = ok('correctWaste', state, id, answers({ package: pick('Ambalajsız'), qty: '15' }));
  assert.deepEqual(amounts(loose), [86.35, 10]);
  no(/^$/, 'correctWaste', state, id, () => null);
  no(/yeterli stok yok/, 'correctWaste', state, id, answers({ package: pick('Ambalajsız'), qty: '900' }));
  no(/artık yok/, 'correctWaste', state, 'yok', answers({}));
});

const consignment = extra => ({ partner: 'Örnek Bayi', product: 'Zeytinyağı', package: '5L Teneke', packageCount: '4', qty: '20', unitPrice: '400', payment: 'Ödenmedi', paymentTerm: 'Peşin', dueDate: '', date: '2026-12-10', now: NOW, ...extra });
test('konsinye: verilen, satılan, geri alınan ve silinen ürünün stoğu tutar', () => {
  const sent = ok('sendConsignment', book(), consignment()), id = sent.consignments[0].id;
  assert.deepEqual([amounts(sent), sent.consignments[0].total, sent.consignments[0].packageUnitCostSnapshot], [[81.8, 6], 8000, 145]);
  for (const [extra, message] of [[{ partner: '' }, /bilgilerini kontrol/], [{ paymentTerm: 'Vadeli' }, /bilgilerini kontrol/], [{ packageCount: '11', qty: '55' }, /ambalaj stoğu yetersiz/], [{ package: '80L İade Bidon' }, /fiziksel varlık/], [{ qty: '500' }, /yeterli stok/]]) no(message, 'sendConsignment', book(), consignment(extra));

  no(/verilen miktarı aşamaz/, 'reportConsignmentSale', sent, id, { sold: '21', day: '2026-12-12' });
  no(/önce olamaz/, 'reportConsignmentSale', sent, id, { sold: '5', day: '2026-12-01' });
  const sold = ok('reportConsignmentSale', sent, id, { sold: '7,5', day: '2026-12-12' });
  assert.deepEqual(sold.consignments[0].sales, [{ date: '2026-12-12', qty: 7.5 }]);
  assert.equal(Ledger.consignmentAmountDue(sold.consignments[0]), 3000);
  const paid = ok('collectConsignment', sold, id);
  assert.equal(Ledger.consignmentAmountDue(paid.consignments[0]), 0);
  no(/alınacak ödeme yok/, 'collectConsignment', paid, id);

  const returned = ok('returnConsignment', paid, id); // 7,5 L satıldı: iki teneke açıldı, ikisi döner
  assert.deepEqual([amounts(returned), returned.consignments[0].returnedQty], [[93.175, 8], 12.5]);
  no(/kalan ürün yok/, 'returnConsignment', returned, id);
  for (const state of [sent, sold, returned]) assert.deepEqual([amounts(ok('deleteConsignment', state, id)), ok('deleteConsignment', state, id).consignments.length], [[100, 10], 0]);
  assert.equal(ok('toggleConsignmentCount', sold, id).consignments[0].countInSales, false);
});

test('konsinye düzeltmesi yalnız aradaki farkı işler; ret hâlinde kayıt değişmez', () => {
  const sent = ok('sendConsignment', book(), consignment()), id = sent.consignments[0].id;
  const more = ok('correctConsignment', sent, id, answers({ count: '5', sold: '5', price: '380,5', payment: '3', paid: '1000' })), c = more.consignments[0];
  assert.deepEqual([amounts(more), c.sentQty, c.soldQty, c.total, c.payment], [[77.25, 5], 25, 5, 9512.5, 'Kısmen Ödendi']);
  assert.deepEqual(amounts(ok('correctConsignment', more, id, answers({ count: '1' }))), [95.45, 9]);
  for (const [values, message] of [[{ count: '11' }, /11 adet|7 adet/], [{ sold: '21' }, /aşamaz/], [{ price: '0' }, /Birim fiyat/], [{ term: '2', due: '' }, /Vade tarihi/], [{ payment: '3', paid: '9000' }, /8\.000,00/], [{ date: 'dün' }, /Bayi adı veya tarih/], [{ partner: null }, /^$/]]) no(message, 'correctConsignment', sent, id, answers(values));
});

test('bayi net satışı: yeni bayi yalnız satış kaydedilirse eklenir, kayıtlı bayi harf farkıyla da bulunur', () => {
  const sale = extra => consignment({ packageCount: '1', qty: '5', date: '2026-12-20', ...extra }), base = book({ customers: [{ id: 'c1', name: 'Örnek Bayi', note: 'Bayi' }] });
  const known = ok('sellToDealer', base, sale({ partner: 'örnek bayi', payment: 'Ödendi' }));
  assert.deepEqual([known.customers.length, known.orders[0].customer, known.orders[0].dealerName, known.orders[0].saleTotal, known.orders[0].payment, amounts(known)], [1, 'Örnek Bayi', 'Örnek Bayi', 2000, 'Ödendi', [95.45, 9]]);
  assert.deepEqual(ok('sellToDealer', base, sale({ partner: 'Yeni Bayi' })).customers.map(item => item.name), ['Örnek Bayi', 'Yeni Bayi']);
  no(/yetersiz.*Bayi satışı kaydedilmedi/, 'sellToDealer', base, sale({ partner: 'Yeni Bayi', packageCount: '11', qty: '55' }));
  no(/bilgilerini kontrol/, 'sellToDealer', base, sale({ unitPrice: '0' }));
  const asked = run('sellToDealer', known, sale());
  assert.equal(asked.ask.order.id, known.orders[0].id);
  assert.deepEqual([true, false].map(merge => ok('sellToDealer', known, sale({ mergeAnswer: { id: asked.ask.order.id, merge } })).orders.length), [1, 2]);
});

test('bayi net satışı düzeltmesi siparişin kendi düzeltme hesabını kullanır', () => {
  const state = ok('sellToDealer', book({ customers: [] }), consignment({ packageCount: '1', qty: '5', date: '2026-12-20' })), id = state.orders[0].id;
  const fixed = run('correctDealerSale', state, id, answers({ count0: '2', price0: '390', term: '2', due: '2027-01-10', payment: '3', paid: '900' }), NOW), order = fixed.state.orders[0];
  assert.deepEqual([order.lines[0].qty, order.saleTotal, order.collectedAmount, order.paymentTerm, order.dueDate, order.pkgCost, amounts(fixed.state)], [10, 3900, 900, 'Vadeli', '2027-01-10', 290, [90.9, 8]]);
  assert.match(fixed.message, /Bayi satışı düzeltildi/);
  no(/yetersiz.*Düzeltme uygulanmadı/, 'correctDealerSale', state, id, answers({ count0: '11' }), NOW);
  no(/adı veya tarih/, 'correctDealerSale', state, id, () => null, NOW);
  const paid = ok('collectDealerSale', state, id, '2026-12-22');
  assert.deepEqual([paid.orders[0].payment, paid.orders[0].collectedAmount, paid.orders[0].paidAt], ['Ödendi', 2000, '2026-12-22']);
});

test('zararına satış bildirimde söylenir; maliyeti bilinmeyen satışta tahmin yazılmaz', () => {
  assert.match(placed(book(), { lines: [oil({ unitPrice: 100 })] }).message, /Dikkat: bu satış ₺555,00 zararına/);
  assert.doesNotMatch(placed(book(), {}).message, /Dikkat/);
  assert.doesNotMatch(placed(book({ pkgCosts: {} }), { lines: [oil({ unitPrice: 100 })] }).message, /Dikkat/);
});

// ---- Tedarik ve ambalaj ----
const buying = extra => ({ product: 'Zeytinyağı', supplier: 'Üretici A', qty: '100', goodsCost: '20000', shipCost: '500', pkgCost: '', paid: '', overpaid: '', extraChoice: 'advance', note: '', dueDate: '', date: '2026-12-01', batchName: '', now: NOW, ...extra });
const shipLine = extra => ({ product: 'Zeytinyağı', qty: '100', goodsCost: '20000', unitPrice: '', pkgCost: '', paid: '', weightKg: '', supplier: 'Üretici A', ...extra });
const shipping = extra => ({ lines: [shipLine(), shipLine({ product: 'Ceviz', qty: '50', goodsCost: '15000', supplier: 'Üretici B' })], freight: '900', handling: '90', name: 'Aralık', date: '2026-12-01', dueDate: '', now: NOW, ...extra });
const market = extra => book({ stock: [], procurements: [], ...extra });
const buyOrder = state => { const result = Ledger.placeOrder(freeze(state), request()); assert.equal(result.ok, true, result.message); return result.state; };
const worth = state => Number(state.stock.reduce((sum, item) => sum + item.qty * item.cost, 0).toFixed(2));
const batchOf = (state, record) => state.stock.find(item => item.id === record.stockBatchId);

test('tek ürün alımı kendi stok partisini açar; düzeltme maliyeti yeniler, ret hâlinde kayıt değişmez', () => {
  const state = ok('recordProcurement', market(), buying({ paid: '5000' })), record = state.procurements[0], batch = batchOf(state, record);
  assert.deepEqual([record.batchCode, record.stockQtyAdded, record.supplierPaidAmount, batch.qty, batch.cost], ['ZY01', 100, 5000, 100, 205]);
  assert.equal(Ledger.getSupplierPayable(record), 15000);
  const fixed = ok('recordProcurement', state, buying({ editingId: record.id, qty: '80', paid: '5000' }));
  assert.deepEqual([fixed.procurements.length, fixed.stock.length, batchOf(fixed, record).qty, batchOf(fixed, record).cost], [1, 1, 80, 256.25]);
  for (const [extra, message, field] of [[{ qty: '0' }, /miktar/, 'qty'], [{ goodsCost: '' }, /Ham ürün bedeli/, 'goodsCost'], [{ shipCost: '-1' }, /pozitif/], [{ paid: '20001' }, /aşamaz/], [{ overpaid: '100' }, /açıklama/, 'note'], [{ product: 'Yok' }, /aktif ürün/]]) {
    no(message, 'recordProcurement', market(), buying(extra));
    assert.equal(run('recordProcurement', market(), buying(extra)).field || undefined, field);
  }
});

test('satışı yapılmış partinin maliyeti formdan değişmez ve alımı silinmez; ödeme yine yazılır', () => {
  const sold = buyOrder(ok('recordProcurement', market(), buying())), id = sold.procurements[0].id;
  no(/satış veya çıkış yapılmış/, 'recordProcurement', sold, buying({ editingId: id, goodsCost: '21000' }));
  no(/tüketilmiş/, 'deleteProcurement', sold, id);
  const paid = ok('recordProcurement', sold, buying({ editingId: id, paid: '20000' }));
  assert.deepEqual([Ledger.getSupplierPayable(paid.procurements[0]), paid.stock[0].qty, paid.stock[0].cost], [0, sold.stock[0].qty, 205]);
  const unsold = ok('recordProcurement', market(), buying()), empty = ok('deleteProcurement', unsold, unsold.procurements[0].id);
  assert.deepEqual([empty.procurements, empty.stock], [[], []]);
});

test('avans yalnız aynı üreticinin sonraki alımından düşer; ek ödeme hiçbir borca karışmaz', () => {
  const first = ok('recordProcurement', market(), buying({ paid: '20000', overpaid: '3000', note: 'avans' })), id = first.procurements[0].id;
  assert.equal(Ledger.getAvailableSupplierAdvance(first, 'üretici a'), 3000);
  const other = ok('recordProcurement', first, buying({ supplier: 'Üretici B' }));
  assert.equal(Ledger.getSupplierPayable(other.procurements[0]), 20000);
  const second = ok('recordProcurement', first, buying({ goodsCost: '10000' }));
  assert.deepEqual([Ledger.getSupplierPayable(second.procurements[0]), Ledger.getAvailableSupplierAdvance(second, 'Üretici A')], [7000, 0]);
  no(/altına indirilemez/, 'recordProcurement', second, buying({ editingId: id, paid: '20000', overpaid: '1000', note: 'avans' }));
  no(/avans bulunuyor/, 'deleteProcurement', second, id);

  const extra = ok('recordProcurement', market(), buying({ paid: '20000', overpaid: '3000', extraChoice: 'Geri istenmeyecek', note: 'not' })), record = extra.procurements[0];
  assert.deepEqual([record.supplierExtraAmount, record.supplierAdvanceAmount, Ledger.getAvailableSupplierAdvance(extra, 'Üretici A'), extra.stock[0].cost], [3000, 0, 0, 205]);
});

test('partinin nakliyesi ve hamaliyesi ağırlığa göre kuruşu kuruşuna bölünür; silinen ürünün payı kalanlara geçer', () => {
  const state = ok('recordShipment', market(), shipping()), oilRow = state.procurements.find(item => item.product === 'Zeytinyağı'), walnut = state.procurements.find(item => item.product === 'Ceviz');
  assert.deepEqual([oilRow.shipCost, oilRow.handlingCost, walnut.shipCost, walnut.handlingCost], [660, 60, 330, 30]);
  assert.equal(oilRow.shipmentId, walnut.shipmentId);
  assert.equal(worth(state), 35990);
  const odd = ok('recordShipment', market(), shipping({ freight: '1000.01', handling: '' }));
  assert.equal(Number(odd.procurements.reduce((sum, item) => sum + item.shipCost, 0).toFixed(2)), 1000.01);
  const left = ok('deleteProcurement', state, walnut.id).procurements;
  assert.deepEqual([left.length, left[0].shipCost, left[0].handlingCost], [1, 990, 90]);
  no(/En az bir ürün/, 'recordShipment', market(), shipping({ lines: [shipLine({ qty: '', goodsCost: '' })] }));
  no(/^Ceviz: miktar/, 'recordShipment', market(), shipping({ lines: [shipLine(), shipLine({ product: 'Ceviz', qty: '-1' })] }));
  no(/ürün bedelini aşamaz/, 'recordShipment', market(), shipping({ lines: [shipLine({ paid: '20001' })] }));
});

test('parti düzeltmesi stokla birlikte geçmiş satışın maliyetine de işler; satılan miktar değişmez', () => {
  const sold = buyOrder(ok('recordShipment', market(), shipping())), oilRow = sold.procurements.find(item => item.product === 'Zeytinyağı'), key = oilRow.shipmentId;
  const usage = state => state.orders[0].stockMovements.map(item => [item.qty, item.cost]), cost = state => batchOf(state, state.procurements.find(item => item.id === oilRow.id)).cost;
  assert.deepEqual([cost(sold), usage(sold)], [206.6, [[4.55, 206.6]]]);
  const fixed = ok('correctParty', sold, key, answers({ ['goods_' + oilRow.id]: '25000' }), NOW);
  assert.deepEqual([cost(fixed), usage(fixed)], [256.6, [[4.55, 256.6]]]);
  assert.deepEqual([fixed.stock.map(item => item.qty), fixed.orders[0].saleTotal], [sold.stock.map(item => item.qty), sold.orders[0].saleTotal]);
  no(/ileri olamaz/, 'correctParty', sold, key, answers({ date: '2027-01-01' }), NOW);
  no(/miktar/, 'correctParty', sold, key, answers({ ['qty_' + oilRow.id]: '1' }), NOW);
  no(/^$/, 'correctParty', sold, key, answers({ handling: null }), NOW);
});

test('parti taşıma, birleştirme, çözme ve ad verme miktara, tutara ve stoğa dokunmaz', () => {
  const state = ok('recordProcurement', ok('recordShipment', market(), shipping()), buying({ supplier: 'Üretici C' })), key = state.procurements.find(item => item.shipmentId).shipmentId;
  const single = 'single:' + state.procurements.find(item => !item.shipmentId).id, money = value => JSON.stringify([worth(value), value.procurements.map(item => [item.id, item.qty, item.goodsCost, item.shipCost, item.procurementDate]).sort()]);
  const merged = run('moveParty', state, single, null, answers({ target: key, name: 'Birleşik' }), NOW), joined = merged.state;
  assert.deepEqual([Ledger.procurementParties(joined.procurements).length, merged.openKey], [1, key]);
  const split = ok('splitParty', joined, key, Logic.partyMergedGroups(joined.procurements, key)[0].id);
  assert.equal(Ledger.procurementParties(split.procurements).length, 2);
  const named = ok('renameParty', joined, key, () => 'Yeni ad'), detached = ok('detachFromParty', state, state.procurements.find(item => item.shipmentId).id, NOW);
  assert.ok(named.procurements.every(item => item.shipmentName === 'Yeni ad'));
  for (const next of [joined, split, named, detached]) assert.equal(money(next), money(state));
});

test('parti bilgisi: geçersiz yıl, asit ve tarih reddedilir, boş yanıt alanı siler', () => {
  const state = ok('recordProcurement', market(), buying()), id = state.procurements[0].id;
  const filled = ok('setBatchInfo', state, id, answers({ harvestYear: '2026', acidity: '0,4', fillingDate: '2026-11-10', bestBefore: '2027-11-10' }), NOW);
  assert.deepEqual([filled.procurements[0].harvestYear, filled.procurements[0].acidity], [2026, 0.4]);
  assert.equal('acidity' in ok('setBatchInfo', filled, id, answers({ acidity: '' }), NOW).procurements[0], false);
  for (const [values, message] of [[{ harvestYear: '1990' }, /Hasat yılı/], [{ acidity: '25' }, /Asit/], [{ fillingDate: '2026-11-10', bestBefore: '2026-11-01' }, /Son tüketim/]]) no(message, 'setBatchInfo', state, id, answers(values), NOW);
});

const packLine = extra => ({ id: '', name: '5L Teneke', qty: '10', unitPrice: '155', amount: '', by: 'unitPrice', past: false, picked: false, ...extra });
const packing = extra => ({ ids: [], stamp: '[]', shipmentId: '', deleted: [], lines: [packLine()], title: '', date: '2026-12-10', freight: '', reflect: true, now: NOW, ...extra });
const tins = state => [state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke']];

test('ambalaj alımı stoğu artırır, nakliye birim maliyete girer; silinince ikisi de eskisine döner', () => {
  const state = ok('recordPackagePurchase', book(), packing({ freight: '100' })), id = state.packagingPurchases[0].id;
  assert.deepEqual([tins(state), state.packagingPurchases[0].total], [[20, 155], 1650]); // (10 × 145 + 10 × 165) / 20
  assert.deepEqual(tins(ok('correctPackagePurchase', state, id, answers({ ship: '0' }))), [20, 150]);
  assert.deepEqual(tins(ok('deletePackagePurchases', state, [id], true, 'Ambalaj alımı silindi.')), [10, 145]);
  for (const [extra, message] of [[{ lines: [packLine({ qty: '', unitPrice: '' })] }, /En az bir ambalaj/], [{ lines: [packLine({ qty: '2.5' })] }, /tam sayı/], [{ freight: '-1' }, /nakliyeyi/], [{ date: '' }, /Alış tarihini/]]) no(message, 'recordPackagePurchase', book(), packing(extra));
  const spent = { ...state, pkgStock: { '5L Teneke': 4 } };
  no(/eksiye düşürüyor/, 'deletePackagePurchases', spent, [id], true, '');
});

test('ambalaj partisi nakliyeyi tutara göre böler; form açıkken değişen alım ezilmez', () => {
  const base = book({ pkgStock: { '5L Teneke': 0, '3L Teneke': 0 }, pkgCosts: { '5L Teneke': 0, '3L Teneke': 0 } });
  const state = ok('recordPackagePurchase', base, packing({ lines: [packLine({ unitPrice: '150' }), packLine({ name: '3L Teneke', by: 'amount', unitPrice: '', amount: '500' })], freight: '200', title: 'Aralık' }));
  assert.deepEqual([state.packagingPurchases.map(item => item.shipCost), state.pkgCosts], [[150, 50], { '5L Teneke': 165, '3L Teneke': 55 }]);
  const [group] = Ledger.packagePurchaseGroups(state);
  assert.deepEqual([group.party, Ledger.packageGroupTotals(group)], [true, { goods: 2000, freight: 200, total: 2200 }]);
  const ids = group.records.map(item => item.id), lines = group.records.map(item => packLine({ id: item.id, name: item.name, unitPrice: String(item.unitPrice) }));
  const edit = { ids, stamp: Ledger.packagePurchaseStamp(group.records), shipmentId: group.key, lines, freight: '400', title: 'Aralık' };
  assert.deepEqual(ok('recordPackagePurchase', state, packing(edit)).packagingPurchases.map(item => item.shipCost), [300, 100]);
  const elsewhere = ok('deletePackagePurchases', state, [ids[0]], true, '');
  no(/siz düzeltirken değişmiş/, 'recordPackagePurchase', elsewhere, packing(edit));
  assert.equal(run('recordPackagePurchase', elsewhere, packing(edit)).field, 'stale');
  const apart = ok('dissolvePackageParty', state, group.key);
  assert.deepEqual([Ledger.packagePurchaseGroups(apart).length, apart.pkgCosts], [2, state.pkgCosts]);
});

test('sonradan girilen eski alım stoğu değiştirmez, yalnız maliyeti düzeltir', () => {
  const state = ok('recordPackagePurchase', book(), packing({ lines: [packLine({ past: true, picked: true, unitPrice: '160' })], date: '2026-10-01' }));
  assert.deepEqual(tins(state), [10, 160]);
  assert.equal(ok('deletePackagePurchases', state, [state.packagingPurchases[0].id], true, '').pkgStock['5L Teneke'], 10);
});

test('ambalaj kartı: maliyet yalnız istenirse eski siparişe işler; ad değişince bağlı kayıtlar birlikte değişir', () => {
  const sold = buyOrder(book()), fix = values => ok('correctPackage', sold, '5L Teneke', false, answers(values), NOW);
  assert.deepEqual([sold.orders[0].pkgCost, fix({ cost: '150' }).orders[0].pkgCost, fix({ cost: '150', reflect: '3' }).orders[0].pkgCost], [145, 145, 150]);
  const named = fix({ name: 'Büyük Teneke' });
  assert.deepEqual([named.orders[0].lines[0].pkg, named.pkgStock, named.pkgCosts], ['Büyük Teneke', { 'Büyük Teneke': 9 }, { 'Büyük Teneke': 145 }]);
  const counted = fix({ stock: '7' });
  assert.deepEqual([counted.pkgStock['5L Teneke'], counted.packageStockAdjustments.length], [7, 1]);
  no(/kontrol edin/, 'correctPackage', sold, '5L Teneke', true, answers({ stock: '1,5' }), NOW);
});

test('ambalaj sayımı yalnız yazılan satırı değiştirir ve iz bırakır; tutan sayım kayıt açmaz', () => {
  const base = book({ pkgStock: { '5L Teneke': 10, '3L Teneke': 4 }, pkgCosts: { '5L Teneke': 145, '3L Teneke': 60 } });
  const counted = ok('countPackages', base, [['5L Teneke', '8'], ['3L Teneke', '']], NOW);
  assert.deepEqual([counted.pkgStock, counted.pkgCosts, counted.packageStockAdjustments.length], [{ '5L Teneke': 8, '3L Teneke': 4 }, base.pkgCosts, 1]);
  assert.equal(run('countPackages', base, [['5L Teneke', '10']], NOW).matches, true);
  no(/tam sayı/, 'countPackages', base, [['5L Teneke', '2.5']], NOW);
  no(/en az bir/, 'countPackages', base, [], NOW);
});

const migrate = (record, now = NOW) => Ledger.normalizeState(freeze(record), now);

test('veri göçü verilen kayda dokunmaz; ikinci kez çevirmek hiçbir şeyi değiştirmez', () => {
  const old = { schemaVersion: 3, stock: [{ id: 's1', name: 'Yağ', category: 'Zeytinyağı', qty: 91, cost: 200 }], pkgStock: { '5L Teneke': 7 },
    orders: [{ id: 'o1', customer: 'Ali', product: 'Zeytinyağı', qty: 10, pkg: '5L Teneke', delivery: 'Teslim Edildi', stockDeducted: true, payment: 'Kısmen Ödendi', legacyPartialCollectedAmount: 500, saleTotal: 4000, orderDate: '2026-12-01' }],
    procurements: [{ id: 'p1', product: 'Zeytinyağı', qty: 100, goodsCost: 20000, supplier: 'Üretici A', procurementDate: '2026-10-05', stockBatchId: 's1' }] };
  const book = migrate(old), [order] = book.orders;
  assert.deepEqual([book.schemaVersion, book.stock[0].qty, book.pkgStock['5L Teneke']], [12, 91, 7]);
  assert.deepEqual([order.saleTotal, order.collectedAmount, order.payment, 'legacyPartialCollectedAmount' in order], [4000, 500, 'Kısmen Ödendi', false]);
  assert.deepEqual([book.stock[0].batchCode, book.procurements[0].batchCode, book.stock[0].productId], ['ZY01', 'ZY01', 'prd_oil']);
  const { state, migrated } = Ledger.settleMigration(book);
  assert.equal(migrated, true);
  assert.equal(Object.keys(state).some(key => key.endsWith('Migration')), false);
  const again = Ledger.settleMigration(migrate(state));
  assert.deepEqual([again.state, again.migrated], [state, false]);
});

test('veri göçü bozuk kaydı boş düzene çevirir, daha yeni şemayı reddeder', () => {
  for (const broken of [null, [], 'x', { orders: null, stock: {}, customers: [null, 3] }]) {
    const book = migrate(broken);
    assert.deepEqual([book.orders, book.stock, book.customers, book.schemaVersion], [[], [], [], 12]);
  }
  assert.throws(() => migrate({ schemaVersion: 13, orders: [] }), /13\. veri şemasını kullanıyor/);
});

test('veri göçü: A3 satışı Premium stoktan geri alınır, eski konsinyenin ambalajı bir kez düşer', () => {
  const book = migrate({ schemaVersion: 4, pkgStock: { '5L Teneke': 10 }, stock: [{ id: 's1', name: 'Premium', category: 'Kuru İncir Duble Premium', qty: 40, cost: 300 }],
    consignments: [{ id: 'c1', partner: 'Bayi', product: 'Zeytinyağı', package: '5L Teneke', packageCount: 4 }, { id: 'c2', partner: 'Bayi', product: 'Zeytinyağı', package: '5L Teneke', packageCount: 9 }],
    orders: [{ id: 'o1', customer: 'Ali', delivery: 'Teslim Edildi', stockDeducted: true, saleTotal: 620, lines: [{ product: 'Kuru İncir A3', qty: 5 }], stockMovements: [{ stockId: 's1', qty: 5, category: 'Kuru İncir' }] }] });
  assert.deepEqual([book.stock[0].qty, book.orders[0].stockMovements, book.stockAuditIssues.length], [45, [], 1]);
  assert.deepEqual([book.pkgStock['5L Teneke'], book.consignments[0].packageStockDeducted, book.consignments[1].packageStockMigrationPending], [6, true, true]);
  assert.equal(migrate(Ledger.settleMigration(book).state).pkgStock['5L Teneke'], 6);
});

test('biten hafta bir kez kapanır; sonradan girilen satış ayrı fark olarak görünür', () => {
  const sale = (id, day, total) => ({ id, customer: 'Ali', delivery: 'Teslim Edildi', orderDate: day, deliveryDate: day, saleTotal: total, payment: 'Ödenmedi', collectedAmount: 0, lines: [] });
  const state = book({ activeWeek: '2026-W50', weekReceiptPrinted: true, weeklyClosings: [], orders: [sale('o1', '2026-12-09', 1000)] });
  const closed = ok('closeElapsedWeeks', state, NOW);
  assert.deepEqual(closed.weeklyClosings.map(item => [item.week, item.revenue, item.receivable, item.orderCount]), [['2026-W50', 1000, 1000, 1]]);
  assert.deepEqual([closed.activeWeek, closed.weekReceiptPrinted], ['2026-W51', false]);
  no(/^$/, 'closeElapsedWeeks', closed, NOW);
  const late = { ...closed, orders: [...closed.orders, sale('o2', '2026-12-10', 250)] };
  assert.deepEqual(Ledger.lateChangeOfLastWeek(late, '2026-W51'), { week: '2026-W50', change: 250 });
  assert.equal(Ledger.lateChangeOfLastWeek(closed, '2026-W51'), null);
  assert.deepEqual(ok('closeElapsedWeeks', late, new Date('2026-12-22T10:00:00')).weeklyClosings.map(item => item.revenue), [1000, 0]);
});

test('gider eklenir, düzeltilir, silinir; eksik bilgi yazılmaz', () => {
  const expense = extra => ({ date: '2026-12-19', name: ' Kira ', amount: '500.456', note: '', now: NOW, ...extra });
  const state = ok('addExpense', book(), expense()), [record] = state.operatingExpenses;
  assert.deepEqual([record.name, record.amount, record.date], ['Kira', 500.46, '2026-12-19']);
  for (const wrong of [{ name: ' ' }, { amount: '0' }, { amount: '' }, { date: '' }]) no(/Gider bilgilerini/, 'addExpense', book(), expense(wrong));
  assert.equal(ok('correctExpense', state, record.id, answers({ amount: '750,5' })).operatingExpenses[0].amount, 750.5);
  no(/tutarı kontrol/, 'correctExpense', state, record.id, answers({ amount: 'abc' }));
  no(/^$/, 'correctExpense', state, record.id, answers({ note: null }));
  no(/artık yok/, 'correctExpense', state, 'yok', answers({}));
  assert.deepEqual(ok('deleteExpense', state, record.id).operatingExpenses, []);
});

test('fiyat kutusuna yazılan fiyat siparişe uygulanır; ürün tanımı da birlikte değişir', () => {
  const price = (state, capacity) => Ledger.getOrderListUnitPrice(state, 'Zeytinyağı', '', capacity);
  const base = book(), bulk = ok('setListPrice', base, 'ZeytinyağıBulk', 450);
  assert.deepEqual([price(bulk, 5), price(bulk, 1), Ledger.listPriceOf(bulk, 'ZeytinyağıBulk')], [450, price(base, 1), 450]);
  const single = ok('setListPrice', bulk, 'Zeytinyağı', 500);
  assert.deepEqual([price(single, 1), price(single, 5), Ledger.listPriceOf(single, 'Zeytinyağı')], [500, 450, 500]);
  assert.equal(single.productCatalog.find(item => item.id === 'prd_oil').price, 500);
  const reopened = migrate(single);
  assert.deepEqual([price(reopened, 1), price(reopened, 5)], [500, 450]);
  assert.equal(base.listPrices['Zeytinyağı'], 400);
});

test('zeytinyağı katsayısı ve ürün tanımı birlikte değişir; sınır dışı değer yazılmaz', () => {
  const factor = state => [state.oilKgPerLiter, state.productCatalog.find(item => item.id === 'prd_oil').saleToStockFactor];
  assert.deepEqual(factor(ok('setOilFactor', book(), 0.92)), [0.92, 0.92]);
  for (const wrong of [0.4, 1.1, NaN]) no(/0,500/, 'setOilFactor', book(), wrong);
  const { id, ...oilProduct } = book().productCatalog.find(item => item.id === 'prd_oil');
  assert.deepEqual(factor(ok('saveProduct', book(), id, { ...oilProduct, saleToStockFactor: 0.915 })), [0.915, 0.915]);
  no(/Ürün kaydedilmedi/, 'saveProduct', book(), id, { ...oilProduct, saleToStockFactor: 1.2 });
});

test('ürün eklenir, adı değişince kimliği kalır, arşivlenip geri açılır', () => {
  const fields = { name: 'Bal', family: 'general', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg', quantityStep: 1, purchaseToStockFactor: 1, saleToStockFactor: 1, price: 300, packages: [] };
  const state = ok('saveProduct', book(), '', fields), find = (value, name) => value.productCatalog.find(item => item.name === name), { id } = find(state, 'Bal');
  const renamed = ok('saveProduct', state, id, { ...fields, name: 'Çam Balı', price: 350 });
  assert.deepEqual([find(renamed, 'Çam Balı').id, renamed.listPrices], [id, { 'Zeytinyağı': 400, Bal: 300, 'Çam Balı': 350 }]);
  const archived = ok('archiveProduct', renamed, id);
  assert.deepEqual([archived, ok('restoreProduct', archived, id)].map(value => find(value, 'Çam Balı').active), [false, true]);
  assert.equal(run('saveProduct', state, '', { ...fields, quantityStep: 0 }).ok, false);
});

test('müşteri: aynı ad ve bozuk telefon reddedilir; bayinin notu sorulmaz', () => {
  const state = book({ customers: [{ id: 'c1', name: 'Ali' }, { id: 'c2', name: 'Örnek Bayi', note: 'Bayi' }] });
  const added = ok('addCustomer', state, { name: ' Veli ', note: '', phone: '0532 123 45 67', address: '', now: NOW }).customers[2];
  assert.deepEqual([added.name, added.phone, 'address' in added], ['Veli', '0532 123 45 67', false]);
  no(/kayıtlı bir müşteri/, 'addCustomer', state, { name: 'ALİ', now: NOW });
  no(/tanınmadı/, 'addCustomer', state, { name: 'Veli', phone: '12', now: NOW });
  const asked = [], fixed = ok('correctCustomer', state, 'Örnek Bayi', (key, fallback) => { asked.push(key); return key === 'address' ? 'Çarşı' : fallback; }, NOW);
  assert.deepEqual([asked, fixed.customers[1].note, fixed.customers[1].address], [['phone', 'address'], 'Bayi', 'Çarşı']);
  assert.equal(ok('correctCustomer', state, 'Yeni Kişi', answers({ note: 'Bölge' }), NOW).customers[2].name, 'Yeni Kişi');
});

test('grup, hatırlatma, görev ve uyarı sınırı yazılır', () => {
  const empty = book({ customers: [], customerGroups: [], reminders: [], tasks: [] });
  const grouped = ok('addCustomerGroup', empty, ' Köy ', NOW), { id } = grouped.customerGroups[0];
  no(/zaten var/, 'addCustomerGroup', grouped, 'köy', NOW);
  const joined = ok('setGroupMember', ok('setGroupMember', grouped, id, 'Ali', true), id, 'Ali', true);
  assert.deepEqual([joined.customerGroups[0].members, ok('setGroupMember', joined, id, 'Ali', false).customerGroups[0].members], [['Ali'], []]);
  const reminded = ok('addReminder', empty, { groupName: '', product: 'Ceviz', periodDays: '15', now: NOW }).reminders[0];
  assert.deepEqual([reminded.groupName, reminded.periodDays, reminded.nextDate], ['Genel', 15, '2027-01-04']);
  const task = ok('addTask', empty, ' Ara ', 'Görev eklendi.', NOW), done = ok('setTaskDone', task, task.tasks[0].id, true);
  assert.deepEqual([done.tasks[0].text, done.tasks[0].done, ok('deleteTask', done, done.tasks[0].id).tasks], ['Ara', true, []]);
  assert.deepEqual(['10', '-3', ''].map(value => ok('setAlertThreshold', empty, 'minStockThreshold', value).minStockThreshold), [10, 0, 0]);
});

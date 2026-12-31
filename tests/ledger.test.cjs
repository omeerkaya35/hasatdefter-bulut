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

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const Logic = require('../app-logic.js');

const line = (qty, unitPrice, extra = {}) => ({ product: 'Zeytinyağı', productId: 'prd_oil', qty, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: qty / 5, pkgCostSnapshot: qty / 5 * 145, unitPrice, saleToStockFactorSnapshot: 0.916, ...extra });
const walnut = (qty, unitPrice) => ({ product: 'Ceviz', productId: 'prd_walnut', qty, qtyUnit: 'kg', pkg: '', pkgCount: 0, pkgCostSnapshot: 0, unitPrice, saleToStockFactorSnapshot: 1 });
const move = (stockId, qty, cost, extra = {}) => ({ stockId, productId: 'prd_oil', category: 'Zeytinyağı', name: stockId, qty, cost, ...extra });
const order = (extra = {}) => ({
  id: 'o1', customer: 'Ali', product: 'Zeytinyağı', delivery: 'Teslim Edildi', stockDeducted: true, orderDate: '2026-12-01', deliveryDate: '2026-12-01',
  saleTotal: 8000, payment: 'Ödendi', collectedAmount: 8000, pkgCost: 580, shippingCost: 90, lines: [line(20, 400)], stockMovements: [move('b1', 10, 200), move('b2', 8.32, 220)], ...extra
});
const packageCountOf = (l, qty) => l.pkg ? Math.ceil(qty / 5) : 0;
const split = (o, quantities) => Logic.splitOrderForReturn(o, quantities, { date: '2026-12-20', packageCountOf });
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0011, a + ' ≠ ' + b);
const sum = (rows, read) => rows.reduce((t, x) => t + read(x), 0);

test('kısmi iade: tutar, FIFO, ambalaj ve tahsilat birlikte düşer; kalan sipariş kârı eksik görünmez', () => {
  const source = order(), before = JSON.stringify(source), r = split(source, [5]);
  assert.equal(JSON.stringify(source), before, 'kaynak sipariş değişmez');
  assert.deepEqual([r.amount, r.refund, r.kept.saleTotal, r.kept.pkgCost, r.kept.lines[0].pkgCount], [2000, 2000, 6000, 435, 3]);
  assert.deepEqual([r.kept.collectedAmount, r.kept.payment, r.kept.payments.at(-1).amount], [6000, 'Ödendi', -2000]);
  near(sum(r.kept.stockMovements, m => m.qty), 13.74);
  near(sum(r.returnedLines[0].stockMovements, m => m.qty), 4.58);
  assert.equal(r.returnedLines[0].stockMovements[0].stockId, 'b2', 'son çıkan parti önce döner');
  assert.equal(Logic.calculateSalesFinancials([r.kept]).costDataComplete, true);
});

test('ödenmemiş siparişte iade yalnız borcu düşürür; kısmi ödemede fazlası geri ödenir', () => {
  const unpaid = split(order({ payment: 'Ödenmedi', collectedAmount: 0 }), [5]);
  assert.deepEqual([unpaid.refund, unpaid.kept.payment, unpaid.kept.payments], [0, 'Ödenmedi', undefined]);
  const partial = split(order({ payment: 'Kısmen Ödendi', collectedAmount: 7000 }), [10]);
  assert.deepEqual([partial.refund, partial.kept.collectedAmount, partial.kept.payment], [3000, 4000, 'Ödendi']);
});

test('peş peşe küçük iadeler kuruş ve gram kaybettirmez', () => {
  let o = order({ saleTotal: 1000.01, collectedAmount: 1000.01, lines: [line(35, 28.5717)], pkgCost: 1015, stockMovements: [move('b1', 32.06, 200)] });
  let amount = 0, refund = 0, qty = 0, pack = 0;
  for (let i = 0; i < 7; i += 1) {
    const r = split(o, [5]);
    amount += r.amount; refund += r.refund; pack += r.returnedLines[0].packageCost; qty += sum(r.returnedLines[0].stockMovements, m => m.qty);
    if (r.kept) assert.equal(Logic.calculateSalesFinancials([r.kept]).costDataComplete, true, 'iade ' + (i + 1));
    o = r.kept;
  }
  assert.equal(o, null);
  assert.deepEqual([Math.round(amount * 100), Math.round(refund * 100), Math.round(pack * 100)], [100001, 100001, 101500]);
  near(qty, 32.06);
});

test('çok ürünlü siparişte yalnız iade edilen ürünün stok hareketi ayrılır', () => {
  const o = order({ product: 'Çok kalemli sipariş', saleTotal: 6000, collectedAmount: 6000, pkgCost: 290, lines: [line(10, 400), walnut(4, 500)],
    stockMovements: [move('b1', 9.16, 200), move('w1', 4, 300, { productId: 'prd_walnut', category: 'Ceviz' })] });
  const r = split(o, [0, 4]);
  assert.equal(r.amount, 2000);
  assert.deepEqual(r.kept.lines.map(l => l.product), ['Zeytinyağı']);
  assert.equal(r.kept.product, 'Zeytinyağı');
  assert.deepEqual(r.kept.stockMovements.map(m => m.stockId), ['b1']);
  assert.equal(r.kept.pkgCost, 290);
});

test('uyuşmayan stok izi, fazla veya sıfır miktar reddedilir', () => {
  assert.throws(() => split(order({ stockMovements: [move('b1', 5, 200)] }), [5]), /uyuşmuyor/);
  for (const bad of [[25], [0], [-1], [NaN]]) assert.throws(() => split(order(), bad));
});

test('parti izleme: satış, net konsinye ve fire görünür; başka parti karışmaz', () => {
  const rows = Logic.traceBatch({
    orders: [order(), order({ id: 'o2', customer: 'Veli', stockMovements: [move('b9', 3, 1)] }), { id: 'bekleyen', customer: 'Can' }],
    consignments: [{ id: 'k1', partner: 'Bayi', date: '2026-12-05', stockMovements: [move('b1', 6, 1)], returnedStockMovements: [move('b1', 2, 1)] }, { id: 'k2', partner: 'İade', stockMovements: [move('b1', 2, 1)], returnedStockMovements: [move('b1', 2, 1)] }],
    wasteLogs: [{ id: 'w1', type: 'Hediye', personName: 'Ece', date: '2026-12-09', stockMovements: [move('b1', 1, 1)] }]
  }, 'b1');
  assert.deepEqual(rows.map(r => [r.type, r.name, r.qty]), [['Hediye', 'Ece', 1], ['Konsinye', 'Bayi', 4], ['Satış', 'Ali', 10]]);
});

// Uygulama düzeneği runtime-smoke testindekiyle aynıdır; testleri iki kez çalıştırmamak için yalnız düzenek alınır.
const smoke = fs.readFileSync(path.join(__dirname, 'runtime-smoke.test.cjs'), 'utf8');
const createHarness = new Function('require', '__dirname', smoke.slice(0, smoke.indexOf("\ntest('")) + '\nreturn createHarness;')(require, __dirname);
const NOW = new Date('2026-12-23T09:00:00Z');
const seed = extra => ({
  schemaVersion: 12, customers: [{ id: 'c1', name: 'Ali' }], minStockThreshold: 0, pkgAlertThreshold: 0, oilKgPerLiter: 0.916, wasteLogs: [], operatingExpenses: [],
  stock: [{ id: 'b1', name: 'Y1', category: 'Zeytinyağı', productId: 'prd_oil', qty: 30, cost: 200, procurementId: 'p1', batchCode: 'ZY1' }, { id: 'b2', name: 'Y2', category: 'Zeytinyağı', productId: 'prd_oil', qty: 50, cost: 220 }],
  procurements: [{ id: 'p1', product: 'Zeytinyağı', productId: 'prd_oil', supplier: 'Üretici', qty: 40, goodsCost: 8000, stockBatchId: 'b1', stockQtyAdded: 40, batchCode: 'ZY1', procurementDate: '2026-11-01', supplierPaidAmount: 8000 }],
  pkgStock: { '5L Teneke': 40 }, pkgCosts: { '5L Teneke': 145 }, orders: [order()], ...extra
});
const returnGoods = (h, qty, target, reason = '') => { h.setPromptResponses([qty, target, '2026-12-23', reason]); h.el('orderTableBody').handlers.click({ target: { closest: () => ({ dataset: { returnOrder: 'o1' } }) } }); };
const totals = s => ({ stock: sum(s.stock, b => b.qty), pack: s.pkgStock['5L Teneke'] });

test('uygulama: satılabilir iade aynı partiye ve ambalaj stoğuna döner, iade kaydı kalır', () => {
  const h = createHarness(seed(), NOW);
  returnGoods(h, '5', 'stock', 'Fazla geldi');
  const s = h.getState();
  near(s.stock.find(b => b.id === 'b2').qty, 54.58);
  near(totals(s).stock, 84.58);
  assert.equal(totals(s).pack, 41);
  assert.equal(s.orders[0].saleTotal, 6000);
  assert.equal(s.wasteLogs.length, 0);
  const { summary, amount, refund, resellable, reason, date } = s.customerReturns[0];
  assert.deepEqual([summary, amount, refund, resellable, reason, date], ['Zeytinyağı 5 L (5L Teneke)', 2000, 2000, true, 'Fazla geldi', '2026-12-23']);
  assert.equal(s.schemaVersion, 12);
});

test('uygulama: satılamaz iade fireye geçer, stok ikinci kez düşmez, toplam maliyet korunur', () => {
  const h = createHarness(seed(), NOW), before = Logic.calculateSalesFinancials(h.getState().orders);
  returnGoods(h, '5', 'waste');
  const s = h.getState(), after = Logic.calculateSalesFinancials(s.orders, [], s.wasteLogs);
  near(totals(s).stock, 80);
  assert.equal(totals(s).pack, 40);
  const { type, package: pkg, packageCount, stockQty, packageCostImpact, personName } = s.wasteLogs[0];
  assert.deepEqual([type, pkg, packageCount, stockQty, packageCostImpact, personName], ['Fire', '5L Teneke', 1, 4.58, 145, 'Ali (iade)']);
  assert.ok(Math.abs(after.netProfit - (before.netProfit - 2000)) < 0.02, 'kâr yalnız iade edilen satış tutarı kadar azalır');
});

test('uygulama: tam iade siparişi kaldırır, kargo gideri kaybolmaz, müşteri borçlu kalmaz', () => {
  const h = createHarness(seed(), NOW);
  returnGoods(h, '20', 'stock');
  const s = h.getState();
  assert.equal(s.orders.length, 0);
  near(totals(s).stock, 98.32);
  assert.equal(totals(s).pack, 44);
  assert.deepEqual([s.operatingExpenses.at(-1).amount, s.customerReturns[0].refund], [90, 8000]);
});

test('uygulama: ambalaj bölen, fazla veya sıfır iade kayıt değiştirmez', () => {
  for (const [extra, qty] of [[{}, '3'], [{}, '25'], [{}, '0']]) {
    const h = createHarness(seed({ orders: [order(extra)] }), NOW), before = JSON.stringify(h.getState());
    returnGoods(h, qty, 'stock');
    assert.equal(JSON.stringify(h.getState()), before, JSON.stringify(extra) + qty);
  }
});

test('uygulama: iade sonrası sipariş silinince stok eksiksiz geri gelir', () => {
  const h = createHarness(seed(), NOW);
  returnGoods(h, '5', 'stock');
  h.el('orderTableBody').handlers.click({ target: { closest: () => ({ dataset: { delOrder: 'o1' } }) } });
  assert.equal(h.getState().orders.length, 0);
  near(totals(h.getState()).stock, 98.32);
  assert.equal(totals(h.getState()).pack, 44);
});

const undo = h => h.el('orderReturnsList').handlers.click({ target: { dataset: { undoReturn: h.getState().customerReturns[0].id } } });
// Eksik alanlar ilk kayıtta tamamlandığı için karşılaştırma kaydedilmiş bir durumdan başlar.
const settled = state => { const h = createHarness(state, NOW); h.setPromptResponses(['2026', '', '', '']); h.el('procTableBody').handlers.click({ target: { dataset: { batchInfo: 'p1' }, closest: () => null } }); return h; };
// Geri alma sonrası iade öncesiyle karşılaştırılan bütün iş kayıtları.
const books = h => { const s = h.getState(); return JSON.parse(JSON.stringify([s.orders.map(o => [o.id, o.saleTotal, o.pkgCost, o.pkgCount, o.payment, o.collectedAmount, o.qty, o.lines.map(l => [l.qty, l.pkgCount, l.pkgCostSnapshot]), o.stockMovements]), s.stock.map(b => [b.id, b.qty]), s.pkgStock, s.wasteLogs, s.operatingExpenses, s.customerReturns || []])); };

test('uygulama: her tür iade geri alınınca bütün kayıtlar birebir eski hâline döner', () => {
  for (const [qty, target] of [['5', 'stock'], ['5', 'waste'], ['20', 'stock'], ['20', 'waste']]) {
    const h = settled(seed()), before = books(h);
    returnGoods(h, qty, target);
    assert.notDeepEqual(books(h), before);
    undo(h);
    assert.deepEqual(books(h), before, qty + ' ' + target);
  }
});

test('uygulama: peş peşe iadeler yalnız sondan başa geri alınır', () => {
  const h = settled(seed()), before = books(h);
  returnGoods(h, '5', 'stock');
  const middle = books(h);
  returnGoods(h, '5', 'waste');
  const both = books(h);
  h.el('orderReturnsList').handlers.click({ target: { dataset: { undoReturn: h.getState().customerReturns[1].id } } });
  assert.deepEqual(books(h), both, 'eski iade önce geri alınamaz');
  undo(h); assert.deepEqual(books(h), middle);
  undo(h); assert.deepEqual(books(h), before);
});

test('uygulama: iadeden sonra ürün satıldıysa veya sipariş silindiyse geri alma hiçbir şeyi değiştirmez', () => {
  returnTo(seed(), h => { h.el('orderTableBody').handlers.click({ target: { closest: () => ({ dataset: { delOrder: 'o1' } }) } }); });
  const low = settled(seed());
  returnGoods(low, '5', 'stock');
  const sold = low.getState(); sold.stock.find(b => b.id === 'b2').qty = 1;
  const h = settled(sold), before = books(h);
  undo(h); assert.deepEqual(books(h), before);
});
function returnTo(state, action) {
  const h = settled(state);
  returnGoods(h, '5', 'stock'); action(h);
  const before = books(h); undo(h); assert.deepEqual(books(h), before);
}

test('uygulama: iadeden sonra alınan ödeme geri almada korunur', () => {
  const first = settled(seed({ orders: [order({ payment: 'Ödenmedi', collectedAmount: 0 })] }));
  returnGoods(first, '5', 'stock');
  const s = first.getState(); Logic.setOrderCollected(s.orders[0], 1500, { id: 'yeni', date: '2026-12-23' });
  const h = settled(s); undo(h);
  const o = h.getState().orders[0];
  assert.deepEqual([o.saleTotal, o.collectedAmount, o.payment, o.payments.map(p => [p.id, p.amount])], [8000, 1500, 'Kısmen Ödendi', [['yeni', 1500]]]);
});

test('uygulama: parti izi olmayan eski siparişte ürün seçilen partiye döner ve geri alınabilir', () => {
  for (const target of ['stock', 'waste']) {
    const h = settled(seed({ orders: [order({ stockMovements: undefined })] })), before = books(h);
    h.setPromptResponses(['5', target, '2026-12-23', '', 'b2']);
    h.el('orderTableBody').handlers.click({ target: { closest: () => ({ dataset: { returnOrder: 'o1' } }) } });
    const s = h.getState();
    near(s.stock.find(b => b.id === 'b2').qty, target === 'stock' ? 54.58 : 50);
    near(s.stock.find(b => b.id === 'b1').qty, 30);
    assert.equal(s.orders[0].saleTotal, 6000);
    if (target === 'waste') assert.equal(s.wasteLogs[0].stockMovements[0].stockId, 'b2');
    undo(h); assert.deepEqual(books(h), before);
  }
});

test('uygulama: stoktan hiç düşülmemiş eski siparişte iade stoğu şişirmez', () => {
  const h = settled(seed({ orders: [order({ stockMovements: undefined, stockDeducted: false })] })), before = books(h);
  returnGoods(h, '5', 'stock');
  near(totals(h.getState()).stock, 80);
  assert.equal(totals(h.getState()).pack, 40);
  assert.equal(h.getState().orders[0].saleTotal, 6000);
  undo(h); assert.deepEqual(books(h), before);
});

test('uygulama: parti bilgisi stok ve maliyeti değiştirmez; geçersiz değer reddedilir', () => {
  const h = settled(seed()), info = (...answers) => { h.setPromptResponses(answers); h.el('procTableBody').handlers.click({ target: { dataset: { batchInfo: 'p1' }, closest: () => null } }); };
  const stockOf = () => h.getState().stock.map(b => [b.id, b.qty, b.cost]), stock = stockOf();
  info('2026', '0,4', '2026-12-01', '2027-01-10');
  const p = h.getState().procurements[0];
  assert.deepEqual([p.harvestYear, p.acidity, p.fillingDate, p.bestBefore, p.goodsCost], [2026, 0.4, '2026-12-01', '2027-01-10', 8000]);
  assert.deepEqual(stockOf(), stock);
  assert.match(h.el('todayStock').innerHTML, /ZY1.*Son tüketim: 10\.01\.2027/);
  for (const bad of [['1900', '', '', ''], ['2026', '45', '', ''], ['2026', '0,4', '2026-12-01', '2026-11-01']]) info(...bad);
  assert.equal(h.getState().procurements[0].bestBefore, '2027-01-10');
  assert.equal(h.getState().procurements[0].harvestYear, 2026);
  info('', '', '', '');
  assert.equal('harvestYear' in h.getState().procurements[0], false);
});

// Parti birleştirme: yalnız gruplama değişir; miktar, tutar, tarih ve stok aynı kalır.
const partySeed = () => {
  const proc = (id, product, date, extra = {}) => ({ id, product, qty: 100, goodsCost: 10000, shipCost: 500, pkgCost: 0, supplierPaidAmount: 0, procurementDate: date, batchCode: id, stockBatchId: 's' + id, stockQtyAdded: 100, ...extra });
  const procurements = [proc('d', 'Ceviz', '2026-12-01'), proc('c1', 'Zeytinyağı', '2026-11-10', { shipmentId: 'C', shipmentName: 'Kasım' }), proc('c2', 'Ceviz', '2026-11-10', { shipmentId: 'C', shipmentName: 'Kasım' }),
    proc('b1', 'Zeytinyağı', '2026-11-01', { shipmentId: 'B' }), proc('b2', 'Ceviz', '2026-11-01', { shipmentId: 'B' }), proc('a', 'Ceviz', '2026-10-01')];
  return seed({ orders: [], pkgStock: {}, pkgCosts: {}, procurements, stock: procurements.map(p => ({ id: p.stockBatchId, procurementId: p.id, category: p.product, name: p.id, qty: 60, cost: 105, procurementDate: p.procurementDate })) });
};
const act = (h, dataset, answers = []) => { h.setPromptResponses(answers); h.el('procTableBody').handlers.click({ target: { dataset, closest: () => null } }); };
const partiesOf = h => [...h.el('procTableBody').innerHTML.matchAll(/ Parti (\d+)<\/button><div[^>]*>([^<]*)<\/div><div[^>]*>([^<]*)</g)].map(m => m.slice(1).join(' | '));
const partyFree = h => { const s = h.getState(); return JSON.parse(JSON.stringify([s.stock, s.procurements.map(({ shipmentId, shipmentName, shipmentFreightManual, shipmentOrigins, ...rest }) => rest)])); };
const grouping = h => h.getState().procurements.map(p => [p.id, p.shipmentId, p.shipmentName || '', p.shipmentFreightManual === true, p.shipmentOrigins]);
// Kayıt sırasında tamamlanan alanlar karşılaştırmaya karışmasın diye bir kez kaydedilir.
const partyHarness = () => { const h = createHarness(partySeed(), NOW); act(h, { renameParty: 'B' }, ['Ekim']); return h; };

test('parti birleştirme: parti 2 parti 3e dahil edilir, numara tarihe göre kayar, tutar ve stok aynı kalır; çözünce eskiye döner', () => {
  const h = partyHarness(), money = partyFree(h), before = grouping(h);
  assert.match(partiesOf(h)[2], /^2 \| 01\.11\.2026 · Ekim/);
  act(h, { mergeParty: 'B' }, ['C', 'Güz']);
  assert.deepEqual(partyFree(h), money);
  assert.equal(partiesOf(h).length, 3);
  assert.match(partiesOf(h)[1], /^2 \| 01\.11\.2026 · Güz \| 4 alım/);
  act(h, { splitParty: 'C' });
  assert.deepEqual(grouping(h), before);
  assert.deepEqual(partyFree(h), money);
});

test('parti birleştirme: zincir sondan çözülür, tek duran alımlar da birleşir', () => {
  const h = partyHarness(), start = grouping(h);
  act(h, { mergeParty: 'B' }, ['C', '']);
  const middle = grouping(h);
  act(h, { mergeParty: 'C' }, ['single:d', '']);
  const all = h.getState().procurements, key = all.find(p => p.id === 'd').shipmentId;
  assert.equal(all.filter(p => p.shipmentId === key).length, 5);
  act(h, { splitParty: key });
  assert.deepEqual(grouping(h).filter(row => row[0] !== 'd'), middle.filter(row => row[0] !== 'd'));
  act(h, { splitParty: 'C' });
  assert.deepEqual(grouping(h).filter(row => row[0] !== 'd'), start.filter(row => row[0] !== 'd'));
});

test('parti birleştirme: iki parti katıldıysa hangisinin ayrılacağı seçilir', () => {
  const h = partyHarness();
  act(h, { mergeParty: 'B' }, ['C', '']);
  act(h, { mergeParty: 'single:a' }, ['C', '']);
  act(h, { splitParty: 'C' }, ['B']);
  const ids = key => h.getState().procurements.filter(p => p.shipmentId === key).map(p => p.id);
  assert.deepEqual([ids('B'), ids('C')], [['b1', 'b2'], ['c1', 'c2', 'a']]);
});

test('parti birleştirme: tek ürün taşınır; "Ayır" eski partiyi unutur; ayrılan üründe çözülecek birleştirme kalmaz', () => {
  const h = partyHarness(), money = partyFree(h);
  act(h, { moveProc: 'b1' }, ['C', 'Kasım']);
  const of = id => h.getState().procurements.find(p => p.id === id);
  assert.deepEqual([of('b1').shipmentId, of('b2').shipmentId], ['C', 'B']);
  act(h, { detachProc: 'b1' });
  assert.equal(of('b1').shipmentOrigins, undefined);
  assert.doesNotMatch(h.el('procTableBody').innerHTML, /data-split-party/);
  assert.deepEqual(partyFree(h), money);
});

test('parti birleştirme: vazgeçme, geçersiz hedef ve kendine katma hiçbir kaydı değiştirmez', () => {
  for (const answers of [[], ['yok', ''], ['B', '']]) {
    const h = partyHarness(), before = JSON.stringify(h.getState());
    act(h, { mergeParty: 'B' }, answers);
    assert.equal(JSON.stringify(h.getState()), before);
  }
});

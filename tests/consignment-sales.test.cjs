'use strict';
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../app-logic.js');
global.HasatLogic = L;
const Analytics = require('../analytics-engine.js');
const smoke = fs.readFileSync(path.join(__dirname, 'runtime-smoke.test.cjs'), 'utf8');
const createHarness = new Function('require', '__dirname', smoke.slice(0, smoke.indexOf("\ntest('")) + '\nreturn createHarness;')(require, __dirname);

const NOW = new Date('2026-12-20T12:00:00+03:00');
const near = (a, b, tolerance = 0.006) => assert.ok(Math.abs(a - b) <= tolerance, a + ' ≠ ' + b);
const total = (rows, read) => rows.reduce((sum, row) => sum + read(row), 0);
const consignment = (extra = {}) => ({
  id: 'k1', partner: 'Örnek Bayi', product: 'Zeytinyağı', productId: 'prd_oil', package: '5L Teneke', packageCount: 4, packageStockDeducted: true, packageUnitCostSnapshot: 100,
  sentQty: 20, stockQty: 18.2, qtyUnit: 'L', saleUnitSnapshot: 'L', saleToStockFactorSnapshot: 0.91, unitPrice: 400, total: 8000, date: '2026-10-01', soldQty: 0, returnedQty: 0,
  returnedPackageCount: 0, payment: 'Ödenmedi', payments: [], sales: [], stockMovementsComplete: true, returnedStockMovements: [],
  stockMovements: [{ stockId: 'a', category: 'Zeytinyağı', qty: 5, cost: 200 }, { stockId: 'b', category: 'Zeytinyağı', qty: 13.2, cost: 210 }], ...extra
});
const state = (rows, extra = {}) => ({ orders: [], stock: [], procurements: [], wasteLogs: [], operatingExpenses: [], productCatalog: [], pkgStock: {}, pkgCosts: { '5L Teneke': 100 }, oilKgPerLiter: 0.91, consignments: rows, ...extra });

test('bayide duran ürün satış değildir; bildirilen satış kendi gününde ciroya, maliyetiyle girer', () => {
  const c = consignment(), s = state([c]);
  assert.deepEqual(L.salesRecords(s), []);
  L.setConsignmentSold(c, 5, '2026-10-20');
  L.setConsignmentSold(c, 12, '2026-11-15');
  const [first, second] = L.salesRecords(s);
  assert.deepEqual([first.orderDate, first.saleTotal, second.orderDate, second.saleTotal], ['2026-10-20', 2000, '2026-11-15', 2800]);
  assert.deepEqual(first.stockMovements.map(m => [m.stockId, m.qty]), [['a', 4.55]]);
  assert.deepEqual(second.stockMovements.map(m => [m.stockId, m.qty]), [['a', 0.45], ['b', 5.92]]);
  assert.deepEqual([first.pkgCost, second.pkgCost], [100, 200], 'yarım kalan teneke açılmış sayılır');
  const f = L.calculateSalesFinancials(L.salesRecords(s));
  assert.deepEqual([f.revenue, f.deliveredOrderCount, f.consignmentSaleCount, f.consignmentRevenue, f.costDataComplete], [4800, 0, 2, 4800, true]);
  near(f.productCost, 5 * 200 + 5.92 * 210);
  assert.equal(JSON.stringify(s).includes('consignmentSale'), false, 'türetilen satır kayda yazılmaz');
});

test('satış azaltılınca son bildirim düşer; tarihi bilinmeyen eski satış teslim gününe yazılır', () => {
  const c = consignment();
  L.setConsignmentSold(c, 5, '2026-10-20'); L.setConsignmentSold(c, 12, '2026-11-15'); L.setConsignmentSold(c, 6);
  assert.deepEqual(c.sales, [{ date: '2026-10-20', qty: 5 }, { date: '2026-11-15', qty: 1 }]);
  L.setConsignmentSold(c, 3);
  assert.deepEqual([c.sales, c.soldQty], [[{ date: '2026-10-20', qty: 3 }], 3]);
  const old = consignment({ soldQty: 7 }); delete old.sales;
  assert.deepEqual(L.consignmentSaleRows(old), [{ date: '2026-10-01', qty: 7 }]);
  L.setConsignmentSold(old, 9, '2026-12-01');
  assert.deepEqual(old.sales, [{ date: '2026-10-01', qty: 7 }, { date: '2026-12-01', qty: 2 }]);
});

test('ödeme tutarla izlenir: sonraki satış ödenmiş görünmez, peşin ödeme alacak doğurmaz', () => {
  const c = consignment(), s = state([c]);
  L.setConsignmentSold(c, 5, '2026-10-20');
  L.setConsignmentPaid(c, 2000, '2026-10-25');
  assert.equal(c.payment, 'Ödendi');
  L.setConsignmentSold(c, 8, '2026-11-15');
  assert.equal(c.payment, 'Kısmen Ödendi');
  let f = L.calculateSalesFinancials(L.salesRecords(s));
  assert.deepEqual([f.revenue, f.collected, f.receivable], [3200, 2000, 1200]);
  L.setConsignmentPaid(c, 5000, '2026-11-20');
  f = L.calculateSalesFinancials(L.salesRecords(s));
  assert.deepEqual([f.collected, f.receivable, L.consignmentMoney(c).ahead], [3200, 0, 1800]);
  assert.equal(L.sumReceipts(L.cashRecords(s), day => day.startsWith('2026-11')), 3000, 'kasaya giren paranın tamamı görünür');
  L.setConsignmentPaid(c, 1500);
  assert.deepEqual(c.payments.map(p => [p.date, p.amount]), [['2026-10-25', 1500]]);
});

test('eski kayıtlar: ödeme işareti tutara çevrilir, parti bağlantısı yoksa alış ortalaması kullanılır', () => {
  const old = extra => { const c = consignment({ soldQty: 10, payment: 'Ödendi', packageUnitCostSnapshot: undefined, ...extra }); for (const key of ['payments', 'sales', 'stockMovements', 'stockMovementsComplete']) delete c[key]; return c; };
  assert.deepEqual([L.consignmentMoney(old()).paid, L.consignmentMoney(old({ paidAt: '2026-11-02' })).paid], [8000, 4000]);
  const later = old({ paidAt: '2026-11-02' });
  L.setConsignmentSold(later, 15, '2026-12-01');
  assert.deepEqual([later.payment, L.consignmentMoney(later).due], ['Kısmen Ödendi', 2000]);
  const buys = [{ product: 'Zeytinyağı', procurementDate: '2026-09-01', stockQtyAdded: 100, qty: 100, goodsCost: 18000, shipCost: 2000 }, { product: 'Zeytinyağı', procurementDate: '2026-11-01', qty: 100, goodsCost: 90000 }];
  const [sale] = L.salesRecords(state([old()], { procurements: buys }));
  assert.deepEqual([sale.costEstimated, sale.stockMovements[0].cost, sale.stockMovements[0].qty], [true, 200, 9.1]);
  const without = L.calculateSalesFinancials(L.salesRecords(state([old()])));
  assert.deepEqual([without.revenue, without.netProfit, without.incompleteCostOrders], [4000, null, 1], 'maliyet hiç bilinmiyorsa kâr uydurulmaz');
});

test('ambalaj maliyeti girilmemişse satış eksik maliyet sayılır; girilince tamamlanır', () => {
  const c = consignment({ soldQty: 5, packageUnitCostSnapshot: undefined }), s = state([c], { pkgCosts: { '5L Teneke': 0 } });
  assert.equal(L.calculateSalesFinancials(L.salesRecords(s)).costDataComplete, false);
  s.pkgCosts['5L Teneke'] = 90;
  assert.deepEqual([L.calculateSalesFinancials(L.salesRecords(s)).costDataComplete, L.salesRecords(s)[0].pkgCost], [true, 90]);
  c.packageUnitCostSnapshot = 100; c.soldQty = 12;
  const effect = L.repricePackageUse(s, '5L Teneke', (date, old, count) => (assert.deepEqual([date, old, count], ['2026-10-01', 400, 4]), 110));
  assert.deepEqual([effect.consignments, effect.difference, c.packageUnitCostSnapshot], [1, 30, 110]);
});

test('geçmişten kurtarılan veya sipariş olarak da girilen kayıt kullanıcı istemedikçe ciroya katılmaz', () => {
  const recovered = consignment({ soldQty: 20, historicalRecovered: true }), doubled = consignment({ id: 'k2', soldQty: 5, countInSales: false }), s = state([recovered, doubled]);
  assert.equal(L.salesRecords(s).length, 0);
  assert.equal(L.cashRecords(s).length, 0);
  recovered.countInSales = true;
  assert.equal(L.calculateSalesFinancials(L.salesRecords(s)).revenue, 8000);
});

test('bütün toplamlar aynı ciroyu gösterir: ürün, müşteri, gün, gösterge, analiz ve rapor', () => {
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pick = n => Math.floor(random() * n);
  for (let round = 0; round < 60; round += 1) {
    const rows = Array.from({ length: 1 + pick(5) }, (_, i) => {
      const sent = Number((1 + random() * 40).toFixed(3)), price = Number((100 + random() * 900).toFixed(2)), stockQty = Number((sent * 0.91).toFixed(3)), first = Number((stockQty * random()).toFixed(3));
      const c = consignment({ id: 'k' + i, partner: 'Bayi ' + pick(3), sentQty: sent, stockQty, unitPrice: price, total: Number((sent * price).toFixed(2)), packageCount: Math.ceil(sent / 5),
        stockMovements: [{ stockId: 'a', category: 'Zeytinyağı', qty: first, cost: 200 }, { stockId: 'b', category: 'Zeytinyağı', qty: Number((stockQty - first).toFixed(3)), cost: 215.5 }].filter(m => m.qty > 0) });
      for (let sold = 0, step = 0; step < 4; step += 1) { sold = Math.min(sent, Number((sold + random() * sent / 3).toFixed(3))); L.setConsignmentSold(c, sold, '2026-1' + pick(3) + '-0' + (1 + pick(9))); }
      L.setConsignmentPaid(c, Number((random() * sent * price).toFixed(2)), '2026-12-0' + (1 + pick(9)));
      return c;
    });
    const s = state(rows, { orders: [{ id: 'o1', customer: 'Bayi 1', product: 'Zeytinyağı', delivery: 'Teslim Edildi', stockDeducted: true, orderDate: '2026-11-03', saleTotal: 2000, payment: 'Ödenmedi', pkgCost: 100,
      lines: [{ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', unitPrice: 400, pkg: '5L Teneke', pkgCount: 1, pkgCostSnapshot: 100, saleToStockFactorSnapshot: 0.91 }], stockMovements: [{ stockId: 'a', category: 'Zeytinyağı', qty: 4.55, cost: 200 }] }] });
    const sales = L.salesRecords(s), f = L.calculateSalesFinancials(sales), expected = 2000 + total(rows, c => L.consignmentMoney(c).soldValue), d = Analytics.compute(s, { period: 'all' });
    near(f.revenue, expected); near(d.revenue, expected);
    assert.equal(f.costDataComplete, true); assert.equal(d.costComplete, true);
    near(total(L.aggregateProductProfitability(sales, [], [], s.pkgCosts, []), x => x.revenue), expected);
    near(total(L.aggregateProductProfitability(sales, [], [], s.pkgCosts, []), x => x.profit), f.netProfit, 0.01);
    near(total(L.aggregateDailySales(sales), x => x.revenue), expected);
    near(total(Object.values(d.customers), x => x.revenue), expected, 0.02);
    near(f.collected + f.receivable, expected);
    near(f.receivable, 2000 + total(rows, c => L.consignmentMoney(c).due));
    near(total(L.cashRecords(s), o => total(L.getOrderPayments(o), p => p.amount)), total(rows, c => L.consignmentMoney(c).paid));
    near(d.grossProfit, f.salesProfit, 0.02);
    for (const c of rows) {
      const own = L.consignmentRecords(c, s).sales;
      near(total(own, o => total(o.stockMovements, m => m.qty)), c.soldQty * 0.91, 0.0021);
      assert.ok(total(own, o => o.pkgCount) <= c.packageCount);
    }
    const report = Analytics.report(s, { type: 'ozet', today: NOW });
    near(report.totals[0][1], expected);
  }
});

const click = (harness, attribute, key, id) => harness.el('consList').handlers.click({ target: { closest: selector => selector === '[' + attribute + ']' ? { dataset: { [key]: id } } : null } });
const seed = (c, extra = {}) => ({ stock: [{ id: 'a', name: 'Parti A', category: 'Zeytinyağı', qty: 10, cost: 200 }, { id: 'b', name: 'Parti B', category: 'Zeytinyağı', qty: 30, cost: 210 }],
  pkgStock: { '5L Teneke': 10, '5L PET Şişe': 10 }, pkgCosts: { '5L Teneke': 100, '5L PET Şişe': 60 }, consignments: [c], orders: [], procurements: [], customers: [], oilKgPerLiter: 0.91, ...extra });

test('ekran: satış girişi ciroyu, alacağı ve müşteri hesabını birlikte değiştirir; ödeme tek dokunuştur', () => {
  const h = createHarness(seed(consignment()), NOW);
  assert.match(h.el('kpiRevenue').textContent, /₺0,00/);
  h.setPromptResponses(['5', '2026-12-10']);
  click(h, 'data-cons-sold', 'consSold', 'k1');
  assert.deepEqual(h.getState().consignments[0].sales, [{ date: '2026-12-10', qty: 5 }]);
  assert.match(h.el('kpiRevenue').textContent, /2\.000,00/);
  assert.match(h.el('todayReceivable').textContent, /2\.000,00/);
  assert.match(h.el('consList').innerHTML, /Kalan alacak: <strong>₺2\.000,00/);
  click(h, 'data-cons-paid', 'consPaid', 'k1');
  const paid = h.getState().consignments[0];
  assert.deepEqual([paid.payment, paid.payments.map(p => p.amount)], ['Ödendi', [2000]]);
  assert.match(h.el('kpiCollected').textContent, /Tahsilat: ₺2\.000,00 · Kalan: ₺0,00/);
  click(h, 'data-cons-paid', 'consPaid', 'k1');
  assert.equal(h.getState().consignments[0].payments.length, 1, 'ikinci dokunuş ikinci ödeme yazmaz');
  h.setPromptResponses(['8', '2026-09-01']);
  click(h, 'data-cons-sold', 'consSold', 'k1');
  assert.equal(h.getState().consignments[0].soldQty, 5, 'satış, teslim tarihinden önce olamaz');
});

test('ekran: ambalaj değişince bayiden dönen ambalaj ikinci kez stoğa eklenmez', () => {
  // 20 L çıktı, 5 L satıldı, 15 L ve 3 teneke geri alındı: bayide yalnız 1 teneke kaldı.
  const h = createHarness(seed(consignment({ soldQty: 5, returnedQty: 15, returnedPackageCount: 3, returnedStockMovements: [{ stockId: 'a', category: 'Zeytinyağı', qty: 0.45, cost: 200 }, { stockId: 'b', category: 'Zeytinyağı', qty: 13.2, cost: 210 }] })), NOW);
  const names = ['Örnek Bayi', '2026-10-01'];
  h.setPromptResponses([...names, '6', '4', '5', '400', '1', '1', '1']);
  click(h, 'data-cons-edit', 'consEdit', 'k1');
  const s = h.getState();
  assert.equal(s.consignments[0].package, '5L PET Şişe');
  assert.deepEqual([s.pkgStock['5L Teneke'], s.pkgStock['5L PET Şişe'], s.consignments[0].returnedPackageCount], [11, 9, 3]);
  assert.equal(s.consignments[0].packageUnitCostSnapshot, 60);
});

test('ekran: düzeltmede satış artarsa yeni bölüm ödenmiş sayılmaz, fiyat düzeltmesi ödenen miktarı korur', () => {
  const start = () => createHarness(seed(consignment({ soldQty: 5, sales: [{ date: '2026-10-20', qty: 5 }], payment: 'Ödendi', payments: [{ id: 'p', date: '2026-10-25', amount: 2000 }] })), NOW);
  const edit = (sold, price, ...payment) => {
    const h = start();
    h.setPromptResponses(['Örnek Bayi', '2026-10-01', '7', '4', sold, price, '1', ...payment, '1']);
    click(h, 'data-cons-edit', 'consEdit', 'k1');
    assert.equal(h.getState().consignments[0].package, '5L Teneke');
    const money = L.consignmentMoney(h.getState().consignments[0]);
    return [money.paid, money.due, money.status];
  };
  assert.deepEqual(edit('8', '400', '2'), [2000, 1200, 'Kısmen Ödendi']);
  assert.deepEqual(edit('5', '380', '2'), [1900, 0, 'Ödendi']);
  assert.deepEqual(edit('5', '400', '1'), [0, 2000, 'Ödenmedi']);
  assert.deepEqual(edit('5', '400', '3', '750'), [750, 1250, 'Kısmen Ödendi']);
  assert.deepEqual(edit('5', '400', '3', '9000'), [2000, 0, 'Ödendi'], 'toplam bedeli aşan ödeme kabul edilmez');
});

test('ekran: yanlış kayıt silinince satış, ürün ve ambalaj tümüyle geri alınır; doğru satış ciroda kalır', () => {
  const start = () => createHarness(seed(consignment({ soldQty: 12, sales: [{ date: '2026-11-15', qty: 12 }] })), NOW);
  const wrong = start(); wrong.setPromptResponses(['2']); click(wrong, 'data-cons-delete', 'consDelete', 'k1');
  let s = wrong.getState();
  assert.deepEqual([s.consignments.length, s.stock[0].qty, s.stock[1].qty, s.pkgStock['5L Teneke']], [0, 15, 43.2, 14]);
  const right = start(); right.setPromptResponses(['1']); click(right, 'data-cons-delete', 'consDelete', 'k1');
  s = right.getState();
  assert.deepEqual([s.consignments[0].soldQty, s.consignments[0].returnedQty, s.stock[0].qty, s.stock[1].qty, s.pkgStock['5L Teneke']], [12, 8, 10, 37.28, 11]);
  assert.match(right.el('kpiRevenue').textContent, /4\.800,00/);
});

test('ekran: kurtarılmış kayıt tek dokunuşla ciroya katılır ve çıkarılır', () => {
  const h = createHarness(seed(consignment({ soldQty: 20, historicalRecovered: true, payment: 'Ödendi', payments: undefined })), NOW);
  assert.match(h.el('kpiRevenue').textContent, /₺0,00/);
  assert.match(h.el('consList').innerHTML, /Bu satış ciroya katılmıyor/);
  click(h, 'data-cons-count', 'consCount', 'k1');
  assert.match(h.el('kpiRevenue').textContent, /8\.000,00/);
  click(h, 'data-cons-count', 'consCount', 'k1');
  assert.match(h.el('kpiRevenue').textContent, /₺0,00/);
});

test('ekran: iadeden sonra satış azaltılırsa kalan ürün ikinci iadede bütün ambalajıyla döner', () => {
  const h = createHarness(seed(consignment({ soldQty: 10, sales: [{ date: '2026-11-15', qty: 10 }] })), NOW);
  click(h, 'data-cons-return', 'consReturn', 'k1');
  assert.deepEqual([h.getState().consignments[0].returnedPackageCount, h.getState().pkgStock['5L Teneke']], [2, 12]);
  h.setPromptResponses(['0', '2026-12-10']);
  click(h, 'data-cons-sold', 'consSold', 'k1');
  click(h, 'data-cons-delete', 'consDelete', 'k1');
  const s = h.getState();
  assert.deepEqual([s.consignments.length, s.pkgStock['5L Teneke'], s.stock[0].qty, s.stock[1].qty], [0, 14, 15, 43.2]);
});

test('eski haftalık kapanış değişmez; süren haftanın raporu bayi satışını ayrı satırda gösterir', () => {
  const closed = { week: '2026-W47', revenue: 100, collected: 100, receivable: 0, orderCount: 1, autoClosed: true };
  const h = createHarness(seed(consignment({ soldQty: 7, sales: [{ date: '2026-11-18', qty: 5 }, { date: '2026-12-18', qty: 2 }] }), { weeklyClosings: [closed], activeWeek: '2026-W51' }), NOW);
  assert.equal(h.getState().weeklyClosings[0].revenue, 100);
  assert.match(h.el('weekReceiptPreview').textContent, /Teslim edilen sipariş: 0\nBayi konsinye satışı: ₺800,00 \(ciroya dahil\)\nCiro: ₺800,00/);
});

const dealerOrder = (extra = {}) => ({ id: 'd1', customer: 'Örnek Bayi', dealerSale: true, dealerName: 'Örnek Bayi', note: 'Bayi net satışı', delivery: 'Teslim Edildi', deliveryDate: '2026-12-10', orderDate: '2026-12-10', stockDeducted: true,
  product: 'Zeytinyağı', productId: 'prd_oil', saleTotal: 4000, collectedAmount: 1000, payment: 'Kısmen Ödendi', payments: [{ id: 'p1', date: '2026-12-11', amount: 1000 }], paymentTerm: 'Peşin', dueDate: '', pkgCost: 120, pkgCount: 2,
  lines: [{ product: 'Zeytinyağı', productId: 'prd_oil', qty: 10, qtyUnit: 'L', saleUnitSnapshot: 'L', saleToStockFactorSnapshot: 0.91, pkg: '5L PET Şişe', pkgCount: 2, pkgCostSnapshot: 60 * 2, packageIsPackagingSnapshot: true, unitPrice: 400, listUnitPriceSnapshot: 425 }],
  stockMovements: [{ stockId: 'a', category: 'Zeytinyağı', productId: 'prd_oil', qty: 9.1, cost: 200 }], ...extra });
const dealerSeed = (orders, extra = {}) => seed(consignment(), { consignments: [], orders, customers: [{ id: 'c1', name: 'Örnek Bayi', note: 'Bayi' }], ...extra });
const pkgNo = (_, name) => ({ '5L PET Şişe': '6', '5L Teneke': '7' })[name]; // Zeytinyağının ambalaj listesindeki sıra.
const editDealer = (h, answers) => { h.setPromptResponses(answers); click(h, 'data-dealer-direct-edit', 'dealerDirectEdit', 'd1'); return h.getState(); };

test('bayi net satışı: yanlış seçilen PET şişe tenekeye çevrilir; ambalaj stoğu ve maliyeti düzelir, ürün, tutar ve tahsilat aynı kalır', () => {
  const h = createHarness(dealerSeed([dealerOrder()]), NOW);
  assert.match(h.el('consList').innerHTML, /5L PET Şişe/);
  assert.match(h.el('consList').innerHTML, /data-dealer-direct-edit="d1"/);
  const s = editDealer(h, ['Örnek Bayi', '2026-12-10', pkgNo(h, '5L Teneke'), '2', '400', '1', '3', '1000']), o = s.orders[0];
  assert.equal(h.el('toast').textContent, 'Bayi satışı düzeltildi; stok ve tutar güncellendi.');
  assert.deepEqual([s.orders.length, o.id, o.lines[0].pkg, o.lines[0].qty, o.lines[0].unitPrice, o.saleTotal, o.pkgCost], [1, 'd1', '5L Teneke', 10, 400, 4000, 200]);
  assert.deepEqual([s.pkgStock['5L PET Şişe'], s.pkgStock['5L Teneke'], s.stock[0].qty, s.stock[1].qty], [12, 8, 10, 30]);
  assert.deepEqual([o.dealerSale, o.dealerName, o.delivery, o.deliveryDate, o.payment, o.collectedAmount, o.payments.map(p => p.date)], [true, 'Örnek Bayi', 'Teslim Edildi', '2026-12-10', 'Kısmen Ödendi', 1000, ['2026-12-11']]);
  assert.equal(JSON.stringify(o).includes('sourceIndex'), false);
  h.el('undoSaveBtn').handlers.click();
  assert.deepEqual([h.getState().orders[0].lines[0].pkg, h.getState().pkgStock['5L Teneke']], ['5L PET Şişe', 10], 'geri al düzeltmeyi tümüyle geri alır');
});

test('bayi net satışı: yetersiz ambalajda hiçbir şey değişmez ve sonraki normal siparişe bayi bilgisi geçmez', () => {
  const h = createHarness(dealerSeed([dealerOrder()], { pkgStock: { '5L Teneke': 1, '5L PET Şişe': 10 } }), NOW), before = JSON.stringify(h.getState());
  editDealer(h, ['Yeni Bayi', '2026-12-10', pkgNo(h, '5L Teneke'), '2', '400', '1', '3', '1000']);
  assert.match(h.el('toast').textContent, /5L Teneke ambalaj stoğu yetersiz \(1 \/ 2\).*Düzeltme uygulanmadı/);
  assert.equal(JSON.stringify(h.getState()), before);
  for (const answers of [['', '2026-12-10'], ['Örnek Bayi', 'dün'], ['Örnek Bayi', '2026-12-10', '99'], ['Örnek Bayi', '2026-12-10', '1', '0'], ['Örnek Bayi', '2026-12-10', '1', '2', '0'], ['Örnek Bayi', '2026-12-10', pkgNo(h, '5L PET Şişe'), '2', '400', '2', ''], ['Örnek Bayi', '2026-12-10', pkgNo(h, '5L PET Şişe'), '2', '400', '1', '3', '9000']]) {
    editDealer(h, answers);
    assert.equal(JSON.stringify(h.getState()), before, answers.join('|'));
  }
  h.el('orderCustomer').value = 'Örnek Bayi';
  h.el('orderForm').handlers.submit({ preventDefault() {}, target: h.el('orderForm') });
  const s = h.getState();
  assert.deepEqual([s.orders.length, s.orders[0].dealerSale, s.orders[1].dealerSale], [2, undefined, true]);
});

test('bayi net satışı: ad, tarih, miktar, vade ve ödeme düzeltilir; silinince ürün ve ambalaj stoğa döner', () => {
  const h = createHarness(dealerSeed([dealerOrder()]), NOW);
  let s = editDealer(h, ['Yeni Bayi', '2026-12-08', pkgNo(h, '5L PET Şişe'), '3', '380', '2', '2027-01-15', '2']), o = s.orders[0];
  assert.deepEqual([o.customer, o.dealerName, o.orderDate, o.deliveryDate, o.lines[0].qty, o.saleTotal, o.payment, o.collectedAmount, o.paymentTerm, o.dueDate], ['Yeni Bayi', 'Yeni Bayi', '2026-12-08', '2026-12-08', 15, 5700, 'Ödendi', 5700, 'Vadeli', '2027-01-15']);
  assert.ok(s.customers.some(c => c.name === 'Yeni Bayi' && c.note === 'Bayi'));
  assert.equal(s.pkgStock['5L PET Şişe'], 9);
  near(s.stock[0].qty + s.stock[1].qty, 40 + 9.1 - 13.65);
  click(h, 'data-dealer-direct-delete', 'dealerDirectDelete', 'd1');
  s = h.getState();
  assert.deepEqual([s.orders.length, s.pkgStock['5L PET Şişe']], [0, 12]);
  near(s.stock[0].qty + s.stock[1].qty, 49.1);
});

test('konsinye: tenekeye çevirmede ambalaj yetmezse kaç adet eksik olduğu yazılır ve kayıt değişmez', () => {
  const h = createHarness(seed(consignment({ package: '5L PET Şişe' }), { pkgStock: { '5L Teneke': 1, '5L PET Şişe': 0 } }), NOW), before = JSON.stringify(h.getState());
  h.setPromptResponses(['Örnek Bayi', '2026-10-01', '7', '4', '0', '400', '1', '1', '1']);
  click(h, 'data-cons-edit', 'consEdit', 'k1');
  assert.match(h.el('toast').textContent, /5L Teneke stoğu yetersiz: 4 adet gerekiyor, stokta 1 var/);
  assert.equal(JSON.stringify(h.getState()), before);
});

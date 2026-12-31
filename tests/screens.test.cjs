'use strict';
// Ekran işlevleri: çakışma seçimi, ayrıntı pencereleri, Analiz Merkezi çizimleri, düzeltme penceresi.
// Hesapların kendisi app-logic ve analytics testlerindedir; burada ekrana ulaşan sonuç denenir.
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const Logic = require('../app-logic.js');
globalThis.HasatLogic = Logic;
const Analytics = require('../analytics-engine.js');

// Uygulama düzeneği runtime-smoke testindekiyle aynıdır; testleri iki kez çalıştırmamak için yalnız düzenek alınır.
const smoke = fs.readFileSync(path.join(__dirname, 'runtime-smoke.test.cjs'), 'utf8');
const createHarness = new Function('require', '__dirname', smoke.slice(0, smoke.indexOf("\ntest('")) + '\nreturn createHarness;')(require, __dirname);

const NOW = new Date('2026-12-23T09:00:00Z');
const order = (id, date, qty, price, extra = {}) => ({
  id, customer: 'Ali', product: 'Zeytinyağı', delivery: 'Teslim Edildi', stockDeducted: true, orderDate: date, deliveryDate: date, saleTotal: qty * price,
  payment: 'Ödenmedi', collectedAmount: 0, pkgCost: qty / 5 * 145, shippingCost: 0,
  lines: [{ product: 'Zeytinyağı', productId: 'prd_oil', qty, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: qty / 5, unitPrice: price, pkgCostSnapshot: qty / 5 * 145, saleToStockFactorSnapshot: 0.91 }],
  stockMovements: [{ stockId: 'b1', category: 'Zeytinyağı', productId: 'prd_oil', product: 'Zeytinyağı', qty: Number((qty * 0.91).toFixed(3)), cost: 200 }], ...extra
});
const seed = extra => ({
  schemaVersion: 12, customers: [{ id: 'c1', name: 'Ali', phone: '0532 000 00 00' }, { id: 'c2', name: 'Veli' }], minStockThreshold: 25, pkgAlertThreshold: 5,
  procurements: [{ id: 'p1', supplier: 'Üretici', product: 'Zeytinyağı', productId: 'prd_oil', qty: 200, goodsCost: 40000, shipCost: 0, pkgCost: 0, supplierPaidAmount: 30000, procurementDate: '2026-09-01', batchCode: 'ZY01', stockBatchId: 'b1', stockQtyAdded: 200, harvestYear: 2026, acidity: 0.4 }],
  stock: [{ id: 'b1', name: 'ZY01', batchCode: 'ZY01', category: 'Zeytinyağı', productId: 'prd_oil', qty: 100, cost: 200, procurementId: 'p1' }],
  pkgStock: { '5L Teneke': 40 }, pkgCosts: { '5L Teneke': 145 }, tasks: [{ id: 't1', text: 'Depoyu düzenle', done: false }],
  orders: [order('o1', '2026-12-20', 20, 400), order('o2', '2026-12-10', 10, 390, { customer: 'Veli', payment: 'Ödendi', collectedAmount: 3900 })], ...extra
});
// İlk kayıt örnek veriyi bugünkü şemaya taşır; karşılaştırmalar o hâlden başlar.
const boot = extra => { const h = createHarness(seed(extra), NOW); h.context.saveState(); return h; };
const text = node => [node.textContent, ...(node.children || []).map(text)].filter(Boolean).join(' | ');
const detail = h => text({ children: h.el('dashboardDetailRows').children });
const toast = h => h.el('toast').textContent;
const settle = () => new Promise(resolve => setImmediate(resolve));

/* ---------- İki cihaz çakışması ---------- */
function conflicted(extra = {}) {
  const h = boot(), calls = [], sync = { conflict: true };
  const cloud = { ...h.getState(), orders: [order('o1', '2026-12-20', 25, 400)] };
  h.window.hasatCloudSync = {
    getSyncState: () => sync,
    readCloudRow: async () => ({ payload: cloud, revision: 7, updated_at: '2026-12-22T10:00:00Z' }),
    resolveConflict: async (choice, revision) => { calls.push([choice, revision]); sync.conflict = false; }, ...extra
  };
  return { h, calls, sync };
}

test('çakışma ekranı farkları okur ve seçimi okunan bulut sürümüyle gönderir', async () => {
  for (const [button, choice, message] of [['useDeviceBtn', 'device', /Bu cihazdaki kayıt buluta gönderildi/], ['useCloudBtn', 'cloud', /Buluttaki kayıt alındı/]]) {
    const { h, calls } = conflicted(), before = h.getStorageItem('hasatdefter_bulut_v1');
    h.context.renderStorageNotice();
    assert.equal(h.el('storageNotice').classList.contains('hidden'), false, 'uyarı görünür');
    assert.match(h.el('storageNoticeText').textContent, /başka bir cihazda farklı kayıt/);
    const reading = h.context.loadConflictView();
    // Farklar okunmadan seçim yapılamaz.
    assert.equal(h.el(button).disabled, true);
    h.el(button).handlers.click();
    assert.deepEqual(calls, []);
    await reading;
    assert.equal(h.el(button).disabled, false);
    h.el(button).handlers.click();
    await settle();
    assert.match(h.el('cloudConflictInfo').textContent, /fark var/);
    assert.match(h.el('cloudConflictList').innerHTML, /Ali/, 'değişen sipariş listelenir');
    assert.match(h.el('cloudConflictList').innerHTML, /Veli/, 'bulutta olmayan sipariş listelenir');
    assert.deepEqual(calls, [[choice, 7]]);
    assert.match(toast(h), message);
    assert.equal(h.getStorageItem('hasatdefter_bulut_v1'), before, 'ekran kaydı kendisi değiştirmez');
  }
});

test('çakışma farkları okunamazsa seçim gönderilmez; seçim reddedilirse farklar yeniden okunur', async () => {
  const offline = conflicted({ readCloudRow: async () => { throw new Error('internet yok'); } });
  await offline.h.context.loadConflictView();
  assert.match(offline.h.el('cloudConflictInfo').textContent, /Farklar okunamadı: internet yok/);
  await offline.h.context.resolveCloudConflict('cloud');
  assert.deepEqual(offline.calls, []);
  let reads = 0;
  const row = { payload: seed(), revision: 9 };
  const { h } = conflicted({ readCloudRow: async () => { reads += 1; return row; }, resolveConflict: async () => { throw new Error('Bulut kaydı bu arada değişti.'); } });
  await h.context.loadConflictView();
  await h.context.resolveCloudConflict('device');
  await settle();
  assert.equal(toast(h), 'Bulut kaydı bu arada değişti.');
  assert.equal(reads, 2);
});

test('bulut penceresi güvenlik kopyalarıyla açılır', () => {
  const { h } = conflicted();
  h.el('cloudModal').classList.add('hidden');
  h.el('storageNoticeBtn').handlers.click();
  assert.equal(h.el('cloudModal').classList.contains('hidden'), false);
});

/* ---------- Ayrıntı pencereleri ---------- */
test('sipariş, parti ve ürün ayrıntıları kayıttaki tutarları gösterir ve kaydı değiştirmez', () => {
  const h = boot(), before = h.getStorageItem('hasatdefter_bulut_v1'), c = h.context;
  h.el('dashboardDetailModal').classList.add('hidden');
  c.showOrderDashboardDetail('o1');
  assert.equal(h.el('dashboardDetailModal').classList.contains('hidden'), false);
  assert.match(h.el('dashboardDetailTitle').textContent, /Ali/);
  // 20 L × 400 = 8.000; ürün 18,2 kg × 200 = 3.640; ambalaj 4 × 145 = 580; kâr 3.780.
  for (const value of ['₺8.000,00', '₺3.640,00', '₺580,00', '₺3.780,00']) assert.ok(detail(h).includes(value), value);
  c.showStockBatchDetail('b1');
  assert.match(detail(h), /Hasat yılı \| 2026/);
  assert.match(detail(h), /Tedarikçi borcu \| ₺10\.000,00/);
  assert.match(detail(h), /Kalan stok değeri/);
  assert.match(detail(h), /Bu parti kimlere gitti \| 2 müşteri, 2 çıkış, toplam 27,3 kg/);
  c.showProductDashboardDetail('Zeytinyağı');
  assert.match(detail(h), /Satış \| 2 sipariş/);
  assert.match(detail(h), /Toplam ciro \| ₺11\.900,00/);
  c.showProductDashboardDetail('Olmayan ürün');
  assert.match(detail(h), /kârlılık kaydı bulunamadı/);
  h.el('dashboardDetailModal').handlers.click({ target: h.el('dashboardDetailModal') });
  assert.equal(h.el('dashboardDetailModal').classList.contains('hidden'), true);
  assert.equal(h.getStorageItem('hasatdefter_bulut_v1'), before);
});

test('kart ayrıntıları ile kartın kendisi aynı tutarı gösterir', () => {
  const h = boot(), c = h.context;
  for (const [key, card] of [['stockValue', 'kpiStockValue'], ['netProfit', 'kpiNetProfit'], ['margin', 'kpiMargin'], ['revenue', 'kpiRevenue'], ['tasks', 'kpiOpenTasks']]) {
    c.openDashboardDetail('Ayrıntı', c.dashboardDetailRows(key));
    const hero = h.el('dashboardDetailRows').children[0].children[1].textContent;
    assert.equal(hero.replace(/,(\d)\d*$/, ',$1'), h.el(card).textContent.replace(/,(\d)\d*$/, ',$1'), key);
  }
});

/* ---------- Ekran yenileme: her bölüm kendi dosyasında ---------- */
test('ekran yenilenince stok, görev, hesaplayıcı ve uyarı sınırları birlikte güncellenir', () => {
  const h = boot({ calc: { raw: 100, pack: 20, label: 5, shipping: 25, price: 200 } });
  assert.equal(h.el('kpiStockValue').textContent, '₺25.800,00'); // 100 kg × 200 + 40 × 145
  assert.match(h.el('stockTableBody').innerHTML, /data-stock-batch="b1"/);
  assert.match(h.el('stockSummaryGrid').innerHTML, /₺20\.000,00/);
  assert.match(h.el('overviewStockList').innerHTML, /ZY01/);
  assert.match(h.el('taskList').innerHTML, /Depoyu düzenle/);
  assert.match(h.el('overviewTaskList').innerHTML, /Depoyu düzenle/);
  assert.equal(h.el('outNetProfit').textContent, '₺50,00');
  assert.equal(h.el('alertProductMin').value, '25');
  assert.equal(h.el('alertPkgMin').value, '5');
  assert.equal(h.el('oilKgPerLiterInput').value, '0.910');
  h.el('alertProductMin').handlers.change({ target: { value: '150' } });
  assert.match(h.el('stockTableBody').innerHTML, /text-amberwarm-700 font-semibold/, 'sınırın altındaki stok işaretlenir');
});

/* ---------- Analiz Merkezi ---------- */
function analysis(extra) {
  const h = boot(extra), charts = [];
  h.window.HasatAnalytics = Analytics;
  h.context.Chart = class { constructor(canvas, config) { charts.push(config); } destroy() {} };
  h.context.Chart.defaults = { font: {}, animation: {}, plugins: { legend: { labels: {} }, tooltip: {} } };
  h.context.matchMedia = () => ({ matches: false });
  h.el('analysisPeriod').value = 'all';
  return { h, charts };
}

test('Analiz Merkezi bölümleri hatasız çizilir ve satış tutarını kayıttan okur', () => {
  const { h, charts } = analysis(), c = h.context;
  const painted = () => [...h.elements.values()].map(el => el.innerHTML + el.textContent).join('\n');
  for (const view of ['ozet', 'satis', 'urun', 'musteri', 'soru', 'rapor']) assert.doesNotThrow(() => c.setAnalysisView(view), view);
  assert.match(painted(), /11\.900/);
  assert.ok(charts.length > 0, 'grafikler çizilir');
  assert.match(h.el('customerAnalyticsBody').innerHTML, /Veli[\s\S]*₺3\.900,00/);
  const daily = c.dailyAnalyticsRows();
  assert.equal(daily.reduce((sum, row) => sum + (Number(row.revenue) || 0), 0), 11900);
});

test('müşteri tablosu süzgeci yalnız tabloyu yeniden çizer', () => {
  const { h } = analysis();
  h.context.renderCustomerAnalytics();
  const waste = h.el('wasteList');
  waste.innerHTML = 'dokunulmadı';
  h.el('customerAnalyticsSearch').value = 'veli';
  h.el('customerAnalyticsSearch').handlers.input();
  assert.match(h.el('customerAnalyticsBody').innerHTML, /Veli/);
  assert.doesNotMatch(h.el('customerAnalyticsBody').innerHTML, />Ali</);
  assert.equal(waste.innerHTML, 'dokunulmadı');
});

test('denetim bulgusu ve gösterge ayrıntıları okunur metin verir', () => {
  const { h } = analysis(), c = h.context, data = Analytics.compute(h.getState(), { period: 'all' });
  for (const key of ['revenue', 'grossProfit', 'collected', 'receivable', 'stockValue', 'supplierDebt', 'packageValue']) {
    const rows = c.analyticsKpiDetail(key, data);
    assert.ok(rows.length && !/undefined|NaN/.test(JSON.stringify(rows)), key);
  }
  const issue = { severity: 'high', message: 'Tedarikçi borcu negatif' }, explained = c.analyticsAuditExplanation(issue);
  assert.ok(explained.title && explained.reason && explained.next);
  assert.equal(typeof c.plainAuditText(issue.message), 'string');
});

/* ---------- Düzeltme penceresi ve müşteri ---------- */
test('düzeltme penceresi yazılan değeri kaydeder, hatalı telefonda kapanmaz', () => {
  const h = boot(), c = h.context;
  c.HTMLElement = class {}; // Gerçek sayfadaki gibi soru kutusu yerine pencere açılır.
  h.el('formDialog').classList.add('hidden');
  c.editCustomer({ name: 'Ali', record: h.getState().customers[0] });
  assert.equal(h.el('formDialog').classList.contains('hidden'), false);
  assert.match(h.el('formDialogFields').innerHTML, /value="0532 000 00 00"/);
  const save = (phone, address) => { h.el('formDialogField_phone').value = phone; h.el('formDialogField_address').value = address; h.el('formDialogForm').handlers.submit({ preventDefault() {} }); };
  save('123', 'Çarşı 1');
  assert.match(toast(h), /Telefon numarası tanınmadı/);
  assert.equal(h.el('formDialog').classList.contains('hidden'), false);
  save('0533 000 00 00', 'Çarşı 1');
  assert.equal(h.el('formDialog').classList.contains('hidden'), true);
  const saved = h.getState().customers.find(row => row.name === 'Ali');
  assert.deepEqual([saved.phone, saved.address, saved.id], ['0533 000 00 00', 'Çarşı 1', 'c1']);
});

test('aranacak müşteri: mesaj son siparişi anar, "Görüştüm" yalnız görüşme gününü yazar', () => {
  const orders = ['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'].map((day, i) => order('k' + i, day, 10, 400));
  const h = boot({ orders }), opened = [];
  h.window.open = url => { opened.push(decodeURIComponent(url)); };
  const key = Logic.customersToCall(h.getState(), '2026-12-23')[0]?.key ?? Logic.customerKey('Ali');
  h.context.messageCustomer(key);
  assert.equal(opened.length, 1);
  assert.match(opened[0], /905320000000[\s\S]*01\.11\.2026 tarihinde Zeytinyağı 10 L/);
  const before = h.getState();
  h.context.markCustomerCalled(key);
  const after = h.getState();
  assert.equal(after.customers[0].lastContactAt, '2026-12-23');
  assert.deepEqual(after.orders, before.orders);
  assert.deepEqual(after.stock, before.stock);
});

/* ---------- Küçük yardımcılar ---------- */
test('stok listesi Excel için ondalık virgülle iner', async () => {
  const h = boot();
  h.context.exportCSV();
  const csv = await h.getCreatedBlobs().at(-1).text();
  assert.match(csv, /ZY01"?;"?Zeytinyağı"?;"?100"?;"?kg"?;"?200"?;"?20000/);
});

test('görünüm tercihi iş kaydını değiştirmez; menü ve takvim yenileme hatasızdır', () => {
  const h = boot(), before = h.getState();
  h.context.setViewPreference('orderPeriod', '7d');
  assert.deepEqual({ ...h.getState(), orderPeriod: before.orderPeriod }, before);
  assert.equal(h.getState().orderPeriod, '7d');
  h.context.setNavOpen(true);
  assert.equal(h.el('navMoreBtn').getAttribute('aria-expanded'), 'true');
  h.context.refreshWeeklyCalendar();
  assert.match(h.context.draftLineRestText({ qty: 20, deliverNow: 5 }, 'L'), /^Kalan: 15/);
  h.context.copyText('x', 'tamam');
  assert.match(toast(h), /Kopyalama başarısız/);
});

test('ambalaj hacmi tek tablodan okunur; poşet fire çıkışında elle, konsinyede 5 kg sayılır', () => {
  const sizes = { '750 ml Cam Şişe': 0.75, '1L Cam Şişe': 1, '1L PET Şişe': 1, '3L PET Şişe': 3, '3L Teneke': 3, '5L PET Şişe': 5, '5L Teneke': 5,
    '500g Sızdırmaz Kap': 0.5, '1 kg Sızdırmaz Kap': 1, '2 kg Sızdırmaz Kap': 2, 'Ambalajsız': 0, '80L İade Bidon': 0, 'Bilinmeyen kap': 0 };
  const h = boot();
  for (const [name, size] of Object.entries(sizes)) {
    assert.equal(Logic.knownPackageCapacity(name), size, name);
    assert.equal(h.context.wastePackageCapacity(name), size, name);
  }
  assert.equal(Logic.knownPackageCapacity('Poşet'), 5);
  assert.equal(h.context.wastePackageCapacity('Poşet'), 0);
  assert.equal(Logic.knownPackageCapacity(undefined), 0);
});

test('gider kaydedilince liste ve bildirim hemen görünür; kayıt yazılamazsa form boşalmaz', () => {
  const h = boot(), put = values => { for (const [id, value] of Object.entries(values)) h.el(id).value = value; };
  const submit = () => h.el('operatingExpenseForm').handlers.submit({ preventDefault() {} });
  put({ operatingExpenseDate: '2026-12-22', operatingExpenseName: 'Kira', operatingExpenseAmount: '500', operatingExpenseNote: '' });
  submit();
  assert.deepEqual([h.getState().operatingExpenses.length, toast(h), h.el('operatingExpenseDate').value], [1, 'Gider kaydedildi.', '2026-12-23']);
  assert.match(h.el('operatingExpenseHistory').innerHTML, /Kira/);
  h.localStorage.full = true;
  put({ taskInput: 'Ara' });
  h.el('taskForm').handlers.submit({ preventDefault() {} });
  assert.equal(h.el('taskInput').value, 'Ara');
  assert.match(toast(h), /kaydedilmedi/);
});

test('fiyat ve katsayı kutuları uygulanan değeri gösterir; ürün tanımı geride kalmaz', () => {
  const h = boot(), change = (id, value) => { h.el(id).value = value; h.el(id).handlers.change({ target: h.el(id) }); };
  const oil = () => h.getState().productCatalog.find(item => item.id === 'prd_oil');
  change('lpOilBulk', '450');
  change('lpOil', '500');
  assert.deepEqual([oil().bulkPrice, oil().price, h.el('lpOilBulk').value, h.el('lpOil').value], [450, 500, '450', '500']);
  assert.equal(h.context.getOrderListUnitPrice('Zeytinyağı', '5L Teneke', 5), 450);
  change('oilKgPerLiterInput', '0.92');
  assert.deepEqual([h.getState().oilKgPerLiter, oil().saleToStockFactor], [0.92, 0.92]);
  change('oilKgPerLiterInput', '3');
  assert.deepEqual([h.getState().oilKgPerLiter, h.el('oilKgPerLiterInput').value], [0.92, '0.920']);
});

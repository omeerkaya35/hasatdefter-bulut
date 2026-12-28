'use strict';
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const Logic = require('../app-logic.js');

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
  const h = createHarness(seed({ stock: [{ id: 'b1', name: 'ZY1', category: '<b>Yağ</b>', qty: 20, cost: 200 }] }), NOW);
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

const promise = (id, customer, promisedDate, extra = {}) => order(id, '2026-12-18', 10, 400, { customer, ...waiting, ...(promisedDate ? { promisedDate } : {}), ...extra });
const clickList = (h, dataset) => h.el('deliveryList').handlers.click({ target: { closest: () => ({ dataset }) } });

test('teslimat listesi: bugünün listesi gecikenleri içerir, yüklenecek ve tahsil edilecek toplamı doğrudur', () => {
  const orders = [promise('bugun', 'Veli', '2026-12-23', { collectedAmount: 1000, payment: 'Kısmen Ödendi' }), promise('gec', 'Ali', '2026-12-21'), promise('yarin', 'Ali', '2026-12-24'), promise('belirsiz', 'Ali', ''), promise('bozuk', 'Ali', 'yakında'),
    order('teslim', '2026-12-18', 5, 400, { promisedDate: '2026-12-23' })];
  const list = Logic.deliveryList(orders, '2026-12-23', '2026-12-23'), ids = rows => rows.map(row => row.order.id);
  assert.deepEqual([ids(list.overdue), ids(list.due), ids(list.undated), list.overdue[0].late], [['gec'], ['bugun'], ['belirsiz', 'bozuk'], 2]);
  assert.deepEqual(list.load, [{ product: 'Zeytinyağı', pkg: '5L Teneke', unit: 'L', qty: 20, count: 4 }]);
  assert.equal(list.collect, 7000);
  assert.deepEqual(list.days, [{ date: '2026-12-23', count: 1 }, { date: '2026-12-24', count: 1 }]);
  const tomorrow = Logic.deliveryList(orders, '2026-12-24', '2026-12-23');
  assert.deepEqual([ids(tomorrow.planned), tomorrow.collect], [['yarin'], 4000]);

  const customers = [{ id: 'c1', name: 'Ali', phone: '0532 123 45 67', address: '<i>Örnek</i> Sokak 1' }, { id: 'c2', name: 'Veli' }];
  const h = createHarness(seed({ orders, customers }), NOW), body = () => h.el('deliveryListBody').innerHTML;
  assert.match(h.el('deliveryListSummary').textContent, /bugün 1 · 1 gecikmiş · 2 tarihsiz/);
  assert.match(body(), /2 gün gecikti[\s\S]*&lt;i&gt;Örnek&lt;\/i&gt; Sokak 1[\s\S]*tel:\+905321234567[\s\S]*5L Teneke × 4 — 20 L/);
  assert.match(h.el('todayDeliveries').innerHTML, /^<li><div><strong>Ali<\/strong><small>2 gün gecikti/);
  clickList(h, { deliveryDay: '2026-12-24' });
  assert.match(body(), /24\.12\.2026 teslimatları/);
  assert.doesNotMatch(body(), /gecikti|Tarihi belli olmayanlar/);
  // Çıktıda adres ve telefon yalnız istenirse yer alır; kayıtlara ve müşteri mesajına hiç yazılmaz.
  for (const [answer, visible] of [['hayir', false], ['evet', true]]) {
    h.setPromptResponses(['Örnek Çiftlik', '', answer]);
    h.el('deliveryListPrint').handlers.click();
    assert.match(h.el('printSheet').innerHTML, /24\.12\.2026 teslimatları/);
    assert.equal(/0532|Sokak/.test(h.el('printSheet').innerHTML), visible);
  }
  assert.doesNotMatch(JSON.stringify(h.getState().orders), /0532|Sokak/);
});

test('söz verilen tarih siparişte kaydedilir, değişir, silinir; sipariş gününden önce olamaz', () => {
  const h = createHarness(seed({ orders: [] }), NOW), submit = () => h.el('orderForm').handlers.submit({ preventDefault() {}, target: h.el('orderForm') });
  const fill = (mode, day) => { choose(h, 'Ali'); h.el('orderDeliveryMode').value = mode; h.el('orderDeliveryMode').handlers.change({ target: h.el('orderDeliveryMode') }); h.el('orderPromisedDate').value = day; };
  fill('none', '2026-12-20');
  assert.equal(hidden(h, 'orderPromisedWrap'), false);
  submit();
  assert.match(h.el('toast').textContent, /sipariş tarihinden önce olamaz/);
  assert.equal(h.getState().orders.length, 0);
  fill('none', '2026-12-26'); submit();
  const only = () => h.getState().orders[0];
  assert.equal(only().promisedDate, '2026-12-26');
  assert.equal(h.el('orderPromisedDate').value, '');
  assert.equal(only().stockDeducted, false);
  assert.match(h.el('orderTableBody').innerHTML, /Söz: 26\.12\.2026/);
  h.setPromptResponses(['2026-12-28']);
  clickList(h, { promiseOrder: only().id });
  assert.equal(only().promisedDate, '2026-12-28');
  h.setPromptResponses(['2026-12-01']);
  clickList(h, { promiseOrder: only().id });
  assert.equal(only().promisedDate, '2026-12-28');
  h.setPromptResponses(['']);
  clickList(h, { promiseOrder: only().id });
  assert.equal('promisedDate' in only(), false);
  fill('full', '2026-12-30'); submit();
  assert.equal(h.getState().orders.some(o => o.promisedDate), false, 'tamamı teslim edilen siparişe söz yazılmaz');
  assert.equal(hidden(h, 'orderPromisedWrap'), true);
});

test('kısmi teslimatta kalan parça yeni söz tarihini alır; stok ve tutar değişmeden bölünür', () => {
  const h = createHarness(seed({ orders: [promise('p', 'Ali', '2026-12-23')] }), NOW);
  h.setPromptResponses(['5', '2026-12-23', '2026-12-29']);
  clickList(h, { deliverOrder: 'p' });
  const orders = h.getState().orders, done = orders.find(o => o.delivery === 'Teslim Edildi'), rest = orders.find(o => o.delivery !== 'Teslim Edildi');
  assert.deepEqual([done.promisedDate, rest.promisedDate, done.saleTotal + rest.saleTotal], ['2026-12-23', '2026-12-29', 4000]);
});

test('Analiz Merkezi söz verilen günü geçen siparişi öncelikli iş yapar ve gecikmeyi hesaplar', () => {
  globalThis.HasatLogic = Logic;
  const Analytics = require('../analytics-engine.js');
  const state = { ...seed(), orders: [promise('gec', 'Ali', '2026-12-21'), promise('bugun', 'Veli', '2026-12-23'), order('d', '2026-12-10', 5, 400, { promisedDate: '2026-12-12', deliveryDate: '2026-12-15' })] };
  const titles = Analytics.priorities(state, { today: NOW }).map(x => x.title).join(' | ');
  assert.match(titles, /1 siparişin söz verilen teslim günü geçti/);
  assert.match(titles, /Bugün teslim edilecek 1 sipariş var/);
  assert.doesNotMatch(titles, /3 günden uzun süredir/);
  const answer = Analytics.answer('Zamanında teslim edemediğim siparişler var mı?', state, { today: NOW });
  assert.match(answer.value, /^Ali: 2 gün gecikti \(söz: 21\.12\.2026\)/);
  assert.match(answer.detail, /1 teslimattan 1 tanesi geç/);
});

test('sipariş satırında yalnız asıl işlem görünür; kalan işlemlerin hepsi menüdedir', () => {
  const h = createHarness(seed(), NOW), html = h.el('orderTableBody').innerHTML;
  const row = id => { const end = html.indexOf('data-del-order="' + id + '"'), part = html.slice(html.lastIndexOf('<div class="row-main">', end), end + 60); return part.split('class="row-menu-btn"'); };
  const [main, menu] = row('eski');
  assert.match(main, /data-add-payment="eski"/);
  assert.doesNotMatch(main, /data-(order-detail|edit-order|copy-order|print-order|return-order)/);
  for (const name of ['order-detail', 'edit-order', 'copy-order', 'print-order', 'return-order', 'del-order']) assert.ok(menu.includes('data-' + name + '="eski"'), name);
  assert.match(row('g1')[1], /data-undo-delivery="g1"/);
  assert.match(row('g2')[0], /data-deliver-order="g2"/);
  assert.doesNotMatch(row('g2')[1], /data-return-order/);
});

test('haftalık rapor kutuları kopyalanan metinle aynı rakamları gösterir', () => {
  const h = createHarness(seed({ orders: [order('a', '2026-12-22', 10, 390, { collectedAmount: 1000, payment: 'Kısmen Ödendi', payments: [{ date: '2026-12-22', amount: 1000 }] })] }), NOW);
  const boxes = [...h.el('weekFigures').innerHTML.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(m => m[1] + '=' + m[2]);
  assert.deepEqual(boxes, ['Teslim edilen sipariş=1', 'Ciro=₺3.900,00', 'Bu satışlardan tahsil edilen=₺1.000,00', 'Kalan=₺2.900,00', 'Bu hafta alınan ödemeler=₺1.000,00']);
  assert.match(h.el('weekReceiptPreview').textContent, /Ciro: ₺3\.900,00 \| Bu satışlardan tahsil edilen: ₺1\.000,00 \| Kalan: ₺2\.900,00/);
});

test('tedarik formu tek ürünle başlar; "Ürün ekle" son partideki ürünleri sırayla getirir', () => {
  const record = (id, productId, product) => ({ id, shipmentId: 's1', productId, product, supplier: 'Üretici', qty: 10, goodsCost: 100, shipCost: 0, pkgCost: 0, supplierPaidAmount: 100, procurementDate: '2026-12-01' });
  const picked = h => [...h.el('shipmentLines').innerHTML.matchAll(/<option value="([^"]+)" selected>/g)].map(m => m[1]);
  const h = createHarness(seed({ procurements: [record('p2', 'prd_walnut', 'Ceviz'), record('p1', 'prd_oil', 'Zeytinyağı')] }), NOW);
  assert.deepEqual(picked(h), ['Zeytinyağı']);
  h.el('addShipmentLine').handlers.click();
  assert.deepEqual(picked(h), ['Zeytinyağı', 'Ceviz']);
  h.el('addShipmentLine').handlers.click();
  assert.equal(new Set(picked(h)).size, 3, 'sonraki satır henüz seçilmemiş bir üründür');
});

test('ürün formunda birimler farklıysa stok katsayısı gizli kalmaz', () => {
  const h = createHarness(seed(), NOW), edit = id => h.el('productCatalogRows').handlers.click({ target: { closest: sel => sel === '[data-product-edit]' ? { dataset: { productEdit: id } } : null } });
  edit('prd_walnut');
  assert.deepEqual([h.el('productFormFold').open, !!h.el('productAdvanced').open], [true, false]);
  edit('prd_oil');
  assert.equal(h.el('productAdvanced').open, true);
  h.el('resetProductForm').handlers.click();
  assert.deepEqual([h.el('productFormFold').open, h.el('productAdvanced').open], [false, false]);
  h.el('productSaleUnit').value = 'L';
  h.el('productSaleUnit').handlers.change();
  assert.equal(h.el('productAdvanced').open, true);
});

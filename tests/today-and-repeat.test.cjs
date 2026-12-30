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

const typeLine = (h, lineField, value, lineIdx = '0') => h.el('orderLinesContainer').handlers.input({ target: { value: String(value), dataset: { lineIdx, lineField } } });

test('tahmini kâr FIFO sırasıyla hesaplanır; eksik stok son maliyetle, bilinmeyen maliyet kârsız gösterilir', () => {
  const stock = [{ id: 'y', category: 'Ceviz', qty: 10, cost: 500, procurementDate: '2026-12-01' }, { id: 'e', category: 'Ceviz', qty: 2, cost: 400, procurementDate: '2026-11-01' }];
  const line = extra => ({ product: 'Ceviz', label: 'Ceviz', qty: 4, stockQty: 4, revenue: 2000, packageCost: 40, packageLabel: 'Poşet', ...extra });
  const one = Logic.estimateOrderProfit({ stock, lines: [line()], shipping: 60 });
  // 2 kg × 400 + 2 kg × 500 + 40 ambalaj + 60 kargo = 1.900
  assert.deepEqual([one.known, one.cost, one.profit, one.lines[0].cost, one.lines[0].floor, one.short], [true, 1900, 100, 1840, 460, false]);
  assert.deepEqual(stock.map(item => item.qty), [10, 2], 'gerçek stok değişmez');
  // İkinci satır birincinin bıraktığı yerden düşer; 12 kg'dan fazlası son alım maliyetiyle sayılır.
  const two = Logic.estimateOrderProfit({ stock, lines: [line(), line({ qty: 10, stockQty: 10, revenue: 4000 })] });
  assert.deepEqual([two.lines[1].cost, two.short, two.profit], [5040, true, -880]);
  // Düzenlenen siparişin kendi malı önce geri konur.
  const edit = Logic.estimateOrderProfit({ stock: [{ ...stock[1], qty: 0 }, stock[0]], lines: [line()], returned: [{ stockId: 'e', qty: 2 }] });
  assert.equal(edit.cost, 1840);
  const unknown = Logic.estimateOrderProfit({ stock: [{ id: 'z', category: 'Ceviz', qty: 10, cost: 0 }], lines: [line({ packageCost: null })] });
  assert.deepEqual([unknown.known, unknown.profit, unknown.missing], [false, null, ['Ceviz stok maliyeti', 'Poşet birim maliyeti']]);
});

test('sipariş formu maliyetin altına inince uyarır ama kaydı engellemez; form tahmini kayıttaki kârla aynıdır', () => {
  const h = createHarness(seed(), NOW), text = () => h.el('orderProfit').textContent;
  h.el('orderCustomer').value = 'Veli';
  typeLine(h, 'qty', 5); typeLine(h, 'unitPrice', 400);
  // 5 L = 4,55 kg × 200 = 910 + 145 teneke = 1.055
  assert.match(text(), /Tahmini kâr ₺945,00 \(%47,3\) · maliyet ₺1\.055,00/);
  h.el('orderShipping').value = '45'; h.el('orderShipping').handlers.input({});
  assert.match(text(), /₺900,00/);
  typeLine(h, 'unitPrice', 200);
  assert.match(text(), /Zararına satış: maliyet ₺1\.100,00, satış ₺1\.000,00\. Zarar ₺100,00/);
  assert.ok(h.el('orderProfit').classList.contains('is-loss'));
  h.el('orderDate').value = '2026-12-23';
  h.el('orderForm').handlers.submit({ preventDefault() {} });
  const saved = h.getState().orders.find(o => o.customer === 'Veli');
  assert.equal(saved.saleTotal, 1000);
  assert.match(h.el('toast').textContent, /Sipariş kaydedildi.*Dikkat: bu satış ₺100,00 zararına/);
  const cost = saved.stockMovements.reduce((sum, m) => sum + m.qty * m.cost, 0) + saved.pkgCost + saved.shippingCost;
  assert.equal(Math.round(cost * 100) / 100, 1100);
  assert.ok(!h.el('orderProfit').classList.contains('is-loss'), 'yeni form temiz açılır');
  // Ambalaj maliyeti 0 ise kâr söylenmez.
  const zero = createHarness(seed({ pkgCosts: { '5L Teneke': 0 } }), NOW);
  typeLine(zero, 'qty', 5);
  assert.match(zero.el('orderProfit').textContent, /gösterilemiyor: 5L Teneke birim maliyeti girilmemiş/);
});

test('ambalaj sayımı yalnız yazılan satırları düzeltir, iz bırakır, maliyete dokunmaz', () => {
  const h = createHarness(seed({ pkgStock: { '5L Teneke': 40, '3L Teneke': 12, 'Poşet': 100 }, pkgCosts: { '5L Teneke': 145, '3L Teneke': 90, 'Poşet': 1.5 } }), NOW);
  const count = (name, value) => h.el('packageCountRows').handlers.input({ target: { value, dataset: { countName: name } } });
  const submit = () => { h.el('packageCountForm').handlers.submit({ preventDefault() {} }); return h.getState(); };
  const before = h.getState();
  assert.match(h.el('packageCountRows').innerHTML, /5L Teneke<\/strong><small>Programda 40 adet/);
  assert.deepEqual(submit(), before);
  count('5L Teneke', '37'); count('3L Teneke', '2.5');
  assert.deepEqual(submit(), before);
  assert.match(h.el('toast').textContent, /3L Teneke: .*tam sayı/);
  count('3L Teneke', '12');
  assert.match(h.el('packageCountSummary').textContent, /2 ambalaj sayıldı, 1 tanesinde fark var \(değeri -₺435,00\)/);
  const after = submit();
  assert.deepEqual([after.pkgStock['5L Teneke'], after.pkgStock['3L Teneke'], after.pkgStock['Poşet']], [37, 12, 100]);
  assert.deepEqual(['5L Teneke', '3L Teneke', 'Poşet'].map(name => after.pkgCosts[name]), [145, 90, 1.5]);
  assert.deepEqual(after.packageStockAdjustments.map(row => [row.name, row.previousQty, row.newQty, row.delta, row.source]), [['5L Teneke', 40, 37, -3, 'stock_count']]);
  count('Poşet', '100');
  assert.deepEqual(submit(), after);
  assert.match(h.el('toast').textContent, /hepsi tutuyor/);
});

test('arama listesi müşterinin kendi alışkanlığına bakar; bekleyen, bayi, seyrek ve yeni aranan çıkmaz', () => {
  const buys = (customer, days, extra = {}) => days.map((day, i) => order(customer + i, day, 5, 400, { customer, ...extra }));
  const state = { customers: [{ name: 'Düzenli' }, { name: 'Arandı', lastContactAt: '2026-12-20' }, { name: 'Eskiden arandı', lastContactAt: '2026-11-25' }], orders: [
    ...buys('Düzenli', ['2026-08-12', '2026-09-12', '2026-09-14', '2026-10-12', '2026-11-11']),
    ...buys('Zamanı var', ['2026-10-01', '2026-11-01', '2026-12-01']), ...buys('İki kez', ['2026-09-01', '2026-10-01']),
    ...buys('Arandı', ['2026-09-10', '2026-10-10', '2026-11-10']), ...buys('Eskiden arandı', ['2026-09-10', '2026-10-10', '2026-11-10']),
    ...buys('Bayi', ['2026-09-10', '2026-10-10', '2026-11-10'], { dealerSale: true }), ...buys('Bıraktı', ['2026-01-10', '2026-02-10', '2026-03-10']),
    ...buys('Bekliyor', ['2026-09-10', '2026-10-10']), order('b', '2026-11-10', 5, 400, { customer: 'Bekliyor', ...waiting })
  ] };
  const rows = Logic.customersToCall(state, '2026-12-23');
  assert.deepEqual(rows.map(row => [row.name, row.usual, row.idle]), [['Düzenli', 30, 42], ['Eskiden arandı', 31, 43]]);
});

test('Bugün: aranacak müşteri çıkar, "Görüştüm" süreli gizler, geri alınır; telefon mesaja yazılmaz', () => {
  const orders = ['2026-09-10', '2026-10-10', '2026-11-10'].map((day, i) => order('a' + i, day, 5, 400, { customer: 'Ayşe' }));
  const h = createHarness(seed({ customers: [{ id: 'c1', name: 'Ayşe', phone: '0532 000 00 00' }], orders }), NOW), list = () => h.el('todayCallList').innerHTML;
  assert.equal(hidden(h, 'todayCalls'), false);
  assert.match(list(), /Ayşe<\/strong><small>Yaklaşık 31 günde bir alır · 43 gündür almadı/);
  assert.match(list(), /href="tel:\+905320000000"/);
  const press = today => h.el('panel-today').handlers.click({ target: { closest: () => ({ dataset: { today, todayId: 'ayşe' } }) } });
  press('called');
  assert.equal(h.getState().customers[0].lastContactAt, '2026-12-23');
  assert.equal(hidden(h, 'todayCalls'), true);
  assert.match(h.el('toast').textContent, /16 gün sonra yeniden/);
  assert.equal(hidden(createHarness(seed(), NOW), 'todayCalls'), true, 'aranacak kimse yoksa bölüm görünmez');
});

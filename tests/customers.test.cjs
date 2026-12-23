'use strict';
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const Logic = require('../app-logic.js');

// Uygulama düzeneği runtime-smoke testindekiyle aynıdır; testleri iki kez çalıştırmamak için yalnız düzenek alınır.
const smoke = fs.readFileSync(path.join(__dirname, 'runtime-smoke.test.cjs'), 'utf8');
const createHarness = new Function('require', '__dirname', smoke.slice(0, smoke.indexOf("\ntest('")) + '\nreturn createHarness;')(require, __dirname);

const line = (qty, unitPrice) => ({ product: 'Zeytinyağı', productId: 'prd_oil', qty, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: qty / 5, unitPrice });
const order = (id, customer, qty, price, extra = {}) => ({
  id, customer, product: 'Zeytinyağı', delivery: 'Teslim Edildi', stockDeducted: true, orderDate: '2026-12-01', deliveryDate: '2026-12-01',
  saleTotal: Math.round(qty * price * 100) / 100, payment: 'Ödenmedi', collectedAmount: 0, lines: [line(qty, price)], ...extra
});
const NOW = new Date('2026-12-23T09:00:00Z');
const seed = extra => ({
  schemaVersion: 12, procurements: [], stock: [],
  customers: [{ id: 'c1', name: 'Ayşe Yılmaz', note: 'Çatalca', phone: '0532 123 45 67', address: 'Örnek Sokak 1' }, { id: 'c2', name: 'Ege Şarküteri', note: '' }],
  orders: [
    order('o1', 'Ayşe Yılmaz', 10, 400, { payment: 'Kısmen Ödendi', collectedAmount: 1500, payments: [{ id: 'p1', date: '2026-12-05', amount: 1500 }] }),
    order('o2', 'Ege Şarküteri', 5, 400, { payment: 'Ödendi', collectedAmount: 2000 }),
    order('o3', 'Kayıtsız Kişi', 5, 300)
  ], ...extra
});
const click = (h, dataset) => h.el('panel-customers').handlers.click({ target: { closest: () => ({ dataset }) } });
const open = (h, name) => click(h, { customerOpen: Logic.customerKey(name) });

test('telefon numarası uluslararası biçime çevrilir, geçersiz numara reddedilir', () => {
  for (const value of ['0532 123 45 67', '532 123 45 67', '+90 532 123 45 67', '0090 532 123 45 67', '+90 (0)532 123 45 67', '905321234567']) {
    assert.equal(Logic.normalizePhone(value), '905321234567', value);
  }
  assert.equal(Logic.normalizePhone('+49 151 23456789'), '4915123456789');
  for (const value of ['', null, '123', 'abc', '0532 123 45', '+90 532 123']) assert.equal(Logic.normalizePhone(value), '', String(value));
});

test('hesap özeti: bakiye kuruşu kuruşuna satış eksi tahsilattır; bekleyen teslimat borca karışmaz', () => {
  const s = Logic.buildCustomerStatement([
    order('a', 'X', 1, 0.1, { payment: 'Kısmen Ödendi', collectedAmount: 0.03, payments: [{ id: 'p', date: '2026-12-10', amount: 0.03 }] }),
    order('b', 'X', 1, 0.2, { orderDate: '2026-12-02', deliveryDate: '2026-12-02' }),
    order('c', 'X', 1, 500, { delivery: 'Teslim Edilmedi', awaitingDelivery: true, payment: 'Kısmen Ödendi', collectedAmount: 100 })
  ], '2026-12-23');
  assert.equal(s.sales, 0.3);
  assert.equal(s.balance, 0.27);
  assert.equal(s.entries.at(-1).balance, 0.27);
  assert.deepEqual([s.pendingTotal, s.advance, s.oldestDays], [500, 100, 22]);
  assert.equal(s.openOrders.reduce((t, x) => t + Math.round(x.remaining * 100), 0), 27);
});

test('hesap özeti: eski tahsilat tarihsiz görünür, ödenmiş sipariş bakiyeyi sıfırlar, vade ayrı izlenir', () => {
  const paid = Logic.buildCustomerStatement([order('a', 'X', 2, 100, { payment: 'Ödendi' })], '2026-12-23');
  assert.equal(paid.balance, 0);
  assert.deepEqual(paid.entries.map(x => [x.type, x.date]), [['sale', '2026-12-01'], ['payment', '']]);
  const due = date => Logic.buildCustomerStatement([order('a', 'X', 2, 100, { paymentTerm: 'Vadeli', dueDate: date })], '2026-12-23').overdue;
  assert.deepEqual([due('2026-12-22'), due('2026-12-23')], [200, 0]);
  assert.equal(Logic.buildCustomerStatement([], '2026-12-23').balance, 0);
});

test('alacak listesi: borçlular üstte, kayıtsız kişi de görünür, toplam analizle aynıdır', () => {
  const h = createHarness(seed(), NOW);
  assert.equal(h.el('customerKpiReceivable').textContent, '₺4.000,00');
  assert.equal(h.el('customerKpiDebtors').textContent, '2');
  const body = h.el('customerTableBody').innerHTML;
  assert.ok(body.indexOf('Ayşe Yılmaz') < body.indexOf('Kayıtsız Kişi') && body.indexOf('Kayıtsız Kişi') < body.indexOf('Ege Şarküteri'));
  h.el('customerSearch').handlers.input({ target: { value: '532123' } });
  assert.match(h.el('customerTableBody').innerHTML, /Ayşe/);
  assert.doesNotMatch(h.el('customerTableBody').innerHTML, /Ege/);
});

test('müşteri kartı: hesap özeti gösterilir ve WhatsApp mesajı doğru numaraya hazırlanır', () => {
  const h = createHarness(seed(), NOW);
  const urls = [];
  h.window.open = url => { urls.push(url); return null; };
  open(h, 'Ayşe Yılmaz');
  assert.match(h.el('customerDetail').innerHTML, /₺2\.500,00/);
  click(h, { customerStatement: '' });
  click(h, { customerReceipt: 'o1' });
  assert.ok(urls.every(url => url.startsWith('https://wa.me/905321234567?text=')));
  const [statement, receipt] = urls.map(url => decodeURIComponent(url.split('text=')[1]));
  assert.match(statement, /Kalan borç: ₺2\.500,00/);
  assert.match(receipt, /Zeytinyağı – 10 L, 5L Teneke/);
  assert.doesNotMatch(statement + receipt, /maliyet|kâr|Çatalca|Örnek Sokak/i, 'iç bilgiler müşteriye gitmemeli');
  open(h, 'Ege Şarküteri');
  click(h, { customerStatement: '' });
  assert.ok(urls[2].startsWith('https://wa.me/?text='), 'telefonsuz müşteride kişi WhatsApp içinde seçilir');
});

test('müşteri adları ekrana güvenli yazılır', () => {
  const name = '<img src=x onerror=alert(1)>';
  const h = createHarness(seed({ customers: [{ id: 'c', name, phone: '"><b>1', address: '<i>a</i>' }], orders: [order('o', name, 1, 1)] }), NOW);
  open(h, name);
  assert.doesNotMatch(h.el('customerDetail').innerHTML + h.el('customerTableBody').innerHTML, /<img|<i>|<b>/);
});

test('telefon ve adres yapay zekâ analiz dosyasına yazılmaz', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /customers: customers\.map\(\(\{ phone, address, \.\.\.rest \}\) => rest\)/);
  assert.doesNotMatch(html, /^\s+customers,\r?\n\s+consignments,\r?\n\s+wasteGift/m);
});

test('tek satış kuralı: teslim edilmeyen sipariş işaretsiz de olsa hiçbir ekranda ciroya ve borca girmez', () => {
  const base = seed();
  // İlki eski kayıttır; ikincisi listeden "Teslim Edilmedi"ye çevrilen siparişin durumudur. İkisi de işaret taşımaz.
  base.orders.push(order('o4', 'Ege Şarküteri', 10, 400, { delivery: 'Teslim Edilmedi', stockDeducted: false }));
  const h = createHarness(base, NOW), analytics = require('../analytics-engine.js').compute(h.getState());
  assert.equal(analytics.revenue, 7500);
  assert.match(h.el('kpiRevenue').textContent, /7\.500,00/);
  assert.match(h.el('kpiCollected').textContent, /Kalan: ₺4\.000,00/);
  const s = Logic.buildCustomerStatement(h.getState().orders);
  assert.equal(s.balance, analytics.receivable);
  assert.equal(s.pendingTotal, 4000);
});

test('haftalık rapor: siparişten tahsil edilen ile o hafta alınan para ayrıdır, kapanmış hafta değişmez', () => {
  const closed = { week: '2026-W50', revenue: 111, collected: 22, receivable: 89, orderCount: 1, autoClosed: true };
  const h = createHarness(seed({ activeWeek: '2026-W51', weeklyClosings: [closed], orders: [
    order('eski', 'Ayşe Yılmaz', 10, 400, { payment: 'Kısmen Ödendi', collectedAmount: 1500, payments: [{ id: 'a', date: '2026-12-15', amount: 500 }, { id: 'b', date: '2026-12-22', amount: 1000 }] }),
    order('yeni', 'Ege Şarküteri', 5, 400, { orderDate: '2026-12-21', payment: 'Kısmen Ödendi', collectedAmount: 300, payments: [{ id: 'c', date: '2026-12-21', amount: 300 }] }),
    order('on', 'Ege Şarküteri', 5, 400, { delivery: 'Teslim Edilmedi', awaitingDelivery: true, orderDate: '2026-12-21', payment: 'Kısmen Ödendi', collectedAmount: 200, payments: [{ id: 'd', date: '2026-12-22', amount: 200 }] })
  ] }), NOW);
  const text = h.el('weekReceiptPreview').textContent;
  assert.match(text, /Ciro: ₺2\.000,00 \| Bu siparişlerden tahsil edilen: ₺300,00 \| Kalan: ₺1\.700,00/);
  assert.match(text, /Bu hafta alınan ödemeler[^:]*: ₺1\.500,00/);
  const [first, second] = h.getState().weeklyClosings;
  assert.deepEqual(first, closed);
  assert.equal(second.week, '2026-W51');
  assert.equal(second.cashReceived, 500);
  // Analiz Merkezi aynı günlerde aynı parayı bulur.
  const answer = require('../analytics-engine.js').comparison(h.getState(), { period: 'month', today: NOW });
  assert.equal(answer.cash.total, Logic.sumReceipts(h.getState().orders, day => day.startsWith('2026-12')));
});

test('yazdırma: sipariş, hesap özeti ve teklif doğru tutarları, güvenli metni ve yalnız gerekli bilgiyi içerir', () => {
  const base = seed();
  base.orders[0].customer = base.customers[0].name = 'Ayşe <b>Yılmaz</b>';
  const h = createHarness(base, NOW), sheet = () => h.el('printSheet').innerHTML;
  const print = (action, answers = ['Örnek Çiftlik', '']) => { h.setPromptResponses(answers); action(); return sheet(); };
  const orderDoc = print(() => h.el('orderTableBody').handlers.click({ target: { dataset: { printOrder: 'o1' }, closest() { return this; } } }));
  for (const part of [/Sipariş özeti/, /Örnek Çiftlik/, /₺4\.000,00/, /₺1\.500,00/, /₺2\.500,00/, /fatura yerine geçmez/, /Ayşe &lt;b&gt;/]) assert.match(orderDoc, part);
  open(h, 'Ayşe <b>Yılmaz</b>');
  const statement = print(() => click(h, { customerPrint: '' }));
  assert.match(statement, /Hesap özeti/);
  assert.match(statement, /Kalan borç[\s\S]*₺2\.500,00/);
  for (const doc of [orderDoc, statement]) assert.doesNotMatch(doc, /532|Örnek Sokak|<b>Yılmaz/);
  const before = sheet();
  print(() => click(h, { customerPrint: '' }), ['', '']);
  assert.equal(sheet(), before, 'işletme adı boşsa belge hazırlanmaz');
  h.el('orderTableBody').handlers.click({ target: { dataset: { editOrder: 'o2' }, closest() { return this; } } });
  const quote = print(() => h.el('printQuoteBtn').handlers.click(), ['Örnek Çiftlik', '', '2026-12-30']);
  assert.match(quote, /Fiyat teklifi/);
  assert.match(quote, /₺2\.000,00/);
  assert.match(quote, /30\.12\.2026/);
});

test('ürün düzenleme kimliği ve geçmişi korur; geçersiz tanım hiçbir şeyi değiştirmez', () => {
  const Catalog = require('../product-catalog.js');
  const past = order('ceviz', 'Ege Şarküteri', 2, 690, { product: 'Ceviz', lines: [{ product: 'Ceviz', productId: 'prd_walnut', qty: 2, qtyUnit: 'kg', unitPrice: 690 }] });
  const h = createHarness(seed({ orders: [past], productCatalog: Catalog.seedCatalog([]) }), NOW), walnut = () => h.getState().productCatalog.find(p => p.id === 'prd_walnut');
  const edit = () => h.el('productCatalogRows').handlers.click({ target: { closest: s => s === '[data-product-edit]' ? { dataset: { productEdit: 'prd_walnut' } } : null } });
  const submit = () => h.el('productForm').handlers.submit({ preventDefault() {} });
  const original = walnut();
  edit();
  assert.equal(h.el('productName').value, original.name);
  assert.deepEqual(JSON.parse(h.el('productPackages').value), original.packages);
  h.el('productQuantityStep').value = '0';
  submit();
  assert.deepEqual(walnut(), original);
  edit();
  h.el('productName').value = 'Yerli Ceviz'; h.el('productPrice').value = '720';
  submit();
  assert.equal(walnut().name, 'Yerli Ceviz');
  assert.equal(walnut().price, 720);
  assert.ok(walnut().aliases.includes(original.name));
  const [sold] = h.getState().orders;
  assert.deepEqual([sold.saleTotal, sold.lines[0].product, sold.lines[0].qty, sold.lines[0].unitPrice], [1380, 'Ceviz', 2, 690]);
  assert.equal(h.el('productId').value, '');
});

test('onay penceresi: kapatmak taslağı korur, iptal etmek önceki kaydı aynen geri getirir', () => {
  const h = createHarness(seed(), NOW, { autoConfirmSaves: false }), before = h.getState();
  const change = value => h.el('orderTableBody').handlers.change({ target: { value, dataset: { orderCollected: 'o3' }, closest: () => null, matches: () => true } });
  change('400');
  assert.deepEqual(h.getState(), before, 'onaydan önce kayıt yazılmaz');
  h.el('reviewPendingSaveBtn').handlers.click();
  h.el('closePendingSaveReviewBtn').handlers.click();
  assert.match(h.el('kpiCollected').textContent, /3\.900,00/, 'taslak ekranda kalır');
  h.el('discardPendingSaveBtn').handlers.click();
  assert.deepEqual(h.getState(), before);
  assert.match(h.el('kpiCollected').textContent, /3\.500,00/);
  assert.match(h.el('toast').textContent, /iptal edildi/);
});

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const Logic = require('../app-logic.js');
globalThis.HasatLogic = Logic; // Uygulamadaki gibi: analiz motoru ödeme geçmişini buradan okur.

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
  const html = require('../scripts/page.cjs').readPage(path.join(__dirname, '..'));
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
  assert.match(text, /Ciro: ₺2\.000,00 \| Bu satışlardan tahsil edilen: ₺300,00 \| Kalan: ₺1\.700,00/);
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

test('kayıt tek adımda yazılır; "Geri al" önceki kaydı aynen geri getirir', () => {
  const h = createHarness(seed(), NOW);
  const change = value => h.el('orderTableBody').handlers.change({ target: { value, dataset: { orderCollected: 'o3' }, closest: () => null, matches: () => true } });
  change('0');
  h.runTimers();
  const before = h.getState();
  change('400');
  assert.notDeepEqual(h.getState(), before, 'kayıt ek onay beklemeden yazılır');
  assert.match(h.el('kpiCollected').textContent, /3\.900,00/);
  h.runTimers();
  h.el('undoSaveBtn').handlers.click();
  assert.deepEqual(h.getState(), before);
  assert.match(h.el('kpiCollected').textContent, /3\.500,00/);
  assert.match(h.el('toast').textContent, /geri alındı/);
  h.el('undoSaveBtn').handlers.click();
  assert.deepEqual(h.getState(), before, 'geri alma bir kez çalışır');
});

const reportSeed = () => seed({
  stock: [{ id: 'b1', name: 'ZY01', category: 'Zeytinyağı', qty: 50, unit: 'kg', cost: 200 }], pkgStock: { '5L Teneke': 4 }, pkgCosts: { '5L Teneke': 100 },
  procurements: [{ id: 't1', supplier: 'Üretici A', product: 'Zeytinyağı', qty: 60, goodsCost: 12000, shipCost: 300, pkgCost: 0, supplierPaidAmount: 9000, procurementDate: '2026-11-20', stockBatchId: 'b1', stockQtyAdded: 60 }],
  operatingExpenses: [{ id: 'g1', date: '2026-12-10', name: 'Elektrik', amount: 250.5 }, { id: 'g2', date: '2026-11-10', name: 'Telefon', amount: 100 }],
  orders: [
    order('o1', 'Ayşe Yılmaz', 10, 400, { payment: 'Kısmen Ödendi', collectedAmount: 1500, payments: [{ id: 'p1', date: '2026-12-05', amount: 1500 }], pkgCost: 200, stockMovements: [{ stockId: 'b1', name: 'ZY01', category: 'Zeytinyağı', qty: 9.1, cost: 200 }] }),
    order('o2', 'Ege Şarküteri', 5, 400, { orderDate: '2026-11-25', deliveryDate: '2026-11-25', payment: 'Ödendi', collectedAmount: 2000, payments: [{ id: 'p2', date: '2026-12-02', amount: 2000 }] }),
    // İndirimli, iki ürünlü sipariş: satırlar toplamı 1.000,01 TL'ye kuruşu kuruşuna bölünmeli.
    order('o3', '=Formül', 1, 1, { saleTotal: 1000.01, lines: [line(1, 100), line(1, 100), line(1, 100)] }),
    order('o4', 'Ege Şarküteri', 5, 400, { delivery: 'Teslim Edilmedi', awaitingDelivery: true, stockDeducted: false })
  ]
});

test('raporlar: satır toplamları Analiz Merkezi ile aynıdır, tarih aralığı ve bekleyen sipariş doğru işlenir', () => {
  const Analytics = require('../analytics-engine.js'), state = createHarness(reportSeed(), NOW).getState();
  const get = (type, from, to) => Analytics.report(state, { type, from, to, today: NOW });
  const sum = (section, column) => Math.round(section.rows.reduce((total, row) => total + (row[column] || 0), 0) * 100) / 100;
  for (const [from, to] of [['', ''], ['2026-12-01', '2026-12-31'], ['2026-11-01', '2026-11-30']]) {
    const d = Analytics.compute(state, { range: from ? { start: from, end: to } : null });
    const [sales] = get('satis', from, to).sections;
    assert.equal(sum(sales, 6), d.revenue);
    assert.equal(sum(get('ozet', from, to).sections[1], 3), d.revenue);
    for (const [type] of Analytics.reportTypes) for (const s of get(type, from, to).sections) {
      for (const row of [...s.rows, ...(s.total ? [s.total] : [])]) assert.equal(row.length, s.columns.length, type + ' / ' + s.heading);
      s.columns.forEach((c, i) => { if (c.kind === 'money' && s.total && s.total[i] !== null && !/Gelir/.test(s.heading)) assert.equal(sum(s, i), s.total[i], type + ' / ' + s.heading + ' / ' + c.label); });
    }
  }
  const december = get('satis', '2026-12-01', '2026-12-31');
  assert.equal(december.period, '01.12.2026 – 31.12.2026');
  assert.deepEqual(december.sections[0].rows.filter(r => r[1] === '=Formül').map(r => r[6]), [333.34, 333.34, 333.33]);
  assert.match(december.notes.join(' '), /Teslim bekleyen 1 sipariş/);
  const cash = get('tahsilat', '2026-12-01', '2026-12-31');
  assert.equal(cash.totals[0][1], 3500);
  assert.equal(cash.totals[1][1], 3500.01, 'açık alacak seçilen aralıktan bağımsız, bugünkü durumdur');
  const supply = get('tedarik', '2026-12-01', '2026-12-31');
  assert.equal(supply.sections[0].rows.length, 0);
  assert.equal(supply.totals.find(x => /borcu/.test(x[0]))[1], 3000);
  assert.equal(supply.totals.find(x => /gideri/.test(x[0]))[1], 250.5);
  assert.deepEqual(get('stok').sections[2].rows, [['2026-12-01', 'ZY01', 'Satış', 'Ayşe Yılmaz', 9.1, 'kg']]);
  assert.equal(get('ozet').totals[1][1], null, 'maliyeti eksik sipariş varken net kâr uydurulmaz');
});

test('rapor ekranı, PDF ve Excel aynı rakamı verir; telefon, adres ve formül sızmaz', async () => {
  const h = createHarness(reportSeed(), NOW);
  h.setAnalyticsEngine(require('../analytics-engine.js'));
  const fire = (id, type) => h.el(id).handlers[type]({ target: h.el(id), preventDefault() {} });
  h.window.setAnalysisView?.('rapor');
  for (const [type] of require('../analytics-engine.js').reportTypes) {
    h.el('reportType').value = type; h.el('reportFrom').value = '2026-12-01'; h.el('reportTo').value = '2026-12-31';
    h.setPromptResponses(['Örnek Çiftlik', '']);
    fire('reportPrintBtn', 'click');
    const sheet = h.el('printSheet').innerHTML;
    assert.match(sheet, /Dönem: 01\.12\.2026 – 31\.12\.2026/);
    assert.doesNotMatch(sheet, /532|Örnek Sokak|Sayın|undefined|NaN/);
    fire('reportCsvBtn', 'click');
    const csv = await h.getCreatedBlobs().at(-1).text();
    assert.doesNotMatch(csv, /532|Örnek Sokak|undefined|NaN/);
    if (type === 'satis') {
      assert.match(sheet, /₺5\.000,01/);
      assert.match(csv, /"Toplam";"";"";"";"";"";"5000,01"/);
      assert.match(csv, /"'=Formül"/);
    }
  }
  const files = h.getCreatedBlobs().length;
  h.el('reportFrom').value = '2027-01-01';
  fire('reportCsvBtn', 'click');
  assert.equal(h.getCreatedBlobs().length, files);
  assert.match(h.el('toast').textContent, /bitişten sonra/);
  fire('reportLastMonth', 'click');
  assert.deepEqual([h.el('reportFrom').value, h.el('reportTo').value], ['2026-11-01', '2026-11-30']);
});

test('muhasebe dökümü öbür raporların satırlarını kullanır; Excel dosyası her bölümü ayrı sayfaya sayı, tarih ve metin olarak yazar', async () => {
  const Analytics = require('../analytics-engine.js'), base = reportSeed();
  base.orders[0].shippingCost = 75.25;
  base.orders[2].customer = '=Formül & "<Şık>"';
  base.customerReturns = [
    { id: 'r1', orderId: 'x', orderDate: '2026-11-20', date: '2026-12-08', customer: 'Ayşe Yılmaz', summary: '1 L Zeytinyağı', amount: 400, refund: 150, undo: { order: { phone: '0532' } } },
    { id: 'r2', orderId: 'y', orderDate: '2026-11-01', date: '2026-11-09', customer: 'Ayşe Yılmaz', summary: '2 L Zeytinyağı', amount: 800, refund: 0 }];
  const h = createHarness(base, NOW), state = h.getState(), before = JSON.stringify(state);
  h.setAnalyticsEngine(Analytics);
  const get = (type, from, to) => Analytics.report(state, { type, from, to, today: NOW });
  const doc = get('muhasebe', '2026-12-01', '2026-12-31'), at = heading => doc.sections.find(s => s.heading === heading);
  const d = Analytics.compute(state, { range: { start: '2026-12-01', end: '2026-12-31' } });
  assert.deepEqual(doc.sections.map(s => s.heading), ['Teslim edilen satışlar', 'Alınan ödemeler', 'Üreticiden alımlar', 'Ambalaj alımları', 'İşletme giderleri', 'Satış kargosu', 'Müşteri iadeleri', 'Fire, hediye, numune']);
  assert.deepEqual(at('Teslim edilen satışlar'), get('satis', '2026-12-01', '2026-12-31').sections[0]);
  assert.deepEqual(Object.fromEntries(doc.totals.map(x => [x[0], x[1]])), { 'Satış toplamı': d.revenue, 'Alınan ödemeler': 3500, 'Üreticiden alım': 0, 'Ambalaj alımı': 0, 'İşletme gideri': 250.5, 'Satış kargosu': 75.25 });
  assert.deepEqual(at('Müşteri iadeleri').rows, [['2026-12-08', 'Ayşe Yılmaz', '1 L Zeytinyağı', '2026-11-20', 400, 150]]);
  assert.match(doc.info.join(' '), /KDV ayrılmamıştır.*ikinci kez düşülmemelidir/);
  assert.equal(JSON.stringify(state), before, 'rapor kayıtları değiştirmez');

  h.window.setAnalysisView?.('rapor');
  const fire = id => h.el(id).handlers.click({ target: h.el(id), preventDefault() {} });
  fire('reportLastMonth');
  h.el('accountantMonth').value = '2026-12';
  fire('accountantExcelBtn');
  const bytes = Buffer.from(await h.getCreatedBlobs().at(-1).arrayBuffer()), files = {};
  // ZIP merkez dizininden okunur: her dosyanın boyu, yeri ve sağlama toplamı tutmalı.
  const crc32 = require('node:zlib').crc32, end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  for (let i = 0, p = bytes.readUInt32LE(end + 16); i < bytes.readUInt16LE(end + 10); i++) {
    const size = bytes.readUInt32LE(p + 24), nameLength = bytes.readUInt16LE(p + 28), local = bytes.readUInt32LE(p + 42);
    const body = bytes.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
    if (crc32) assert.equal(crc32(body), bytes.readUInt32LE(p + 16));
    files[bytes.toString('utf8', p + 46, p + 46 + nameLength)] = body.toString('utf8');
    p += 46 + nameLength;
  }
  const names = [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(names, ['Özet', ...doc.sections.map(s => s.heading)]);
  const all = Object.values(files).join('');
  assert.doesNotMatch(all, /0?532|Örnek Sokak|undefined|NaN|<f>/);
  const sales = files['xl/worksheets/sheet2.xml'];
  assert.match(sales, /=Formül &amp; &quot;&lt;Şık&gt;&quot;<\/t>/);
  assert.match(sales, /s="6"><v>46357<\/v>/, '01.12.2026 gerçek Excel tarihidir');
  assert.match(sales, new RegExp('s="5"><v>' + d.revenue + '</v>'), 'toplam satırı sayıdır');
  assert.match(files['xl/worksheets/sheet4.xml'], /Bu dönemde kayıt yok/);

  const count = h.getCreatedBlobs().length;
  h.el('accountantMonth').value = '2026-03';
  fire('accountantExcelBtn');
  assert.equal(h.getCreatedBlobs().length, count, 'boş ay için dosya inmez');
  assert.match(h.el('toast').textContent, /kayıt yok/);
  h.el('accountantMonth').value = '2026-11';
  fire('accountantViewBtn');
  assert.deepEqual([h.el('reportType').value, h.el('reportFrom').value, h.el('reportTo').value], ['muhasebe', '2026-11-01', '2026-11-30']);
});

test('sipariş listesi 50’şer gösterilir; arama ve toplamlar gizli kayıtları da kapsar, parçalı sipariş bölünmez', () => {
  const orders = Array.from({ length: 120 }, (_, i) => order('n' + i, i === 0 ? 'Gizli Müşteri' : 'Ege Şarküteri', 5, 400, {
    orderDate: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10) }));
  // En yeni 50. sipariş iki parçalıdır; ikisi de aynı sayfada kalmalı ve tek sipariş sayılmalı.
  Object.assign(orders[70], { orderGroupId: 'g' });
  orders.push({ ...orders[70], id: 'parca', delivery: 'Teslim Edilmedi', awaitingDelivery: true, stockDeducted: false, orderDate: '2026-01-02' });
  const h = createHarness(seed({ orders }), NOW), ids = () => [...h.el('orderTableBody').innerHTML.matchAll(/data-del-order="([^"]+)"/g)].map(m => m[1]);
  const hidden = () => h.el('orderMore').classList.contains('hidden'), more = () => h.el('orderMoreBtn').handlers.click();
  assert.equal(ids().length, 51);
  assert.ok(ids().includes('n70') && ids().includes('parca') && !ids().includes('n69'));
  assert.equal(h.el('orderMoreText').textContent, '120 siparişin ilk 50 tanesi gösteriliyor.');
  assert.match(h.el('kpiRevenue').textContent, /240\.000,00/, 'toplam gizli satırları da kapsar');
  more();
  assert.equal(h.el('orderMoreBtn').textContent, '20 sipariş daha göster');
  // Kayıt değişince açılmış satırlar kapanmaz.
  h.el('orderTableBody').handlers.change({ target: { value: '100', dataset: { orderCollected: 'n40' }, closest: () => null, matches: () => true } });
  assert.equal(ids().length, 101);
  more();
  assert.equal(new Set(ids()).size, 121);
  assert.equal(hidden(), true);
  const search = h.el('orderSearchFilter');
  search.value = 'gizli'; search.handlers.input({ target: search });
  assert.deepEqual(ids(), ['n0']);
  search.value = ''; search.handlers.input({ target: search });
  assert.equal(ids().length, 51, 'süzgeç değişince liste baştan başlar');
  assert.equal(hidden(), false);
});

test('yapay zekâ dosyasının kendisi: ödeme türü yazar, telefon ve adres içermez, kayıtları değiştirmez', async () => {
  const base = reportSeed();
  base.procurements.push({ id: 'eski', supplier: 'Üretici B', product: 'Ceviz', qty: 5, goodsCost: 1000, shipCost: 50, pkgCost: 0, paidAmount: 1050, procurementDate: '2026-10-01' });
  const h = createHarness(base, NOW), before = h.getState();
  h.setAnalyticsEngine(require('../analytics-engine.js'));
  h.el('downloadAiSourceReportBtn').handlers.click({ target: h.el('downloadAiSourceReportBtn') });
  const text = await h.getCreatedBlobs().at(-1).text();
  assert.match(text, /"id": ?"t1"[\s\S]*?"paymentBasis": ?"raw-product-only"/);
  assert.match(text, /"id": ?"eski"[\s\S]*?"paymentBasis": ?"legacy-all-in-unverified"/);
  assert.doesNotMatch(text, /532 123|Örnek Sokak/);
  assert.deepEqual(h.getState(), before);
});

test('haftalık rapor satışı teslim gününe yazar; kapanan haftaya sonradan girilen satış ayrı satırda görünür', () => {
  const late = order('gec', 'Ayşe Yılmaz', 10, 400, { orderDate: '2026-12-10', deliveryDate: '2026-12-22' });
  const forgotten = order('unutulan', 'Ayşe Yılmaz', 5, 300, { orderDate: '2026-12-15', deliveryDate: '2026-12-16' });
  const closed = { week: '2026-W51', revenue: 0, collected: 0, receivable: 0, orderCount: 0, autoClosed: true, basis: 'delivery' };
  const report = extra => { const h = createHarness(seed({ activeWeek: '2026-W52', orders: [late, forgotten], ...extra }), NOW); return [h.el('weekReceiptPreview').textContent, h.getState().weeklyClosings]; };
  const [text, closings] = report({ weeklyClosings: [closed] });
  assert.match(text, /Teslim edilen sipariş: 1\nCiro: ₺4\.000,00/);
  assert.match(text, /Geçen hafta \(2026-W51\) kapandıktan sonra o haftanın satışında artış: ₺1\.500,00/);
  assert.deepEqual(closings, [closed], 'kapanmış hafta yeniden hesaplanmaz');
  assert.doesNotMatch(report({ weeklyClosings: [{ ...closed, basis: undefined }] })[0], /Geçen hafta/, 'eski kurala göre kapanmış hafta karşılaştırılmaz');
  assert.equal(report({ activeWeek: '2026-W51', weeklyClosings: [] })[1][0].basis, 'delivery');
});

test('satışın günü teslim günüdür: Analiz Merkezi, raporlar, günlük grafik ve haftalık rapor aynı döneme yazar', () => {
  const Analytics = require('../analytics-engine.js');
  const key = extra => Logic.saleDateKey({ delivery: 'Teslim Edildi', ...extra });
  assert.equal(key({ orderDate: '2026-11-28', deliveryDate: '2026-12-22' }), '2026-12-22');
  assert.equal(key({ orderDate: '2026-12-22', deliveryDate: '2026-12-01' }), '2026-12-22', 'teslim sipariş gününden önce olamaz');
  assert.equal(key({ orderDate: '2026-12-10' }), '2026-12-10');
  assert.equal(key({ deliveryDate: '2026-12-10', createdAt: '2026-12-15T10:00:00Z' }), '2026-12-10');
  assert.equal(key({ createdAt: '2026-12-15T22:30:00Z' }), '2026-12-16', 'İstanbul günü');
  assert.equal(key({ delivery: 'Teslim Edilmedi', orderDate: '2026-12-10', deliveryDate: '2026-12-20' }), '2026-12-10');
  assert.equal(key({}), '');

  const late = order('gec', 'Ayşe Yılmaz', 10, 400, { orderDate: '2026-11-28', deliveryDate: '2026-12-22', payment: 'Kısmen Ödendi', collectedAmount: 700 });
  const h = createHarness(seed({ activeWeek: '2026-W52', orders: [late, order('kasim', 'Ege Şarküteri', 5, 300, { orderDate: '2026-11-10', deliveryDate: '2026-11-10' })] }), NOW), state = h.getState();
  const december = Analytics.report(state, { type: 'satis', from: '2026-12-01', to: '2026-12-31' }), november = Analytics.report(state, { type: 'satis', from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(december.sections[0].rows.map(row => [row[0], row[6]]), [['2026-12-22', 4000]]);
  assert.deepEqual(november.sections[0].rows.map(row => [row[0], row[6]]), [['2026-11-10', 1500]]);
  assert.equal(Analytics.compute(state, { range: { start: '2026-12-01', end: '2026-12-31' } }).revenue, 4000);
  assert.deepEqual(Analytics.aggregateTrend(state.orders, 'month').map(row => [row.key, row.revenue]), [['2026-11', 1500], ['2026-12', 4000]]);
  assert.deepEqual(Logic.aggregateDailySales(state.orders).map(row => row.date), ['2026-11-10', '2026-12-22']);
  assert.match(h.el('weekReceiptPreview').textContent, /Ciro: ₺4\.000,00/);
  // Tarihsiz eski ödeme sipariş gününde kalır; kasa hesabı değişmez.
  assert.equal(Analytics.report(state, { type: 'ozet', from: '2026-11-28', to: '2026-11-28' }).totals.find(row => /ödemeler/.test(row[0]))[1], 700);
  // "Kaç sipariş aldım" sorusu sipariş gününe bakar.
  assert.match(Analytics.answer('Bu ay kaç sipariş aldım?', state, { today: NOW }).value, /^0 sipariş/);
});

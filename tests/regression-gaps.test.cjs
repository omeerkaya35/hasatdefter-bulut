'use strict';

// Regression tests that close gaps found by mutation testing (December 2026):
// walnut bag boundaries, the shared oil density default, partial-collection clamping,
// FIFO ordering of undated legacy batches, stale realtime revisions, and escaping/caching guards.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Logic = require('../app-logic.js');
const HasatCloud = require('../cloud-sync.js');

const root = path.resolve(__dirname, '..');

test('ceviz poşet sayısı 5 kg ve 10 kg sınırlarında doğru hesaplanır', () => {
  const cases = [[0, 0], [-3, 0], [0.1, 1], [5, 1], [5.01, 2], [10, 2], [10.01, 3], [15, 3], [15.01, 4], [20, 4]];
  for (const [kg, bags] of cases) {
    assert.equal(Logic.getWalnutBagCount(kg), bags, `${kg} kg ceviz ${bags} poşet olmalı`);
  }
});

test('ceviz satışında ambalaj adedi poşet kuralını izlemez; sipariş adedi poşetten gelir', () => {
  assert.equal(Logic.getPackageCount('Ceviz', 12, '5 kg Poşet'), 0);
});

test('varsayılan zeytinyağı yoğunluğu tek kaynaktan gelir ve 0.910 kg/L olur', () => {
  assert.equal(Logic.DEFAULT_OIL_KG_PER_LITRE, 0.91);
  assert.equal(Logic.oilLitresToKg(10), 9.1);
  assert.equal(Logic.oilKgToLitres(9.1), 10);
  assert.equal(Logic.orderLineStockQty({ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L' }), 4.55);
  assert.equal(Logic.getWasteStockQty({ product: 'Zeytinyağı', qty: 2, qtyUnit: 'L' }), 1.82);
  // Geçersiz katsayı güvenli varsayılana döner.
  assert.equal(Logic.oilLitresToKg(10, 0), 9.1);
  assert.equal(Logic.oilLitresToKg(10, -3), 9.1);
});

test('kısmi tahsilat tutarı sipariş toplamını aşamaz', () => {
  assert.equal(Logic.getOrderCollected({ payment: 'Kısmen Ödendi', saleTotal: 100, collectedAmount: 150 }), 100);
  assert.equal(Logic.getOrderCollected({ payment: 'Kısmen Ödendi', saleTotal: 100, collectedAmount: 40 }), 40);
  assert.equal(Logic.getOrderCollected({ payment: 'Kısmen Ödendi', saleTotal: 100, collectedAmount: -5 }), 0);
  assert.equal(Logic.getOrderCollected({ payment: 'Ödendi', saleTotal: 100, collectedAmount: 10 }), 100);
});

test('FIFO: tarihsiz eski parti, tarihli yeni partiden önce tüketilir (dizideki sıradan bağımsız)', () => {
  const makeStock = () => [
    { id: 'dated', name: 'Ceviz Yeni', category: 'Ceviz', qty: 5, cost: 20, procurementDate: '2026-12-01' },
    { id: 'legacy', name: 'Ceviz Eski', category: 'Ceviz', qty: 5, cost: 10 }
  ];
  for (const stock of [makeStock(), makeStock().reverse()]) {
    const log = [];
    assert.equal(Logic.applyFifoStockDelta(stock, 'Ceviz', 3, -1, log), true);
    assert.equal(log.length, 1);
    assert.equal(log[0].stockId, 'legacy');
    assert.equal(log[0].cost, 10);
    assert.equal(stock.find(item => item.id === 'legacy').qty, 2);
    assert.equal(stock.find(item => item.id === 'dated').qty, 5);
  }
});

test('FIFO: tarihli partiler eskiden yeniye tüketilir', () => {
  const stock = [
    { id: 'new', name: 'Ceviz B', category: 'Ceviz', qty: 5, cost: 30, procurementDate: '2026-12-10' },
    { id: 'old', name: 'Ceviz A', category: 'Ceviz', qty: 2, cost: 20, procurementDate: '2026-11-01' }
  ];
  const log = [];
  assert.equal(Logic.applyFifoStockDelta(stock, 'Ceviz', 4, -1, log), true);
  assert.deepEqual(log.map(row => [row.stockId, row.qty]), [['old', 2], ['new', 2]]);
});

function makeFakeClient(initialRevision) {
  let authListener = null;
  let realtimeListener = null;
  const channel = {
    on(_event, _filter, callback) { realtimeListener = callback; return this; },
    subscribe(callback) { if (callback) callback('SUBSCRIBED'); return this; }
  };
  const client = {
    auth: {
      onAuthStateChange(callback) { authListener = callback; return { data: { subscription: { unsubscribe() {} } } }; },
      async getSession() { return { data: { session: null }, error: null }; },
      async signInWithPassword() {
        const session = { user: { id: 'user-1', email: 'owner@example.test' } };
        if (authListener) authListener('SIGNED_IN', session);
        return { data: { session, user: session.user }, error: null };
      },
      async signOut() { return { error: null }; },
      async resetPasswordForEmail() { return { error: null }; }
    },
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return { data: { payload: { stock: [], orders: [] }, revision: initialRevision, updated_at: '2026-12-14T00:00:00Z' }, error: null };
        }
      };
    },
    async rpc() { return { data: [{ revision: initialRevision + 1 }], error: null }; },
    channel() { return channel; },
    async removeChannel() { return 'ok'; }
  };
  return { client, emitRealtime(row) { if (realtimeListener) realtimeListener({ new: row }); } };
}

test('Realtime: eski veya yinelenen revizyon uygulanmaz, yeni revizyon uygulanır', async () => {
  const fake = makeFakeClient(4);
  const applied = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({}),
    applyState: (payload, meta) => applied.push(meta.revision)
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  assert.equal(sync.getRevision(), 4);
  assert.deepEqual(applied, [4]);

  const row = revision => ({ payload: { stock: [{ id: `r${revision}` }], orders: [] }, revision, updated_by_device: 'other-device', updated_at: '2026-12-14T00:02:00Z' });
  fake.emitRealtime(row(3)); // eski
  fake.emitRealtime(row(4)); // yinelenen
  assert.deepEqual(applied, [4]);
  assert.equal(sync.getRevision(), 4);

  fake.emitRealtime(row(5)); // yeni
  assert.deepEqual(applied, [4, 5]);
  assert.equal(sync.getRevision(), 5);

  fake.emitRealtime(row(2)); // yeni revizyondan sonra gelen gecikmiş eski olay
  assert.deepEqual(applied, [4, 5]);
  assert.equal(sync.getRevision(), 5);
  sync.dispose();
});

test('index.html: kayıt kimlikleri data-* özniteliklerine ham yazılmaz', () => {
  const html = require('../scripts/page.cjs').readPage(root);
  const rawIdAttribute = /data-[a-z-]+="\$\{(?!escapeHtml\()[A-Za-z_.]*[iI]d\}"/g;
  const hits = html.match(rawIdAttribute) || [];
  assert.deepEqual(hits, [], `Ham kimlik öznitelikleri: ${hits.join(' | ')}`);
});

test('firebase.json: tüm JavaScript ve CSS dosyaları no-cache ile sunulur', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8'));
  const rules = config.hosting.headers;
  const jsRule = rules.find(rule => rule.source === '**/*.@(js|css)');
  assert.ok(jsRule, 'JS ve CSS için genel bir önbellek kuralı olmalı');
  assert.ok(jsRule.headers.some(h => h.key === 'Cache-Control' && h.value === 'no-cache'));
  // cleanUrls /index.html isteğini / adresine yönlendirir; asıl sayfa kuralı budur.
  const pageRule = config.hosting.headers.find(rule => rule.source === '/');
  assert.ok(pageRule?.headers.some(h => h.key === 'Cache-Control' && h.value === 'no-cache'), 'ana sayfa eski önbellekten açılmamalı');
  const appScripts = fs.readdirSync(root).filter(name => name.endsWith('.js'));
  assert.ok(appScripts.includes('analytics-engine.js'));
  assert.ok(!config.hosting.ignore.includes('analytics-engine.js'));
});

test('tasarım sistemi dosyası yüklenir, önbelleğe alınır ve masaüstü menüsünü bozan backdrop-filter kuralını içerir', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const worker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'design-system.css'), 'utf8');
  assert.match(html, /<link rel="stylesheet" href="\.\/design-system\.css" \/>/);
  assert.doesNotMatch(html, /<style/, 'stiller yalnız design-system.css içinde durur');
  const design = css.slice(css.indexOf('HasatDefter design system'));
  assert.ok(design.length < css.length, 'temel stiller tasarım sisteminden önce gelir');
  assert.ok(worker.includes("'./design-system.css'"), 'tasarım dosyası çevrimdışı açılış için önbelleğe alınmalı');
  // Header'daki backdrop-filter, fixed konumlu menüyü 50px'lik kutuya hapsediyordu.
  // Kural her genişlikte geçerli olmalı: telefondaki alt menü de fixed konumludur.
  assert.match(design.slice(0, design.indexOf('@media (min-width')), /header\.sticky \{[^}]*[^-]backdrop-filter: none !important/);
  // Sipariş formu açılır bölümden sonra erken kapanmamalı.
  const card = html.slice(html.indexOf('Liste fiyatları ve çevrim'), html.indexOf('id="orderLinesContainer"'));
  const fold = card.slice(0, card.indexOf('</details>'));
  assert.equal((fold.match(/<\/div>/g) || []).length, (fold.match(/<div/g) || []).length, 'açılır bölümün div etiketleri dengeli');
  assert.doesNotMatch(card.slice(card.indexOf('</details>')), /^<\/details>\s*<\/div>/);
});

test('tüm sekme panelleri <main> içinde yer alır (dışarıda kalan paneller masaüstü menünün altında kalıyordu)', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const mainStart = html.indexOf('<main');
  const mainEnd = html.indexOf('</main>');
  assert.ok(mainStart > 0 && mainEnd > mainStart);
  const panels = [...html.matchAll(/<section id="(panel-[a-z-]+)"/g)];
  assert.ok(panels.length >= 13, 'beklenen panel sayısı');
  for (const match of panels) {
    assert.ok(match.index > mainStart && match.index < mainEnd, `${match[1]} <main> dışında kalmış`);
  }
});

test('tablet menüsü ile masaüstü menüsü hiçbir ekran genişliğinde aynı anda açılmaz', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
  const css = fs.readFileSync(path.join(root, 'design-system.css'), 'utf8');
  const tablet = css.match(/Tablet navigation[\s\S]*?max-width:\s*(\d+)px/), desktop = css.match(/Desktop shell[\s\S]*?min-width:\s*(\d+)px/);
  assert.ok(Number(tablet[1]) < Number(desktop[1]), tablet[1] + ' < ' + desktop[1]);
});

test('çevrimdışı açılış: sayfa ve dosyalar önbellekten gelir, yönlendirilmiş kopya kullanılmaz, bulut trafiğine dokunulmaz', async () => {
  const vm = require('node:vm'), base = 'https://ornek.test/', handlers = {}, store = new Map();
  let online = true;
  const key = request => new URL(typeof request === 'string' ? request : request.url, base).href;
  const response = (url, body) => ({ ok: true, redirected: url.endsWith('/index.html'), body, clone() { return this; } });
  const fetch = async request => { if (!online) throw new Error('internet yok'); return response(key(request), 'ag:' + key(request)); };
  const bucket = name => store.get(name) || store.set(name, new Map()).get(name);
  const caches = {
    open: async name => ({ addAll: async list => { for (const item of list) bucket(name).set(key(item), await fetch(item)); }, put: async (item, value) => { bucket(name).set(key(item), value); } }),
    match: async item => { for (const cache of store.values()) if (cache.has(key(item))) return cache.get(key(item)); },
    keys: async () => [...store.keys()], delete: async name => store.delete(name)
  };
  store.set('hasatdefter-eski', new Map()); store.set('baska-uygulama', new Map());
  const self = { location: { origin: new URL(base).origin }, addEventListener: (type, run) => { handlers[type] = run; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8'), { self, caches, fetch, URL, Promise });
  const run = async type => { let work; handlers[type]({ waitUntil: promise => { work = promise; } }); await work; };
  const get = (url, mode = 'no-cors') => { let answer; handlers.fetch({ request: { url: new URL(url, base).href, method: 'GET', mode }, respondWith: value => { answer = value; } }); return answer; };
  await run('install'); await run('activate');
  assert.ok(!store.has('hasatdefter-eski') && store.has('baska-uygulama'), 'yalnız kendi eski önbelleğini siler');
  online = false;
  for (const url of ['./', './index.html']) {
    const page = await get(url, 'navigate');
    assert.ok(page && !page.redirected, url + ' internetsiz açılmalı');
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const [, file] of html.matchAll(/(?:src|href)="(\.\/[^"]+\.(?:js|css))"/g)) assert.ok(await get(file), file + ' önbellekte olmalı');
  assert.equal(get('https://bulut.test/rest/v1/kayit'), undefined);
});

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const HasatLogic = require('../app-logic.js');
const HasatProductCatalog = require('../product-catalog.js');
const HasatLedger = require('../ledger.js');

const root = path.resolve(__dirname, '..');
const html = require('../scripts/page.cjs').readPage(root);
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map((match) => match[1]).filter((source) => source.trim());

function createHarness(seedState = {}, now = new Date(), options = {}) {
  const elements = new Map();
  const storage = new Map();
  storage.set('hasatdefter_bulut_v1', options.raw ? seedState : JSON.stringify({ schemaVersion: 4, ...seedState }));
  const makeElement = (id) => ({
    id, value: '', textContent: '', innerHTML: '', className: '', checked: false,
    dataset: {}, files: [], style: {}, handlers: {}, attributes: {},
    classList: {
      values: new Set(),
      add(name) { this.values.add(name); },
      remove(name) { this.values.delete(name); },
      toggle(name, force) {
        const next = force === undefined ? !this.values.has(name) : Boolean(force);
        if (next) this.values.add(name); else this.values.delete(name);
        return next;
      },
      contains(name) { return this.values.has(name); }
    },
    addEventListener(type, callback) { const existing = this.handlers[type]; this.handlers[type] = existing ? (event) => { existing(event); callback(event); } : callback; },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] || null; },
    reset() { this.value = ''; },
    requestSubmit() { if (this.handlers.submit) this.handlers.submit({ preventDefault() {}, target: this }); },
    click() {},
    appendChild() {},
    children: [],
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    remove() {},
    scrollIntoView() {},
    closest(selector) { return selector === 'button' ? this : null; }
  });
  const document = {
    activeElement: null,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeElement(id));
      return elements.get(id);
    },
    addEventListener() {},
    querySelectorAll() { return []; },
    querySelector() { return null; },
    body: makeElement('body'), title: '',
    createElement(tag) { return makeElement(tag); }
  };
  const loadHandlers = [], storageHandlers = [], timers = [];
  const promptResponses = [], confirmMessages = [];
  const createdBlobs = [];
  class CapturedBlob extends Blob {
    constructor(parts, options) {
      super(parts, options);
      createdBlobs.push(this);
    }
  }
  const window = {
    lucide: null,
    __hasatTestMode: true,
    addEventListener(type, callback) { if (type === 'load') loadHandlers.push(callback); if (type === 'storage') storageHandlers.push(callback); }
  };
  const localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) {
      if (localStorage.full) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      storage.set(key, String(value));
    },
    removeItem(key) { storage.delete(key); },
    key(index) { return [...storage.keys()][index] ?? null; },
    get length() { return storage.size; }
  };
  class MockFileReader {
    readAsText(file) {
      this.result = String(file && file.content || '');
      if (typeof this.onload === 'function') this.onload();
    }
  }
  class MockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now.getTime(); }
  }
  const context = {
    console, document, window, localStorage, FileReader: MockFileReader,
    prompt: () => promptResponses.length ? promptResponses.shift() : null, confirm: message => { confirmMessages.push(message); return options.confirm !== false; },
    navigator: {}, location: { protocol: 'http:' },
    tailwind: {}, HasatLogic, HasatProductCatalog, HasatLedger, structuredClone,
    // Yalnız "bu işlem bitince" işleri sıraya alınır; süreli olanlar testte çalışmaz.
    setTimeout: (callback, delay) => { if (!delay) timers.push(callback); return 1; }, clearTimeout: () => {}, setInterval: () => 1,
    URL, Blob: CapturedBlob, Intl, Date: MockDate, Math, Number, String, Array, Object, Map, Set, JSON,
    parseFloat, parseInt, isNaN, Error
  };
  context.globalThis = context;
  for (const [index, source] of scripts.entries()) {
    vm.runInNewContext(source, context, { filename: `index.inline.${index}.js` });
  }
  for (const callback of loadHandlers) callback();
  return {
    elements,
    window, context,
    confirmMessages, localStorage,
    runTimers() { for (const callback of timers.splice(0)) callback(); },
    writeFromOtherTab(value) { storage.set('hasatdefter_bulut_v1', JSON.stringify(value)); },
    fireStorageEvent() { for (const callback of storageHandlers) callback({ key: 'hasatdefter_bulut_v1' }); },
    getState() { return JSON.parse(storage.get('hasatdefter_bulut_v1')); },
    getStorageItem(key) { return storage.get(key) || null; },
    getStorageKeys() { return [...storage.keys()]; },
    getCreatedBlobs() { return createdBlobs.slice(); },
    setPromptResponses(values) { promptResponses.splice(0, promptResponses.length, ...values); },
    setAnalyticsEngine(engine) { window.HasatAnalytics = engine; },
    el(id) { return document.getElementById(id); }
  };
}

test('gizli kısmi tahsilat alanı yalnızca "Kısmen Ödendi" seçiliyken etkindir (tarayıcı doğrulaması siparişi engellemez)', () => {
  const harness = createHarness({ stock: [], orders: [], procurements: [], customers: [] });
  const amount = harness.el('orderCollectedAmount');
  const payment = harness.el('orderPayment');
  const change = () => payment.handlers.change({ target: payment });
  // Varsayılan "Ödenmedi": alan gizli ve devre dışı olmalı; aksi halde min=0.01 kuralı formu sessizce engeller.
  assert.equal(amount.disabled, true);
  payment.value = 'Kısmen Ödendi';
  change();
  assert.equal(amount.disabled, false);
  payment.value = 'Ödendi';
  change();
  assert.equal(amount.disabled, true);
  payment.value = 'Ödenmedi';
  change();
  assert.equal(amount.disabled, true);
});

test('app boot, order create/delivery/payment and oil kg-litre stock movement work end-to-end', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 10, cost: 200 }],
    pkgStock: { '5L Teneke': 60 },
    pkgCosts: { '5L Teneke': 145 },
    orders: [], procurements: [], customers: [],
    listPrices: { Zeytinyağı: 425, ZeytinyağıBulk: 400 }
  });
  const delivery = harness.el('orderDelivery');
  harness.el('orderCustomer').value = 'Test Customer';
  delivery.value = 'Teslim Edildi';
  harness.el('orderPayment').value = 'Ödenmedi';
  harness.el('orderDate').value = '2026-12-14';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  let state = harness.getState();
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].qty, 5);
  assert.equal(state.orders[0].qtyUnit, 'L');
  assert.equal(state.orders[0].saleTotal, 2000);
  assert.equal(state.orders[0].stockDeducted, true);
  assert.equal(state.stock[0].qty, 5.45);
  assert.equal(state.pkgStock['5L Teneke'], 59);

  const orderId = state.orders[0].id;
  harness.el('orderTableBody').handlers.change({
    target: { value: 'Teslim Edilmedi', dataset: { orderDelivery: orderId } }
  });
  state = harness.getState();
  assert.equal(state.stock[0].qty, 10);
  assert.equal(state.pkgStock['5L Teneke'], 60);
  assert.equal(state.orders[0].stockDeducted, false);

  harness.el('orderTableBody').handlers.change({
    target: { value: 'Teslim Edildi', dataset: { orderDelivery: orderId } }
  });
  state = harness.getState();
  assert.equal(state.stock[0].qty, 5.45);
  assert.equal(state.pkgStock['5L Teneke'], 59);

  harness.el('orderTableBody').handlers.change({
    target: { value: 'Ödendi', dataset: { orderPayment: orderId } }
  });
  state = harness.getState();
  assert.equal(state.orders[0].payment, 'Ödendi');
  assert.equal(state.orders[0].collectedAmount, 2000);
});



test('siparişe kısmi ödeme girilir; tahsilat ve kalan alacak doğru hesaplanır', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 10, cost: 200 }],
    pkgStock: { '5L Teneke': 10 }, pkgCosts: { '5L Teneke': 145 },
    orders: [], procurements: [], customers: []
  });
  harness.el('orderCustomer').value = 'Kısmi Ödeme Müşterisi';
  harness.el('orderPayment').value = 'Kısmen Ödendi';
  harness.el('orderCollectedAmount').value = '750';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  let state = harness.getState();
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].saleTotal, 2000);
  assert.equal(state.orders[0].payment, 'Kısmen Ödendi');
  assert.equal(state.orders[0].collectedAmount, 750);
  assert.equal(HasatLogic.getOrderCollected(state.orders[0]), 750);
  assert.equal(state.orders[0].saleTotal - HasatLogic.getOrderCollected(state.orders[0]), 1250);

  harness.el('orderTableBody').handlers.change({
    target: { value: '1200', dataset: { orderCollected: state.orders[0].id } }
  });
  state = harness.getState();
  assert.equal(state.orders[0].payment, 'Kısmen Ödendi');
  assert.equal(state.orders[0].collectedAmount, 1200);

  harness.el('orderTableBody').handlers.change({
    target: { value: 'Ödendi', dataset: { orderPayment: state.orders[0].id } }
  });
  state = harness.getState();
  assert.equal(state.orders[0].payment, 'Ödendi');
  assert.equal(state.orders[0].collectedAmount, 2000);
});

test('sipariş düzenlemede kısmi tahsilat korunur ve güncellenebilir', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 10, cost: 200 }],
    pkgStock: { '5L Teneke': 10 }, pkgCosts: { '5L Teneke': 145 },
    orders: [{
      id: 'partial-order', customer: 'Kısmi Müşteri', product: 'Zeytinyağı',
      qty: 5, qtyUnit: 'L', pkg: '5L Teneke', saleTotal: 2000,
      payment: 'Kısmen Ödendi', collectedAmount: 600, delivery: 'Teslim Edildi',
      stockDeducted: true,
      lines: [{ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: 1, unitPrice: 400 }],
      stockMovements: [{ stockId: 'oil-batch', product: 'Zeytinyağı', category: 'Zeytinyağı', qty: 4.55, cost: 200 }]
    }],
    procurements: [], customers: []
  });
  const editTarget = { dataset: { editOrder: 'partial-order' } };
  editTarget.closest = () => editTarget;
  harness.el('orderTableBody').handlers.click({ target: editTarget });
  assert.equal(harness.el('orderPayment').value, 'Kısmen Ödendi');
  assert.equal(harness.el('orderCollectedAmount').value, '600.00');
  harness.el('orderCollectedAmount').value = '850';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  const state = harness.getState();
  assert.equal(state.orders[0].payment, 'Kısmen Ödendi');
  assert.equal(state.orders[0].collectedAmount, 850);
  assert.equal(HasatLogic.getOrderCollected(state.orders[0]), 850);
});

test('procurement unit cost x quantity synchronizes and editing changes one stock batch, not a second', () => {
  const harness = createHarness({ stock: [], procurements: [], orders: [] });
  harness.el('procProduct').value = 'Zeytinyağı';
  harness.el('procQty').value = '10';
  harness.el('procUnitGoodsCost').value = '200';
  harness.el('procQty').handlers.input({ target: harness.el('procQty') });
  assert.equal(harness.el('procGoodsCost').value, '2000.00');
  harness.el('procShipCost').value = '70';
  harness.el('procPkgCost').value = '0';
  harness.el('procSupplier').value = 'Üretici';
  harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });

  let state = harness.getState();
  assert.equal(state.procurements.length, 1);
  assert.equal(state.stock.length, 1);
  assert.equal(state.stock[0].qty, 10);
  assert.equal(state.stock[0].cost, 207);

  const recordId = state.procurements[0].id;
  harness.el('procTableBody').handlers.click({ target: { dataset: { editProc: recordId } } });
  harness.el('procQty').value = '12';
  harness.el('procUnitGoodsCost').value = '220';
  harness.el('procQty').handlers.input({ target: harness.el('procQty') });
  harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });

  state = harness.getState();
  assert.equal(state.procurements.length, 1);
  assert.equal(state.stock.length, 1);
  assert.equal(state.stock[0].qty, 12);
  assert.equal(state.stock[0].cost, 225.8333);
});


test('schema 12 migration links current records to stable product IDs without changing historic labels or quantities', () => {
  const harness = createHarness({
    schemaVersion: 10,
    oilKgPerLiter: 0.913,
    procurements: [{ id: 'proc-oil', product: 'Zeytinyağı', qty: 10, goodsCost: 2000 }],
    stock: [
      { id: 'stock-oil', procurementId: 'proc-oil', category: 'Zeytinyağı', qty: 7, cost: 200 },
      { id: 'stock-legacy-fig', category: 'Kuru İncir', qty: 2, cost: 400 }
    ],
    orders: [{ id: 'order-1', product: 'Zeytinyağı', qty: 1, lines: [
      { product: 'Kuru İncir Duble Premium', qty: 0.5, qtyUnit: 'kg' }
    ], stockMovements: [{ category: 'Zeytinyağı', product: 'Zeytinyağı', stockId: 'stock-oil', qty: 0.913 }] }],
    consignments: [{ id: 'cons-1', product: 'Ceviz', sentQty: 1 }]
  });
  const state = harness.getState();
  assert.equal(state.schemaVersion, 12);
  assert.equal(state.productCatalog.length, 4);
  assert.equal(state.productCatalog.find(x => x.id === 'prd_oil').saleToStockFactor, 0.913);
  assert.equal(state.procurements[0].productId, 'prd_oil');
  assert.equal(state.stock.find(row => row.id === 'stock-oil').productId, 'prd_oil');
  assert.equal(state.stock.find(row => row.id === 'stock-legacy-fig').productId, undefined, 'ambiguous legacy fig stock is not force-assigned');
  assert.equal(state.orders[0].productId, 'prd_oil');
  assert.equal(state.orders[0].lines[0].productId, 'prd_fig_duble');
  assert.equal(state.orders[0].lines[0].product, 'Kuru İncir Duble Premium');
  assert.equal(state.orders[0].stockMovements[0].productId, 'prd_oil');
  assert.equal(state.consignments[0].productId, 'prd_walnut');
  assert.equal(state.stock[0].qty, 7);
  assert.equal(state.procurements[0].goodsCost, 2000);
  assert.ok(harness.getStorageItem('hasatdefter_bulut_v1_migration_v12'));
});

test('tedarik kodları ürün ailesine göre kalıcı olarak dönüştürülür ve stok hareketleri eşleştirilir', () => {
  const harness = createHarness({
    schemaVersion: 9,
    procurements: [
      { id: 'proc-fig-premium', product: 'Kuru İncir Duble Premium', qty: 2, procurementDate: '2026-12-02', stockBatchId: 'stock-fig-premium', batchCode: 'INC-DP-2026-001' },
      { id: 'proc-oil', product: 'Zeytinyağı', qty: 5, procurementDate: '2026-12-01', stockBatchId: 'stock-oil', batchCode: 'ZY-2026-001' },
      { id: 'proc-fig-a3', product: 'Kuru İncir A3', qty: 3, procurementDate: '2026-12-03', stockBatchId: 'stock-fig-a3', batchCode: 'INC-A3-2026-001' },
      { id: 'proc-walnut', product: 'Ceviz', qty: 4, procurementDate: '2026-12-04', stockBatchId: 'stock-walnut', batchCode: 'CEV-2026-001' }
    ],
    stock: [
      { id: 'stock-oil', procurementId: 'proc-oil', category: 'Zeytinyağı', qty: 5, cost: 200 },
      { id: 'stock-fig-premium', procurementId: 'proc-fig-premium', category: 'Kuru İncir Duble Premium', qty: 2, cost: 500 },
      { id: 'stock-fig-a3', procurementId: 'proc-fig-a3', category: 'Kuru İncir A3', qty: 3, cost: 300 },
      { id: 'stock-walnut', procurementId: 'proc-walnut', category: 'Ceviz', qty: 4, cost: 250 }
    ],
    orders: [{ id: 'order-old', stockMovements: [
      { stockId: 'stock-oil', batchCode: 'ZY-2026-001', qty: 1, cost: 200 },
      { stockId: 'stock-fig-a3', batchCode: 'INC-A3-2026-001', qty: 1, cost: 300 }
    ] }]
  });
  const state = harness.getState();
  assert.equal(state.schemaVersion, 12);
  assert.deepEqual(
    state.procurements.map(item => [item.product, item.batchCode]),
    [['Kuru İncir Duble Premium', 'İNC01'], ['Zeytinyağı', 'ZY01'],
      ['Kuru İncir A3', 'İNC02'], ['Ceviz', 'CVZ01']]
  );
  assert.equal(state.stock.find(item => item.id === 'stock-oil').batchCode, 'ZY01');
  assert.equal(state.stock.find(item => item.id === 'stock-fig-a3').batchCode, 'İNC02');
  assert.equal(state.orders[0].stockMovements[0].batchCode, 'ZY01');
  assert.equal(state.orders[0].stockMovements[1].batchCode, 'İNC02');
  assert.ok(harness.getStorageItem('hasatdefter_bulut_v1_migration_v12'));
});

test('schema 10 migration repairs procurement links from a unique FIFO batch owner without changing quantities', () => {
  const harness = createHarness({
    schemaVersion: 10,
    procurements: [
      { id: 'proc-oil-1', product: 'Zeytinyağı', qty: 10, goodsCost: 2000 },
      { id: 'proc-oil-2', product: 'Zeytinyağı', qty: 12, goodsCost: 2400 }
    ],
    stock: [
      { id: 'stock-oil-1', procurementId: 'proc-oil-1', category: 'Zeytinyağı', qty: 4, cost: 200 },
      { id: 'stock-oil-2', procurementId: 'proc-oil-2', category: 'Zeytinyağı', qty: 12, cost: 200 }
    ],
    orders: []
  });
  const state = harness.getState();
  assert.equal(state.procurements[0].stockBatchId, 'stock-oil-1');
  assert.equal(state.procurements[0].stockQtyAdded, 10);
  assert.equal(state.procurements[1].stockBatchId, 'stock-oil-2');
  assert.equal(state.procurements[1].stockQtyAdded, 12);
  assert.equal(state.stock[0].qty, 4);
  assert.equal(state.stock[1].qty, 12);
  assert.equal(state.procurementStockLinkMigration, true);
  const stored = JSON.parse(harness.getStorageItem('hasatdefter_bulut_v1'));
  assert.equal(stored.procurements[0].stockBatchId, 'stock-oil-1');
});

test('legacy data migration creates a recovery copy and preserves the oil sale amount', () => {
  const harness = createHarness({
    schemaVersion: 3,
    stock: [{ id: 'legacy-oil', name: 'Eski stok', category: 'Zeytinyağı', qty: 25, cost: 180 }],
    orders: [{
      id: 'legacy-order', customer: 'Eski müşteri', product: 'Zeytinyağı', qty: 2,
      pkg: '5L Teneke', pkgCount: 2, unitPrice: 2000, saleTotal: 4000,
      payment: 'Kısmen Ödendi', collectedAmount: 1000, delivery: 'Teslim Edilmedi'
    }]
  });
  const state = harness.getState();
  assert.equal(state.schemaVersion, 12);
  assert.equal(state.orders[0].qty, 10);
  assert.equal(state.orders[0].qtyUnit, 'L');
  assert.equal(state.orders[0].saleTotal, 4000);
  assert.equal(state.orders[0].payment, 'Kısmen Ödendi');
  assert.equal(state.orders[0].collectedAmount, 1000);
  assert.equal(state.orders[0].legacyPartialCollectedAmount, undefined);
  assert.ok(harness.getStorageItem('hasatdefter_bulut_v1_migration_v12'));
  assert.equal(harness.getStorageItem('hasatdefter_bulut_v1'), JSON.stringify(state));
});

test('schema 8 migration tracks the existing 80L returnable drum as an asset at the customer', () => {
  const harness = createHarness({
    schemaVersion: 7,
    oilKgPerLiter: 0.91,
    orders: [{
      id: 'suleyman-80l', customer: 'Süleyman Abi Çaycı',
      product: 'Zeytinyağı', qty: 80, qtyUnit: 'L',
      pkg: '80L İade Bidon', pkgCount: 1, saleTotal: 24000,
      delivery: 'Teslim Edildi', stockDeducted: true,
      orderDate: '2026-12-12', deliveryDate: '2026-12-12',
      lines: [{ product: 'Zeytinyağı', qty: 80, qtyUnit: 'L', pkg: '80L İade Bidon', pkgCount: 1, unitPrice: 300 }],
      stockMovements: [{ qty: 72.8, cost: 161.8868 }]
    }]
  });
  const state = harness.getState();
  assert.equal(state.schemaVersion, 12);
  assert.equal(state.returnableContainerAssets.length, 1);
  assert.equal(state.returnableContainerAssets[0].package, '80L İade Bidon');
  assert.equal(state.returnableContainerAssets[0].capacityL, 80);
  assert.equal(state.returnableContainerAssets[0].status, 'with_customer');
  assert.equal(state.returnableContainerAssets[0].currentCustomer, 'Süleyman Abi Çaycı');
  assert.equal(state.returnableContainerAssets[0].currentOrderId, 'suleyman-80l');
  assert.equal(state.returnableContainerAssets[0].acquisitionCost, null);
});

test('returnable asset register creates product and package identity from the catalog', () => {
  const harness = createHarness({
    productCatalog: [{
      id: 'prd_crate', name: 'Meyve Kasası', family: 'general',
      purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
      purchaseToStockFactor: 1, saleToStockFactor: 1, quantityStep: 1,
      price: 50, bulkPrice: 0, bulkPriceThreshold: 0, batchPrefix: 'KASA',
      active: true,
      packages: [{
        id: 'returnable-crate-10', name: 'Geri Dönüşlü Kasa',
        capacity: 10, unit: 'kg', cost: 0, active: true,
        isPackaging: true, returnable: true
      }]
    }],
    returnableContainerAssets: [], orders: [], procurements: []
  });
  harness.setPromptResponses(['1', '2']);
  harness.el('addReturnableContainerBtn').handlers.click();
  const state = harness.getState();
  assert.equal(state.returnableContainerAssets.length, 2);
  assert.ok(state.returnableContainerAssets.every(asset =>
    asset.productId === 'prd_crate' &&
    asset.packageId === 'returnable-crate-10' &&
    asset.package === 'Geri Dönüşlü Kasa' &&
    asset.status === 'available'
  ));
});

test('same-named reusable package assets are not assigned across different products', () => {
  const sharedPackageName = '10L Geri Dönüşlü Kasa';
  const catalog = [
    {
      id: 'prd_crate_a', name: 'Elma Kasası', family: 'general',
      purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
      purchaseToStockFactor: 1, saleToStockFactor: 1, quantityStep: 1,
      price: 50, bulkPrice: 0, bulkPriceThreshold: 0, batchPrefix: 'ELMA', active: true,
      packages: [{
        id: 'apple-crate-10', name: sharedPackageName,
        capacity: 10, unit: 'kg', cost: 0, active: true,
        isPackaging: true, returnable: true
      }]
    },
    {
      id: 'prd_crate_b', name: 'Armut Kasası', family: 'general',
      purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
      purchaseToStockFactor: 1, saleToStockFactor: 1, quantityStep: 1,
      price: 50, bulkPrice: 0, bulkPriceThreshold: 0, batchPrefix: 'ARMUT', active: true,
      packages: [{
        id: 'pear-crate-10', name: sharedPackageName,
        capacity: 10, unit: 'kg', cost: 0, active: true,
        isPackaging: true, returnable: true
      }]
    }
  ];
  const harness = createHarness({
    productCatalog: catalog,
    stock: [{
      id: 'apple-crate-batch', productId: 'prd_crate_a',
      name: 'Elma Kasası partisi', category: 'Elma Kasası',
      qty: 20, cost: 10
    }],
    pkgStock: { [sharedPackageName]: 3 },
    returnableContainerAssets: [{
      id: 'pear-only-asset', productId: 'prd_crate_b', packageId: 'pear-crate-10',
      product: 'Armut Kasası', package: sharedPackageName,
      capacity: 10, capacityUnit: 'kg', status: 'available',
      currentCustomer: null, currentOrderId: null, movements: []
    }],
    orders: [], procurements: []
  });
  harness.el('orderLinesContainer').handlers.change({
    target: { value: 'Elma Kasası', dataset: { lineIdx: '0', lineField: 'product' } }
  });
  harness.el('orderLinesContainer').handlers.change({
    target: { value: sharedPackageName, dataset: { lineIdx: '0', lineField: 'pkg' } }
  });
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '10', dataset: { lineIdx: '0', lineField: 'qty' } }
  });
  harness.el('orderCustomer').value = 'Bayi Elma';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  const state = harness.getState();
  assert.equal(state.orders.length, 0, 'wrong-product assets must not satisfy a reusable package requirement');
  assert.equal(state.stock[0].qty, 20, 'stock reduction must roll back atomically');
  assert.equal(state.pkgStock[sharedPackageName], 3);
  assert.equal(state.returnableContainerAssets[0].status, 'available');
  assert.equal(state.returnableContainerAssets[0].currentOrderId, null);
});

test('new catalog returnable package uses the asset ledger only and restores FIFO on order deletion', () => {
  const harness = createHarness({
    productCatalog: [{
      id: 'prd_crate', name: 'Meyve Kasası', family: 'general',
      purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
      purchaseToStockFactor: 1, saleToStockFactor: 1, quantityStep: 1,
      price: 50, bulkPrice: 0, bulkPriceThreshold: 0, batchPrefix: 'KASA',
      active: true,
      packages: [{
        id: 'returnable-crate-10', name: 'Geri Dönüşlü Kasa',
        capacity: 10, unit: 'kg', cost: 0, active: true,
        isPackaging: true, returnable: true
      }]
    }],
    stock: [{
      id: 'crate-order-batch', productId: 'prd_crate',
      name: 'Meyve Kasası partisi', category: 'Meyve Kasası',
      qty: 20, cost: 10
    }],
    pkgStock: { 'Geri Dönüşlü Kasa': 4 },
    pkgCosts: { 'Geri Dönüşlü Kasa': 0 },
    returnableContainerAssets: [{
      id: 'crate-asset-1', package: 'Geri Dönüşlü Kasa',
      productId: 'prd_crate', packageId: 'returnable-crate-10',
      capacity: 10, capacityUnit: 'kg', status: 'available',
      currentCustomer: null, currentOrderId: null, movements: []
    }],
    orders: [], procurements: [], consignments: []
  });
  harness.el('orderLinesContainer').handlers.change({
    target: { value: 'Meyve Kasası', dataset: { lineIdx: '0', lineField: 'product' } }
  });
  harness.el('orderLinesContainer').handlers.change({
    target: { value: 'Geri Dönüşlü Kasa', dataset: { lineIdx: '0', lineField: 'pkg' } }
  });
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '10', dataset: { lineIdx: '0', lineField: 'qty' } }
  });
  harness.el('orderCustomer').value = 'Bayi Kasa';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  let state = harness.getState();
  assert.equal(state.orders.length, 1);
  const order = state.orders[0];
  assert.equal(order.lines[0].productId, 'prd_crate');
  assert.equal(order.lines[0].pkg, 'Geri Dönüşlü Kasa');
  assert.equal(order.lines[0].packageReturnableSnapshot, true);
  assert.equal(order.lines[0].packageIsPackagingSnapshot, true);
  assert.equal(state.stock[0].qty, 10);
  assert.equal(state.pkgStock['Geri Dönüşlü Kasa'], 4,
    'reusable packaging must not also be deducted from disposable package inventory');
  assert.equal(state.returnableContainerAssets[0].status, 'with_customer');
  assert.equal(state.returnableContainerAssets[0].currentOrderId, order.id);
  assert.equal(state.returnableContainerAssets[0].currentCustomer, 'Bayi Kasa');

  harness.el('orderTableBody').handlers.click({
    target: { closest(selector) {
      return selector === 'button' || selector === '[data-returnable-container-order]'
        ? { dataset: { returnableContainerOrder: order.id } } : null;
    } }
  });
  state = harness.getState();
  assert.equal(state.returnableContainerAssets[0].status, 'available');
  assert.equal(state.returnableContainerAssets[0].currentOrderId, null);

  harness.el('orderTableBody').handlers.click({
    target: { closest() { return { dataset: { delOrder: order.id } }; } }
  });
  state = harness.getState();
  assert.equal(state.orders.length, 0);
  assert.equal(state.stock[0].qty, 20);
  assert.equal(state.pkgStock['Geri Dönüşlü Kasa'], 4);
  assert.equal(state.returnableContainerAssets[0].status, 'available');
});

test('cevizde ambalaj seçimi, otomatik poşet maliyeti ve stok düşümü uygulanmaz', () => {
  const harness = createHarness({
    stock: [{ id: 'walnut', name: 'Ceviz', category: 'Ceviz', qty: 10, cost: 100 }],
    pkgStock: { Poşet: 20 }, pkgCosts: { Poşet: 8 }, orders: [], procurements: []
  });
  harness.el('orderLinesContainer').handlers.change({
    target: { value: 'Ceviz', dataset: { lineIdx: '0', lineField: 'product' } }
  });
  const rendered = harness.el('orderLinesContainer').innerHTML;
  assert.match(rendered, /Ambalaj uygulanmaz/);
  assert.doesNotMatch(rendered, /data-line-field="pkg"/);
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '6', dataset: { lineIdx: '0', lineField: 'qty' } }
  });
  harness.el('orderCustomer').value = 'Test Customer';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  const state = harness.getState();
  assert.equal(state.orders[0].product, 'Ceviz');
  assert.equal(state.orders[0].qty, 6);
  assert.equal(state.orders[0].pkgCost, 0);
  assert.equal(state.orders[0].pkgCount, 0);
  assert.equal(state.stock[0].qty, 4);
  assert.equal(state.pkgStock['Poşet'], 20);
});

test('kuru incir 1 kg kabı için 1,5 kg satış iki kap ve 1,5 kg stok düşer', () => {
  const harness = createHarness({
    stock: [{ id: 'fig', name: 'Kuru İncir A3 (Tedarik)', category: 'Kuru İncir A3', qty: 2, cost: 500 }],
    pkgStock: { '1 kg Sızdırmaz Kap': 5 },
    pkgCosts: { '1 kg Sızdırmaz Kap': 34 }, orders: [], procurements: []
  });
  harness.el('orderLinesContainer').handlers.change({
    target: { value: 'Kuru İncir A3', dataset: { lineIdx: '0', lineField: 'product' } }
  });
  harness.el('orderLinesContainer').handlers.change({
    target: { value: '1 kg Sızdırmaz Kap', dataset: { lineIdx: '0', lineField: 'pkg' } }
  });
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '1.5', dataset: { lineIdx: '0', lineField: 'qty' } }
  });
  harness.el('orderCustomer').value = 'Test Customer';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  const state = harness.getState();
  assert.equal(state.orders[0].qty, 1.5);
  assert.equal(state.orders[0].pkgCount, 2);
  assert.equal(state.orders[0].pkgCost, 68);
  assert.equal(state.stock[0].qty, 0.5);
  assert.equal(state.pkgStock['1 kg Sızdırmaz Kap'], 3);
});

test('weekly close follows Istanbul time, closes elapsed weeks automatically and reports the current week without a receipt lock', () => {
  const now = new Date('2026-12-14T00:30:00.000Z'); // 03:30 Monday in Istanbul
  const harness = createHarness({
    activeWeek: '2026-W50', weekReceiptPrinted: true, weeklyClosings: [],
    stock: [], procurements: [], customers: [],
    orders: [
      { id: 'this-week', customer: 'A', product: 'Ceviz', qty: 1, saleTotal: 1000, payment: 'Ödenmedi', delivery: 'Teslim Edildi', orderDate: '2026-12-14' },
      { id: 'last-week', customer: 'B', product: 'Ceviz', qty: 1, saleTotal: 5000, payment: 'Ödendi', delivery: 'Teslim Edildi', orderDate: '2026-12-07' }
    ]
  }, now);
  const state = harness.getState();
  assert.equal(state.activeWeek, '2026-W51');
  assert.equal(state.weekReceiptPrinted, false);
  assert.equal(state.weeklyClosings.length, 1);
  assert.equal(state.weeklyClosings[0].week, '2026-W50');
  assert.equal(state.weeklyClosings[0].revenue, 5000);
  assert.equal(state.weeklyClosings[0].orderCount, 1);
  const preview = harness.el('weekReceiptPreview').textContent;
  assert.match(preview, /Hafta: 2026-W51/);
  assert.match(preview, /Teslim edilen sipariş: 1/);
  assert.match(preview, /Ciro: ₺1\.000/);
  assert.equal(harness.el('nextWeekBtn').handlers.click, undefined);
  harness.el('printWeekReceiptBtn').handlers.click();
  assert.equal(harness.getState().activeWeek, '2026-W51');
});

test('future weekly periods are rejected and premature historical closing records are voided', () => {
  const harness = createHarness({
    activeWeek: '2027-W01', weeklyClosings: [{ week: '2026-W51', revenue: 999, orderCount: 1 }],
    stock: [], procurements: [], customers: [], orders: []
  }, new Date('2026-12-14T12:00:00.000Z'));
  const state = harness.getState();
  assert.equal(state.activeWeek, '2026-W51');
  assert.equal(state.weeklyClosings[0].voided, true);
  assert.match(state.weeklyClosings[0].voidReason, /Hafta bitmeden/);
});

test('Istanbul date key and ISO week do not depend on the device timezone', () => {
  const instant = new Date('2026-12-13T21:30:00.000Z'); // 00:30 Monday in Istanbul
  assert.equal(HasatLogic.toLocalDateKey(instant), '2026-12-14');
  assert.equal(HasatLogic.getISOWeekKey(instant), '2026-W51');
});


test('JSON yedeğini geri yükleme mevcut verinin kurtarma kopyasını alır', () => {
  const harness = createHarness({
    stock: [{ id: 'old', name: 'Eski stok', category: 'Ceviz', qty: 4, cost: 90 }],
    orders: [], procurements: []
  });
  const imported = {
    format: 'HasatDefterBackup', schemaVersion: 4,
    state: {
      schemaVersion: 4,
      stock: [{ id: 'new', name: 'Yeni stok', category: 'Zeytinyağı', qty: 20, cost: 210 }],
      orders: [], procurements: []
    }
  };
  harness.el('importJsonInput').files = [{ content: JSON.stringify(imported) }];
  harness.el('importJsonInput').handlers.change({ target: harness.el('importJsonInput') });
  const state = harness.getState();
  assert.equal(state.stock.length, 1);
  assert.equal(state.stock[0].id, 'new');
  const backupKey = harness.getStorageKeys().find((key) => key.startsWith('hasatdefter_bulut_v1_before_import_'));
  assert.ok(backupKey, 'Previous data snapshot should be stored before import');
  const previousState = JSON.parse(harness.getStorageItem(backupKey));
  assert.equal(previousState.stock[0].id, 'old');
});


test('boş, bozuk veya tanınmayan JSON yedeği mevcut veriyi değiştirmez', () => {
  const harness = createHarness({
    stock: [{ id: 'keep-stock', name: 'Korunacak stok', category: 'Ceviz', qty: 7, cost: 120 }],
    orders: [{ id: 'keep-order', customer: 'Mevcut müşteri', saleTotal: 840 }],
    procurements: []
  });
  const before = harness.getState();
  const invalidFiles = [
    '{ bozuk json',
    JSON.stringify({}),
    JSON.stringify({ format: 'OtherBackup', state: { stock: [], orders: [] } }),
    JSON.stringify({ format: 'HasatDefterBackup', state: { stock: {}, orders: [] } }),
    JSON.stringify([])
  ];
  for (const content of invalidFiles) {
    harness.el('importJsonInput').files = [{ content }];
    harness.el('importJsonInput').handlers.change({ target: harness.el('importJsonInput') });
    assert.deepEqual(harness.getState(), before);
  }
  assert.equal(harness.getStorageKeys().some(key => key.startsWith('hasatdefter_bulut_v1_before_import_')), false);
});

test('geçerli eski şema yedeği normalleştirilir ve mevcut verinin kurtarma kopyası alınır', () => {
  const harness = createHarness({
    stock: [{ id: 'old-stock', name: 'Eski stok', category: 'Ceviz', qty: 3, cost: 100 }],
    orders: [], procurements: []
  });
  const backup = {
    format: 'HasatDefterBackup',
    schemaVersion: 4,
    state: {
      schemaVersion: 4,
      stock: [{ id: 'restored-stock', name: 'Geri gelen stok', category: 'Zeytinyağı', qty: 12, cost: 210 }],
      orders: [],
      procurements: []
    }
  };
  harness.el('importJsonInput').files = [{ content: JSON.stringify(backup) }];
  harness.el('importJsonInput').handlers.change({ target: harness.el('importJsonInput') });
  const state = harness.getState();
  assert.equal(state.stock[0].id, 'restored-stock');
  assert.equal(state.schemaVersion, 12);
  const key = harness.getStorageKeys().find(item => item.startsWith('hasatdefter_bulut_v1_before_import_'));
  assert.ok(key);
  assert.equal(JSON.parse(harness.getStorageItem(key)).stock[0].id, 'old-stock');
});

test('yetersiz ambalaj stokunda teslimat siparişi ve ürün stoğu değişmeden kalır', () => {
  const harness = createHarness({
    stock: [{ id: 'oil', name: 'Yağ', category: 'Zeytinyağı', qty: 10, cost: 200 }],
    pkgStock: { '5L Teneke': 0 }, pkgCosts: { '5L Teneke': 145 },
    orders: [], procurements: []
  });
  harness.el('orderCustomer').value = 'Test Customer';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  const state = harness.getState();
  assert.equal(state.orders.length, 0);
  assert.equal(state.stock[0].qty, 10);
  assert.equal(state.pkgStock['5L Teneke'], 0);
});

test('teslim edilmiş siparişin düzenlenmesi aynı stoğu iki kez düşmez', () => {
  const harness = createHarness({
    stock: [{ id: 'oil', name: 'Yağ', category: 'Zeytinyağı', qty: 10, cost: 200 }],
    pkgStock: { '5L Teneke': 60 }, pkgCosts: { '5L Teneke': 145 },
    orders: [], procurements: []
  });
  harness.el('orderCustomer').value = 'Test Customer';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  let state = harness.getState();
  const id = state.orders[0].id;
  assert.equal(state.stock[0].qty, 5.45);
  harness.el('orderTableBody').handlers.click({ target: { dataset: { editOrder: id }, closest() { return this; } } });
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  state = harness.getState();
  assert.equal(state.orders.length, 1);
  assert.equal(state.stock[0].qty, 5.45);
  assert.equal(state.pkgStock['5L Teneke'], 59);
});


test('smart analysis separates paid sales from unpaid customer balances and aggregates only remaining debt', () => {
  const harness = createHarness({
    stock: [], procurements: [],
    orders: [
      { id: 'paid-a', customer: 'Ali', product: 'Zeytinyağı', saleTotal: 25000, payment: 'Ödendi', delivery: 'Teslim Edildi' },
      { id: 'unpaid-a', customer: 'Ali', product: 'Ceviz', saleTotal: 5000, payment: 'Ödenmedi', delivery: 'Teslim Edildi' },
      { id: 'unpaid-b', customer: 'Veli', product: 'Kuru İncir', saleTotal: 3000, payment: 'Ödenmedi', delivery: 'Teslim Edilmedi' },
      { id: 'partial-legacy', customer: 'Veli', product: 'Ceviz', saleTotal: 1000, payment: 'Ödenmedi', legacyPartialCollectedAmount: 400, delivery: 'Teslim Edildi' }
    ]
  });
  harness.setAnalyticsEngine(require('../analytics-engine.js'));
  const answer = harness.el('analysisAnswer');
  const wrapper = { querySelector() { return answer; } };
  const ask = (question) => {
    const button = {
      dataset: { analysisQuestion: question },
      parentElement: wrapper
    };
    button.closest = () => button;
    harness.el('analysisQuestionGroups').handlers.click({ target: button });
    return answer.innerHTML;
  };

  const debt = ask('Hangi müşterilerin ödenmemiş borcu var?');
  assert.match(debt, /Ali/);
  assert.match(debt, /Veli/);
  assert.doesNotMatch(debt, /25\.000/);
  assert.doesNotMatch(debt, /3\.000/); // Veli's total includes a 400 TL legacy receipt.
  assert.match(debt, /5\.000/);
  assert.match(debt, /600/); // Only delivered orders count as collectible customer debt.

  const sales = ask('Hangi müşterilerin toplam alışveriş tutarı en yüksek?');
  assert.match(sales, /Ali/);
  assert.match(sales, /30\.000/);
  assert.match(sales, /Veli/);
  assert.match(sales, /1\.000/); // Undelivered order is excluded from realized sales.
});

test('smart analysis refuses to invent an answer for an unsupported question', () => {
  const harness = createHarness({
    stock: [], procurements: [],
    orders: [{ id: 'one', customer: 'Ali', product: 'Ceviz', saleTotal: 1000, payment: 'Ödendi' }]
  });
  harness.setAnalyticsEngine(require('../analytics-engine.js'));
  const answer = harness.el('analysisAnswer');
  const button = {
    dataset: { analysisQuestion: 'Yarın hava nasıl olacak?' },
    parentElement: { querySelector() { return answer; } }
  };
  button.closest = () => button;
  harness.el('analysisQuestionGroups').handlers.click({ target: button });
  assert.match(answer.innerHTML, /henüz yanıtlayamıyorum/);
  assert.doesNotMatch(answer.innerHTML, /₺/);
});


test('smart analysis exact routes calculate period sales, supplier debt, packaging value and collection ratio independently', () => {
  const harness = createHarness({
    stock: [{ id: 'oil', name: 'Zeytinyağı', category: 'Zeytinyağı', qty: 10, cost: 200 }],
    pkgStock: { '5L Teneke': 4 }, pkgCosts: { '5L Teneke': 100 },
    procurements: [
      { id: 'p1', supplier: 'Tedarikçi A', product: 'Zeytinyağı', qty: 10, goodsCost: 2000, shipCost: 100, pkgCost: 50, supplierPaidAmount: 1000 }
    ],
    orders: [
      { id: 'paid', customer: 'Ali', product: 'Zeytinyağı', qty: 2, saleTotal: 1000, payment: 'Ödendi', delivery: 'Teslim Edildi', orderDate: '2026-12-14', lines: [{ product: 'Zeytinyağı', qty: 2, unitPrice: 500 }] },
      { id: 'unpaid', customer: 'Veli', product: 'Ceviz', qty: 1, saleTotal: 500, payment: 'Ödenmedi', delivery: 'Teslim Edildi', orderDate: '2026-12-14', lines: [{ product: 'Ceviz', qty: 1, unitPrice: 500 }] }
    ]
  });
  harness.setAnalyticsEngine(require('../analytics-engine.js'));
  const answer = harness.el('analysisAnswer');
  const ask = (question) => {
    const button = { dataset: { analysisQuestion: question }, parentElement: { querySelector() { return answer; } } };
    button.closest = () => button;
    harness.el('analysisQuestionGroups').handlers.click({ target: button });
    return answer.innerHTML;
  };
  assert.match(ask('Tedarikçi borçlarımın toplamı ne kadar?'), /₺1\.000/);
  assert.match(ask('Ambalaj stoklarımın toplam mali değeri nedir?'), /₺400/);
  assert.match(ask('Satışlarımın ne kadarı tahsil edilmiş durumda?'), /%66,7/);
  assert.match(ask('Ürün bazında toplam satış cirom nedir?'), /<span>Zeytinyağı<\/span><strong>₺1\.000/);
});


test('legacy procurement payments are excluded from confirmed supplier debt and shown as unallocated balance', () => {
  const harness = createHarness({
    stock: [], orders: [],
    procurements: [
      { id: 'legacy-p1', supplier: 'Eski Tedarikçi', product: 'Zeytinyağı', qty: 10,
        goodsCost: 2000, shipCost: 100, pkgCost: 50, paidAmount: 1000 }
    ]
  });
  harness.setAnalyticsEngine(require('../analytics-engine.js'));
  const answer = harness.el('analysisAnswer');
  const button = {
    dataset: { analysisQuestion: 'Tedarikçi borçlarımın toplamı ne kadar?' },
    parentElement: { querySelector() { return answer; } }
  };
  button.closest = () => button;
  harness.el('analysisQuestionGroups').handlers.click({ target: button });
  assert.match(answer.innerHTML, /an-answer-value">₺0,00/);
  assert.match(answer.innerHTML, /Teyit edilmemiş eski kayıt bakiyesi<\/span><strong>₺1\.150,00/);
});


test('fire/numune maliyeti stoktan düşülen FIFO partilerinin gerçek maliyetini kullanır', () => {
  const harness = createHarness({
    stock: [
      { id: 'old', name: 'Eski yağ partisi', category: 'Zeytinyağı', qty: 1, cost: 100 },
      { id: 'new', name: 'Yeni yağ partisi', category: 'Zeytinyağı', qty: 9, cost: 200 }
    ],
    wasteLogs: [], procurements: [], orders: []
  });
  harness.el('wasteType').value = 'Numune';
  harness.el('wasteName').value = 'Test alıcısı';
  harness.el('wasteProduct').value = 'Zeytinyağı';
  harness.el('wastePackage').value = 'Ambalajsız';
  harness.el('wasteQty').value = '2';
  harness.el('wasteForm').handlers.submit({ preventDefault() {} });
  const state = harness.getState();
  assert.equal(state.stock[0].qty, 0);
  assert.equal(state.stock[1].qty, 8.18);
  assert.equal(state.wasteLogs[0].costImpact, 264);
});


test('satış dışı çıkış düzeltmesi katalogdaki yeniden adlandırılmış ürünü ve tarihsel stok katsayısını korur', () => {
  const harness = createHarness({
    productCatalog: [{
      id: 'prd_oil', name: 'Yeni Hasat Yağı', aliases: ['Zeytinyağı'],
      family: 'oil', purchaseUnit: 'kg', saleUnit: 'L', stockUnit: 'kg',
      purchaseToStockFactor: 1, saleToStockFactor: 0.905, quantityStep: 1,
      price: 425, bulkPrice: 400, bulkPriceThreshold: 3, batchPrefix: 'ZY', active: true
    }, {
      id: 'prd_test_powder', name: 'Meyve Tozu', aliases: [],
      family: 'general', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
      purchaseToStockFactor: 1, saleToStockFactor: 0.8, quantityStep: 1,
      price: 100, bulkPrice: 0, bulkPriceThreshold: 0, batchPrefix: 'TOZ', active: true,
      packages: []
    }],
    stock: [{
      id: 'powder-batch', productId: 'prd_test_powder', name: 'Meyve Tozu partisi',
      category: 'Meyve Tozu', qty: 8.4, cost: 100
    }],
    wasteLogs: [{
      id: 'old-powder-waste', type: 'Numune', personName: 'Önceki alıcı',
      productId: 'prd_test_powder', product: 'Meyve Tozu',
      saleUnitSnapshot: 'kg', saleToStockFactorSnapshot: 0.8, stockUnitSnapshot: 'kg',
      qty: 2, qtyUnit: 'kg', stockQty: null, package: 'Ambalajsız',
      packageCount: 0, stockMovements: [], costImpact: 160
    }],
    orders: [], procurements: []
  });
  harness.setPromptResponses(['3', '5', 'Yeni alıcı', '1', '3']);
  harness.el('wasteList').handlers.click({
    target: { closest() { return { dataset: { editWaste: 'old-powder-waste' } }; } }
  });
  const state = harness.getState();
  assert.equal(state.wasteLogs[0].productId, 'prd_test_powder');
  assert.equal(state.wasteLogs[0].product, 'Meyve Tozu');
  assert.equal(state.wasteLogs[0].qty, 3);
  assert.equal(state.wasteLogs[0].stockQty, 2.4);
  assert.equal(state.wasteLogs[0].saleToStockFactorSnapshot, 0.8);
  assert.equal(state.stock.find(row => row.id === 'powder-batch').qty, 7.6);
  assert.equal(state.wasteLogs[0].costImpact, 240);
});

test('hediye türü ürün seçimini korur ve zeytinyağı ambalaj miktarını hesaplar', () => {
  const harness = createHarness({
    stock: [{ id: 'oil', name: 'Yağ', category: 'Zeytinyağı', qty: 10, cost: 100 }],
    pkgStock: { '750 ml Cam Şişe': 10 },
    pkgCosts: { '750 ml Cam Şişe': 48 },
    wasteLogs: [], orders: [], procurements: []
  });
  harness.el('wasteType').value = 'Hediye';
  harness.el('wasteType').handlers.change();
  assert.equal(harness.el('wasteProduct').value, 'Zeytinyağı');
  assert.equal(harness.el('wasteProduct').disabled, false);
  assert.equal(harness.el('wastePackage').value, '750 ml Cam Şişe');
  assert.equal(harness.el('wastePackage').disabled, false);
  harness.el('wastePackageCount').value = '3';
  harness.el('wastePackageCount').handlers.input();
  assert.equal(harness.el('wasteQty').value, '2.25');
  assert.match(harness.el('wasteQtyUnit').textContent, /Toplam litre/);
});

test('ceviz hediye çıkışında alıcı adı kaydedilir ve poşet adedi otomatik hesaplanır', () => {
  const harness = createHarness({
    stock: [{ id: 'walnut', name: 'Ceviz', category: 'Ceviz', qty: 20, cost: 80 }],
    pkgStock: { 'Poşet': 20 },
    pkgCosts: { 'Poşet': 2 },
    wasteLogs: [], orders: [], procurements: []
  });
  harness.el('wasteType').value = 'Hediye';
  harness.el('wasteProduct').value = 'Ceviz';
  harness.el('wasteProduct').handlers.change();
  assert.equal(harness.el('wasteProduct').value, 'Ceviz');
  harness.el('wasteName').value = 'Ahmet';
  harness.el('wasteQty').value = '6';
  harness.el('wastePackage').value = 'Poşet';
  harness.el('wastePackage').handlers.change();
  assert.equal(harness.el('wastePackageCount').value, '2');
  harness.el('wasteForm').handlers.submit({ preventDefault() {} });
  const saved = harness.getState().wasteLogs[0];
  assert.equal(saved.personName, 'Ahmet');
  assert.equal(saved.product, 'Ceviz');
  assert.equal(saved.type, 'Hediye');
  assert.equal(saved.packageCount, 2);
});


test('ceviz poşetli hediye düzeltmesi otomatik poşet adedinin maliyetini de yeniden hesaplar', () => {
  const harness = createHarness({
    stock: [{
      id: 'walnut-gift-batch', productId: 'prd_walnut', name: 'Ceviz partisi',
      category: 'Ceviz', qty: 14, cost: 80
    }],
    pkgStock: { 'Poşet': 18 }, pkgCosts: { 'Poşet': 2 },
    wasteLogs: [{
      id: 'old-walnut-gift', type: 'Hediye', personName: 'Ahmet',
      product: 'Ceviz', productId: 'prd_walnut', saleUnitSnapshot: 'kg',
      saleToStockFactorSnapshot: 1, stockUnitSnapshot: 'kg',
      qty: 6, qtyUnit: 'kg', stockQty: 6, package: 'Poşet',
      packageCount: 2, packageIsPackagingSnapshot: true,
      packageReturnableSnapshot: false, stockMovements: [], costImpact: 480
    }],
    orders: [], procurements: []
  });
  harness.setPromptResponses(['2', '4', 'Ahmet', '1', '6']);
  harness.el('wasteList').handlers.click({
    target: { closest() { return { dataset: { editWaste: 'old-walnut-gift' } }; } }
  });
  const state = harness.getState();
  const edited = state.wasteLogs[0];
  assert.equal(edited.productId, 'prd_walnut');
  assert.equal(edited.package, 'Poşet');
  assert.equal(edited.packageCount, 2);
  assert.equal(edited.packageCostImpact, 4);
  assert.equal(edited.costImpact, 484);
  assert.equal(state.pkgStock['Poşet'], 18);
  assert.equal(state.stock[0].qty, 14);
});

test('hediye modülünde boş 750 ml cam şişe yalnızca ambalaj stoğunu ve maliyetini düşer', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 5, cost: 100 }],
    pkgStock: { '750 ml Cam Şişe': 10 },
    pkgCosts: { '750 ml Cam Şişe': 48 },
    wasteLogs: [], orders: [], procurements: []
  });
  const initialOilStock = harness.getState().stock[0].qty;
  harness.el('wasteType').value = 'Hediye';
  harness.el('wasteType').handlers.change();
  harness.el('wasteProduct').value = 'Boş 750 ml Cam Şişe';
  harness.el('wasteProduct').handlers.change();
  assert.equal(harness.el('wastePackage').value, '750 ml Cam Şişe');
  assert.equal(harness.el('wasteQty').value, '1');
  assert.match(harness.el('wasteQtyUnit').textContent, /Boş şişe adedi/);
  harness.el('wasteName').value = 'Mehmet Bey';
  harness.el('wastePackageCount').value = '2';
  harness.el('wastePackageCount').handlers.input();
  harness.el('wasteForm').handlers.submit({ preventDefault() {} });
  const state = harness.getState();
  assert.equal(state.wasteLogs[0].product, 'Boş 750 ml Cam Şişe');
  assert.equal(state.wasteLogs[0].qtyUnit, 'adet');
  assert.equal(state.wasteLogs[0].qty, 2);
  assert.equal(state.wasteLogs[0].stockQty, 0);
  assert.equal(state.wasteLogs[0].productCostImpact, 0);
  assert.equal(state.wasteLogs[0].packageCostImpact, 96);
  assert.equal(state.pkgStock['750 ml Cam Şişe'], 8);
  assert.equal(state.stock[0].qty, initialOilStock);
});

test('isimli ve ambalajlı hediye çıkışı ürün ile ambalaj stoğunu ve maliyetini düşer', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 5, cost: 100 }],
    pkgStock: { '750 ml Cam Şişe': 10 },
    pkgCosts: { '750 ml Cam Şişe': 48 },
    wasteLogs: [], orders: [], procurements: []
  });
  const initialPackageStock = harness.getState().pkgStock['750 ml Cam Şişe'];
  harness.el('wasteType').value = 'Hediye';
  harness.el('wasteName').value = 'Ayşe Hanım';
  harness.el('wasteProduct').value = 'Zeytinyağı';
  harness.el('wastePackage').value = '750 ml Cam Şişe';
  harness.el('wastePackageCount').value = '2';
  harness.el('wastePackageCount').handlers.input();
  harness.el('wasteForm').handlers.submit({ preventDefault() {} });
  const state = harness.getState();
  assert.equal(state.wasteLogs[0].personName, 'Ayşe Hanım');
  assert.equal(state.wasteLogs[0].package, '750 ml Cam Şişe');
  assert.equal(state.wasteLogs[0].qty, 1.5);
  assert.equal(state.pkgStock['750 ml Cam Şişe'], initialPackageStock - 2);
  assert.equal(state.wasteLogs[0].costImpact, 232.5);
  assert.ok(state.stock[0].qty < 5);
});


test('ürün analizinde karma ürünlü eski siparişin cirosu ve kârı ürünlere paylaştırılır', () => {
  const harness = createHarness({
    stock: [
      { id: 'oil', name: 'Yağ', category: 'Zeytinyağı', qty: 9, cost: 50 },
      { id: 'walnut', name: 'Ceviz', category: 'Ceviz', qty: 9, cost: 20 }
    ],
    orders: [{
      id: 'mixed', delivery: 'Teslim Edildi', pkgCost: 34, saleTotal: 300, shippingCost: 30, stockDeducted: true,
      lines: [
        { product: 'Zeytinyağı', qty: 1, qtyUnit: 'L', unitPrice: 200, listUnitPriceSnapshot: 200, pkg: '1L PET Şişe' },
        { product: 'Ceviz', qty: 1, unitPrice: 100, listUnitPriceSnapshot: 100, pkg: '' }
      ],
      stockMovements: [
        { stockId: 'oil', category: 'Zeytinyağı', qty: 0.91, cost: 50 },
        { stockId: 'walnut', category: 'Ceviz', qty: 1, cost: 20 }
      ]
    }],
    procurements: []
  });
  const report = harness.el('analyticsTableBody').innerHTML;
  assert.match(report, /Zeytinyağı/);
  assert.match(report, /Ceviz/);
  assert.match(report, /₺200/);
  assert.match(report, /₺100/);
  assert.match(report, /₺108,50/); // 200 − 45,50 ürün − 26 ambalaj − 20 kargo
  assert.match(report, /₺62/);
});


test('consignment deducts package inventory, records sold quantity, and returns remaining product plus packages', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-cons', name: 'Oil batch', category: 'Zeytinyağı', qty: 20, cost: 200 }],
    pkgStock: { '5L Teneke': 10, '5L PET Şişe': 8 },
    pkgCosts: { '5L Teneke': 120, '5L PET Şişe': 75 },
    consignments: [], orders: [], procurements: [], oilKgPerLiter: 0.910
  });
  harness.el('consPartner').value = 'Bayi A';
  harness.el('consProduct').value = 'Zeytinyağı';
  harness.el('consPackage').value = '5L Teneke';
  harness.el('consPackageCount').value = '2';
  harness.el('consQty').value = '10';
  harness.el('consUnitPrice').value = '400';
  harness.el('consPayment').value = 'Ödenmedi';
  harness.el('consPaymentTerm').value = 'Peşin';
  harness.el('consDate').value = '2026-12-14';
  harness.el('consForm').handlers.submit({ preventDefault() {}, target: harness.el('consForm') });

  let state = harness.getState();
  assert.equal(state.consignments.length, 1);
  const id = state.consignments[0].id;
  assert.equal(state.stock[0].qty, 10.9);
  assert.equal(state.pkgStock['5L Teneke'], 8);
  assert.equal(state.consignments[0].packageStockDeducted, true);

  harness.setPromptResponses(['Bayi A', '2026-12-14', '6', '2', '3', '400', '1', '1']);
  harness.el('consList').handlers.click({
    target: { closest(selector) {
      if (selector === '[data-cons-edit]') return { dataset: { consEdit: id } };
      return null;
    } }
  });
  state = harness.getState();
  assert.equal(state.consignments[0].soldQty, 3);
  assert.equal(state.consignments[0].package, '5L PET Şişe');
  assert.equal(state.pkgStock['5L Teneke'], 10);
  assert.equal(state.pkgStock['5L PET Şişe'], 6);
  assert.equal(state.stock[0].qty, 10.9);

  harness.el('consList').handlers.click({
    target: { closest(selector) {
      if (selector === '[data-cons-edit]') return null;
      if (selector === '[data-cons-return]') return { dataset: { consReturn: id } };
      return null;
    } }
  });
  state = harness.getState();
  assert.equal(state.consignments[0].returnedQty, 7);
  assert.equal(state.consignments[0].returnedPackageCount, 1);
  assert.equal(state.stock[0].qty, 17.27);
  assert.equal(state.pkgStock['5L PET Şişe'], 7);
});


test('consignment return restores only the unsold source FIFO batch after recorded sales', () => {
  const harness = createHarness({
    stock: [
      { id: 'oil-old', name: 'Older oil batch', category: 'Zeytinyağı', qty: 5, cost: 180, procurementId: 'p-old' },
      { id: 'oil-new', name: 'Newer oil batch', category: 'Zeytinyağı', qty: 10, cost: 220, procurementId: 'p-new' }
    ],
    pkgStock: { '5L Teneke': 10 },
    pkgCosts: { '5L Teneke': 120 },
    consignments: [], orders: [], procurements: [], oilKgPerLiter: 0.910
  });
  harness.el('consPartner').value = 'Bayi FIFO';
  harness.el('consProduct').value = 'Zeytinyağı';
  harness.el('consPackage').value = '5L Teneke';
  harness.el('consPackageCount').value = '2';
  harness.el('consQty').value = '10';
  harness.el('consUnitPrice').value = '400';
  harness.el('consPayment').value = 'Ödenmedi';
  harness.el('consPaymentTerm').value = 'Peşin';
  harness.el('consDate').value = '2026-12-17';
  harness.el('consForm').handlers.submit({ preventDefault() {}, target: harness.el('consForm') });

  let state = harness.getState();
  const id = state.consignments[0].id;
  assert.equal(state.stock.find(row => row.id === 'oil-old').qty, 0);
  assert.equal(state.stock.find(row => row.id === 'oil-new').qty, 5.9);
  assert.equal(state.consignments[0].stockMovementsComplete, true);
  assert.equal(state.consignments[0].stockMovements.length, 2);

  harness.setPromptResponses(['6']);
  harness.el('consList').handlers.click({
    target: { closest(selector) {
      if (selector === '[data-cons-sold]') return { dataset: { consSold: id } };
      return null;
    } }
  });
  state = harness.getState();
  assert.equal(state.consignments[0].soldQty, 6);

  harness.el('consList').handlers.click({
    target: { closest(selector) {
      if (selector === '[data-cons-return]') return { dataset: { consReturn: id } };
      return null;
    } }
  });
  state = harness.getState();
  assert.equal(state.consignments[0].returnedQty, 4);
  assert.equal(state.stock.find(row => row.id === 'oil-old').qty, 0,
    'the sold oldest FIFO batch must not be replenished by an unsold return');
  assert.ok(Math.abs(state.stock.find(row => row.id === 'oil-new').qty - 9.54) < 0.001,
    'the unsold newer batch must be restored to its original source batch');
});

test('future-schema local payload is preserved and all writes remain locked', () => {
  const futureState = {
    schemaVersion: 13,
    stock: [{ id: 'future-stock', category: 'Zeytinyağı', qty: 12, cost: 200 }],
    orders: [], procurements: [], customers: [],
    futureFeatureData: { important: true }
  };
  const harness = createHarness(futureState);
  const original = JSON.stringify(futureState);
  assert.equal(harness.getStorageItem('hasatdefter_bulut_v1'), original);

  harness.el('taskInput').value = 'Bu kayıt kaydedilmemeli';
  harness.el('taskForm').handlers.submit({ preventDefault() {}, target: harness.el('taskForm') });

  assert.equal(harness.getStorageItem('hasatdefter_bulut_v1'), original);
  assert.equal(harness.getState().schemaVersion, 13);
});

test('future-schema wrapped backup is rejected without replacing current data', () => {
  const existing = { schemaVersion: 9, stock: [{ id: 'current', category: 'Zeytinyağı', qty: 3, cost: 200 }], orders: [], procurements: [], customers: [] };
  const harness = createHarness(existing);
  const futureBackup = {
    format: 'HasatDefterBackup', schemaVersion: 13,
    state: { schemaVersion: 13, stock: [], orders: [], procurements: [], customers: [], futureFeatureData: { retained: true } }
  };
  harness.el('importJsonInput').files = [{ content: JSON.stringify(futureBackup) }];
  harness.el('importJsonInput').handlers.change({ target: harness.el('importJsonInput') });
  assert.equal(harness.getState().stock[0].id, 'current');
  assert.equal(harness.getStorageKeys().some(key => key.startsWith('hasatdefter_bulut_v1_before_import_')), false);
});

test('wrapped backup with conflicting schema metadata is rejected before state replacement', () => {
  const existing = { schemaVersion: 9, stock: [{ id: 'current', category: 'Zeytinyağı', qty: 3, cost: 200 }], orders: [], procurements: [], customers: [] };
  const harness = createHarness(existing);
  const inconsistentBackup = {
    format: 'HasatDefterBackup', schemaVersion: 8,
    state: { schemaVersion: 9, stock: [], orders: [], procurements: [], customers: [] }
  };
  harness.el('importJsonInput').files = [{ content: JSON.stringify(inconsistentBackup) }];
  harness.el('importJsonInput').handlers.change({ target: harness.el('importJsonInput') });
  assert.equal(harness.getState().stock[0].id, 'current');
});

test('JSON backup metadata matches the embedded normalized state schema version', async () => {
  const harness = createHarness({ schemaVersion: 9, stock: [], orders: [], procurements: [], customers: [] });
  harness.el('exportJsonBtn').handlers.click();
  const blobs = harness.getCreatedBlobs();
  assert.equal(blobs.length, 1);
  const backup = JSON.parse(await blobs[0].text());
  assert.equal(backup.format, 'HasatDefterBackup');
  assert.equal(backup.schemaVersion, backup.state.schemaVersion);
  assert.equal(backup.schemaVersion, 12);
});

test('order list and customer analytics filters and sort controls work independently', () => {
  const harness=createHarness({
    customers:[{id:'c1',name:'A Müşterisi'},{id:'c2',name:'B Müşterisi'},{id:'c3',name:'C Müşterisi'}],
    orders:[
      {id:'o1',customer:'A Müşterisi',product:'Zeytinyağı',qty:5,qtyUnit:'L',saleTotal:2000,unitPrice:400,orderDate:'2026-12-10',delivery:'Teslim Edildi',payment:'Ödendi',stockDeducted:false,lines:[{product:'Zeytinyağı',qty:5,unitPrice:400,pkg:'5L Teneke'}]},
      {id:'o2',customer:'B Müşterisi',product:'Ceviz',qty:2,qtyUnit:'kg',saleTotal:1380,unitPrice:690,orderDate:'2026-12-12',delivery:'Teslim Edilmedi',payment:'Ödenmedi',stockDeducted:false,lines:[{product:'Ceviz',qty:2,unitPrice:690,pkg:''}]}
    ],
    stock:[],procurements:[],pkgStock:{},pkgCosts:{}
  });
  const orderBody=harness.el('orderTableBody');
  harness.el('orderSortField').value='customer';
  harness.el('orderSortDirection').value='asc';
  harness.el('orderSortDirection').handlers.input();
  harness.el('orderSortField').handlers.input();
  assert.ok(orderBody.innerHTML.indexOf('A Müşterisi')<orderBody.innerHTML.indexOf('B Müşterisi'));
  harness.el('orderPaymentFilter').value='Ödendi';
  harness.el('orderPaymentFilter').handlers.input();
  assert.ok(orderBody.innerHTML.includes('A Müşterisi'));
  assert.ok(!orderBody.innerHTML.includes('B Müşterisi'));
  harness.el('orderPaymentFilter').value='';
  harness.el('orderPaymentFilter').handlers.input();
  harness.el('orderSortField').value='amount';
  harness.el('orderSortDirection').value='desc';
  harness.el('orderSortDirection').handlers.input();
  harness.el('orderSortField').handlers.input();
  assert.ok(orderBody.innerHTML.indexOf('A Müşterisi')<orderBody.innerHTML.indexOf('B Müşterisi'));
  harness.el('orderSortField').value='product';
  harness.el('orderSortDirection').value='asc';
  harness.el('orderSortDirection').handlers.input();
  harness.el('orderSortField').handlers.input();
  assert.ok(orderBody.innerHTML.indexOf('B Müşterisi')<orderBody.innerHTML.indexOf('A Müşterisi'));

  const customerBody=harness.el('customerAnalyticsBody');
  harness.el('customerAnalyticsSort').value='orders';
  harness.el('customerAnalyticsDirection').value='desc';
  harness.el('customerAnalyticsDirection').handlers.input();
  harness.el('customerAnalyticsSort').handlers.input();
  assert.ok(customerBody.innerHTML.indexOf('A Müşterisi')<customerBody.innerHTML.indexOf('C Müşterisi'));
  harness.el('customerAnalyticsFilter').value='noorders';
  harness.el('customerAnalyticsFilter').handlers.input();
  assert.ok(customerBody.innerHTML.includes('C Müşterisi'));
  assert.ok(!customerBody.innerHTML.includes('A Müşterisi'));
});


test('onaylanan birleştirme çoklu ürün kalemlerini korur ve stok yalnızca bir kez düşer', () => {
  const harness = createHarness({
    stock: [
      { id: 'oil', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 20, cost: 200 },
      { id: 'walnut', name: 'Ceviz partisi', category: 'Ceviz', qty: 10, cost: 100 }
    ],
    pkgStock: { '5L Teneke': 10, Poşet: 10 },
    pkgCosts: { '5L Teneke': 100, Poşet: 8 },
    orders: [], procurements: [], customers: [{ name: 'Ali' }],
    listPrices: { Zeytinyağı: 425, ZeytinyağıBulk: 400, Ceviz: 690 }
  });
  harness.el('orderCustomer').value = 'Ali';
  harness.el('orderDate').value = '2026-12-14';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderPayment').value = 'Ödenmedi';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  harness.el('orderCustomer').value = 'Ali';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderDate').value = '2026-12-15';
  harness.el('addOrderLineBtn').handlers.click();
  harness.el('orderLinesContainer').handlers.change({
    target: { value: 'Ceviz', dataset: { lineIdx: '1', lineField: 'product' } }
  });
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  harness.el('orderCustomer').value = 'Ali';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderDate').value = '2026-12-15';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  const state = harness.getState();
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].lines.length, 4);
  assert.equal(state.orders[0].saleTotal, 6690);
  assert.equal(state.orders[0].orderDate, '2026-12-14');
  assert.equal(state.stock.find(x => x.id === 'oil').qty, 6.35);
  assert.equal(state.stock.find(x => x.id === 'walnut').qty, 9);
  assert.equal(state.pkgStock['5L Teneke'], 7);
  assert.equal(state.pkgStock.Poşet, 10);
  assert.equal(Number(state.orders[0].stockMovements.reduce((sum, x) => sum + x.qty, 0).toFixed(2)), 14.65);
});

test('iki gün önceki sipariş için birleştirme sorulmaz, yeni sipariş ayrı kaydedilir', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 50, cost: 200 }],
    pkgStock: { '5L Teneke': 20 }, orders: [], procurements: [], customers: []
  });
  harness.el('orderCustomer').value = 'Ayşe';
  harness.el('orderDate').value = '2026-12-14';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  harness.el('orderCustomer').value = 'Ayşe';
  harness.el('orderDate').value = '2026-12-16';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  const state = harness.getState();
  assert.equal(harness.confirmMessages.length, 0);
  assert.equal(state.orders.length, 2);
  assert.equal(state.orders[0].orderDate, '2026-12-16');
  assert.equal(state.orders[1].orderDate, '2026-12-14');
});

test('gerçekleşen satış finansalları yalnızca teslimatları sayar ve net kâr oranlarını hesaplar', () => {
  const metrics = HasatLogic.calculateSalesFinancials([
    { delivery: 'Teslim Edildi', saleTotal: 1000, payment: 'Ödenmedi', stockDeducted: true,
      stockMovements: [{ qty: 2, cost: 100 }], pkgCost: 50, shippingCost: 10 },
    { delivery: 'Teslim Edildi', saleTotal: 500, payment: 'Ödendi', stockDeducted: true,
      stockMovements: [{ qty: 1, cost: 200 }], pkgCost: 20, shippingCost: 0 },
    { delivery: 'Bekliyor', saleTotal: 200, payment: 'Ödenmedi', stockDeducted: false,
      stockMovements: [], pkgCost: 0, shippingCost: 0 }
  ], [{ amount: 30 }], [{ costImpact: 10 }]);

  assert.equal(metrics.deliveredOrderCount, 2);
  assert.equal(metrics.undeliveredOrderCount, 1);
  assert.equal(metrics.revenue, 1500);
  assert.equal(metrics.productCost, 400);
  assert.equal(metrics.packageCost, 70);
  assert.equal(metrics.shippingCost, 10);
  assert.equal(metrics.salesCost, 480);
  assert.equal(metrics.salesProfit, 1020);
  assert.equal(metrics.operatingExpenseTotal, 30);
  assert.equal(metrics.wasteCost, 10);
  assert.equal(metrics.netProfit, 980);
  assert.equal(metrics.costRevenuePct, 520 / 1500 * 100);
  assert.equal(metrics.profitMarginPct, 980 / 1500 * 100);
  assert.equal(metrics.collected, 500);
  assert.equal(metrics.receivable, 1000);
  assert.equal(metrics.undeliveredValue, 200);
  assert.equal(metrics.costDataComplete, true);
});

test('FIFO maliyet kaydı eksik teslimatta kesin net kâr üretmez', () => {
  const metrics = HasatLogic.calculateSalesFinancials([
    { delivery: 'Teslim Edildi', saleTotal: 1000, payment: 'Ödendi',
      stockDeducted: false, stockMovements: [], pkgCost: 20 }
  ]);
  assert.equal(metrics.incompleteCostOrders, 1);
  assert.equal(metrics.costDataComplete, false);
  assert.equal(metrics.netProfit, null);
  assert.equal(metrics.profitMarginPct, null);
});


test('daily sales analytics aggregate delivered orders by date and withhold incomplete daily profit', () => {
  const rows = HasatLogic.aggregateDailySales([
    { orderDate: '2026-12-14', delivery: 'Teslim Edildi', saleTotal: 1000, payment: 'Ödenmedi', stockDeducted: true, stockMovements: [{ qty: 2, cost: 100 }], pkgCost: 20, shippingCost: 10 },
    { orderDate: '2026-12-14', delivery: 'Teslim Edildi', saleTotal: 500, payment: 'Ödendi', stockDeducted: true, stockMovements: [{ qty: 1, cost: 100 }], pkgCost: 10, shippingCost: 0 },
    { orderDate: '2026-12-15', delivery: 'Teslim Edildi', saleTotal: 300, stockDeducted: false, stockMovements: [], pkgCost: 5 },
    { orderDate: '2026-12-15', delivery: 'Teslim Edilmedi', saleTotal: 900, stockDeducted: false, stockMovements: [], pkgCost: 0 }
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].date, '2026-12-14');
  assert.equal(rows[0].revenue, 1500);
  assert.equal(rows[0].salesCost, 340);
  assert.equal(rows[0].salesProfit, 1160);
  assert.equal(rows[0].collected, 500);
  assert.equal(rows[0].receivable, 1000);
  assert.equal(rows[0].orderCount, 2);
  assert.equal(rows[1].revenue, 300);
  assert.equal(rows[1].salesProfit, null);
  assert.equal(rows[1].incompleteCostOrders, 1);
});


test('customer analytics shows note/region and filters by user-defined customer groups', () => {
  const harness = createHarness({
    customers: [
      { id: 'c1', name: 'Ayşe Yılmaz', note: 'Silivri / Fırın' },
      { id: 'c2', name: 'Mehmet Demir', note: 'Çatalca / Market' }
    ],
    customerGroups: [
      { id: 'g1', name: 'Silivri Esnafı', members: ['Ayşe Yılmaz'] },
      { id: 'g2', name: 'Toplu Alıcılar', members: ['Ayşe Yılmaz', 'Mehmet Demir'] }
    ],
    orders: []
  });
  const body = harness.el('customerAnalyticsBody').innerHTML;
  assert.match(body, /Ayşe Yılmaz/);
  assert.match(body, /Silivri \/ Fırın/);
  assert.match(body, /Silivri Esnafı/);
  assert.match(body, /Toplu Alıcılar/);
  assert.match(body, /Çatalca \/ Market/);
  const groupFilter = harness.el('customerAnalyticsGroupFilter');
  assert.match(groupFilter.innerHTML, /Silivri Esnafı/);
  groupFilter.value = 'Silivri Esnafı';
  groupFilter.handlers.change();
  const filtered = harness.el('customerAnalyticsBody').innerHTML;
  assert.match(filtered, /Ayşe Yılmaz/);
  assert.doesNotMatch(filtered, /Mehmet Demir/);
});


test('schema seven migration groups historical customer orders and preserves a recovery snapshot', () => {
  const harness = createHarness({
    schemaVersion: 5,
    stock: [],
    orders: [
      { id: 'old-unpaid', customer: 'Rukiye Hanım', orderDate: '2026-12-08',
        delivery: 'Teslim Edildi', stockDeducted: true, payment: 'Ödenmedi',
        saleTotal: 1600, collectedAmount: 0, pkgCost: 10, shippingCost: 0,
        lines: [{ product: 'Kuru İncir Duble Premium', qty: 2, qtyUnit: 'kg', unitPrice: 800 }],
        stockMovements: [{ qty: 2, cost: 566.8675 }] },
      { id: 'old-paid', customer: 'Rukiye Hanım', orderDate: '2026-12-10',
        delivery: 'Teslim Edildi', stockDeducted: true, payment: 'Ödendi',
        saleTotal: 2280, collectedAmount: 2280, pkgCost: 32, shippingCost: 0,
        lines: [{ product: 'Zeytinyağı', qty: 6, qtyUnit: 'L', unitPrice: 380 }],
        stockMovements: [{ qty: 5.46, cost: 161.8868 }] }
    ]
  });
  const state = harness.getState();
  assert.equal(state.schemaVersion, 12);
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].saleTotal, 3880);
  assert.equal(state.orders[0].payment, 'Kısmen Ödendi');
  assert.equal(state.orders[0].collectedAmount, 2280);
  assert.equal(state.orders[0].legacyPartialCollectedAmount, undefined);
  assert.equal(state.orders[0].lines.length, 2);
  assert.equal(state.orders[0].stockMovements.length, 2);
  assert.equal(state.orders[0].mergedOrderRecords.length, 2);
  assert.ok(harness.getStorageItem('hasatdefter_bulut_v1_migration_v12'));
});


test('schema seven migration separates A3 stock, restores Premium quantity and removes walnut bag cost', () => {
  const harness = createHarness({
    schemaVersion: 6,
    stock: [
      { id: 'premium-batch', name: 'Kuru İncir Duble Premium (Tedarik)', category: 'Kuru İncir', qty: 9, cost: 500, procurementId: 'premium-proc' },
      { id: 'walnut-batch', name: 'Ceviz (Tedarik)', category: 'Ceviz', qty: 8, cost: 180, procurementId: 'walnut-proc' }
    ],
    procurements: [
      { id: 'premium-proc', product: 'Kuru İncir Duble Premium', qty: 10, stockBatchId: 'premium-batch' },
      { id: 'walnut-proc', product: 'Ceviz', qty: 10, stockBatchId: 'walnut-batch' }
    ],
    pkgCosts: { Poşet: 0.5, 'Ambalajsız Zeytinyağı': 0 },
    pkgStock: { Poşet: 10, 'Ambalajsız Zeytinyağı': 1000 },
    orders: [{
      id: 'a3-mixed-order', customer: 'Test', orderDate: '2026-12-05',
      delivery: 'Teslim Edildi', stockDeducted: true, saleTotal: 1000,
      pkgCost: 5.5, pkgCount: 2,
      lines: [
        { product: 'Kuru İncir A3', qty: 1, qtyUnit: 'kg', pkg: '1 kg Sızdırmaz Kap', pkgCount: 1, unitPrice: 700 },
        { product: 'Ceviz', qty: 2, qtyUnit: 'kg', pkg: '', pkgCount: 1, unitPrice: 300 }
      ],
      stockMovements: [
        { stockId: 'premium-batch', name: 'Kuru İncir Duble Premium (Tedarik)', category: 'Kuru İncir', qty: 1, cost: 500 },
        { stockId: 'walnut-batch', name: 'Ceviz (Tedarik)', category: 'Ceviz', qty: 2, cost: 180 }
      ]
    }],
    wasteLogs: [{ id: 'waste-oil', product: 'Zeytinyağı', qty: 1, costImpact: 161.89 }]
  });
  const state = harness.getState();
  assert.equal(state.schemaVersion, 12);
  assert.equal(state.stock.find(x => x.id === 'premium-batch').category, 'Kuru İncir Duble Premium');
  assert.equal(state.stock.find(x => x.id === 'premium-batch').qty, 10);
  assert.equal(state.stockAuditIssues[0].product, 'Kuru İncir A3');
  assert.equal(state.stockAuditIssues[0].shortageQty, 1);
  assert.equal(state.orders[0].costExceptions[0].product, 'Kuru İncir A3');
  assert.equal(state.orders[0].stockMovements.some(x => x.category === 'Kuru İncir'), false);
  assert.equal(state.orders[0].pkgCost, 5);
  assert.equal(state.orders[0].lines[1].pkgCount, 0);
  assert.equal(state.pkgStock.Poşet, 11);
  assert.equal(state.pkgStock['Ambalajsız Zeytinyağı'], undefined);
  assert.equal(state.legacyPackagingBalances[0].quantity, 1000);
  assert.equal(state.orders[0].product, 'Çok kalemli sipariş');
  assert.equal(state.orders[0].qtyUnit, 'karma');
  assert.equal(state.wasteLogs[0].qtyUnit, 'kg');
  assert.ok(harness.getStorageItem('hasatdefter_bulut_v1_migration_v12'));
});


test('ürün analizinde Premium FIFO maliyeti doğru eşleşir, A3 maliyeti eksikse kâr gizlenir', () => {
  const harness = createHarness({
    stock: [
      { id: 'premium-batch', name: 'Kuru İncir Duble Premium (Tedarik)', category: 'Kuru İncir', qty: 10, cost: 566.8675 }
    ],
    pkgStock: { '1 kg Sızdırmaz Kap': 10 },
    pkgCosts: { '1 kg Sızdırmaz Kap': 5 },
    orders: [{
      id: 'premium-a3-mixed', delivery: 'Teslim Edildi', stockDeducted: true,
      saleTotal: 1400, shippingCost: 0, pkgCost: 10,
      lines: [
        { product: 'Kuru İncir Duble Premium', qty: 1, qtyUnit: 'kg', pkg: '1 kg Sızdırmaz Kap', unitPrice: 700, listUnitPriceSnapshot: 700 },
        { product: 'Kuru İncir A3', qty: 1, qtyUnit: 'kg', pkg: '1 kg Sızdırmaz Kap', unitPrice: 700, listUnitPriceSnapshot: 700 }
      ],
      stockMovements: [
        { stockId: 'premium-batch', name: 'Kuru İncir Duble Premium (Tedarik)', category: 'Kuru İncir', qty: 1, cost: 566.8675 }
      ],
      costExceptions: [{ product: 'Kuru İncir A3', qty: 1, reason: 'A3 tedariki yok' }]
    }]
  });
  const html = harness.el('analyticsTableBody').innerHTML;
  assert.match(html, /Kuru İncir Duble Premium/);
  assert.match(html, /Kuru İncir A3/);
  assert.match(html, /Eksik maliyet/);
  assert.match(html, /₺700/);
});


test('sipariş kaydı geçersiz miktar, fiyat ve nakliye değerlerinde veriyi değiştirmez', () => {
  const makeHarness = () => createHarness({
    stock: [{ id: 'oil', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 10, cost: 200 }],
    pkgStock: { '5L Teneke': 10 }, pkgCosts: { '5L Teneke': 145 },
    orders: [], procurements: []
  });

  const invalidQty = makeHarness();
  invalidQty.el('orderCustomer').value = 'Test Customer';
  invalidQty.el('orderDelivery').value = 'Teslim Edilmedi';
  invalidQty.el('orderLinesContainer').handlers.input({
    target: { value: 'Infinity', dataset: { lineIdx: '0', lineField: 'qty' } }
  });
  invalidQty.el('orderForm').handlers.submit({ preventDefault() {} });
  assert.equal(invalidQty.getState().orders.length, 0);
  assert.equal(invalidQty.getState().stock[0].qty, 10);
  assert.equal(invalidQty.getState().pkgStock['5L Teneke'], 10);

  const invalidPrice = makeHarness();
  invalidPrice.el('orderCustomer').value = 'Test Customer';
  invalidPrice.el('orderDelivery').value = 'Teslim Edilmedi';
  invalidPrice.el('orderLinesContainer').handlers.input({
    target: { value: '-5', dataset: { lineIdx: '0', lineField: 'unitPrice' } }
  });
  invalidPrice.el('orderForm').handlers.submit({ preventDefault() {} });
  assert.equal(invalidPrice.getState().orders.length, 0);
  assert.equal(invalidPrice.getState().stock[0].qty, 10);
  assert.equal(invalidPrice.getState().pkgStock['5L Teneke'], 10);

  const invalidShipping = makeHarness();
  invalidShipping.el('orderCustomer').value = 'Test Customer';
  invalidShipping.el('orderDelivery').value = 'Teslim Edilmedi';
  invalidShipping.el('orderShipping').value = '-1';
  invalidShipping.el('orderForm').handlers.submit({ preventDefault() {} });
  assert.equal(invalidShipping.getState().orders.length, 0);
  assert.equal(invalidShipping.getState().stock[0].qty, 10);
  assert.equal(invalidShipping.getState().pkgStock['5L Teneke'], 10);
});


test('teslim edilmiş siparişin miktarı düzenlenince eski stok hareketi iade edilir ve yeni miktar düşülür', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 10, cost: 200 }],
    pkgStock: { '5L Teneke': 10 }, pkgCosts: { '5L Teneke': 145 },
    orders: [], procurements: []
  });
  harness.el('orderCustomer').value = 'Test Customer';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  let state = harness.getState();
  const id = state.orders[0].id;
  assert.equal(state.stock[0].qty, 5.45);
  assert.equal(state.pkgStock['5L Teneke'], 9);

  harness.el('orderTableBody').handlers.click({
    target: { dataset: { editOrder: id }, closest() { return this; } }
  });
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '3', dataset: { lineIdx: '0', lineField: 'qty' } }
  });
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  state = harness.getState();
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].qty, 3);
  assert.equal(state.orders[0].stockDeducted, true);
  assert.equal(state.stock[0].qty, 7.27);
  assert.equal(state.pkgStock['5L Teneke'], 9);
});

test('teslim edilmiş sipariş teslim edilmediye çevrilince ürün ve ambalaj stoğu tam iade edilir', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 10, cost: 200 }],
    pkgStock: { '5L Teneke': 10 }, pkgCosts: { '5L Teneke': 145 },
    orders: [], procurements: []
  });
  harness.el('orderCustomer').value = 'Test Customer';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  const id = harness.getState().orders[0].id;

  harness.el('orderTableBody').handlers.change({
    target: { value: 'Teslim Edilmedi', dataset: { orderDelivery: id } }
  });
  const state = harness.getState();
  assert.equal(state.orders[0].delivery, 'Teslim Edilmedi');
  assert.equal(state.orders[0].stockDeducted, false);
  assert.equal(state.stock[0].qty, 10);
  assert.equal(state.pkgStock['5L Teneke'], 10);
});


test('onaylanan birleştirmede tahsilat geçmişi korunur', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 20, cost: 200 }],
    pkgStock: { '5L Teneke': 20 }, pkgCosts: { '5L Teneke': 145 },
    orders: [{
      id: 'existing-order', customer: 'Test Customer', orderDate: '2026-12-10',
      mergeWindowStart: '2026-12-10', mergeWindowEnd: '2026-12-10',
      delivery: 'Teslim Edildi', stockDeducted: true, payment: 'Ödenmedi',
      saleTotal: 100, collectedAmount: 0, legacyPartialCollectedAmount: 40,
      qty: 1, qtyUnit: 'L', product: 'Zeytinyağı', pkg: 'Ambalajsız',
      lines: [{ product: 'Zeytinyağı', qty: 1, qtyUnit: 'L', effectiveQty: 1, pkg: 'Ambalajsız', pkgCount: 0, unitPrice: 100 }],
      stockMovements: [{ stockId: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 0.91, cost: 200 }]
    }]
  });
  harness.el('orderCustomer').value = ' test customer ';
  harness.el('orderDelivery').value = 'Teslim Edilmedi';
  harness.el('orderPayment').value = 'Ödenmedi';
  harness.el('orderDate').value = '2026-12-11';
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '2', dataset: { lineIdx: '0', lineField: 'qty' } }
  });
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '100', dataset: { lineIdx: '0', lineField: 'unitPrice' } }
  });
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  const state = harness.getState();
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].id, 'existing-order');
  assert.equal(state.orders[0].lines.length, 2);
  assert.equal(state.orders[0].saleTotal, 300);
  assert.equal(state.orders[0].mergeWindowStart, '2026-12-10');
  assert.equal(state.orders[0].mergeWindowEnd, '2026-12-11');
  assert.equal(state.orders[0].payment, 'Kısmen Ödendi');
  assert.equal(state.orders[0].collectedAmount, 40);
  assert.equal(state.orders[0].delivery, 'Teslim Edildi');
  assert.equal(state.orders[0].stockDeducted, true);
  assert.equal(state.orders[0].legacyPartialCollectedAmount, undefined);
});

test('yeni siparişler otomatik teslim edilir ve onaylanınca bir gün önceki siparişle birleşir', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 20, cost: 200 }],
    pkgStock: { '5L Teneke': 20 }, pkgCosts: { '5L Teneke': 145 },
    orders: [{
      id: 'delivered-order', customer: 'Test Customer', orderDate: '2026-12-10',
      mergeWindowStart: '2026-12-10', mergeWindowEnd: '2026-12-10',
      delivery: 'Teslim Edildi', stockDeducted: true, payment: 'Ödenmedi',
      saleTotal: 100, collectedAmount: 0, qty: 1, qtyUnit: 'L',
      product: 'Zeytinyağı', pkg: 'Ambalajsız',
      lines: [{ product: 'Zeytinyağı', qty: 1, qtyUnit: 'L', effectiveQty: 1, pkg: 'Ambalajsız', pkgCount: 0, unitPrice: 100 }],
      stockMovements: [{ stockId: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 0.91, cost: 182 }]
    }]
  });
  harness.el('orderCustomer').value = 'Test Customer';
  harness.el('orderPayment').value = 'Ödenmedi';
  harness.el('orderDate').value = '2026-12-11';
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '2', dataset: { lineIdx: '0', lineField: 'qty' } }
  });
  harness.el('orderForm').handlers.submit({ preventDefault() {} });

  const state = harness.getState();
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].id, 'delivered-order');
  assert.equal(state.orders[0].lines.length, 2);
  assert.equal(state.orders[0].delivery, 'Teslim Edildi');
  assert.equal(state.orders[0].stockDeducted, true);
});


test('sipariş miktar adımları incirde yarım kg, ceviz ve zeytinyağında bir birimdir', () => {
  const harness = createHarness({ stock: [], orders: [], procurements: [], customers: [] });
  const container = harness.el('orderLinesContainer');
  assert.match(container.innerHTML, /step="1" min="1"/);

  container.handlers.change({
    target: { value: 'Kuru İncir A3', dataset: { lineIdx: '0', lineField: 'product' } }
  });
  assert.match(container.innerHTML, /step="0\.5" min="0\.5"/);

  container.handlers.change({
    target: { value: 'Ceviz', dataset: { lineIdx: '0', lineField: 'product' } }
  });
  assert.match(container.innerHTML, /step="1" min="1"/);
});

test('sipariş miktarı elle adım dışı girilirse kaydedilmez', () => {
  const harness = createHarness({ stock: [], orders: [], procurements: [], customers: [] });
  harness.el('orderCustomer').value = 'Test Customer';
  harness.el('orderDelivery').value = 'Teslim Edilmedi';
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '1.25', dataset: { lineIdx: '0', lineField: 'qty' } }
  });
  harness.el('orderLinesContainer').handlers.input({
    target: { value: '100', dataset: { lineIdx: '0', lineField: 'unitPrice' } }
  });
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  assert.equal(harness.getState().orders.length, 0);
});

test('order list filters and sorts by selected product quantity range', () => {
  const harness=createHarness({
    customers:[{id:'c1',name:'Az Müşteri'},{id:'c2',name:'Çok Müşteri'}],
    orders:[
      {id:'q1',customer:'Az Müşteri',saleTotal:2000,orderDate:'2026-12-10',delivery:'Teslim Edildi',payment:'Ödendi',lines:[{product:'Zeytinyağı',qty:5,unitPrice:400}]},
      {id:'q2',customer:'Çok Müşteri',saleTotal:3200,orderDate:'2026-12-11',delivery:'Teslim Edildi',payment:'Ödendi',lines:[{product:'Zeytinyağı',qty:8,unitPrice:400}]},
      {id:'q3',customer:'Az Müşteri',saleTotal:1380,orderDate:'2026-12-12',delivery:'Teslim Edildi',payment:'Ödendi',lines:[{product:'Ceviz',qty:2,unitPrice:690}]}
    ],
    stock:[],procurements:[],pkgStock:{},pkgCosts:{}
  });
  const body=harness.el('orderTableBody');
  harness.el('orderProductFilter').value='Zeytinyağı';
  harness.el('orderProductFilter').handlers.input();
  harness.el('orderMinQuantityFilter').value='6';
  harness.el('orderMinQuantityFilter').handlers.input();
  assert.ok(body.innerHTML.includes('Çok Müşteri'));
  assert.ok(!body.innerHTML.includes('Az Müşteri'));
  harness.el('orderMinQuantityFilter').value='0';
  harness.el('orderMinQuantityFilter').handlers.input();
  harness.el('orderMaxQuantityFilter').value='6';
  harness.el('orderMaxQuantityFilter').handlers.input();
  assert.ok(body.innerHTML.includes('Az Müşteri'));
  assert.ok(!body.innerHTML.includes('Çok Müşteri'));
  harness.el('orderMaxQuantityFilter').value='';
  harness.el('orderSortField').value='quantity';
  harness.el('orderSortDirection').value='desc';
  harness.el('orderSortDirection').handlers.input();
  harness.el('orderSortField').handlers.input();
  assert.ok(body.innerHTML.indexOf('Çok Müşteri')<body.innerHTML.indexOf('Az Müşteri'));
  harness.el('resetOrderView').handlers.click();
  assert.equal(harness.el('orderMinQuantityFilter').value,'');
  assert.equal(harness.el('orderMaxQuantityFilter').value,'');
});

test('consignment sold quantity can be entered; deleting keeps the reported sale or takes everything back', () => {
  const harness=createHarness({
    stock:[{id:'oil-delete',name:'Oil batch',category:'Zeytinyağı',qty:9.1,cost:200}],
    pkgStock:{'5L Teneke':8},pkgCosts:{'5L Teneke':120},
    consignments:[{id:'cn-delete',partner:'Bayi X',product:'Zeytinyağı',package:'5L Teneke',packageCount:2,sentQty:10,stockQty:9.1,qtyUnit:'L',unitPrice:400,total:4000,payment:'Ödenmedi',date:'2026-12-14',soldQty:0,returnedQty:0,returnedPackageCount:0,packageStockDeducted:true}],
    orders:[],procurements:[],oilKgPerLiter:0.91
  });
  harness.setPromptResponses(['3']);
  harness.el('consList').handlers.click({target:{closest(selector){return selector==='[data-cons-sold]'?{dataset:{consSold:'cn-delete'}}:null;}}});
  let state=harness.getState();
  assert.equal(state.consignments[0].soldQty,3);
  // Satış bildirilmiş kayıt silinirken sorulur: 1 = satış doğru (yalnız kalan döner), 2 = kayıt yanlış.
  const remove=()=>harness.el('consList').handlers.click({target:{closest(selector){return selector==='[data-cons-delete]'?{dataset:{consDelete:'cn-delete'}}:null;}}});
  harness.setPromptResponses(['1']);
  remove();
  state=harness.getState();
  assert.equal(state.consignments[0].returnedQty,7);
  assert.equal(state.consignments[0].soldQty,3);
  assert.equal(state.stock[0].qty,15.47);
  assert.equal(state.pkgStock['5L Teneke'],9);
  assert.match(harness.el('kpiRevenue').textContent,/1\.200,00/);
  remove();
  state=harness.getState();
  assert.equal(state.consignments.length,0);
  assert.equal(state.stock[0].qty,18.2);
  assert.equal(state.pkgStock['5L Teneke'],10);
  assert.match(harness.el('kpiRevenue').textContent,/₺0,00/);
});

test('new catalog product consignment uses sale conversion and unit-aware packaging on return', () => {
  const harness = createHarness({
    productCatalog: [{
      id: 'prd_powder', name: 'Meyve Tozu', family: 'general',
      purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'g',
      purchaseToStockFactor: 1000, saleToStockFactor: 1000,
      quantityStep: 0.5, price: 100, bulkPrice: 0, bulkPriceThreshold: 0,
      batchPrefix: 'TOZ', active: true,
      packages: [{
        id: 'pack-750g', name: '750 g Kilitli Poşet',
        capacity: 750, unit: 'g', cost: 5, active: true,
        isPackaging: true, returnable: false
      }]
    }],
    stock: [{
      id: 'powder-consignment-batch', productId: 'prd_powder',
      name: 'Meyve Tozu partisi', category: 'Meyve Tozu',
      qty: 8400, unit: 'g', cost: 0.08
    }],
    pkgStock: { '750 g Kilitli Poşet': 10 },
    pkgCosts: { '750 g Kilitli Poşet': 5 },
    consignments: [], orders: [], procurements: []
  });
  harness.el('consPartner').value = 'Bayi Toz';
  harness.el('consProduct').value = 'Meyve Tozu';
  harness.el('consPackage').value = '750 g Kilitli Poşet';
  harness.el('consPackageCount').value = '2';
  harness.el('consQty').value = '1.5';
  harness.el('consUnitPrice').value = '100';
  harness.el('consPayment').value = 'Ödenmedi';
  harness.el('consPaymentTerm').value = 'Peşin';
  harness.el('consDate').value = '2026-12-20';
  harness.el('consForm').handlers.submit({ preventDefault() {}, target: harness.el('consForm') });

  let state = harness.getState();
  assert.equal(state.consignments.length, 1);
  const id = state.consignments[0].id;
  assert.equal(state.consignments[0].productId, 'prd_powder');
  assert.equal(state.consignments[0].saleToStockFactorSnapshot, 1000);
  assert.equal(state.consignments[0].stockQty, 1500);
  assert.equal(state.stock[0].qty, 6900);
  assert.equal(state.pkgStock['750 g Kilitli Poşet'], 8);

  harness.setPromptResponses(['0.5']);
  harness.el('consList').handlers.click({
    target: { closest(selector) {
      return selector === '[data-cons-sold]' ? { dataset: { consSold: id } } : null;
    } }
  });
  state = harness.getState();
  assert.equal(state.consignments[0].soldQty, 0.5);

  harness.el('consList').handlers.click({
    target: { closest(selector) {
      return selector === '[data-cons-return]' ? { dataset: { consReturn: id } } : null;
    } }
  });
  state = harness.getState();
  assert.equal(state.consignments[0].returnedQty, 1);
  assert.equal(state.stock[0].qty, 7900);
  assert.equal(state.pkgStock['750 g Kilitli Poşet'], 9);
  assert.equal(state.consignments[0].returnedPackageCount, 1);
});

test('consignment edit preserves sale-time conversion for a renamed custom product', () => {
  const catalog = [{
    id: 'prd_powder', name: 'Yeni Meyve Tozu', aliases: ['Meyve Tozu'],
    family: 'general', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'g',
    purchaseToStockFactor: 1000, saleToStockFactor: 900, quantityStep: 0.5,
    price: 100, bulkPrice: 0, bulkPriceThreshold: 0, batchPrefix: 'TOZ', active: true,
    packages: [{
      id: 'pack-750g', name: '750 g Kilitli Poşet',
      capacity: 750, unit: 'g', cost: 5, active: true,
      isPackaging: true, returnable: false
    }]
  }];
  const harness = createHarness({
    productCatalog: catalog,
    stock: [{
      id: 'powder-edit-batch', productId: 'prd_powder',
      name: 'Yeni Meyve Tozu partisi', category: 'Yeni Meyve Tozu',
      qty: 6900, unit: 'g', cost: 0.08
    }],
    pkgStock: { '750 g Kilitli Poşet': 8 },
    pkgCosts: { '750 g Kilitli Poşet': 5 },
    consignments: [{
      id: 'powder-edit-consignment', partner: 'Bayi Toz',
      product: 'Meyve Tozu', productId: 'prd_powder',
      package: '750 g Kilitli Poşet', packageCount: 2,
      sentQty: 1.5, stockQty: 1500, qtyUnit: 'kg',
      saleUnitSnapshot: 'kg', saleToStockFactorSnapshot: 1000,
      stockUnitSnapshot: 'g',
      stockMovements: [{
        stockId: 'powder-edit-batch', productId: 'prd_powder',
        product: 'Meyve Tozu', category: 'Yeni Meyve Tozu',
        qty: 1500, cost: 0.08
      }],
      stockMovementsComplete: true, returnedStockMovements: [],
      unitPrice: 100, total: 150, payment: 'Ödenmedi',
      paymentTerm: 'Peşin', date: '2026-12-20',
      soldQty: 0.5, returnedQty: 0, returnedPackageCount: 0,
      packageStockDeducted: true
    }],
    orders: [], procurements: []
  });
  harness.setPromptResponses([
    'Bayi Toz Güncel', '2026-12-20',
    '1', '3', '0.5', '100', '1', '1'
  ]);
  harness.el('consList').handlers.click({
    target: { closest(selector) {
      return selector === '[data-cons-edit]'
        ? { dataset: { consEdit: 'powder-edit-consignment' } } : null;
    } }
  });
  let state = harness.getState();
  const edited = state.consignments[0];
  assert.equal(edited.productId, 'prd_powder');
  assert.equal(edited.product, 'Meyve Tozu', 'historical display name is not rewritten');
  assert.equal(edited.saleToStockFactorSnapshot, 1000, 'later catalog factor must not replace the recorded snapshot');
  assert.equal(edited.sentQty, 2.25);
  assert.equal(edited.stockQty, 2250);
  assert.equal(edited.stockMovements.reduce((sum, movement) => sum + movement.qty, 0), 2250);
  assert.equal(state.stock[0].qty, 6150);
  assert.equal(state.pkgStock['750 g Kilitli Poşet'], 7);

  harness.el('consList').handlers.click({
    target: { closest(selector) {
      return selector === '[data-cons-return]'
        ? { dataset: { consReturn: 'powder-edit-consignment' } } : null;
    } }
  });
  state = harness.getState();
  assert.equal(state.consignments[0].returnedQty, 1.75);
  assert.equal(state.stock[0].qty, 7900);
  assert.equal(state.pkgStock['750 g Kilitli Poşet'], 9);
});

test('consignment refuses a reusable package until the physical asset ledger supports consignment returns', () => {
  const harness = createHarness({
    productCatalog: [{
      id: 'prd_crate', name: 'Meyve Kasası', family: 'general',
      purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
      purchaseToStockFactor: 1, saleToStockFactor: 1,
      quantityStep: 1, price: 50, bulkPrice: 0, bulkPriceThreshold: 0,
      batchPrefix: 'KASA', active: true,
      packages: [{
        id: 'crate-10', name: 'Geri Dönüşlü Kasa',
        capacity: 10, unit: 'kg', cost: 0, active: true,
        isPackaging: true, returnable: true
      }]
    }],
    stock: [{
      id: 'crate-batch', productId: 'prd_crate',
      name: 'Meyve Kasası partisi', category: 'Meyve Kasası',
      qty: 20, unit: 'kg', cost: 10
    }],
    pkgStock: { 'Geri Dönüşlü Kasa': 4 },
    consignments: [], orders: [], procurements: []
  });
  harness.el('consPartner').value = 'Bayi Kasa';
  harness.el('consProduct').value = 'Meyve Kasası';
  harness.el('consPackage').value = 'Geri Dönüşlü Kasa';
  harness.el('consPackageCount').value = '1';
  harness.el('consQty').value = '10';
  harness.el('consUnitPrice').value = '50';
  harness.el('consPayment').value = 'Ödenmedi';
  harness.el('consPaymentTerm').value = 'Peşin';
  harness.el('consDate').value = '2026-12-20';
  harness.el('consForm').handlers.submit({ preventDefault() {}, target: harness.el('consForm') });
  const state = harness.getState();
  assert.equal(state.consignments.length, 0);
  assert.equal(state.stock[0].qty, 20);
  assert.equal(state.pkgStock['Geri Dönüşlü Kasa'], 4);
});

test('dealer consignment stores credit terms and due date', () => {
  const harness=createHarness({
    stock:[{id:'oil-credit',name:'Oil batch',category:'Zeytinyağı',qty:20,cost:200}],
    pkgStock:{'5L Teneke':10},pkgCosts:{'5L Teneke':120},
    consignments:[],orders:[],procurements:[],reminders:[],oilKgPerLiter:0.91
  });
  harness.el('consPartner').value='Bayi Vadeli';
  harness.el('consDate').value='2026-12-10';
  harness.el('consProduct').value='Zeytinyağı';
  harness.el('consPackage').value='5L Teneke';
  harness.el('consPackageCount').value='2';
  harness.el('consQty').value='10';
  harness.el('consUnitPrice').value='380';
  harness.el('consPaymentTerm').value='Vadeli';
  harness.el('consDueDate').value='2026-12-14';
  harness.el('consPayment').value='Ödenmedi';
  harness.el('consForm').handlers.submit({preventDefault(){},target:harness.el('consForm')});
  const state=harness.getState();
  assert.equal(state.consignments[0].paymentTerm,'Vadeli');
  assert.equal(state.consignments[0].dueDate,'2026-12-14');
  assert.equal(state.stock[0].qty,10.9);
});

test('overdue dealer payment appears in reminders and can be marked received', () => {
  const harness=createHarness({
    consignments:[{id:'late-1',partner:'Bayi Vadeli',product:'Zeytinyağı',sentQty:10,unitPrice:380,total:3800,payment:'Ödenmedi',paymentTerm:'Vadeli',dueDate:'2026-12-14',date:'2026-12-10'}],
    reminders:[],customerGroups:[],customers:[]
  },new Date('2026-12-15T12:00:00+03:00'));
  assert.ok(harness.el('reminderList').innerHTML.includes('Vadesi geçen bayi ödemesi'));
  assert.ok(harness.el('reminderList').innerHTML.includes('Bayi Vadeli'));
  harness.el('reminderList').handlers.click({target:{dataset:{overdueConsignment:'late-1'}}});
  const state=harness.getState();
  assert.equal(state.consignments[0].payment,'Ödendi');
  assert.ok(!harness.el('reminderList').innerHTML.includes('Vadesi geçen bayi ödemesi'));
});

test('dealer net sale uses the standard customer order, FIFO stock, packaging and receivables workflow', () => {
  const harness=createHarness({
    stock:[{id:'dealer-oil',name:'Oil batch',category:'Zeytinyağı',qty:10,cost:200}],
    pkgStock:{'5L Teneke':4},pkgCosts:{'5L Teneke':120},
    orders:[],consignments:[],procurements:[],customers:[],
    listPrices:{Zeytinyağı:425,ZeytinyağıBulk:400},oilKgPerLiter:0.91
  });
  harness.el('consSaleMode').value='direct';
  harness.el('consPartner').value='Bayi Net';
  harness.el('consDate').value='2026-12-15';
  harness.el('consProduct').value='Zeytinyağı';
  harness.el('consPackage').value='5L Teneke';
  harness.el('consPackageCount').value='1';
  harness.el('consQty').value='5';
  harness.el('consUnitPrice').value='380';
  harness.el('consPaymentTerm').value='Vadeli';
  harness.el('consDueDate').value='2026-12-20';
  harness.el('consPayment').value='Ödenmedi';
  harness.el('consForm').handlers.submit({preventDefault(){},target:harness.el('consForm')});
  const state=harness.getState();
  assert.equal(state.consignments.length,0);
  assert.equal(state.orders.length,1);
  assert.equal(state.orders[0].customer,'Bayi Net');
  assert.equal(state.orders[0].dealerSale,true);
  assert.equal(state.orders[0].delivery,'Teslim Edildi');
  assert.equal(state.orders[0].payment,'Ödenmedi');
  assert.equal(state.orders[0].paymentTerm,'Vadeli');
  assert.equal(state.orders[0].dueDate,'2026-12-20');
  assert.equal(state.orders[0].saleTotal,1900);
  assert.equal(state.stock[0].qty,5.45);
  assert.equal(state.pkgStock['5L Teneke'],3);
});


test('pasifleştirilen katalog ambalajının eski sipariş stoğu satır görüntüsünden geri yüklenir', () => {
  const harness = createHarness({
    productCatalog: [{
      id: 'prd_powder', name: 'Meyve Tozu', family: 'general',
      purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg',
      purchaseToStockFactor: 1, saleToStockFactor: 1, quantityStep: 0.5,
      price: 100, bulkPrice: 0, bulkPriceThreshold: 0, batchPrefix: 'TOZ',
      active: true,
      packages: [{
        id: 'jar-750', name: '750 g Kavanoz', capacity: 0.75, unit: 'kg',
        cost: 5, active: false, isPackaging: true, returnable: false
      }]
    }],
    stock: [{
      id: 'powder-historic-batch', productId: 'prd_powder',
      name: 'Meyve Tozu partisi', category: 'Meyve Tozu',
      qty: 0, cost: 80
    }],
    pkgStock: { '750 g Kavanoz': 3 },
    orders: [{
      id: 'historic-powder-order', customer: 'Test Müşteri',
      product: 'Meyve Tozu', productId: 'prd_powder',
      delivery: 'Teslim Edildi', stockDeducted: true,
      saleTotal: 150, pkgCost: 10,
      lines: [{
        product: 'Meyve Tozu', productId: 'prd_powder',
        qty: 1.5, qtyUnit: 'kg', saleUnitSnapshot: 'kg',
        saleToStockFactorSnapshot: 1, stockUnitSnapshot: 'kg',
        pkg: '750 g Kavanoz', pkgCount: 2,
        packageIsPackagingSnapshot: true, packageReturnableSnapshot: false,
        pkgCostSnapshot: 10, unitPrice: 100
      }],
      stockMovements: [{
        stockId: 'powder-historic-batch', productId: 'prd_powder',
        product: 'Meyve Tozu', category: 'Meyve Tozu',
        qty: 1.5, cost: 80
      }]
    }],
    procurements: [], consignments: []
  });
  harness.el('orderTableBody').handlers.click({
    target: { closest() { return { dataset: { delOrder: 'historic-powder-order' } }; } }
  });
  const state = harness.getState();
  assert.equal(state.orders.length, 0);
  assert.equal(state.stock[0].qty, 1.5);
  assert.equal(state.pkgStock['750 g Kavanoz'], 5);
});

test('silinen teslim edilmiş siparişin FIFO ve ambalaj stoğu yalnızca bir kez geri yüklenir', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 5.45, cost: 200 }],
    pkgStock: { '5L Teneke': 59 },
    orders: [{
      id: 'order-delete-1', customer: 'Test', product: 'Zeytinyağı', qty: 5, qtyUnit: 'L',
      lines: [{ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: 1 }],
      saleTotal: 2000, delivery: 'Teslim Edildi', stockDeducted: true,
      stockMovements: [{ stockId: 'oil-batch', category: 'Zeytinyağı', product: 'Zeytinyağı', qty: 4.55, cost: 200 }],
      pkgCost: 145
    }]
  });
  const click = () => harness.el('orderTableBody').handlers.click({
    target: { closest: () => ({ dataset: { delOrder: 'order-delete-1' } }) }
  });
  click();
  let state = harness.getState();
  assert.equal(state.orders.length, 0);
  assert.equal(state.stock.find(x => x.id === 'oil-batch').qty, 10);
  assert.equal(state.pkgStock['5L Teneke'], 60);

  click();
  state = harness.getState();
  assert.equal(state.orders.length, 0);
  assert.equal(state.stock.find(x => x.id === 'oil-batch').qty, 10);
  assert.equal(state.pkgStock['5L Teneke'], 60);
});

test('sipariş FIFO iadesi kaynak partinin ürün veya tedarik kimliği bozulmuşsa tüm hareketi atomik olarak reddeder', () => {
  const harness = createHarness({
    stock: [
      { id: 'oil-batch-a', name: 'Yağ partisi A', category: 'Zeytinyağı', qty: 5, cost: 200, procurementId: 'proc-a' },
      { id: 'oil-batch-b', name: 'Parti kimliği bozulmuş', category: 'Ceviz', qty: 7, cost: 150, procurementId: 'proc-b' }
    ],
    pkgStock: { '5L Teneke': 59 },
    orders: [{
      id: 'order-invalid-restore', customer: 'Test', product: 'Zeytinyağı', qty: 5, qtyUnit: 'L',
      lines: [{ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: 1 }],
      saleTotal: 2000, delivery: 'Teslim Edildi', stockDeducted: true,
      stockMovements: [
        { stockId: 'oil-batch-a', category: 'Zeytinyağı', product: 'Zeytinyağı', qty: 2, cost: 200, procurementId: 'proc-a' },
        { stockId: 'oil-batch-b', category: 'Zeytinyağı', product: 'Zeytinyağı', qty: 2.55, cost: 200, procurementId: 'proc-b' }
      ],
      pkgCost: 145
    }]
  });
  harness.el('orderTableBody').handlers.click({
    target: { closest: () => ({ dataset: { delOrder: 'order-invalid-restore' } }) }
  });
  const state = harness.getState();
  assert.equal(state.orders.length, 1, 'the source order must remain when provenance cannot be verified');
  assert.equal(state.orders[0].stockDeducted, true);
  assert.equal(state.stock.find(row => row.id === 'oil-batch-a').qty, 5,
    'a valid earlier movement must not be partially restored before a later mismatch is found');
  assert.equal(state.stock.find(row => row.id === 'oil-batch-b').qty, 7);
  assert.equal(state.pkgStock['5L Teneke'], 59);
});

test('sipariş FIFO iadesi kaynak parti doğru olsa bile hareket miktarı kalem stoğuyla uyuşmuyorsa reddedilir', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch-short', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 5.46, cost: 200, procurementId: 'proc-oil' }],
    pkgStock: { '5L Teneke': 59 },
    orders: [{
      id: 'order-qty-mismatch', customer: 'Test', product: 'Zeytinyağı', qty: 5, qtyUnit: 'L',
      lines: [{ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: 1 }],
      saleTotal: 2000, delivery: 'Teslim Edildi', stockDeducted: true,
      stockMovements: [{
        stockId: 'oil-batch-short', category: 'Zeytinyağı', product: 'Zeytinyağı',
        qty: 4.54, cost: 200, procurementId: 'proc-oil'
      }],
      pkgCost: 145
    }]
  });
  harness.el('orderTableBody').handlers.click({
    target: { closest: () => ({ dataset: { delOrder: 'order-qty-mismatch' } }) }
  });
  const state = harness.getState();
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].stockDeducted, true);
  assert.equal(state.stock[0].qty, 5.46);
  assert.equal(state.pkgStock['5L Teneke'], 59);
});

test('tüketilmiş tedarik partisi silinemez; stok ve tedarik kaydı korunur', () => {
  const harness = createHarness({
    procurements: [{
      id: 'proc-delete-1', product: 'Zeytinyağı', qty: 10, stockQtyAdded: 10,
      stockBatchId: 'stock_proc-delete-1', goodsCost: 2000
    }],
    stock: [{
      id: 'stock_proc-delete-1', category: 'Zeytinyağı', qty: 7, cost: 200,
      procurementId: 'proc-delete-1'
    }]
  });
  harness.el('procTableBody').handlers.click({ target: { dataset: { delProc: 'proc-delete-1' } } });
  const state = harness.getState();
  assert.equal(state.procurements.length, 1);
  assert.equal(state.stock.length, 1);
  assert.equal(state.stock[0].qty, 7);
});

test('kalan stoğu bulunan tedarik partisi silinince yalnızca ilgili parti kaldırılır', () => {
  const harness = createHarness({
    procurements: [{
      id: 'proc-delete-2', product: 'Zeytinyağı', qty: 10, stockQtyAdded: 10,
      stockBatchId: 'stock_proc-delete-2', goodsCost: 2000
    }],
    stock: [
      { id: 'stock_proc-delete-2', category: 'Zeytinyağı', qty: 10, cost: 200, procurementId: 'proc-delete-2' },
      { id: 'other-batch', category: 'Zeytinyağı', qty: 4, cost: 210, procurementId: 'other-proc' }
    ]
  });
  const click = () => harness.el('procTableBody').handlers.click({
    target: { dataset: { delProc: 'proc-delete-2' } }
  });
  click();
  let state = harness.getState();
  assert.equal(state.procurements.length, 0);
  assert.deepEqual(state.stock.map(x => x.id), ['other-batch']);
  click();
  state = harness.getState();
  assert.equal(state.procurements.length, 0);
  assert.deepEqual(state.stock.map(x => x.id), ['other-batch']);
});


test('kısmen tüketilmiş tedarik partisinde miktar, maliyet ve tarih değişikliği reddedilir', () => {
  const harness = createHarness({
    procurements: [{
      id: 'proc-partial-edit', product: 'Zeytinyağı', qty: 10, stockQtyAdded: 10,
      stockBatchId: 'stock_proc-partial-edit', goodsCost: 2000, shipCost: 0,
      pkgCost: 0, supplier: 'Üretici', procurementDate: '2026-12-10',
      batchCode: 'ZY-001', batchName: 'İlk parti'
    }],
    stock: [{
      id: 'stock_proc-partial-edit', category: 'Zeytinyağı', qty: 7, cost: 200,
      procurementId: 'proc-partial-edit'
    }]
  });
  harness.el('procTableBody').handlers.click({
    target: { dataset: { editProc: 'proc-partial-edit' } }
  });
  harness.el('procQty').value = '12';
  harness.el('procUnitGoodsCost').value = '220';
  harness.el('procQty').handlers.input({ target: harness.el('procQty') });
  harness.el('procDate').value = '2026-12-12';
  harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });

  const state = harness.getState();
  assert.equal(state.procurements.length, 1);
  assert.equal(state.procurements[0].qty, 10);
  assert.equal(state.procurements[0].goodsCost, 2000);
  assert.equal(state.procurements[0].procurementDate, '2026-12-10');
  assert.equal(state.procurements[0].stockQtyAdded, 10);
  assert.equal(state.procurements[0].stockBatchId, 'stock_proc-partial-edit');
  assert.equal(state.stock.length, 1);
  assert.equal(state.stock[0].id, 'stock_proc-partial-edit');
  assert.equal(state.stock[0].procurementId, 'proc-partial-edit');
  assert.equal(state.stock[0].qty, 7);
  assert.equal(state.stock[0].cost, 200);
});

test('kısmen tüketilmiş tedarik partisinde açıklama ve ödeme bilgileri stok maliyetini değiştirmeden düzenlenebilir', () => {
  const harness = createHarness({
    procurements: [{
      id: 'proc-partial-metadata', product: 'Zeytinyağı', qty: 10, stockQtyAdded: 10,
      stockBatchId: 'stock_proc-partial-metadata', goodsCost: 2000, shipCost: 70,
      pkgCost: 0, supplier: 'Eski Üretici', procurementDate: '2026-12-10',
      dueDate: '2026-12-20', batchCode: 'ZY-002', batchName: 'İlk isim',
      supplierPaidAmount: 500
    }],
    stock: [{
      id: 'stock_proc-partial-metadata', category: 'Zeytinyağı', qty: 7, cost: 207,
      procurementId: 'proc-partial-metadata'
    }]
  });
  harness.el('procTableBody').handlers.click({
    target: { dataset: { editProc: 'proc-partial-metadata' } }
  });
  harness.el('procSupplier').value = 'Yeni Üretici Adı';
  harness.el('procBatchName').value = 'Doğrulanmış Parti';
  harness.el('procPaid').value = '700';
  harness.el('procDueDate').value = '2026-12-25';
  harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });

  const state = harness.getState();
  assert.equal(state.procurements[0].supplier, 'Yeni Üretici Adı');
  assert.equal(state.procurements[0].batchName, 'Doğrulanmış Parti');
  assert.equal(state.procurements[0].supplierPaidAmount, 700);
  assert.equal(state.procurements[0].dueDate, '2026-12-25');
  assert.equal(state.procurements[0].qty, 10);
  assert.equal(state.stock[0].qty, 7);
  assert.equal(state.stock[0].cost, 207);
});

test('tedarik kaydı boş veya geçersiz miktar ve maliyet alanlarını varsayılanla kaydetmez', () => {
  const cases = [
    { qty: '', goodsCost: '100', shipCost: '0', pkgCost: '0', paid: '0' },
    { qty: '0.49', goodsCost: '100', shipCost: '0', pkgCost: '0', paid: '0' },
    { qty: '10', goodsCost: '', shipCost: '0', pkgCost: '0', paid: '0' },
    { qty: '10', goodsCost: 'NaN', shipCost: '0', pkgCost: '0', paid: '0' },
    { qty: '10', goodsCost: '100', shipCost: '-1', pkgCost: '0', paid: '0' },
    { qty: '10', goodsCost: '100', shipCost: '0', pkgCost: '0', paid: '101' }
  ];
  for (const values of cases) {
    const harness = createHarness({ procurements: [], stock: [] });
    harness.el('procQty').value = values.qty;
    harness.el('procGoodsCost').value = values.goodsCost;
    harness.el('procShipCost').value = values.shipCost;
    harness.el('procPkgCost').value = values.pkgCost;
    harness.el('procPaid').value = values.paid;
    harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });
    const state = harness.getState();
    assert.equal(state.procurements.length, 0, JSON.stringify(values));
    assert.equal(state.stock.length, 0, JSON.stringify(values));
  }
});

test('tüketilmiş miktarın altına indirilen tedarik düzenlemesi tüm kayıtları değiştirmeden reddedilir', () => {
  const harness = createHarness({
    procurements: [{
      id: 'proc-partial-reject', product: 'Zeytinyağı', qty: 10, stockQtyAdded: 10,
      stockBatchId: 'stock_proc-partial-reject', goodsCost: 2000, shipCost: 0,
      pkgCost: 0, supplier: 'Üretici', procurementDate: '2026-12-10'
    }],
    stock: [{
      id: 'stock_proc-partial-reject', category: 'Zeytinyağı', qty: 7, cost: 200,
      procurementId: 'proc-partial-reject'
    }]
  });
  harness.el('procTableBody').handlers.click({
    target: { dataset: { editProc: 'proc-partial-reject' } }
  });
  harness.el('procQty').value = '2';
  harness.el('procUnitGoodsCost').value = '250';
  harness.el('procQty').handlers.input({ target: harness.el('procQty') });
  harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });

  const state = harness.getState();
  assert.equal(state.procurements[0].qty, 10);
  assert.equal(state.procurements[0].goodsCost, 2000);
  assert.equal(state.stock[0].qty, 7);
  assert.equal(state.stock[0].cost, 200);
  assert.equal(state.stock[0].procurementId, 'proc-partial-reject');
});

test('başka tedarik kaydına ait stok partisi yanlış kaydı silmeye veya düzenlemeye kapatır', () => {
  const harness = createHarness({
    procurements: [{
      id: 'proc-owner', product: 'Zeytinyağı', qty: 10, stockQtyAdded: 10,
      stockBatchId: 'shared-stock-id', goodsCost: 2000, shipCost: 0,
      pkgCost: 0, supplier: 'Üretici', procurementDate: '2026-12-10'
    }],
    stock: [{
      id: 'shared-stock-id', category: 'Zeytinyağı', qty: 10, cost: 200,
      procurementId: 'different-procurement'
    }]
  });
  harness.el('procTableBody').handlers.click({
    target: { dataset: { editProc: 'proc-owner' } }
  });
  harness.el('procQty').value = '11';
  harness.el('procUnitGoodsCost').value = '210';
  harness.el('procQty').handlers.input({ target: harness.el('procQty') });
  harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });

  let state = harness.getState();
  assert.equal(state.procurements[0].qty, 10);
  assert.equal(state.stock[0].qty, 10);
  assert.equal(state.stock[0].procurementId, 'different-procurement');

  harness.el('procTableBody').handlers.click({
    target: { dataset: { delProc: 'proc-owner' } }
  });
  state = harness.getState();
  assert.equal(state.procurements.length, 1);
  assert.equal(state.stock.length, 1);
  assert.equal(state.stock[0].id, 'shared-stock-id');
});


test('analysis catalog falls through to the verified analytics engine for supported questions', () => {
  const harness = createHarness({
    orders: [{
      id: 'analysis-order-1',
      customer: 'Test Customer',
      product: 'Zeytinyağı',
      qty: 5,
      qtyUnit: 'L',
      saleTotal: 2000,
      delivery: 'Teslim Edildi',
      payment: 'Ödendi',
      collectedAmount: 2000,
      orderDate: '2026-12-15',
      stockDeducted: true,
      stockMovements: [{ stockId: 'batch-1', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 4.55, cost: 200 }],
      pkgCost: 145,
      lines: [{ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', unitPrice: 400 }]
    }],
    stock: [{ id: 'batch-1', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 5.45, cost: 200 }],
    procurements: [],
    customers: [],
    operatingExpenses: [],
    wasteLogs: [],
    consignments: []
  });
  harness.setAnalyticsEngine(require('../analytics-engine.js'));
  harness.el('analyticsAskInput').value = 'En çok sattığım ürün hangisi?';
  harness.el('analyticsAskForm').handlers.submit({
    preventDefault() {},
    currentTarget: harness.el('analyticsAskForm')
  });
  const answer = harness.el('analysisAnswer').innerHTML;
  assert.match(answer, /Zeytinyağı/);
  assert.match(answer, /₺2\.000/);
  assert.doesNotMatch(answer, /yanıtlayamıyorum|Veri eksik/);
});


test('değişiklik ek onay istemeden kaydedilir ve bildirimde geri alma sunulur', () => {
  const harness = createHarness({ stock: [], orders: [], procurements: [], customers: [], minStockThreshold: 4 }, new Date('2026-12-19T12:00:00Z'));
  const field = harness.el('alertProductMin');
  field.value = '9';
  field.handlers.change({ target: field });
  assert.equal(harness.getState().minStockThreshold, 9);
  harness.runTimers();
  assert.equal(harness.el('undoSaveBtn').classList.contains('hidden'), false);
  harness.el('undoSaveBtn').handlers.click();
  assert.equal(harness.getState().minStockThreshold, 4);
  assert.doesNotMatch(html, /pendingSave|Gözden geçir|Onay bekleyen/);
});
test('cihaz alanı doluysa değişiklik kaydedilmiş gibi görünmez ve önceki kayda dönülür', () => {
  const harness = createHarness({ stock: [], orders: [], procurements: [], customers: [], minStockThreshold: 4 });
  const before = harness.getState(), field = harness.el('alertProductMin');
  harness.localStorage.full = true;
  field.value = '9';
  field.handlers.change({ target: field });
  harness.runTimers();
  assert.match(harness.el('toast').textContent, /kayıt alanı doldu; değişiklik kaydedilmedi/);
  assert.equal(harness.el('undoSaveBtn').classList.contains('hidden'), true);
  harness.localStorage.full = false;
  field.value = '6';
  field.handlers.change({ target: field });
  assert.deepEqual(harness.getState(), { ...before, minStockThreshold: 6 });
});
test('başka sekmede yapılan kayıt ezilmez; bu sekme yeni kaydı alır', () => {
  const harness = createHarness({ stock: [], orders: [], procurements: [], customers: [], minStockThreshold: 4 });
  const other = harness.getState();
  other.customers = [{ id: 'c1', name: 'Diğer sekme' }];
  harness.writeFromOtherTab(other);
  const field = harness.el('alertProductMin');
  field.value = '9';
  field.handlers.change({ target: field });
  assert.match(harness.el('toast').textContent, /başka bir sekmede değişti; işleminiz kaydedilmedi/);
  harness.runTimers();
  assert.equal(harness.getState().customers[0].name, 'Diğer sekme');
  assert.equal(harness.getState().minStockThreshold, 4);
  field.handlers.change({ target: { ...field, value: '7' } });
  assert.equal(harness.getState().minStockThreshold, 7);
  assert.equal(harness.getState().customers[0].name, 'Diğer sekme');
  harness.writeFromOtherTab({ ...harness.getState(), minStockThreshold: 12 });
  harness.fireStorageEvent();
  assert.match(String(harness.el('alertProductMin').value), /12/);
});
test('okunamayan kayıt: kilit bildirilir, güvenlik kopyasından veya yedekten dönülür', () => {
  const broken = createHarness('{bozuk', undefined, { raw: true });
  assert.equal(broken.el('storageNotice').classList.contains('hidden'), false);
  assert.match(broken.el('storageNoticeText').textContent, /okunamadı/);
  broken.el('storageNoticeBtn').handlers.click();
  const copy = broken.getStorageKeys().find(key => key.includes('_recovery_'));
  assert.ok(broken.el('safetyCopyList').innerHTML.includes(copy));
  const click = (action, key) => broken.el('safetyCopyList').handlers.click({ target: { closest: () => ({ dataset: { ['copy' + action]: key } }) } });
  click('Restore', copy);
  assert.match(broken.el('toast').textContent, /Yedek açılamadı/);
  broken.localStorage.setItem('hasatdefter_bulut_v1_before_cloud_1700000000000', JSON.stringify({ schemaVersion: 12, orders: [], customers: [{ id: 'c1', name: 'Ayşe' }] }));
  click('Restore', 'hasatdefter_bulut_v1_before_cloud_1700000000000');
  assert.equal(broken.getState().customers[0].name, 'Ayşe');
  assert.equal(broken.el('storageNotice').classList.contains('hidden'), true);
  assert.ok(!broken.getStorageKeys().some(key => key.includes('_before_import_')), 'boş ekran güvenlik kopyası sayılmaz');
  click('Delete', copy);
  assert.equal(broken.getStorageItem(copy), null);
});
test('supplier advance is automatically offset against the next same-supplier procurement without changing FIFO cost',()=>{
 const harness=createHarness({
  stock:[],orders:[],customers:[],
  procurements:[
   {id:'advance-source-1',supplier:'Örnek Üretici',supplierAdvanceRecipient:'Örnek Üretici',supplierAdvanceAmount:5000,supplierAdvanceConfirmed:true,supplierAdvanceNote:'Bilinçli fazla ödeme',product:'Zeytinyağı',qty:10,goodsCost:2000,shipCost:0,pkgCost:0,supplierPaidAmount:2000,procurementDate:'2026-12-01'},
   {id:'advance-other',supplier:'Başka Tedarikçi',supplierAdvanceRecipient:'Başka Tedarikçi',supplierAdvanceAmount:9000,supplierAdvanceConfirmed:true,supplierAdvanceNote:'Başka tedarikçi avansı',product:'Zeytinyağı',qty:10,goodsCost:2000,shipCost:0,pkgCost:0,supplierPaidAmount:2000,procurementDate:'2026-12-02'}
  ]
 });
 harness.el('procProduct').value='Zeytinyağı'; harness.el('procQty').value='10';
 harness.el('procUnitGoodsCost').value='1200'; harness.el('procGoodsCost').value='12000';
 harness.el('procShipCost').value='70'; harness.el('procPkgCost').value='0';
 harness.el('procSupplier').value='Örnek   Üretici'; harness.el('procPaid').value='0';
 harness.el('procAdvance').value='0'; harness.el('procAdvanceNote').value='';
 harness.el('procForm').handlers.submit({preventDefault(){},target:harness.el('procForm')});
 let state=harness.getState();
 assert.equal(state.procurements.length,3);
 const next=state.procurements.find(p=>p.supplier==='Örnek   Üretici');
 assert.ok(next,'new procurement must be created for the selected supplier');
 assert.equal(next.supplierAdvanceAppliedAmount,5000);
 assert.equal(next.supplierAdvanceApplications.length,1);
 assert.equal(next.supplierAdvanceApplications[0].sourceProcurementId,'advance-source-1');
 assert.equal(next.supplierPaidAmount,0);
 assert.equal(state.stock.find(x=>x.procurementId===next.id).cost,1207,'stock cost must include goods and freight only, not subtract the advance');
 assert.equal(state.procurements.find(p=>p.id==='advance-other').supplierAdvanceAmount,9000,'other supplier advance must remain untouched');
 // The remaining balance from the source is zero; a second procurement cannot reuse it.
 harness.el('procProduct').value='Zeytinyağı'; harness.el('procQty').value='10'; harness.el('procUnitGoodsCost').value='200'; harness.el('procGoodsCost').value='2000';
 harness.el('procShipCost').value='0'; harness.el('procPkgCost').value='0'; harness.el('procSupplier').value='Örnek Üretici'; harness.el('procPaid').value='0';
 harness.el('procAdvance').value='0'; harness.el('procAdvanceNote').value='';
 harness.el('procForm').handlers.submit({preventDefault(){},target:harness.el('procForm')});
 state=harness.getState();
 const later=state.procurements.find(p=>p.id!==next.id&&p.id!=='advance-source-1'&&p.supplier==='Örnek Üretici');
 assert.ok(later); assert.equal(later.supplierAdvanceAppliedAmount,0,'the source advance must not be applied twice');
 assert.equal(state.procurements.find(p=>p.id==='advance-source-1').supplierAdvanceAmount,5000,'source historical amount is immutable');
 // Deleting a source with an outstanding application is blocked.
 harness.el('procTableBody').handlers.click({target:{dataset:{delProc:'advance-source-1'}}});
 assert.ok(harness.getState().procurements.some(p=>p.id==='advance-source-1'),'a consumed advance source cannot be deleted');
});

test('invalid partial receipt above the order total is rejected without changing stock or orders',()=>{
 const harness=createHarness({stock:[{id:'oil-batch',name:'Yağ partisi',category:'Zeytinyağı',qty:10,cost:200}],pkgStock:{'5L Teneke':10},pkgCosts:{'5L Teneke':145},orders:[],procurements:[],customers:[]});
 harness.el('orderCustomer').value='Geçersiz Kısmi Tahsilat';
 harness.el('orderPayment').value='Kısmen Ödendi';
 harness.el('orderCollectedAmount').value='999999';
 harness.el('orderCollectedAmount').focus=()=>{};
 const before=harness.getState();
 harness.el('orderForm').handlers.submit({preventDefault(){}});
 const after=harness.getState();
 assert.equal(after.orders.length,0,'invalid partial payment must not create an order');
 assert.equal(after.stock[0].qty,before.stock[0].qty,'invalid partial payment must not alter FIFO stock');
});


test('confirmed legacy supplier overpayment is accepted as advance and offset exactly once',()=>{
 const harness=createHarness({
  stock:[],orders:[],customers:[],
  procurements:[{
   id:'legacy-mehmet-overpayment',
   supplier:'Örnek Üretici',
   product:'Zeytinyağı',
   qty:100,
   goodsCost:20000,
   shipCost:3000,
   pkgCost:2000,
   paidAmount:26200,
   supplierAdvanceAmount:1200,
   supplierAdvanceRecipient:'Örnek Üretici',
   supplierAdvanceConfirmed:true,
   supplierAdvanceNote:'Bilinçli fazla ödeme; sonraki alımdan mahsup edilecek.',
   procurementDate:'2026-12-14'
  }]
 },new Date('2026-12-19T12:00:00Z'));

 harness.el('procProduct').value='Zeytinyağı';
 harness.el('procQty').value='50';
 harness.el('procGoodsCost').value='10000';
 harness.el('procShipCost').value='350';
 harness.el('procPkgCost').value='150';
 harness.el('procSupplier').value='Örnek Üretici';
 harness.el('procPaid').value='0';
 harness.el('procAdvance').value='0';
 harness.el('procAdvanceNote').value='';
 harness.el('procForm').handlers.submit({preventDefault(){},target:harness.el('procForm')});

 const state=harness.getState();
 const source=state.procurements.find(p=>p.id==='legacy-mehmet-overpayment');
 const next=state.procurements.find(p=>p.id!=='legacy-mehmet-overpayment');
 assert.ok(next,'the next procurement must be recorded');
 assert.equal(source.supplierAdvanceAmount,1200,'the historical advance amount must remain unchanged');
 assert.equal(next.supplierAdvanceAppliedAmount,1200);
 assert.equal(next.supplierAdvanceApplications.length,1);
 assert.equal(next.supplierAdvanceApplications[0].sourceProcurementId,source.id);
 assert.equal(next.supplierPaidAmount,0);
 assert.equal(10000-next.supplierPaidAmount-next.supplierAdvanceAppliedAmount,8800,'remaining goods payable must be correct');
 assert.equal(state.stock.find(x=>x.procurementId===next.id).cost,210,'advance must not reduce FIFO stock cost');

 const Analytics=require('../analytics-engine.js');
 const report=Analytics.compute(state,{period:'all'});
 const audit=Analytics.audit(state,report);
 assert.equal(report.supplierAdvanceTotal,0,'the source advance must be fully consumed');
 assert.equal(report.supplierAdvanceAppliedTotal,1200);
 assert.equal(report.supplierDebt,8800);
 assert.equal(audit.counts.high,0,'a confirmed overpayment matching the advance must not be flagged as an invalid supplier overpayment: '+audit.issues.filter(x=>x.severity==='high').map(x=>x.message).join(' | '));
});


test('a confirmed overpayment keeps its 500 TL advance available and audit-clean',()=>{
 const state={
  stock:[],orders:[],customers:[],operatingExpenses:[],wasteLogs:[],consignments:[],
  procurements:[{
   id:'p1',
   supplier:'Örnek Üretici',
   product:'Zeytinyağı',
   qty:100,
   goodsCost:20000,
   shipCost:900,
   pkgCost:600,
   paidAmount:22000,
   supplierPaidAmount:20000,
   supplierAdvanceAmount:500,
   supplierAdvanceRecipient:'Örnek Üretici',
   supplierAdvanceConfirmed:true,
   supplierAdvanceNote:'Örnek fazla ödeme; avans olarak takip edilir.',
   procurementDate:'2026-12-14'
  }]
 };
 const Analytics=require('../analytics-engine.js');
 const report=Analytics.compute(state,{period:'all'});
 const audit=Analytics.audit(state,report);
 assert.equal(report.supplierAdvanceTotal,500);
 assert.equal(report.supplierAdvanceAppliedTotal,0);
 assert.equal(report.supplierDebt,0);
 assert.equal(audit.counts.high,0,'the current supplier overpayment must reconcile to the confirmed advance: '+audit.issues.filter(x=>x.severity==='high').map(x=>x.message).join(' | '));
 assert.equal(audit.counts.medium,0,'the confirmed record must not create medium-severity audit findings: '+audit.issues.filter(x=>x.severity==='medium').map(x=>x.message).join(' | '));
});



test('aynı adla ikinci müşteri kaydı açılmaz', () => {
  const harness = createHarness({ customers: [{ id: 'c1', name: 'Işık Şarküteri' }] });
  harness.el('customerName').value = 'ışık şarküteri';
  const nameId = html.match(/id="customerForm"[\s\S]*?<input id="([^"]+)"/)[1];
  harness.el(nameId).value = 'ışık şarküteri';
  harness.el('customerForm').handlers.submit({ preventDefault() {}, target: harness.el('customerForm') });
  assert.equal(harness.getState().customers.length, 1);
  assert.match(harness.el('toast').textContent, /kayıtlı bir müşteri var/);
});

test('ekrana kaçışlı satır sonu yazılmaz ve başlık sabit menüyü hapsedecek sınıf taşımaz', () => {
  assert.ok(!html.includes('\\\\n'), 'kullanıcı metinlerinde \\\\n kalmamalı');
  assert.doesNotMatch(html, /<header class="[^"]*backdrop-blur/);
});

test('ödeme durumu üç değerle süzülür; gecikmiş alacak analizde ayrı gösterilir', () => {
  const filter = html.match(/<select id="orderPaymentFilter"[\s\S]*?<\/select>/)[0];
  for (const status of ['Ödendi', 'Kısmen Ödendi', 'Ödenmedi']) assert.ok(filter.includes(`value="${status}"`));
  for (const part of ['Tahsil edildi', 'Bekliyor', 'Vadesi geçti']) assert.ok(html.includes(`['${part}'`));
});

test('bildirim alt menünün ölçülen yüksekliğine bağlıdır', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'design-system.css'), 'utf8');
  assert.match(css, /\.toast-dock \{ right: 14px; left: 14px; bottom: calc\(var\(--dock-h,/);
  assert.match(html, /setProperty\('--dock-h',nav\.offsetHeight/);
});

test('ortak gider ağırlığa göre bölünür ve payların toplamı kuruşuna kadar tutar', () => {
  assert.deepEqual([...HasatLogic.allocateByWeight(3000, [300, 60, 40])], [2250, 450, 300]);
  const shares = HasatLogic.allocateByWeight(100, [1, 1, 1]);
  assert.equal(Math.round(shares.reduce((a, b) => a + b, 0) * 100), 10000);
  assert.deepEqual([...HasatLogic.allocateByWeight(0, [1, 2])], [0, 0]);
  assert.deepEqual([...HasatLogic.allocateByWeight(50, [0, 5])], [0, 50]);
});

function fillShipment(harness, rows, ship) {
  const lines = harness.el('shipmentLines');
  // Form tek ürünle başlar; kalan satırlar "Ürün ekle" ile açılır.
  rows.slice(1).forEach(() => harness.el('addShipmentLine').handlers.click());
  rows.forEach((row, index) => Object.entries(row).forEach(([key, value]) =>
    lines.handlers.input({ target: { value: String(value), dataset: { shipLine: String(index), shipField: key } } })));
  harness.el('shipmentShipCost').value = String(ship);
  harness.el('shipmentDate').value = '2026-12-20';
  harness.el('shipmentForm').handlers.submit({ preventDefault() {}, target: harness.el('shipmentForm') });
}
const SHIPMENT_ROWS = [
  { product: 'Zeytinyağı', qty: 300, unitPrice: 285, pkgCost: 900, supplier: 'Ayvalık', paid: 50000 },
  { product: 'Kuru İncir Duble Premium', qty: 60, goodsCost: 27600, pkgCost: 300, supplier: 'Aydın' },
  { product: 'Ceviz', qty: 40, goodsCost: 15600, pkgCost: 100, supplier: 'Kaman' }
];

test('parti alımı: ortak nakliye kiloya göre paylaşılır, her ürün kendi stok partisine birim maliyetiyle girer', () => {
  const harness = createHarness({ stock: [], procurements: [], orders: [] });
  fillShipment(harness, SHIPMENT_ROWS, 3000);
  const state = harness.getState();
  assert.equal(state.procurements.length, 3, harness.el('toast').textContent);
  assert.equal(new Set(state.procurements.map(p => p.shipmentId)).size, 1);
  assert.equal(new Set(state.procurements.map(p => p.id)).size, 3);
  const cost = product => state.stock.find(s => s.category === product).cost;
  assert.equal(cost('Zeytinyağı'), 295.5);
  assert.equal(cost('Kuru İncir Duble Premium'), 472.5);
  assert.equal(cost('Ceviz'), 400);
  const oil = state.procurements.find(p => p.product === 'Zeytinyağı');
  assert.equal(oil.goodsCost, 85500);
  assert.equal(oil.shipCost, 2250);
  assert.equal(oil.supplierPaidAmount, 50000);
});

test('parti alımı: bedel miktardan önce yazılsa da miktar yazılırken büyümez; birim fiyat yazıldıysa bedel miktarla değişir', () => {
  const harness = createHarness({ stock: [], procurements: [], orders: [] });
  const put = (shipField, value) => harness.el('shipmentLines').handlers.input({ target: { value, dataset: { shipLine: '0', shipField } } });
  const preview = () => harness.el('shipmentPreview').innerHTML;
  put('product', 'Zeytinyağı'); put('goodsCost', '1000');
  for (const typed of ['1', '10', '100']) put('qty', typed);
  assert.match(preview(), /₺1\.000,00/);
  assert.match(preview(), /₺10,00 \/ kg/);
  put('unitPrice', '20'); put('qty', '50');
  assert.match(preview(), /₺20,00 \/ kg/);
  put('qty', ''); put('qty', '200');
  assert.match(preview(), /₺4\.000,00/);
});

test('tekli alım: bedel miktardan önce yazılırsa miktar yazılırken büyümez', () => {
  const harness = createHarness({ stock: [], procurements: [], orders: [] });
  const put = (id, value) => { harness.el(id).value = value; harness.el(id).handlers.input({ target: harness.el(id) }); };
  put('procGoodsCost', '30000');
  for (const typed of ['1', '10', '100']) put('procQty', typed);
  assert.deepEqual([harness.el('procGoodsCost').value, harness.el('procUnitGoodsCost').value], ['30000', '300.00']);
  put('procUnitGoodsCost', '250'); put('procQty', '200');
  assert.equal(harness.el('procGoodsCost').value, '50000.00');
});

test('parti alımı: boş satır atlanır, eksik satırda hiçbir kayıt oluşmaz', () => {
  const partial = createHarness({ stock: [], procurements: [], orders: [] });
  fillShipment(partial, [SHIPMENT_ROWS[0]], 1000);
  assert.equal(partial.getState().procurements.length, 1);
  assert.equal(partial.getState().procurements[0].shipCost, 1000);
  const broken = createHarness({ stock: [], procurements: [], orders: [] });
  fillShipment(broken, [SHIPMENT_ROWS[0], { product: 'Ceviz', qty: 40 }], 1000);
  assert.equal((broken.getState().procurements || []).length, 0);
  assert.match(broken.el('toast').textContent, /Ceviz: ürün bedelini/);
});

test('parti alımı: eski tedarikçi avansı aynı üreticinin iki ürününe toplamda bir kez mahsup edilir', () => {
  const harness = createHarness({ orders: [], stock: [], procurements: [{ id: 'src', supplier: 'Aydın', product: 'Ceviz', qty: 1, goodsCost: 100, shipCost: 0, pkgCost: 0,
    supplierPaidAmount: 100, supplierAdvanceAmount: 1500, supplierAdvanceRecipient: 'Aydın', supplierAdvanceConfirmed: true, supplierAdvanceNote: 'avans', procurementDate: '2026-12-01' }] });
  fillShipment(harness, [{ product: 'Kuru İncir Duble Premium', qty: 2, goodsCost: 1000, supplier: 'Aydın' }, { product: 'Kuru İncir A3', qty: 2, goodsCost: 1000, supplier: 'Aydın' }], 0);
  const added = harness.getState().procurements.filter(p => p.shipmentId);
  assert.equal(added.length, 2, harness.el('toast').textContent);
  assert.equal(added.reduce((sum, p) => sum + p.supplierAdvanceAppliedAmount, 0), 1500);
});

test('partinin nakliyesi düzeltilince paylar yeniden hesaplanır', () => {
  const harness = createHarness({ stock: [], procurements: [], orders: [] });
  fillShipment(harness, SHIPMENT_ROWS, 3000);
  const shipmentId = harness.getState().procurements[0].shipmentId;
  harness.setPromptResponses(['weight', '4000', ...harness.getState().procurements.filter(p => p.shipmentId).map(p => String(p.pkgCost || 0)), ...harness.getState().procurements.map(p => String(p.goodsCost)), ...harness.getState().procurements.map(p => String(p.qty)), harness.getState().procurements[0].procurementDate, '0']);
  harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: shipmentId } } });
  const state = harness.getState();
  assert.deepEqual(state.procurements.map(p => p.shipCost).sort((a, b) => a - b), [400, 600, 3000]);
  assert.equal(state.stock.find(s => s.category === 'Ceviz').cost, 402.5);

});

test('parti hamaliyesi: nakliye ve hamaliye kiloya göre maliyete girer, ambalaj ürünün kendisinde kalır', () => {
  const harness = createHarness(SOLD_PARTY()), cents = value => Math.round(value * 100);
  assert.match(harness.el('procTableBody').innerHTML, /<tr class="party-item" hidden>/);
  assert.match(harness.el('procTableBody').innerHTML, /aria-expanded="false"/);
  const goods = harness.getState().procurements.map(p => p.goodsCost);
  const run = (freight, handling) => {
    harness.setPromptResponses(['weight', freight, '100', '50', '85500', '15600', '300', '40', '2026-10-23', handling]);
    harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: 'ship_x' } } });
    return harness.getState();
  };
  let state = run('6000', '1000');
  const sum = key => state.procurements.reduce((total, p) => total + cents(p[key] || 0), 0);
  assert.equal(sum('shipCost'), 700000, harness.el('toast').textContent);
  assert.equal(sum('handlingCost'), 100000);
  for (const p of state.procurements) {
    const stock = state.stock.find(s => s.procurementId === p.id);
    assert.ok(Math.abs(stock.cost - (p.goodsCost + p.shipCost + p.pkgCost) / p.qty) < 0.0001);
  }
  assert.equal(state.procurements.map(p => p.pkgCost).join(), '100,50');
  assert.equal(state.procurements.map(p => p.goodsCost).join(), goods.join());
  assert.match(harness.el('procTableBody').innerHTML, /Hamaliye/);
  const saved = JSON.stringify(state.procurements);
  assert.equal(JSON.stringify(run('6000', '1000').procurements), saved, 'aynı değerler ikinci kez eklenmez');
  assert.equal(JSON.stringify(run('6000', '-5').procurements), saved);
  state = run('6000', '0');
  assert.equal(sum('shipCost'), 600000);
  assert.ok(state.procurements.every(p => p.handlingCost === undefined));
});

test('yeni parti alımında hamaliye paylaşılır; miktar değişince toplam korunur', () => {
  const harness = createHarness({ stock: [], procurements: [], orders: [] });
  harness.el('shipmentHandlingCost').value = '800';
  fillShipment(harness, SHIPMENT_ROWS, 3000);
  const totals = () => harness.getState().procurements.reduce((t, p) => [t[0] + p.shipCost, t[1] + (p.handlingCost || 0)], [0, 0]).map(v => Math.round(v * 100)).join();
  assert.equal(totals(), '380000,80000', harness.el('toast').textContent);
  assert.equal(harness.getState().procurements.find(p => p.product === 'Zeytinyağı').handlingCost, 600);
  editShipmentQty(harness, 'Ceviz', 60);
  assert.equal(harness.getState().procurements.find(p => p.product === 'Ceviz').qty, 60, harness.el('toast').textContent);
  assert.equal(totals(), '380000,80000');
});

test('fazla ödeme kararı kullanıcıdadır: ek ödeme mahsup edilmez, avansa çevrilebilir; ödenen 0 geçerli yanıttır', () => {
  const harness = createHarness({ orders: [], stock: [{ id: 's1', procurementId: 'p1', category: 'Ceviz', name: 'CVZ01', batchCode: 'CVZ01', qty: 40, cost: 400 }],
    procurements: [{ id: 'p1', supplier: 'Üretici A', product: 'Ceviz', productId: 'prd_walnut', qty: 40, goodsCost: 15600, shipCost: 400, pkgCost: 0, paidAmount: 0, procurementDate: '2026-10-23', batchCode: 'CVZ01', stockBatchId: 's1', stockQtyAdded: 40 }] });
  const table = () => harness.el('procTableBody').innerHTML, record = () => harness.getState().procurements.find(p => p.id === 'p1');
  const save = values => {
    harness.el('procTableBody').handlers.click({ target: { dataset: { editProc: 'p1' } } });
    Object.entries(values).forEach(([id, value]) => { harness.el(id).value = value; });
    harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });
  };
  assert.match(table(), /ödenen tutarı “Düzenle” ile girin/);
  save({});
  assert.equal(record().supplierPaidAmount, undefined, 'boş bırakılan ödeme tahmin edilmez');
  save({ procPaid: '0' });
  assert.equal(record().supplierPaidAmount, 0, harness.el('toast').textContent);
  assert.doesNotMatch(table(), /ödenen tutarı “Düzenle” ile girin/);
  const cost = harness.getState().stock[0].cost;
  save({ procPaid: '15600', procAdvance: '5000', procExtraChoice: 'Karar bekliyor', procAdvanceNote: '' });
  assert.equal(record().supplierExtraAmount, 5000, harness.el('toast').textContent);
  assert.equal(record().supplierAdvanceAmount, 0);
  assert.match(table(), /karar bekliyor/);
  assert.equal(harness.getState().stock[0].cost, cost);
  save({ procExtraChoice: 'Geri istenmeyecek' });
  assert.equal(record().supplierExtraStatus, 'Geri istenmeyecek');
  assert.equal(record().supplierExtraAmount, 5000);
  fillShipment(harness, [{ product: 'Ceviz', qty: 10, goodsCost: 3000, supplier: 'Üretici A' }], 0);
  assert.equal(harness.getState().procurements.length, 2, harness.el('toast').textContent);
  assert.equal(harness.getState().procurements.find(p => p.id !== 'p1').supplierAdvanceAppliedAmount, 0);
  save({ procExtraChoice: 'advance', procAdvanceNote: 'Sonraki alıma' });
  assert.equal(record().supplierAdvanceAmount, 5000, harness.el('toast').textContent);
  assert.equal(record().supplierExtraAmount, undefined);
  fillShipment(harness, [{ product: 'Ceviz', qty: 10, goodsCost: 3000, supplier: 'Üretici A' }], 0);
  assert.equal(harness.getState().procurements.reduce((total, p) => total + (p.supplierAdvanceAppliedAmount || 0), 0), 3000);
});

function editShipmentQty(harness, product, qty) {
  const id = harness.getState().procurements.find(p => p.product === product).id;
  harness.el('procTableBody').handlers.click({ target: { dataset: { editProc: id } } });
  harness.el('procQty').value = String(qty);
  harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });
}
const freightOf = state => Object.fromEntries(state.procurements.map(p => [p.product, p.shipCost]));

test('partide miktar değişince ortak nakliye toplamı korunup paylar ve birim maliyetler yeniden hesaplanır', () => {
  const harness = createHarness({ stock: [], procurements: [], orders: [] });
  fillShipment(harness, SHIPMENT_ROWS, 3000);
  editShipmentQty(harness, 'Zeytinyağı', 200);
  const state = harness.getState();
  assert.deepEqual(freightOf(state), { 'Zeytinyağı': 2000, 'Kuru İncir Duble Premium': 600, 'Ceviz': 400 }, harness.el('toast').textContent);
  const cost = product => state.stock.find(s => s.category === product).cost;
  assert.equal(cost('Zeytinyağı'), 442);
  assert.equal(cost('Kuru İncir Duble Premium'), 475);
  assert.equal(cost('Ceviz'), 402.5);
});

test('miktar değişmeden yapılan düzenleme nakliye paylarına dokunmaz', () => {
  const harness = createHarness({ stock: [], procurements: [], orders: [] });
  fillShipment(harness, SHIPMENT_ROWS, 3000);
  const before = freightOf(harness.getState());
  editShipmentQty(harness, 'Zeytinyağı', 300);
  assert.deepEqual(freightOf(harness.getState()), before);
});

test('satışı yapılmış ürünün nakliye payı ve maliyeti kilitli kalır, kalan nakliye diğerlerine bölünür', () => {
  const first = createHarness({ stock: [], procurements: [], orders: [] });
  fillShipment(first, SHIPMENT_ROWS, 3000);
  const seed = first.getState();
  seed.stock.find(s => s.category === 'Ceviz').qty -= 1;
  const harness = createHarness(seed);
  editShipmentQty(harness, 'Zeytinyağı', 120);
  const state = harness.getState();
  assert.deepEqual(freightOf(state), { 'Zeytinyağı': 1800, 'Kuru İncir Duble Premium': 900, 'Ceviz': 300 }, harness.el('toast').textContent);
  assert.equal(state.stock.find(s => s.category === 'Ceviz').cost, 400);
});

test('partiden ürün silinince ortak nakliye kalan ürünlere dağıtılır', () => {
  const harness = createHarness({ stock: [], procurements: [], orders: [] });
  fillShipment(harness, SHIPMENT_ROWS, 3000);
  const id = harness.getState().procurements.find(p => p.product === 'Zeytinyağı').id;
  harness.el('procTableBody').handlers.click({ target: { dataset: { delProc: id } } });
  const state = harness.getState();
  assert.deepEqual(freightOf(state), { 'Kuru İncir Duble Premium': 1800, 'Ceviz': 1200 });
  assert.equal(state.stock.find(s => s.category === 'Ceviz').cost, 422.5);
});

const OLD_PROCUREMENTS = () => ({ orders: [],
  procurements: [
    { id: 'n1', product: 'Ceviz', supplier: 'C', qty: 10, goodsCost: 4000, shipCost: 90, pkgCost: 30, supplierPaidAmount: 4000, procurementDate: '2026-11-05', batchCode: 'CVZ02', stockBatchId: 'sn1', stockQtyAdded: 10 },
    { id: 'o2', product: 'Ceviz', supplier: 'B', qty: 40, goodsCost: 15600, shipCost: 400, pkgCost: 50, supplierPaidAmount: 0, procurementDate: '2026-10-23', batchCode: 'CVZ01', stockBatchId: 'so2', stockQtyAdded: 40 },
    { id: 'o1', product: 'Zeytinyağı', supplier: 'A', qty: 300, goodsCost: 85500, shipCost: 1500, pkgCost: 200, supplierPaidAmount: 0, procurementDate: '2026-10-23', batchCode: 'ZY01', stockBatchId: 'so1', stockQtyAdded: 300 }],
  stock: [
    { id: 'so1', procurementId: 'o1', category: 'Zeytinyağı', name: 'ZY01', batchCode: 'ZY01', qty: 250, cost: 290.6667 },
    { id: 'so2', procurementId: 'o2', category: 'Ceviz', name: 'CVZ01', batchCode: 'CVZ01', qty: 40, cost: 401.25 },
    { id: 'sn1', procurementId: 'n1', category: 'Ceviz', name: 'CVZ02', batchCode: 'CVZ02', qty: 10, cost: 412 }] });
const partyNumbers = harness => [...harness.el('procTableBody').innerHTML.matchAll(/Parti (\d+)<\/button><div[^>]*>([\d.]+)/g)].map(m => m[1] + ':' + m[2]);

test('tedarik partileri tarihe göre numaralanır; eski kayıtlar tutarları değişmeden bağlanır', () => {
  const harness = createHarness(OLD_PROCUREMENTS());
  assert.match(harness.el('partyLinkText').textContent, /bağlanmamış 2 tedarik/);
  const before = harness.getState();
  harness.setPromptResponses(['solo', 'day:2026-10-23', 'day:2026-10-23']);
  harness.el('linkPartiesBtn').handlers.click();
  const after = harness.getState(), of = id => after.procurements.find(p => p.id === id);
  assert.equal(of('o1').shipmentId, of('o2').shipmentId, harness.el('toast').textContent);
  assert.notEqual(of('n1').shipmentId, of('o1').shipmentId);
  assert.deepEqual(partyNumbers(harness), ['2:05.11.2026', '1:23.10.2026']);
  for (const p of after.procurements) {
    const old = before.procurements.find(x => x.id === p.id);
    for (const key of ['shipCost', 'pkgCost', 'goodsCost', 'qty', 'batchCode', 'procurementDate']) assert.equal(p[key], old[key]);
  }
  assert.deepEqual(after.stock, before.stock);
});

test('tarihi boş tedarikler "Yeni parti" seçeneğiyle birleştirilir; tutar ve stok değişmez', () => {
  const seed = OLD_PROCUREMENTS();
  seed.procurements.forEach(p => { delete p.procurementDate; });
  const harness = createHarness(seed), before = harness.getState();
  assert.match(harness.el('partyLinkText').textContent, /Tek başına duran 3 tedarik/);
  harness.setPromptResponses(['new:1', 'solo', 'solo']);
  harness.el('linkPartiesBtn').handlers.click();
  assert.match(harness.el('toast').textContent, /en az iki ürün/);
  assert.deepEqual(harness.getState().procurements, before.procurements);
  harness.setPromptResponses(['solo', 'new:1', 'new:1']);
  harness.el('linkPartiesBtn').handlers.click();
  const after = harness.getState(), of = id => after.procurements.find(p => p.id === id);
  assert.ok(of('o1').shipmentId, harness.el('toast').textContent);
  assert.equal(of('o1').shipmentId, of('o2').shipmentId);
  assert.notEqual(of('n1').shipmentId, of('o1').shipmentId);
  for (const p of after.procurements) {
    const { shipmentId, shipmentFreightManual, ...rest } = p, { shipmentId: a, shipmentFreightManual: b, ...old } = before.procurements.find(x => x.id === p.id);
    assert.deepEqual(rest, old);
  }
  assert.deepEqual(after.stock, before.stock);
});

test('bağlanan eski partide miktar değişince elle girilen nakliye korunur; ürün partiden ayrılabilir', () => {
  const harness = createHarness(OLD_PROCUREMENTS());
  harness.setPromptResponses(['solo', 'day:2026-10-23', 'day:2026-10-23']);
  harness.el('linkPartiesBtn').handlers.click();
  harness.el('procTableBody').handlers.click({ target: { dataset: { editProc: 'o2' } } });
  assert.equal(harness.el('procShipCost').readOnly, false);
  harness.el('procQty').value = '50';
  harness.el('procForm').handlers.submit({ preventDefault() {}, target: harness.el('procForm') });
  let state = harness.getState();
  assert.equal(state.procurements.find(p => p.id === 'o2').qty, 50, harness.el('toast').textContent);
  assert.equal(state.procurements.find(p => p.id === 'o2').shipCost, 400);
  assert.equal(state.procurements.find(p => p.id === 'o1').shipCost, 1500);
  harness.el('procTableBody').handlers.click({ target: { dataset: { detachProc: 'o2' } } });
  state = harness.getState();
  assert.notEqual(state.procurements.find(p => p.id === 'o2').shipmentId, state.procurements.find(p => p.id === 'o1').shipmentId);
  assert.equal(partyNumbers(harness).length, 3);
});

test('elle girilmiş nakliyeler "Nakliye" ile istenirse kiloya göre bölünür', () => {
  const seed = OLD_PROCUREMENTS();
  seed.stock[0].qty = 300;
  const harness = createHarness(seed);
  harness.setPromptResponses(['solo', 'day:2026-10-23', 'day:2026-10-23']);
  harness.el('linkPartiesBtn').handlers.click();
  const shipmentId = harness.getState().procurements.find(p => p.id === 'o1').shipmentId;
  harness.setPromptResponses(['weight', '1700', ...harness.getState().procurements.filter(p => p.shipmentId === shipmentId).map(p => String(p.pkgCost)), ...harness.getState().procurements.filter(p => p.shipmentId === shipmentId).map(p => String(p.goodsCost)), ...harness.getState().procurements.filter(p => p.shipmentId === shipmentId).map(p => String(p.qty)), '2026-10-23', '0']);
  harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: shipmentId } } });
  const state = harness.getState(), of = id => state.procurements.find(p => p.id === id);
  assert.equal(of('o1').shipCost, 1500);
  assert.equal(of('o2').shipCost, 200);
  assert.equal(of('o1').shipmentFreightManual, undefined);
  assert.equal(state.stock.find(s => s.id === 'so2').cost, 396.25);
});

const SOLD_PARTY = () => ({
  procurements: [
    { id: 'o1', product: 'Zeytinyağı', qty: 300, goodsCost: 85500, shipCost: 1500, pkgCost: 0, supplierPaidAmount: 0, procurementDate: '2026-10-23', batchCode: 'ZY01', stockBatchId: 'so1', stockQtyAdded: 300, shipmentId: 'ship_x', shipmentFreightManual: true },
    { id: 'o2', product: 'Ceviz', qty: 40, goodsCost: 15600, shipCost: 400, pkgCost: 0, supplierPaidAmount: 0, procurementDate: '2026-10-23', batchCode: 'CVZ01', stockBatchId: 'so2', stockQtyAdded: 40, shipmentId: 'ship_x', shipmentFreightManual: true }],
  stock: [
    { id: 'so1', procurementId: 'o1', category: 'Zeytinyağı', name: 'ZY01', batchCode: 'ZY01', qty: 300, cost: 290 },
    { id: 'so2', procurementId: 'o2', category: 'Ceviz', name: 'CVZ01', batchCode: 'CVZ01', qty: 30, cost: 400 }],
  orders: [{ id: 'sale', customer: 'M', product: 'Ceviz', qty: 5, qtyUnit: 'kg', saleTotal: 3450, payment: 'Ödendi', collectedAmount: 3450, delivery: 'Teslim Edildi', orderDate: '2026-11-01', stockDeducted: true,
    lines: [{ product: 'Ceviz', qty: 5, qtyUnit: 'kg', unitPrice: 690 }], stockMovements: [{ stockId: 'so2', category: 'Ceviz', qty: 5, cost: 400, procurementId: 'o2' }] }],
  consignments: [{ id: 'cons', partner: 'B', product: 'Ceviz', sentQty: 3, soldQty: 0, returnedQty: 0, qtyUnit: 'kg', stockQty: 3, unitPrice: 600, date: '2026-11-02', stockMovementsComplete: true, stockMovements: [{ stockId: 'so2', category: 'Ceviz', qty: 3, cost: 400, procurementId: 'o2' }], returnedStockMovements: [] }],
  wasteLogs: [{ id: 'w', type: 'Fire', product: 'Ceviz', qty: 2, qtyUnit: 'kg', stockQty: 2, date: '2026-11-03', productCostImpact: 800, packageCostImpact: 0, costImpact: 800, stockMovements: [{ stockId: 'so2', category: 'Ceviz', qty: 2, cost: 400, procurementId: 'o2' }] }] });

test('satışı yapılmış partide nakliye düzeltilince stok, satış, konsinye ve fire maliyeti birlikte güncellenir', () => {
  const harness = createHarness(SOLD_PARTY());
  harness.setPromptResponses(['each', '1500', '800', '0', '0', '85500', '15600', '300', '40', '2026-10-23', '0']);
  harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: 'ship_x' } } });
  const state = harness.getState();
  assert.equal(state.procurements.find(p => p.id === 'o2').shipCost, 800, harness.el('toast').textContent);
  assert.equal(state.stock.find(s => s.id === 'so2').cost, 410);
  assert.equal(state.stock.find(s => s.id === 'so2').qty, 30);
  assert.equal(state.stock.find(s => s.id === 'so1').cost, 290);
  assert.equal(state.orders[0].stockMovements[0].cost, 410);
  assert.equal(state.orders[0].saleTotal, 3450);
  assert.equal(state.consignments[0].stockMovements[0].cost, 410);
  assert.equal(state.wasteLogs[0].costImpact, 820);
  assert.equal(state.wasteLogs[0].productCostImpact, 820);
  assert.match(harness.el('toast').textContent, /3 satış\/çıkış kaydı.*70,00 azaldı/);
  const metrics = HasatLogic.calculateSalesFinancials(state.orders, [], state.wasteLogs);
  assert.equal(metrics.netProfit, 3450 - 2050 - 820);
});

test('satışı yapılmış partide toplam nakliye kiloya göre bölünür; geri alınca maliyetler ilk haline döner', () => {
  const harness = createHarness(SOLD_PARTY());
  const edit = values => { harness.setPromptResponses([...values, '0']); harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: 'ship_x' } } }); };
  edit(['weight', '3400', '0', '0', '85500', '15600', '300', '40', '2026-10-23']);
  let state = harness.getState();
  assert.deepEqual(state.procurements.map(p => p.shipCost), [3000, 400]);
  assert.equal(state.stock.find(s => s.id === 'so1').cost, 295);
  assert.equal(state.orders[0].stockMovements[0].cost, 400);
  edit(['each', '1500', '1000', '0', '0', '85500', '15600', '300', '40', '2026-10-23']);
  assert.equal(harness.getState().orders[0].stockMovements[0].cost, 415);
  edit(['each', '1500', '400', '0', '0', '85500', '15600', '300', '40', '2026-10-23']);
  state = harness.getState();
  assert.equal(state.orders[0].stockMovements[0].cost, 400);
  assert.equal(state.wasteLogs[0].costImpact, 800);
  assert.equal(state.stock.find(s => s.id === 'so1').cost, 290);
});

test('stok partisi bulunamayan üründe nakliye düzeltmesi hiçbir kaydı değiştirmez', () => {
  const seed = SOLD_PARTY();
  delete seed.procurements[1].stockBatchId;
  seed.stock.pop();
  const harness = createHarness(seed);
  const before = harness.getState();
  harness.setPromptResponses(['each', '1700', '800', '0', '0', '85500', '15600', '300', '40', '2026-10-23', '0']);
  harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: 'ship_x' } } });
  assert.deepEqual(harness.getState().procurements, before.procurements);
  assert.deepEqual(harness.getState().stock, before.stock);
  assert.match(harness.el('toast').textContent, /bağlantısı bulunamadığı/);
});

test('satışı yapılmış partide ambalaj düzeltilince maliyetler güncellenir, nakliye payları değişmez', () => {
  const seed = SOLD_PARTY();
  seed.procurements.forEach(p => { delete p.shipmentFreightManual; });
  const harness = createHarness(seed);
  harness.setPromptResponses(['weight', '1900', '0', '200', '85500', '15600', '300', '40', '2026-10-23', '0']);
  harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: 'ship_x' } } });
  const state = harness.getState(), of = id => state.procurements.find(p => p.id === id);
  assert.equal(of('o2').pkgCost, 200, harness.el('toast').textContent);
  assert.deepEqual([of('o1').shipCost, of('o2').shipCost, of('o1').pkgCost], [1500, 400, 0]);
  assert.equal(state.stock.find(s => s.id === 'so2').cost, 405);
  assert.equal(state.stock.find(s => s.id === 'so2').qty, 30);
  assert.equal(state.stock.find(s => s.id === 'so1').cost, 290);
  assert.equal(state.orders[0].stockMovements[0].cost, 405);
  assert.equal(state.orders[0].saleTotal, 3450);
  assert.equal(state.consignments[0].stockMovements[0].cost, 405);
  assert.equal(state.wasteLogs[0].costImpact, 810);
});

test('nakliye ve ambalaj birlikte düzeltilebilir; negatif ambalaj hiçbir kaydı değiştirmez', () => {
  const harness = createHarness(SOLD_PARTY());
  const edit = values => { harness.setPromptResponses([...values, '0']); harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: 'ship_x' } } }); };
  edit(['each', '1500', '800', '300', '200', '85500', '15600', '300', '40', '2026-10-23']);
  let state = harness.getState();
  assert.deepEqual(state.stock.map(s => s.cost), [291, 415]);
  assert.equal(state.orders[0].stockMovements[0].cost, 415);
  edit(['each', '1500', '800', '300', '-5']);
  assert.deepEqual(harness.getState().procurements, state.procurements);
  assert.match(harness.el('toast').textContent, /Ambalaj sıfır/);
});

const editPartyCosts = (harness, goods, qty = ['300', '40'], dates = ['2026-10-23']) => { harness.setPromptResponses(['each', '1500', '400', '0', '0', ...goods, ...qty, ...dates, '0']); harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: 'ship_x' } } }); };

test('satışı yapılmış partide alış bedeli düzeltilince maliyetler ve üretici borcu güncellenir', () => {
  const harness = createHarness(SOLD_PARTY());
  editPartyCosts(harness, ['85500', '16000']);
  let state = harness.getState();
  assert.equal(state.procurements.find(p => p.id === 'o2').goodsCost, 16000, harness.el('toast').textContent);
  assert.equal(state.stock.find(s => s.id === 'so2').cost, 410);
  assert.equal(state.stock.find(s => s.id === 'so2').qty, 30);
  assert.equal(state.stock.find(s => s.id === 'so1').cost, 290);
  assert.equal(state.orders[0].stockMovements[0].cost, 410);
  assert.equal(state.orders[0].saleTotal, 3450);
  assert.equal(state.consignments[0].stockMovements[0].cost, 410);
  assert.equal(state.wasteLogs[0].costImpact, 820);
  assert.match(harness.el('toast').textContent, /net kâr .*70,00 azaldı.*Üretici borcu .*400,00 arttı/);
  editPartyCosts(harness, ['85500', '15600']);
  state = harness.getState();
  assert.equal(state.orders[0].stockMovements[0].cost, 400);
  assert.equal(state.wasteLogs[0].costImpact, 800);
});

test('alış bedeli ödenen ve mahsup edilen tutarın altına indirilemez, sıfırlanamaz', () => {
  const seed = SOLD_PARTY();
  seed.procurements[1].supplierPaidAmount = 15600;
  const harness = createHarness(seed), before = harness.getState();
  editPartyCosts(harness, ['85500', '15000']);
  assert.match(harness.el('toast').textContent, /15\.600,00 ödeme kayıtlı/);
  for (const bad of ['0', '', '-4']) { editPartyCosts(harness, ['85500', bad]); assert.match(harness.el('toast').textContent, /sıfırdan büyük/); }
  assert.deepEqual(harness.getState().procurements, before.procurements);
  assert.deepEqual(harness.getState().stock, before.stock);
  assert.deepEqual(harness.getState().orders, before.orders);
});

test('bedeli girilmeden satılmış ürünün maliyeti alış bedeli girilince tamamlanır', () => {
  const seed = SOLD_PARTY();
  Object.assign(seed.procurements[1], { goodsCost: 0, shipCost: 0 });
  seed.stock[1].cost = 0;
  seed.orders[0].stockMovements[0].cost = 0;
  seed.consignments = []; seed.wasteLogs = [];
  const harness = createHarness(seed);
  editPartyCosts(harness, ['85500', '15600']);
  const state = harness.getState();
  assert.equal(state.orders[0].stockMovements[0].cost, 400, harness.el('toast').textContent);
  assert.equal(state.stock.find(s => s.id === 'so2').cost, 400);
});

test('satışı yapılmış partide miktar düzeltilince kalan stok ve satış maliyetleri güncellenir', () => {
  const harness = createHarness(SOLD_PARTY());
  editPartyCosts(harness, ['85500', '15600'], ['300', '32']);
  let state = harness.getState();
  const walnut = () => state.procurements.find(p => p.id === 'o2'), stock = () => state.stock.find(s => s.id === 'so2');
  assert.equal(walnut().qty, 32, harness.el('toast').textContent);
  assert.equal(walnut().stockQtyAdded, 32);
  assert.deepEqual([stock().qty, stock().cost], [22, 500]);
  assert.equal(state.stock.find(s => s.id === 'so1').qty, 300);
  assert.equal(state.orders[0].stockMovements[0].cost, 500);
  assert.equal(state.orders[0].stockMovements[0].qty, 5);
  assert.equal(state.consignments[0].stockMovements[0].cost, 500);
  assert.equal(state.wasteLogs[0].costImpact, 1000);
  editPartyCosts(harness, ['85500', '15600'], ['300', '40']);
  state = harness.getState();
  assert.deepEqual([stock().qty, stock().cost, state.orders[0].stockMovements[0].cost, state.wasteLogs[0].costImpact], [30, 400, 400, 800]);
});

test('miktar satılanın altına inemez, geçersiz miktar hiçbir kaydı değiştirmez; tamamı satılmış miktara inebilir', () => {
  const harness = createHarness(SOLD_PARTY()), before = harness.getState();
  editPartyCosts(harness, ['85500', '15600'], ['290', '9']);
  assert.match(harness.el('toast').textContent, /10 kg satılmış/);
  for (const bad of ['0', '', '-3']) { editPartyCosts(harness, ['85500', '15600'], ['300', bad]); assert.match(harness.el('toast').textContent, /sıfırdan büyük/); }
  for (const key of ['procurements', 'stock', 'orders', 'consignments', 'wasteLogs']) assert.deepEqual(harness.getState()[key], before[key]);
  editPartyCosts(harness, ['85500', '15600'], ['300', '10']);
  assert.equal(harness.getState().stock.find(s => s.id === 'so2').qty, 0);
});

test('ortak nakliyeli satışlı partide miktar değişince nakliye payları yeni kiloya göre bölünür', () => {
  const seed = SOLD_PARTY();
  seed.procurements.forEach(p => { delete p.shipmentFreightManual; });
  const harness = createHarness(seed);
  harness.setPromptResponses(['weight', '1900', '0', '0', '85500', '15600', '300', '80', '2026-10-23', '0']);
  harness.el('procTableBody').handlers.click({ target: { dataset: { editShipment: 'ship_x' } } });
  const state = harness.getState();
  assert.deepEqual(state.procurements.map(p => p.shipCost), [1500, 400], harness.el('toast').textContent);
  assert.equal(state.stock.find(s => s.id === 'so2').qty, 70);
  assert.equal(state.stock.find(s => s.id === 'so2').cost, 200);
  assert.equal(state.orders[0].stockMovements[0].cost, 200);
});

test('satışı yapılmış partide tedarik tarihi düzeltilir; tutar, miktar ve geçmiş çıkışlar değişmez', () => {
  const seed = SOLD_PARTY();
  seed.procurements[1].batchName = 'Kaman · 2026-10-23';
  Object.assign(seed.stock[1], { batchName: 'Kaman · 2026-10-23', name: 'CVZ01 · Kaman · 2026-10-23', procurementDate: '2026-10-23', createdAt: '2026-10-23' });
  seed.procurements.push({ id: 'n', product: 'Ceviz', qty: 10, goodsCost: 5000, supplierPaidAmount: 5000, procurementDate: '2026-10-28', batchCode: 'CVZ02', stockBatchId: 'sn', stockQtyAdded: 10 });
  seed.stock.push({ id: 'sn', procurementId: 'n', category: 'Ceviz', name: 'CVZ02', batchCode: 'CVZ02', qty: 10, cost: 500, procurementDate: '2026-10-28' });
  const harness = createHarness(seed), before = harness.getState();
  assert.deepEqual(partyNumbers(harness), ['2:28.10.2026', '1:23.10.2026']);
  editPartyCosts(harness, ['85500', '15600'], ['300', '40'], ['2026-11-02']);
  const state = harness.getState(), stock = state.stock.find(s => s.id === 'so2');
  assert.deepEqual(state.procurements.map(p => p.procurementDate), ['2026-11-02', '2026-11-02', '2026-10-28'], harness.el('toast').textContent);
  assert.deepEqual([stock.procurementDate, stock.name, stock.qty, stock.cost], ['2026-11-02', 'CVZ01 · Kaman · 2026-11-02', 30, 400]);
  assert.equal(state.procurements[1].batchCode, 'CVZ01');
  const move = state.orders[0].stockMovements[0];
  assert.deepEqual([move.stockId, move.qty, move.cost, move.procurementDate], ['so2', 5, 400, '2026-11-02']);
  assert.equal(state.wasteLogs[0].costImpact, before.wasteLogs[0].costImpact);
  assert.deepEqual(partyNumbers(harness), ['2:02.11.2026', '1:28.10.2026']);
  assert.match(harness.el('toast').textContent, /tarihi düzeltildi.*1 satış\/çıkış kaydı yeni tedarik tarihinden önce/);
  // Yeni sıra sonraki çıkışlarda geçerlidir: artık daha eski olan CVZ02 önce tükenir.
  const log = [];
  HasatLogic.applyFifoStockDelta(structuredClone(state.stock), 'Ceviz', 1, -1, log);
  assert.equal(log[0].stockId, 'sn');
});

test('geçersiz veya ileri tarihli tedarik tarihi hiçbir kaydı değiştirmez', () => {
  const harness = createHarness(SOLD_PARTY()), before = harness.getState();
  for (const bad of ['', '2026-02-30', 'dün', '2999-01-01']) {
    editPartyCosts(harness, ['85500', '15600'], ['300', '40'], [bad]);
    assert.match(harness.el('toast').textContent, /Geçerli bir tedarik|bugünden ileri/);
  }
  for (const key of ['procurements', 'stock', 'orders']) assert.deepEqual(harness.getState()[key], before[key]);
});

test('farklı tarihli ürünler içeren partide tarihler ürün ürün düzeltilir', () => {
  const seed = SOLD_PARTY();
  seed.procurements[1].procurementDate = '2026-10-25';
  const harness = createHarness(seed);
  editPartyCosts(harness, ['85500', '15600'], ['300', '40'], ['2026-10-23', '2026-10-24']);
  assert.deepEqual(harness.getState().procurements.map(p => p.procurementDate), ['2026-10-23', '2026-10-24'], harness.el('toast').textContent);
});

test('birleştirme reddedilirse iki ayrı sipariş kalır; önceki sipariş, tarihi ve tahsilatı değişmez', () => {
  const harness = createHarness({
    stock: [{ id: 'oil-batch', name: 'Yağ partisi', category: 'Zeytinyağı', qty: 50, cost: 200 }],
    pkgStock: { '5L Teneke': 20 }, orders: [], procurements: [], customers: []
  }, new Date('2026-12-16T09:00:00Z'), { confirm: false });
  const save = (day, payment) => {
    harness.el('orderCustomer').value = 'Ayşe'; harness.el('orderDate').value = day; harness.el('orderPayment').value = payment;
    harness.el('orderForm').handlers.submit({ preventDefault() {} });
  };
  save('2026-12-14', 'Ödendi');
  assert.equal(harness.confirmMessages.length, 0);
  const first = harness.getState().orders[0];
  save('2026-12-15', 'Ödenmedi');
  assert.equal(harness.confirmMessages.length, 1);
  for (const part of [/Ayşe/, /bir gün önce/, /14\.12\.2026/, /₺/]) assert.match(harness.confirmMessages[0], part);
  save('2026-12-15', 'Ödenmedi');
  assert.match(harness.confirmMessages[1], /aynı gün/);
  const state = harness.getState();
  assert.equal(state.orders.length, 3);
  assert.deepEqual(state.orders.find(o => o.id === first.id), first);
  assert.deepEqual(state.orders.map(o => o.orderDate).sort(), ['2026-12-14', '2026-12-15', '2026-12-15']);
  assert.equal(state.stock[0].qty, 36.35);
});

test('kart ayrıntı penceresi metin satırlarını ayırır, stok toplamı dökümle ve kartla aynıdır', () => {
  // İşlev kendi kapanışına kadar alınır; dosyadaki komşusu değişse de test aynı kodu dener.
  const part = name => html.match(new RegExp('    function ' + name + '\\([\\s\\S]*?\\n    \\}\\n'))[0];
  const source = ['fmtTRY', 'fmtNum', 'fmtPct', 'fmtDate', 'detailRow', 'dashboardDetailRows'].map(part).join('');
  const build = state => new Function('state', 'HasatLogic', source + 'return { detailRow, dashboardDetailRows, fmtTRY };')(state, HasatLogic);
  const state = {
    stock: [{ id: 'a', name: 'ZY01', category: 'Zeytinyağı', qty: 10, cost: 200 }, { id: 'b', name: 'ZY02', category: 'Zeytinyağı', qty: 5, cost: 210.5 }, { id: 'c', name: 'ESKİ', category: 'Ceviz', qty: 0, cost: 400 }],
    pkgStock: { 'Teneke': 4, 'Şişe': 7, 'Kutu': 0 }, pkgCosts: { 'Teneke': 145 }, orders: [], minStockThreshold: 0, pkgAlertThreshold: 5, tasks: []
  };
  const { detailRow, dashboardDetailRows, fmtTRY } = build(state);
  assert.deepEqual(detailRow('Ciro: ₺500,00'), { label: 'Ciro', value: '₺500,00' });
  assert.deepEqual(detailRow('Ürünler:'), { section: 'Ürünler' });
  assert.deepEqual(detailRow('2026-12-10 · Ayşe · ₺500,00'), { label: 'Ayşe', sub: '10.12.2026', value: '₺500,00' });
  assert.deepEqual(detailRow('2026-12-10 · ₺500,00 · kâr ₺90,00'), { label: '10.12.2026', sub: 'kâr ₺90,00', value: '₺500,00' });
  assert.deepEqual(detailRow('ZY01 · 10 kg × ₺2,00 = ₺20,00'), { label: 'ZY01', sub: '10 kg × ₺2,00', value: '₺20,00' });
  assert.deepEqual(detailRow('• 10.12.2026 · Satış · Ayşe · 5 kg'), { label: 'Satış', sub: '10.12.2026 · Ayşe', value: '5 kg' });
  assert.deepEqual(detailRow('1. [KRİTİK] Tutar · eksik: kayıt'), { text: '1. [KRİTİK] Tutar · eksik: kayıt' });
  const rows = dashboardDetailRows('stockValue');
  assert.equal(rows[0].hero, fmtTRY(2000 + 1052.5 + 580));
  const oil = rows.find(row => row.label === 'Zeytinyağı'), packages = rows.find(row => row.label === 'Ambalaj stoğu');
  assert.equal(oil.value, fmtTRY(3052.5));
  assert.equal(oil.items.length, 2);
  assert.equal(packages.value, fmtTRY(580));
  assert.match(packages.items.find(item => item.label === 'Şişe').sub, /maliyeti girilmemiş/);
  assert.ok(!rows.some(row => row.label === 'Ceviz'), 'stoğu biten parti listeyi uzatmaz');
  const low = dashboardDetailRows('lowStock');
  assert.equal(low[0].hero, '2', 'hiç kullanılmamış ve stokta olmayan Kutu uyarı değildir');
  assert.equal(low.find(row => row.value === 'Bitti').label, 'Ceviz');
  const profit = dashboardDetailRows('netProfit');
  assert.equal(profit.at(-1).label, 'Net kâr');
  assert.equal(profit.at(-1).value, profit[0].hero);
});

test('incirde poşet cevizdeki gibi sayılır: 5 kg için bir poşet, maliyet ve stok ambalaj listesinden', () => {
  const seed = () => ({
    stock: [{ id: 'fig', name: 'İncir', category: 'Kuru İncir A3', productId: 'prd_fig_a3', qty: 40, cost: 500 }],
    pkgStock: { Poşet: 20 }, pkgCosts: { Poşet: 9 }, orders: [], procurements: [], consignments: [], wasteLogs: []
  });
  for (const [kg, bags] of [['1.5', 1], ['5', 1], ['5.5', 2], ['12', 3]]) {
    const harness = createHarness(seed()), lines = harness.el('orderLinesContainer').handlers;
    lines.change({ target: { value: 'Kuru İncir A3', dataset: { lineIdx: '0', lineField: 'product' } } });
    assert.match(harness.el('orderLinesContainer').innerHTML, /<option value="Poşet"/);
    lines.change({ target: { value: 'Poşet', dataset: { lineIdx: '0', lineField: 'pkg' } } });
    lines.input({ target: { value: kg, dataset: { lineIdx: '0', lineField: 'qty' } } });
    harness.el('orderCustomer').value = 'Deneme';
    harness.el('orderDelivery').value = 'Teslim Edildi';
    harness.el('orderForm').handlers.submit({ preventDefault() {} });
    const state = harness.getState();
    assert.equal(state.orders[0].pkgCount, bags, kg + ' kg');
    assert.equal(state.orders[0].pkgCost, bags * 9);
    assert.equal(state.pkgStock.Poşet, 20 - bags);
    assert.equal(state.stock[0].qty, 40 - Number(kg));
  }

  const gift = createHarness(seed());
  gift.el('wasteType').value = 'Hediye';
  gift.el('wasteProduct').value = 'Kuru İncir A3';
  gift.el('wasteProduct').handlers.change();
  gift.el('wastePackage').value = 'Poşet';
  gift.el('wastePackage').handlers.change();
  assert.equal(gift.el('wasteQty').readOnly, false);
  gift.el('wasteName').value = 'Ahmet';
  gift.el('wasteQty').value = '6';
  gift.el('wasteQty').handlers.input();
  assert.equal(gift.el('wastePackageCount').value, '2');
  gift.el('wasteForm').handlers.submit({ preventDefault() {} });
  assert.equal(gift.getState().wasteLogs[0].costImpact, 3018);
  assert.equal(gift.getState().pkgStock.Poşet, 18);

  const dealer = createHarness(seed());
  dealer.el('consPartner').value = 'Bayi';
  dealer.el('consProduct').value = 'Kuru İncir A3';
  dealer.el('consPackage').value = 'Poşet';
  dealer.el('consPackage').handlers.change();
  assert.equal(dealer.el('consQty').readOnly, false);
  dealer.el('consQty').value = '7';
  dealer.el('consQty').handlers.input();
  assert.equal(dealer.el('consPackageCount').value, '2');
  dealer.el('consUnitPrice').value = '600';
  dealer.el('consPaymentTerm').value = 'Peşin';
  dealer.el('consPayment').value = 'Ödenmedi';
  dealer.el('consDate').value = '2026-12-14';
  dealer.el('consForm').handlers.submit({ preventDefault() {}, target: dealer.el('consForm') });
  let sent = dealer.getState().consignments[0];
  assert.deepEqual([sent.sentQty, sent.packageCount, dealer.getState().pkgStock.Poşet], [7, 2, 18]);
  // Düzeltme: Poşet, miktar 4 kg → tek poşet; biri stoğa döner.
  dealer.setPromptResponses(['Bayi', '2026-12-14', '4', '4', '0', '600', '1', '1']);
  dealer.el('consList').handlers.click({ target: { closest: s => s === '[data-cons-edit]' ? { dataset: { consEdit: sent.id } } : null } });
  sent = dealer.getState().consignments[0];
  assert.deepEqual([sent.sentQty, sent.packageCount, dealer.getState().pkgStock.Poşet, dealer.getState().stock[0].qty], [4, 1, 19, 36]);
});

test('kendi ambalaj listesi olan incire poşet bir kez eklenir, kaldırılınca geri gelmez', () => {
  const own = [{ id: 'prd_fig_a3', name: 'Kuru İncir A3', family: 'fig', purchaseUnit: 'kg', saleUnit: 'kg', stockUnit: 'kg', price: 620, packages: [{ id: 'k1', name: '1 kg Sızdırmaz Kap', capacity: 1, unit: 'kg', cost: 34 }] }];
  const names = extra => {
    const harness = createHarness({ stock: [], orders: [], procurements: [], productCatalog: own, ...extra });
    harness.el('orderLinesContainer').handlers.change({ target: { value: 'Kuru İncir A3', dataset: { lineIdx: '0', lineField: 'product' } } });
    return harness.el('orderLinesContainer').innerHTML;
  };
  assert.match(names({}), /<option value="Poşet"/);
  assert.doesNotMatch(names({ figBagPackageAdded: true }), /<option value="Poşet"/);
});

// Ambalaj alımı formunu doldurur; tarih, nakliye ve parti adı isteğe bağlıdır.
function typePackageLines(harness, rows, start = 0) {
  rows.forEach((row, index) => Object.entries(row).forEach(([key, value]) =>
    harness.el('costPackageLines').handlers.input({ target: { value: String(value), dataset: { pkgLine: String(start + index), pkgField: key } } })));
}
function buyPackages(harness, rows, { date = '2026-12-01', ship = '', title = '' } = {}) {
  rows.slice(1).forEach(() => harness.el('addPackageLine').handlers.click());
  typePackageLines(harness, rows);
  harness.el('costPackageDate').value = date;
  harness.el('costPackageShip').value = ship;
  harness.el('costPackageTitle').value = title;
  harness.el('costPackageForm').handlers.submit({ preventDefault() {} });
}

// Ambalaj düzeltme: 100 adet × 10 TL stok üstüne 100 adet × 20 TL alım → ortalama 15 TL; 50 L satışta 10 teneke.
function packageHarness({ legacy = false, extra = {}, ship = '' } = {}) {
  const state = {
    stock: [{ id: 'oil', name: 'Yağ', category: 'Zeytinyağı', qty: 500, cost: 200 }], customers: [], procurements: [], orders: [], wasteLogs: [],
    pkgStock: { '5L Teneke': 100 }, pkgCosts: { '5L Teneke': 10 }, ...extra
  };
  let harness = createHarness(state);
  buyPackages(harness, [{ name: '5L Teneke', qty: 100, unitPrice: 20 }], { ship });
  harness.el('orderLinesContainer').handlers.change({ target: { value: '5L Teneke', dataset: { lineIdx: '0', lineField: 'pkg' } } });
  harness.el('orderLinesContainer').handlers.input({ target: { value: '50', dataset: { lineIdx: '0', lineField: 'qty' } } });
  harness.el('orderCustomer').value = 'Deneme';
  harness.el('orderDelivery').value = 'Teslim Edildi';
  harness.el('orderDate').value = '2026-12-05';
  harness.el('orderDeliveryDate').value = '2026-12-05';
  harness.el('orderForm').handlers.submit({ preventDefault() {} });
  if (legacy) {
    const saved = harness.getState();
    saved.packagingPurchases.forEach(row => { delete row.beforeQty; delete row.beforeCost; });
    harness = createHarness(saved);
  }
  const id = harness.getState().packagingPurchases[0].id;
  const click = (host, dataset) => harness.el(host).handlers.click({ target: { closest: () => ({ dataset }) } });
  return {
    harness, id,
    edit(answers) { harness.setPromptResponses(answers); click('costPackageHistory', { editPackageBuy: id }); return harness.getState(); },
    remove(answers) { harness.setPromptResponses(answers); click('costPackageHistory', { delPackageBuy: id }); return harness.getState(); },
    card(name, answers) { harness.setPromptResponses(answers); click('pkgCostGrid', { editPackage: name }); return harness.getState(); },
    slot: name => String(Object.keys(harness.getState().pkgCosts).indexOf(name) + 1)
  };
}

test('ambalaj alımı düzeltilince stok, ortalama maliyet ve seçilirse sipariş maliyeti birlikte değişir', () => {
  for (const legacy of [false, true]) {
    const app = packageHarness({ legacy });
    let state = app.harness.getState();
    assert.deepEqual([state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke'], state.orders[0].pkgCost], [190, 15, 150]);
    state = app.edit([app.slot('5L Teneke'), '2026-12-01', '100', '12', '0', '1']);
    assert.deepEqual([state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke'], state.orders[0].pkgCost, state.orders[0].lines[0].pkgCostSnapshot], [190, 11, 110, 110]);
    assert.equal(state.packagingPurchases[0].total, 1200);
    // Adet de düzelir; siparişe yansıtma istenmezse sipariş aynı kalır.
    state = app.edit([app.slot('5L Teneke'), '2026-12-02', '300', '20', '0', '2']);
    assert.deepEqual([state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke'], state.orders[0].pkgCost, state.packagingPurchases[0].date], [390, 17.5, 110, '2026-12-02']);
  }
});

test('ambalaj nakliyesi birim maliyete girer; sonradan eklenir, taşınır ve silinince tümüyle geri çıkar', () => {
  const app = packageHarness({ ship: '500' }), slot = app.slot('5L Teneke');
  let state = app.harness.getState();
  assert.deepEqual([state.packagingPurchases[0].shipCost, state.packagingPurchases[0].total, state.pkgCosts['5L Teneke'], state.orders[0].pkgCost], [500, 2500, 17.5, 175]);
  assert.match(app.harness.el('costPackageHistory').innerHTML, /100 adet × ₺20,00 \+ ₺500,00 nakliye = ₺2\.500,00 · adedi ₺25,00/);
  state = app.edit([slot, '2026-12-01', '100', '20', '', '1']);
  assert.deepEqual([state.packagingPurchases[0].total, state.pkgCosts['5L Teneke'], state.orders[0].pkgCost], [2000, 15, 150]);
  state = app.edit([slot, '2026-12-01', '100', '20', '300,50', '1']);
  assert.deepEqual([state.packagingPurchases[0].shipCost, state.packagingPurchases[0].total, state.pkgCosts['5L Teneke'], state.orders[0].pkgCost], [300.5, 2300.5, 16.5025, 165.03]);
  assert.deepEqual(app.edit([slot, '2026-12-01', '100', '20', '-5', '1']), state);
  state = app.remove(['1']);
  assert.deepEqual([state.packagingPurchases.length, state.pkgCosts['5L Teneke'], state.orders[0].pkgCost], [0, 10, 100]);

  const moving = packageHarness({ ship: '500', extra: { pkgStock: { '5L Teneke': 100, '3L Teneke': 0 }, pkgCosts: { '5L Teneke': 10, '3L Teneke': 9 } } });
  state = moving.edit([moving.slot('3L Teneke'), '2026-12-01', '100', '20', '500', '1']);
  assert.deepEqual([state.pkgCosts['5L Teneke'], state.pkgCosts['3L Teneke'], state.packagingPurchases[0].total], [10, 25, 2500]);

  // Sonraki alım da nakliyesiyle yeniden yürütülür.
  const Logic = HasatLogic, buys = [{ id: 'a', date: '2026-12-01', qty: 100, unitPrice: 20, shipCost: 500, beforeQty: 100, beforeCost: 10 }, { id: 'b', date: '2026-12-02', qty: 200, unitPrice: 12, shipCost: 100, beforeQty: 200, beforeCost: 17.5 }];
  assert.equal(Logic.averagePackageCost(200, 17.5, 200, Logic.packagePurchaseUnitCost(buys[1])), 15);
  assert.equal(Logic.revisePackagePurchase({ purchases: buys, id: 'a', next: { ...buys[0], shipCost: 0 }, stock: 400, cost: 15 }).cost, 13.75);
});

test('ambalaj kendi bölümündedir: alım, stok ve geçmiş birlikte; kartta serbest sayı kutusu yok', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const panel = id => page.slice(page.indexOf('id="panel-' + id + '"'), page.indexOf('</section>', page.indexOf('id="panel-' + id + '"')));
  for (const id of ['pkgCostGrid', 'costPackageForm', 'costPackageShip', 'costPackageHistory', 'pkgAddForm', 'returnableContainerPanel', 'alertPkgMin']) assert.ok(panel('packaging').includes('id="' + id + '"'), id);
  assert.doesNotMatch(panel('procurement'), /costPackage/);
  assert.doesNotMatch(panel('stock'), /alertPkgMin|pkgCostGrid/);
  const app = packageHarness();
  assert.doesNotMatch(app.harness.el('pkgCostGrid').innerHTML, /<input/);
  app.harness.el('pkgCostGrid').handlers.click({ target: { closest: () => ({ dataset: { buyPackage: '5L Teneke' } }) } });
  assert.match(app.harness.el('costPackageLines').innerHTML, /<option value="5L Teneke" selected>/);
  assert.equal(app.harness.el('pkgBuyFold').open, true);
});

// Ambalaj partisi: 5L Teneke 10 TL × 100, 3L Teneke 8 TL × 50 stok üstüne alım yapılır.
function partyHarness(extra = {}) {
  const harness = createHarness({ stock: [], customers: [], procurements: [], orders: [], wasteLogs: [],
    pkgStock: { '5L Teneke': 100, '3L Teneke': 50 }, pkgCosts: { '5L Teneke': 10, '3L Teneke': 8 }, ...extra });
  const click = dataset => harness.el('costPackageHistory').handlers.click({ target: { closest: () => ({ dataset }) } });
  return {
    harness, click, state: () => harness.getState(), toast: () => harness.el('toast').textContent,
    pick(keys) { click({ pickStart: '1' }); keys.forEach(key => harness.el('costPackageHistory').handlers.change({ target: { checked: true, dataset: { pickPackage: key } } })); click({ pickGo: '1' }); },
    drop(index, mode) { harness.el('costPackageLines').handlers.click({ target: { dataset: { pkgRemove: String(index), pkgMode: mode } } }); },
    submit() { harness.el('costPackageForm').handlers.submit({ preventDefault() {} }); return harness.getState(); }
  };
}

test('ambalaj partisi: toplam nakliye tutara göre kuruşu kuruşuna dağıtılır ve her ambalajın maliyetine girer', () => {
  const rows = HasatLogic.packageBatchRows([{ qty: 3, unitPrice: 1 }, { qty: 3, unitPrice: 1 }, { qty: 3, unitPrice: 1 }], 100);
  assert.equal(rows.reduce((sum, row) => sum + Math.round(row.shipCost * 100), 0), 10000);
  assert.deepEqual(rows.map(row => row.total), [36.34, 36.33, 36.33]);

  const app = partyHarness();
  // İkinci satırda birim fiyat yerine tutar, adetten önce yazılır.
  buyPackages(app.harness, [{ name: '5L Teneke', qty: 100, unitPrice: 30 }, { name: '3L Teneke', amount: 1000, qty: 5 }], { ship: '400', title: 'Aralık' });
  let state = app.state();
  assert.equal(state.packagingPurchases.length, 2, app.toast());
  assert.deepEqual(state.packagingPurchases.map(row => [row.unitPrice, row.shipCost, row.total, row.shipmentName]), [[30, 300, 3300, 'Aralık'], [200, 100, 1100, 'Aralık']]);
  assert.equal(new Set(state.packagingPurchases.map(row => row.shipmentId)).size, 1);
  assert.equal(new Set(state.packagingPurchases.map(row => row.id)).size, 2);
  assert.deepEqual([state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke'], state.pkgStock['3L Teneke'], state.pkgCosts['3L Teneke']], [200, 21.5, 55, 27.2727]);
  assert.match(app.harness.el('costPackageHistory').innerHTML, /Aralık<\/p>.*2 ambalaj · ₺4\.000,00 \+ ₺400,00 nakliye = ₺4\.400,00/);
  // Eksik satırda hiçbir kayıt oluşmaz.
  buyPackages(app.harness, [{ name: '5L Teneke', qty: 10, unitPrice: 5 }, { name: '3L Teneke', qty: 2.5, unitPrice: 5 }]);
  assert.deepEqual(app.state(), state);
  assert.match(app.toast(), /tam sayı/);
});

test('eski ambalaj alımları seçilip bir partide toplanır; nakliye dağıtılır, siparişe yansır, parti düzeltilir ve dağıtılır', () => {
  for (const legacy of [false, true]) {
    const old = [{ id: 'pkg_1700000000000', name: '5L Teneke', date: '2026-11-01', qty: 100, unitPrice: 30, total: 3000, beforeQty: 100, beforeCost: 10 },
      { id: 'pkg_1700000000001', name: '3L Teneke', date: '2026-11-03', qty: 50, unitPrice: 20, total: 1000, beforeQty: 50, beforeCost: 8 }];
    if (legacy) old.forEach(row => { delete row.beforeQty; delete row.beforeCost; });
    const app = partyHarness({ pkgStock: { '5L Teneke': 190, '3L Teneke': 100 }, pkgCosts: { '5L Teneke': 20, '3L Teneke': 14 }, packagingPurchases: old,
      orders: [{ id: 'o1', customer: 'Deneme', delivery: 'Teslim Edildi', stockDeducted: true, orderDate: '2026-11-10', deliveryDate: '2026-11-10', saleTotal: 100, pkgCost: 200, lines: [{ product: 'Zeytinyağı', productId: 'prd_oil', qty: 50, qtyUnit: 'L', pkg: '5L Teneke', pkgCount: 10, pkgCostSnapshot: 200 }] }] });
    app.pick(old.map(row => row.id));
    assert.equal(app.harness.el('costPackageDate').value, '', 'tarihler farklıysa boş gelir');
    app.harness.el('costPackageShip').value = '400';
    let state = app.submit();
    assert.deepEqual(state.packagingPurchases.map(row => [row.date, row.shipCost, row.total]), [['2026-11-01', 300, 3300], ['2026-11-03', 100, 1100]], app.toast());
    assert.equal(new Set(state.packagingPurchases.map(row => row.shipmentId)).size, 1);
    assert.deepEqual([state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke'], state.pkgCosts['3L Teneke'], state.orders[0].pkgCost], [190, 21.5, 15, 215]);
    const key = state.packagingPurchases[0].shipmentId;

    // Aynı partiye satır eklenir, biri ayrılır: ayrılan nakliyesiz tek alım olur, nakliye kalanlara dağılır.
    app.click({ editPackageParty: key });
    app.harness.el('addPackageLine').handlers.click();
    typePackageLines(app.harness, [{ name: '5L Teneke', qty: 100, unitPrice: 10 }], 2);
    app.drop(1, 'detach');
    app.harness.el('costPackageDate').value = '2026-11-01';
    state = app.submit();
    const three = state.packagingPurchases.find(row => row.name === '3L Teneke');
    assert.deepEqual([three.shipmentId, three.shipCost, state.pkgCosts['3L Teneke']], [undefined, 0, 14], app.toast());
    assert.deepEqual(state.packagingPurchases.filter(row => row.shipmentId === key).map(row => row.shipCost), [300, 100]);
    assert.equal(state.pkgStock['5L Teneke'], 290);

    const before = app.state();
    app.click({ splitPackageParty: key });
    state = app.state();
    assert.ok(state.packagingPurchases.every(row => !row.shipmentId));
    assert.deepEqual([state.pkgCosts, state.pkgStock, state.packagingPurchases.map(row => row.shipCost)], [before.pkgCosts, before.pkgStock, before.packagingPurchases.map(row => row.shipCost)]);
  }
});

test('alım kaydı olmayan eski ambalajlar listede çıkar; sonradan girilen alım stoğu artırmaz, maliyeti ve siparişi düzeltir', () => {
  const order = (id, day, pkg, pkgCount, cost) => ({ id, customer: 'Deneme ' + id, delivery: 'Teslim Edildi', stockDeducted: true, orderDate: day, deliveryDate: day, saleTotal: 100, pkgCost: cost,
    lines: [{ product: 'Zeytinyağı', productId: 'prd_oil', qty: 5 * pkgCount, qtyUnit: 'L', pkg, pkgCount, pkgCostSnapshot: cost }] });
  const app = partyHarness({ pkgStock: { '3L Teneke': 80, '5L Teneke': 60, '750 ml Cam Şişe': 100 }, pkgCosts: { '3L Teneke': 40, '5L Teneke': 50, '750 ml Cam Şişe': 10 },
    orders: [order('o1', '2026-10-05', '5L Teneke', 20, 1000), order('o2', '2026-09-01', '5L Teneke', 2, 100), order('o3', '2026-10-06', '5L Teneke', 20, 900)] });
  const start = app.state(), names = ['3L Teneke', '5L Teneke', '750 ml Cam Şişe'];
  app.click({ pickStart: '1' });
  for (const name of names) assert.ok(app.harness.el('costPackageHistory').innerHTML.includes('data-pick-package="kayitsiz:' + name + '"'), name);
  app.click({ pickCancel: '1' });
  app.pick(names.map(name => 'kayitsiz:' + name));
  // Tarih ve satırlar eksikken hiçbir şey yazılmaz; seçilen satır sessizce atlanmaz.
  assert.deepEqual(app.submit(), start);
  const order5 = app.harness.el('costPackageLines').innerHTML.match(/value="([^"]+)" selected/g).map(text => text.slice(7, -10));
  const rows = { '3L Teneke': { qty: 100, unitPrice: 40 }, '5L Teneke': { qty: 100, unitPrice: 50 }, '750 ml Cam Şişe': { qty: 100, unitPrice: 10 } };
  typePackageLines(app.harness, order5.map(name => rows[name]));
  app.harness.el('costPackageShip').value = '1000';
  assert.deepEqual(app.submit(), start);
  app.harness.el('costPackageDate').value = '2026-10-01';
  let state = app.submit();
  assert.equal(state.packagingPurchases.length, 3, app.toast());
  assert.deepEqual(state.pkgStock, start.pkgStock);
  assert.deepEqual([state.pkgCosts['3L Teneke'], state.pkgCosts['5L Teneke'], state.pkgCosts['750 ml Cam Şişe']], [44, 55, 11]);
  assert.deepEqual(state.orders.map(row => row.pkgCost).sort(), [100, 1100, 900].sort());
  assert.match(app.toast(), /1 sipariş güncellendi.*1 sipariş başka bir birim maliyetle/);
  const key = state.packagingPurchases[0].shipmentId;
  assert.ok(state.packagingPurchases.every(row => row.shipmentId === key));

  // Düzeltmede ve silmede de stok sayısı oynamaz; silinince eski maliyet geri gelir.
  app.click({ editPackageParty: key });
  app.harness.el('costPackageShip').value = '0';
  typePackageLines(app.harness, state.packagingPurchases.map(row => ({ qty: row.name === '5L Teneke' ? 50 : 100, unitPrice: row.name === '5L Teneke' ? 66 : row.unitPrice })));
  state = app.submit();
  assert.deepEqual(state.pkgStock, start.pkgStock);
  // 1 Ekim'den beri 60 + 40 = 100 teneke vardı: 50'si eski 50 TL, 50'si 66 TL.
  assert.deepEqual([state.pkgCosts['3L Teneke'], state.pkgCosts['5L Teneke']], [40, 58]);
  app.harness.setPromptResponses(['1']);
  app.click({ delPackageParty: key });
  state = app.state();
  assert.deepEqual([state.packagingPurchases.length, state.pkgStock, state.pkgCosts], [0, start.pkgStock, start.pkgCosts]);
  assert.deepEqual(state.orders.map(row => row.pkgCost), start.orders.map(row => row.pkgCost));
});

test('eski alım kayıtlı alımlarla aynı partiye girer, tarih sırasına oturur ve ambalajı değişince stok bozulmaz', () => {
  const later = { id: 'pkg_1700000000000', name: '5L Teneke', date: '2026-11-01', qty: 100, unitPrice: 70, total: 7000, beforeQty: 100, beforeCost: 50 };
  const app = partyHarness({ pkgStock: { '5L Teneke': 200, '3L Teneke': 50 }, pkgCosts: { '5L Teneke': 60, '3L Teneke': 40 }, packagingPurchases: [later] });
  buyPackages(app.harness, [{ name: '5L Teneke', qty: 100, unitPrice: 54 }], { date: '2026-10-01' });
  assert.equal(app.state().pkgStock['5L Teneke'], 300, 'işaret yoksa yeni alımdır');
  const past = partyHarness({ pkgStock: { '5L Teneke': 200, '3L Teneke': 50 }, pkgCosts: { '5L Teneke': 60, '3L Teneke': 40 }, packagingPurchases: [later] });
  past.harness.el('costPackageLines').handlers.input({ target: { checked: true, dataset: { pkgLine: '0', pkgField: 'past' } } });
  buyPackages(past.harness, [{ name: '5L Teneke', qty: 100, unitPrice: 54 }], { date: '2026-10-01', ship: '600' });
  let state = past.state();
  // Kasım alımından önceki 100 tenekenin maliyeti 50 → 60 olur; ortalama (60 + 70) / 2 = 65.
  assert.deepEqual([state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke'], state.packagingPurchases.map(row => row.date)], [200, 65, ['2026-10-01', '2026-11-01']], past.toast());
  const id = state.packagingPurchases[0].id;
  past.harness.setPromptResponses([String(Object.keys(state.pkgCosts).indexOf('3L Teneke') + 1), '2026-10-01', '50', '45', '0', '1']);
  past.click({ editPackageBuy: id });
  state = past.state();
  assert.deepEqual([state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke'], state.pkgStock['3L Teneke'], state.pkgCosts['3L Teneke'], state.packagingPurchases.length], [200, 60, 50, 45, 2], past.toast());
});

test('ambalaj partisi silinir, satırların ambalajı değişir; kullanılmış adet eksiye düşerse hiçbir şey yazılmaz', () => {
  const app = partyHarness(), rows = [{ name: '5L Teneke', qty: 100, unitPrice: 30 }, { name: '3L Teneke', qty: 50, unitPrice: 20 }];
  buyPackages(app.harness, rows, { ship: '400' });
  const key = app.state().packagingPurchases[0].shipmentId;
  // İki satırın ambalajı karışmış: yerleri değişir.
  app.click({ editPackageParty: key });
  typePackageLines(app.harness, [{ name: '3L Teneke' }, { name: '5L Teneke' }]);
  let state = app.submit();
  assert.deepEqual([state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke'], state.pkgStock['3L Teneke'], state.pkgCosts['3L Teneke']], [150, 14, 150, 24.6667], app.toast());
  assert.equal(state.packagingPurchases.length, 2);
  app.harness.setPromptResponses(['1']);
  app.click({ delPackageParty: key });
  state = app.state();
  assert.deepEqual([state.packagingPurchases.length, state.pkgStock['5L Teneke'], state.pkgCosts['5L Teneke'], state.pkgStock['3L Teneke'], state.pkgCosts['3L Teneke']], [0, 100, 10, 50, 8]);

  const used = partyHarness({ pkgStock: { '5L Teneke': 0, '3L Teneke': 0 } });
  buyPackages(used.harness, rows, { ship: '400' });
  const stock = used.harness.getState(), id = stock.packagingPurchases[0].shipmentId;
  stock.pkgStock['5L Teneke'] = 20;
  const later = partyHarness({ pkgStock: stock.pkgStock, pkgCosts: stock.pkgCosts, packagingPurchases: stock.packagingPurchases }), before = later.state();
  later.click({ editPackageParty: id });
  typePackageLines(later.harness, [{ qty: 50 }]);
  assert.deepEqual(later.submit(), before);
  assert.match(later.toast(), /5L Teneke.*30 adet eksiye/);
  // Form açık kalır; adet düzeltilince aynı düzeltme kaydedilir.
  typePackageLines(later.harness, [{ qty: 80 }]);
  assert.equal(later.submit().pkgStock['5L Teneke'], 0, later.toast());
});

test('ambalaj alımı silinir, başka ambalaja taşınır; kullanılmış adet ve elle yazılmış maliyet korunur', () => {
  const removed = packageHarness().remove(['1']);
  assert.deepEqual([removed.packagingPurchases.length, removed.pkgStock['5L Teneke'], removed.pkgCosts['5L Teneke'], removed.orders[0].pkgCost], [0, 90, 10, 100]);

  const moving = packageHarness({ extra: { pkgStock: { '5L Teneke': 100, '3L Teneke': 0 }, pkgCosts: { '5L Teneke': 10, '3L Teneke': 9 } } });
  const moved = moving.edit([moving.slot('3L Teneke'), '2026-12-01', '100', '20', '0', '1']);
  assert.deepEqual([moved.pkgStock['5L Teneke'], moved.pkgCosts['5L Teneke'], moved.pkgStock['3L Teneke'], moved.pkgCosts['3L Teneke'], moved.orders[0].pkgCost], [90, 10, 100, 20, 100]);

  const used = packageHarness({ extra: { pkgStock: { '5L Teneke': 0 } } }), before = used.harness.getState();
  assert.deepEqual(used.remove(['1']), before);
  assert.deepEqual(used.edit([used.slot('5L Teneke'), '2026-12-01', '9', '20', '0', '1']), before);
  assert.deepEqual(used.edit([used.slot('5L Teneke'), '2026-12-01', '2.5', '20', '0', '1']), before);
  assert.match(used.harness.el('toast').textContent, /tam sayı/);

  const manual = packageHarness();
  manual.card('5L Teneke', ['30', '190', '1']);
  const kept = manual.edit([manual.slot('5L Teneke'), '2026-12-01', '100', '12', '0', '1']);
  assert.equal(kept.pkgCosts['5L Teneke'], 30);
  assert.equal(kept.orders[0].pkgCost, 110);
});

test('ambalaj kartı: maliyet seçilen tarihten veya tüm siparişlere yansır, stok düzeltmesi iz bırakır', () => {
  const app = packageHarness();
  let state = app.card('5L Teneke', ['25', '150', '2', '2026-12-06']);
  assert.deepEqual([state.pkgCosts['5L Teneke'], state.pkgStock['5L Teneke'], state.orders[0].pkgCost], [25, 150, 150]);
  assert.equal(state.packageStockAdjustments.at(-1).delta, -40);
  state = app.card('5L Teneke', ['25', '150', '2', '2026-12-05']);
  assert.equal(state.orders[0].pkgCost, 250);
  state = app.card('5L Teneke', ['18,5', '150', '3']);
  assert.deepEqual([state.orders[0].pkgCost, state.orders[0].lines[0].pkgCostSnapshot], [185, 185]);
  assert.equal(HasatLogic.calculateSalesFinancials(state.orders).packageCost, 185);
  assert.deepEqual(app.card('5L Teneke', ['-1', '150', '3']), state);
});

test('sonradan eklenen ambalajın adı bağlı tüm kayıtlarda birlikte değişir, var olan ada çevrilemez', () => {
  const app = packageHarness({ extra: {
    pkgStock: { '5L Teneke': 100, 'Hediye Kutusu': 20 }, pkgCosts: { '5L Teneke': 10, 'Hediye Kutusu': 30 },
    productCatalog: [{ id: 'prd_fig_a3', name: 'Kuru İncir A3', family: 'fig', price: 620, packages: [{ id: 'k1', name: 'Hediye Kutusu', capacity: 1, unit: 'kg', cost: 30 }] }],
    orders: [{ id: 'g1', customer: 'Ayşe', delivery: 'Teslim Edilmedi', payment: 'Ödenmedi', orderDate: '2026-11-01', saleTotal: 620, pkgCost: 30,
      lines: [{ product: 'Kuru İncir A3', productId: 'prd_fig_a3', qty: 1, qtyUnit: 'kg', pkg: 'Hediye Kutusu', pkgCount: 1, unitPrice: 620, pkgCostSnapshot: 30 }] }]
  } });
  let state = app.card('Hediye Kutusu', ['5l teneke', '30', '20', '1']);
  assert.ok('Hediye Kutusu' in state.pkgCosts);
  state = app.card('Hediye Kutusu', ['Karton Kutu', '32', '20', '3']);
  assert.ok(!('Hediye Kutusu' in state.pkgCosts) && !('Hediye Kutusu' in state.pkgStock));
  assert.deepEqual([state.pkgCosts['Karton Kutu'], state.pkgStock['Karton Kutu']], [32, 20]);
  const order = state.orders.find(item => item.id === 'g1');
  assert.deepEqual([order.lines[0].pkg, order.pkgCost], ['Karton Kutu', 32]);
  assert.ok(state.productCatalog.find(item => item.id === 'prd_fig_a3').packages.some(item => item.name === 'Karton Kutu'));
  assert.ok(!JSON.stringify(state).includes('Hediye Kutusu'));
});

test('işletme gideri düzeltilir ve silinir; net gider toplamı kayıtla birlikte değişir, geçersiz giriş kaydı bozmaz', () => {
  const seed = { stock: [], orders: [], procurements: [], operatingExpenses: [
    { id: 'e1', date: '2026-12-01', name: 'Kira', amount: 4000, note: 'depo' }, { id: 'e2', date: '2026-12-02', name: 'Elektrik', amount: 500 }] };
  const total = state => HasatLogic.calculateSalesFinancials([], state.operatingExpenses, []).operatingExpenseTotal;
  const click = (harness, dataset) => harness.el('operatingExpenseHistory').handlers.click({ target: { closest: () => ({ dataset }) } });
  const harness = createHarness(seed);
  harness.setPromptResponses(['Depo kirası', '2026-12-03', '4250,50', '']);
  click(harness, { editExpense: 'e1' });
  let state = harness.getState();
  assert.deepEqual(state.operatingExpenses[0], { id: 'e1', date: '2026-12-03', name: 'Depo kirası', amount: 4250.5, note: '' });
  assert.equal(total(state), 4750.5);
  assert.match(harness.el('operatingExpenseHistory').innerHTML, /Depo kirası · ₺4\.250,50/);
  const undone = createHarness(seed);
  undone.setPromptResponses(['Depo kirası', '2026-12-03', '4250,50', '']);
  click(undone, { editExpense: 'e1' });
  undone.el('undoSaveBtn').handlers.click();
  assert.equal(undone.getState().operatingExpenses[0].amount, 4000);
  assert.match(undone.el('operatingExpenseHistory').innerHTML, /Kira · ₺4\.000,00/);
  for (const answers of [['Kira', '2026-12-03', '0', ''], ['', '2026-12-03', '10', ''], ['Kira', '', '10', ''], ['Kira']]) {
    harness.setPromptResponses(answers);
    click(harness, { editExpense: 'e1' });
    assert.deepEqual(harness.getState(), state);
  }
  click(harness, { delExpense: 'e1' });
  state = harness.getState();
  assert.deepEqual(state.operatingExpenses.map(item => item.id), ['e2']);
  assert.equal(total(state), 500);
  const refused = createHarness(seed, new Date(), { confirm: false });
  click(refused, { delExpense: 'e1' });
  assert.equal(refused.getState().operatingExpenses.length, 2);
});

const dealerSeed = () => ({ customers: [{ id: 'c1', name: 'Ali' }], procurements: [], consignments: [], wasteLogs: [], pkgStock: { '5L Teneke': 50, '3L Teneke': 50 }, pkgCosts: { '5L Teneke': 100, '3L Teneke': 60 },
  stock: [{ id: 'oil', name: 'ZY', category: 'Zeytinyağı', productId: 'prd_oil', qty: 60, cost: 200 }], orders: [] });
const sellToDealer = (h, qty = '10') => {
  for (const [id, value] of Object.entries({ consSaleMode: 'direct', consPartner: 'Bayi Deneme', consProduct: 'Zeytinyağı', consPackage: '5L Teneke', consPackageCount: String(Number(qty) / 5), consQty: qty, consUnitPrice: '300', consPayment: 'Ödenmedi', consPaymentTerm: 'Peşin', consDate: '2026-12-14' })) h.el(id).value = value;
  h.el('consForm').handlers.submit({ preventDefault() {}, target: h.el('consForm') });
};
const NOON = new Date('2026-12-14T09:00:00Z');

test('sipariş düzenlenirken bayi satışı başlatılamaz; düzenlenen sipariş değişmez', () => {
  const h = createHarness({ ...dealerSeed(), orders: [{ id: 'o1', customer: 'Ali', product: 'Zeytinyağı', qty: 5, delivery: 'Teslim Edilmedi', orderDate: '2026-12-14', saleTotal: 2000, payment: 'Ödenmedi', lines: [{ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', unitPrice: 400 }] }] }, NOON);
  h.el('orderTableBody').handlers.click({ target: { dataset: { editOrder: 'o1' }, closest() { return this; } } });
  const before = JSON.stringify(h.getState());
  sellToDealer(h);
  assert.match(h.el('toast').textContent, /Bir sipariş düzenleniyor/);
  assert.equal(JSON.stringify(h.getState()), before);
});

test('bayiye aynı gün ikinci satış bayi bilgisini korur; başarısız bayi satışı sonraki siparişe bulaşmaz', () => {
  for (const merge of [true, false]) {
    const h = createHarness(dealerSeed(), NOON, { confirm: merge });
    sellToDealer(h); sellToDealer(h);
    const orders = h.getState().orders;
    assert.equal(orders.length, merge ? 1 : 2);
    assert.ok(orders.every(o => o.dealerSale === true && o.dealerName === 'Bayi Deneme'));
    assert.equal(orders.reduce((sum, o) => sum + o.saleTotal, 0), 6000);
    assert.equal(orders.some(o => 'sourceIndex' in o.lines[0]), false);
  }
  const h = createHarness(dealerSeed(), NOON);
  sellToDealer(h, '100'); // Stok yetmez.
  assert.equal(h.getState().orders.length, 0);
  h.el('orderCustomer').value = 'Ali';
  h.el('orderForm').handlers.submit({ preventDefault() {}, target: h.el('orderForm') });
  const state = h.getState();
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].dealerSale, undefined);
  assert.deepEqual(state.customers.map(c => c.name), ['Ali'], 'kaydedilmeyen satışın bayisi müşteri listesinde kalmaz');
});

test('zeytinyağı satış katsayısı 0,5–1 kg dışında kaydedilmez', () => {
  const h = createHarness(dealerSeed(), NOON);
  for (const [value, saved] of [['5', false], ['0.4', false], ['0.915', true]]) {
    h.el('productCatalogRows').handlers.click({ target: { closest: s => /edit/.test(s) ? { dataset: { productEdit: 'prd_oil' } } : null, dataset: { productEdit: 'prd_oil' } } });
    h.el('productSaleFactor').value = value;
    h.el('productForm').handlers.submit({ preventDefault() {}, target: h.el('productForm') });
    assert.equal(h.getState().oilKgPerLiter, saved ? 0.915 : 0.91, value);
  }
});

test('adetle satılan ürünün birimi yeniden açılınca kg olmaz; bozulmuş kayıt düzelir', () => {
  const line = { product: 'Sabun', productId: 'prd_sabun', qty: 5, qtyUnit: 'kg', saleUnitSnapshot: 'adet', unitPrice: 50, pkg: '' };
  const h = createHarness({ schemaVersion: 12, stock: [], procurements: [], customers: [], productCatalog: [{ id: 'prd_sabun', name: 'Sabun', family: 'general', purchaseUnit: 'adet', saleUnit: 'adet', stockUnit: 'adet', price: 50 }],
    orders: [{ id: 'o', customer: 'A', product: 'Sabun', delivery: 'Teslim Edilmedi', orderDate: '2026-12-14', saleTotal: 250, payment: 'Ödenmedi', lines: [line] },
      { id: 'i', customer: 'A', product: 'Kuru İncir A3', delivery: 'Teslim Edilmedi', orderDate: '2026-12-14', saleTotal: 620, payment: 'Ödenmedi', lines: [{ product: 'Kuru İncir A3', qty: 1, unitPrice: 620 }] }] }, NOON);
  assert.match(h.el('orderTableBody').innerHTML, /5 adet/);
  h.el('alertProductMin').handlers.change({ target: { value: '3' } });
  assert.deepEqual(h.getState().orders.map(o => o.lines[0].qtyUnit), ['adet', 'kg']);
});

test('düzenlerken ilk kalem silinince kalan kalem satış anındaki ambalaj maliyetini korur', () => {
  const item = (pkg, qty, cost) => ({ product: 'Zeytinyağı', productId: 'prd_oil', qty, qtyUnit: 'L', pkg, pkgCount: 1, unitPrice: 400, pkgCostSnapshot: cost });
  const h = createHarness({ ...dealerSeed(), orders: [{ id: 'o7', customer: 'Ali', product: 'Zeytinyağı', delivery: 'Teslim Edilmedi', awaitingDelivery: true, orderDate: '2026-12-14', saleTotal: 3200, payment: 'Ödenmedi', pkgCost: 85, lines: [item('5L Teneke', 5, 50), item('3L Teneke', 3, 35)] }] }, NOON);
  h.el('orderTableBody').handlers.click({ target: { dataset: { editOrder: 'o7' }, closest() { return this; } } });
  h.el('orderLinesContainer').handlers.click({ target: { dataset: { removeOrderLine: '0' }, closest() { return this; } } });
  h.el('orderForm').handlers.submit({ preventDefault() {}, target: h.el('orderForm') });
  const [order] = h.getState().orders;
  assert.deepEqual(order.lines.map(l => [l.pkg, l.pkgCostSnapshot, 'sourceIndex' in l]), [['3L Teneke', 35, false]]);
  assert.equal(order.pkgCost, 35);
});

test('stok ekranı biten partileri ayrı listeler, kullanılmayan ambalajları toplar', () => {
  const seed = dealerSeed();
  seed.stock.push({ id: 'bitti', name: 'ESKİ', category: 'Ceviz', productId: 'prd_walnut', qty: 0, cost: 400 });
  const h = createHarness({ ...seed, pkgStock: { ...seed.pkgStock, 'Boş Kutu': 0 }, pkgCosts: { ...seed.pkgCosts, 'Boş Kutu': 5 } }, NOON);
  assert.doesNotMatch(h.el('stockTableBody').innerHTML, /ESKİ/);
  assert.match(h.el('stockFinishedList').innerHTML, /data-stock-batch="bitti"/);
  const [used, idle] = h.el('pkgCostGrid').innerHTML.split('pkg-unused');
  assert.match(used, /data-pkg-card="5L Teneke"/);
  assert.match(idle, /data-pkg-card="Boş Kutu"/);
  assert.doesNotMatch(h.el('kpiStockMeta').textContent, /₺0,00/);
});

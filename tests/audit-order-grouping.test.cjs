const test = require('node:test');
const assert = require('node:assert/strict');
const HasatLogic = require('../app-logic.js');

function order(overrides = {}) {
  return {
    id: 'order-1',
    customer: 'Aynı Müşteri',
    orderDate: '2026-12-01',
    delivery: 'Teslim Edildi',
    stockDeducted: true,
    payment: 'Ödendi',
    collectedAmount: 400,
    saleTotal: 400,
    pkgCost: 10,
    shippingCost: 5,
    lines: [{ product: 'Zeytinyağı', qty: 1, qtyUnit: 'L', unitPrice: 400, pkg: '1L PET Şişe', pkgCount: 1 }],
    stockMovements: [{ qty: 0.91, cost: 100, category: 'Zeytinyağı' }],
    ...overrides
  };
}

test('normal same-customer orders within three days merge and retain totals', () => {
  const merged = HasatLogic.mergeHistoricalOrders([
    order({ id: 'a', orderDate: '2026-12-01' }),
    order({ id: 'b', orderDate: '2026-12-04', saleTotal: 200, collectedAmount: 200,
      lines: [{ product: 'Kuru İncir A3', qty: 1, qtyUnit: 'kg', unitPrice: 200, pkg: '1 kg Sızdırmaz Kap', pkgCount: 1 }],
      stockMovements: [{ qty: 1, cost: 80, category: 'Kuru İncir A3' }] })
  ], 3);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].saleTotal, 600);
  assert.equal(merged[0].lines.length, 2);
  assert.equal(merged[0].stockMovements.length, 2);
});

test('dealer direct sale does not merge with ordinary customer order', () => {
  const merged = HasatLogic.mergeHistoricalOrders([
    order({ id: 'retail', orderDate: '2026-12-01' }),
    order({ id: 'dealer', orderDate: '2026-12-02', dealerSale: true, dealerName: 'Aynı Müşteri' })
  ], 3);

  assert.equal(merged.length, 2);
});

test('different dealer identities do not merge', () => {
  const merged = HasatLogic.mergeHistoricalOrders([
    order({ id: 'dealer-a', orderDate: '2026-12-01', dealerSale: true, dealerName: 'Bayi A' }),
    order({ id: 'dealer-b', orderDate: '2026-12-02', dealerSale: true, dealerName: 'Bayi B' })
  ], 3);

  assert.equal(merged.length, 2);
});

test('FIFO cost exceptions survive historical order merging', () => {
  const merged = HasatLogic.mergeHistoricalOrders([
    order({ id: 'complete', orderDate: '2026-12-01' }),
    order({ id: 'incomplete', orderDate: '2026-12-02',
      costExceptions: [{ product: 'Kuru İncir A3', qty: 1, reason: 'Missing FIFO batch' }] })
  ], 3);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].costExceptions.length, 1);
  assert.equal(merged[0].costExceptions[0].product, 'Kuru İncir A3');
});

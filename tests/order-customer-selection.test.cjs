'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = require('../scripts/page.cjs').readPage(path.join(__dirname, '..'));

test('new orders require an explicit customer selection', () => {
  assert.match(html, /<select id="orderCustomer" required/);
  assert.match(html, /Müşteri seçin…/);
  const answer = require('../ledger.js').placeOrder({ orders: [] }, { customer: ' ', lines: [] });
  assert.deepEqual([answer.ok, answer.message], [false, 'Siparişi kaydetmeden önce müşteri seçin.']);
  assert.doesNotMatch(html, /\.trim\(\) \|\| 'Genel Müşteri'/);
});

test('customer selection is cleared after a successful order save', () => {
  assert.match(html, /document\.getElementById\('orderNote'\)\.value = '';\s*document\.getElementById\('orderCustomer'\)\.value = '';/);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const HasatCloud = require('../cloud-sync.js');

function makeClient() {
  let authListener = null;
  let realtimeListener = null;
  let cloudRow = {
    payload: { stock: [{ id: 's1', qty: 12 }], orders: [{ id: 'o1' }] },
    revision: 4,
    updated_at: '2026-12-14T00:00:00Z'
  };
  const rpcCalls = [];
  const channel = {
    on(_event, _filter, callback) { realtimeListener = callback; return this; },
    subscribe(callback) { if (callback) callback('SUBSCRIBED'); return this; }
  };
  const client = {
    auth: {
      onAuthStateChange(callback) {
        authListener = callback;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async getSession() { return { data: { session: null }, error: null }; },
      async signInWithPassword() {
        const session = { user: { id: 'user-1', email: 'owner@example.test' } };
        if (authListener) authListener('SIGNED_IN', session);
        return { data: { session, user: session.user }, error: null };
      },
      async signOut() { if (authListener) authListener('SIGNED_OUT', null); return { error: null }; },
      async resetPasswordForEmail() { return { error: null }; }
    },
    from() {
      const query = {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return { data: cloudRow, error: null }; }
      };
      return query;
    },
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      return { data: [{ revision: 5, updated_at: '2026-12-14T00:01:00Z' }], error: null };
    },
    channel() { return channel; },
    async removeChannel() { return 'ok'; }
  };
  return {
    client,
    rpcCalls,
    emitRealtime(row) { if (realtimeListener) realtimeListener({ new: row }); },
    setCloudRow(row) { cloudRow = row; }
  };
}

test('cloud sync loads the signed-in owner state, strips old connection values, and applies remote changes', async () => {
  const fake = makeClient();
  const applied = [];
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({ stock: [{ id: 'local' }], cloudLabel: 'old-key', supabaseUrl: 'old-url', lastCloudSync: 'old' }),
    applyState: (payload, meta) => applied.push({ payload, meta }),
    onStatus: status => statuses.push(status)
  });

  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  assert.equal(sync.isSignedIn(), true);
  assert.equal(sync.getRevision(), 4);
  assert.equal(applied[0].payload.orders[0].id, 'o1');

  await sync.syncNow();
  assert.equal(fake.rpcCalls.length, 1);
  assert.equal(fake.rpcCalls[0].name, 'save_hasat_state');
  assert.equal(fake.rpcCalls[0].args.p_expected_revision, 4);
  assert.equal('cloudLabel' in fake.rpcCalls[0].args.p_payload, false);
  assert.equal('supabaseUrl' in fake.rpcCalls[0].args.p_payload, false);
  assert.equal('lastCloudSync' in fake.rpcCalls[0].args.p_payload, false);
  assert.equal(sync.getRevision(), 5);

  fake.emitRealtime({
    payload: { stock: [{ id: 'remote', qty: 8 }], orders: [] },
    revision: 6,
    updated_by_device: 'another-device',
    updated_at: '2026-12-14T00:02:00Z'
  });
  assert.equal(applied.length, 2);
  assert.equal(applied[1].meta.source, 'realtime');
  assert.equal(applied[1].payload.stock[0].id, 'remote');
  assert.equal(sync.getRevision(), 6);
  assert.ok(statuses.some(status => status.state === 'connected'));
  sync.dispose();
});


test('cloud sync refuses to overwrite when the server reports a revision conflict', async () => {
  const fake = makeClient();
  fake.client.rpc = async (_name, _args) => ({
    data: null,
    error: { code: '40001', message: 'STATE_CONFLICT: expected revision 4, current revision 5' }
  });
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({ stock: [{ id: 'stale-device' }] }),
    applyState: () => {},
    onStatus: status => statuses.push(status)
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  await assert.rejects(() => sync.syncNow(), /Veri çakışması/);
  assert.ok(statuses.some(status => status.state === 'conflict'));
  sync.dispose();
});


test('cloud sync does not auto-upload local data when the cloud account has no state', async () => {
  const fake = makeClient();
  fake.setCloudRow(null);
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({ stock: [{ id: 'stale-local-data', qty: 999 }] }),
    applyState: () => {},
    onStatus: status => statuses.push(status)
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  assert.equal(fake.rpcCalls.length, 0);
  assert.ok(statuses.some(status => status.state === 'empty'));
  sync.dispose();
});


test('remote realtime update cannot overwrite unsaved local edits', async () => {
  const fake = makeClient();
  let state = { stock: [{ id: 'cloud-initial', qty: 12 }] };
  const applied = [];
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => state,
    applyState: payload => { state = payload; applied.push(payload); },
    onStatus: status => statuses.push(status)
  });

  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  assert.equal(state.stock[0].id, 's1');
  assert.equal(sync.getRevision(), 4);

  state = { stock: [{ id: 'local-unsaved', qty: 77 }] };
  sync.scheduleSave();
  fake.emitRealtime({
    payload: { stock: [{ id: 'remote-newer', qty: 8 }], orders: [] },
    revision: 5,
    updated_by_device: 'another-device',
    updated_at: '2026-12-14T00:02:00Z'
  });

  assert.equal(state.stock[0].id, 'local-unsaved');
  assert.equal(applied.length, 1, 'only the initial cloud snapshot should be applied');
  assert.equal(sync.getRevision(), 4, 'remote revision must not advance while local edits are dirty');
  assert.ok(statuses.some(status => status.state === 'conflict'));
  sync.dispose();
});


test('failed local safety backup keeps cloud writes disabled', async () => {
  const fake = makeClient();
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({ stock: [{ id: 'local-preserved' }] }),
    applyState: () => { throw new Error('local backup failed'); },
    onStatus: status => statuses.push(status)
  });

  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  assert.equal(sync.getRevision(), 0);
  await assert.rejects(() => sync.syncNow(), /Bulutta henüz ana kayıt yok/);
  assert.equal(fake.rpcCalls.length, 0, 'failed cloud load must not permit an overwrite');
  assert.ok(statuses.some(status => status.state === 'error'));
  sync.dispose();
});

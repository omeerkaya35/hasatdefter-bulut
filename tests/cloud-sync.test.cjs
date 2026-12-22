'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const HasatCloud = require('../cloud-sync.js');

function makeClient() {
  let authListener = null;
  let realtimeListener = null;
  let loadHandler = null;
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
      async signInWithPassword({ email } = {}) {
        const session = { user: { id: String(email || '').startsWith('second') ? 'user-2' : 'user-1', email: email || 'owner@example.test' } };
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
        async maybeSingle() { return loadHandler ? await loadHandler() : { data: cloudRow, error: null }; }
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
    setCloudRow(row) { cloudRow = row; },
    setLoadHandler(handler) { loadHandler = handler; },
    emitAuth(session) { if (authListener) authListener(session ? 'SIGNED_IN' : 'SIGNED_OUT', session); }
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


test('successful cloud migration callback can schedule normalized state after apply', async () => {
  const fake = makeClient();
  let sync;
  sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({ schemaVersion: 9, migrated: true }),
    applyState: () => sync.scheduleSave()
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  await new Promise(resolve => setTimeout(resolve, 950));
  assert.equal(fake.rpcCalls.length, 1);
  assert.equal(fake.rpcCalls[0].args.p_expected_revision, 4);
  assert.equal(fake.rpcCalls[0].args.p_payload.migrated, true);
  sync.dispose();
});

test('cloud sync does not initialize or advance revision when initial payload application rejects a future schema', async () => {
  const fake = makeClient();
  fake.setCloudRow({
    payload: { schemaVersion: 10, stock: [{ id: 'future' }] },
    revision: 12,
    updated_at: '2026-12-18T00:00:00Z'
  });
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({ schemaVersion: 9, stock: [{ id: 'local' }] }),
    applyState: payload => {
      if (Number(payload.schemaVersion) > 9) throw new Error('Unsupported future schema');
    },
    onStatus: status => statuses.push(status)
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  assert.equal(sync.getRevision(), 0);
  await assert.rejects(() => sync.syncNow(), /Bulutta henüz ana kayıt yok/);
  assert.equal(fake.rpcCalls.length, 0);
  assert.ok(statuses.some(status => status.state === 'error'));
  sync.dispose();
});

test('cloud realtime payload rejected by applyState does not advance revision or permit stale writes', async () => {
  const fake = makeClient();
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({ schemaVersion: 9, stock: [{ id: 'local' }] }),
    applyState: (payload, meta) => {
      if (meta.source === 'realtime' && Number(payload.schemaVersion) > 9) {
        throw new Error('Unsupported future schema');
      }
    },
    onStatus: status => statuses.push(status)
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  assert.equal(sync.getRevision(), 4);

  fake.emitRealtime({
    payload: { schemaVersion: 10, stock: [{ id: 'future' }] },
    revision: 5,
    updated_by_device: 'another-device',
    updated_at: '2026-12-18T00:01:00Z'
  });
  assert.equal(sync.getRevision(), 4);
  await assert.rejects(() => sync.syncNow(), /Bulutta henüz ana kayıt yok/);
  assert.equal(fake.rpcCalls.length, 0);
  assert.ok(statuses.some(status => status.state === 'error'));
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


test('concurrent cloud save requests are serialized and queued write uses latest revision', async () => {
  const fake = makeClient();
  const calls = [];
  let releaseFirst;
  fake.client.rpc = async (_name, args) => {
    calls.push(args);
    if (calls.length === 1) return await new Promise(resolve => {
      releaseFirst = () => resolve({ data: [{ revision: 5, updated_at: '2026-12-16T00:00:00Z' }], error: null });
    });
    return { data: [{ revision: 6, updated_at: '2026-12-16T00:00:01Z' }], error: null };
  };
  let currentState = { stock: [{ id: 'first', qty: 1 }] };
  const sync = HasatCloud.create({ sdk: { createClient: () => fake.client }, getState: () => currentState, applyState: () => {} });
  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  const first = sync.syncNow();
  currentState = { stock: [{ id: 'latest', qty: 9 }] };
  const second = sync.syncNow();
  assert.equal(calls.length, 1, 'second request must not race the first RPC');
  releaseFirst();
  await Promise.all([first, second]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].p_expected_revision, 4);
  assert.equal(calls[1].p_expected_revision, 5);
  assert.equal(calls[1].p_payload.stock[0].id, 'latest');
  assert.equal(sync.getRevision(), 6);
  sync.dispose();
});


test('late cloud read from a previous account cannot overwrite the newly signed-in account', async () => {
  const fake = makeClient();
  const pendingLoads = [];
  fake.setLoadHandler(() => new Promise(resolve => pendingLoads.push(resolve)));
  const applied = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({}),
    applyState: (payload, meta) => applied.push({ payload, meta })
  });
  await sync.init();

  const firstLogin = sync.signIn('owner@example.test', 'password');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pendingLoads.length, 1);

  fake.emitAuth({ user: { id: 'user-2', email: 'second@example.test' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pendingLoads.length, 2);

  pendingLoads[1]({
    data: { payload: { owner: 'second' }, revision: 20, updated_at: '2026-12-16T00:02:00Z' },
    error: null
  });
  await new Promise(resolve => setImmediate(resolve));
  pendingLoads[0]({
    data: { payload: { owner: 'first' }, revision: 5, updated_at: '2026-12-16T00:01:00Z' },
    error: null
  });
  await firstLogin;

  assert.deepEqual(applied.map(x => x.payload.owner), ['second']);
  assert.equal(sync.getUser().id, 'user-2');
  assert.equal(sync.getRevision(), 20);
  sync.dispose();
});

test('late save response from a previous account cannot change the new account revision or status', async () => {
  const fake = makeClient();
  let releaseSave;
  fake.client.rpc = async () => await new Promise(resolve => { releaseSave = resolve; });
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({ owner: 'first' }),
    applyState: () => {}
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'password');
  const pendingSave = sync.syncNow();
  await new Promise(resolve => setImmediate(resolve));

  fake.emitAuth(null);
  fake.setCloudRow({
    payload: { owner: 'second' }, revision: 20, updated_at: '2026-12-16T00:03:00Z'
  });
  fake.emitAuth({ user: { id: 'user-2', email: 'second@example.test' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sync.getUser().id, 'user-2');
  assert.equal(sync.getRevision(), 20);

  releaseSave({ data: [{ revision: 5, updated_at: '2026-12-16T00:01:00Z' }], error: null });
  await pendingSave;
  assert.equal(sync.getUser().id, 'user-2');
  assert.equal(sync.getRevision(), 20);
  sync.dispose();
});


test('initial signed-out session notifies the UI and publishes local-only status', async () => {
  const fake = makeClient();
  const users = [];
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => ({}),
    applyState: () => {},
    onUser: user => users.push(user),
    onStatus: status => statuses.push(status)
  });

  await sync.init();
  assert.deepEqual(users, [null]);
  assert.equal(sync.isSignedIn(), false);
  assert.ok(statuses.some(status => status.state === 'local'));
  sync.dispose();
});


test('separate app instances on the same browser receive each other\'s realtime changes', async () => {
  const originalLocalStorage = global.localStorage;
  // Simulate the old shared-per-browser localStorage identity.
  global.localStorage = {
    getItem: () => 'shared-browser-device-id',
    setItem: () => {}
  };
  const firstClient = makeClient();
  const secondClient = makeClient();
  const secondApplied = [];
  const firstSync = HasatCloud.create({
    sdk: { createClient: () => firstClient.client },
    getState: () => ({ tab: 'first' }),
    applyState: () => {}
  });
  const secondSync = HasatCloud.create({
    sdk: { createClient: () => secondClient.client },
    getState: () => ({ tab: 'second' }),
    applyState: (payload, meta) => secondApplied.push({ payload, meta })
  });

  try {
    await Promise.all([firstSync.init(), secondSync.init()]);
    await Promise.all([
      firstSync.signIn('owner@example.test', 'password'),
      secondSync.signIn('owner@example.test', 'password')
    ]);
    await Promise.all([firstSync.syncNow(), secondSync.syncNow()]);

    const firstInstanceId = firstClient.rpcCalls[0].args.p_device_id;
    const secondInstanceId = secondClient.rpcCalls[0].args.p_device_id;
    assert.notEqual(firstInstanceId, secondInstanceId);

    secondClient.emitRealtime({
      payload: { stock: [{ id: 'peer-update', qty: 7 }] },
      revision: 6,
      updated_by_device: firstInstanceId,
      updated_at: '2026-12-17T12:00:00Z'
    });
    const realtimeApplied = secondApplied.filter(item => item.meta && item.meta.source === 'realtime');
    assert.equal(realtimeApplied.length, 1);
    assert.equal(realtimeApplied[0].payload.stock[0].id, 'peer-update');
  } finally {
    firstSync.dispose();
    secondSync.dispose();
    if (originalLocalStorage === undefined) delete global.localStorage;
    else global.localStorage = originalLocalStorage;
  }
});


test('local edits made while the initial cloud read is pending are preserved', async () => {
  const fake = makeClient();
  let releaseLoad;
  fake.setLoadHandler(() => new Promise(resolve => { releaseLoad = resolve; }));
  let state = { stock: [{ id: 'local-before-cloud', qty: 77 }] };
  const applied = [];
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => state,
    applyState: payload => { state = payload; applied.push(payload); },
    onStatus: status => statuses.push(status)
  });

  await sync.init();
  const signingIn = sync.signIn('owner@example.test', 'not-a-real-password');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof releaseLoad, 'function');

  state = { stock: [{ id: 'local-unsaved', qty: 88 }] };
  sync.scheduleSave();
  releaseLoad({
    data: { payload: { stock: [{ id: 'remote-cloud', qty: 12 }], orders: [] }, revision: 10, updated_at: '2026-12-19T00:00:00Z' },
    error: null
  });
  await signingIn;
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(state.stock[0].id, 'local-unsaved');
  assert.equal(applied.length, 0, 'the pending cloud snapshot must not replace local edits');
  assert.equal(sync.getRevision(), 0);
  assert.equal(fake.rpcCalls.length, 0, 'a conflicting local state must not be uploaded automatically');
  assert.ok(statuses.some(status => status.state === 'conflict'));
  sync.dispose();
});

test('remote realtime updates cannot overwrite local edits awaiting cloud save', async () => {
  const fake = makeClient();
  let state = { stock: [{ id: 'initial', qty: 1 }] };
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
  state = { stock: [{ id: 'local-unsaved', qty: 77 }] };
  sync.scheduleSave();
  fake.emitRealtime({
    payload: { stock: [{ id: 'remote-newer', qty: 8 }], orders: [] },
    revision: 5,
    updated_by_device: 'another-device',
    updated_at: '2026-12-19T00:02:00Z'
  });

  assert.equal(state.stock[0].id, 'local-unsaved');
  assert.equal(applied.length, 1, 'only the initial cloud snapshot should have been applied');
  assert.equal(sync.getRevision(), 4, 'the remote revision must not advance over unsaved local edits');
  assert.ok(statuses.some(status => status.state === 'conflict'));
  sync.dispose();
});


test('unsaved local changes remain protected across sign-out and application reload', async () => {
  const fake = makeClient();
  const values = new Map();
  const storage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
  let state = { stock: [{ id: 'cloud-start', qty: 12 }] };
  const firstStatuses = [];
  const first = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    storage,
    getState: () => state,
    applyState: payload => { state = payload; },
    onStatus: status => firstStatuses.push(status)
  });
  await first.init();
  await first.signIn('owner@example.test', 'not-a-real-password');

  state = { stock: [{ id: 'unsaved-local', qty: 88 }] };
  first.scheduleSave();
  assert.equal(values.get('hasatdefter_bulut_v1_cloud_dirty'), '1');
  await first.signOut();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(values.get('hasatdefter_bulut_v1_cloud_dirty'), '1');
  first.dispose();

  const secondFake = makeClient();
  const applied = [];
  const statuses = [];
  const second = HasatCloud.create({
    sdk: { createClient: () => secondFake.client },
    storage,
    getState: () => state,
    applyState: payload => { applied.push(payload); state = payload; },
    onStatus: status => statuses.push(status)
  });
  await second.init();
  await second.signIn('owner@example.test', 'not-a-real-password');

  assert.equal(state.stock[0].id, 'unsaved-local');
  assert.equal(applied.length, 0, 'cloud snapshot must not replace the persisted local edit');
  assert.equal(secondFake.rpcCalls.length, 0, 'conflicted local data must not be auto-uploaded');
  assert.equal(values.get('hasatdefter_bulut_v1_cloud_dirty'), '1');
  assert.ok(statuses.some(status => status.state === 'conflict'));
  second.dispose();
});

test('manual recovery sync uploads protected local data after re-reading the latest cloud revision', async () => {
  const fake = makeClient();
  const values = new Map([['hasatdefter_bulut_v1_cloud_dirty', '1']]);
  const storage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
  const localPayload = {
    schemaVersion: 10,
    procurements: [{ id: 'new-procurement', product: 'Zeytinyağı', qty: 25 }],
    stock: [{ id: 'new-stock-batch', qty: 25 }]
  };
  const applied = [];
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    storage,
    getState: () => localPayload,
    applyState: (payload, meta) => applied.push({ payload, meta }),
    onStatus: status => statuses.push(status)
  });

  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  assert.equal(applied.length, 0, 'a dirty local snapshot must not be replaced by the cloud read');
  assert.equal(sync.getRevision(), 0);
  assert.deepEqual(sync.getSyncState(), {
    localDirty: true,
    localProtection: false,
    cloudInitialized: false,
    revision: 0,
    requiresManualRecovery: true
  });

  await sync.syncNow({ allowPendingLocal: true });
  assert.equal(fake.rpcCalls.length, 1);
  assert.equal(fake.rpcCalls[0].args.p_expected_revision, 4,
    'manual recovery must re-read and use the current cloud revision');
  assert.deepEqual(fake.rpcCalls[0].args.p_payload, localPayload);
  assert.equal(sync.getRevision(), 5);
  assert.equal(values.has('hasatdefter_bulut_v1_cloud_dirty'), false);
  assert.equal(sync.getSyncState().requiresManualRecovery, false);
  assert.ok(statuses.some(status => status.state === 'connected'));
  sync.dispose();
});

test('manual recovery sync cannot upload a write that is still awaiting user approval', async () => {
  const fake = makeClient();
  const values = new Map([['hasatdefter_bulut_v1_cloud_dirty', '1']]);
  const storage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    storage,
    getState: () => ({ stock: [{ id: 'pending-review', qty: 30 }] }),
    applyState: () => {}
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  sync.protectLocalChanges();
  await assert.rejects(
    () => sync.syncNow({ allowPendingLocal: true }),
    /Onay bekleyen bir kayıt/
  );
  assert.equal(fake.rpcCalls.length, 0);
  assert.equal(values.get('hasatdefter_bulut_v1_cloud_dirty'), '1');
  sync.dispose();
});

test('successful revision-checked cloud save clears the persistent local-dirty marker', async () => {
  const fake = makeClient();
  const values = new Map();
  const storage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    storage,
    getState: () => ({ stock: [{ id: 'local-saved' }] }),
    applyState: () => {}
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'not-a-real-password');
  sync.scheduleSave();
  assert.equal(values.get('hasatdefter_bulut_v1_cloud_dirty'), '1');
  await sync.syncNow();
  assert.equal(values.has('hasatdefter_bulut_v1_cloud_dirty'), false);
  sync.dispose();
});


test('pending user review protects local state from realtime snapshots without starting a cloud write', async () => {
  const fake = makeClient();
  let state = { stock: [{ id: 'cloud', qty: 12 }] };
  const applied = [];
  const statuses = [];
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => state,
    applyState: payload => { applied.push(payload); state = payload; },
    onStatus: status => statuses.push(status)
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'password');
  sync.protectLocalChanges();
  state = { stock: [{ id: 'pending-review', qty: 99 }] };
  fake.emitRealtime({
    payload: { stock: [{ id: 'remote-newer', qty: 18 }] },
    revision: 5,
    updated_by_device: 'another-device',
    updated_at: '2026-12-19T00:10:00Z'
  });
  assert.equal(state.stock[0].id, 'pending-review');
  assert.equal(applied.length, 1, 'realtime must not replace a pending local draft');
  assert.equal(fake.rpcCalls.length, 0, 'review protection must not trigger a write');
  assert.ok(statuses.some(status => status.state === 'conflict'));
  sync.releaseLocalProtection();
  sync.dispose();
});

test('releasing local review protection allows the next valid remote snapshot', async () => {
  const fake = makeClient();
  let state = { stock: [{ id: 'cloud', qty: 12 }] };
  const sync = HasatCloud.create({
    sdk: { createClient: () => fake.client },
    getState: () => state,
    applyState: payload => { state = payload; }
  });
  await sync.init();
  await sync.signIn('owner@example.test', 'password');
  sync.protectLocalChanges();
  sync.releaseLocalProtection();
  fake.emitRealtime({
    payload: { stock: [{ id: 'remote-approved', qty: 20 }] },
    revision: 5,
    updated_by_device: 'another-device',
    updated_at: '2026-12-19T00:11:00Z'
  });
  assert.equal(state.stock[0].id, 'remote-approved');
  sync.dispose();
});

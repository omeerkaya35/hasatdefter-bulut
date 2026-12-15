(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HasatCloud = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const CONFIG = Object.freeze({
    url: 'https://bvtkjagpblurhkzqyevj.supabase.co',
    key: 'sb_publishable_CNwuwOfxz62Is6PAl0YMUA_tsOq9vYq',
    table: 'hasat_user_state',
    rpc: 'save_hasat_state',
    authStorageKey: 'hasatdefter-auth-v1',
    deviceStorageKey: 'hasatdefter-device-v1'
  });

  function create(options) {
    const opts = options || {};
    const sdk = opts.sdk || (typeof window !== 'undefined' ? window.supabase : null);
    const createClient = sdk && sdk.createClient;
    if (typeof createClient !== 'function') throw new Error('Supabase istemcisi yüklenemedi. İnternet bağlantısını kontrol edin.');

    const client = createClient(CONFIG.url, CONFIG.key, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        storageKey: CONFIG.authStorageKey
      },
      realtime: { params: { eventsPerSecond: 5 } }
    });

    const getState = typeof opts.getState === 'function' ? opts.getState : () => ({});
    const applyState = typeof opts.applyState === 'function' ? opts.applyState : () => {};
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : () => {};
    const onUser = typeof opts.onUser === 'function' ? opts.onUser : () => {};
    let user = null;
    let revision = 0;
    let channel = null;
    let saveTimer = null;
    let sessionSubscription = null;
    let disposed = false;
    let applyingRemote = false;
    let handledUserId = null;
    let cloudInitialized = false;
    // Tracks local edits so a remote realtime event cannot overwrite unsaved work.
    let localDirty = false;
    let localChangeVersion = 0;

    const deviceId = getOrCreateDeviceId();

    function getOrCreateDeviceId() {
      try {
        let id = localStorage.getItem(CONFIG.deviceStorageKey);
        if (!id) {
          id = (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID()
            : `device-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          localStorage.setItem(CONFIG.deviceStorageKey, id);
        }
        return id;
      } catch (_) {
        return `device-${Date.now()}`;
      }
    }

    function publishStatus(state, message) {
      onStatus({ state, message: message || '', revision, user });
    }

    function cleanPayload(source) {
      const payload = JSON.parse(JSON.stringify(source || {}));
      delete payload.cloudLabel;
      delete payload.supabaseUrl;
      delete payload.lastCloudSync;
      return payload;
    }

    function stopRealtime() {
      if (channel) {
        client.removeChannel(channel).catch(() => {});
        channel = null;
      }
    }

    async function loadCloudState() {
      if (!user) return;
      publishStatus('loading', 'Bulut kayıtları yükleniyor…');
      const { data, error } = await client
        .from(CONFIG.table)
        .select('payload,revision,updated_at')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) throw error;

      if (data && data.payload && typeof data.payload === 'object') {
        const incomingRevision = Number(data.revision) || 0;
        const previousRevision = revision;
        const previousCloudInitialized = cloudInitialized;
        const previousLocalDirty = localDirty;
        // Do not mark the cloud as writable until the local safety backup and
        // state application both succeed. A failed backup must never authorize
        // a later local write over the existing cloud snapshot.
        localDirty = false;
        try {
          applyState(data.payload, { source: 'cloud', revision: incomingRevision, updatedAt: data.updated_at });
        } catch (applyError) {
          revision = previousRevision;
          cloudInitialized = previousCloudInitialized;
          localDirty = previousLocalDirty;
          throw applyError;
        }
        revision = incomingRevision;
        cloudInitialized = true;
        // If applyState scheduled a schema migration while cloudInitialized was
        // still false, queue that write now that the snapshot is safely loaded.
        if (localDirty) scheduleSave();
        publishStatus('connected', 'Bulut verileri yüklendi.');
      } else {
        revision = 0;
        cloudInitialized = false;
        publishStatus('empty', 'Bulutta henüz kayıt yok. Bu cihazdaki veriler otomatik yüklenmedi; önce doğru yedeği seçip elle eşitleyin.');
      }
      subscribeRealtime();
    }

    function subscribeRealtime() {
      if (!user || disposed) return;
      stopRealtime();
      channel = client
        .channel(`hasatdefter-${user.id}`)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: CONFIG.table,
          filter: `user_id=eq.${user.id}`
        }, event => {
          const row = event && event.new;
          if (!row || !row.payload) return;
          const incomingRevision = Number(row.revision) || 0;
          if (incomingRevision <= revision) return;
          // Own writes may echo through Realtime while saveNow is still resolving.
          // Advance the revision, but let saveNow decide whether the local edit queue is clean.
          if (row.updated_by_device === deviceId) {
            revision = incomingRevision;
            return;
          }
          // Never replace local edits that have not yet been accepted by the RPC.
          // Keep the old revision so the next write receives the database conflict
          // instead of silently overwriting the other device's newer state.
          if (localDirty) {
            publishStatus('conflict', 'Başka cihazda yeni kayıt var. Bu cihazdaki kaydedilmemiş değişiklikler korundu; eşitleme durduruldu.');
            return;
          }
          revision = incomingRevision;
          applyingRemote = true;
          try {
            applyState(row.payload, { source: 'realtime', revision, updatedAt: row.updated_at });
            publishStatus('connected', 'Diğer cihazdaki değişiklikler alındı.');
          } finally {
            applyingRemote = false;
          }
        })
        .subscribe(status => {
          if (status === 'SUBSCRIBED') publishStatus('connected', 'Bulut eşitlemesi aktif.');
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') publishStatus('warning', 'Canlı eşitleme bağlantısı kesildi; yeniden bağlanılıyor.');
        });
    }

    async function saveNow() {
      if (!user) throw new Error('Önce HasatDefter hesabıyla giriş yapın.');
      if (!cloudInitialized) throw new Error('Bulutta henüz ana kayıt yok. Eski cihaz verisi otomatik veya elle üzerine yazılamaz; önce doğru bulut yedeği belirlenmelidir.');
      if (applyingRemote) return { skipped: true };
      const savingVersion = localChangeVersion;
      publishStatus('syncing', 'Değişiklikler buluta aktarılıyor…');
      const payload = cleanPayload(getState());
      const { data, error } = await client.rpc(CONFIG.rpc, {
        p_payload: payload,
        p_device_id: deviceId,
      p_expected_revision: revision
      });
      if (error) {
        const message = error.message || 'Bilinmeyen hata';
        if (String(message).includes('STATE_CONFLICT') || error.code === '40001') {
          publishStatus('conflict', 'Başka bir cihaz daha yeni veri kaydetti. Bu cihazdan yazma durduruldu; güncel bulut verisi yeniden yüklenmeli.');
          const conflict = new Error('Veri çakışması: eski cihaz verisi buluta yazılmadı. Güncel bulut verisini yeniden yükleyin.');
          conflict.code = 'STATE_CONFLICT';
          throw conflict;
        }
        publishStatus('error', `Bulut kaydı başarısız: ${message}`);
        throw error;
      }
      const saved = Array.isArray(data) ? data[0] : data;
      if (saved && saved.revision !== undefined) revision = Number(saved.revision) || revision;
      cloudInitialized = true;
      // A newer local edit may have arrived while this request was in flight.
      if (localChangeVersion === savingVersion) localDirty = false;
      publishStatus(localDirty ? 'syncing' : 'connected',
        localDirty ? 'Yeni yerel değişiklikler sıraya alındı.' : 'Tüm değişiklikler buluta kaydedildi.');
      return saved;
    }

    function scheduleSave() {
      if (applyingRemote || disposed) return;
      localDirty = true;
      localChangeVersion += 1;
      if (!user || !cloudInitialized) return;
      if (saveTimer) clearTimeout(saveTimer);
      publishStatus('syncing', 'Değişiklikler sıraya alındı…');
      saveTimer = setTimeout(() => {
        saveTimer = null;
        saveNow().catch(error => console.error('HasatDefter bulut eşitleme hatası:', error));
      }, 900);
    }

    async function handleSession(session) {
      if (disposed) return;
      const nextUser = session && session.user ? session.user : null;
      if (!nextUser) {
        user = null;
        handledUserId = null;
        revision = 0;
        cloudInitialized = false;
        stopRealtime();
        onUser(null);
        publishStatus('local', 'Bu cihazda kayıt; bulut hesabına giriş yapılmadı.');
        return;
      }
      user = nextUser;
      onUser(user);
      if (handledUserId === user.id) return;
      handledUserId = user.id;
      try {
        await loadCloudState();
      } catch (error) {
        publishStatus('error', `Bulut verisi alınamadı: ${error.message || 'Bağlantı hatası'}`);
      }
    }

    async function init() {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        Promise.resolve().then(() => handleSession(session));
      });
      sessionSubscription = data && data.subscription;
      const { data: sessionData, error } = await client.auth.getSession();
      if (error) throw error;
      await handleSession(sessionData && sessionData.session);
      return { user };
    }

    async function signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({
        email: String(email || '').trim(),
        password: String(password || '')
      });
      if (error) throw error;
      await handleSession(data.session);
      return data.user;
    }

    async function signOut() {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    }

    async function resetPassword(email) {
      const value = String(email || '').trim();
      if (!value) throw new Error('Önce e-posta adresinizi yazın.');
      const { error } = await client.auth.resetPasswordForEmail(value, {
        redirectTo: typeof location !== 'undefined' ? location.origin : undefined
      });
      if (error) throw error;
    }

    async function syncNow() {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      return saveNow();
    }

    function dispose() {
      disposed = true;
      if (saveTimer) clearTimeout(saveTimer);
      stopRealtime();
      if (sessionSubscription) sessionSubscription.unsubscribe();
    }

    return {
      init,
      signIn,
      signOut,
      resetPassword,
      scheduleSave,
      syncNow,
      dispose,
      isSignedIn: () => !!user,
      getUser: () => user,
      getRevision: () => revision
    };
  }

  return { create, config: CONFIG };
});

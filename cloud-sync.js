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
    localDirtyMarkerKey: 'hasatdefter_bulut_v1_cloud_dirty'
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
    let dirtyStorage = opts.storage || null;
    if (!dirtyStorage) {
      try { if (typeof localStorage !== 'undefined') dirtyStorage = localStorage; } catch (_) {}
    }
    const dirtyMarkerKey = String(opts.dirtyMarkerKey || CONFIG.localDirtyMarkerKey);
    function readDirtyMarker() {
      try { return !!dirtyStorage && dirtyStorage.getItem(dirtyMarkerKey) === '1'; } catch (_) { return false; }
    }
    function writeDirtyMarker() {
      try { if (dirtyStorage) dirtyStorage.setItem(dirtyMarkerKey, '1'); } catch (_) {}
    }
    function clearDirtyMarker() {
      try { if (dirtyStorage) dirtyStorage.removeItem(dirtyMarkerKey); } catch (_) {}
    }
    let user = null;
    let revision = 0;
    let channel = null;
    let saveTimer = null;
    let sessionSubscription = null;
    let disposed = false;
    let applyingRemote = false;
    let handledUserId = null;
    let sessionInitialized = false;
    let cloudInitialized = false;
    // Local edits remain protected across reloads until the matching cloud revision accepts them.
    let localDirty = readDirtyMarker();
    let localProtection = false;
    let localChangeVersion = 0;
    // Every account transition invalidates pending reads, writes and realtime callbacks.
    let sessionEpoch = 0;

    const deviceId = createInstanceId();

    function createInstanceId() {
      // A shared localStorage ID makes separate tabs look like the same writer.
      // Use a unique ID per running app instance so each tab receives peer updates.
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          return crypto.randomUUID();
        }
      } catch (_) {}
      return `instance-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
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

    function isCurrentSession(epoch, userId) {
      return !disposed && epoch === sessionEpoch && !!user && user.id === userId;
    }

    async function loadCloudState(targetUser, epoch) {
      const userId = targetUser && targetUser.id;
      if (!userId || !isCurrentSession(epoch, userId)) return false;
      publishStatus('loading', 'Bulut kayıtları yükleniyor…');
      const { data, error } = await client
        .from(CONFIG.table)
        .select('payload,revision,updated_at')
        .eq('user_id', userId)
        .maybeSingle();
      if (!isCurrentSession(epoch, userId)) return false;
      if (error) throw error;

      // A local edit made while the cloud read was pending must not be replaced
      // by the snapshot that just arrived. Keep the cloud read-only until the
      // user resolves the conflict; never silently discard the local state.
      if (localDirty || localProtection) {
        publishStatus('conflict', 'Bu cihazda onay bekleyen veya buluta kaydedilmemiş değişiklik var. Bulut verisi yüklenmedi; yerel kayıt korundu.');
        return false;
      }

      if (data && data.payload && typeof data.payload === 'object') {
        const incomingRevision = Number(data.revision) || 0;
        // Allow a successful migration callback to schedule its normalized state
        // for upload, but roll this back if applying the payload fails.
        cloudInitialized = true;
        try {
          applyState(data.payload, { source: 'cloud', revision: incomingRevision, updatedAt: data.updated_at });
        } catch (error) {
          cloudInitialized = false;
          throw error;
        }
        if (!isCurrentSession(epoch, userId)) return false;
        revision = incomingRevision;
        publishStatus('connected', 'Bulut verileri yüklendi.');
      } else {
        revision = 0;
        cloudInitialized = false;
        publishStatus('empty', 'Bulutta henüz kayıt yok. Bu cihazdaki veriler otomatik yüklenmedi; önce doğru yedeği seçip elle eşitleyin.');
      }
      if (isCurrentSession(epoch, userId)) subscribeRealtime(epoch, userId);
      return true;
    }

    function subscribeRealtime(epoch, userId) {
      if (!isCurrentSession(epoch, userId)) return;
      stopRealtime();
      channel = client
        .channel(`hasatdefter-${userId}`)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: CONFIG.table,
          filter: `user_id=eq.${userId}`
        }, event => {
          if (!isCurrentSession(epoch, userId)) return;
          const row = event && event.new;
          if (!row || !row.payload) return;
          const incomingRevision = Number(row.revision) || 0;
          if (incomingRevision <= revision) return;
          if (row.updated_by_device === deviceId) {
            revision = incomingRevision;
            return;
          }
          // A peer update must not overwrite edits that have not yet been
          // accepted by the revision-checked save RPC.
          if (localDirty || localProtection) {
            publishStatus('conflict', 'Başka cihazda yeni kayıt var. Bu cihazdaki onay bekleyen/kaydedilmemiş değişiklikler korundu; eşitleme durduruldu.');
            return;
          }
          applyingRemote = true;
          try {
            applyState(row.payload, { source: 'realtime', revision: incomingRevision, updatedAt: row.updated_at });
            if (isCurrentSession(epoch, userId)) {
              revision = incomingRevision;
              publishStatus('connected', 'Diğer cihazdaki değişiklikler alındı.');
            }
          } catch (error) {
            if (isCurrentSession(epoch, userId)) {
              cloudInitialized = false;
              publishStatus('error', error.message || 'Yeni bulut verisi bu uygulama sürümüyle uyumlu değil; yerel kayıt korunuyor.');
            }
          } finally {
            applyingRemote = false;
          }
        })
        .subscribe(status => {
          if (!isCurrentSession(epoch, userId)) return;
          if (status === 'SUBSCRIBED') publishStatus('connected', 'Bulut eşitlemesi aktif.');
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') publishStatus('warning', 'Canlı eşitleme bağlantısı kesildi; yeniden bağlanılıyor.');
        });
    }

    let saveInFlight = null;

    async function performSaveNow(epoch) {
      const targetUser = user;
      const userId = targetUser && targetUser.id;
      if (!userId) throw new Error('Önce HasatDefter hesabıyla giriş yapın.');
      if (!isCurrentSession(epoch, userId)) return { skipped: true, stale: true };
      if (!cloudInitialized) throw new Error('Bulutta henüz ana kayıt yok. Eski cihaz verisi otomatik veya elle üzerine yazılamaz; önce doğru bulut yedeği belirlenmelidir.');
      if (applyingRemote) return { skipped: true };
      const savingVersion = localChangeVersion;
      const expectedRevision = revision;
      publishStatus('syncing', 'Değişiklikler buluta aktarılıyor…');
      const payload = cleanPayload(getState());
      const { data, error } = await client.rpc(CONFIG.rpc, {
        p_payload: payload,
        p_device_id: deviceId,
        p_expected_revision: expectedRevision
      });
      // A response belonging to a previous login must never mutate the new session's revision/status.
      if (!isCurrentSession(epoch, userId)) return { skipped: true, stale: true };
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
      if (localChangeVersion === savingVersion) {
        localDirty = false;
        clearDirtyMarker();
      }
      publishStatus(localDirty ? 'syncing' : 'connected',
        localDirty ? 'Yeni yerel değişiklikler sıraya alındı.' : 'Tüm değişiklikler buluta kaydedildi.');
      return saved;
    }

    // Writes are serialized only within the same login epoch. A previous account's
    // in-flight request cannot queue a payload for the next account.
    function saveNow() {
      const epoch = sessionEpoch;
      if (saveInFlight && saveInFlight.epoch === epoch) {
        saveInFlight.queued = true;
        return saveInFlight.promise;
      }
      const flight = { epoch, queued: false, promise: null };
      flight.promise = (async () => {
        try {
          let result = await performSaveNow(epoch);
          while (flight.queued && epoch === sessionEpoch && !disposed) {
            flight.queued = false;
            result = await performSaveNow(epoch);
          }
          return result;
        } catch (error) {
          flight.queued = false;
          throw error;
        }
      })().finally(() => {
        if (saveInFlight === flight) saveInFlight = null;
      });
      saveInFlight = flight;
      return flight.promise;
    }

    function clearPendingSave() {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
    }

    function protectLocalChanges() {
      if (disposed || applyingRemote) return;
      localProtection = true;
    }

    function releaseLocalProtection() {
      localProtection = false;
    }

    function scheduleSave() {
      if (applyingRemote || disposed) return;
      localDirty = true;
      localChangeVersion += 1;
      writeDirtyMarker();
      if (!user || !cloudInitialized) return;
      clearPendingSave();
      const epoch = sessionEpoch;
      const userId = user.id;
      publishStatus('syncing', 'Değişiklikler sıraya alındı…');
      saveTimer = setTimeout(() => {
        saveTimer = null;
        if (!isCurrentSession(epoch, userId)) return;
        saveNow().catch(error => {
          if (isCurrentSession(epoch, userId)) console.error('HasatDefter bulut eşitleme hatası:', error);
        });
      }, 900);
    }

    async function handleSession(session) {
      if (disposed) return;
      const nextUser = session && session.user ? session.user : null;
      const nextUserId = nextUser ? nextUser.id : null;
      const currentUserId = user ? user.id : null;
      if (sessionInitialized && nextUserId === currentUserId && handledUserId === nextUserId) return;
      sessionInitialized = true;

      // Invalidate all asynchronous work and channel callbacks before changing identity.
      sessionEpoch += 1;
      const epoch = sessionEpoch;
      clearPendingSave();
      stopRealtime();
      // Never discard a pending local-edit marker on sign-out or account switch.
      // The next session must resolve it instead of overwriting the local snapshot.
      user = nextUser;
      handledUserId = nextUserId;
      revision = 0;
      cloudInitialized = false;
      applyingRemote = false;
      onUser(user);

      if (!nextUser) {
        publishStatus('local', 'Bu cihazda kayıt; bulut hesabına giriş yapılmadı.');
        return;
      }
      try {
        await loadCloudState(nextUser, epoch);
      } catch (error) {
        if (isCurrentSession(epoch, nextUserId)) {
          publishStatus('error', `Bulut verisi alınamadı: ${error.message || 'Bağlantı hatası'}`);
        }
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

    async function syncNow(options) {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      const settings = options || {};
      if (localProtection) {
        throw new Error('Onay bekleyen bir kayıt var. Önce kayıt inceleme penceresinden onaylayın veya iptal edin.');
      }
      if (!user) throw new Error('Önce HasatDefter hesabıyla giriş yapın.');

      // A previous failed/offline save deliberately protects the local snapshot.
      // The regular sign-in path will not overwrite it with cloud data. A user
      // initiated recovery sync may now fetch the latest cloud revision and
      // upload that protected local snapshot using the revision-checked RPC.
      if (!cloudInitialized && localDirty && settings.allowPendingLocal === true) {
        const epoch = sessionEpoch;
        const userId = user.id;
        publishStatus('loading', 'Buluttaki son sürüm kontrol ediliyor; cihazdaki kayıt korunuyor…');
        const { data, error } = await client
          .from(CONFIG.table)
          .select('payload,revision,updated_at')
          .eq('user_id', userId)
          .maybeSingle();
        if (!isCurrentSession(epoch, userId)) return { skipped: true, stale: true };
        if (error) throw error;
        if (!data || !data.payload || typeof data.payload !== 'object') {
          throw new Error('Bulutta karşılaştırılacak ana kayıt bulunamadı. Yerel veriyi korudum; otomatik üzerine yazma yapılmadı.');
        }
        const localSchema = Number(getState() && getState().schemaVersion) || 0;
        const cloudSchema = Number(data.payload.schemaVersion) || 0;
        if (cloudSchema > localSchema) {
          throw new Error(`Bulut verisi daha yeni bir şema kullanıyor (${cloudSchema}). Yerel uygulamanın ${localSchema}. şemasıyla üzerine yazma engellendi.`);
        }
        revision = Number(data.revision) || 0;
        cloudInitialized = true;
        publishStatus('syncing', `Bulutun ${revision}. sürümü doğrulandı. Bu cihazdaki bekleyen kayıtlar yeni sürüm olarak aktarılıyor…`);
      }
      return saveNow();
    }

    function dispose() {
      disposed = true;
      localProtection = false;
      sessionEpoch += 1;
      user = null;
      cloudInitialized = false;
      clearPendingSave();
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
      protectLocalChanges,
      releaseLocalProtection,
      isSignedIn: () => !!user,
      getUser: () => user,
      getRevision: () => revision,
      getSyncState: () => ({
        localDirty,
        localProtection,
        cloudInitialized,
        revision,
        requiresManualRecovery: !!user && localDirty && !cloudInitialized
      })
    };
  }

  return { create, config: CONFIG };
});

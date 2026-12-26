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
    localDirtyMarkerKey: 'hasatdefter_bulut_v1_cloud_dirty',
    localBaseKey: 'hasatdefter_bulut_v1_cloud_base'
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
    // Bozuk yerel kayıtta uygulama kilitlidir: ekrandaki boş durum ne korunur ne de buluta gönderilir.
    const isLocalUsable = typeof opts.isLocalUsable === 'function' ? opts.isLocalUsable : () => true;
    const keepCopy = typeof opts.keepCopy === 'function' ? opts.keepCopy : () => {};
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
    // Yerel kaydın hangi bulut sürümünden türediği. Bulut hâlâ o sürümdeyse bekleyen değişiklik
    // sorulmadan gönderilebilir; değilse iki cihaz ayrı ayrı kayıt yapmıştır ve kullanıcı seçer.
    const baseKey = String(opts.baseKey || CONFIG.localBaseKey);
    function readBase(userId) {
      try {
        const base = JSON.parse(dirtyStorage && dirtyStorage.getItem(baseKey) || 'null');
        return base && base.user === userId && Number.isFinite(Number(base.revision)) ? Number(base.revision) : null;
      } catch (_) { return null; }
    }
    function setRevision(value) {
      revision = Number(value) || 0;
      if (!user) return;
      try { if (dirtyStorage) dirtyStorage.setItem(baseKey, JSON.stringify({ user: user.id, revision })); } catch (_) {}
    }
    function forgetBase() {
      try { if (dirtyStorage) dirtyStorage.removeItem(baseKey); } catch (_) {}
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
    let localChangeVersion = 0;
    // İki cihaz ayrı kayıt yaptı; kullanıcı seçene kadar hiçbir taraf yazılmaz.
    let conflict = false;
    let retryTimer = null;
    let retryCount = 0;
    let resuming = false;
    // Yanıtı gelmeyen son gönderim: bulutta aynı içerik bulunursa çakışma değil, bu cihazın kaydıdır.
    let unansweredPayload = null;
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

    // Bulut anahtar sırasını değiştirebilir; içerik karşılaştırması sıradan bağımsızdır.
    function sameContent(a, b) {
      const text = source => JSON.stringify(cleanPayload(source), (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
      return !!a && !!b && text(a) === text(b);
    }

    function markClean() {
      localDirty = false;
      unansweredPayload = null;
      clearDirtyMarker();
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
      // by the snapshot that just arrived. It is uploaded only when the cloud is
      // still at the revision it was based on; otherwise the user chooses.
      if ((localDirty || readDirtyMarker()) && isLocalUsable() && data && data.payload && typeof data.payload === 'object') {
        localDirty = true;
        const cloudRevision = Number(data.revision) || 0;
        const unchanged = sameContent(data.payload, getState());
        if (!unchanged && readBase(userId) !== cloudRevision && !sameContent(data.payload, unansweredPayload)) {
          markConflict('Bu cihazda buluta gitmemiş kayıt var, bulut da bu arada değişti. Hangisinin geçerli olacağını seçin.');
          return false;
        }
        setRevision(cloudRevision);
        cloudInitialized = true;
        conflict = false;
        subscribeRealtime(epoch, userId);
        if (unchanged) {
          markClean();
          publishStatus('connected', 'Tüm değişiklikler buluta kaydedildi.');
        } else await saveNow();
        return true;
      }

      if (data && data.payload && typeof data.payload === 'object') {
        const incomingRevision = Number(data.revision) || 0;
        // Allow a successful migration callback to schedule its normalized state
        // for upload, but roll this back if applying the payload fails.
        cloudInitialized = true;
        const versionBefore = localChangeVersion;
        try {
          applyState(data.payload, { source: 'cloud', revision: incomingRevision, updatedAt: data.updated_at });
        } catch (error) {
          cloudInitialized = false;
          throw error;
        }
        if (!isCurrentSession(epoch, userId)) return false;
        setRevision(incomingRevision);
        conflict = false;
        if (localChangeVersion === versionBefore) markClean();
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
      let interrupted = false;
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
            setRevision(incomingRevision);
            return;
          }
          // A peer update must not overwrite edits that have not yet been
          // accepted by the revision-checked save RPC.
          if (localDirty) {
            // Aynı tarayıcının diğer sekmesi gönderdi; bu sekmenin kaydı onun üzerine yazıldığından çakışma değildir.
            if ((readBase(userId) || 0) >= incomingRevision) return;
            markConflict('Başka cihazda yeni kayıt var ve bu cihazdaki son değişiklik henüz gönderilmedi. Hangisinin geçerli olacağını seçin.');
            return;
          }
          // Aynı tarayıcının diğer sekmesi göndermeyi bekliyor; bu sekme kaydı ondan alır.
          if (readDirtyMarker()) return;
          applyingRemote = true;
          try {
            applyState(row.payload, { source: 'realtime', revision: incomingRevision, updatedAt: row.updated_at });
            if (isCurrentSession(epoch, userId)) {
              setRevision(incomingRevision);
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
          if (status === 'SUBSCRIBED') {
            if (!localDirty) publishStatus('connected', 'Bulut eşitlemesi aktif.');
            // Kesinti sırasında diğer cihazın yaptığı kayıt yayınla gelmez; bir kez sorulur.
            if (interrupted) { interrupted = false; resume(); }
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            interrupted = true;
            if (!conflict) publishStatus('warning', 'Canlı eşitleme bağlantısı kesildi; yeniden bağlanılıyor.');
          }
        });
    }

    let saveInFlight = null;
    const OFFLINE_MESSAGE = 'Buluta ulaşılamadı; kayıtlar bu cihazda güvende. Bağlantı gelince kendiliğinden gönderilecek.';

    function markConflict(message) {
      conflict = true;
      clearPendingSave();
      publishStatus('conflict', message);
    }

    // Bağlantı kesintisinde gönderilemeyen değişiklik kendiliğinden yeniden denenir.
    function scheduleRetry() {
      if (disposed || conflict || !user || retryTimer) return;
      retryTimer = setTimeout(() => { retryTimer = null; resume(); }, Math.min(300000, 15000 * 2 ** retryCount));
      if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
      retryCount += 1;
    }

    // Uygulama öne gelince veya internet dönünce: bekleyen kaydı gönderir, bekleyen yoksa yeniyi alır.
    async function resume() {
      if (disposed || conflict || applyingRemote || saveInFlight || saveTimer || resuming) return;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      const epoch = sessionEpoch;
      resuming = true;
      try {
        if (!user) {
          const { data } = await client.auth.getSession();
          if (data && data.session) await handleSession(data.session);
        } else if (!cloudInitialized) await loadCloudState(user, epoch);
        else if (localDirty || readDirtyMarker()) { localDirty = true; await saveNow(); }
        else await pullIfNewer(epoch);
        retryCount = 0;
      } catch (error) {
        if (epoch !== sessionEpoch || disposed) return;
        if (!conflict) publishStatus('warning', OFFLINE_MESSAGE);
        scheduleRetry();
      } finally {
        resuming = false;
      }
    }

    async function pullIfNewer(epoch) {
      const targetUser = user;
      const { data, error } = await client.from(CONFIG.table).select('revision').eq('user_id', targetUser.id).maybeSingle();
      if (!isCurrentSession(epoch, targetUser.id)) return;
      if (error) throw error;
      if (data && Number(data.revision) > Math.max(revision, readBase(targetUser.id) || 0) && !localDirty) await loadCloudState(targetUser, epoch);
      else publishStatus('connected', 'Bulut eşitlemesi aktif.');
    }

    async function performSaveNow(epoch, attempt = 0) {
      const targetUser = user;
      const userId = targetUser && targetUser.id;
      if (!userId) throw new Error('Önce HasatDefter hesabıyla giriş yapın.');
      if (!isCurrentSession(epoch, userId)) return { skipped: true, stale: true };
      if (!cloudInitialized) throw new Error('Bulutta henüz ana kayıt yok. Eski cihaz verisi otomatik veya elle üzerine yazılamaz; önce doğru bulut yedeği belirlenmelidir.');
      if (applyingRemote) return { skipped: true };
      if (conflict) throw conflictError();
      if (!isLocalUsable()) throw new Error('Bu cihazdaki kayıt okunamıyor; buluta gönderilmedi. Önce buluttaki kaydı veya bir yedeği yükleyin.');
      const savingVersion = localChangeVersion;
      // Sekmeler yerel kaydı paylaşır; diğer sekmenin gönderdiği sürüm bu sekme için de temeldir.
      const expectedRevision = Math.max(revision, readBase(userId) || 0);
      publishStatus('syncing', 'Değişiklikler buluta aktarılıyor…');
      const payload = cleanPayload(getState());
      const previousPayload = unansweredPayload;
      unansweredPayload = payload;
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
          // Önceki gönderim ulaşmış ama yanıtı kaybolmuş ya da aynı tarayıcının diğer sekmesi göndermiş olabilir.
          let row;
          try {
            row = await readCloudRow();
          } catch (readError) {
            if (epoch === sessionEpoch) publishStatus('warning', OFFLINE_MESSAGE);
            throw readError;
          }
          const cloudRevision = Number(row.revision) || 0;
          const sent = sameContent(row.payload, payload);
          if (attempt < 3 && (sent || sameContent(row.payload, previousPayload) || (readBase(userId) || 0) > expectedRevision)) {
            if (sent || (readBase(userId) || 0) <= expectedRevision) setRevision(cloudRevision);
            if (sent && localChangeVersion === savingVersion) {
              markClean();
              publishStatus('connected', 'Tüm değişiklikler buluta kaydedildi.');
              return { revision };
            }
            return performSaveNow(epoch, attempt + 1);
          }
          markConflict('Başka bir cihaz daha yeni kayıt yaptı. Hiçbir kayıt silinmedi; hangisinin geçerli olacağını seçin.');
          throw conflictError();
        }
        if (/fetch|network|load failed|timeout/i.test(message)) publishStatus('warning', OFFLINE_MESSAGE);
        else publishStatus('error', `Bulut kaydı başarısız: ${message}`);
        throw error;
      }
      unansweredPayload = null;
      const saved = Array.isArray(data) ? data[0] : data;
      setRevision(saved && saved.revision !== undefined ? Number(saved.revision) || expectedRevision : expectedRevision);
      retryCount = 0;
      cloudInitialized = true;
      if (localChangeVersion === savingVersion) markClean();
      publishStatus(localDirty ? 'syncing' : 'connected',
        localDirty ? 'Yeni yerel değişiklikler sıraya alındı.' : 'Tüm değişiklikler buluta kaydedildi.');
      return saved;
    }

    function conflictError() {
      const error = new Error('İki cihazda farklı kayıt var. Bulut penceresinden hangisinin geçerli olacağını seçin.');
      error.code = 'STATE_CONFLICT';
      return error;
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
          if (epoch === sessionEpoch) scheduleRetry();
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

    function scheduleSave() {
      if (applyingRemote || disposed) return;
      localDirty = true;
      localChangeVersion += 1;
      writeDirtyMarker();
      if (!user || !cloudInitialized || conflict) return;
      clearPendingSave();
      const epoch = sessionEpoch;
      const userId = user.id;
      publishStatus('syncing', 'Değişiklikler sıraya alındı…');
      saveTimer = setTimeout(() => {
        saveTimer = null;
        if (!isCurrentSession(epoch, userId)) return;
        saveNow().catch(error => {
          if (!isCurrentSession(epoch, userId)) return;
          console.warn('HasatDefter bulut eşitlemesi ertelendi:', error);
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
      conflict = false;
      onUser(user);

      if (!nextUser) {
        publishStatus('local', 'Bu cihazda kayıt; bulut hesabına giriş yapılmadı.');
        return;
      }
      try {
        await loadCloudState(nextUser, epoch);
      } catch (error) {
        if (isCurrentSession(epoch, nextUserId) && !conflict) {
          if (/fetch|network|load failed|timeout/i.test(String(error && error.message))) publishStatus('warning', OFFLINE_MESSAGE);
          else publishStatus('error', `Bulut verisi alınamadı: ${error.message || 'Bağlantı hatası'}`);
          scheduleRetry();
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

    async function syncNow() {
      clearPendingSave();
      if (!user) throw new Error('Önce HasatDefter hesabıyla giriş yapın.');
      if (conflict) throw conflictError();
      const epoch = sessionEpoch;
      // Bekleyen kayıt yoksa eski ekranı göndermek yerine buluttaki yeni kayıt alınır.
      if (!cloudInitialized) await loadCloudState(user, sessionEpoch);
      else if (localDirty || readDirtyMarker()) { localDirty = true; await saveNow(); }
      else await pullIfNewer(sessionEpoch);
      if (epoch !== sessionEpoch) return;
      if (conflict) throw conflictError();
      if (user && !cloudInitialized) throw new Error('Bulutta henüz ana kayıt yok. Bu cihazdaki kayıt korunuyor.');
    }

    // Uygulama arka plana geçerken bekleme süresi dolmamış kayıt hemen gönderilir.
    function flush() {
      if (!saveTimer) return;
      clearPendingSave();
      saveNow().catch(error => console.warn('HasatDefter bulut eşitlemesi ertelendi:', error));
    }

    async function readCloudRow() {
      const epoch = sessionEpoch;
      if (!user) throw new Error('Önce HasatDefter hesabıyla giriş yapın.');
      const { data, error } = await client
        .from(CONFIG.table)
        .select('payload,revision,updated_at')
        .eq('user_id', user.id)
        .maybeSingle();
      if (epoch !== sessionEpoch || disposed) throw new Error('Oturum değişti; işlemi yeniden başlatın.');
      if (error) throw error;
      if (!data || !data.payload || typeof data.payload !== 'object') throw new Error('Bulutta karşılaştırılacak kayıt bulunamadı. Bu cihazdaki kayıt korunuyor.');
      return data;
    }

    // Kullanıcının seçtiği taraf geçerli olur; diğer taraf önce bu cihaza güvenlik kopyası olarak yazılır.
    // `revisionSeen` kullanıcının baktığı sürümdür: arada yeni kayıt geldiyse seçim uygulanmaz.
    async function resolveConflict(choice, revisionSeen) {
      if (choice !== 'cloud' && choice !== 'device') throw new Error('Geçersiz seçim.');
      const row = await readCloudRow();
      const incomingRevision = Number(row.revision) || 0;
      if (revisionSeen !== undefined && Number(revisionSeen) !== incomingRevision) throw new Error('Bulut bu arada yeniden değişti. Farkları yeniden inceleyin.');
      const epoch = sessionEpoch;
      if (choice === 'cloud') {
        const versionBefore = localChangeVersion;
        cloudInitialized = true;
        conflict = false;
        try {
          applyState(row.payload, { source: 'cloud', revision: incomingRevision, updatedAt: row.updated_at });
        } catch (error) {
          cloudInitialized = false;
          conflict = true;
          throw error;
        }
        if (localChangeVersion === versionBefore) markClean();
        setRevision(incomingRevision);
        publishStatus('connected', 'Buluttaki kayıt bu cihaza alındı.');
      } else {
        if (!isLocalUsable()) throw new Error('Bu cihazdaki kayıt okunamıyor; buluta gönderilemez.');
        const localSchema = Number(getState() && getState().schemaVersion) || 0;
        const cloudSchema = Number(row.payload.schemaVersion) || 0;
        if (cloudSchema > localSchema) throw new Error('Buluttaki kayıt daha yeni bir uygulama sürümüne ait. Önce bu cihazdaki uygulamayı yenileyin.');
        keepCopy(row.payload);
        conflict = false;
        cloudInitialized = true;
        localDirty = true;
        writeDirtyMarker();
        setRevision(incomingRevision);
        await saveNow();
      }
      if (user && isCurrentSession(epoch, user.id) && !channel) subscribeRealtime(epoch, user.id);
    }

    function dispose() {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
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
      resume,
      flush,
      forgetBase,
      readCloudRow,
      resolveConflict,
      isSignedIn: () => !!user,
      getUser: () => user,
      getRevision: () => revision,
      getSyncState: () => ({
        localDirty,
        conflict,
        cloudInitialized,
        revision
      })
    };
  }

  return { create, config: CONFIG };
});

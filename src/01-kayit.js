    // Durum, kayıt, geri alma ve güvenlik kopyaları. Boş kayıt ve veri göçü defterdedir (src/ledger/05-veri-gocu.js).

    const STORAGE_KEY = 'hasatdefter_bulut_v1';
    const DEFAULT_OIL_KG_PER_LITRE = HasatLogic.DEFAULT_OIL_KG_PER_LITRE;
    const DEFAULT_STATE = HasatLedger.defaultState(new Date());

    const PRESETS = {
      oil5: { raw: 1550, pack: 145, label: 18, shipping: 135, price: 2350 },
      oil3: { raw: 930, pack: 95, label: 15, shipping: 115, price: 1490 },
      fig1: { raw: 460, pack: 55, label: 12, shipping: 95, price: 790 },
      walnut1: { raw: 390, pack: 45, label: 12, shipping: 95, price: 690 }
    };

    function normalizeState(parsed) { return HasatLedger.normalizeState(parsed, new Date()); }
    function loadState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return normalizeState(DEFAULT_STATE);
        const parsed = JSON.parse(raw);
        // Keep a raw snapshot before the schema 12 product-ID migration.
        if (parsed && Number(parsed.schemaVersion || 0) < 12) {
          try {
            const backupKey = `${STORAGE_KEY}_migration_v12`;
            if (!localStorage.getItem(backupKey)) localStorage.setItem(backupKey, raw);
          } catch (backupError) {
            console.warn('Geçiş yedeği oluşturulamadı; mevcut kayıt yine de yükleniyor.', backupError);
          }
        }
        const normalized = normalizeState(parsed);
        if (Number(parsed && parsed.schemaVersion) < 12 || normalized.procurementStockLinkMigration === true) {
          try {
            const backupKey = `${STORAGE_KEY}_migration_v12`;
            if (!localStorage.getItem(backupKey)) localStorage.setItem(backupKey, raw);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
          } catch (migrationSaveError) {
            console.warn('Geçiş verisi kaydedilemedi; ham geçiş yedeği korunuyor.', migrationSaveError);
          }
        }
        return normalized;
      } catch (err) {
        // Keep the damaged payload available for manual recovery rather than overwriting it.
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) writeSafetyBackup('_recovery_', raw);
        } catch (_) {}
        window.__hasatStateRecoveryNeeded = stateUnreadable = true;
        return normalizeState(DEFAULT_STATE);
      }
    }

    // Yerel kayıt okunamadıysa ekrandaki boş durum gerçek kayıt değildir: yedeklenmez, buluta gönderilmez.
    let stateUnreadable = false;
    let committedStateSnapshot = null;
    // Bu sekmenin bildiği son yerel kayıt. Depodaki metin farklıysa başka sekme yazmıştır; üzerine yazılmaz.
    let storedStateText = null;
    // Son kayıttan önceki durum; bildirimdeki "Geri al" yalnız bildirim ekrandayken bunu geri yükler.
    let undoPoint = null;
    let saveTurnOpen = false, saveTurnToast = '', saveFailure = '';

    // Süzgeç gibi görünüm tercihleri iş kaydı değildir: buluta yazım başlatmaz, geri alınmaz.
    function setViewPreference(key, value) {
      adoptStoredState();
      for (const book of [state, committedStateSnapshot, undoPoint && undoPoint.before]) if (book) book[key] = value;
      persistCommittedLocally();
    }
    function persistCommittedLocally() {
      if (window.__hasatStateRecoveryNeeded || !committedStateSnapshot || storedElsewhere()) return;
      try { writeStoredState(JSON.stringify(committedStateSnapshot)); } catch (error) { console.warn('Yerel kayıt yenilenemedi:', error); }
    }
    function storedElsewhere() {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw !== null && storedStateText !== null && raw !== storedStateText;
    }
    function writeStoredState(text) {
      storeWithRoom(STORAGE_KEY, text);
      storedStateText = text;
    }
    // Aynı tarayıcıda açık ikinci sekmenin kaydını bu sekmeye alır; eski ekran yeni kaydı ezemez.
    function adoptStoredState() {
      if (window.__hasatStateRecoveryNeeded || !storedElsewhere()) return false;
      const raw = localStorage.getItem(STORAGE_KEY);
      try { state = normalizeState(JSON.parse(raw)); } catch (error) { console.error('Diğer sekmenin kaydı okunamadı:', error); return false; }
      storedStateText = raw;
      committedStateSnapshot = structuredClone(state);
      dropUndo();
      renderAfterCloudLoad();
      return true;
    }

    // Güvenlik kopyaları sınırsız birikirse tarayıcı alanı dolar ve bulut eşitlemesi kilitlenir.
    // Her türden yalnızca en yeni birkaç kopya tutulur; yer yoksa en eskiler silinip yeniden denenir.
    const BACKUP_KINDS = { _before_cloud_: 3, _cloud_payload_before_v12_: 2, _before_import_: 3, _recovery_: 3, _conflict_: 3 };
    const BACKUP_LABELS = { _before_cloud_: 'Bulut kaydı alınmadan önce', _cloud_payload_before_v12_: 'Eski biçimli bulut kaydı', _before_import_: 'Yedek yüklenmeden önce', _recovery_: 'Okunamayan kayıt', _conflict_: 'Çakışmada seçilmeyen bulut kaydı' };
    function backupKeys(kind) {
      const prefix = STORAGE_KEY + kind, keys = [];
      for (let i = 0; i < (localStorage.length || 0); i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(prefix)) keys.push(key);
      }
      return keys.sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)));
    }
    function storeWithRoom(key, text) {
      try {
        localStorage.setItem(key, text);
      } catch (error) {
        for (const other of Object.keys(BACKUP_KINDS)) backupKeys(other).slice(0, -1).forEach(item => localStorage.removeItem(item));
        localStorage.setItem(key, text);
      }
    }
    function writeSafetyBackup(kind, text) {
      const existing = backupKeys(kind);
      if (existing.length && localStorage.getItem(existing[existing.length - 1]) === text) return;
      storeWithRoom(`${STORAGE_KEY}${kind}${Date.now()}`, text);
      backupKeys(kind).slice(0, -BACKUP_KINDS[kind]).forEach(item => localStorage.removeItem(item));
    }

    function saveState() {
      if (window.__hasatStateRecoveryNeeded) {
        showToast('Kayıt güvenlik kilidinde. Önce bozuk veriyi kurtarma kopyasından veya geçerli bir yedek dosyasından geri yükleyin; mevcut kayıt üzerine yazılmadı.');
        return false;
      }
      if (storedElsewhere()) return failSave('Bu kayıt az önce başka bir sekmede değişti; işleminiz kaydedilmedi. Ekran yenilendi, işlemi yeniden yapın.', adoptStoredState);
      const before = committedStateSnapshot;
      try {
        writeStoredState(JSON.stringify(state));
      } catch (error) {
        console.error('HasatDefter kayıt hatası:', error);
        const full = /quota/i.test(String(error && error.name) + String(error && error.message)) || (error && error.code === 22);
        return failSave(full ? 'Bu cihazın kayıt alanı doldu; değişiklik kaydedilmedi. Bulut ve Yedek penceresinden yedek indirin, sonra eski güvenlik kopyalarını silin.'
          : 'Değişiklik bu cihaza yazılamadı ve kaydedilmedi. Önceki kayıt korunuyor.', restoreCommittedState);
      }
      committedStateSnapshot = structuredClone(state);
      if (window.hasatCloudSync) window.hasatCloudSync.scheduleSave();
      if (!saveTurnOpen) {
        // Tek işlem birden çok kez kaydedebilir; geri alma hep işlemin başına döner.
        saveTurnOpen = true; saveTurnToast = '';
        undoPoint = { before };
        setTimeout(closeSaveTurn, 0);
      }
      return true;
    }
    // Defterin (HasatLedger) yanıtını uygular: reddin gerekçesini gösterir veya yeni kaydı yazıp ekranı tazeler.
    // Kayıt yazılamazsa önceki kayda döner. saved, yalnız kayıt yazıldıysa ekran tazelenmeden önce çalışır.
    // refresh: stok ve paraya dokunmayan küçük kayıtlarda bütün listeler yerine yalnız gereken bölüm tazelenir.
    function commitResult(result, saved, refresh = renderRecords) {
      if (!result.ok) { if (result.message) showToast(result.message); return false; }
      const previousState = state;
      state = result.state;
      if (!saveState()) { state = previousState; refresh(); return false; }
      if (saved) saved();
      refresh();
      if (result.message) showToast(result.message);
      return true;
    }
    // Kayıttan türetilen değişiklik (hafta kapanışı): geri alınmaz ve bulut yazımı başlatmaz, sonraki kayıtla eşitlenir.
    function keepDerived(result) {
      if (!result.ok) return false;
      state = result.state;
      committedStateSnapshot = structuredClone(state);
      persistCommittedLocally();
      return true;
    }
    function closeSaveTurn() {
      saveTurnOpen = false;
      if (undoPoint && !saveTurnToast) showToast('Kaydedildi.', true);
    }
    function failSave(message, recover) {
      showToast(message);
      saveFailure = message;
      setTimeout(() => { recover(); saveFailure = ''; }, 0);
      return false;
    }
    function restoreCommittedState() {
      state = structuredClone(committedStateSnapshot);
      renderAfterCloudLoad();
    }
    function dropUndo() {
      undoPoint = null;
      document.getElementById('undoSaveBtn')?.classList.add('hidden');
    }
    function undoLastSave() {
      const point = undoPoint;
      if (!point || adoptStoredState()) return;
      state = structuredClone(point.before);
      const saved = saveState();
      saveTurnToast = 'geri alındı';
      dropUndo();
      if (!saved) return;
      renderAfterCloudLoad();
      showToast('Son işlem geri alındı.');
    }

    let state = loadState();
    committedStateSnapshot = structuredClone(state);
    storedStateText = localStorage.getItem(STORAGE_KEY);
    let dailyAnalyticsChart = null;

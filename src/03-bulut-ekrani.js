    // Bulut durumu, çakışma seçimi ve güvenlik kopyaları ekranı.

    let editingProcId = null;
    let editingProductId = null;
    let editingOrderId = null;

    let cloudSyncStatus = { state: 'local', message: 'Bu cihazda kayıt; bulut hesabına giriş yapılmadı.' };
    let cloudSyncUser = null;

    function updateCloudUI(status, user) {
      if (status) cloudSyncStatus = status;
      if (user !== undefined) cloudSyncUser = user;
      const signedIn = !!cloudSyncUser;
      const badge = document.getElementById('syncBadge');
      const statusText = document.getElementById('cloudSyncStatusText');
      const authMessage = document.getElementById('cloudAuthMessage');
      const signedOutPanel = document.getElementById('cloudSignedOutPanel');
      const signedInPanel = document.getElementById('cloudSignedInPanel');
      const userLabel = document.getElementById('cloudUserLabel');
      const state = cloudSyncStatus.state || 'local';
      const sync = window.hasatCloudSync?.getSyncState?.() || {};
      const syncButton = document.getElementById('cloudSyncNowBtn');
      let label = 'Bu cihazda kayıt';
      if (state === 'loading') label = 'Bulut yükleniyor';
      else if (state === 'syncing') label = 'Eşitleniyor';
      else if (state === 'connected') label = 'Buluta bağlı';
      else if (state === 'warning') label = 'Bağlantı uyarısı';
      else if (state === 'conflict') label = 'Seçiminiz bekleniyor';
      else if (state === 'error') label = 'Bulut hatası';
      if (syncButton) {
        syncButton.classList.toggle('hidden', !!sync.conflict);
        syncButton.textContent = sync.localDirty ? 'Bekleyen kaydı şimdi gönder' : 'Şimdi eşitle';
      }
      document.getElementById('cloudConflictPanel').classList.toggle('hidden', !sync.conflict);
      if (!sync.conflict) conflictView = null;
      else if (!conflictView && openModal() === 'cloudModal') loadConflictView();
      renderStorageNotice();
      if (badge) {
        badge.textContent = signedIn ? label : 'Bu cihazda kayıt';
        badge.title = signedIn ? (cloudSyncStatus.message || 'HasatDefter bulut hesabı bağlı.') : 'Bu cihazda yerel kayıt. Bulut için hesabınıza giriş yapın.';
        badge.classList.toggle('bg-olive-100', state === 'connected' && signedIn);
        badge.classList.toggle('text-olive-800', state === 'connected' && signedIn);
        badge.classList.toggle('bg-amberwarm-100', signedIn && ['warning', 'error', 'conflict'].includes(state));
        badge.classList.toggle('text-amberwarm-700', signedIn && ['warning', 'error', 'conflict'].includes(state));
      }
      if (statusText) statusText.textContent = signedIn ? label : 'Giriş yapılmadı · Bu cihazda kayıt';
      if (authMessage && cloudSyncStatus.message) authMessage.textContent = cloudSyncStatus.message;
      if (signedOutPanel) signedOutPanel.classList.toggle('hidden', signedIn);
      if (signedInPanel) signedInPanel.classList.toggle('hidden', !signedIn);
      if (userLabel) userLabel.textContent = signedIn ? `Bağlı hesap: ${cloudSyncUser.email || 'HasatDefter hesabı'}` : '';
    }

    // Kullanıcının karar vermesi gereken iki durum telefonda da görünür; rozet dar ekranda gizlidir.
    function renderStorageNotice() {
      const conflict = !!window.hasatCloudSync?.getSyncState?.().conflict, locked = !!window.__hasatStateRecoveryNeeded;
      document.getElementById('storageNotice').classList.toggle('hidden', !conflict && !locked);
      document.getElementById('storageNoticeText').textContent = locked
        ? (stateUnreadable ? 'Bu cihazdaki kayıt okunamadı; bozuk hâli saklandı. Buluttaki kaydı veya bir yedeği yükleyene kadar yeni kayıt yapılamaz.'
          : 'Buluttaki kayıt bu sürümle açılamıyor. Uygulamayı kapatıp yeniden açın; o zamana kadar bu cihazda kayıt yapılamaz.')
        : 'Bu cihazda ve başka bir cihazda farklı kayıt var. Hangisinin geçerli olacağını seçene kadar bulut eşitlemesi durur.';
    }

    // İki cihaz çakışınca fark, bulut sürümü üzerinden bir kez okunur; seçim o sürüme bağlıdır.
    let conflictView = null;
    async function loadConflictView() {
      const view = conflictView = { revision: null }, info = document.getElementById('cloudConflictInfo'), list = document.getElementById('cloudConflictList');
      const buttons = ['useDeviceBtn', 'useCloudBtn'].map(id => document.getElementById(id));
      buttons.forEach(button => { button.disabled = true; });
      list.innerHTML = ''; info.textContent = 'Farklar okunuyor…';
      try {
        const row = await window.hasatCloudSync.readCloudRow();
        if (conflictView !== view) return;
        const rows = stateDiffLines(normalizeState(structuredClone(row.payload)), state);
        list.innerHTML = rows.slice(0, 40).map(line => '<li>' + escapeHtml(line) + '</li>').join('');
        info.textContent = (row.updated_at ? 'Buluttaki son kayıt: ' + new Date(row.updated_at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }) + '. ' : '')
          + (rows.length ? rows.length + ' fark var' + (rows.length > 40 ? '; ilk 40 tanesi gösteriliyor.' : '.') + ' Okun solunda buluttaki, sağında bu cihazdaki değer yazar.' : 'Kayıtlar arasında görünür bir fark yok; ikisini de seçebilirsiniz.');
        view.revision = Number(row.revision) || 0;
        buttons.forEach(button => { button.disabled = false; });
      } catch (error) {
        if (conflictView !== view) return;
        conflictView = null;
        info.textContent = 'Farklar okunamadı: ' + (error.message || 'Bağlantı hatası') + ' Pencereyi kapatıp yeniden açın.';
      }
    }
    async function resolveCloudConflict(choice) {
      if (!conflictView || conflictView.revision === null) return;
      const buttons = ['useDeviceBtn', 'useCloudBtn'].map(id => document.getElementById(id));
      buttons.forEach(button => { button.disabled = true; });
      try {
        await window.hasatCloudSync.resolveConflict(choice, conflictView.revision);
        renderSafetyCopies();
        showToast(choice === 'cloud' ? 'Buluttaki kayıt alındı. Bu cihazdaki eski hâli güvenlik kopyalarında.' : 'Bu cihazdaki kayıt buluta gönderildi. Buluttaki eski hâli güvenlik kopyalarında.');
      } catch (error) {
        showToast(error.message || 'Seçim uygulanamadı.');
        conflictView = null;
        if (window.hasatCloudSync.getSyncState().conflict) loadConflictView();
      }
      updateCloudUI();
    }
    document.getElementById('useDeviceBtn').addEventListener('click', () => resolveCloudConflict('device'));
    document.getElementById('useCloudBtn').addEventListener('click', () => resolveCloudConflict('cloud'));
    document.getElementById('storageNoticeBtn').addEventListener('click', openCloudWindow);
    function openCloudWindow() {
      renderSafetyCopies();
      document.getElementById('safetyCopies').open = !!window.__hasatStateRecoveryNeeded;
      setModalOpen('cloudModal', true);
      updateCloudUI();
    }

    // Cihazdaki güvenlik kopyaları: listelenir, geri yüklenir, dosyaya indirilir veya silinir.
    function renderSafetyCopies() {
      const copies = Object.keys(BACKUP_KINDS).flatMap(kind => backupKeys(kind).map(key => ({ key, kind, at: Number(key.slice((STORAGE_KEY + kind).length)) }))).sort((a, b) => b.at - a.at);
      const button = (action, key, label) => '<button type="button" data-copy-' + action + '="' + escapeHtml(key) + '">' + label + '</button>';
      document.getElementById('safetyCopyList').innerHTML = copies.length ? copies.map(copy => '<div class="safety-copy"><p><strong>' + escapeHtml(new Date(copy.at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })) + '</strong>' + escapeHtml(BACKUP_LABELS[copy.kind]) + '</p><div>'
        + button('restore', copy.key, 'Geri yükle') + button('save', copy.key, 'İndir') + button('delete', copy.key, 'Sil') + '</div></div>').join('') : '<p>Henüz güvenlik kopyası yok.</p>';
    }
    document.getElementById('safetyCopyList').addEventListener('click', event => {
      const { copyRestore, copySave, copyDelete } = event.target.closest('button')?.dataset || {}, key = copyRestore || copySave || copyDelete;
      const text = key && localStorage.getItem(key);
      if (!text) return;
      if (copySave) { downloadText(text, 'hasatdefter-guvenlik-kopyasi-' + key.split('_').pop() + '.json'); return; }
      if (copyDelete) {
        if (!confirm('Bu güvenlik kopyası silinsin mi? Güncel kayıtlarınız etkilenmez.')) return;
        localStorage.removeItem(key);
      } else {
        if (!confirm('Güncel kayıtların yerine bu kopya geçsin mi? Güncel hâli de güvenlik kopyası olarak saklanır.')) return;
        restoreBackup(text);
      }
      renderSafetyCopies();
    });

    function renderAfterCloudLoad() {
      // Açık düzeltme penceresi eski kayda bağlıdır; yenilenen kayıtta sessizce boşa çalışmasın.
      if (openModal() === 'formDialog') { setModalOpen('formDialog', false); showToast('Kayıtlar yenilendi; açık pencere kapatıldı. İşlemi yeniden açın.'); }
      renderAll();
      renderProductCatalog();
      renderProductSelectors();
      renderCustomerSelect();
      syncListPriceInputs();
      renderProcurements();
      renderPackagingCosts();
      renderCostManagement();
      renderWasteLog();
      renderCustomerAnalytics();
      renderRemindersUI();
      renderWeeklyClosing();
      renderReport();
      renderAiAdvisor();
      renderAiSourceReport();
      renderConsignments();
      syncOrderPackagingUI();
      renderOrders();
    }

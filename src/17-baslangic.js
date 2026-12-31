    document.getElementById('pkgAddForm').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('pkgNewName').value.trim();
      const cost = Math.max(0, parseFloat(document.getElementById('pkgNewCost').value) || 0);
      const qty = Math.max(0, parseInt(document.getElementById('pkgNewQty').value, 10) || 0);
      if (!name) return;
      state.pkgCosts[name] = cost;
      fillMissingGlassLitreCost();
      const previousQty = Number(state.pkgStock[name]) || 0;
      state.pkgStock[name] = previousQty + qty;
      if (qty > 0) {
        state.packageStockAdjustments = Array.isArray(state.packageStockAdjustments) ? state.packageStockAdjustments : [];
        state.packageStockAdjustments.push({
          id: 'pkg_adj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          date: new Date().toISOString(),
          name,
          previousQty,
          newQty: state.pkgStock[name],
          delta: qty,
          source: 'package_type_opening_or_addition'
        });
      }
      saveState();
      renderAll();
      renderPackagingCosts();
      const idleFold = document.querySelector('.pkg-unused');
      if (idleFold && !(state.pkgStock[name] > 0)) idleFold.open = true;
      e.target.reset();
      document.getElementById('pkgAddFold').open = false;
      showToast('Ambalaj kalemi eklendi/güncellendi.');
    });



    ['dailyMetricSelect', 'dailyChartType'].forEach(id => {
      const control = document.getElementById(id);
      if (control) control.addEventListener('change', renderDailySalesAnalytics);
    });
    bindCostManagement(); renderCostManagement(); renderAnalysisQuestions();

    window.addEventListener('load', () => {
      if (window.lucide) window.lucide.createIcons();
      renderAll();
      renderProductCatalog();
      renderProductSelectors();
      renderCustomerSelect();
      syncListPriceInputs();
      renderProcurements();
      renderPackagingCosts();
      renderWasteAndCrm();
      renderRemindersUI();
      renderWeeklyClosing();
      renderReport();
      renderAiAdvisor();
      renderConsignments();
      syncOrderPackagingUI();
      renderOrders();
      // Sayfa yenilendiğinde son kullanılan ana sekmeyi geri yükle.
      let savedTab = 'overview';
      try { savedTab = localStorage.getItem('hasatdefter_active_tab') || 'overview'; } catch (_) {}
      switchTab(savedTab);
      const orderDateInput = document.getElementById('orderDate');
      if (orderDateInput && !orderDateInput.value) orderDateInput.value = HasatLogic.toLocalDateKey(new Date());
      renderStorageNotice();
      try {
        if (!window.HasatCloud || typeof window.HasatCloud.create !== 'function') throw new Error('Bulut senkronizasyon bileşeni yüklenemedi.');
        window.hasatCloudSync = window.HasatCloud.create({
          getState: () => state,
          isLocalUsable: () => !stateUnreadable,
          keepCopy: payload => writeSafetyBackup('_conflict_', JSON.stringify(payload)),
          applyState: (payload, meta) => {
            if (meta && meta.source === 'cloud' && !stateUnreadable) {
              try {
                writeSafetyBackup('_before_cloud_', JSON.stringify(state));
              } catch (backupError) {
                console.error('Bulut verisi yüklenmeden önce yerel güvenlik kopyası oluşturulamadı.', backupError);
                showToast('Yerel güvenlik kopyası oluşturulamadı. Bulut verisi yüklenmedi; mevcut cihaz kaydı korundu.');
                throw new Error('Yerel güvenlik kopyası oluşturulamadı; bulut verisi yüklenmedi.');
              }
              if (Number(payload && payload.schemaVersion || 0) < 12) {
                try {
                  writeSafetyBackup('_cloud_payload_before_v12_', JSON.stringify(payload || {}));
                } catch (backupError) {
                  console.error('Bulut verisi için geçiş yedeği oluşturulamadı; güvenli geçiş iptal edildi.', backupError);
                  showToast('Bulut geçiş yedeği oluşturulamadı. Veri güvenliği için eşitleme durduruldu.');
                  throw new Error('Bulut geçiş yedeği oluşturulamadı; bulut verisi yüklenmedi.');
                }
              }
            }
            let normalizedCloudState;
            try {
              normalizedCloudState = normalizeState(payload || {});
            } catch (error) {
              if (meta && (meta.source === 'cloud' || meta.source === 'realtime')) {
                window.__hasatStateRecoveryNeeded = true;
                updateCloudUI({ state: 'error', message: error.message || 'Bulut verisi bu uygulama sürümüyle uyumlu değil; mevcut kayıt korunuyor.' });
                showToast('Bulut verisi daha yeni veya geçersiz bir şema kullanıyor. Bu cihazdan yazma güvenlik nedeniyle durduruldu.');
              }
              throw error;
            }
            state = normalizedCloudState;
            committedStateSnapshot = structuredClone(state);
            if (meta && (meta.source === 'cloud' || meta.source === 'realtime')) window.__hasatStateRecoveryNeeded = stateUnreadable = false;
            const needsConsignmentPackagingSave = state.consignmentPackagingMigration === true;
            const needsHistoricalOrderGroupingSave = state.historicalOrderGroupingMigration === true;
            const needsInventoryClassificationSave = state.inventoryClassificationMigration === true;
            const needsReturnableContainerSave = state.returnableContainerMigration === true;
            const needsProcurementBatchCodeSave = state.procurementBatchCodeMigration === true;
            const needsProcurementStockLinkSave = state.procurementStockLinkMigration === true;
            delete state.consignmentPackagingMigration;
            delete state.historicalOrderGroupingMigration;
            delete state.inventoryClassificationMigration;
            delete state.returnableContainerMigration;
            delete state.procurementBatchCodeMigration;
            delete state.procurementStockLinkMigration;
            delete state.cloudLabel;
            delete state.supabaseUrl;
            delete state.lastCloudSync;
            dropUndo();
            try { writeStoredState(JSON.stringify(state)); } catch (error) { console.error('Bulut verisi yerel kopyaya yazılamadı:', error); }
            renderAfterCloudLoad();
            if ((needsConsignmentPackagingSave || needsHistoricalOrderGroupingSave || needsInventoryClassificationSave || needsReturnableContainerSave || needsProcurementBatchCodeSave || needsProcurementStockLinkSave) && window.hasatCloudSync) window.hasatCloudSync.scheduleSave();
            if (meta && meta.source === 'cloud') showToast('Bulut kayıtları bu cihaza yüklendi.');
          },
          onStatus: status => updateCloudUI(status),
          onUser: user => updateCloudUI(null, user)
        });
        window.addEventListener('online', () => window.hasatCloudSync.resume());
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') { window.hasatCloudSync.flush(); return; }
          adoptStoredState();
          window.hasatCloudSync.resume();
        });
        window.hasatCloudSync.init().catch(error => updateCloudUI({ state: 'error', message: error.message || 'Bulut bağlantısı kurulamadı.' }));
      } catch (error) {
        updateCloudUI({ state: 'error', message: error.message || 'Bulut bileşeni başlatılamadı.' });
      }
      if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
        navigator.serviceWorker.register('./service-worker.js').catch(err => console.warn('Service worker kaydı başarısız:', err));
      }
    });

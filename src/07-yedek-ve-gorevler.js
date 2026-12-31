    // Yedek alma ve yükleme, menü düğmeleri, görevler, maliyet hesaplayıcı, bulut penceresi.

    function computeCalc() {
      const c = state.calc;
      const direct = (Number(c.raw) || 0) + (Number(c.pack) || 0) + (Number(c.label) || 0) + (Number(c.shipping) || 0);
      const price = Number(c.price) || 0;
      const deductions = 0;
      const netProfit = price - direct;
      const marginPct = price > 0 ? (netProfit / price) * 100 : 0;
      const breakEven = direct;
      return { direct, deductions, netProfit, marginPct, breakEven };
    }

    function renderCalculator() {
      const c = state.calc, calcRes = computeCalc();
      document.getElementById('calcRaw').value = c.raw;
      document.getElementById('calcPack').value = c.pack;
      document.getElementById('calcLabel').value = c.label;
      document.getElementById('calcShipping').value = c.shipping;
      document.getElementById('calcPrice').value = c.price;

      document.getElementById('outDirectCost').textContent = fmtTRY(calcRes.direct);
      document.getElementById('outBreakEven').textContent = fmtTRY(calcRes.breakEven);
      document.getElementById('outNetProfit').textContent = fmtTRY(calcRes.netProfit);
      document.getElementById('outMarginPct').textContent = fmtPct(calcRes.marginPct);
    }

    function renderTasks() {
      const filteredTasks = state.tasks.filter(t => {
        if (state.taskFilter === 'open') return !t.done;
        if (state.taskFilter === 'done') return t.done;
        return true;
      });
      document.getElementById('taskList').innerHTML = filteredTasks.map(t => `
        <li class="py-3 flex items-center justify-between gap-3">
          <label class="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
            <input type="checkbox" data-toggle-task="${escapeHtml(t.id)}" ${t.done ? 'checked' : ''} class="w-4 h-4 accent-olive-800 rounded" />
            <span class="text-sm truncate ${t.done ? 'line-through text-[#8a9188]' : ''}">${escapeHtml(t.text)}</span>
          </label>
          <button type="button" data-del-task="${escapeHtml(t.id)}" class="text-xs text-[#60675e] hover:text-red-700">Kaldır</button>
        </li>
      `).join('') || '<li class="py-4 text-sm text-[#60675e]">Bu filtrede görev yok.</li>';

      document.querySelectorAll('.task-filter').forEach(btn => {
        const active = btn.dataset.filter === state.taskFilter;
        btn.className = `task-filter px-3 py-1 rounded-lg text-xs font-medium ${active ? 'bg-olive-800 text-white' : 'bg-[#efede7] text-[#4b5249]'}`;
      });
    }

    function exportJSON() {
      const backup = {
        format: 'HasatDefterBackup',
        appVersion: '5.17.0',
        exportedAt: new Date().toISOString(),
        schemaVersion: Number(state.schemaVersion) || 12,
        state: JSON.parse(JSON.stringify(state))
      };
      downloadText(JSON.stringify(backup, null, 2), `hasatdefter-yedek-${HasatLogic.toLocalDateKey(new Date())}.json`);
      try { localStorage.setItem(BACKUP_DATE_KEY, HasatLogic.toLocalDateKey(new Date())); } catch (_) {}
      renderToday();
      showToast('HasatDefter yedeği indirildi. Dosyayı güvenli bir yerde saklayın.');
    }

    function exportCSV() {
      const header = ['Ürün', 'Kategori', 'Miktar', 'Birim', 'Birim Maliyet (₺)', 'Toplam Değer (₺)'];
      const decimal = value => String(Number((Number(value) || 0).toFixed(4))).replace('.', ',');
      const rows = state.stock.map(s => [s.name, s.category, decimal(s.qty), s.unit || 'kg', decimal(s.cost), decimal((s.qty * s.cost).toFixed(2))]);
      downloadCsv(`hasatdefter-stok-${HasatLogic.toLocalDateKey(new Date())}.csv`, [header, ...rows]);
      showToast('Stok listesi indirildi; Excel ile açabilirsiniz.');
    }
    document.querySelectorAll('[role="tab"]').forEach(btn => {
      btn.addEventListener('click', () => { switchTab(btn.dataset.tab); setNavOpen(false); window.scrollTo?.(0, 0); });
    });
    document.getElementById('navMoreBtn').addEventListener('click', () => {
      setNavOpen(document.getElementById('navMoreBtn').getAttribute('aria-expanded') !== 'true');
    });
    document.getElementById('todayBackupBtn').addEventListener('click', exportJSON);
    document.getElementById('newOrderBtn').addEventListener('click', () => {
      switchTab('orders');
      setNavOpen(false);
      setOrderFormOpen(true);
      window.scrollTo?.(0, 0);
      document.getElementById('orderCustomer').focus?.({ preventScroll: true });
    });
    // Kapalı bir bölümdeki geçersiz alan görünür olsun; yoksa tarayıcı kaydı sessizce engeller.
    ['orderForm', 'productForm'].forEach(id => document.getElementById(id).addEventListener('invalid', event => {
      const fold = event.target.closest('details');
      if (fold) fold.open = true;
    }, true));
    document.querySelectorAll('[data-goto]').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.goto));
    });

    

    document.getElementById('presetSelect').addEventListener('change', e => {
      const p = PRESETS[e.target.value];
      if (!p) return;
      state.calc = { ...p };
      saveState();
      renderAll();
    });

    

    document.getElementById('saveCalcTaskBtn').addEventListener('click', () => {
      const res = computeCalc();
      state.tasks.unshift({
        id: 't_' + Date.now(),
        text: `Fiyat kontrolü: Hedef ${fmtTRY(state.calc.price)} · Net kâr ${fmtTRY(res.netProfit)}`,
        done: false
      });
      saveState();
      renderAll();
      showToast('Fiyat kontrol görevi eklendi.');
    });

    document.getElementById('taskForm').addEventListener('submit', e => {
      e.preventDefault();
      const inp = document.getElementById('taskInput');
      const text = inp.value.trim();
      if (!text) return;
      state.tasks.unshift({ id: 't_' + Date.now(), text, done: false });
      inp.value = '';
      saveState();
      renderAll();
      showToast('Görev eklendi.');
    });

    document.getElementById('taskList').addEventListener('change', e => {
      const id = e.target.dataset.toggleTask;
      if (!id) return;
      const item = state.tasks.find(t => t.id === id);
      if (item) item.done = e.target.checked;
      saveState();
      renderAll();
    });

    document.getElementById('taskList').addEventListener('click', e => {
      const id = e.target.dataset.delTask;
      if (!id) return;
      state.tasks = state.tasks.filter(t => t.id !== id);
      saveState();
      renderAll();
    });

    document.querySelectorAll('.task-filter').forEach(btn => {
      btn.addEventListener('click', () => {
        setViewPreference('taskFilter', btn.dataset.filter);
        renderAll();
      });
    });

    document.getElementById('openCloudBtn').addEventListener('click', openCloudWindow);
    document.getElementById('closeCloudBtn').addEventListener('click', () => {
      setModalOpen('cloudModal', false);
    });
    document.getElementById('cloudLoginForm').addEventListener('submit', async event => {
      event.preventDefault();
      const email = document.getElementById('cloudEmailInput').value;
      const password = document.getElementById('cloudPasswordInput').value;
      const button = document.getElementById('cloudSignInBtn');
      button.disabled = true;
      button.textContent = 'Giriş yapılıyor…';
      try {
        if (!window.hasatCloudSync) throw new Error('Bulut bileşeni yüklenemedi. Sayfayı yenileyin.');
        await window.hasatCloudSync.signIn(email, password);
        document.getElementById('cloudPasswordInput').value = '';
        showToast('HasatDefter bulut hesabına giriş yapıldı.');
      } catch (error) {
        updateCloudUI({ state: 'error', message: error.message || 'Giriş başarısız.' });
      } finally {
        button.disabled = false;
        button.textContent = 'Bulut hesabına giriş yap';
      }
    });
    document.getElementById('cloudResetPasswordBtn').addEventListener('click', async () => {
      try {
        if (!window.hasatCloudSync) throw new Error('Bulut bileşeni yüklenemedi.');
        await window.hasatCloudSync.resetPassword(document.getElementById('cloudEmailInput').value);
        updateCloudUI({ state: 'local', message: 'Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.' });
      } catch (error) {
        updateCloudUI({ state: 'error', message: error.message || 'Şifre sıfırlama isteği başarısız.' });
      }
    });
    document.getElementById('cloudSignOutBtn').addEventListener('click', async () => {
      try { await window.hasatCloudSync.signOut(); showToast('Bulut oturumu kapatıldı.'); }
      catch (error) { updateCloudUI({ state: 'error', message: error.message || 'Oturum kapatılamadı.' }); }
    });
    document.getElementById('cloudSyncNowBtn').addEventListener('click', async () => {
      try {
        if (!window.hasatCloudSync) throw new Error('Bulut bileşeni yüklenemedi. Sayfayı yenileyin.');
        await window.hasatCloudSync.syncNow();
        showToast('Bu cihaz bulutla eşit.');
      } catch (error) {
        updateCloudUI(window.hasatCloudSync?.getSyncState().conflict ? null : { state: 'error', message: error.message || 'Eşitleme başarısız.' });
      }
    });
    document.getElementById('exportJsonBtn').addEventListener('click', exportJSON);
    document.getElementById('modalExportJson').addEventListener('click', exportJSON);
    document.getElementById('exportCsvBtn').addEventListener('click', exportCSV);

    // Seçilen dosya ve cihazdaki güvenlik kopyası aynı denetimden geçer.
    function restoreBackup(text) {
      try {
        const parsed = JSON.parse(String(text || ''));
        const isWrappedBackup = parsed && Object.prototype.hasOwnProperty.call(parsed, 'state');
        if (isWrappedBackup && (parsed.format !== 'HasatDefterBackup' || !parsed.state || typeof parsed.state !== 'object' || Array.isArray(parsed.state))) {
          throw new Error('Yedek biçimi geçersiz');
        }
        const candidate = isWrappedBackup ? parsed.state : parsed;
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error('Yedek biçimi geçersiz');
        if (isWrappedBackup && parsed.schemaVersion !== undefined &&
            candidate.schemaVersion !== undefined &&
            Number(parsed.schemaVersion) !== Number(candidate.schemaVersion)) {
          throw new Error('Yedek şema bilgileri birbiriyle uyuşmuyor');
        }
        if (Number(candidate.schemaVersion) > 12 ||
            (isWrappedBackup && Number(parsed.schemaVersion) > 12)) {
          throw new Error('Yedek daha yeni bir uygulama veri şeması kullanıyor; bu sürümde güvenli biçimde geri yüklenemez');
        }
        const collectionKeys = ['stock', 'orders', 'procurements', 'customers', 'consignments'];
        const hasRecognizedCollection = collectionKeys.some(key => Array.isArray(candidate[key]));
        const hasMalformedCollection = collectionKeys.some(key => Object.prototype.hasOwnProperty.call(candidate, key) && !Array.isArray(candidate[key]));
        if (!hasRecognizedCollection || hasMalformedCollection) throw new Error('Yedek içeriği eksik veya bozuk');
        const previousState = structuredClone(state), wasLocked = !!window.__hasatStateRecoveryNeeded, wasUnreadable = stateUnreadable;
        const normalizedCandidate = normalizeState(candidate);
        if (!wasUnreadable) writeSafetyBackup('_before_import_', JSON.stringify(state));
        state = normalizedCandidate;
        window.__hasatStateRecoveryNeeded = false;
        if (!saveState()) {
          state = previousState;
          window.__hasatStateRecoveryNeeded = wasLocked;
          return;
        }
        stateUnreadable = false;
        if (wasUnreadable) {
          // Kilitliyken ekranda gerçek kayıt yoktu: ona geri dönülmez ve bulutun üzerine sorulmadan yazılmaz.
          dropUndo();
          window.hasatCloudSync?.forgetBase?.();
        }
        renderAfterCloudLoad();
        renderStorageNotice();
        showToast(wasUnreadable ? 'Yedek geri yüklendi; kayıt yapabilirsiniz.' : 'Yedek geri yüklendi. Önceki kayıtlar güvenlik kopyalarında.');
      } catch (err) {
        console.warn('Yedek geri yüklenemedi:', err);
        showToast('Yedek açılamadı: dosyanın HasatDefter yedeği olduğunu kontrol edin.');
      }
    }
    document.getElementById('importJsonInput').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { restoreBackup(reader.result); renderSafetyCopies(); e.target.value = ''; };
      reader.readAsText(file);
    });

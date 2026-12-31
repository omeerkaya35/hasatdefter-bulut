    // Ambalaj: stok, alım, parti, sayım ve geri dönüşlü bidonlar.

    function returnableContainerRequirements(order) { return HasatLedger.returnableContainerRequirements(state, order); }
    function returnableAssetsForOrder(order) { return HasatLedger.returnableAssetsForOrder(state, order); }
    function hasOutstandingReturnableContainersForOrder(order) { return HasatLedger.hasOutstandingReturnableContainersForOrder(state, order); }
    function returnableAssetMatchesRequirement(asset, requirement) { return HasatLedger.returnableAssetMatchesRequirement(asset, requirement); }

    function renderReturnableContainerPanel() {
      const panel = document.getElementById('returnableContainerPanel');
      if (!panel) return;
      const assets = state.returnableContainerAssets || [];
      const available = assets.filter(asset => asset.status === 'available').length;
      const withCustomers = assets.filter(asset => asset.status === 'with_customer').length;
      const cards = [
        ['Toplam işletme bidonu', assets.length, 'İşletme mülkiyetinde'],
        ['Depoda kullanılabilir', available, 'Yeni teslimata hazır'],
        ['Müşterilerde', withCustomers, 'İadesi bekleniyor']
      ];
      panel.innerHTML = !assets.length ? '<p class="sm:col-span-3 text-xs text-[#60675e]">Henüz iade bidonu kaydedilmedi.</p>' : cards.map(([label, value, note]) => `
        <div class="rounded-lg border border-[#e7e5de] bg-[#f8f7f4] p-3">
          <div class="text-xs text-[#60675e]">${label}</div>
          <div class="text-xl font-semibold text-[#30372f] tabular-nums">${value} adet</div>
          <div class="text-xs text-[#737a70]">${note}</div>
        </div>`).join('') + `
        <div class="sm:col-span-3 space-y-1.5 pt-1">${assets.map(asset => `
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e7e5de] px-3 py-2 text-xs">
            <span class="font-medium">${escapeHtml(asset.product || (asset.productId === 'prd_oil' ? 'Zeytinyağı' : 'Ürün'))} · ${escapeHtml(asset.package || '80L İade Bidon')} · ${escapeHtml(asset.id)}</span>
            <span class="${asset.status === 'with_customer' ? 'text-amber-700' : 'text-olive-800'}">${asset.status === 'with_customer' ? 'Müşteride' : 'Depoda'}</span>
            <span class="text-[#60675e]">${asset.status === 'with_customer' ? escapeHtml(asset.currentCustomer || 'Müşteri belirtilmemiş') : (asset.returnedAt ? 'Son iade: ' + escapeHtml(fmtDate(asset.returnedAt)) : 'Henüz kullanılmadı')}</span>
          </div>`).join('')}</div>`;
    }

    function addReturnableContainerAsset() {
      const { choices, initial } = HasatLedger.returnablePackageChoices(state);
      editWithDialog({
        title: 'Geri dönüşlü varlık kaydet', intro: 'İşletmeye ait bidon, kasa veya kaplar. Bu kayıt gider ya da stok maliyeti oluşturmaz.',
        fields: [
          { key: 'package', label: 'Ambalaj', type: 'select', value: initial, options: () => choices.map((item, i) => ({ value: i + 1, label: item.product + ' · ' + item.package })) },
          { key: 'count', label: 'Adet', type: 'number', min: 1, step: () => 1, value: 1 }
        ]
      }, ask => commitResult(HasatLedger.addReturnableAssets(state, (key, fallback) => ask(key, fallback, key), new Date())));
    }

    // Ambalaj düzeltmeleri: alım, birim maliyet, stok ve ad tek yerden değişir; istenirse siparişlere de işlenir.
    const PACKAGE_REFLECT_CHOICES = ['Evet, bu alımla yazılanlar', 'Hayır, yalnız yeni siparişler'];
    const packageChoiceField = (key, label, labels, current, extra) => ({ key, label, type: 'select', value: Math.max(0, labels.indexOf(current)) + 1, options: () => labels.map((text, i) => ({ value: i + 1, label: text })), ...extra });
    function editPackagePurchase(id) {
      const record = (state.packagingPurchases || []).find(item => item.id === id);
      if (!record) return;
      const names = HasatLedger.purchasePackageNames(state, record);
      editWithDialog({
        title: 'Ambalaj alımını düzelt',
        intro: 'Stok ve ortalama birim maliyet bu alımdan başlayarak yeniden hesaplanır. Kapanmış haftalar değişmez.',
        submitLabel: 'Düzeltmeyi uygula',
        fields: [
          packageChoiceField('name', 'Ambalaj', names, record.name),
          { key: 'date', label: 'Alış tarihi', type: 'date', value: String(record.date || '').slice(0, 10) },
          { key: 'qty', label: 'Adet', type: 'number', min: 1, step: () => 1, value: Number(record.qty) || 0 },
          { key: 'price', label: 'Birim alış fiyatı (₺)', type: 'number', value: Number(record.unitPrice) || 0 },
          { key: 'ship', label: 'Toplam nakliye (₺)', type: 'number', value: Number(record.shipCost) || 0 },
          packageChoiceField('reflect', 'Eski siparişlere yansısın mı?', PACKAGE_REFLECT_CHOICES, '', { wide: true })
        ]
      }, ask => commitResult(HasatLedger.correctPackagePurchase(state, id, (key, fallback) => ask(key, fallback, key))));
    }
    function deletePackagePurchase(id) {
      const record = (state.packagingPurchases || []).find(item => item.id === id);
      if (!record) return;
      editWithDialog({
        title: 'Ambalaj alımını sil',
        intro: fmtDate(record.date) + ' · ' + record.name + ' · ' + fmtNum(record.qty) + ' adet × ' + fmtTRY(record.unitPrice) + (Number(record.shipCost) > 0 ? ' + ' + fmtTRY(record.shipCost) + ' nakliye' : '') + (Number.isFinite(record.stockPool) ? '. Stok sayısı değişmez, ortalama' : '. Adet stoktan düşer, ortalama') + ' birim maliyet bu alım hiç olmamış gibi hesaplanır.',
        submitLabel: 'Alımı sil',
        fields: [packageChoiceField('reflect', 'Eski siparişlere yansısın mı?', PACKAGE_REFLECT_CHOICES, '', { wide: true })]
      }, ask => {
        const reflect = ask('Alım silinecek. Eski siparişlere yansısın mı? 1 = Evet, 2 = Hayır', '1', 'reflect');
        return reflect !== null && commitResult(HasatLedger.deletePackagePurchases(state, [id], String(reflect) === '1', 'Ambalaj alımı silindi.'));
      });
    }
    function editPackage(name) {
      if (!Object.prototype.hasOwnProperty.call(state.pkgCosts || {}, name)) return;
      // Hazır ambalajların litre/kg kapasitesi ada bağlıdır; ad yalnız sonradan eklenenlerde değişir.
      const fixedName = Object.prototype.hasOwnProperty.call(DEFAULT_STATE.pkgCosts, name);
      const cost = Number(state.pkgCosts[name]) || 0, stock = Number(state.pkgStock[name]) || 0, today = HasatLogic.toLocalDateKey(new Date());
      const reflectChoices = ['Hayır, yalnız yeni siparişler', 'Evet, seçtiğim tarihten sonrası', 'Evet, tüm siparişler'];
      editWithDialog({
        title: name + ' · düzenle',
        intro: (fixedName ? 'Hazır ambalaj olduğu için adı değişmez. ' : 'Ad değişirse sipariş, alım ve ürün tanımlarında da değişir. ') + 'Yeni aldığınız ambalajı buraya değil, “Alım gir”e yazın. Kapanmış haftalar değişmez.',
        submitLabel: 'Kaydet',
        fields: [
          ...(fixedName ? [] : [{ key: 'name', label: 'Ambalaj adı', value: name }]),
          { key: 'cost', label: 'Birim maliyet (₺)', type: 'number', min: 0, value: cost },
          { key: 'stock', label: 'Stok (adet)', type: 'number', min: 0, step: () => 1, value: stock },
          packageChoiceField('reflect', 'Bu maliyet eski siparişlere yansısın mı?', reflectChoices, '', { wide: true }),
          { key: 'from', label: 'Hangi tarihten itibaren', type: 'date', value: today, visible: values => values.reflect === '2' }
        ]
      }, ask => {
        const result = HasatLedger.correctPackage(state, name, fixedName, (key, fallback) => ask(key, fallback, key), new Date());
        return commitResult(result, () => renamePackageDrafts(name, result.name));
      });
    }
    // Açık formlarda yazılanlar da yeni ada geçer.
    function renamePackageDrafts(from, to) {
      if (from === to) return;
      draftOrderLines.forEach(line => { if (line.pkg === from) line.pkg = to; });
      packageDraft.lines.forEach(line => { if (line.name === from) line.name = to; });
      if (packageCountDraft.has(from)) { packageCountDraft.set(to, packageCountDraft.get(from)); packageCountDraft.delete(from); }
    }
    function packagePurchaseGroups() { return HasatLedger.packagePurchaseGroups(state); }
    const packageGroup = key => packagePurchaseGroups().find(group => group.key === key);
    function packageGroupText(group) {
      const { goods, freight, total } = HasatLedger.packageGroupTotals(group);
      const days = [...new Set(group.records.map(record => String(record.date || '').slice(0, 10)))].sort(), name = group.records.find(record => record.shipmentName)?.shipmentName;
      return { title: name || 'Ambalaj partisi', detail: fmtDate(days[0]) + (days.length > 1 ? ' – ' + fmtDate(days.at(-1)) : '') + ' · ' + group.records.length + ' ambalaj · ' + fmtTRY(goods) + (freight > 0 ? ' + ' + fmtTRY(freight) + ' nakliye' : '') + ' = ' + fmtTRY(total) };
    }
    function deletePackageParty(key) {
      const group = packageGroup(key);
      if (!group) return;
      const text = packageGroupText(group), ids = group.records.map(record => record.id);
      editWithDialog({
        title: 'Ambalaj partisini sil',
        intro: text.title + ' · ' + text.detail + (group.records.every(record => Number.isFinite(record.stockPool)) ? '. Stok sayısı değişmez' : group.records.some(record => Number.isFinite(record.stockPool)) ? '. Stoğa eklenmiş adetler düşer, eski alımların adedi değişmez' : '. Partideki bütün adetler stoktan düşer') + ', birim maliyetler bu alımlar hiç olmamış gibi hesaplanır.',
        submitLabel: 'Partiyi sil',
        fields: [packageChoiceField('reflect', 'Eski siparişlere yansısın mı?', PACKAGE_REFLECT_CHOICES, '', { wide: true })]
      }, ask => {
        const reflect = ask('Parti silinecek. Eski siparişlere yansısın mı? 1 = Evet, 2 = Hayır', '1', 'reflect');
        return reflect !== null && commitResult(HasatLedger.deletePackagePurchases(state, ids, String(reflect) === '1', 'Ambalaj partisi silindi.'));
      });
    }
    // Stoğu eskiden elle yazılmış ambalajlar: kullanılıyor ya da stokta duruyor ama hiç alım kaydı yok.
    const UNRECORDED = 'kayitsiz:';
    function renderPackageHistory() {
      const groups = packagePurchaseGroups().reverse(), picking = packagePick !== null, missing = HasatLedger.unrecordedPackages(state);
      if (picking) packagePick = new Set([...packagePick].filter(key => groups.some(group => group.key === key) || missing.some(name => UNRECORDED + name === key)));
      const tick = (key, body) => '<label class="flex items-start gap-3 border-b py-3 cursor-pointer"><input type="checkbox" data-pick-package="' + escapeHtml(key) + '"' + (packagePick.has(key) ? ' checked' : '') + ' class="mt-1 w-5 h-5 flex-none" />' + body + '</label>';
      const button = (attribute, key, label, danger) => '<button type="button" ' + attribute + '="' + escapeHtml(key) + '" class="min-h-[36px] px-3 rounded-lg ' + (danger ? 'text-xs font-semibold text-red-700 hover:bg-red-50' : 'border border-[#dce5dc] text-xs font-semibold text-olive-800 bg-white hover:bg-olive-50') + '">' + label + '</button>';
      const cost = record => fmtNum(record.qty) + ' adet × ' + fmtTRY(record.unitPrice) + (Number(record.shipCost) > 0 ? ' + ' + fmtTRY(record.shipCost) + ' nakliye' : '') + ' = ' + fmtTRY(HasatLogic.packagePurchaseTotal(record)) + (Number(record.shipCost) > 0 ? ' · adedi ' + fmtTRY(HasatLogic.packagePurchaseUnitCost(record)) : '') + (Number.isFinite(record.stockPool) ? ' · eski alım, stoğa eklenmedi' : '');
      const rows = groups.map(group => {
        const { key, party, records } = group, text = party ? packageGroupText(group) : { title: records[0].name, detail: fmtDate(records[0].date) + ' · ' + cost(records[0]) };
        const body = '<div class="min-w-0 flex-1 basis-64"><p class="text-sm font-semibold">' + escapeHtml(text.title) + '</p><p class="text-[#60675e]">' + escapeHtml(text.detail) + '</p>' +
          (party ? '<ul class="mt-1 space-y-1 border-l-2 pl-3">' + records.map(record => '<li><span class="font-medium">' + escapeHtml(record.name) + '</span> · ' + cost(record) + '</li>').join('') + '</ul>' : '') + '</div>';
        if (picking) return tick(key, body);
        return '<div class="flex flex-wrap items-start justify-between gap-2 border-b py-2">' + body + '<div class="flex flex-wrap gap-2">' +
          (party ? button('data-edit-package-party', key, 'Düzelt') + button('data-split-package-party', key, 'Partiyi dağıt') + button('data-del-package-party', key, 'Sil', true)
            : button('data-edit-package-buy', key, 'Düzelt') + button('data-del-package-buy', key, 'Sil', true)) + '</div></div>';
      });
      const plain = 'px-4 py-2 text-sm font-medium rounded-xl border';
      const top = picking ? '<div class="flex flex-wrap items-center justify-between gap-2"><p class="text-sm">Birlikte aldığınız ambalajları işaretleyin.</p><button type="button" data-pick-cancel="1" class="' + plain + '">Vazgeç</button></div>'
        : '<button type="button" data-pick-start="1" class="' + plain + '">Eski alımları partide topla</button>';
      const unrecorded = !picking ? [] : missing.map(name => tick(UNRECORDED + name, '<div class="min-w-0 flex-1"><p class="text-sm font-semibold">' + escapeHtml(name) + '</p><p class="text-[#60675e]">Stokta ' + fmtNum(Number(state.pkgStock[name]) || 0) + ' adet · birim maliyet ' + fmtTRY(Number(state.pkgCosts[name]) || 0) + '</p></div>'));
      document.getElementById('costPackageHistory').innerHTML = !rows.length && !missing.length ? '<p>Henüz ambalaj alımı kaydı yok.</p>' : top + (picking
        ? (unrecorded.length ? '<div class="pt-2"><p class="text-sm font-semibold">Alım kaydı olmayan ambalajlar</p><p class="text-[#60675e]">Adedini ve fiyatını şimdi yazarsınız; stok sayınız değişmez, birim maliyet düzelir.</p></div>' + unrecorded.join('') + (rows.length ? '<p class="pt-3 text-sm font-semibold">Kayıtlı alımlar</p>' : '') : '') + rows.join('') + '<button type="button" data-pick-go="1" class="px-5 py-2.5 text-sm font-semibold rounded-xl bg-olive-800 text-white disabled:opacity-50"' + (packagePick.size ? '' : ' disabled') + '>' + packagePickLabel() + '</button>'
        : rows.slice(0, 8).join('') + (rows.length > 8 ? '<details class="fold"><summary>Daha eski alımlar <span>' + (rows.length - 8) + ' kayıt</span></summary><div class="fold-body">' + rows.slice(8).join('') + '</div></details>' : ''));
    }
    const packagePickLabel = () => 'Seçilenleri partide topla (' + packagePick.size + ')';
    document.getElementById('costPackageHistory').addEventListener('change', event => {
      const key = event.target.dataset.pickPackage;
      if (!key || !packagePick) return;
      packagePick[event.target.checked ? 'add' : 'delete'](key);
      const go = document.querySelector('[data-pick-go]');
      if (go) { go.textContent = packagePickLabel(); go.disabled = !packagePick.size; }
    });
    document.getElementById('costPackageHistory').addEventListener('click', event => {
      const data = event.target.closest('button')?.dataset;
      if (!data) return;
      if (data.editPackageBuy) editPackagePurchase(data.editPackageBuy);
      else if (data.delPackageBuy) deletePackagePurchase(data.delPackageBuy);
      else if (data.editPackageParty) editPackageGroups([data.editPackageParty]);
      else if (data.splitPackageParty) commitResult(HasatLedger.dissolvePackageParty(state, data.splitPackageParty));
      else if (data.delPackageParty) deletePackageParty(data.delPackageParty);
      else if (data.pickStart || data.pickCancel) { packagePick = data.pickStart ? new Set() : null; renderPackageHistory(); }
      else if (data.pickGo && packagePick?.size) editPackageGroups([...packagePick]);
    });
    document.getElementById('pkgCostGrid').addEventListener('click', event => {
      const button = event.target.closest('[data-edit-package],[data-buy-package]');
      if (!button) return;
      if (button.dataset.buyPackage) openPackageBuy(button.dataset.buyPackage);
      else editPackage(button.dataset.editPackage);
    });
    // Ambalaj alımı formu: yeni alım da, kayıtlı alımların düzeltilip tek partide toplanması da aynı satırları kullanır.
    // past: adedi stokta zaten sayılı eski alım. picked: listeden seçildiği için boş bırakılırsa sessizce atlanmaz.
    const newPackageLine = (name = '', past = false, picked = false) => ({ id: '', name, qty: '', unitPrice: '', amount: '', by: 'unitPrice', past, picked });
    function packageDraftRows() { return HasatLedger.packageFormRows(packageDraft.lines, document.getElementById('costPackageShip').value); }
    function showPackageForm(index) {
      const fold = document.getElementById('pkgBuyFold');
      fold.open = true;
      fold.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      document.querySelector('[data-pkg-line="' + index + '"][data-pkg-field="qty"]')?.focus({ preventScroll: true });
    }
    function openPackageBuy(name) {
      if (packageDraft.ids.length || packageDraft.collecting) { showPackageForm(0); showToast('Önce açık olan düzeltmeyi kaydedin veya Vazgeç’e basın.'); return; }
      let index = packageDraft.lines.findIndex(line => HasatLedger.packageLineIsEmpty(line));
      if (index < 0) index = packageDraft.lines.push(newPackageLine()) - 1;
      packageDraft.lines[index].name = name;
      renderPackageLines();
      showPackageForm(index);
    }
    function editPackageGroups(keys) {
      const records = packagePurchaseGroups().filter(group => keys.includes(group.key)).flatMap(group => group.records).sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const missing = HasatLedger.unrecordedPackages(state).filter(name => keys.includes(UNRECORDED + name));
      if (!records.length && !missing.length) return;
      const days = [...new Set(records.map(record => String(record.date || '').slice(0, 10)))], collecting = keys.length > 1 || !records[0]?.shipmentId;
      const ship = Number(records.reduce((sum, record) => sum + (Number(record.shipCost) || 0), 0).toFixed(2));
      packageDraft = { ids: records.map(record => record.id), stamp: HasatLedger.packagePurchaseStamp(records), shipmentId: records.find(record => record.shipmentId)?.shipmentId || '', deleted: [], collecting,
        lines: missing.map(name => newPackageLine(name, true, true)).concat(records.map(record => ({ id: record.id, name: record.name, qty: String(record.qty), unitPrice: String(record.unitPrice), amount: ((Number(record.qty) || 0) * (Number(record.unitPrice) || 0)).toFixed(2), by: 'unitPrice' }))) };
      document.getElementById('costPackageTitle').value = records.find(record => record.shipmentName)?.shipmentName || '';
      document.getElementById('costPackageDate').value = days.length === 1 ? days[0] : '';
      document.getElementById('costPackageShip').value = ship || '';
      showPackageMode((!records.length ? 'Eski alımınızı yazın: alış tarihi, adet, fiyat ve toplam nakliye.' : collecting ? 'Seçtiğiniz alımlar bir partide toplanıyor.' : 'Parti düzeltiliyor.') + (days.length > 1 && !missing.length ? ' Alış tarihini boş bırakırsanız her alım kendi tarihinde kalır.' : ''));
      packagePick = null;
      renderPackageHistory(); renderPackageLines(); showPackageForm(0);
    }
    function showPackageMode(text) {
      const editing = !!text;
      document.getElementById('costPackageMode').textContent = text;
      document.getElementById('costPackageReflect').value = 'yes';
      document.getElementById('costPackageSubmit').textContent = editing ? 'Partiyi kaydet' : 'Alımı kaydet';
      for (const id of ['costPackageMode', 'costPackageCancel']) document.getElementById(id).classList.toggle('hidden', !editing);
    }
    function resetPackageForm() {
      packageDraft = { ids: [], stamp: '', shipmentId: '', deleted: [], lines: [newPackageLine()] };
      document.getElementById('costPackageTitle').value = '';
      document.getElementById('costPackageShip').value = '';
      document.getElementById('costPackageDate').value = HasatLogic.toLocalDateKey(new Date());
      showPackageMode('');
      renderPackageLines();
    }
    function renderPackageLines() {
      const names = Object.keys(state.pkgCosts || {});
      document.getElementById('costPackageLines').innerHTML = packageDraft.lines.map((line, i) => {
        const field = (key, label, step) => '<label class="text-xs text-[#60675e]">' + label + '<input type="number" inputmode="' + (step === '1' ? 'numeric' : 'decimal') + '" min="0" step="' + step + '" data-pkg-line="' + i + '" data-pkg-field="' + key + '" value="' + escapeHtml(line[key]) + '" class="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white" /></label>';
        const options = [...new Set([...names, line.name])].filter(Boolean).map(name => '<option value="' + escapeHtml(name) + '"' + (name === line.name ? ' selected' : '') + '>' + escapeHtml(name) + '</option>').join('');
        const remove = (mode, label, title) => '<button type="button" data-pkg-remove="' + i + '" data-pkg-mode="' + mode + '" class="px-3 py-2 text-xs font-semibold ' + (mode === 'detach' ? 'text-olive-800' : 'text-red-700') + '" aria-label="' + escapeHtml((line.name || 'Boş') + ' satırı: ' + title) + '">' + label + '</button>';
        return '<div class="grid grid-cols-2 lg:grid-cols-5 gap-3 rounded-xl border bg-white p-4">' +
          '<label class="col-span-2 lg:col-span-1 text-xs text-[#60675e]">Ambalaj<select data-pkg-line="' + i + '" data-pkg-field="name" class="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white"><option value="">Ambalaj seçin</option>' + options + '</select></label>' +
          field('qty', 'Adet', '1') + field('unitPrice', 'Birim fiyat (₺)', 'any') + field('amount', 'Tutar (₺)', 'any') +
          '<div class="flex flex-wrap items-end justify-end">' + (line.id ? remove('detach', 'Ayır', 'partiden ayır') + remove('delete', 'Sil', 'alımı sil') : packageDraft.lines.length > 1 ? remove('drop', 'Kaldır', 'kaldır') : '') + '</div>' +
          (line.id ? '' : '<label class="col-span-2 lg:col-span-5 flex items-center gap-2 text-xs text-[#4b5249] cursor-pointer"><input type="checkbox" data-pkg-line="' + i + '" data-pkg-field="past"' + (line.past ? ' checked' : '') + ' class="w-5 h-5 flex-none" />Eski alım: adedi stokta zaten sayılı, yeniden ekleme</label>') +
          '<p data-pkg-line-cost class="col-span-2 lg:col-span-5 text-xs text-[#60675e]"></p></div>';
      }).join('');
      renderPackageBuyPreview();
    }
    function renderPackageBuyPreview() {
      const rows = packageDraftRows(), ready = rows.filter(row => row.qty > 0 && row.unitPrice > 0);
      document.querySelectorAll('[data-pkg-line-cost]').forEach((node, i) => {
        const row = ready.find(item => item.line === packageDraft.lines[i]);
        node.textContent = row ? (row.shipCost > 0 ? 'Nakliye payı ' + fmtTRY(row.shipCost) + ' · nakliye dahil ' : 'Nakliyesiz ') + 'adedi ' + fmtTRY(HasatLogic.packagePurchaseUnitCost(row)) + ' · toplam ' + fmtTRY(row.total) + (row.past ? ' · stok sayısı değişmez' : '') : '';
      });
      document.getElementById('costPackageReflectRow').classList.toggle('hidden', !packageDraft.ids.length && !packageDraft.lines.some(line => line.past));
      const ship = ready.reduce((sum, row) => sum + row.shipCost, 0), total = ready.reduce((sum, row) => sum + row.total, 0);
      document.getElementById('costPackagePreview').textContent = !ready.length ? '' : ship > 0 ? 'Ambalaj ' + fmtTRY(total - ship) + ' + nakliye ' + fmtTRY(ship) + ' = ' + fmtTRY(total) : 'Toplam ' + fmtTRY(total);
    }
    function setPackageField(target) {
      const line = packageDraft.lines[Number(target.dataset.pkgLine)], key = target.dataset.pkgField;
      if (!line || !key) return;
      line[key] = key === 'past' ? target.checked : target.value;
      if (key === 'unitPrice' || key === 'amount') line.by = key;
      if (key !== 'name' && key !== 'past') {
        const other = line.by === 'amount' ? 'unitPrice' : 'amount', qty = Number(line.qty);
        line[other] = line[line.by] === '' || !(qty > 0) ? '' : (other === 'amount' ? Number(line.unitPrice) * qty : Number(line.amount) / qty).toFixed(2);
        const input = document.querySelector('[data-pkg-line="' + target.dataset.pkgLine + '"][data-pkg-field="' + other + '"]');
        if (input) input.value = line[other];
      }
      renderPackageBuyPreview();
    }
    document.getElementById('costPackageLines').addEventListener('input', event => setPackageField(event.target));
    document.getElementById('costPackageLines').addEventListener('click', event => {
      const { pkgRemove, pkgMode } = event.target.dataset;
      if (pkgRemove === undefined) return;
      const [line] = packageDraft.lines.splice(Number(pkgRemove), 1);
      if (pkgMode === 'delete') packageDraft.deleted.push(line.id);
      renderPackageLines();
      if (line.id) showToast(pkgMode === 'delete' ? line.name + ' alımı, partiyi kaydettiğinizde silinecek.' : line.name + ' alımı, partiyi kaydettiğinizde nakliyesiz tek alım olarak ayrılacak.');
    });
    document.getElementById('addPackageLine').addEventListener('click', () => { packageDraft.lines.push(newPackageLine('', !!packageDraft.collecting)); renderPackageLines(); });
    document.getElementById('costPackageShip').addEventListener('input', renderPackageBuyPreview);
    document.getElementById('costPackageCancel').addEventListener('click', () => { resetPackageForm(); document.getElementById('pkgBuyFold').open = false; });
    document.getElementById('costPackageForm').addEventListener('submit', event => {
      event.preventDefault();
      const value = id => document.getElementById(id).value, { ids, stamp, shipmentId, deleted, lines } = packageDraft;
      const result = HasatLedger.recordPackagePurchase(state, { ids, stamp, shipmentId, deleted, lines, title: value('costPackageTitle'), date: value('costPackageDate'),
        freight: value('costPackageShip'), reflect: value('costPackageReflect') !== 'no', now: new Date() });
      if (result.field === 'stale') resetPackageForm();
      commitResult(result, () => { resetPackageForm(); document.getElementById('pkgBuyFold').open = false; });
    });

    // Yazılanlar taslakta durur; satırlar yalnız ambalaj listesi değişince yeniden çizilir.
    function renderPackageChoices() {
      const key = JSON.stringify(Object.keys(state.pkgCosts || {}));
      if (key === packageNamesKey) return;
      packageNamesKey = key;
      renderPackageLines();
    }
    // Ambalaj sayımı: yazılanlar kaydedilene kadar taslakta durur, boş satır sayılmamış demektir.
    let packageCountDraft = new Map(), packageCountKey = null;
    function packageCountRows() { return HasatLedger.packageCountRows(state, [...packageCountDraft]); }
    function renderPackageCount() {
      const names = Object.keys(state.pkgCosts || {}), key = JSON.stringify(names.map(name => [name, Number(state.pkgStock[name]) || 0]));
      if (key === packageCountKey) return;
      packageCountKey = key;
      const used = HasatLogic.usedPackageNames(state);
      const row = name => '<label class="count-row"><span><strong>' + escapeHtml(name) + '</strong><small>Programda ' + fmtNum(Number(state.pkgStock[name]) || 0) + ' adet</small></span><em data-count-diff="' + escapeHtml(name) + '"></em>' +
        '<input type="number" inputmode="numeric" min="0" step="1" data-count-name="' + escapeHtml(name) + '" value="' + escapeHtml(packageCountDraft.get(name) ?? '') + '" placeholder="Sayılan" aria-label="' + escapeHtml(name) + ', sayılan adet" class="px-3 py-2 text-sm rounded-lg border bg-white" /></label>';
      const idle = names.filter(name => !used.has(name));
      document.getElementById('packageCountRows').innerHTML = names.filter(name => used.has(name)).map(row).join('') + (idle.length ? '<details class="fold mt-3"><summary>Kullanılmayan ambalajlar <span>' + idle.length + ' tür</span></summary><div class="fold-body">' + idle.map(row).join('') + '</div></details>' : '');
      renderPackageCountSummary();
    }
    function renderPackageCountSummary() {
      const rows = packageCountRows(), different = rows.filter(row => row.counted !== row.stock);
      document.querySelectorAll('[data-count-diff]').forEach(node => {
        const item = rows.find(entry => entry.name === node.dataset.countDiff);
        node.textContent = !item ? '' : item.counted === item.stock ? 'Tutuyor' : HasatLedger.countDifference(item.counted - item.stock);
        node.classList.toggle('is-off', !!item && item.counted !== item.stock);
      });
      document.getElementById('packageCountSummary').textContent = !rows.length ? '' : rows.length + ' ambalaj sayıldı' + (different.length ? ', ' + different.length + ' tanesinde fark var (değeri ' + fmtTRY(different.reduce((sum, row) => sum + (row.counted - row.stock) * row.cost, 0)) + ').' : ', hepsi tutuyor.');
    }
    document.getElementById('packageCountRows').addEventListener('input', event => {
      const name = event.target.dataset.countName;
      if (!name) return;
      packageCountDraft.set(name, event.target.value);
      renderPackageCountSummary();
    });
    // Telefon klavyesindeki "Git" yarım sayımı kaydetmesin; sıradaki kutuya geçer.
    document.getElementById('packageCountRows').addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const boxes = [...document.querySelectorAll('[data-count-name]')].filter(box => box.offsetParent);
      (boxes[boxes.indexOf(event.target) + 1] || event.target).focus();
    });
    document.getElementById('packageCountForm').addEventListener('submit', event => {
      event.preventDefault();
      const finish = () => { packageCountDraft = new Map(); packageCountKey = null; document.getElementById('pkgCountFold').open = false; };
      const result = HasatLedger.countPackages(state, [...packageCountDraft], new Date());
      if (result.matches) { finish(); renderPackageCount(); }
      commitResult(result, finish);
    });

    const packageStockLabel = count => `<span data-pkg-left class="text-xs font-medium ${count <= (Number(state.pkgAlertThreshold) || 0) ? 'text-amberwarm-700' : 'text-olive-800'}">${fmtNum(count, 0)} adet</span>`;
    function renderPackageAlertLimit() {
      const alertPkgEl = document.getElementById('alertPkgMin');
      if (alertPkgEl) alertPkgEl.value = String(Number(state.pkgAlertThreshold) || 0);
    }

    function renderPackagingCosts() {
      renderPackageChoices();
      renderPackageHistory();
      renderPackageCount();
      const grid = document.getElementById('pkgCostGrid');
      if (!grid) return;
      const entries = Object.entries(state.pkgCosts || DEFAULT_STATE.pkgCosts);
      const stockMap = state.pkgStock || DEFAULT_STATE.pkgStock;
      const used = HasatLogic.usedPackageNames(state), unusedOpen = !!grid.querySelector?.('.pkg-unused')?.open;
      const card = ([name, val]) => {
        const st = Number(stockMap[name]) || 0;
        return `
        <div data-pkg-card="${escapeHtml(name)}" class="p-4 rounded-xl border border-[#e7e5de] bg-[#f8f7f4] space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="block text-sm font-semibold text-[#30372f]">${escapeHtml(name)}</span>
            ${packageStockLabel(st)}
          </div>
          <div class="pkg-row">
            <p class="text-xs text-[#60675e]">${Number(val) > 0 ? 'Birim maliyet <strong>' + fmtTRY(Number(val)) + '</strong>' + (st > 0 ? ' · Değeri ' + fmtTRY(st * Number(val)) : '') : HasatLogic.isReturnableContainer(name) ? 'Geri dönüşlü' : '<span class="text-amberwarm-700">Maliyet girilmemiş</span>'}</p>
            <button type="button" data-buy-package="${escapeHtml(name)}" aria-label="${escapeHtml(name)} alımı gir" class="row-cta">Alım gir</button>
            <button type="button" data-edit-package="${escapeHtml(name)}" aria-label="${escapeHtml(name)} düzenle" class="row-cta">Düzenle</button>
          </div>
        </div>
      `;
      };
      const idle = entries.filter(([name]) => !used.has(name));
      const figures = [['Stoktaki ambalaj türü', String(Object.values(stockMap).filter(count => Number(count) > 0).length)],
        ['Ambalaj stok değeri', fmtTRY(stockWorth().packages)],
        ['Azalan ambalaj', String(HasatLogic.stockAlerts(state).packages.length)]];
      document.getElementById('pkgSummaryGrid').innerHTML = figures.map(([label, value]) => '<div class="rounded-xl border p-3"><p class="text-xs text-[#60675e]">' + label + '</p><p class="mt-1 font-semibold">' + value + '</p></div>').join('');
      grid.innerHTML = entries.filter(([name]) => used.has(name)).map(card).join('') + (idle.length
        ? '<details class="fold pkg-unused"' + (unusedOpen ? ' open' : '') + '><summary>Kullanılmayan ambalajlar <span>' + idle.length + ' tür · stokta yok</span></summary><div class="fold-body grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">' + idle.map(card).join('') + '</div></details>' : '');
      renderReturnableContainerPanel();
    }

    const addReturnableContainerBtn = document.getElementById('addReturnableContainerBtn');
    if (addReturnableContainerBtn) addReturnableContainerBtn.addEventListener('click', addReturnableContainerAsset);

    document.getElementById('alertPkgMin').addEventListener('change', e => {
      commitResult(HasatLedger.setAlertThreshold(state, 'pkgAlertThreshold', e.target.value), null, () => { renderAll(); renderPackagingCosts(); });
    });


    document.getElementById('pkgAddForm').addEventListener('submit', e => {
      e.preventDefault();
      const value = id => document.getElementById(id).value, name = value('pkgNewName').trim();
      commitResult(HasatLedger.addPackageType(state, { name, cost: value('pkgNewCost'), qty: value('pkgNewQty'), now: new Date() }), () => {
        e.target.reset();
        document.getElementById('pkgAddFold').open = false;
      });
      const idleFold = document.querySelector('.pkg-unused');
      if (idleFold && name && !(state.pkgStock[name] > 0)) idleFold.open = true;
    });

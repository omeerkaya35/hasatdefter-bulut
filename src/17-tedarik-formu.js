    // Tedarik formu: parti alımı, tek ürün, avans ve stoğa işleme.

    function syncProcFromUnit() {
      const qty = Math.max(0.5, parseFloat(document.getElementById('procQty').value) || 0);
      const unit = Math.max(0, parseFloat(document.getElementById('procUnitGoodsCost').value) || 0);
      document.getElementById('procGoodsCost').value = (unit * qty).toFixed(2);
    }
    function syncProcFromTotal() {
      const qty = Math.max(0.5, parseFloat(document.getElementById('procQty').value) || 0);
      const total = Math.max(0, parseFloat(document.getElementById('procGoodsCost').value) || 0);
      document.getElementById('procUnitGoodsCost').value = (total / qty).toFixed(2);
    }
    // Miktar değişince son yazılan alan esas alınır: bedel yazıldıysa birim fiyat, birim fiyat yazıldıysa bedel yenilenir.
    let procTotalTyped = false;
    document.getElementById('procUnitGoodsCost').addEventListener('input', () => { procTotalTyped = false; syncProcFromUnit(); });
    document.getElementById('procGoodsCost').addEventListener('input', () => { procTotalTyped = true; syncProcFromTotal(); });
    document.getElementById('procQty').addEventListener('input', () => procTotalTyped ? syncProcFromTotal() : syncProcFromUnit());

    function procurementTotal(record) { return HasatLedger.procurementTotal(record); }
    function getSupplierAdvanceApplied(record) { return HasatLedger.getSupplierAdvanceApplied(record); }
    function getSupplierAdvance(record) { return HasatLedger.getSupplierAdvance(state, record); }
    function getSupplierPayable(record) { return HasatLedger.getSupplierPayable(record); }
    function getSupplierExtra(record) { return HasatLedger.getSupplierExtra(record); }
    function getLegacyUnallocatedBalance(record) { return HasatLedger.getLegacyUnallocatedBalance(record); }
    function supplierExtraText(record) { return 'Ek ödeme ' + fmtTRY(getSupplierExtra(record)) + ' · ' + (record.supplierExtraStatus === 'Geri istenmeyecek' ? 'geri istenmeyecek' : 'karar bekliyor'); }
    if (document.getElementById('procDate') && !document.getElementById('procDate').value) {
      document.getElementById('procDate').value = HasatLogic.toLocalDateKey(new Date());
    }

    function updateProcAdvancePreview() {
      const amount = id => Math.max(0, Number(document.getElementById(id)?.value) || 0);
      const { existing, available, applied, remaining } = HasatLedger.supplierAdvancePreview(state, { supplier: (document.getElementById('procSupplier')?.value || '').trim() || 'Üretici',
        goodsCost: amount('procGoodsCost'), paid: amount('procPaid'), editingId: editingProcId });
      const a = document.getElementById('procAdvanceAvailablePreview'), b = document.getElementById('procAdvanceAppliedPreview'), c = document.getElementById('procAdvanceRemainingPreview'), noteEl = document.getElementById('procAdvancePreviewNote');
      if (a) a.textContent = fmtTRY(available); if (b) b.textContent = fmtTRY(applied); if (c) c.textContent = fmtTRY(remaining);
      if (noteEl) noteEl.textContent = existing ? 'Bu kayıtta daha önce mahsup edilen avans korunur; düzenleme sırasında ikinci kez mahsup yapılmaz.' : 'Aynı tedarikçideki teyitli eski avans, üreticiye nakit ödemeden sonra kalan ham ürün bedeline otomatik mahsup edilir. Nakliye, ambalaj ve stok maliyeti değişmez.';
    }
    function syncProcProductUI() {
      const select = document.getElementById('procProduct');
      const product = productCatalogEntry(select && select.value, { includeArchived: true });
      if (!product) return;
      const qty = document.getElementById('procQty');
      const label = document.getElementById('procQtyLabel');
      if (label) label.textContent = 'Miktar (' + product.purchaseUnit + ')';
      if (qty) {
        qty.step = String(product.quantityStep);
        qty.min = String(product.quantityStep);
        if (!Number(qty.value) || Number(qty.value) < product.quantityStep) qty.value = String(product.quantityStep);
      }
      const unitCostLabel = document.getElementById('procUnitGoodsCost')?.previousElementSibling;
      if (unitCostLabel) unitCostLabel.textContent = 'Birim Temin (₺/' + product.purchaseUnit + ')';
      const unitCost = document.getElementById('procUnitGoodsCost');
      if (unitCost && qty && document.activeElement !== unitCost) {
        unitCost.value = (Number(document.getElementById('procGoodsCost').value) / Math.max(0.000001, Number(qty.value) || 1)).toFixed(2);
      }
    }
    document.getElementById('procProduct')?.addEventListener('change', syncProcProductUI);
    ['procSupplier','procGoodsCost','procPaid','procQty','procUnitGoodsCost'].forEach(id => { document.getElementById(id)?.addEventListener('input', updateProcAdvancePreview); document.getElementById(id)?.addEventListener('change', updateProcAdvancePreview); });
    syncProcProductUI();
    updateProcAdvancePreview();
    function setProcEditMode(procId) {
      editingProcId = procId || null;
      procTotalTyped = false;
      const save = document.getElementById('saveProcBtn');
      if (save) save.textContent = editingProcId ? 'Alımı Güncelle' : 'Alımı Kaydet';
      document.getElementById('cancelProcEditBtn')?.classList.toggle('hidden', !editingProcId);
      const shared = hasSharedFreight((state.procurements || []).find(record => record.id === editingProcId));
      document.getElementById('procShipCost').readOnly = shared;
      document.getElementById('procShipNote').classList.toggle('hidden', !shared);
    }
    function resetProcForm() {
      procTotalTyped = false;
      document.getElementById('procForm').reset();
      document.getElementById('procDate').value = HasatLogic.toLocalDateKey(new Date());
      document.getElementById('procBatchName').value = '';
      document.getElementById('procQty').value = String(productCatalogEntry(document.getElementById('procProduct').value)?.quantityStep || 1);
      syncProcProductUI();
      document.getElementById('procUnitGoodsCost').value = '300';
      document.getElementById('procGoodsCost').value = '300.00';
      document.getElementById('procAdvance').value = '0';
      document.getElementById('procExtraChoice').value = 'advance';
      document.getElementById('procAdvanceNote').value = '';
      updateProcAdvancePreview();
    }
    /* Parti alımı: birden çok ürün tek nakliyeyle gelir. Her ürün kendi tedarik kaydını ve FIFO stok
       partisini alır; ortak nakliye ağırlığa göre paylaştırılıp kaydın shipCost alanına yazılır. */
    function showProcMode(mode) {
      const shipment = mode === 'shipment';
      document.getElementById('shipmentForm').classList.toggle('hidden', !shipment);
      document.getElementById('procForm').classList.toggle('hidden', shipment);
      document.getElementById('showShipmentBtn').setAttribute('aria-pressed', String(shipment));
      document.getElementById('showSingleProcBtn').setAttribute('aria-pressed', String(!shipment));
    }
    function newShipmentLine(product, supplier = '') {
      return { product, qty: '', unitPrice: '', goodsCost: '', pkgCost: '', supplier, paid: '', weightKg: '' };
    }
    // Son partide alınan ürünler; form ilkiyle başlar, "Ürün ekle" sıradakini getirir.
    function usualShipmentProducts() {
      const active = activeProductDefinitions();
      const last = (state.procurements || []).find(record => record.shipmentId);
      const ids = last ? (state.procurements || []).filter(record => record.shipmentId === last.shipmentId).map(record => record.productId).reverse() : ['prd_oil', 'prd_fig_duble', 'prd_walnut'];
      return [...new Set([...[...new Set(ids)].map(id => active.find(product => product.id === id)).filter(Boolean), ...active])];
    }
    function defaultShipmentLines() {
      return usualShipmentProducts().slice(0, 1).map(product => newShipmentLine(product.name));
    }
    function calculateShipment() {
      return HasatLedger.shipmentRows(state, { lines: shipmentDraft, freight: document.getElementById('shipmentShipCost').value, handling: document.getElementById('shipmentHandlingCost').value });
    }
    function unitCostText(definition, unitCost) {
      const perStock = fmtTRY(unitCost) + ' / ' + definition.stockUnit;
      return definition.saleUnit === definition.stockUnit ? [perStock] : [perStock, fmtTRY(unitCost * (Number(definition.saleToStockFactor) || 1)) + ' / ' + definition.saleUnit];
    }
    function renderShipmentPreview() {
      const items = calculateShipment();
      const sum = key => items.reduce((total, item) => total + item[key], 0);
      const cell = value => '<td class="text-right whitespace-nowrap">' + value + '</td>';
      document.getElementById('shipmentPreview').innerHTML = items.length ? items.map(item =>
        '<tr><td class="font-medium">' + escapeHtml(item.line.product) + '</td>' + cell(fmtNum(item.weightKg, 3) + ' kg') + cell(fmtTRY(item.goodsCost)) + cell(fmtTRY(item.pkgCost)) + cell(fmtTRY(item.shipCost)) + cell(fmtTRY(item.total)) +
        cell(item.stockQty > 0 ? unitCostText(item.definition, item.unitCost).map((text, i) => '<div class="' + (i ? 'text-xs text-[#60675e]' : 'font-semibold') + '">' + escapeHtml(text) + '</div>').join('') : '—') + '</tr>'
      ).join('') + '<tr class="font-semibold"><td>Toplam</td>' + cell(fmtNum(sum('weightKg'), 3) + ' kg') + cell(fmtTRY(sum('goodsCost'))) + cell(fmtTRY(sum('pkgCost'))) + cell(fmtTRY(sum('shipCost'))) + cell(fmtTRY(sum('total'))) + cell('—') + '</tr>'
        : '<tr><td colspan="7" class="text-xs text-[#60675e]">Miktar ve bedelleri yazdıkça birim maliyetler burada hesaplanır.</td></tr>';
    }
    function renderShipmentForm() {
      // Ürün yeniden adlandırılmış ya da arşivlenmiş olabilir; taslak güncel katalogla eşlenir.
      shipmentDraft = shipmentDraft.filter(line => { const definition = productCatalogEntry(line.product); if (definition && definition.active) line.product = definition.name; return !!definition && definition.active; });
      const names = [...new Set((state.procurements || []).map(record => String(record.supplier || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
      document.getElementById('supplierNames').innerHTML = names.map(name => '<option value="' + escapeHtml(name) + '"></option>').join('');
      document.getElementById('shipmentLines').innerHTML = shipmentDraft.map((line, i) => {
        const definition = productCatalogEntry(line.product), unit = definition ? definition.purchaseUnit : 'kg';
        const attrs = key => 'data-ship-line="' + i + '" data-ship-field="' + key + '" value="' + escapeHtml(line[key]) + '" class="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white"';
        const field = (key, label) => '<label class="text-xs text-[#60675e]">' + escapeHtml(label) + '<input type="number" inputmode="decimal" min="0" step="any" ' + attrs(key) + ' /></label>';
        return '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl border bg-white p-4">' +
          '<label class="text-xs text-[#60675e]">Ürün<select data-ship-line="' + i + '" data-ship-field="product" class="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white">' + productOptionsMarkup(line.product, false, 'purchaseUnit') + '</select></label>' +
          field('qty', 'Miktar (' + unit + ')') + field('unitPrice', 'Alış fiyatı (₺/' + unit + ')') + field('goodsCost', 'Ürün bedeli (₺)') +
          field('pkgCost', 'Nakliye ambalajı (₺)') + (HasatLedger.needsManualWeight(definition) ? field('weightKg', 'Toplam ağırlık (kg)') : '') +
          '<label class="text-xs text-[#60675e]">Üretici<input type="text" maxlength="80" list="supplierNames" ' + attrs('supplier') + ' /></label>' + field('paid', 'Üreticiye ödenen (₺)') +
          '<div class="flex items-end justify-end"><button type="button" data-ship-remove="' + i + '" class="px-3 py-2 text-xs text-red-700" aria-label="' + escapeHtml(line.product + ' satırını kaldır') + '">Kaldır</button></div></div>';
      }).join('');
      renderShipmentPreview();
    }
    function resetShipmentForm() {
      ['shipmentName', 'shipmentShipCost', 'shipmentHandlingCost', 'shipmentDueDate'].forEach(id => { document.getElementById(id).value = ''; });
      document.getElementById('shipmentDate').value = HasatLogic.toLocalDateKey(new Date());
      shipmentDraft = defaultShipmentLines();
      renderShipmentForm();
    }
    function shipmentRecords(shipmentId) { return HasatLedger.shipmentRecords(state, shipmentId); }
    function setShipmentField(target) {
      const line = shipmentDraft[Number(target.dataset.shipLine)], key = target.dataset.shipField;
      if (!line || !key) return;
      line[key] = target.value;
      if (key === 'product') { renderShipmentForm(); return; }
      // Alış fiyatı ile ürün bedeli birbirini tamamlar: son yazılan esas alınır.
      if (key === 'unitPrice' || key === 'goodsCost') line.by = key;
      const qty = Number(line.qty), paired = { unitPrice: 'goodsCost', goodsCost: 'unitPrice', qty: line.by === 'goodsCost' ? 'unitPrice' : 'goodsCost' }[key];
      if (paired && qty > 0) {
        const source = paired === 'goodsCost' ? line.unitPrice : line.goodsCost;
        line[paired] = source === '' ? '' : (paired === 'goodsCost' ? Number(source) * qty : Number(source) / qty).toFixed(2);
        const other = document.querySelector('[data-ship-line="' + target.dataset.shipLine + '"][data-ship-field="' + paired + '"]');
        if (other) other.value = line[paired];
      }
      renderShipmentPreview();
    }
    document.getElementById('shipmentLines').addEventListener('input', event => setShipmentField(event.target));
    document.getElementById('shipmentLines').addEventListener('click', event => {
      const index = event.target.dataset.shipRemove;
      if (index === undefined) return;
      shipmentDraft.splice(Number(index), 1);
      renderShipmentForm();
    });
    ['shipmentShipCost', 'shipmentHandlingCost'].forEach(id => document.getElementById(id).addEventListener('input', renderShipmentPreview));
    document.getElementById('addShipmentLine').addEventListener('click', () => {
      const used = shipmentDraft.map(line => line.product), active = usualShipmentProducts();
      const next = active.find(product => !used.includes(product.name)) || active[0];
      if (!next) { showToast('Önce Ürün Yönetimi bölümünden etkin bir ürün tanımlayın.'); return; }
      shipmentDraft.push(newShipmentLine(next.name, shipmentDraft.length ? shipmentDraft[shipmentDraft.length - 1].supplier : ''));
      renderShipmentForm();
    });
    document.getElementById('showShipmentBtn').addEventListener('click', () => {
      if (editingProcId) { setProcEditMode(null); resetProcForm(); }
      showProcMode('shipment');
    });
    document.getElementById('showSingleProcBtn').addEventListener('click', () => showProcMode('single'));
    document.getElementById('shipmentForm').addEventListener('submit', event => {
      event.preventDefault();
      const value = id => document.getElementById(id).value;
      commitResult(HasatLedger.recordShipment(state, { lines: shipmentDraft, freight: value('shipmentShipCost'), handling: value('shipmentHandlingCost'),
        name: value('shipmentName'), date: value('shipmentDate'), dueDate: value('shipmentDueDate'), now: new Date() }), resetShipmentForm);
    });
    resetShipmentForm();
    resetPackageForm();
    showProcMode('shipment');

    document.getElementById('cancelProcEditBtn')?.addEventListener('click', () => {
      setProcEditMode(null);
      resetProcForm();
      showToast('Düzenleme bırakıldı; tedarik kaydı değişmedi.');
    });
    document.getElementById('procForm').addEventListener('submit', e => {
      e.preventDefault();
      const value = id => document.getElementById(id).value;
      const result = HasatLedger.recordProcurement(state, {
        editingId: editingProcId, product: value('procProduct'), qty: value('procQty'), goodsCost: value('procGoodsCost'), shipCost: value('procShipCost'), pkgCost: value('procPkgCost'),
        supplier: value('procSupplier'), paid: value('procPaid'), overpaid: value('procAdvance'), extraChoice: value('procExtraChoice'), note: value('procAdvanceNote'),
        dueDate: value('procDueDate'), date: value('procDate'), batchName: value('procBatchName'), now: new Date()
      });
      commitResult(result, () => { setProcEditMode(null); resetProcForm(); });
      const box = { qty: 'procQty', goodsCost: 'procGoodsCost', note: 'procAdvanceNote' }[result.field];
      if (box) document.getElementById(box).focus?.();
    });

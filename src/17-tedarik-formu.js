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

    function procurementTotal(record) {
      return (Number(record.goodsCost) || 0) + (Number(record.shipCost) || 0) + (Number(record.pkgCost) || 0);
    }

    // Supplier advances reduce a later payable only; they never reduce FIFO stock cost.
    function supplierNameKey(value) { return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR'); }
    function getSupplierAdvanceApplied(record) { return (Array.isArray(record && record.supplierAdvanceApplications) ? record.supplierAdvanceApplications : []).reduce((sum, app) => sum + Math.max(0, Number(app && app.amount) || 0), 0); }
    function getSupplierAdvanceUsed(record) {
      const sourceId = String(record && record.id || ''); if (!sourceId) return 0;
      return (state.procurements || []).reduce((sum, target) => sum + (Array.isArray(target && target.supplierAdvanceApplications) ? target.supplierAdvanceApplications : []).reduce((part, app) => part + (String(app && app.sourceProcurementId || '') === sourceId ? Math.max(0, Number(app.amount) || 0) : 0), 0), 0);
    }
    function getSupplierAdvance(record) { return Math.max(0, Number(((Number(record && record.supplierAdvanceAmount) || 0) - getSupplierAdvanceUsed(record)).toFixed(2))); }
    function getSupplierPayable(record) { if (!record || !Object.prototype.hasOwnProperty.call(record, 'supplierPaidAmount')) return 0; return Math.max(0, Number(((Number(record.goodsCost) || 0) - (Number(record.supplierPaidAmount) || 0) - getSupplierAdvanceApplied(record)).toFixed(2))); }
    // Avans olmayan fazla ödeme: borca, sonraki alımlara, maliyete ve kâra karışmaz; kararı kullanıcı verir.
    function getSupplierExtra(record) { return Math.max(0, Number(record && record.supplierExtraAmount) || 0); }
    function supplierExtraText(record) { return 'Ek ödeme ' + fmtTRY(getSupplierExtra(record)) + ' · ' + (record.supplierExtraStatus === 'Geri istenmeyecek' ? 'geri istenmeyecek' : 'karar bekliyor'); }
    function getLegacyUnallocatedBalance(record) { if (!record || Object.prototype.hasOwnProperty.call(record, 'supplierPaidAmount')) return 0; return Math.max(0, procurementTotal(record) - (Number(record.paidAmount) || 0)); }
    function getAvailableSupplierAdvance(supplier, excludeProcurementId = null) {
      const key = supplierNameKey(supplier); if (!key) return 0;
      return Number((state.procurements || []).reduce((sum, source) => { if (!source || String(source.id || '') === String(excludeProcurementId || '') || source.supplierAdvanceConfirmed !== true) return sum; return supplierNameKey(source.supplierAdvanceRecipient || source.supplier) === key ? sum + getSupplierAdvance(source) : sum; }, 0).toFixed(2));
    }
    function buildSupplierAdvanceApplications(supplier, maximumAmount, excludeProcurementId = null) {
      let remaining = Math.max(0, Number(maximumAmount) || 0); const key = supplierNameKey(supplier); if (!key || remaining <= 0) return [];
      const sources = (state.procurements || []).filter(source => source && String(source.id || '') !== String(excludeProcurementId || '') && source.supplierAdvanceConfirmed === true && supplierNameKey(source.supplierAdvanceRecipient || source.supplier) === key).slice().sort((a,b) => String(a.procurementDate || a.date || '').localeCompare(String(b.procurementDate || b.date || '')) || String(a.id || '').localeCompare(String(b.id || '')));
      const applications = [];
      for (const source of sources) { if (remaining <= .005) break; const available = getSupplierAdvance(source); if (available <= .005) continue; const amount = Number(Math.min(available,remaining).toFixed(2)); if (amount <= 0) continue; applications.push({sourceProcurementId:String(source.id),sourceBatchCode:source.batchCode||'',supplier:String(supplier||'').trim(),amount,appliedAt:new Date().toISOString()}); remaining = Number((remaining-amount).toFixed(2)); }
      return applications;
    }
    function productProcurementBatchCode(product, productId, date) {
      const definition = productCatalogEntry(productId || product, { includeArchived: true });
      if (!definition || definition.legacy) return HasatLogic.getProcurementBatchCode(state.procurements, product, date);
      const prefix = definition.batchPrefix || 'PRD';
      const rows = (state.procurements || []).filter(item =>
        item && (item.productId === definition.id ||
          (!item.productId && productCatalogEntry(item.product, { includeArchived: true })?.id === definition.id)));
      const max = rows.reduce((value, item) => {
        const code = String(item.batchCode || '');
        const digits = code.startsWith(prefix) ? Number(code.slice(prefix.length)) : 0;
        return Number.isFinite(digits) ? Math.max(value, digits) : value;
      }, 0);
      return prefix + String(max + 1).padStart(2, '0');
    }

    function applyProcurementStockChange(oldRecord, newRecord) {
      // Each procurement creates exactly one immutable FIFO batch. Procurement
      // quantities and costs are converted to the product's stock unit once.
      if (!oldRecord && newRecord) {
        const batchId = 'stock_' + newRecord.id;
        if ((state.stock || []).some(item => item.id === batchId)) {
          showToast('Bu tedarik kaydının stok parti kimliği zaten mevcut. Olası çift kayıt nedeniyle işlem durduruldu.');
          return false;
        }
        const definition = productCatalogEntry(newRecord.productId || newRecord.product, { includeArchived: true });
        if (!definition) { showToast('Tedarik ürününün katalog tanımı bulunamadı.'); return false; }
        const qty = Math.max(0, Number(newRecord.qty) || 0);
        if (qty <= 0) { showToast('Tedarik miktarı sıfırdan büyük olmalıdır.'); return false; }
        const factor = Number(definition.purchaseToStockFactor) || 1;
        const stockQty = HasatProductCatalog.toStockQuantity(definition, qty, 'purchase');
        if (stockQty <= 0) { showToast('Tedarik miktarı stok birimine çevrilemedi.'); return false; }
        newRecord.productId = definition.id;
        newRecord.purchaseUnitSnapshot = definition.purchaseUnit;
        newRecord.purchaseToStockFactorSnapshot = factor;
        newRecord.stockUnitSnapshot = definition.stockUnit;
        newRecord.stockQtyAdded = stockQty;
        newRecord.procurementDate = newRecord.procurementDate || HasatLogic.toLocalDateKey(new Date());
        newRecord.batchCode = newRecord.batchCode || productProcurementBatchCode(newRecord.product, definition.id, newRecord.procurementDate);
        newRecord.batchName = String(newRecord.batchName || '').trim() || (newRecord.supplier || 'Üretici') + ' · ' + newRecord.procurementDate;
        state.stock.push({
          id: batchId,
          productId: definition.id,
          name: newRecord.batchCode + ' · ' + newRecord.batchName,
          category: newRecord.product,
          unit: definition.stockUnit,
          qty: stockQty,
          cost: Number((procurementTotal(newRecord) / stockQty).toFixed(4)),
          procurementId: newRecord.id,
          batchCode: newRecord.batchCode,
          batchName: newRecord.batchName,
          supplier: newRecord.supplier || 'Üretici',
          procurementDate: newRecord.procurementDate,
          createdAt: newRecord.procurementDate
        });
        newRecord.stockBatchId = batchId;
        return true;
      }

      if (oldRecord && !newRecord) {
        const batch = findProcurementStockBatch(oldRecord);
        if (!batch || (batch.procurementId && batch.procurementId !== oldRecord.id)) {
          showToast('Bu tedarik kaydının stok partisi kimliği doğrulanamadı. Stok güvenliği için silme engellendi; mevcut kayıt korundu.');
          return false;
        }
        const addedQty = Math.max(0, Number(oldRecord.stockQtyAdded) || Number(oldRecord.qty) || 0);
        const remainingQty = Math.max(0, Number(batch.qty) || 0);
        const consumedQty = Math.max(0, addedQty - remainingQty);
        if (consumedQty > 0.000001) {
          showToast('Bu tedarik partisinden ' + fmtNum(consumedQty) + ' stok birimi tüketilmiş. Geçmiş satışların stok izi korunacağı için tedarik kaydı silinemez.');
          return false;
        }
        state.stock = state.stock.filter(item => item.id !== batch.id);
        return true;
      }

      if (oldRecord && newRecord) {
        const batch = findProcurementStockBatch(oldRecord);
        const oldDefinition = productCatalogEntry(oldRecord.productId || oldRecord.product, { includeArchived: true });
        const newDefinition = productCatalogEntry(newRecord.productId || newRecord.product, { includeArchived: true });
        if (!oldDefinition || !newDefinition || oldDefinition.id !== newDefinition.id) {
          showToast('Mevcut tedarik kaydının ürün kimliği değiştirilemez. Başka ürün için yeni tedarik kaydı açın.');
          return false;
        }
        if (!batch) {
          const materialChanged = Number(oldRecord.qty) !== Number(newRecord.qty) ||
            Number(oldRecord.goodsCost) !== Number(newRecord.goodsCost) ||
            Number(oldRecord.shipCost || 0) !== Number(newRecord.shipCost || 0) ||
            Number(oldRecord.pkgCost || 0) !== Number(newRecord.pkgCost || 0);
          if (materialChanged) {
            showToast('Bu eski tedarik kaydının stok partisi kesin olarak belirlenemiyor. Miktar veya maliyet değişikliği engellendi; stok ve kayıt korunuyor.');
            return false;
          }
          return true;
        }
        if (batch.procurementId && batch.procurementId !== oldRecord.id) {
          showToast('Tedarik kaydı ile stok partisi farklı kimliklere bağlı. Değişiklik güvenlik nedeniyle engellendi.');
          return false;
        }
        const oldFactor = Number(oldRecord.purchaseToStockFactorSnapshot) ||
          Number(oldDefinition.purchaseToStockFactor) || 1;
        const newFactor = Number(newDefinition.purchaseToStockFactor) || 1;
        const addedQty = Math.max(0, Number(oldRecord.stockQtyAdded) ||
          HasatProductCatalog.toStockQuantity(oldDefinition, Number(oldRecord.qty) || 0, 'purchase'));
        const remainingQty = Math.max(0, Number(batch.qty) || 0);
        if (remainingQty > addedQty + 0.001) {
          showToast('Stok partisi kalan miktarı başlangıç miktarını aşıyor. Önce stok mutabakatı yapılmalı; tedarik düzenlemesi durduruldu.');
          return false;
        }
        const alreadyConsumed = Math.max(0, addedQty - remainingQty);
        const materialBasisChanged =
          Number(oldRecord.qty) !== Number(newRecord.qty) ||
          Number(oldRecord.goodsCost) !== Number(newRecord.goodsCost) ||
          Number(oldRecord.shipCost || 0) !== Number(newRecord.shipCost || 0) ||
          Number(oldRecord.pkgCost || 0) !== Number(newRecord.pkgCost || 0) ||
          Math.abs(oldFactor - newFactor) > 0.0000001 ||
          String(oldRecord.purchaseUnitSnapshot || oldDefinition.purchaseUnit) !== String(newDefinition.purchaseUnit) ||
          String(oldRecord.procurementDate || '') !== String(newRecord.procurementDate || '');
        if (alreadyConsumed > 0.000001 && materialBasisChanged) {
          showToast('Bu tedarik partisinden satış veya çıkış yapılmış. Geçmiş satış maliyetlerini değiştirmemek için miktar, maliyet, birim dönüşümü ve tedarik tarihi kilitlendi; yalnızca açıklama ve ödeme bilgileri düzenlenebilir. Miktar, tarih, alış bedeli, nakliye ve ambalajı, partinin satırındaki “Partiyi düzelt” düğmesinden düzeltebilirsiniz.');
          return false;
        }
        const purchaseQty = Math.max(0, Number(newRecord.qty) || 0);
        const revisedStockQty = HasatProductCatalog.toStockQuantity(newDefinition, purchaseQty, 'purchase');
        if (revisedStockQty <= 0 || revisedStockQty + 0.000001 < alreadyConsumed) {
          showToast('Yeni tedarik miktarı, bu partiden daha önce tüketilmiş stok miktarından düşük olamaz.');
          return false;
        }
        batch.qty = Number((revisedStockQty - alreadyConsumed).toFixed(3));
        batch.cost = Number((procurementTotal(newRecord) / revisedStockQty).toFixed(4));
        // A renamed product keeps the original batch label; the immutable ID
        // carries the association to the current catalog entry.
        batch.productId = newDefinition.id;
        batch.unit = newDefinition.stockUnit;
        newRecord.productId = newDefinition.id;
        newRecord.purchaseUnitSnapshot = newDefinition.purchaseUnit;
        newRecord.purchaseToStockFactorSnapshot = newFactor;
        newRecord.stockUnitSnapshot = newDefinition.stockUnit;
        newRecord.procurementDate = newRecord.procurementDate || oldRecord.procurementDate || '';
        newRecord.batchCode = oldRecord.batchCode || productProcurementBatchCode(newRecord.product, newDefinition.id, newRecord.procurementDate);
        newRecord.batchName = String(newRecord.batchName || oldRecord.batchName || '').trim() ||
          (newRecord.supplier || 'Üretici') + (newRecord.procurementDate ? ' · ' + newRecord.procurementDate : '');
        batch.name = oldRecord.product === newRecord.product
          ? newRecord.batchCode + ' · ' + newRecord.batchName
          : batch.name;
        batch.batchCode = newRecord.batchCode;
        batch.batchName = newRecord.batchName;
        batch.supplier = newRecord.supplier || 'Üretici';
        batch.procurementDate = newRecord.procurementDate;
        batch.createdAt = newRecord.procurementDate;
        newRecord.stockBatchId = batch.id;
        newRecord.stockQtyAdded = revisedStockQty;
        return true;
      }
      return false;
    }
    if (document.getElementById('procDate') && !document.getElementById('procDate').value) {
      document.getElementById('procDate').value = HasatLogic.toLocalDateKey(new Date());
    }

    function createProcurementRecordId() {
      const base = 'p_' + Date.now();
      const used = new Set((state.procurements || []).map(record => String(record && record.id || '')));
      let candidate = base, suffix = 0;
      while (used.has(candidate) || (state.stock || []).some(batch => String(batch && batch.procurementId || '') === candidate || String(batch && batch.id || '') === 'stock_' + candidate)) {
        suffix += 1;
        candidate = base + '_' + suffix;
      }
      return candidate;
    }
    function updateProcAdvancePreview() {
      const supplier = (document.getElementById('procSupplier')?.value || '').trim() || 'Üretici';
      const goodsCost = Math.max(0, Number(document.getElementById('procGoodsCost')?.value) || 0);
      const supplierPaid = Math.max(0, Number(document.getElementById('procPaid')?.value) || 0);
      const current = editingProcId ? (state.procurements || []).find(item => item.id === editingProcId) : null;
      const available = getAvailableSupplierAdvance(supplier, editingProcId);
      const applied = current ? getSupplierAdvanceApplied(current) : Math.min(available, Math.max(0, goodsCost - supplierPaid));
      const remaining = current ? available : Math.max(0, available - applied);
      const a = document.getElementById('procAdvanceAvailablePreview'), b = document.getElementById('procAdvanceAppliedPreview'), c = document.getElementById('procAdvanceRemainingPreview'), noteEl = document.getElementById('procAdvancePreviewNote');
      if (a) a.textContent = fmtTRY(available); if (b) b.textContent = fmtTRY(applied); if (c) c.textContent = fmtTRY(remaining);
      if (noteEl) noteEl.textContent = current ? 'Bu kayıtta daha önce mahsup edilen avans korunur; düzenleme sırasında ikinci kez mahsup yapılmaz.' : 'Aynı tedarikçideki teyitli eski avans, üreticiye nakit ödemeden sonra kalan ham ürün bedeline otomatik mahsup edilir. Nakliye, ambalaj ve stok maliyeti değişmez.';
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
    // Ağırlık alış ya da stok biriminden bulunur; adetle alınan ürünlerde kullanıcı kg yazar.
    function purchaseWeightKg(definition, qty, manualKg) {
      if (!definition || !(qty > 0)) return 0;
      const isMass = unit => unit === 'kg' || unit === 'g';
      if (isMass(definition.purchaseUnit)) return HasatProductCatalog.convertQuantityUnit(qty, definition.purchaseUnit, 'kg');
      if (isMass(definition.stockUnit)) return HasatProductCatalog.convertQuantityUnit(HasatProductCatalog.toStockQuantity(definition, qty, 'purchase'), definition.stockUnit, 'kg');
      return Math.max(0, Number(manualKg) || 0);
    }
    function needsManualWeight(definition) {
      return !!definition && ![definition.purchaseUnit, definition.stockUnit].some(unit => unit === 'kg' || unit === 'g');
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
    function shipmentLineIsEmpty(line) {
      return ['qty', 'goodsCost', 'unitPrice', 'pkgCost', 'paid', 'weightKg'].every(key => String(line[key]).trim() === '');
    }
    function calculateShipment() {
      const lines = shipmentDraft.filter(line => !shipmentLineIsEmpty(line)).map(line => {
        const definition = productCatalogEntry(line.product), qty = Number(line.qty) || 0;
        return { line, definition, qty, goodsCost: Number(line.goodsCost) || 0, pkgCost: Number(line.pkgCost) || 0, weightKg: purchaseWeightKg(definition, qty, line.weightKg) };
      });
      const split = id => HasatLogic.allocateByWeight(Number(document.getElementById(id).value) || 0, lines.map(item => item.weightKg));
      const freight = split('shipmentShipCost'), handling = split('shipmentHandlingCost');
      return lines.map((item, i) => {
        const shares = withFreight({}, freight[i], handling[i]);
        const total = Number((item.goodsCost + item.pkgCost + shares.shipCost).toFixed(2));
        const stockQty = item.definition && item.qty > 0 ? HasatProductCatalog.toStockQuantity(item.definition, item.qty, 'purchase') : 0;
        return { ...item, ...shares, total, stockQty, unitCost: stockQty > 0 ? total / stockQty : 0 };
      });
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
          field('pkgCost', 'Nakliye ambalajı (₺)') + (needsManualWeight(definition) ? field('weightKg', 'Toplam ağırlık (kg)') : '') +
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
    function shipmentRecords(shipmentId) {
      return shipmentId ? (state.procurements || []).filter(record => record.shipmentId === shipmentId) : [];
    }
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
      const shipRaw = String(document.getElementById('shipmentShipCost').value).trim(), shipTotal = shipRaw ? Number(shipRaw) : 0;
      const handlingRaw = String(document.getElementById('shipmentHandlingCost').value).trim(), handlingTotal = handlingRaw ? Number(handlingRaw) : 0;
      const items = calculateShipment();
      if (!items.length) { showToast('En az bir ürünün miktarını ve bedelini girin.'); return; }
      if (!Number.isFinite(shipTotal) || shipTotal < 0) { showToast('Toplam nakliye sıfır veya pozitif bir tutar olmalıdır.'); return; }
      if (!Number.isFinite(handlingTotal) || handlingTotal < 0) { showToast('Nakliye hamaliyesi sıfır veya pozitif bir tutar olmalıdır.'); return; }
      for (const item of items) {
        const name = item.line.product, step = item.definition ? Number(item.definition.quantityStep) || 1 : 1;
        if (!item.definition || !item.definition.active) { showToast(name + ': etkin bir ürün seçin.'); return; }
        if (!(item.qty > 0) || Math.abs(item.qty / step - Math.round(item.qty / step)) > 0.000001) { showToast(name + ': miktar ' + fmtNum(step, 3) + ' ' + item.definition.purchaseUnit + ' adımlarına uygun ve sıfırdan büyük olmalıdır.'); return; }
        if (String(item.line.goodsCost).trim() === '') { showToast(name + ': ürün bedelini veya alış fiyatını girin.'); return; }
        if (['goodsCost', 'pkgCost', 'paid'].some(key => { const value = Number(item.line[key]); return !Number.isFinite(value) || value < 0; })) { showToast(name + ': tutarlar sıfır veya pozitif olmalıdır.'); return; }
        if (Number(item.line.paid) > item.goodsCost + 0.005) { showToast(name + ': üreticiye ödenen, ürün bedelini aşamaz. Fazla ödeme (avans) için “Tek ürün” formunu kullanın.'); return; }
        if (shipTotal + handlingTotal > 0 && !(item.weightKg > 0)) { showToast(name + ': nakliye ve hamaliyenin paylaştırılması için toplam ağırlığı kg olarak girin.'); return; }
      }
      const previousState = structuredClone(state);
      const procurementDate = document.getElementById('shipmentDate').value || HasatLogic.toLocalDateKey(new Date());
      const shipmentName = document.getElementById('shipmentName').value.trim();
      const shipmentId = 'ship_' + createProcurementRecordId();
      state.procurements = Array.isArray(state.procurements) ? state.procurements : [];
      for (const item of items) {
        const supplier = item.line.supplier.trim() || 'Üretici', supplierPaidAmount = Number(item.line.paid) || 0;
        // Her kayıt sıradakinden önce eklenir; böylece eski avans iki ürüne birden mahsup edilmez.
        const applications = buildSupplierAdvanceApplications(supplier, Math.max(0, item.goodsCost - supplierPaidAmount));
        const record = {
          id: createProcurementRecordId(), supplier, product: item.definition.name, productId: item.definition.id,
          qty: item.qty, goodsCost: item.goodsCost, shipCost: item.shipCost, pkgCost: item.pkgCost,
          dueDate: document.getElementById('shipmentDueDate').value || '', procurementDate, batchName: shipmentName,
          shipmentId, shipmentName, supplierPaidAmount,
          supplierAdvanceAmount: 0, supplierAdvanceRecipient: '', supplierAdvanceNote: '', supplierAdvanceConfirmed: false,
          supplierAdvanceApplications: applications,
          supplierAdvanceAppliedAmount: Number(applications.reduce((sum, app) => sum + Math.max(0, Number(app && app.amount) || 0), 0).toFixed(2))
        };
        if (item.handlingCost > 0) record.handlingCost = item.handlingCost;
        if (needsManualWeight(item.definition)) record.shipmentWeightKg = item.weightKg;
        if (!applyProcurementStockChange(null, record)) { state = previousState; return; }
        state.procurements.unshift(record);
      }
      if (!saveState()) { state = previousState; renderAll(); renderProcurements(); return; }
      resetShipmentForm();
      renderAll(); renderProcurements(); renderOrders();
      showToast('Parti kaydedildi: ' + items.length + ' ürün, nakliye payları dahil birim maliyetleriyle stoğa girdi.');
    });
    // Miktar değişince veya partiden ürün silinince toplam nakliye korunur, paylar yeniden dağıtılır.
    // Satışı yapılmış partilerin payı kilitlidir; kalan nakliye diğer ürünlere ağırlıkla bölünür.
    function rebalanceShipmentFreight(total, records) {
      const isLocked = record => {
        const batch = findProcurementStockBatch(record);
        return !batch || (Number(record.stockQtyAdded) || Number(record.qty) || 0) - (Number(batch.qty) || 0) > 0.000001;
      };
      const open = records.filter(record => !isLocked(record));
      const left = (amount, read) => Number((amount - records.filter(record => !open.includes(record)).reduce((sum, record) => sum + read(record), 0)).toFixed(2));
      const weights = open.map(record => purchaseWeightKg(productCatalogEntry(record.productId || record.product, { includeArchived: true }), Number(record.qty) || 0, record.shipmentWeightKg));
      const freight = left(total.freight, freightOf), handling = left(total.handling, handlingOf);
      if (!open.length || weights.some(weight => !(weight > 0))) return freight + handling <= 0.005;
      const freightShares = HasatLogic.allocateByWeight(freight, weights), handlingShares = HasatLogic.allocateByWeight(handling, weights);
      for (let i = 0; i < open.length; i++) {
        const updated = withFreight(open[i], freightShares[i], handlingShares[i]);
        if (Number(open[i].shipCost) === updated.shipCost && handlingOf(open[i]) === handlingOf(updated)) continue;
        if (!applyProcurementStockChange(open[i], updated)) return false;
        state.procurements[state.procurements.findIndex(record => record.id === updated.id)] = updated;
      }
      return true;
    }
    function shipmentFreightTotal(shipmentId) {
      const sum = read => Number(shipmentRecords(shipmentId).reduce((total, record) => total + read(record), 0).toFixed(2));
      return { freight: sum(freightOf), handling: sum(handlingOf) };
    }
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
      const product = document.getElementById('procProduct').value;
      const selectedDefinition = productCatalogEntry(product, { includeArchived: true });
      if (!selectedDefinition || (!selectedDefinition.active && !editingProcId)) { showToast('Yeni tedarik için aktif ürün seçilmelidir.'); return; }
      const qtyRaw = String(document.getElementById('procQty').value || '').trim();
      const goodsCostRaw = String(document.getElementById('procGoodsCost').value || '').trim();
      const shipCostRaw = String(document.getElementById('procShipCost').value || '').trim();
      const pkgCostRaw = String(document.getElementById('procPkgCost').value || '').trim();
      const supplierPaidRaw = String(document.getElementById('procPaid').value || '').trim();
      const supplierAdvanceRaw = String(document.getElementById('procAdvance').value || '').trim();
      const supplierAdvanceNote = String(document.getElementById('procAdvanceNote').value || '').trim();
      const qty = Number(qtyRaw);
      const goodsCost = Number(goodsCostRaw);
      // Formda yalnız nakliye görünür; kaydın hamaliye payı korunur.
      const heldHandling = handlingOf((state.procurements || []).find(record => record.id === editingProcId));
      const shipCost = withFreight({}, shipCostRaw ? Number(shipCostRaw) : 0, heldHandling).shipCost;
      const pkgCost = pkgCostRaw ? Number(pkgCostRaw) : 0;
      const supplier = document.getElementById('procSupplier').value.trim() || 'Üretici';
      const supplierPaidAmount = supplierPaidRaw ? Number(supplierPaidRaw) : 0;
      const overpaid = supplierAdvanceRaw ? Number(supplierAdvanceRaw) : 0;
      const extraStatus = ['Karar bekliyor', 'Geri istenmeyecek'].find(value => value === document.getElementById('procExtraChoice').value) || '';
      const supplierAdvanceAmount = extraStatus && overpaid >= 0 ? 0 : overpaid; // Geçersiz tutar aşağıdaki denetimde yakalanır.
      const selectedProductForQty = productCatalogEntry(product, { includeArchived: true });
      const purchaseStep = selectedProductForQty ? Number(selectedProductForQty.quantityStep) || 1 : 1;
      if (!qtyRaw || !Number.isFinite(qty) || qty <= 0 ||
          Math.abs(qty / purchaseStep - Math.round(qty / purchaseStep)) > 0.000001) {
        showToast('Tedarik miktarı ürün tanımındaki alış miktar adımına uygun olmalıdır.');
        document.getElementById('procQty').focus?.();
        return;
      }
      if (!goodsCostRaw || !Number.isFinite(goodsCost) || goodsCost < 0) {
        showToast('Ham ürün bedeli sıfır veya pozitif, geçerli bir tutar olmalıdır.');
        document.getElementById('procGoodsCost').focus?.();
        return;
      }
      if (!Number.isFinite(shipCost) || shipCost < heldHandling ||
          !Number.isFinite(pkgCost) || pkgCost < 0 ||
          !Number.isFinite(supplierPaidAmount) || supplierPaidAmount < 0 ||
          !Number.isFinite(supplierAdvanceAmount) || supplierAdvanceAmount < 0) {
        showToast('Nakliye, ambalaj, üretici ödemesi ve avans alanları sıfır veya pozitif, geçerli tutarlar olmalıdır.'); return;
      }
      if (supplierAdvanceAmount > 0 && !supplierAdvanceNote) { showToast('Fazla ödeme / avans kaydı için açıklama girilmelidir.'); document.getElementById('procAdvanceNote').focus?.(); return; }
      if (supplierPaidAmount > goodsCost + 0.005) {
        showToast('Üreticiye yapılan ödeme ham ürün bedelini aşamaz. Nakliye ve ambalaj giderleri ayrı izlenir.');
        return;
      }
      const dueDate = document.getElementById('procDueDate').value || '';
      const idx = editingProcId ? state.procurements.findIndex(x => x.id === editingProcId) : -1;
      const oldRecord = idx >= 0 ? state.procurements[idx] : null;
      const procurementDate = document.getElementById('procDate').value || (oldRecord && oldRecord.procurementDate) || (oldRecord ? '' : HasatLogic.toLocalDateKey(new Date()));
      const batchName = document.getElementById('procBatchName').value.trim();
      const previousState = structuredClone(state);
      const oldApplications = oldRecord && Array.isArray(oldRecord.supplierAdvanceApplications) ? structuredClone(oldRecord.supplierAdvanceApplications) : [];
      const alreadyAppliedToThisPurchase = oldApplications.reduce((sum, app) => sum + Math.max(0, Number(app && app.amount) || 0), 0);
      const advanceAlreadyUsedFromThisSource = oldRecord ? getSupplierAdvanceUsed(oldRecord) : 0;
      if (oldRecord && (getSupplierAdvance(oldRecord) > 0.005 || advanceAlreadyUsedFromThisSource > 0.005) && supplierNameKey(oldRecord.supplierAdvanceRecipient || oldRecord.supplier) !== supplierNameKey(supplier)) { showToast('Bu tedarikçinin avansından sonraki alımlarda mahsup yapılmış. Avans kaynağının tedarikçisi değiştirilemez.'); return; }
      if (oldRecord && supplierAdvanceAmount + 0.005 < advanceAlreadyUsedFromThisSource) { showToast('Bu avansın bir kısmı sonraki alımlarda kullanılmış. Avans tutarı kullanılan toplamın altına indirilemez.'); return; }
      if (supplierPaidAmount + alreadyAppliedToThisPurchase > goodsCost + 0.005) { showToast('Üreticiye nakit ödeme ile mahsup edilen eski avansın toplamı ham ürün bedelini aşamaz.'); return; }
      const advanceApplications = oldRecord ? oldApplications : buildSupplierAdvanceApplications(supplier, Math.max(0, goodsCost - supplierPaidAmount));
      const advanceAppliedAmount = Number(advanceApplications.reduce((sum, app) => sum + Math.max(0, Number(app && app.amount) || 0), 0).toFixed(2));
      if (supplierPaidAmount + advanceAppliedAmount > goodsCost + 0.005) { showToast('Nakit ödeme ve mahsup edilen avans toplamı ham ürün bedelini aşıyor. İşlem durduruldu.'); return; }
      if (oldRecord && alreadyAppliedToThisPurchase > 0.005 && supplierNameKey(oldRecord.supplier) !== supplierNameKey(supplier)) { showToast('Bu alımda daha önce mahsup edilmiş avans var. Tedarikçi değiştirilemez.'); return; }
      const selectedProduct = productCatalogEntry(product, { includeArchived: true });
      if (!selectedProduct) { showToast('Seçilen ürün katalogda bulunamadı.'); return; }
      const newRecord = { ...(oldRecord || {}), id: oldRecord ? oldRecord.id : createProcurementRecordId(), supplier, product, productId: selectedProduct.id, qty, goodsCost, shipCost, pkgCost, dueDate, procurementDate, batchName: batchName || (oldRecord && oldRecord.batchName) || '' };
      // Never reinterpret a legacy generic payment as a supplier payment.
      // Eski kayıtta alan boş gelir; yazılan her tutar (0 dahil) kullanıcının yanıtıdır.
      if (!oldRecord || Object.prototype.hasOwnProperty.call(oldRecord, 'supplierPaidAmount') || supplierPaidRaw !== '') newRecord.supplierPaidAmount = supplierPaidAmount;
      newRecord.supplierAdvanceAmount = Number(supplierAdvanceAmount.toFixed(2));
      newRecord.supplierAdvanceRecipient = supplierAdvanceAmount > 0 ? supplier : '';
      newRecord.supplierAdvanceNote = supplierAdvanceAmount > 0 ? supplierAdvanceNote : '';
      newRecord.supplierAdvanceConfirmed = supplierAdvanceAmount > 0;
      ['supplierExtraAmount', 'supplierExtraStatus', 'supplierExtraNote'].forEach(key => { delete newRecord[key]; });
      if (extraStatus && overpaid > 0) Object.assign(newRecord, { supplierExtraAmount: Number(overpaid.toFixed(2)), supplierExtraStatus: extraStatus, supplierExtraNote: supplierAdvanceNote });
      newRecord.supplierAdvanceApplications = advanceApplications;
      newRecord.supplierAdvanceAppliedAmount = advanceAppliedAmount;
      const sharedFreight = !!oldRecord && hasSharedFreight(oldRecord);
      const redistribute = sharedFreight && Number(oldRecord.qty) !== qty;
      const freightTotal = sharedFreight ? shipmentFreightTotal(oldRecord.shipmentId) : null;
      if (sharedFreight) newRecord.shipCost = Number(oldRecord.shipCost) || 0;
      if (redistribute && Number(oldRecord.shipmentWeightKg) > 0) newRecord.shipmentWeightKg = Number((oldRecord.shipmentWeightKg * qty / Number(oldRecord.qty)).toFixed(3));
      if (!applyProcurementStockChange(oldRecord, newRecord)) return;
      if (oldRecord) state.procurements[idx] = newRecord;
      else {
        state.procurements = Array.isArray(state.procurements) ? state.procurements : [];
        state.procurements.unshift(newRecord);
      }
      if (redistribute && !rebalanceShipmentFreight(freightTotal, shipmentRecords(newRecord.shipmentId))) {
        state = previousState;
        showToast('Ortak nakliye yeniden paylaştırılamadı; kayıt değiştirilmedi.');
        return;
      }
      if (!saveState()) {
        state = previousState;
        renderAll(); renderProcurements(); renderOrders();
        return;
      }
      setProcEditMode(null);
      resetProcForm();
      renderAll();
      renderProcurements();
      renderOrders();
      showToast(redistribute ? 'Tedarik kaydı güncellendi; partinin nakliye payları yeniden hesaplandı.' : oldRecord ? 'Tedarik kaydı güncellendi; stok partisi düzeltildi.' : 'Tedarik kaydedildi; ayrı bir stok partisi oluşturuldu.');
    });

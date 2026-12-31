    // Sipariş formu: satırlar, tahmini kâr, birleştirme sorusu ve kayıt.

    function syncOrderPackagingUI() { renderDraftOrderLines(); }

    function renderCustomerSelect(selectedName) {
      const sel = document.getElementById('orderCustomer');
      if (!sel) return;
      const list = Array.isArray(state.customers) ? state.customers : [];
      sel.innerHTML = '<option value="">Müşteri seçin…</option>' + (list.length
        ? list.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}${c.note ? ' (' + escapeHtml(c.note) + ')' : ''}</option>`).join('')
        : '<option value="" disabled>Henüz müşteri yok — önce “+ Yeni” ile ekleyin</option>');
      sel.value = selectedName && list.some(c => c.name === selectedName) ? selectedName : '';
      renderOrderRepeat();
    }

    // Seçili müşterinin son siparişi. Parçalı teslimat tek sipariş sayılır, aynı kalemler birleşir.
    function lastOrderLines(customer) {
      const key = HasatLogic.customerKey(customer), dateOf = o => String(o.orderDate || o.createdAt || '').slice(0, 10);
      const last = key ? (state.orders || []).filter(o => o && HasatLogic.customerKey(o.customer) === key).reduce((best, o) => !best || dateOf(o) > dateOf(best) ? o : best, null) : null;
      if (!last) return null;
      const lines = new Map();
      orderParts(last).forEach(part => orderLinesOf(part).forEach(line => {
        const product = line.product || part.product, id = [line.productId || product, line.pkg || '', line.unitPrice].join('|');
        const row = lines.get(id) || { product, productId: line.productId, pkg: line.pkg || '', unitPrice: Number(line.unitPrice), qty: 0 };
        row.qty = Number((row.qty + (Number(line.qty) || 0)).toFixed(3));
        lines.set(id, row);
      }));
      return { date: dateOf(last), lines: [...lines.values()].filter(line => line.qty > 0) };
    }
    function renderOrderRepeat() {
      const last = editingOrderId ? null : lastOrderLines(document.getElementById('orderCustomer').value);
      document.getElementById('orderRepeat').classList.toggle('hidden', !last || !last.lines.length);
      if (last) document.getElementById('orderRepeatText').textContent = 'Son sipariş ' + fmtDate(last.date) + ': ' + last.lines.map(line => line.product + ' ' + fmtNum(line.qty, 3) + ' ' + productSaleUnit(line.product) + (line.pkg ? ' (' + line.pkg + ')' : '')).join(' + ');
    }
    function repeatLastOrder() {
      const last = lastOrderLines(document.getElementById('orderCustomer').value);
      if (!last || editingOrderId) return;
      const next = [];
      let changed = false;
      for (const line of last.lines) {
        const definition = productCatalogEntry(line.productId || line.product);
        if (!definition || definition.active === false) { changed = true; continue; }
        const names = productPackageNames(definition.name), pkg = names.includes(line.pkg) ? line.pkg : (names[0] || '');
        if (pkg !== line.pkg) changed = true;
        const listUnit = getOrderListUnitPrice(definition.name, pkg, line.qty), unitPrice = pkg === line.pkg && Number.isFinite(line.unitPrice) ? line.unitPrice : listUnit;
        next.push({ product: definition.name, productId: definition.id, qty: line.qty, qtyUnit: definition.saleUnit, pkg, unitPrice, listUnitPriceSnapshot: listUnit,
          discountPct: listUnit > 0 ? Math.max(0, Math.min(100, (listUnit - unitPrice) / listUnit * 100)) : 0, pkgCostSnapshot: calcOrderPkgCost(definition.name, line.qty, pkg).totalPkg });
      }
      if (!next.length) { showToast('Son siparişteki ürünler artık katalogda yok.'); return; }
      draftOrderLines = next;
      renderDraftOrderLines();
      updateDraftOrderTotals();
      showToast(changed ? 'Son sipariş dolduruldu; değişen ürün veya ambalajı kontrol edin.' : 'Son sipariş, o günkü fiyatlarla dolduruldu. Fiyatı kontrol edin.');
    }
    function renderOrderExtras() {
      const value = id => document.getElementById(id).value, shipping = Number(value('orderShipping')) || 0;
      document.getElementById('orderExtrasSummary').textContent = ['Sipariş ' + fmtDate(value('orderDate') || HasatLogic.toLocalDateKey(new Date())),
        value('orderDeliveryDate') ? 'teslim ' + fmtDate(value('orderDeliveryDate')) : '', shipping > 0 ? 'kargo ' + fmtTRY(shipping) : '', value('orderNote') ? 'not var' : ''].filter(Boolean).join(' · ');
    }

    let draftOrderLines = [
      { product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', unitPrice: 400, listUnitPriceSnapshot: 400, discountPct: 0 }
    ];

    function syncListPriceInputs() {
      const lp = state.listPrices || {};
      const values = {
        lpOil: lp['Zeytinyağı'] ?? 425,
        lpOilBulk: lp['ZeytinyağıBulk'] ?? 400,
        lpFigDuble: lp['Kuru İncir Duble Premium'] ?? 890,
        lpFigA3: lp['Kuru İncir A3'] ?? 620,
        lpWalnut: lp['Ceviz'] ?? 690
      };
      for (const [id, value] of Object.entries(values)) {
        const input = document.getElementById(id);
        if (input) input.value = String(value);
      }
    }

    function orderDeliveryMode() {
      const mode = document.getElementById('orderDeliveryMode').value;
      return ['partial', 'none'].includes(mode) ? mode : 'full';
    }
    function draftLineRestText(line, unit) {
      return 'Kalan: ' + fmtNum(Math.max(0, (Number(line.qty) || 0) - (Number(line.deliverNow) || 0)), 3) + ' ' + escapeHtml(unit);
    }
    function syncOrderDeliveryForm() {
      const mode = orderDeliveryMode();
      document.getElementById('orderDeliveryDate').disabled = mode === 'none';
      document.getElementById('orderPromisedWrap').classList.toggle('hidden', mode === 'full');
      document.getElementById('orderDeliveryHint').textContent = mode === 'partial'
        ? 'Teslim edilen miktarı ürün satırında girin; kalan kısım bekleyen teslimat olur.'
        : (mode === 'none' ? 'Stok düşülmez, ciroya girmez; teslim edince listeden işaretleyin.' : '');
      renderDraftOrderLines();
    }
    function renderDraftOrderLines() {
      const wrap = document.getElementById('orderLinesContainer');
      if (!wrap) return;
      let sum = 0;
      wrap.innerHTML = draftOrderLines.map((line, idx) => {
        const definition = productCatalogEntry(line.productId || line.product, { includeArchived: true });
        if (definition) line.productId = definition.id;
        const saleUnit = definition ? definition.saleUnit : (line.qtyUnit || productSaleUnit(line.product));
        line.qtyUnit = line.qtyUnit || saleUnit;
        const step = productQuantityStep(line.product);
        const pkgChoices = productPackageNames(line.product);
        const pkgOpts = pkgChoices.map(name => '<option value="' + escapeHtml(name) + '"' + (line.pkg === name ? ' selected' : '') + '>' + escapeHtml(name) + '</option>').join('');
        const noPackage = !pkgChoices.length || (definition && definition.id === 'prd_walnut');
        const pkgControl = noPackage
          ? '<div class="px-2.5 py-2 text-xs text-[#60675e] rounded-lg border border-dashed border-[#dcd9cf] bg-[#f8f7f4]">Ambalaj uygulanmaz</div>'
          : '<select data-line-idx="' + idx + '" data-line-field="pkg" aria-label="Ambalaj" class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white">' + pkgOpts + '</select>';
        const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, line.qty);
        if (!(Number(line.listUnitPriceSnapshot) > 0)) line.listUnitPriceSnapshot = listUnit;
        if (!(Number(line.unitPrice) >= 0) || line.unitPrice === null) line.unitPrice = listUnit;
        const lineTotal = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0);
        sum += lineTotal;
        return '<div class="grid grid-cols-1 sm:grid-cols-6 gap-2 p-2.5 rounded-lg bg-[#f8f7f4] border border-[#e7e5de] items-end">' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">Ürün</label>' +
          '<select data-line-idx="' + idx + '" data-line-field="product" aria-label="Ürün" class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white">' + productOptionsMarkup(line.product, true) + '</select></div>' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">Miktar (' + escapeHtml(saleUnit) + ')</label>' +
          '<input type="number" step="' + step + '" min="' + step + '" data-line-idx="' + idx + '" data-line-field="qty" data-line-unit="' + escapeHtml(saleUnit) + '" value="' + escapeHtml(line.qty) + '" aria-label="Miktar ' + escapeHtml(saleUnit) + '" title="' + escapeHtml(saleUnit) + ' miktarı stok birimine ürün dönüşüm katsayısıyla çevrilir." class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white" /></div>' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">Ambalaj</label>' + pkgControl + '</div>' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">Birim fiyat (₺/' + escapeHtml(saleUnit) + ')</label>' +
          '<input type="number" step="0.01" min="0" data-line-idx="' + idx + '" data-line-field="unitPrice" value="' + escapeHtml(line.unitPrice) + '" aria-label="Birim satış fiyatı" class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white" /></div>' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">İndirim (%)</label>' +
          '<input type="number" step="0.1" min="0" max="100" data-line-idx="' + idx + '" data-line-field="discountPct" value="' + Number(line.discountPct || 0).toFixed(1) + '" aria-label="İndirim yüzdesi" class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white" /></div>' +
          '<div class="flex flex-col justify-end text-xs"><span class="block text-xs font-medium text-[#60675e] mb-1">Satır toplamı</span>' +
          '<div class="flex items-center justify-between gap-2"><span class="font-semibold" data-line-total="' + idx + '">' + fmtTRY(lineTotal) + '</span>' +
          (draftOrderLines.length > 1 ? '<button type="button" data-remove-order-line="' + idx + '" class="text-xs text-red-700 hover:underline">Kaldır</button>' : '') +
          '</div></div>' + (orderDeliveryMode() === 'partial'
            ? '<label class="sm:col-span-6 flex flex-wrap items-center gap-2 text-xs font-semibold text-olive-800">Şimdi teslim edilen (' + escapeHtml(saleUnit) + ')' +
              '<input type="number" step="' + step + '" min="0" max="' + escapeHtml(line.qty) + '" inputmode="decimal" data-line-idx="' + idx + '" data-line-field="deliverNow" value="' + escapeHtml(line.deliverNow ?? '') + '" class="w-28 px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white" />' +
              '<span class="font-normal text-[#60675e]" data-line-rest="' + idx + '">' + draftLineRestText(line, saleUnit) + '</span></label>' : '') + '<p class="line-loss sm:col-span-6" data-line-loss="' + idx + '"></p></div>';
      }).join('');
      const totEl = document.getElementById('orderLinesTotal');
      if (totEl) totEl.textContent = fmtTRY(sum);
      renderOrderProfit();
    }
    // Formdaki siparişin tahmini kârı; kayıtta kullanılacak miktar çevrimi, FIFO sırası ve ambalaj hesabıyla aynıdır.
    function draftOrderEstimate() {
      return HasatLedger.estimateOrder(state, { lines: draftOrderLines, shippingCost: document.getElementById('orderShipping').value, editingOrderId });
    }
    function renderOrderProfit() {
      const box = document.getElementById('orderProfit'), ready = draftOrderLines.length > 0 && draftOrderLines.every(line => Number(line.qty) > 0 && Number.isFinite(Number(line.unitPrice)) && line.unitPrice !== '');
      const estimate = ready ? draftOrderEstimate() : null, loss = !!estimate && estimate.known && estimate.profit < -0.005;
      box.classList.toggle('is-loss', loss);
      box.textContent = !estimate ? '' : !estimate.known ? 'Tahmini kâr gösterilemiyor: ' + estimate.missing.join(', ') + ' girilmemiş.'
        : (loss ? 'Zararına satış: maliyet ' + fmtTRY(estimate.cost) + ', satış ' + fmtTRY(estimate.revenue) + '. Zarar ' + fmtTRY(-estimate.profit) + '.'
          : 'Tahmini kâr ' + fmtTRY(estimate.profit) + (estimate.revenue > 0 ? ' (%' + fmtNum(estimate.profit / estimate.revenue * 100, 1) + ')' : '') + ' · maliyet ' + fmtTRY(estimate.cost)) +
          (estimate.short ? ' Stok yetmediği için kalan kısım son alım maliyetiyle hesaplandı.' : '');
      document.querySelectorAll('[data-line-loss]').forEach((node, i) => {
        const row = estimate && estimate.lines[i], line = draftOrderLines[i];
        node.textContent = row && row.known && row.profit < -0.005 ? 'Maliyetin altında. Zarar etmemek için en az ' + fmtTRY(row.floor) + ' / ' + (line.qtyUnit || productSaleUnit(line.product)) + ' olmalı.' : '';
      });
    }
    const draftLineInput = (idx, field) => document.querySelector(`[data-line-idx="${idx}"][data-line-field="${field}"]`);
    // Satır yeniden çizilirse kullanıcının o anda geçtiği alan silinir ve yazdığı kaybolur; değerler yerinde yazılır.
    function syncDraftOrderLine(idx) {
      const line = draftOrderLines[idx], values = { qty: line.qty, unitPrice: line.unitPrice, discountPct: Number(line.discountPct || 0).toFixed(1) };
      for (const [field, value] of Object.entries(values)) {
        const input = draftLineInput(idx, field);
        if (input) input.value = String(value);
      }
      const deliverNow = draftLineInput(idx, 'deliverNow'), rest = document.querySelector(`[data-line-rest="${idx}"]`);
      if (deliverNow) deliverNow.max = String(line.qty);
      if (rest) rest.textContent = draftLineRestText(line, line.qtyUnit || productSaleUnit(line.product));
      updateDraftOrderTotals();
    }
    function updateDraftOrderTotals() {
      let sum = 0;
      draftOrderLines.forEach((line, idx) => {
        const lineTotal = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0);
        sum += lineTotal;
        const rowTotal = document.querySelector(`[data-line-total="${idx}"]`);
        if (rowTotal) rowTotal.textContent = fmtTRY(lineTotal);
      });
      const totalEl = document.getElementById('orderLinesTotal');
      if (totalEl) totalEl.textContent = fmtTRY(sum);
      renderOrderProfit();
    }

    document.getElementById('orderShipping').addEventListener('input', renderOrderProfit);
    document.getElementById('orderDeliveryMode').addEventListener('change', syncOrderDeliveryForm);
    document.getElementById('addOrderLineBtn').addEventListener('click', () => {
      const product = activeProductDefinitions().find(item => item.id === 'prd_oil') || activeProductDefinitions()[0];
      if (!product) { showToast('Önce ürün kataloğunda aktif bir ürün tanımlayın.'); return; }
      const pkg = productPackageNames(product.name)[0] || '';
      const qty = Math.max(product.quantityStep, product.id === 'prd_oil' ? 5 : product.quantityStep);
      const listUnitPriceSnapshot = getOrderListUnitPrice(product.name, pkg, qty);
      draftOrderLines.push({ product: product.name, productId: product.id, qty, qtyUnit: product.saleUnit, pkg, unitPrice: listUnitPriceSnapshot, listUnitPriceSnapshot, discountPct: 0 });
      renderDraftOrderLines();
    });
    document.getElementById('orderLinesContainer').addEventListener('click', e => {
      const button = e.target.closest('[data-remove-order-line]');
      if (!button) return;
      const idx = Number(button.dataset.removeOrderLine);
      if (!Number.isInteger(idx) || !draftOrderLines[idx] || draftOrderLines.length <= 1) return;
      draftOrderLines.splice(idx, 1);
      renderDraftOrderLines();
    });

    document.getElementById('orderLinesContainer').addEventListener('input', e => {
      const idx = parseInt(e.target.dataset.lineIdx, 10);
      const field = e.target.dataset.lineField;
      if (Number.isNaN(idx) || !field || !draftOrderLines[idx]) return;
      const line = draftOrderLines[idx];
      if (field === 'deliverNow') {
        line.deliverNow = e.target.value === '' ? '' : Number(e.target.value);
        const rest = document.querySelector(`[data-line-rest="${idx}"]`);
        if (rest) rest.textContent = draftLineRestText(line, line.qtyUnit || productSaleUnit(line.product));
        return;
      }
      if (field === 'qty') {
        const rawQty = parseFloat(e.target.value);
        line.qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 0;
        line.pkgCostSnapshot = calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg;
        line.qtyUnit = productSaleUnit(line.product);
        const definition = productCatalogEntry(line.product, { includeArchived: true });
        if (definition) line.productId = definition.id;
        line.listUnitPriceSnapshot = getOrderListUnitPrice(line.product, line.pkg, line.qty);
        line.unitPrice = Number((line.listUnitPriceSnapshot * (1 - (Number(line.discountPct) || 0) / 100)).toFixed(2));
        const priceInput = document.querySelector(`[data-line-idx="${idx}"][data-line-field="unitPrice"]`);
        if (priceInput) priceInput.value = String(line.unitPrice);
      } else if (field === 'unitPrice') {
        line.unitPrice = e.target.value === '' ? NaN : Number(e.target.value);
        const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, line.qty) || 1;
        line.discountPct = Number.isFinite(line.unitPrice) && line.unitPrice >= 0 && listUnit > 0
          ? Math.max(0, Math.min(100, ((listUnit - line.unitPrice) / listUnit) * 100)) : 0;
        const discountInput = document.querySelector(`[data-line-idx="${idx}"][data-line-field="discountPct"]`);
        if (discountInput) discountInput.value = line.discountPct.toFixed(1);
      } else if (field === 'discountPct') {
        line.discountPct = Math.max(0, Math.min(100, parseFloat(e.target.value) || 0));
        const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, line.qty);
        if (listUnit > 0) {
          line.unitPrice = Number((listUnit * (1 - line.discountPct / 100)).toFixed(2));
          const priceInput = document.querySelector(`[data-line-idx="${idx}"][data-line-field="unitPrice"]`);
          if (priceInput) priceInput.value = String(line.unitPrice);
        }
      }
      updateDraftOrderTotals();
    });

    document.getElementById('orderLinesContainer').addEventListener('change', e => {
      const idx = parseInt(e.target.dataset.lineIdx, 10);
      const field = e.target.dataset.lineField;
      if (Number.isNaN(idx) || !field || !draftOrderLines[idx]) return;
      const line = draftOrderLines[idx];
      if (field === 'qty') {
        const parsed = Math.max(0, parseFloat(e.target.value) || 0);
        const step = productQuantityStep(line.product);
        line.qty = parsed > 0 ? Number((Math.round(parsed / step) * step).toFixed(3)) : 0;
        line.pkgCostSnapshot = calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg;
      } else if (field === 'product') {
        line.product = e.target.value;
        const definition = productCatalogEntry(line.product, { includeArchived: true });
        line.productId = definition ? definition.id : null;
        line.qtyUnit = definition ? definition.saleUnit : productSaleUnit(line.product);
        line.qty = definition && definition.id === 'prd_oil' ? 5 : (definition ? definition.quantityStep : 1);
        line.discountPct = 0;
        line.pkg = productPackageNames(line.product)[0] || '';
        line.listUnitPriceSnapshot = getOrderListUnitPrice(line.product, line.pkg, line.qty);
        line.unitPrice = line.listUnitPriceSnapshot || 0;
        line.pkgCostSnapshot = calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg;
      } else if (field === 'pkg') {
        line.pkg = e.target.value;
        line.listUnitPriceSnapshot = getOrderListUnitPrice(line.product, line.pkg, line.qty);
        line.unitPrice = Number((line.listUnitPriceSnapshot * (1 - (Number(line.discountPct) || 0) / 100)).toFixed(2));
        line.pkgCostSnapshot = calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg;
      } else if (field === 'unitPrice' && !(line.unitPrice >= 0)) {
        line.unitPrice = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, line.qty);
      }
      if (field !== 'product') { syncDraftOrderLine(idx); return; }
      const keepFocus = document.activeElement === e.target && matchMedia('(pointer: fine)').matches;
      renderDraftOrderLines();
      if (keepFocus) draftLineInput(idx, field)?.focus({ preventScroll: true });
    });

    const oilFactorInput = document.getElementById('oilKgPerLiterInput');
    if (oilFactorInput) {
      oilFactorInput.addEventListener('change', e => {
        const factor = Number(e.target.value);
        if (!Number.isFinite(factor) || factor < 0.5 || factor > 1.0) {
          e.target.value = Number(state.oilKgPerLiter || DEFAULT_OIL_KG_PER_LITRE).toFixed(3);
          showToast('Dönüşüm katsayısı 0,500–1,000 kg/L arasında olmalıdır.');
          return;
        }
        state.oilKgPerLiter = Number(factor.toFixed(3));
        if (saveState()) {
          renderAnalyticsSummary();
          showToast(`Zeytinyağı dönüşüm katsayısı ${state.oilKgPerLiter.toFixed(3)} kg/L olarak kaydedildi.`);
        }
      });
    }

    const listPriceBindings = [
      ['lpOil', 'Zeytinyağı'],
      ['lpOilBulk', 'ZeytinyağıBulk'],
      ['lpFigDuble', 'Kuru İncir Duble Premium'],
      ['lpFigA3', 'Kuru İncir A3'],
      ['lpWalnut', 'Ceviz']
    ];
    listPriceBindings.forEach(([id, product]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', () => {
        state.listPrices[product] = Math.max(0, parseFloat(el.value) || 0);
        draftOrderLines.forEach((line, idx) => {
          if (line.product !== (product === 'ZeytinyağıBulk' ? 'Zeytinyağı' : product)) return;
          line.listUnitPriceSnapshot = getOrderListUnitPrice(line.product, line.pkg, line.qty);
          line.unitPrice = Number((line.listUnitPriceSnapshot * (1 - (Number(line.discountPct) || 0) / 100)).toFixed(2));
          const priceInput = document.querySelector(`[data-line-idx="${idx}"][data-line-field="unitPrice"]`);
          if (priceInput) priceInput.value = String(line.unitPrice);
        });
        saveState();
        updateDraftOrderTotals();
      });
    });

    function syncOilFactorInput() {
      const oilFactorInput = document.getElementById('oilKgPerLiterInput');
      if (oilFactorInput && document.activeElement !== oilFactorInput) oilFactorInput.value = Number(state.oilKgPerLiter || DEFAULT_OIL_KG_PER_LITRE).toFixed(3);
    }

    function syncOrderPaymentForm() {
      const status = document.getElementById('orderPayment').value;
      const wrap = document.getElementById('orderPartialPaymentWrap');
      const label = document.getElementById('orderCollectedLabel');
      const collectedInput = document.getElementById('orderCollectedAmount');
      const isPartial = status === 'Kısmen Ödendi';
      if (wrap) wrap.classList.toggle('hidden', !isPartial);
      // A hidden control still takes part in native form validation. Its default value 0 is below
      // min=0.01, which made browsers silently refuse to save any order that was not partially paid.
      // Disabled controls are exempt, so the field is only validated while it is actually shown.
      if (collectedInput) collectedInput.disabled = !isPartial;
      if (label) label.textContent = editingOrderId
        ? 'Siparişin Toplam Tahsilatı (₺)'
        : 'Bu Kayıtta Tahsil Edilen (₺)';
    }
    document.getElementById('orderPayment').addEventListener('change', syncOrderPaymentForm);
    syncOrderPaymentForm();

    // Form kapalı gelir, sipariş listesi önde durur; "Yeni sipariş" ile açılır (design-system.css).
    function setOrderFormOpen(open) {
      const form = document.getElementById('orderForm'), toggle = document.getElementById('orderFormToggle'), wasOpen = form.classList.contains('is-open');
      form.classList.toggle('is-open', open);
      toggle.textContent = open ? 'Formu kapat' : 'Yeni sipariş';
      toggle.setAttribute('aria-expanded', String(open));
      if (wasOpen && !open) window.scrollTo?.(0, 0);
    }
    document.getElementById('orderFormToggle').addEventListener('click', () => {
      const open = !document.getElementById('orderForm').classList.contains('is-open');
      if (!open && editingOrderId) { document.getElementById('cancelOrderEditBtn').click(); return; }
      setOrderFormOpen(open);
      if (open) document.getElementById('orderCustomer').focus?.({ preventScroll: true });
    });
    function setOrderEditMode(orderId) {
      editingOrderId = orderId || null;
      const save = document.getElementById('saveOrderBtn');
      if (save) save.textContent = editingOrderId ? 'Siparişi Güncelle' : 'Sipariş Ekle';
      document.getElementById('cancelOrderEditBtn')?.classList.toggle('hidden', !editingOrderId);
      document.getElementById('orderExtras').open = !!editingOrderId;
      renderOrderRepeat();
    }
    document.getElementById('orderCustomer').addEventListener('change', renderOrderRepeat);
    document.getElementById('orderRepeatBtn').addEventListener('click', repeatLastOrder);
    window.addEventListener('load', renderOrderExtras);
    document.getElementById('orderExtras').addEventListener('change', renderOrderExtras);
    function resetOrderForm() {
      document.getElementById('orderNote').value = '';
      document.getElementById('orderCustomer').value = '';
      draftOrderLines = [{ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', unitPrice: getOrderListUnitPrice('Zeytinyağı', '5L Teneke', 5), listUnitPriceSnapshot: getOrderListUnitPrice('Zeytinyağı', '5L Teneke', 5), discountPct: 0 }];
      document.getElementById('orderDeliveryMode').value = 'full';
      syncOrderDeliveryForm();
      document.getElementById('orderPayment').value = 'Ödenmedi';
      document.getElementById('orderCollectedAmount').value = '0';
      syncOrderPaymentForm();
      document.getElementById('orderShipping').value = '0';
      document.getElementById('orderDate').value = HasatLogic.toLocalDateKey(new Date());
      document.getElementById('orderDeliveryDate').value = '';
      document.getElementById('orderPromisedDate').value = '';
      renderOrderRepeat();
      renderOrderExtras();
    }
    document.getElementById('cancelOrderEditBtn')?.addEventListener('click', () => {
      setOrderEditMode(null);
      resetOrderForm();
      setOrderFormOpen(false);
      showToast('Düzenleme bırakıldı; sipariş değişmedi.');
    });
    // Sipariş formu ile bayi satışı aynı yoldan kaydedilir. place(yanıt) defter sonucunu verir;
    // yakın tarihli sipariş varsa kullanıcıya sorulur ve yanıtla yeniden denenir.
    function submitOrder(place, saved, onCancel) {
      const attempt = mergeAnswer => {
        const result = place(mergeAnswer);
        if (result.ask) { askOrderMerge(result.ask, attempt, onCancel); return false; }
        if (result.field === 'collected') document.getElementById('orderCollectedAmount').focus();
        return commitResult(result, saved);
      };
      return attempt(null);
    }
    function askOrderMerge({ order, sameDay }, attempt, onCancel) {
      const day = fmtDate(order.orderDate || (order.createdAt || '').slice(0, 10));
      let answered = false;
      const answer = merge => { answered = true; setModalOpen('formDialog', false); attempt({ id: order.id, merge }); };
      const intro = order.customer + ' için ' + (sameDay ? 'aynı gün' : 'bir gün önce') + ' (' + day + ') ' + fmtTRY(Number(order.saleTotal) || 0) +
        ' tutarında sipariş var: ' + orderProductsText(order) + '. Birleştirirseniz yeni ürünler o siparişe eklenir ve satış ' + day + ' tarihinde görünür.';
      if (typeof HTMLElement === 'undefined') { answer(confirm(intro)); return; }
      openFormDialog({ title: 'Önceki siparişe eklensin mi?', intro, onClose: () => { if (!answered && onCancel) onCancel(); }, submitLabel: 'Ayrı kaydet', fields: [],
        onSubmit: () => answer(false), alternate: { label: 'Birleştir', run: () => answer(true) } });
    }

    // Formda yazılanlar; denetim ve hesap HasatLedger.placeOrder içindedir.
    function readOrderForm() {
      const value = id => document.getElementById(id).value;
      return {
        customer: value('orderCustomer'), note: value('orderNote'), lines: draftOrderLines,
        deliveryMode: orderDeliveryMode(), deliveryDate: value('orderDeliveryDate'), promisedDate: value('orderPromisedDate'),
        payment: value('orderPayment'), partialCollected: value('orderCollectedAmount'),
        shippingCost: value('orderShipping'), typedOrderDate: value('orderDate'),
        editingOrderId, now: new Date()
      };
    }
    document.getElementById('orderForm').addEventListener('submit', e => {
      e.preventDefault();
      submitOrder(mergeAnswer => HasatLedger.placeOrder(state, { ...readOrderForm(), mergeAnswer }), () => {
        setOrderEditMode(null);
        resetOrderForm();
        setOrderFormOpen(false);
      });
    });

    function loadOrderIntoForm(order) {
      const draft = HasatLedger.orderDraft(state, order);
      if (!draft.ok) { showToast(draft.message); return false; }
      draftOrderLines = draft.lines;
      setOrderEditMode(order.id);
      renderCustomerSelect(draft.customer);
      const values = { orderCustomer: draft.customer, orderNote: draft.note, orderPayment: draft.payment, orderCollectedAmount: draft.partialCollected, orderShipping: String(draft.shippingCost),
        orderDate: draft.typedOrderDate, orderDeliveryDate: draft.deliveryDate, orderPromisedDate: draft.promisedDate, orderDeliveryMode: draft.deliveryMode };
      for (const [id, value] of Object.entries(values)) document.getElementById(id).value = value;
      syncOrderPaymentForm();
      renderOrderExtras();
      syncOrderDeliveryForm();
      return true;
    }

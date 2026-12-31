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
      if (dealerDirectSaleMeta) return 'full';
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
      const editing = editingOrderId ? state.orders.find(order => order.id === editingOrderId) : null;
      return HasatLogic.estimateOrderProfit({
        stock: state.stock, shipping: Number(document.getElementById('orderShipping').value) || 0, returned: editing && editing.stockDeducted ? editing.stockMovements : [],
        lines: draftOrderLines.map(line => {
          const reference = line.productId || line.product, pack = calcOrderPkgCost(line.product, line.qty, line.pkg), saved = editing && Number.isFinite(line.pkgCostSnapshot);
          const packageCost = saved ? line.pkgCostSnapshot : pack.totalPkg, spent = pack.packageKey && !pack.returnable && pack.count > 0;
          return { product: productStockReference(reference), label: productCatalogEntry(reference, { includeArchived: true })?.name || line.product, qty: Number(line.qty) || 0, stockQty: orderLineStockQty(line),
            revenue: (Number(line.qty) || 0) * (Number(line.unitPrice) || 0), packageLabel: line.pkg, packageCost: spent && !(packageCost > 0) ? null : packageCost };
        })
      });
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
      dealerDirectSaleMeta = null;
      resetOrderForm();
      setOrderFormOpen(false);
      showToast('Düzenleme bırakıldı; sipariş değişmedi.');
    });
    // Yakın tarihli sipariş sorusunun yanıtı; yalnız hemen ardından gelen kayıtta bir kez kullanılır.
    let orderMergeAnswer = null;
    // Bayi net satışı sipariş formundan geçer. Kayıt olmadıysa form ve yeni eklenen bayi geri alınır;
    // yoksa bayi bilgisi sonraki normal siparişe geçerdi.
    function settleDealerSale(message) {
      const failed = !!dealerDirectSaleMeta;
      if (failed) {
        dealerDirectSaleMeta = null;
        if (dealerSaleNewBuyerId) { state.customers = (state.customers || []).filter(item => item.id !== dealerSaleNewBuyerId); renderCustomerSelect(''); }
        const reason = [DEALER_SALE_FAILED, DEALER_EDIT_FAILED].includes(message) ? document.getElementById('toast').textContent : '';
        resetOrderForm();
        renderDraftOrderLines();
        showToast(reason ? reason + (message === DEALER_EDIT_FAILED ? ' Düzeltme uygulanmadı.' : ' Bayi satışı kaydedilmedi.') : message);
      }
      dealerSaleNewBuyerId = null;
    }
    const DEALER_SALE_FAILED = 'Net bayi satışı siparişe aktarılamadı; stok ve konsinye kaydı oluşturulmadı.';
    const DEALER_EDIT_FAILED = 'Bayi satışı düzeltilemedi; kayıt ve stok değişmedi.';
    function askOrderMerge(recent, sameDay) {
      const day = fmtDate(recent.orderDate || (recent.createdAt || '').slice(0, 10));
      const answer = merge => {
        orderMergeOpen = false;
        setModalOpen('formDialog', false);
        orderMergeAnswer = { id: recent.id, merge };
        document.getElementById('toast').textContent = '';
        document.getElementById('orderForm').requestSubmit();
        if (!orderMergeOpen) settleDealerSale(DEALER_SALE_FAILED);
        return true;
      };
      const intro = recent.customer + ' için ' + (sameDay ? 'aynı gün' : 'bir gün önce') + ' (' + day + ') ' + fmtTRY(Number(recent.saleTotal) || 0) +
        ' tutarında sipariş var: ' + orderProductsText(recent) + '. Birleştirirseniz yeni ürünler o siparişe eklenir ve satış ' + day + ' tarihinde görünür.';
      if (typeof HTMLElement === 'undefined') { answer(confirm(intro)); return; }
      orderMergeOpen = true;
      const onClose = () => { if (orderMergeOpen) { orderMergeOpen = false; settleDealerSale('Bayi satışı kaydedilmedi; stok değişmedi.'); } };
      openFormDialog({ title: 'Önceki siparişe eklensin mi?', intro, onClose, submitLabel: 'Ayrı kaydet', fields: [], onSubmit: () => answer(false),
        alternate: { label: 'Birleştir', run: () => answer(true) } });
    }

    document.getElementById('orderForm').addEventListener('submit', e => {
      e.preventDefault();
      const mergeAnswer = orderMergeAnswer;
      orderMergeAnswer = null;
      const customer = (document.getElementById('orderCustomer').value || '').trim();
      if (!customer) {
        showToast('Siparişi kaydetmeden önce müşteri seçin.');
        return;
      }
      const note = (document.getElementById('orderNote').value || '').trim().slice(0, 100);
      // Delivered goods leave stock atomically; a partial delivery is split into two linked records below.
      const deliveryMode = orderDeliveryMode();
      const delivery = deliveryMode === 'none' ? 'Teslim Edilmedi' : 'Teslim Edildi';
      const deliverNow = draftOrderLines.map(line => Number(line.deliverNow) || 0);
      if (deliveryMode === 'partial') {
        const problem = deliveryQuantityProblem(draftOrderLines, deliverNow);
        if (problem) { showToast(problem); return; }
      }
      const selectedPayment = document.getElementById('orderPayment').value;
      const payment = ['Ödenmedi', 'Kısmen Ödendi', 'Ödendi'].includes(selectedPayment) ? selectedPayment : 'Ödenmedi';
      const partialCollectedInput = Number(document.getElementById('orderCollectedAmount').value);
      if (!['Ödenmedi', 'Kısmen Ödendi', 'Ödendi'].includes(payment)) {
        showToast('Geçerli bir ödeme durumu seçin.');
        return;
      }
      if (payment === 'Kısmen Ödendi' && (!Number.isFinite(partialCollectedInput) || partialCollectedInput <= 0)) {
        showToast('Kısmi ödeme seçildi. Tahsil edilen tutarı sıfırdan büyük girin.');
        document.getElementById('orderCollectedAmount').focus();
        return;
      }
      const shippingRaw = document.getElementById('orderShipping').value;
      const shippingCost = Number(shippingRaw);
      const typedOrderDate = document.getElementById('orderDate').value;
      const orderDate = typedOrderDate || HasatLogic.toLocalDateKey(new Date());
      const promisedDate = deliveryMode === 'full' ? '' : document.getElementById('orderPromisedDate').value;
      if (promisedDate && promisedDate < orderDate) { showToast('Söz verilen teslim tarihi sipariş tarihinden önce olamaz.'); return; }
      if (!Number.isFinite(shippingCost) || shippingCost < 0) {
        showToast('Nakliye gideri sıfır veya pozitif, geçerli bir sayı olmalıdır.');
        return;
      }
      if (!Array.isArray(draftOrderLines) || !draftOrderLines.length) { showToast('En az bir sipariş kalemi ekleyin.'); return; }

      const editingSourceOrder = editingOrderId ? state.orders.find(item => item.id === editingOrderId) : null;
      const editingSourceLines = editingSourceOrder ? orderLinesOf(editingSourceOrder) : [];
      const editingSourceHasCompleteSnapshots = !!editingSourceOrder && editingSourceLines.length > 0 &&
        editingSourceLines.every(item => item.pkgCostSnapshot !== null && item.pkgCostSnapshot !== undefined &&
          item.pkgCostSnapshot !== '' && Number.isFinite(Number(item.pkgCostSnapshot)) && Number(item.pkgCostSnapshot) >= 0);
      const lineCopies = [];
      for (let lineIndex = 0; lineIndex < draftOrderLines.length; lineIndex += 1) {
        const line = draftOrderLines[lineIndex];
        const originalLine = editingSourceLines[line.sourceIndex] || null;
        const definition = productCatalogEntry(line.productId || line.product, { includeArchived: true });
        const qty = Number(line.qty);
        const unitPrice = Number(line.unitPrice);
        const qtyStep = definition ? Number(definition.quantityStep) || 1 : 1;
        const validQtyStep = Number.isFinite(qty) && Math.abs(qty / qtyStep - Math.round(qty / qtyStep)) < 0.000001;
        if (!line.product || !Number.isFinite(qty) || qty <= 0 || !validQtyStep || !definition) {
          showToast('Ürün, miktar ve ürün tanımındaki miktar adımı birbiriyle uyumlu olmalıdır.');
          return;
        }
        if (line.unitPrice === '' || line.unitPrice === null || !Number.isFinite(unitPrice) || unitPrice < 0) {
          showToast('Birim satış fiyatı sıfır veya pozitif, geçerli bir sayı olmalıdır.');
          return;
        }
        const saleUnit = definition.saleUnit;
        const selectedPackage = productPackageDefinition(definition.id, line.pkg);
        const sameHistoricalPackage = !!(originalLine &&
          String(originalLine.productId || originalLine.product || editingSourceOrder.product) === String(definition.id) &&
          Math.abs((Number(originalLine.qty) || 0) - qty) < 0.000001 &&
          String(originalLine.pkg || '') === String(line.pkg || ''));
        const packageIsPackagingSnapshot = sameHistoricalPackage &&
          originalLine.packageIsPackagingSnapshot !== undefined
          ? originalLine.packageIsPackagingSnapshot === true
          : !!(selectedPackage ? selectedPackage.isPackaging !== false : line.pkg && line.pkg !== 'Ambalajsız');
        const packageReturnableSnapshot = sameHistoricalPackage &&
          originalLine.packageReturnableSnapshot !== undefined
          ? originalLine.packageReturnableSnapshot === true
          : !!(selectedPackage && selectedPackage.returnable || HasatLogic.isReturnableContainer(line.pkg));
        const lineCopy = {
          ...line,
          productId: definition.id,
          qty: Number(qty.toFixed(3)),
          qtyUnit: saleUnit,
          saleUnitSnapshot: saleUnit,
          saleToStockFactorSnapshot: Number(definition.id === 'prd_oil' ? state.oilKgPerLiter : definition.saleToStockFactor) || 1,
          stockUnitSnapshot: definition.stockUnit,
          listUnitPriceSnapshot: Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, qty),
          pkg: definition.id === 'prd_walnut' ? '' : line.pkg,
          packageIsPackagingSnapshot,
          packageReturnableSnapshot,
          pkgCount: calcOrderPkgCost(line.product, qty, line.pkg).count,
          // New orders always snapshot the sale-time packaging cost. For modern
          // orders, unchanged lines retain their immutable snapshot while edited
          // product/quantity/package lines capture the current cost. Legacy orders
          // without complete snapshots keep their historical aggregate untouched.
          pkgCostSnapshot: !editingOrderId
            ? calcOrderPkgCost(line.product, qty, line.pkg).totalPkg
            : (editingSourceHasCompleteSnapshots
              ? (originalLine &&
                  String(originalLine.product || editingSourceOrder.product) === String(line.product) &&
                  Math.abs((Number(originalLine.qty) || 0) - qty) < 0.000001 &&
                  String(originalLine.pkg || '') === String(line.pkg || '')
                    ? Number(originalLine.pkgCostSnapshot)
                    : calcOrderPkgCost(line.product, qty, line.pkg).totalPkg)
              : (line.pkgCostSnapshot !== undefined && line.pkgCostSnapshot !== null
                ? Number(line.pkgCostSnapshot) : null))
        };
        delete lineCopy.deliverNow;
        delete lineCopy.sourceIndex;
        if (definition.id === 'prd_oil') lineCopy.effectiveQty = lineCopy.qty;
        lineCopies.push(lineCopy);
      }

      const oldIndex = editingOrderId ? state.orders.findIndex(item => item.id === editingOrderId) : -1;
      let oldOrder = oldIndex >= 0 ? state.orders[oldIndex] : null;
      let mergeIndex = -1;
      const normalizedCustomer = customer.trim().toLocaleLowerCase('tr-TR');
      const dateOrdinal = key => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return NaN;
        const [y, m, d] = key.split('-').map(Number);
        return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
      };
      // Bekleyen veya parçalı siparişler birleştirilmez; yoksa teslimat ilerlemesi karışırdı.
      if (!oldOrder && deliveryMode === 'full') {
        // Birleştirme yalnız kullanıcı isterse yapılır; aynı gün, yoksa bir gün önceki sipariş önerilir.
        const newDay = dateOrdinal(orderDate);
        const incomingDealer = !!(dealerDirectSaleMeta && dealerDirectSaleMeta.dealerSale);
        const findRecent = daysAgo => state.orders.findIndex(item => {
          if (incomingDealer ? (!item.dealerSale || String(item.dealerName || '').trim().toLocaleLowerCase('tr-TR') !== normalizedCustomer) : !!item.dealerSale) return false;
          if (String(item.customer || '').trim().toLocaleLowerCase('tr-TR') !== normalizedCustomer) return false;
          if (item.delivery !== delivery || item.orderGroupId) return false;
          if (!!item.stockDeducted !== (delivery === 'Teslim Edildi')) return false;
          return newDay - dateOrdinal(item.orderDate || (item.createdAt || '').slice(0, 10)) === daysAgo;
        });
        const sameDay = findRecent(0), recentIndex = sameDay >= 0 ? sameDay : findRecent(1);
        if (recentIndex >= 0) {
          const recent = state.orders[recentIndex];
          if (!mergeAnswer || mergeAnswer.id !== recent.id) { askOrderMerge(recent, sameDay >= 0); return; }
          if (mergeAnswer.merge) { mergeIndex = recentIndex; oldOrder = recent; }
        }
      }
      const previousState = structuredClone(state), estimate = draftOrderEstimate();
      const lossNote = estimate.known && estimate.profit < -0.005 ? ' Dikkat: bu satış ' + fmtTRY(-estimate.profit) + ' zararına.' : '';
      const incomingSaleTotal = Number(lineCopies.reduce((sum, line) => sum + (Number(line.qty) || 0) * (Number(line.unitPrice) || 0), 0).toFixed(2));
      const allLinesHavePackageSnapshots = lineCopies.every(line =>
        line.pkgCostSnapshot !== null && line.pkgCostSnapshot !== '' &&
        Number.isFinite(Number(line.pkgCostSnapshot)) && Number(line.pkgCostSnapshot) >= 0);
      const incomingPkgCost = lineCopies.reduce((sum, line) => sum +
        (Number.isFinite(Number(line.pkgCostSnapshot)) ? Math.max(0, Number(line.pkgCostSnapshot)) :
          calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg), 0);
      const combinedLines = editingOrderId ? lineCopies : (oldOrder ? [...orderLinesOf(oldOrder), ...lineCopies] : lineCopies);
      const saleTotal = Number(((oldOrder && !editingOrderId ? Number(oldOrder.saleTotal) || 0 : 0) + incomingSaleTotal).toFixed(2));
      const oldCollected = oldOrder ? getOrderCollected(oldOrder) : 0;
      let collectedAmount = 0;
      if (editingOrderId) {
        collectedAmount = payment === 'Ödendi' ? saleTotal :
          (payment === 'Kısmen Ödendi' ? partialCollectedInput : 0);
      } else {
        const incomingCollected = payment === 'Ödendi' ? incomingSaleTotal :
          (payment === 'Kısmen Ödendi' ? partialCollectedInput : 0);
        collectedAmount = Math.min(saleTotal, oldCollected + incomingCollected);
      }
      if (!Number.isFinite(collectedAmount) || collectedAmount < 0 || collectedAmount > saleTotal + 0.005) {
        showToast('Tahsil edilen tutar sipariş toplamı ile uyumlu olmalıdır.');
        return;
      }
      if (payment === 'Kısmen Ödendi' &&
          (collectedAmount <= 0 || collectedAmount + 0.005 >= saleTotal)) {
        showToast(editingOrderId
          ? 'Kısmi ödeme, sipariş toplamından düşük olmalıdır. Tamamı tahsil edildiyse Ödendi seçin.'
          : 'Kısmi ödeme tutarı, mevcut tahsilatla birlikte sipariş toplamından düşük olmalıdır. Tamamı tahsil edildiyse Ödendi seçin.');
        document.getElementById('orderCollectedAmount').focus();
        return;
      }
      const resolvedPayment = collectedAmount + 0.005 >= saleTotal
        ? 'Ödendi' : (collectedAmount > 0 ? 'Kısmen Ödendi' : 'Ödenmedi');
      // Never rewrite an older order's recorded total merely because it lacks
      // historical line snapshots. New/fully snapshotted orders use exact line costs.
      const pkgCostTotal = editingOrderId && oldOrder && !allLinesHavePackageSnapshots
        ? (Number(oldOrder.pkgCost) || 0)
        : (oldOrder && !editingOrderId ? Number(oldOrder.pkgCost) || 0 : 0) + incomingPkgCost;
      const firstLine = combinedLines[0];
      // Düzenlemede yazılan tarih geçerlidir; birleştirmede önceki siparişin tarihi korunur.
      const savedDate = oldOrder && oldOrder.orderDate || '';
      const nextDate = editingOrderId && typedOrderDate ? typedOrderDate : savedDate || orderDate;
      const windowStart = oldOrder && (oldOrder.mergeWindowStart || savedDate) || orderDate;
      const windowEnd = oldOrder && (oldOrder.mergeWindowEnd || savedDate) || orderDate;
      const windowDate = editingOrderId ? nextDate : orderDate, unmergedEdit = !!editingOrderId && windowStart === windowEnd;
      let newOrder = {
        ...(oldOrder || {}),
        id: oldOrder ? oldOrder.id : ('o_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
        customer,
        note: editingOrderId ? note : [oldOrder && oldOrder.note, note].filter(Boolean).join(' | ').slice(0, 200),
        lines: combinedLines,
        product: firstLine.product,
        productId: firstLine.productId || (productCatalogEntry(firstLine.product, { includeArchived: true }) || {}).id || null,
        qty: Number(firstLine.qty) || 0,
        qtyUnit: firstLine.qtyUnit || productSaleUnit(firstLine.product),
        saleUnitSnapshot: firstLine.saleUnitSnapshot || firstLine.qtyUnit || productSaleUnit(firstLine.product),
        saleToStockFactorSnapshot: Number(firstLine.saleToStockFactorSnapshot) || 1,
        stockUnitSnapshot: firstLine.stockUnitSnapshot || (productCatalogEntry(firstLine.product, { includeArchived: true }) || {}).stockUnit || 'kg',
        pkg: firstLine.product === 'Ceviz' ? 'Ambalaj seçimi yok' : (firstLine.pkg || 'Standart'),
        pkgCount: combinedLines.reduce((sum, line) => sum + (Number(line.pkgCount) || 0), 0),
        pkgCost: pkgCostTotal,
        shippingCost: (oldOrder && !editingOrderId ? Number(oldOrder.shippingCost) || 0 : 0) + shippingCost,
        orderDate: nextDate,
        mergeWindowStart: unmergedEdit ? nextDate : [windowStart, windowDate].sort()[0],
        mergeWindowEnd: unmergedEdit ? nextDate : [windowEnd, windowDate].sort()[1],
        deliveryDate: delivery === 'Teslim Edildi' ? (document.getElementById('orderDeliveryDate').value || (oldOrder && oldOrder.deliveryDate) || orderDate) : '',
        delivery,
        payment: resolvedPayment,
        saleTotal,
        collectedAmount: Number(collectedAmount.toFixed(2)),
        discountPct: 0,
        stockDeducted: oldOrder ? !!oldOrder.stockDeducted : false,
        createdAt: oldOrder && oldOrder.createdAt ? oldOrder.createdAt : new Date().toISOString(),
        ...(dealerDirectSaleMeta || {})
      };
      if (deliveryMode === 'none') newOrder.awaitingDelivery = true; else delete newOrder.awaitingDelivery;
      if (promisedDate) newOrder.promisedDate = promisedDate; else if (deliveryMode !== 'full') delete newOrder.promisedDate;
      HasatLogic.setOrderCollected(newOrder, collectedAmount,
        { date: editingOrderId ? HasatLogic.toLocalDateKey(new Date()) : orderDate }, oldOrder);
      HasatLogic.applyOrderHeaderSummary(newOrder);
      if (oldOrder && oldOrder.stockDeducted) {
        if (!applyOrderStockDelta(oldOrder, 1)) {
          state = previousState;
          showToast('Eski siparişin stok hareketi geri alınamadı; kayıt değiştirilmedi.');
          return;
        }
        // newOrder was copied before the old ledger was restored; clear its old
        // deduction marker so the replacement lines are deducted exactly once.
        newOrder.stockDeducted = false;
        delete newOrder.stockMovements;
      }
      let remainingOrder = null;
      if (deliveryMode === 'partial') {
        const parts = splitForDelivery(newOrder, deliverNow, newOrder.deliveryDate);
        newOrder = parts.delivered;
        remainingOrder = parts.remaining;
      }
      if (delivery === 'Teslim Edildi') {
        if (!applyOrderStockDelta(newOrder, -1)) {
          state = previousState;
          return;
        }
      } else {
        newOrder.stockDeducted = false;
        delete newOrder.stockMovements;
      }
      if (oldOrder) {
        const targetIndex = oldIndex >= 0 ? oldIndex : mergeIndex;
        state.orders[targetIndex] = newOrder;
      } else state.orders.unshift(newOrder);
      if (remainingOrder) state.orders.splice(state.orders.indexOf(newOrder) + 1, 0, remainingOrder);
      // Parçalı teslimatın kayıtları tek siparişe aittir; düzeltilen sipariş tarihi hepsine yazılır.
      if (editingOrderId && nextDate !== savedDate) orderParts(newOrder).forEach(part => { part.orderDate = nextDate; });
      if (!saveState()) {
        state = previousState;
        renderAll(); renderOrders();
        return;
      }
      setOrderEditMode(null);
      renderAll();
      renderOrders();
      renderConsignments();
      resetOrderForm();
      setOrderFormOpen(false);
      const wasDealerSale = !!(dealerDirectSaleMeta && dealerDirectSaleMeta.dealerSale);
      dealerDirectSaleMeta = null;
      showToast((remainingOrder ? 'Teslim edilen kısım stoktan düşüldü; kalan kısım bekleyen teslimat olarak kaydedildi.'
        : deliveryMode === 'none' ? 'Sipariş, teslim bekliyor olarak kaydedildi; stok düşülmedi.'
        : !oldOrder ? (wasDealerSale ? 'Bayi net satışı sipariş olarak kaydedildi.' : 'Sipariş kaydedildi; stok güncellendi.')
        : mergeIndex >= 0 ? (wasDealerSale ? 'Bayi net satışı, bayinin önceki siparişine eklendi.' : 'Kalemler, müşterinin önceki siparişine eklendi.')
        : wasDealerSale ? 'Bayi satışı düzeltildi; stok ve tutar güncellendi.' : 'Sipariş güncellendi.') + lossNote);
    });

    const orderPeriodEl = document.getElementById('orderPeriodFilter');
    if (orderPeriodEl) {
      orderPeriodEl.addEventListener('change', e => {
        setViewPreference('orderPeriod', e.target.value);
        renderOrders();
      });
    }

    document.getElementById('orderTableBody').addEventListener('change', e => {
      const previousOrderState = structuredClone(state);
      const dId = e.target.dataset.orderDelivery;
      const ddId = e.target.dataset.orderDeliveryDate;
      const pId = e.target.dataset.orderPayment;
      const collectedId = e.target.dataset.orderCollected;
      if (dId) {
        const item = state.orders.find(o => o.id === dId);
        if (item) {
          const nextStatus = e.target.value;
          if (nextStatus === 'Teslim Edildi' && !item.stockDeducted) {
            if (!applyOrderStockDelta(item, -1)) { renderOrders(); return; }
            item.delivery = 'Teslim Edildi';
          } else if (nextStatus === 'Teslim Edilmedi' && item.stockDeducted) {
            if (!applyOrderStockDelta(item, 1)) { renderOrders(); return; }
            item.delivery = 'Teslim Edilmedi';
          } else item.delivery = nextStatus;
          if (item.delivery === 'Teslim Edildi' && !item.deliveryDate) item.deliveryDate = HasatLogic.toLocalDateKey(new Date());
        }
      } else if (ddId) {
        const item = state.orders.find(o => o.id === ddId);
        if (item) item.deliveryDate = e.target.value;
      } else if (pId) {
        const item = state.orders.find(o => o.id === pId);
        if (item) {
          const requestedStatus = e.target.value;
          const currentCollected = getOrderCollected(item);
          if (requestedStatus === 'Kısmen Ödendi' &&
              (currentCollected <= 0 || currentCollected + 0.005 >= (Number(item.saleTotal) || 0))) {
            showToast('Kısmen ödendi durumunu seçmek için önce Tahsil Edilen alanına geçerli bir tutar girin.');
            renderOrders();
            return;
          }
          HasatLogic.setOrderCollected(item, requestedStatus === 'Ödendi'
            ? (Number(item.saleTotal) || 0)
            : (requestedStatus === 'Kısmen Ödendi' ? currentCollected : 0));
          item.payment = requestedStatus;
        }
      } else if (collectedId) {
        const item = state.orders.find(o => o.id === collectedId);
        if (!item) return;
        const amount = Number(e.target.value);
        const total = Math.max(0, Number(item.saleTotal) || 0);
        if (!Number.isFinite(amount) || amount < 0 || amount > total + 0.005) {
          showToast('Tahsilat tutarı sıfır ile sipariş toplamı arasında olmalıdır.');
          renderOrders();
          return;
        }
        HasatLogic.setOrderCollected(item, amount);
      } else return;
      if (!saveState()) {
        // Revert the in-memory edit if it could not be persisted.
        state = previousOrderState;
        renderAll(); renderOrders();
        return;
      }
      renderAll();
      renderOrders();
    });

    // Satırdaki "⋯" menüsü geniş ekranda düğmenin yanında açılır, kaydırınca kapanır; telefonda alttan gelir (design-system.css).
    ['orderTableBody', 'procTableBody'].forEach(id => document.getElementById(id).addEventListener('beforetoggle', e => {
      const menu = e.target, button = menu.previousElementSibling;
      if (e.newState !== 'open' || !button) return;
      const at = button.getBoundingClientRect(), up = at.bottom > window.innerHeight * .6;
      menu.style.right = Math.max(8, document.documentElement.clientWidth - at.right) + 'px';
      menu.style.top = up ? 'auto' : at.bottom + 6 + 'px';
      menu.style.bottom = up ? window.innerHeight - at.top + 6 + 'px' : 'auto';
      window.addEventListener('scroll', () => menu.hidePopover?.(), { once: true, passive: true });
    }, true));
    document.getElementById('orderTableBody').addEventListener('click', e => {
      const action = e.target.closest('button');
      if (!action) return;
      action.closest?.('[popover]')?.hidePopover?.();
      if (action.dataset.deliverOrder) { openDeliveryDialog(action.dataset.deliverOrder); return; }
      if (action.dataset.promiseOrder) { openPromiseDialog(action.dataset.promiseOrder); return; }
      if (action.dataset.returnOrder) { openReturnDialog(action.dataset.returnOrder); return; }
      if (action.dataset.printOrder) { printOrder(state.orders.find(x => x.id === action.dataset.printOrder)); return; }
      if (action.dataset.undoDelivery) { undoDelivery(action.dataset.undoDelivery); return; }
      if (action.dataset.addPayment) { openPaymentDialog(action.dataset.addPayment); return; }
      const copyId = action.dataset.copyOrder;
      const editId = action.dataset.editOrder;
      const delId = action.dataset.delOrder;
      const returnContainerOrderId = action.dataset.returnableContainerOrder;
      if (returnContainerOrderId) {
        const previousState = structuredClone(state);
        if (!markReturnableContainersReturned(returnContainerOrderId)) {
          showToast('Bu siparişe bağlı, müşteride görünen iade bidonu bulunamadı.');
          return;
        }
        if (!saveState()) {
          state = previousState;
          renderAll(); renderOrders(); renderPackagingCosts();
          return;
        }
        renderAll(); renderOrders(); renderPackagingCosts();
        showToast('İade bidonu depoya geri alındı olarak kaydedildi.');
        return;
      }
      if (copyId) {
        const o = state.orders.find(x => x.id === copyId);
        if (!o) return;
        const detail = orderLinesOf(o).map(line => `${line.product || o.product} (${line.qty} ${line.qtyUnit || ((line.product || o.product) === 'Zeytinyağı' ? 'L' : 'kg')}, ${line.pkg || 'ambalajsız'})`).join(' + ');
        const text = `HasatDefter Fişi — ${o.customer} | ${detail} | Tutar: ${fmtTRY(o.saleTotal)} | Teslim: ${o.delivery} | Ödeme: ${o.payment} | Tahsil: ${fmtTRY(getOrderCollected(o))} | Kalan: ${fmtTRY(Math.max(0, (Number(o.saleTotal) || 0) - getOrderCollected(o)))}`;
        copyText(text, 'Sipariş fişi panoya kopyalandı.', 'Fiş kopyalanamadı.');
        return;
      }
      if (editId) {
        const o = state.orders.find(x => x.id === editId);
        if (!o || !loadOrderIntoForm(o)) return;
        switchTab('orders');
        setOrderFormOpen(true);
        document.getElementById('orderForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (delId) deleteOrder(delId);
    });

    // Sipariş düzenleme ile bayi net satışını düzeltme aynı yüklemeyi kullanır.
    function loadOrderIntoForm(o) {
        if (hasOutstandingReturnableContainersForOrder(o)) {
          showToast('Bu siparişteki 80L iade bidonu henüz müşteride. Önce bidon iadesini kaydedin; sonra siparişi düzenleyebilirsiniz.');
          return false;
        }
        const oldLines = orderLinesOf(o);
        // Fiyatı yazılmamış eski kalem, toplamın açıklanmayan kısmını alır; toplam tamsa 0 TL hediye fiyatıdır.
        const unpricedTotal = (Number(o.saleTotal) || 0) - oldLines.reduce((sum, line) => sum + (Number(line.qty) || Number(o.qty) || 1) * (Number(line.unitPrice) || 0), 0);
        draftOrderLines = oldLines.map((line, sourceIndex) => {
          const product = line.product || o.product;
          const qty = Number(line.qty) || Number(o.qty) || 1;
          const pkg = line.pkg || '';
          const listUnitPriceSnapshot = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(product, pkg, qty);
          const unitPrice = Number(line.unitPrice) || (unpricedTotal > 0.01 ? unpricedTotal / Math.max(1, qty) : 0);
          return { ...line, sourceIndex, product, qty, qtyUnit: line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg'), pkg, unitPrice, listUnitPriceSnapshot, discountPct: unitPrice === 0 ? 100 : Number(line.discountPct) || 0 };
        });
        setOrderEditMode(o.id);
        renderCustomerSelect(o.customer);
        document.getElementById('orderCustomer').value = o.customer || '';
        document.getElementById('orderNote').value = o.note || '';
        document.getElementById('orderPayment').value = o.payment || 'Ödenmedi';
        document.getElementById('orderCollectedAmount').value = String(getOrderCollected(o).toFixed(2));
        syncOrderPaymentForm();
        document.getElementById('orderShipping').value = String(o.shippingCost || 0);
        document.getElementById('orderDate').value = o.orderDate || (o.createdAt || '').slice(0, 10);
        document.getElementById('orderDeliveryDate').value = o.deliveryDate || '';
        document.getElementById('orderPromisedDate').value = HasatLogic.promisedDay(o);
        renderOrderExtras();
        document.getElementById('orderDeliveryMode').value = o.delivery === 'Teslim Edildi' ? 'full' : 'none';
        syncOrderDeliveryForm();
        return true;
    }
    function deleteOrder(delId) {
        const previousDeleteState = structuredClone(state);
        const item = state.orders.find(x => x.id === delId);
        if (item && hasOutstandingReturnableContainersForOrder(item)) {
          showToast('Sipariş silinemez: 80L iade bidonu hâlâ müşteride. Önce fiziksel iade kaydını yapın.');
          return;
        }
        if (!item || !confirm((item.customer || 'Müşterisiz') + ' · ' + fmtTRY(item.saleTotal) + ' tutarındaki ' + (item.dealerSale ? 'bayi satışı' : 'sipariş') + ' silinsin mi?' + (item.stockDeducted ? ' Ürün ve ambalaj stoğa döner.' : ''))) return;
        if (item.stockDeducted && !applyOrderStockDelta(item, 1)) {
          showToast('Sipariş silinmedi; stok geri yükleme işlemi başarısız.');
          return;
        }
        state.orders = state.orders.filter(x => x.id !== delId);
        if (!saveState()) { state = previousDeleteState; renderAll(); renderOrders(); return; }
        renderAll();
        renderOrders();
        showToast(item.dealerSale ? 'Bayi satışı silindi; ürün ve ambalaj stoğa geri alındı.' : 'Sipariş silindi.');
    }



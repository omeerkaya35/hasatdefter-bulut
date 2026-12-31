    // Konsinye ve bayi satışları.

    function consignmentSaleUnit(c) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
      return String(c && c.saleUnitSnapshot || (product && product.saleUnit) ||
        (c && c.qtyUnit) || (c && c.product === 'Zeytinyağı' ? 'L' : 'kg'));
    }

    function consignmentStockQuantity(c, quantity) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
      const qty = Math.max(0, Number(quantity) || 0);
      const isOil = c && (c.productId === 'prd_oil' || (product && product.id === 'prd_oil') || c.product === 'Zeytinyağı');
      if (isOil && c.qtyUnit === 'kg') return Number(qty.toFixed(3));
      if (!product) return isOil ? HasatLogic.oilLitresToKg(qty, state.oilKgPerLiter) : qty;
      const snapshot = Number(c && c.saleToStockFactorSnapshot);
      const factor = Number.isFinite(snapshot) && snapshot > 0
        ? snapshot
        : (product.id === 'prd_oil' && !c?.productId
          ? Number(state.oilKgPerLiter) || Number(product.saleToStockFactor) || 1
          : Number(product.saleToStockFactor) || 1);
      return Number((qty * factor).toFixed(6));
    }

    function getConsignmentOutstandingMovements(c) {
      if (!c || c.stockMovementsComplete !== true || !Array.isArray(c.stockMovements)) return null;
      const ledgerTotal = c.stockMovements.reduce((sum, movement) =>
        sum + Math.max(0, Number(movement && movement.qty) || 0), 0);
      const recordedTotal = Number(c.stockQty) || consignmentStockQuantity(c, Number(c.sentQty) || 0);
      if (Math.abs(ledgerTotal - recordedTotal) > 0.002) return null;
      const soldStockQty = consignmentStockQuantity(c, Number(c.soldQty) || 0);
      const afterSales = HasatLogic.splitStockMovements(c.stockMovements, soldStockQty);
      if (!afterSales) return null;
      const returned = Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : [];
      if ((Number(c.returnedQty) || 0) > 0 && !Array.isArray(c.returnedStockMovements)) return null;
      const outstanding = HasatLogic.subtractStockMovements(afterSales.remaining, returned);
      if (!outstanding) return null;
      const expectedOutstanding = consignmentStockQuantity(c,
        Math.max(0, (Number(c.sentQty)||0) - (Number(c.soldQty)||0) - (Number(c.returnedQty)||0)));
      const actualOutstanding = outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0);
      return Math.abs(actualOutstanding - expectedOutstanding) <= 0.002 ? outstanding : null;
    }

    function restoreConsignmentStock(c, stockQty) {
      const quantity = Number(stockQty) || 0;
      if (quantity <= 0.000001) return true;
      if (c && c.stockMovementsComplete === true) {
        const outstanding = getConsignmentOutstandingMovements(c);
        const outstandingTotal = Array.isArray(outstanding)
          ? outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;
        return outstanding && Math.abs(outstandingTotal - quantity) <= 0.002 &&
          restoreOrderStockMovements(outstanding);
      }
      // Historical consignments predate batch-level movement snapshots. Preserve
      // their existing recovery path, but never fabricate historical batch links.
      if (c && Object.prototype.hasOwnProperty.call(c, 'stockMovements')) return false;
      return applyFifoStockDelta(c.productId || c.product, quantity, 1);
    }

    const CONS_PACKAGE_CAPACITY = {
      '750 ml Cam Şişe': 0.75, '1L Cam Şişe': 1, '1L PET Şişe': 1, '3L PET Şişe': 3,
      '3L Teneke': 3, '5L PET Şişe': 5, '5L Teneke': 5, 'Ambalajsız': 0,
      '500g Sızdırmaz Kap': 0.5, '1 kg Sızdırmaz Kap': 1, '2 kg Sızdırmaz Kap': 2, 'Poşet': 5
    };

    function consignmentPackageDefinition(c) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
      if (!product || !c || !c.package) return null;
      return (product.packages || []).find(item => item && item.name === String(c.package)) || null;
    }

    function consignmentPackageCapacity(c) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
      const packageDefinition = consignmentPackageDefinition(c);
      if (packageDefinition && Number(packageDefinition.capacity) > 0) {
        const unit = consignmentSaleUnit(c) || String((product && product.saleUnit) || packageDefinition.unit || '');
        return HasatProductCatalog.convertQuantityUnit(
          Number(packageDefinition.capacity), packageDefinition.unit || unit, unit
        );
      }
      return Number(CONS_PACKAGE_CAPACITY[c && c.package] || 0);
    }

    function consignmentPackageIsReturnable(c) {
      const packageDefinition = consignmentPackageDefinition(c);
      return !!(packageDefinition && packageDefinition.returnable) ||
        HasatLogic.isReturnableContainer(c && c.package);
    }

    function consignmentPackageStockCount(c) {
      if (!c || c.packageStockDeducted !== true || !c.package ||
          c.package === 'Ambalajsız' || consignmentPackageIsReturnable(c)) return 0;
      const packageDefinition = consignmentPackageDefinition(c);
      if (packageDefinition && packageDefinition.isPackaging === false) return 0;
      return Math.max(0, Number(c.packageCount) || 0);
    }

    // Kalan ürün geri alınınca dönecek ambalaj: satışta açılanlar ve daha önce dönenler dışındakilerin hepsi.
    function consignmentUnusedPackageCount(c) {
      const stockCount = consignmentPackageStockCount(c), sold = Number(c && c.soldQty) || 0, capacity = consignmentPackageCapacity(c);
      if (stockCount <= 0 || (sold > 0 && !(capacity > 0))) return 0; // Eski kayıtta ambalaj büyüklüğü bilinmiyorsa kaçının açıldığı tahmin edilmez.
      const used = sold > 0 ? Math.ceil(sold / capacity - 0.0000001) : 0;
      return Math.max(0, stockCount - used - Math.max(0, Number(c.returnedPackageCount) || 0));
    }
    function updateConsignmentTotals() {
      const product = document.getElementById('consProduct').value;
      const pkg = document.getElementById('consPackage');
      const count = document.getElementById('consPackageCount');
      const qty = document.getElementById('consQty');
      const price = document.getElementById('consUnitPrice');
      const options = productPackageNames(product);
      const selectedPackage = productPackageDefinition(product, pkg.value);
      const unpackaged = !options.length || pkg.value === 'Ambalajsız' ||
        (selectedPackage && selectedPackage.isPackaging === false);
      const definition = productCatalogEntry(product, { includeArchived: true });
      if (isAutoBag(definition, pkg.value)) count.value = String(autoBagCount(definition, Math.max(0, Number(qty.value) || 0)));
      else if (options.length && !unpackaged) {
        const capacity = productPackageCapacity(product, pkg.value);
        const amount = Number(count.value) * capacity;
        qty.value = Number.isFinite(amount) ? String(Number(amount.toFixed(3))) : '';
      }
      document.getElementById('consTotal').value =
        (Math.max(0, Number(qty.value) || 0) * Math.max(0, Number(price.value) || 0)).toFixed(2);
    }
    function syncConsignmentForm() {
      const product = document.getElementById('consProduct').value;
      const definition = productCatalogEntry(product, { includeArchived: true });
      const pkg = document.getElementById('consPackage');
      const count = document.getElementById('consPackageCount');
      const qty = document.getElementById('consQty');
      const previousPackage = pkg.value;
      const options = productPackageNames(product);
      pkg.innerHTML = options.map(name => '<option value="' + escapeHtml(name) + '">' + escapeHtml(name) + '</option>').join('');
      if (options.includes(previousPackage)) pkg.value = previousPackage;
      const saleUnit = definition ? definition.saleUnit : productSaleUnit(product);
      const selectedPackage = definition ? productPackageDefinition(definition.id, pkg.value) : null;
      const unpackaged = !options.length || pkg.value === 'Ambalajsız' ||
        (selectedPackage && selectedPackage.isPackaging === false);
      const step = definition ? Number(definition.quantityStep) || 1 : 1;
      const autoBag = isAutoBag(definition, pkg.value);
      pkg.disabled = !options.length;
      count.disabled = unpackaged || autoBag;
      qty.step = String(step);
      qty.min = String(step);
      if (unpackaged) {
        count.value = '0';
        qty.readOnly = false;
        qty.placeholder = 'Miktar (' + saleUnit + ')';
        document.getElementById('consQtyHelp').textContent = 'Ambalajsız teslimat: miktarı doğrudan ' + saleUnit + ' olarak girin.';
      } else if (autoBag) {
        qty.readOnly = false;
        qty.placeholder = 'Miktar (' + saleUnit + ')';
        document.getElementById('consQtyHelp').textContent = 'Miktarı ' + saleUnit + ' olarak girin; poşet adedi otomatik hesaplanır.';
      } else {
        if (!Number(count.value) || Number(count.value) < 1) count.value = '1';
        qty.readOnly = true;
        qty.placeholder = 'Toplam ' + saleUnit;
        document.getElementById('consQtyHelp').textContent = 'Ambalaj adedi × ambalaj kapasitesi = toplam ' + saleUnit + '. Stok miktarı ürünün dönüşüm katsayısıyla hesaplanır.';
      }
      updateConsignmentTotals();
    }
    function refreshDealerViews() { renderAll(); renderConsignments(); renderRemindersUI(); }
    // Bayiden şimdi istenecek para: satılanın kalan bedeli; satış bildirilmediyse teslim edilen ürünün bedeli.
    function consignmentAmountDue(c) {
      const money = HasatLogic.consignmentMoney(c);
      return Number(c.soldQty) > 0 ? money.due : Math.max(0, Number((money.total - money.paid).toFixed(2)));
    }
    // Tek dokunuş: istenecek tutarın tamamı bugün alınmış yazılır; farklı tutar "Düzelt" penceresinden girilir.
    function collectConsignment(id) {
      const item = (state.consignments || []).find(x => x.id === id);
      if (!item) return;
      const amount = consignmentAmountDue(item);
      if (!(amount > 0)) { showToast('Bu kayıtta alınacak ödeme yok.'); return; }
      const previousState = structuredClone(state);
      HasatLogic.setConsignmentPaid(item, HasatLogic.consignmentMoney(item).paid + amount);
      if (!saveState()) { state = previousState; refreshDealerViews(); return; }
      refreshDealerViews();
      showToast('Bayi ödemesi alındı olarak kaydedildi: ' + fmtTRY(amount) + '.');
    }
    function renderConsignments() {
      const el = document.getElementById('consList');
      if (!el) return;
      const directSales = (state.orders || []).filter(o => o.dealerSale).map(o => {
        const lines = orderLinesOf(o);
        const products = lines.map(line => escapeHtml(line.product || o.product || '-') + (line.pkg ? ' · ' + escapeHtml(line.pkg) : '') + ' · ' + fmtNum(line.qty) + ' ' + (line.qtyUnit || ((line.product || o.product) === 'Zeytinyağı' ? 'L' : 'kg')) + ' · ' + fmtTRY(Number(line.unitPrice)||0)).join(' / ');
        return '<li class="py-3 flex flex-wrap items-center justify-between gap-3"><div class="min-w-0"><p class="font-semibold">' + escapeHtml(o.dealerName || o.customer) + ' · Net bayi satışı</p><p class="text-xs text-[#60675e]">' + products + '</p><p class="text-xs text-[#60675e]">Tarih: ' + escapeHtml(fmtDate(o.orderDate || '—')) + ' · Teslim: ' + escapeHtml(o.delivery || '-') + ' · Tutar: <strong>' + fmtTRY(Number(o.saleTotal)||0) + '</strong> · Ödeme: <strong>' + escapeHtml(o.payment || 'Ödenmedi') + '</strong>' + (o.paymentTerm === 'Vadeli' ? ' · Vade: ' + escapeHtml(fmtDate(o.dueDate || 'Tarih yok')) : '') + '</p></div><div class="cons-actions text-xs">' + (o.payment === 'Ödendi' ? '<span class="px-2.5 py-1 rounded-lg bg-olive-50 text-olive-800">Ödendi</span>' : '<button type="button" data-dealer-direct-paid="' + escapeHtml(o.id) + '" class="px-2.5 py-1 rounded-lg border border-olive-200 text-olive-800 hover:bg-olive-50">Ödeme Alındı</button>') + '<button type="button" data-dealer-direct-edit="' + escapeHtml(o.id) + '" class="px-2.5 py-1 rounded-lg border border-[#dcd9cf] hover:bg-[#f2f0ea]">Düzelt</button><button type="button" data-dealer-direct-delete="' + escapeHtml(o.id) + '" class="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50">Sil</button></div></li>';
      }).join('');
      const consignmentRows = (state.consignments || []).map(c => {
        const remaining = Math.max(0, (Number(c.sentQty) || 0) - (Number(c.soldQty) || 0) - (Number(c.returnedQty) || 0));
        const qtyUnit = consignmentSaleUnit(c), money = HasatLogic.consignmentMoney(c), counted = HasatLogic.countsAsSale(c), sold = Number(c.soldQty) || 0;
        const estimated = counted && HasatLogic.consignmentRecords(c, state).sales.some(sale => sale.costEstimated);
        const moneyText = sold > 0 && !counted ? 'Bu satış ciroya katılmıyor.'
          : [sold > 0 ? 'Satış: <strong>' + fmtTRY(money.soldValue) + '</strong> (ciroda)' : '', money.paid > 0 ? 'Alınan: <strong>' + fmtTRY(money.paid) + '</strong>' : '',
            money.due > 0 ? 'Kalan alacak: <strong>' + fmtTRY(money.due) + '</strong>' : '', money.ahead > 0 ? 'Satılandan fazla alınan: ' + fmtTRY(money.ahead) : ''].filter(Boolean).join(' · ');
        const payButton = counted && consignmentAmountDue(c) > 0 ? '<button type="button" data-cons-paid="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-olive-200 text-olive-800 hover:bg-olive-50">Ödeme Alındı</button>'
          : counted && c.historicalRecovered !== true ? '<span class="px-2.5 py-1 rounded-lg bg-olive-50 text-olive-800">Ödendi</span>' : '';
        return `<li class="py-3 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="font-semibold">${escapeHtml(c.partner)} · ${escapeHtml(c.product)}</p>
            <p class="text-xs text-[#60675e]">${escapeHtml(c.package || 'Ambalajsız')} · ${Number(c.packageCount)||0} adet · Verilen: ${fmtNum(c.sentQty, 3)} ${qtyUnit} · Birim: ${fmtTRY(Number(c.unitPrice)||0)} / ${qtyUnit} · Toplam: ${fmtTRY(Number(c.total)||0)}</p>
            <p class="text-xs text-[#60675e]">Teslim: ${escapeHtml(fmtDate(c.date || '—'))} · ${escapeHtml(c.paymentTerm || 'Peşin')} · ${c.paymentTerm === 'Vadeli' ? 'Vade: ' + escapeHtml(fmtDate(c.dueDate || 'Tarih yok')) + ' · ' : ''}Ödeme: <strong>${escapeHtml(counted ? money.status : c.payment || 'Ödenmedi')}</strong> · Satılan: <strong>${fmtNum(c.soldQty, 3)} ${qtyUnit}</strong> · İade: ${fmtNum(c.returnedQty, 3)} ${qtyUnit} · Kalan: <strong>${fmtNum(remaining, 3)} ${qtyUnit}</strong></p>
            ${moneyText ? `<p class="text-xs text-[#60675e]">${moneyText}</p>` : ''}
            ${estimated ? '<p class="mt-1 text-xs text-[#536b58]">Stok partisi kayıtlı olmadığı için ürün maliyeti alış ortalamasıyla hesaplandı.</p>' : ''}
            ${c.historicalRecovered === true ? '<p class="mt-1 text-xs text-[#536b58]">Geçmiş işlem kaydı, stok miktarı değiştirilmeden geri yüklendi.</p>' : ''}
          </div>
          <div class="cons-actions text-xs">
            ${c.historicalRecovered === true
              ? '<span class="rounded-lg bg-[#eef3ed] px-2.5 py-1 font-semibold text-[#426149]">Geçmişten kurtarıldı · Tamamlandı</span>' + (sold > 0 ? '<button type="button" data-cons-count="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-olive-200 text-olive-800 hover:bg-olive-50">' + (counted ? 'Ciroya katma' : 'Ciroya kat') + '</button>' : '') + payButton
              : payButton + '<button type="button" data-cons-sold="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-olive-200 text-olive-800 hover:bg-olive-50">Satış Miktarını Gir</button><button type="button" data-cons-edit="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-[#dcd9cf] hover:bg-[#f2f0ea]">Düzelt</button><button type="button" data-cons-return="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-[#dcd9cf] hover:bg-[#f2f0ea]">Kalanı İade Al</button><button type="button" data-cons-delete="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50">Sil</button>'}
          </div>
        </li>`;
      }).join('');
      el.innerHTML = (directSales + consignmentRows) || '<li class="py-3 text-xs text-[#60675e]">Henüz bayi net satışı veya konsinye kaydı yok.</li>';
    }

    function syncConsignmentPaymentFields() {
      const credit = document.getElementById('consPaymentTerm').value === 'Vadeli';
      document.getElementById('consDueDateWrap').classList.toggle('hidden', !credit);
      document.getElementById('consDueDate').required = credit;
      if (!credit) document.getElementById('consDueDate').value = '';
    }
    document.getElementById('consPaymentTerm').addEventListener('change', syncConsignmentPaymentFields);
    document.getElementById('consProduct').addEventListener('change', syncConsignmentForm);
    document.getElementById('consPackage').addEventListener('change', syncConsignmentForm);
    document.getElementById('consPackageCount').addEventListener('input', updateConsignmentTotals);
    document.getElementById('consQty').addEventListener('input', updateConsignmentTotals);
    document.getElementById('consUnitPrice').addEventListener('input', updateConsignmentTotals);
    document.getElementById('consForm').addEventListener('submit', e => {
      e.preventDefault();
      const partner = document.getElementById('consPartner').value.trim();
      const product = document.getElementById('consProduct').value;
      const packageLabel = document.getElementById('consPackage').value || '';
      const packageCount = Math.max(0, Number(document.getElementById('consPackageCount').value)||0);
      const sentQty = Math.max(0, Number(document.getElementById('consQty').value)||0);
      const unitPrice = Math.max(0, Number(document.getElementById('consUnitPrice').value)||0);
      const total = Number((sentQty * unitPrice).toFixed(2));
      const payment = document.getElementById('consPayment').value;
      const paymentTerm = document.getElementById('consPaymentTerm').value;
      const dueDate = document.getElementById('consDueDate').value || '';
      const date = document.getElementById('consDate').value || HasatLogic.toLocalDateKey(new Date());
      const selectedPackageDefinition = productPackageDefinition(product, packageLabel);
      const packageChoiceRequired = productPackageDefinitions(product).some(item => item.isPackaging !== false);
      const packageRequiresCount = !!packageLabel && packageLabel !== 'Ambalajsız' &&
        (selectedPackageDefinition ? selectedPackageDefinition.isPackaging !== false : true);
      const packageSelectionInvalid = (packageChoiceRequired && !packageLabel) ||
        (packageRequiresCount && packageCount <= 0);
      const saleMode = document.getElementById('consSaleMode').value;
      if (saleMode === 'direct') {
        if (editingOrderId) { showToast('Bir sipariş düzenleniyor. Önce onu kaydedin veya "Vazgeç" deyin; bayi satışı kaydedilmedi.'); return; }
        if (!partner || sentQty <= 0 || unitPrice <= 0 || (paymentTerm === 'Vadeli' && !dueDate) || packageSelectionInvalid) {
          showToast('Bayi, miktar, ambalaj, fiyat ve vade bilgilerini kontrol edin.'); return;
        }
        const definition = productCatalogEntry(product);
        if (!definition) { showToast('Seçilen ürün aktif katalogda bulunamadı.'); return; }
        let buyer = (state.customers || []).find(x => String(x.name || '').trim().toLocaleLowerCase('tr-TR') === partner.toLocaleLowerCase('tr-TR'));
        if (!buyer) { buyer = { id: 'c_' + Date.now(), name: partner, note: 'Bayi' }; state.customers.push(buyer); dealerSaleNewBuyerId = buyer.id; }
        renderCustomerSelect(partner);
        document.getElementById('orderCustomer').value = partner;
        document.getElementById('orderNote').value = 'Bayi net satışı';
        document.getElementById('orderPayment').value = payment;
        document.getElementById('orderShipping').value = '0';
        document.getElementById('orderDate').value = date;
        document.getElementById('orderDeliveryDate').value = date;
        const listPrice = getOrderListUnitPrice(product, packageLabel, sentQty) || unitPrice;
        draftOrderLines = [{
          product, productId: definition.id, qty: Number(sentQty.toFixed(3)), qtyUnit: definition.saleUnit,
          pkg: productPackageNames(product).length ? packageLabel : '', unitPrice,
          listUnitPriceSnapshot: listPrice, discountPct: listPrice > 0 ? Math.max(0, (listPrice-unitPrice)/listPrice*100) : 0
        }];
        dealerDirectSaleMeta = { dealerSale: true, dealerName: partner, paymentTerm, dueDate: paymentTerm === 'Vadeli' ? dueDate : '' };
        renderDraftOrderLines();
        // Kayıt olmazsa asıl neden (ör. yetersiz stok) bildirimde kalsın.
        document.getElementById('toast').textContent = '';
        document.getElementById('orderForm').requestSubmit();
        if (!orderMergeOpen) settleDealerSale(DEALER_SALE_FAILED);
        return;
      }
      if (!partner || sentQty <= 0 || unitPrice <= 0 || (paymentTerm === 'Vadeli' && !dueDate) || packageSelectionInvalid) {
        showToast('Bayi, miktar, ambalaj ve birim fiyat bilgilerini kontrol edin.');
        return;
      }
      const definition = productCatalogEntry(product);
      if (!definition) { showToast('Konsinye için aktif ürün seçilmelidir.'); return; }
      const selectedPackage = productPackageDefinition(definition.id, packageLabel);
      const packageIsPackaging = packageLabel && packageLabel !== 'Ambalajsız' &&
        !(selectedPackage && selectedPackage.isPackaging === false);
      const packageIsReturnable = !!(selectedPackage && selectedPackage.returnable) ||
        HasatLogic.isReturnableContainer(packageLabel);
      if (packageIsReturnable) {
        showToast('İade edilebilir ambalajlı konsinye henüz fiziksel varlık takibine bağlı değil. Bu ambalaj türünü sipariş teslimatında kullanın.');
        return;
      }
      const packageStockRequired = packageIsPackaging ? packageCount : 0;
      if (packageStockRequired > 0 && (Number(state.pkgStock?.[packageLabel]) || 0) < packageStockRequired) {
        showToast(packageLabel + ' ambalaj stoğu yetersiz.'); return;
      }
      const saleFactor = Number(definition.id === 'prd_oil' ? state.oilKgPerLiter : definition.saleToStockFactor) || 1;
      const conversionContext = { product, productId: definition.id, saleToStockFactorSnapshot: saleFactor };
      const previousState = structuredClone(state);
      const stockQty = consignmentStockQuantity(conversionContext, sentQty);
      const stockMovements = [];
      if (!applyFifoStockDelta(definition.id, stockQty, -1, stockMovements)) {
        showToast('Konsinye çıkışı yapılamadı; yeterli stok bulunmuyor.');
        return;
      }
      if (packageStockRequired > 0) {
        state.pkgStock[packageLabel] = Math.max(0, (Number(state.pkgStock[packageLabel]) || 0) - packageStockRequired);
      }
      state.consignments = state.consignments || [];
      state.consignments.unshift({
        id: 'cn_' + Date.now(), partner, product, productId: definition.id, package: packageLabel,
        packageCount: packageStockRequired, sentQty, stockQty, qtyUnit: definition.saleUnit,
        saleUnitSnapshot: definition.saleUnit, saleToStockFactorSnapshot: saleFactor, stockUnitSnapshot: definition.stockUnit,
        stockMovements, stockMovementsComplete: true, returnedStockMovements: [],
        unitPrice, total, payment, paymentTerm, dueDate, date, soldQty: 0, returnedQty: 0, returnedPackageCount: 0, packageStockDeducted: packageStockRequired > 0,
        ...(packageStockRequired > 0 && Number(state.pkgCosts?.[packageLabel]) > 0 ? { packageUnitCostSnapshot: Number(state.pkgCosts[packageLabel]) } : {}),
        sales: [], payments: payment === 'Ödendi' ? [{ id: 'pay_' + Date.now(), date, amount: total }] : [],
        createdAt: new Date().toISOString()
      });
      if (!saveState()) { state = previousState; refreshDealerViews(); return; }
      refreshDealerViews();
      e.target.reset();
      document.getElementById('consDate').value = HasatLogic.toLocalDateKey(new Date());
      document.getElementById('consPackageCount').value = '1';
      syncConsignmentPaymentFields();
      syncConsignmentForm();
      showToast('Konsinye çıkışı kaydedildi; ürün en eski partiden düşüldü.');
    });
    /* Bayi net satışını düzeltme: yanıtlar sipariş formuna yazılır, stok, ambalaj, tutar ve tahsilat
       siparişin kendi düzenleme akışında hesaplanır. */
    function dealerSaleLine(line, order) {
      const product = line.product || order.product, reference = line.productId || product;
      const definition = productCatalogEntry(reference, { includeArchived: true });
      const choices = definition && definition.id === 'prd_walnut' ? [] : productPackageDefinitions(reference).map(item => item.name);
      const current = line.pkg || (choices.length ? 'Ambalajsız' : '');
      if (choices.length && !choices.includes(current)) choices.unshift(current);
      const unit = line.qtyUnit || (definition ? definition.saleUnit : productSaleUnit(product));
      const capacity = name => {
        const pkg = productPackageDefinition(reference, name, { includeInactive: true });
        if (!name || name === 'Ambalajsız' || isAutoBag(definition, name) || !pkg || pkg.isPackaging === false || !(Number(pkg.capacity) > 0)) return 0;
        return HasatProductCatalog.convertQuantityUnit(Number(pkg.capacity), pkg.unit || unit, unit);
      };
      return { product, reference, choices, unit, capacity, pkg: current, qty: Number(line.qty) || Number(order.qty) || 0, unitPrice: Number(line.unitPrice) || 0 };
    }
    function editDealerSale(id) {
      const order = (state.orders || []).find(x => x.id === id && x.dealerSale);
      if (!order) return;
      if (editingOrderId) { showToast('Bir sipariş düzenleniyor. Önce onu kaydedin veya "Vazgeç" deyin.'); return; }
      const rows = orderLinesOf(order).map(line => dealerSaleLine(line, order)), many = rows.length > 1, paid = getOrderCollected(order);
      const chosen = (row, i, values) => row.choices.length > 1 ? row.choices[Number(values['pkg' + i]) - 1] : row.pkg;
      const pick = (labels, index) => ({ type: 'select', value: Math.max(0, index) + 1, options: () => labels.map((label, i) => ({ value: i + 1, label })) });
      editWithDialog({
        title: 'Bayi satışını düzelt', submitLabel: 'Düzeltmeyi uygula',
        intro: orderProductsText(order) + '. Eski ambalaj ve ürün stoğa döner, yenisi stoktan düşer.',
        fields: [
          { key: 'partner', label: 'Bayi / yer adı', value: order.dealerName || order.customer || '' },
          { key: 'date', label: 'Teslim tarihi', type: 'date', value: order.orderDate || (order.createdAt || '').slice(0, 10) },
          ...rows.flatMap((row, i) => {
            const first = many ? { section: (i + 1) + '. ' + row.product } : {}, packed = values => row.capacity(chosen(row, i, values)) > 0, choose = row.choices.length > 1;
            return [
              ...(choose ? [{ key: 'pkg' + i, ...first, label: 'Ambalaj', ...pick(row.choices, row.choices.indexOf(row.pkg)) }] : []),
              { key: 'count' + i, label: 'Ambalaj adedi', type: 'number', min: 1, step: () => 1, value: row.capacity(row.pkg) > 0 ? Math.ceil(row.qty / row.capacity(row.pkg) - 0.0000001) : 1, visible: packed },
              { key: 'qty' + i, label: 'Miktar (' + row.unit + ')', type: 'number', value: row.qty, visible: values => !packed(values) },
              { key: 'price' + i, ...(choose ? {} : first), label: 'Birim fiyat (₺/' + row.unit + ')', type: 'number', value: row.unitPrice }
            ];
          }),
          { key: 'term', ...(many ? { section: 'Ödeme' } : {}), label: 'Ödeme anlaşması', ...pick(['Peşin', 'Vadeli'], order.paymentTerm === 'Vadeli' ? 1 : 0) },
          { key: 'due', label: 'Vade tarihi', type: 'date', value: order.dueDate || '', visible: values => values.term === '2' },
          { key: 'payment', label: 'Bayiden alınan ödeme', ...pick(['Alınmadı', 'Ödendi', 'Tutarı yazacağım'], ['Ödenmedi', 'Ödendi', 'Kısmen Ödendi'].indexOf(order.payment)) },
          { key: 'paid', label: 'Alınan toplam (₺)', type: 'number', value: paid, visible: values => values.payment === '3' }
        ]
      }, ask => applyDealerSaleEdit(id, ask));
    }
    function applyDealerSaleEdit(id, ask) {
      const order = (state.orders || []).find(x => x.id === id && x.dealerSale);
      if (!order) { showToast('Bu bayi satışı artık yok; değişiklik uygulanmadı.'); return; }
      const savedDate = order.orderDate || (order.createdAt || '').slice(0, 10), read = (...question) => String(ask(...question) ?? '').trim();
      const partner = read('Bayi / yer adı:', order.dealerName || order.customer || '', 'partner');
      const date = read('Teslim tarihi (YYYY-AA-GG):', savedDate, 'date');
      if (!partner || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { showToast('Bayi adı veya tarih geçersiz.'); return; }
      const lines = [];
      for (const [i, line] of orderLinesOf(order).entries()) {
        const row = dealerSaleLine(line, order);
        const pkg = row.choices.length > 1
          ? row.choices[Number(read('Ambalajı seçin:\n' + row.choices.map((name, n) => (n + 1) + '. ' + name).join('\n'), String(Math.max(0, row.choices.indexOf(row.pkg)) + 1), 'pkg' + i)) - 1] : row.pkg;
        if (pkg === undefined) { showToast('Geçersiz ambalaj seçimi.'); return; }
        const capacity = row.capacity(pkg);
        let qty = row.qty;
        if (capacity > 0) {
          const before = pkg === row.pkg ? Math.ceil(row.qty / capacity - 0.0000001) : 0;
          const count = parseDecimal(read('Ambalaj adedi:', String(before || 1), 'count' + i));
          if (!Number.isInteger(count) || count < 1) { showToast('Ambalaj adedi en az 1 olmalı.'); return; }
          if (count !== before) qty = Number((count * capacity).toFixed(3));
        } else qty = parseDecimal(read('Miktar (' + row.unit + '):', String(row.qty), 'qty' + i));
        const unitPrice = parseDecimal(read('Birim fiyat (₺):', String(row.unitPrice), 'price' + i));
        if (!(qty > 0) || !(unitPrice > 0) || !Number.isFinite(qty * unitPrice)) { showToast('Miktar ve birim fiyat sıfırdan büyük olmalı.'); return; }
        lines.push({ pkg, qty, unitPrice, changed: pkg !== row.pkg || qty !== row.qty || unitPrice !== row.unitPrice });
      }
      const term = read('Ödeme anlaşması: 1 = Peşin, 2 = Vadeli', order.paymentTerm === 'Vadeli' ? '2' : '1', 'term');
      const dueDate = term === '2' ? read('Vade tarihi (YYYY-AA-GG):', order.dueDate || '', 'due') : '';
      if (!['1', '2'].includes(term) || (term === '2' && !dueDate)) { showToast('Vade tarihi girin.'); return; }
      const payment = { 1: 'Ödenmedi', 2: 'Ödendi', 3: 'Kısmen Ödendi' }[read('Ödeme durumu: 1 = Ödenmedi, 2 = Ödendi, 3 = Tutarı yaz', { 'Ödendi': '2', 'Kısmen Ödendi': '3' }[order.payment] || '1', 'payment')];
      if (!payment) { showToast('Ödeme durumunu seçin.'); return; }
      const paid = payment === 'Kısmen Ödendi' ? parseDecimal(read('Alınan toplam (₺):', String(getOrderCollected(order)), 'paid')) : 0;
      if (editingOrderId) { showToast('Bir sipariş düzenleniyor. Önce onu kaydedin veya "Vazgeç" deyin.'); return; }
      if (!loadOrderIntoForm(order)) return;
      let buyer = customerRecordOf(partner);
      if (!buyer) { buyer = { id: 'c_' + Date.now(), name: partner, note: 'Bayi' }; state.customers = [...(state.customers || []), buyer]; dealerSaleNewBuyerId = buyer.id; }
      renderCustomerSelect(buyer.name);
      document.getElementById('orderCustomer').value = buyer.name;
      if (date !== savedDate) { document.getElementById('orderDate').value = date; document.getElementById('orderDeliveryDate').value = date; }
      document.getElementById('orderPayment').value = payment;
      document.getElementById('orderCollectedAmount').value = String(paid);
      syncOrderPaymentForm();
      draftOrderLines = draftOrderLines.map((line, i) => {
        const { changed, ...next } = lines[i];
        if (!changed) return line;
        const listPrice = getOrderListUnitPrice(line.product, next.pkg, next.qty) || next.unitPrice;
        return { ...line, ...next, listUnitPriceSnapshot: listPrice, discountPct: listPrice > 0 ? Math.max(0, (listPrice - next.unitPrice) / listPrice * 100) : 0 };
      });
      dealerDirectSaleMeta = { dealerSale: true, dealerName: buyer.name, paymentTerm: term === '2' ? 'Vadeli' : 'Peşin', dueDate };
      renderDraftOrderLines();
      document.getElementById('toast').textContent = '';
      document.getElementById('orderForm').requestSubmit();
      const saved = !dealerDirectSaleMeta;
      if (!saved) setOrderEditMode(null);
      settleDealerSale(DEALER_EDIT_FAILED);
      return saved;
    }
    function consignmentEditPackages(c, definition) {
      const definitions = productPackageDefinitions(definition.id);
      const choices = definitions.map(item => item.name);
      if (c.package && !choices.includes(c.package)) choices.unshift(c.package);
      if (choices.length && !choices.includes('Ambalajsız')) choices.push('Ambalajsız');
      const selectable = choices.length > 1 && (definitions.some(item => item.isPackaging !== false) || Boolean(c.package));
      return { choices, selectable };
    }
    function editConsignment(c) {
      const definition = productCatalogEntry(c.productId || c.product, { includeArchived: true });
      if (!definition) { showToast('Konsinye ürün tanımı bulunamadı; kayıt değiştirilemedi.'); return; }
      const unit = consignmentSaleUnit(c), { choices, selectable } = consignmentEditPackages(c, definition), money = HasatLogic.consignmentMoney(c);
      const packed = values => {
        const name = selectable ? choices[Number(values.package) - 1] : (c.package || '');
        const pkg = (definition.packages || []).find(item => item.name === name);
        return !!name && name !== 'Ambalajsız' && !isAutoBag(definition, name) && !(pkg && pkg.isPackaging === false) && ((pkg && Number(pkg.capacity) > 0) || Number(CONS_PACKAGE_CAPACITY[name]) > 0);
      };
      const pick = (labels, current) => ({ type: 'select', value: Math.max(0, labels.indexOf(current)) + 1, options: () => labels.map((label, i) => ({ value: i + 1, label })) });
      editWithDialog({
        title: 'Konsinye kaydını düzelt',
        intro: c.product + '. Verilen miktar değişirse aradaki fark stoktan düşülür veya stoğa geri alınır.',
        submitLabel: 'Düzeltmeyi uygula',
        fields: [
          { key: 'partner', label: 'Bayi / yer adı', value: c.partner || '' },
          { key: 'date', label: 'Teslim tarihi', type: 'date', value: c.date || '' },
          ...(selectable ? [{ key: 'package', label: 'Ambalaj', ...pick(choices, c.package || 'Ambalajsız') }] : []),
          { key: 'count', label: 'Ambalaj adedi', type: 'number', min: 1, step: () => 1, value: Number(c.packageCount) || 1, visible: packed },
          { key: 'qty', label: 'Verilen miktar (' + unit + ')', type: 'number', value: Number(c.sentQty) || 0, visible: values => !packed(values) },
          { key: 'sold', label: 'Bugüne kadar satılan (' + unit + ')', type: 'number', value: Number(c.soldQty) || 0 },
          { key: 'price', label: 'Birim fiyat (₺/' + unit + ')', type: 'number', value: Number(c.unitPrice) || 0 },
          { key: 'term', label: 'Ödeme anlaşması', ...pick(['Peşin', 'Vadeli'], c.paymentTerm) },
          { key: 'due', label: 'Vade tarihi', type: 'date', value: c.dueDate || '', visible: values => values.term === '2' },
          { key: 'payment', label: 'Bayiden alınan ödeme', ...pick(['Ödenmedi', 'Ödendi', 'Kısmen Ödendi'], money.status), options: () => ['Alınmadı', 'Ödendi', 'Tutarı yazacağım'].map((label, i) => ({ value: i + 1, label })) },
          { key: 'paid', label: 'Alınan toplam (₺)', type: 'number', value: money.paid, visible: values => values.payment === '3' },
          { key: 'counted', label: 'Bayi satışı ciroya katılsın mı?', type: 'select', value: HasatLogic.countsAsSale(c) ? 1 : 2,
            options: () => [{ value: 1, label: 'Evet' }, { value: 2, label: 'Hayır, sipariş olarak da girdim' }] }
        ]
      }, ask => applyConsignmentEdit(c, ask));
    }
    // Reddedilen işlem veya eşitleme durumu yeniler; açık kalan pencere kaydın güncel hâline yazmalıdır.
    function currentConsignment(c) {
      const current = (state.consignments || []).find(x => x.id === c.id);
      if (!current) showToast('Bu konsinye kaydı artık yok; değişiklik uygulanmadı.');
      return current;
    }
    function applyConsignmentEdit(source, ask) {
      const c = currentConsignment(source);
      if (!c) return;
      const previousState = structuredClone(state);
      const partner = ask('Bayi / yer adı:', c.partner || '', 'partner');
      if (partner === null) return;
      const date = ask('Konsinye tarihi (YYYY-AA-GG):', c.date || '', 'date');
      if (date === null) return;
      const definition = productCatalogEntry(c.productId || c.product, { includeArchived: true });
      if (!definition) { showToast('Konsinye ürün tanımı bulunamadı; kayıt değiştirilemedi.'); return; }
      const unit = consignmentSaleUnit(c);
      let packageLabel = c.package || '';
      let packageCount = Number(c.packageCount) || 0;
      let sentQty = Number(c.sentQty) || 0;
      const packageDefinitions = productPackageDefinitions(definition.id);
      const { choices: packageChoices, selectable } = consignmentEditPackages(c, definition);
      if (selectable) {
        const currentIndex = Math.max(0, packageChoices.indexOf(packageLabel || 'Ambalajsız'));
        const selected = ask('Ambalajı seçin:\n' + packageChoices.map((x,i) => (i+1) + '. ' + x).join('\n'), String(currentIndex + 1), 'package');
        if (selected === null) return;
        const choiceIndex = Number(selected) - 1;
        if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= packageChoices.length) {
          showToast('Geçersiz ambalaj seçimi.'); return;
        }
        packageLabel = packageChoices[choiceIndex];
      }
      const packageDefinition = packageDefinitions.find(item => item.name === packageLabel) ||
        (definition.packages || []).find(item => item && item.name === packageLabel) || null;
      const isUnpackaged = !packageLabel || packageLabel === 'Ambalajsız' ||
        (packageDefinition && packageDefinition.isPackaging === false);
      const isReturnablePackage = !!(packageDefinition && packageDefinition.returnable) ||
        HasatLogic.isReturnableContainer(packageLabel);
      if (isReturnablePackage) {
        showToast('İade edilebilir ambalajlı konsinye henüz fiziksel varlık takibine bağlı değil. Kayıt düzenlenmedi.');
        return;
      }
      const packageCapacity = !isUnpackaged && packageDefinition && Number(packageDefinition.capacity) > 0
        ? HasatProductCatalog.convertQuantityUnit(
          Number(packageDefinition.capacity), packageDefinition.unit || unit, unit
        )
        : (!isUnpackaged ? Number(CONS_PACKAGE_CAPACITY[packageLabel]) || 0 : 0);
      const autoBag = isAutoBag(definition, packageLabel);
      if (isUnpackaged || autoBag || !packageCapacity) {
        const qtyInput = ask('Miktar (' + unit + '):', String(sentQty), 'qty');
        if (qtyInput === null) return;
        sentQty = parseDecimal(qtyInput);
        packageCount = 0;
        if (isUnpackaged) packageLabel = packageLabel || 'Ambalajsız';
        if (!Number.isFinite(sentQty) || sentQty <= 0) { showToast('Miktar sıfırdan büyük olmalı.'); return; }
        if (autoBag) packageCount = autoBagCount(definition, sentQty);
      } else {
        const countInput = ask('Ambalaj adedi:', String(packageCount || 1), 'count');
        if (countInput === null) return;
        packageCount = parseDecimal(countInput);
        if (!Number.isInteger(packageCount) || packageCount < 1) { showToast('Ambalaj adedi en az 1 olmalı.'); return; }
        sentQty = Number((packageCount * packageCapacity).toFixed(3));
      }
      const soldInput = ask('Bayinin bugüne kadar sattığı toplam miktar (' + unit + '):', String(Number(c.soldQty) || 0), 'sold');
      if (soldInput === null) return;
      const soldQty = parseDecimal(soldInput);
      if (!Number.isFinite(soldQty) || soldQty < 0 || sentQty + 0.000001 < soldQty + (Number(c.returnedQty)||0)) {
        showToast('Satılan + iade edilen miktar, verilen miktarı aşamaz.'); return;
      }
      const priceInput = ask('Birim fiyat (₺):', String(c.unitPrice || 0), 'price');
      if (priceInput === null) return;
      const unitPrice = parseDecimal(priceInput);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) { showToast('Birim fiyat sıfırdan büyük olmalı.'); return; }
      const termInput = ask('Ödeme anlaşması: 1 = Peşin, 2 = Vadeli', c.paymentTerm === 'Vadeli' ? '2' : '1', 'term');
      if (termInput === null) return;
      if (!['1','2'].includes(termInput.trim())) { showToast('Ödeme anlaşması için 1 veya 2 girin.'); return; }
      const dueInput = termInput.trim() === '2' ? ask('Vade tarihi (YYYY-AA-GG):', c.dueDate || '', 'due') : '';
      if (termInput.trim() === '2' && !dueInput) { showToast('Vade tarihi girin.'); return; }
      const moneyBefore = HasatLogic.consignmentMoney(c);
      const paymentInput = ask('Ödeme durumu: 1 = Ödenmedi, 2 = Ödendi, 3 = Tutarı yaz', { 'Ödendi': '2', 'Kısmen Ödendi': '3' }[moneyBefore.status] || '1', 'payment');
      if (paymentInput === null) return;
      if (!['1','2','3'].includes(paymentInput.trim())) { showToast('Ödeme durumu için 1, 2 veya 3 girin.'); return; }
      const netTotal = Number((Math.max(0, sentQty - (Number(c.returnedQty) || 0)) * unitPrice).toFixed(2));
      const paidInput = paymentInput.trim() === '3' ? parseDecimal(ask('Alınan toplam (₺):', String(moneyBefore.paid), 'paid')) : 0;
      if (!Number.isFinite(paidInput) || paidInput < 0 || (paidInput > netTotal + 0.005 && paidInput > moneyBefore.paid + 0.005)) {
        showToast('Alınan ödeme, bayideki ürünün toplam bedelini (' + fmtTRY(netTotal) + ') aşamaz.'); return;
      }
      const countedInput = String(ask('Bayi satışı ciroya katılsın mı? 1 = Evet, 2 = Hayır', HasatLogic.countsAsSale(c) ? '1' : '2', 'counted') || '').trim();
      const saleFactorSnapshot = Number(c.saleToStockFactorSnapshot) > 0
        ? Number(c.saleToStockFactorSnapshot)
        : (definition.id === 'prd_oil' && !c.productId
          ? Number(state.oilKgPerLiter) || Number(definition.saleToStockFactor) || 1
          : Number(definition.saleToStockFactor) || 1);
      const conversionRecord = {
        ...c, productId: c.productId || definition.id,
        saleUnitSnapshot: c.saleUnitSnapshot || unit,
        saleToStockFactorSnapshot: saleFactorSnapshot
      };
      const oldStockQty = c.stockQty !== null && c.stockQty !== undefined && c.stockQty !== '' &&
        Number.isFinite(Number(c.stockQty))
        ? Number(c.stockQty) : consignmentStockQuantity(conversionRecord, Number(c.sentQty) || 0);
      const newStockQty = consignmentStockQuantity(conversionRecord, sentQty);
      const soldAndReturned = Number((Math.max(0, Number(c.soldQty)||0) + Math.max(0, Number(c.returnedQty)||0)).toFixed(3));
      if (sentQty + 0.000001 < soldAndReturned) {
        showToast('Verilen miktar, satılmış ve iade edilmiş miktarın altına düşemez.'); return;
      }
      const oldRemainingQty = Math.max(0, (Number(c.sentQty)||0) - soldAndReturned);
      const newRemainingQty = Math.max(0, sentQty - soldAndReturned);
      const oldRemainingStockQty = consignmentStockQuantity(conversionRecord, oldRemainingQty);
      const newRemainingStockQty = consignmentStockQuantity(conversionRecord, newRemainingQty);
      const delta = Number((newRemainingStockQty - oldRemainingStockQty).toFixed(6));
      if (c.stockMovementsComplete === true) {
        const outstandingMovements = getConsignmentOutstandingMovements(c);
        const outstandingTotal = Array.isArray(outstandingMovements)
          ? outstandingMovements.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;
        if (!outstandingMovements || Math.abs(outstandingTotal - oldRemainingStockQty) > 0.002) {
          showToast('Konsinye stok hareketleri satılmamış/iade edilmemiş miktarla uyuşmuyor. Veri güvenliği için düzeltme durduruldu.'); return;
        }
        if (delta > 0) {
          const addedMovements = [];
          if (!applyFifoStockDelta(c.productId || definition.id || c.product, delta, -1, addedMovements)) {
            showToast('Miktar artırılamadı; yeterli stok bulunmuyor.'); return;
          }
          c.stockMovements = [...c.stockMovements, ...addedMovements];
        } else if (delta < 0) {
          const restoreQty = Number(Math.abs(delta).toFixed(3));
          const split = HasatLogic.splitStockMovements(outstandingMovements, restoreQty, true);
          const retainedLedger = split && HasatLogic.subtractStockMovements(c.stockMovements, split.taken);
          if (!split || !split.taken.length || !retainedLedger ||
              !restoreOrderStockMovements(split.taken)) {
            state = previousState; showToast('Parti dağılımı güvenle düzeltilemedi; işlem geri alındı.'); return;
          }
          c.stockMovements = retainedLedger;
        }
      } else {
        // Legacy rows have no reliable source-batch ledger. Adjust only the
        // still-outstanding quantity; do not fabricate historical batch links.
        if (delta > 0 && !applyFifoStockDelta(c.productId || definition.id || c.product, delta, -1)) {
          showToast('Miktar artırılamadı; yeterli stok bulunmuyor.'); return;
        }
        if (delta < 0 && !applyFifoStockDelta(c.productId || definition.id || c.product, Math.abs(delta), 1)) {
          state = previousState; showToast('Stok düzeltmesi yapılamadı.'); return;
        }
      }
      const oldPackage = String(c.package || '');
      const oldPackageStockCount = consignmentPackageStockCount(c);
      const newPackageStockCount = !isUnpackaged && !isReturnablePackage ? packageCount : 0;
      // Bayiden geri alınmış ambalaj zaten stoktadır; ne ikinci kez eklenir ne de yeniden düşülür.
      const oldReturnedPackages = Math.min(oldPackageStockCount, Math.max(0, Number(c.returnedPackageCount) || 0));
      const newReturnedPackages = oldPackage === packageLabel ? Math.min(oldReturnedPackages, newPackageStockCount)
        : (newPackageStockCount > 0 ? Math.floor((Number(c.returnedQty) || 0) * newPackageStockCount / sentQty + 0.0000001) : 0);
      const deltaCount = (newPackageStockCount - newReturnedPackages) - (oldPackage === packageLabel ? oldPackageStockCount - oldReturnedPackages : 0);
      if (deltaCount > 0 && (Number(state.pkgStock[packageLabel]) || 0) < deltaCount) {
        const available = Number(previousState.pkgStock?.[packageLabel]) || 0;
        state = previousState; showToast(packageLabel + ' stoğu yetersiz: ' + fmtNum(deltaCount) + ' adet gerekiyor, stokta ' + fmtNum(available) + ' var. Önce Ambalaj bölümünden alımını girin; düzeltme uygulanmadı.'); return;
      }
      if (oldPackage !== packageLabel && oldPackageStockCount - oldReturnedPackages > 0) {
        state.pkgStock[oldPackage] = (Number(state.pkgStock[oldPackage]) || 0) + oldPackageStockCount - oldReturnedPackages;
      }
      const packageUnitCost = Number((state.pkgCosts || {})[packageLabel]) || 0;
      if (!(newPackageStockCount > 0) || (oldPackage !== packageLabel && !(packageUnitCost > 0))) delete c.packageUnitCostSnapshot;
      else if (packageUnitCost > 0 && (oldPackage !== packageLabel || !(Number(c.packageUnitCostSnapshot) > 0))) c.packageUnitCostSnapshot = packageUnitCost;
      if (deltaCount !== 0 && packageLabel) {
        state.pkgStock[packageLabel] = Math.max(0, (Number(state.pkgStock[packageLabel]) || 0) - deltaCount);
      }
      c.partner = partner.trim();
      c.date = date;
      c.package = packageLabel;
      c.packageCount = packageCount;
      c.packageStockDeducted = newPackageStockCount > 0;
      c.returnedPackageCount = newReturnedPackages;
      c.payments = moneyBefore.payments;
      c.sentQty = sentQty;
      c.stockQty = newStockQty;
      c.productId = c.productId || definition.id;
      c.saleUnitSnapshot = conversionRecord.saleUnitSnapshot;
      c.saleToStockFactorSnapshot = conversionRecord.saleToStockFactorSnapshot;
      c.stockUnitSnapshot = c.stockUnitSnapshot || definition.stockUnit;
      c.qtyUnit = unit;
      c.unitPrice = unitPrice;
      c.total = Number((sentQty * unitPrice).toFixed(2));
      HasatLogic.setConsignmentSold(c, soldQty);
      const moneyAfter = HasatLogic.consignmentMoney(c);
      // "Ödendi" değiştirilmediyse ödenen miktar korunur: fiyat düzeltmesi tutarı izler, yeni satış ödenmiş sayılmaz.
      HasatLogic.setConsignmentPaid(c, paymentInput.trim() === '1' ? 0 : paymentInput.trim() === '3' ? paidInput
        : moneyBefore.status !== 'Ödendi' ? Math.max(soldQty > 0 ? moneyAfter.soldValue : moneyAfter.total, Math.min(moneyBefore.paid, moneyAfter.total))
          : moneyBefore.paid + 0.005 >= moneyBefore.total ? moneyAfter.total
            : Math.min(moneyAfter.total, moneyBefore.price > 0 ? moneyBefore.paid * moneyAfter.price / moneyBefore.price : moneyBefore.paid));
      if (countedInput === '2') c.countInSales = false;
      else if (countedInput === '1') { if (c.historicalRecovered === true) c.countInSales = true; else delete c.countInSales; }
      c.paymentTerm = termInput.trim() === '2' ? 'Vadeli' : 'Peşin';
      c.dueDate = c.paymentTerm === 'Vadeli' ? dueInput : '';
      if (!c.partner || !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) {
        state = previousState; showToast('Bayi adı veya tarih geçersiz.'); return;
      }
      if (!saveState()) { state = previousState; refreshDealerViews(); return; }
      refreshDealerViews();
      showToast('Konsinye kaydı düzeltildi; stok farkı otomatik işlendi.');
      return true;
    }
    document.getElementById('consList').addEventListener('click', e => {
      const directPaidId = e.target.closest('[data-dealer-direct-paid]')?.dataset.dealerDirectPaid;
      if (directPaidId) {
        const item = (state.orders || []).find(x => x.id === directPaidId && x.dealerSale);
        if (!item) return;
        const previousState = structuredClone(state);
        HasatLogic.setOrderCollected(item, Number(item.saleTotal) || 0);
        item.paidAt = HasatLogic.toLocalDateKey(new Date());
        if (!saveState()) { state = previousState; renderAll(); renderOrders(); renderConsignments(); return; }
        renderAll(); renderOrders(); renderConsignments(); renderRemindersUI();
        showToast('Bayi net satış ödemesi alındı olarak kaydedildi.');
        return;
      }
      const directEditId = e.target.closest('[data-dealer-direct-edit]')?.dataset.dealerDirectEdit;
      if (directEditId) { editDealerSale(directEditId); return; }
      const directDeleteId = e.target.closest('[data-dealer-direct-delete]')?.dataset.dealerDirectDelete;
      if (directDeleteId) {
        if (editingOrderId === directDeleteId) { showToast('Bu kayıt şu an düzenleniyor. Önce düzenlemeyi bitirin.'); return; }
        deleteOrder(directDeleteId);
        return;
      }
      const paidId = e.target.closest('[data-cons-paid]')?.dataset.consPaid;
      if (paidId) {
        collectConsignment(paidId);
        return;
      }
      const soldId = e.target.closest('[data-cons-sold]')?.dataset.consSold;
      if (soldId) {
        const c = (state.consignments || []).find(x => x.id === soldId);
        if (!c) return;
        const unit = consignmentSaleUnit(c);
        const limit = Math.max(0, (Number(c.sentQty) || 0) - (Number(c.returnedQty) || 0));
        editWithDialog({
          title: 'Satılan miktarı gir', intro: c.partner + ' · ' + c.product + '. Bugüne kadarki toplam satışı yazın; en çok ' + fmtNum(limit, 3) + ' ' + unit + '. Yeni satılan bölüm, yazdığınız tarihte ciroya girer.',
          fields: [{ key: 'sold', label: 'Toplam satılan (' + unit + ')', type: 'number', value: Number(c.soldQty) || 0 },
            { key: 'day', label: 'Satış tarihi', type: 'date', value: HasatLogic.toLocalDateKey(new Date()) }]
        }, ask => {
        const c = currentConsignment({ id: soldId });
        if (!c) return;
        const soldInput = ask('Bu konsinye çıkışından bugüne kadar toplam kaç ' + unit + ' satıldı?', String(Number(c.soldQty)||0), 'sold');
        if (soldInput === null) return;
        const soldQty = parseDecimal(soldInput);
        if (!Number.isFinite(soldQty) || soldQty < 0 || soldQty + (Number(c.returnedQty)||0) > (Number(c.sentQty)||0) + 0.000001) {
          showToast('Satılan miktar ile iade edilen miktar, verilen miktarı aşamaz.'); return;
        }
        const day = String(ask('Satış tarihi (YYYY-AA-GG):', HasatLogic.toLocalDateKey(new Date()), 'day') || '');
        const dated = /^\d{4}-\d{2}-\d{2}$/.test(day);
        if (dated && c.date && day < c.date && soldQty > (Number(c.soldQty) || 0)) { showToast('Satış tarihi, ürünün bayiye verildiği tarihten (' + fmtDate(c.date) + ') önce olamaz.'); return; }
        const previousState = structuredClone(state);
        HasatLogic.setConsignmentSold(c, soldQty, dated ? day : '');
        if (!saveState()) { state = previousState; refreshDealerViews(); return; }
        refreshDealerViews();
        showToast('Bayi satışı kaydedildi; ciro ve alacak güncellendi.');
          return true;
        });
        return;
      }
      const deleteId = e.target.closest('[data-cons-delete]')?.dataset.consDelete;
      if (deleteId) {
        const c = (state.consignments || []).find(x => x.id === deleteId);
        if (!c) return;
        if (consignmentPackageIsReturnable(c)) {
          showToast('İade edilebilir ambalaj için konsinye kayıt silme işlemi desteklenmiyor; fiziksel varlık takibi korunuyor.');
          return;
        }
        const remaining = Math.max(0, (Number(c.sentQty)||0) - (Number(c.soldQty)||0) - (Number(c.returnedQty)||0));
        const unit = consignmentSaleUnit(c);
        const sold = Number(c.soldQty) || 0;
        // Satış bildirilmiş kayıtta silme iki farklı şey demektir; satış ciroda olduğu için kullanıcı seçer.
        if (sold > 0) { deleteSoldConsignment(c, sold, remaining, unit); return; }
        if (!confirm('Bu konsinye kaydı silinecek. Bayideki ' + fmtNum(remaining, 3) + ' ' + unit + ' ürün ve ambalajları stoğa geri alınacak. Devam edilsin mi?')) return;
        const previousState = structuredClone(state);
        const stockQty = consignmentStockQuantity(c, remaining);
        if (remaining > 0.000001 && !restoreConsignmentStock(c, stockQty)) {
          state = previousState; showToast('Konsinye stoğu geldiği partilere güvenle iade edilemedi; kayıt silinmedi.'); return;
        }
        const unusedPackages = consignmentUnusedPackageCount(c);
        if (unusedPackages > 0) {
          state.pkgStock[c.package] = (Number(state.pkgStock[c.package]) || 0) + unusedPackages;
        }
        state.consignments = (state.consignments || []).filter(x => x.id !== deleteId);
        if (!saveState()) { state = previousState; refreshDealerViews(); return; }
        refreshDealerViews();
        showToast('Konsinye kaydı silindi; ürün ve ambalaj stoğa geri alındı.');
        return;
      }
      const editId = e.target.closest('[data-cons-edit]')?.dataset.consEdit;
      if (editId) {
        const c = (state.consignments || []).find(x => x.id === editId);
        if (!c) return;
        if (consignmentPackageIsReturnable(c)) {
          showToast('İade edilebilir ambalajın fiziksel varlık takibi bu konsinye kaydıyla bağlı değil. Güvenlik için düzenleme durduruldu.');
          return;
        }
        editConsignment(c);
        return;
      }
      const countId = e.target.closest('[data-cons-count]')?.dataset.consCount;
      if (countId) {
        const c = (state.consignments || []).find(x => x.id === countId);
        if (!c) return;
        const previousState = structuredClone(state);
        c.countInSales = !HasatLogic.countsAsSale(c);
        if (!saveState()) { state = previousState; refreshDealerViews(); return; }
        refreshDealerViews();
        showToast(c.countInSales ? 'Bu bayi satışı ciroya katıldı.' : 'Bu bayi satışı cirodan çıkarıldı.');
        return;
      }
      const retId = e.target.closest('[data-cons-return]')?.dataset.consReturn;
      const c = retId && (state.consignments || []).find(x => x.id === retId);
      if (c) returnConsignmentRemainder(c);
    });
    function returnConsignmentRemainder(c) {
      const previousState = structuredClone(state);
      if (consignmentPackageIsReturnable(c)) {
        showToast('İade edilebilir ambalaj için fiziksel varlık takibi tamamlanmadan konsinye iadesi yapılamaz.');
        return false;
      }
      const remaining = Math.max(0, (Number(c.sentQty)||0) - (Number(c.soldQty)||0) - (Number(c.returnedQty)||0));
      if (remaining <= 0) { showToast('İade alınacak kalan ürün yok.'); return false; }
      const stockQty = consignmentStockQuantity(c, remaining);
      const returnPackages = consignmentUnusedPackageCount(c);
      if (c.stockMovementsComplete === true) {
        const outstandingMovements = getConsignmentOutstandingMovements(c);
        const outstandingTotal = Array.isArray(outstandingMovements)
          ? outstandingMovements.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;
        if (!outstandingMovements || Math.abs(outstandingTotal - stockQty) > 0.002 ||
            !restoreOrderStockMovements(outstandingMovements)) {
          showToast('İade stoğu geldiği partilere güvenle aktarılamadı.'); return false;
        }
        c.returnedStockMovements = [...(Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : []),
          ...outstandingMovements.map(movement => ({ ...movement }))];
      } else if (!restoreConsignmentStock(c, stockQty)) {
        showToast('İade stoğu güvenle aktarılamadı.'); return false;
      }
      if (c.package && returnPackages > 0) {
        state.pkgStock[c.package] = (Number(state.pkgStock[c.package]) || 0) + returnPackages;
        c.returnedPackageCount = (Number(c.returnedPackageCount)||0) + returnPackages;
      }
      c.returnedQty = (Number(c.returnedQty)||0) + remaining;
      if (Array.isArray(c.payments)) c.payment = HasatLogic.consignmentMoney(c).status;
      if (!saveState()) { state = previousState; refreshDealerViews(); return false; }
      refreshDealerViews();
      showToast('Kalan konsinye ürün stoğa iade edildi.');
      return true;
    }
    function deleteSoldConsignment(c, sold, remaining, unit) {
      const amount = qty => fmtNum(qty, 3) + ' ' + unit, value = fmtTRY(HasatLogic.consignmentMoney(c).soldValue);
      const removeAll = () => {
        const previousState = structuredClone(state), all = Math.max(0, (Number(c.sentQty) || 0) - (Number(c.returnedQty) || 0));
        const movements = c.stockMovementsComplete === true
          ? HasatLogic.subtractStockMovements(c.stockMovements, Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : []) : null;
        if (c.stockMovementsComplete === true ? !(movements && restoreOrderStockMovements(movements)) : !restoreConsignmentStock(c, consignmentStockQuantity(c, all))) {
          state = previousState; showToast('Ürün, çıktığı stok partilerine güvenle geri alınamadı; kayıt silinmedi.'); return false;
        }
        const packages = Math.max(0, consignmentPackageStockCount(c) - (Number(c.returnedPackageCount) || 0));
        if (packages > 0) state.pkgStock[c.package] = (Number(state.pkgStock[c.package]) || 0) + packages;
        state.consignments = state.consignments.filter(x => x.id !== c.id);
        if (!saveState()) { state = previousState; refreshDealerViews(); return false; }
        refreshDealerViews();
        showToast('Konsinye kaydı silindi; ürünün tamamı stoğa geri alındı ve satış cirodan çıktı.');
        return true;
      };
      if (remaining <= 0.000001) {
        if (confirm(c.partner + ' · ' + amount(sold) + ' satış (' + value + ') cirodan çıkacak, ürün stoğa geri alınacak ve kayıt silinecek. Satış gerçekse kaydı silmeyin. Devam edilsin mi?')) removeAll();
        return;
      }
      const choices = ['Satış doğru, yalnız kalanı geri al', 'Kayıt yanlış, hepsini geri al'];
      editWithDialog({
        title: 'Konsinye kaydını kapat veya sil', intro: c.partner + ' · ' + c.product + '. Bu kayıtta ' + amount(sold) + ' satış (' + value + ') bildirilmiş. Satış doğruysa ciroda kalır, bayideki ' + amount(remaining) + ' stoğa döner. Kayıt yanlışsa ürünün tamamı stoğa döner, satış cirodan çıkar ve kayıt silinir.', submitLabel: 'Uygula',
        fields: [{ key: 'choice', label: 'Ne yapılsın?', type: 'select', value: 1, wide: true, options: () => choices.map((label, index) => ({ value: index + 1, label })) }]
      }, ask => {
        const choice = String(ask('1 = ' + choices[0] + '\n2 = ' + choices[1], '1', 'choice') || '').trim();
        return choice === '1' ? returnConsignmentRemainder(c) : choice === '2' ? removeAll() : false;
      });
    }

    document.getElementById('consDate').value = HasatLogic.toLocalDateKey(new Date());
    syncConsignmentPaymentFields();
    syncConsignmentForm();

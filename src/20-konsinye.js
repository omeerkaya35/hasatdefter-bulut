    // Konsinye ve bayi satışları.

    function consignmentSaleUnit(c) { return HasatLedger.consignmentSaleUnit(state, c); }
    function consignmentPackageIsReturnable(c) { return HasatLedger.consignmentPackageIsReturnable(state, c); }
    function consignmentPackageStockCount(c) { return HasatLedger.consignmentPackageStockCount(state, c); }
    function consignmentAmountDue(c) { return HasatLedger.consignmentAmountDue(c); }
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
    function collectConsignment(id) { return commitResult(HasatLedger.collectConsignment(state, id)); }
    function collectDealerSale(id) { return commitResult(HasatLedger.collectDealerSale(state, id, HasatLogic.toLocalDateKey(new Date()))); }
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
      const value = id => document.getElementById(id).value, now = new Date();
      const input = { partner: value('consPartner'), product: value('consProduct'), package: value('consPackage'), packageCount: value('consPackageCount'), qty: value('consQty'),
        unitPrice: value('consUnitPrice'), payment: value('consPayment'), paymentTerm: value('consPaymentTerm'), dueDate: value('consDueDate'), date: value('consDate') || HasatLogic.toLocalDateKey(now), now };
      if (value('consSaleMode') === 'direct') {
        // Birleştirme, formda açık duran siparişi değiştirebilir; önce düzenleme bitmelidir.
        if (editingOrderId) { showToast('Bir sipariş düzenleniyor. Önce onu kaydedin veya "Vazgeç" deyin; bayi satışı kaydedilmedi.'); return; }
        submitOrder(mergeAnswer => HasatLedger.sellToDealer(state, { ...input, mergeAnswer }), () => renderCustomerSelect(value('orderCustomer')),
          () => showToast('Bayi satışı kaydedilmedi; stok değişmedi.'));
        return;
      }
      commitResult(HasatLedger.sendConsignment(state, input), () => {
        e.target.reset();
        document.getElementById('consDate').value = HasatLogic.toLocalDateKey(now);
        document.getElementById('consPackageCount').value = '1';
        syncConsignmentPaymentFields();
        syncConsignmentForm();
      });
    });
    function editDealerSale(id) {
      const order = (state.orders || []).find(x => x.id === id && x.dealerSale);
      if (!order) return;
      if (editingOrderId) { showToast('Bir sipariş düzenleniyor. Önce onu kaydedin veya "Vazgeç" deyin.'); return; }
      const rows = orderLinesOf(order).map(line => HasatLedger.dealerSaleLine(state, line, order)), many = rows.length > 1, paid = getOrderCollected(order);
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
      if (editingOrderId) { showToast('Bir sipariş düzenleniyor. Önce onu kaydedin veya "Vazgeç" deyin.'); return false; }
      return submitOrder(() => HasatLedger.correctDealerSale(state, id, (key, fallback) => ask(key, fallback, key), new Date()), () => renderCustomerSelect(document.getElementById('orderCustomer').value));
    }
    function editConsignment(id) {
      const c = (state.consignments || []).find(item => item.id === id);
      if (!c) return;
      if (consignmentPackageIsReturnable(c)) { showToast('İade edilebilir ambalajın fiziksel varlık takibi bu konsinye kaydıyla bağlı değil. Güvenlik için düzenleme durduruldu.'); return; }
      const definition = productCatalogEntry(c.productId || c.product, { includeArchived: true });
      if (!definition) { showToast('Konsinye ürün tanımı bulunamadı; kayıt değiştirilemedi.'); return; }
      const unit = consignmentSaleUnit(c), { choices, selectable } = HasatLedger.consignmentEditPackages(state, c, definition), money = HasatLogic.consignmentMoney(c);
      const packed = values => {
        const name = selectable ? choices[Number(values.package) - 1] : (c.package || '');
        const pkg = (definition.packages || []).find(item => item.name === name);
        return !!name && name !== 'Ambalajsız' && !isAutoBag(definition, name) && !(pkg && pkg.isPackaging === false) && ((pkg && Number(pkg.capacity) > 0) || HasatLogic.knownPackageCapacity(name) > 0);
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
      }, ask => commitResult(HasatLedger.correctConsignment(state, c.id, (key, fallback) => ask(key, fallback, key))));
    }
    document.getElementById('consList').addEventListener('click', e => {
      const data = e.target.closest('button')?.dataset;
      if (!data) return;
      if (data.dealerDirectPaid) collectDealerSale(data.dealerDirectPaid);
      else if (data.dealerDirectEdit) editDealerSale(data.dealerDirectEdit);
      else if (data.dealerDirectDelete) {
        if (editingOrderId === data.dealerDirectDelete) showToast('Bu kayıt şu an düzenleniyor. Önce düzenlemeyi bitirin.');
        else deleteOrder(data.dealerDirectDelete);
      } else if (data.consPaid) collectConsignment(data.consPaid);
      else if (data.consSold) reportConsignmentSale(data.consSold);
      else if (data.consDelete) deleteConsignment(data.consDelete);
      else if (data.consEdit) editConsignment(data.consEdit);
      else if (data.consCount) commitResult(HasatLedger.toggleConsignmentCount(state, data.consCount));
      else if (data.consReturn) commitResult(HasatLedger.returnConsignment(state, data.consReturn));
    });
    function reportConsignmentSale(id) {
      const c = (state.consignments || []).find(item => item.id === id);
      if (!c) return;
      const unit = consignmentSaleUnit(c), limit = Math.max(0, (Number(c.sentQty) || 0) - (Number(c.returnedQty) || 0)), today = HasatLogic.toLocalDateKey(new Date());
      editWithDialog({
        title: 'Satılan miktarı gir', intro: c.partner + ' · ' + c.product + '. Bugüne kadarki toplam satışı yazın; en çok ' + fmtNum(limit, 3) + ' ' + unit + '. Yeni satılan bölüm, yazdığınız tarihte ciroya girer.',
        fields: [{ key: 'sold', label: 'Toplam satılan (' + unit + ')', type: 'number', value: Number(c.soldQty) || 0 }, { key: 'day', label: 'Satış tarihi', type: 'date', value: today }]
      }, ask => {
        const sold = ask('Bu konsinye çıkışından bugüne kadar toplam kaç ' + unit + ' satıldı?', String(Number(c.soldQty) || 0), 'sold');
        return sold !== null && commitResult(HasatLedger.reportConsignmentSale(state, id, { sold, day: String(ask('Satış tarihi (YYYY-AA-GG):', today, 'day') || '') }));
      });
    }
    // Satış bildirilmiş kayıtta silme iki farklı şey demektir; satış ciroda olduğu için kullanıcı seçer.
    function deleteConsignment(id) {
      const c = (state.consignments || []).find(item => item.id === id), result = HasatLedger.deleteConsignment(state, id);
      if (!c) return;
      const unit = consignmentSaleUnit(c), amount = qty => fmtNum(qty, 3) + ' ' + unit, sold = Number(c.soldQty) || 0, value = fmtTRY(HasatLogic.consignmentMoney(c).soldValue);
      const remaining = Math.max(0, (Number(c.sentQty) || 0) - sold - (Number(c.returnedQty) || 0));
      if (sold > 0 && remaining > 0.000001 && !consignmentPackageIsReturnable(c)) {
        const choices = ['Satış doğru, yalnız kalanı geri al', 'Kayıt yanlış, hepsini geri al'];
        editWithDialog({
          title: 'Konsinye kaydını kapat veya sil', intro: c.partner + ' · ' + c.product + '. Bu kayıtta ' + amount(sold) + ' satış (' + value + ') bildirilmiş. Satış doğruysa ciroda kalır, bayideki ' + amount(remaining) + ' stoğa döner. Kayıt yanlışsa ürünün tamamı stoğa döner, satış cirodan çıkar ve kayıt silinir.', submitLabel: 'Uygula',
          fields: [{ key: 'choice', label: 'Ne yapılsın?', type: 'select', value: 1, wide: true, options: () => choices.map((label, index) => ({ value: index + 1, label })) }]
        }, ask => {
          const choice = String(ask('1 = ' + choices[0] + '\n2 = ' + choices[1], '1', 'choice') || '').trim();
          return choice === '1' ? commitResult(HasatLedger.returnConsignment(state, id)) : choice === '2' ? commitResult(HasatLedger.deleteConsignment(state, id)) : false;
        });
        return;
      }
      if (result.ok && !confirm(sold > 0
        ? c.partner + ' · ' + amount(sold) + ' satış (' + value + ') cirodan çıkacak, ürün stoğa geri alınacak ve kayıt silinecek. Satış gerçekse kaydı silmeyin. Devam edilsin mi?'
        : 'Bu konsinye kaydı silinecek. Bayideki ' + amount(remaining) + ' ürün ve ambalajları stoğa geri alınacak. Devam edilsin mi?')) return;
      commitResult(result);
    }

    document.getElementById('consDate').value = HasatLogic.toLocalDateKey(new Date());
    syncConsignmentPaymentFields();
    syncConsignmentForm();

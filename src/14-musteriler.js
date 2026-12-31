    // Müşteriler, gruplar ve hatırlatmalar.

    document.getElementById('addCustomerBtn').addEventListener('click', () => { setModalOpen('customerModal', true); });
    document.getElementById('closeCustomerBtn').addEventListener('click', () => { setModalOpen('customerModal', false); });
    document.getElementById('customerForm').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('newCustomerName').value.trim();
      const note = document.getElementById('newCustomerNote').value.trim();
      if (!name) return;
      // Siparişler müşteriye adıyla bağlıdır; aynı adla ikinci kayıt alacakları birbirine karıştırır.
      const sameName = (state.customers || []).find(customer => String(customer.name || '').trim().toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'));
      if (sameName) { showToast('Bu adla kayıtlı bir müşteri var. Listeden seçin veya ayırt edici bir ad yazın.'); return; }
      const phone = document.getElementById('newCustomerPhone').value.trim(), address = document.getElementById('newCustomerAddress').value.trim();
      if (phone && !HasatLogic.normalizePhone(phone)) { showToast('Telefon numarası tanınmadı. Örnek: 0532 123 45 67'); return; }
      state.customers.push({ id: 'c_' + Date.now(), name, note, ...(phone && { phone }), ...(address && { address }) });
      saveState();
      renderCustomerSelect(name);
      renderAll();
      e.target.reset();
      setModalOpen('customerModal', false);
      showToast('Müşteri kaydedildi.');
    });
    
    
    /* ---------- Müşteriler: kart, hesap özeti, alacak listesi, WhatsApp ---------- */
    const customerView = { selected: '', search: '', debtOnly: false };
    const customerRecordOf = name => (state.customers || []).find(c => HasatLogic.customerKey(c.name) === HasatLogic.customerKey(name));

    // Kayıtlı müşteriler ile yalnız siparişte adı geçenler birlikte listelenir; hiçbir alacak gözden kaçmaz.
    function customerRows() {
      const rows = new Map();
      const add = name => {
        const key = HasatLogic.customerKey(name) || '-';
        if (!rows.has(key)) rows.set(key, { key, name: String(name || '').trim() || 'Müşteri belirtilmemiş', unnamed: key === '-', orders: [] });
        return rows.get(key);
      };
      (state.customers || []).forEach(c => { if (HasatLogic.customerKey(c.name)) add(c.name).record = c; });
      HasatLogic.salesRecords(state).forEach(o => add(o.customer).orders.push(o));
      return [...rows.values()].map(row => ({ ...row, statement: HasatLogic.buildCustomerStatement(row.orders) }));
    }

    const orderProductsText = o => orderLinesOf(o).map(line => {
      const product = line.product || o.product || 'Ürün';
      return product + ' ' + fmtNum(Number(line.qty) || 0, 2) + ' ' + (line.qtyUnit || productSaleUnit(product)) + (line.pkg ? ' (' + line.pkg + ')' : '');
    }).join(' + ');

    // Mesajı uygulama göndermez: WhatsApp metin hazır açılır, gönderme kararı kullanıcınındır.
    function openWhatsApp(name, text) {
      const phone = HasatLogic.normalizePhone(customerRecordOf(name)?.phone);
      window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
      if (!phone) showToast('Bu müşterinin telefonu kayıtlı değil. WhatsApp’ta kişiyi siz seçin.');
    }

    function renderCustomers() {
      const body = document.getElementById('customerTableBody'), detail = document.getElementById('customerDetail');
      if (!body || !detail) return;
      const rows = customerRows(), debtors = rows.filter(row => row.statement.balance > 0);
      const sum = pick => debtors.reduce((total, row) => total + Math.round(pick(row.statement) * 100), 0) / 100;
      document.getElementById('customerKpiReceivable').textContent = fmtTRY(sum(s => s.balance));
      document.getElementById('customerKpiDebtors').textContent = String(debtors.length);
      document.getElementById('customerKpiOld').textContent = fmtTRY(sum(s => s.openOrders.reduce((t, x) => t + (x.days > 30 ? x.remaining : 0), 0)));
      document.getElementById('customerKpiOverdue').textContent = fmtTRY(sum(s => s.overdue));
      document.getElementById('customerDebtFilter').setAttribute('aria-pressed', String(customerView.debtOnly));

      const selected = customerView.selected && rows.find(row => row.key === customerView.selected);
      if (!selected) customerView.selected = '';
      for (const id of ['customerSummary', 'customerListCard']) document.getElementById(id).classList.toggle('hidden', !!selected);
      detail.classList.toggle('hidden', !selected);
      detail.innerHTML = selected ? customerDetailHtml(selected) : '';

      const query = customerView.search.trim().toLocaleLowerCase('tr-TR'), digits = query.replace(/\D/g, '');
      const visible = rows
        .filter(row => (!customerView.debtOnly || row.statement.balance > 0) && (!query ||
          [row.name, row.record?.note, row.record?.address].some(value => String(value || '').toLocaleLowerCase('tr-TR').includes(query)) ||
          (digits.length > 2 && String(row.record?.phone || '').replace(/\D/g, '').includes(digits))))
        .sort((a, b) => b.statement.balance - a.statement.balance || a.name.localeCompare(b.name, 'tr'));
      body.innerHTML = visible.map(({ key, name, record, statement: s }) => `
        <tr>
          <td class="py-3 pr-3"><button type="button" class="customer-name" data-customer-open="${escapeHtml(key)}">${escapeHtml(name)}</button>${record?.phone || record?.note ? `<div class="text-xs text-[#60675e]">${escapeHtml([record.phone, record.note].filter(Boolean).join(' · '))}</div>` : ''}</td>
          <td class="py-3 px-3">${s.lastDate ? escapeHtml(fmtDate(s.lastDate)) : '—'}</td>
          <td class="py-3 px-3 text-right">${fmtTRY(s.sales)}</td>
          <td class="py-3 px-3 text-right font-semibold">${s.balance > 0 ? fmtTRY(s.balance) : '<span class="status-badge is-done">Borcu yok</span>'}</td>
          <td class="py-3 px-3">${s.balance > 0 ? `<span class="status-badge ${s.overdue > 0 || s.oldestDays > 30 ? 'is-due' : 'is-partial'}">${s.overdue > 0 ? 'Vadesi geçti · ' : ''}${s.oldestDays} gün</span>` : '—'}</td>
          <td class="py-3 pl-3 text-right customer-actions"><button type="button" class="row-cta" data-customer-open="${escapeHtml(key)}">Aç</button></td>
        </tr>`).join('') || '<tr><td colspan="6" class="py-6 text-sm text-[#60675e]">Bu aramaya uygun müşteri yok.</td></tr>';
    }

    function customerDetailHtml(row) {
      const s = row.statement, record = row.record || {}, phone = HasatLogic.normalizePhone(record.phone);
      const orders = row.orders.slice().sort((a, b) => String(b.orderDate || b.createdAt || '').localeCompare(String(a.orderDate || a.createdAt || '')));
      const consignment = (state.consignments || []).some(x => HasatLogic.customerKey(x.partner) === row.key);
      const returns = (state.customerReturns || []).filter(x => (HasatLogic.customerKey(x.customer) || '-') === row.key);
      const figure = (label, value, accent) => `<div class="customer-figure${accent ? ' is-accent' : ''}"><span>${label}</span><strong>${value}</strong></div>`;
      return `
        <button type="button" class="customer-back" data-customer-back>← Tüm müşteriler</button>
        <div class="customer-head">
          <div class="min-w-0">
            <h2>${escapeHtml(row.name)}</h2>
            <p class="text-sm text-[#60675e]">${phone ? `<a href="tel:+${phone}">${escapeHtml(record.phone)}</a>` : 'Telefon kayıtlı değil'}${record.note ? ' · ' + escapeHtml(record.note) : ''}</p>
            ${record.address ? `<p class="text-sm text-[#60675e]">${escapeHtml(record.address)}</p>` : ''}
          </div>
          <div class="customer-buttons">
            ${!row.unnamed ? `<button type="button" class="row-cta is-primary" data-customer-statement>Hesap özetini WhatsApp’ta aç</button>
            <button type="button" class="row-cta" data-customer-print>Özeti yazdır / PDF</button>
            <button type="button" class="row-cta" data-customer-copy>Özeti kopyala</button>
            <button type="button" class="row-cta" data-customer-order>Yeni sipariş</button>
            <button type="button" class="row-cta" data-customer-edit>Bilgileri düzenle</button>` : ''}
          </div>
        </div>
        <div class="customer-figures">
          ${figure('Kalan borç', fmtTRY(s.balance), true)}${figure('Toplam alışveriş', fmtTRY(s.sales))}${figure('Toplam ödeme', fmtTRY(s.collected))}${figure('En eski borç', s.balance > 0 ? s.oldestDays + ' gün' : '—')}
        </div>
        ${s.pendingTotal > 0 ? `<p class="text-xs text-[#60675e]">Teslim bekleyen sipariş: <strong>${fmtTRY(s.pendingTotal)}</strong>${s.advance > 0 ? ' · alınan ön ödeme: <strong>' + fmtTRY(s.advance) + '</strong>' : ''}. Teslim edilene kadar borca eklenmez.</p>` : ''}
        ${consignment ? '<p class="text-xs text-[#60675e]">Konsinye verilen üründen yalnız sattığı bildirilen bölüm bu hesapta görünür; bayide duran ürün borç sayılmaz.</p>' : ''}
        <h3 class="font-semibold">Siparişler</h3>
        <div class="overflow-x-auto"><table class="w-full text-sm text-left stack-table"><thead><tr class="border-b text-xs"><th class="py-2 pr-3">Tarih</th><th class="py-2 px-3">Ürün</th><th class="py-2 px-3 text-right">Tutar</th><th class="py-2 px-3 text-right">Kalan</th><th class="py-2 px-3">Durum</th><th class="py-2 pl-3 text-right">İşlem</th></tr></thead><tbody>
        ${orders.map(o => {
          const remaining = Math.max(0, Math.round(((Number(o.saleTotal) || 0) - getOrderCollected(o)) * 100) / 100), delivered = o.delivery === 'Teslim Edildi';
          return `<tr class="border-b"><td data-label="Tarih" class="py-3 pr-3 whitespace-nowrap">${escapeHtml(fmtDate(o.orderDate || (o.createdAt || '').slice(0, 10) || '—'))}</td><td data-label="Ürün" class="py-3 px-3">${escapeHtml(orderProductsText(o))}</td><td data-label="Tutar" class="py-3 px-3 text-right">${fmtTRY(o.saleTotal)}</td><td data-label="Kalan" class="py-3 px-3 text-right font-semibold">${remaining > 0 ? fmtTRY(remaining) : '—'}</td><td data-label="Durum" class="py-3 px-3"><span class="status-badge ${delivered ? 'is-done' : 'is-waiting'}">${o.consignmentSale ? 'Bayi satışı' : delivered ? 'Teslim edildi' : 'Teslim bekliyor'}</span></td><td data-label="İşlem" class="py-3 pl-3 text-right customer-actions">${o.consignmentSale ? '<button type="button" class="row-cta" data-customer-dealer>Bayi kaydı</button>' : ''}${remaining > 0 && !o.consignmentSale ? `<button type="button" class="row-cta" data-customer-payment="${escapeHtml(o.id)}">Tahsilat ekle</button>` : ''}${o.consignmentSale ? '' : `<button type="button" class="row-cta" data-customer-receipt="${escapeHtml(o.id)}">WhatsApp fişi</button>`}</td></tr>`;
        }).join('') || '<tr><td colspan="6" class="py-4 text-[#60675e]">Bu müşterinin siparişi yok.</td></tr>'}
        </tbody></table></div>
        ${returns.length ? '<h3 class="font-semibold">Ürün iadeleri</h3><ul class="text-sm space-y-1">' + returns.map(item => '<li>' + escapeHtml(returnText(item)) + '</li>').join('') + '</ul>' : ''}
        <h3 class="font-semibold">Hesap hareketleri</h3>
        <div class="overflow-x-auto"><table class="w-full text-sm text-left stack-table"><thead><tr class="border-b text-xs"><th class="py-2 pr-3">Tarih</th><th class="py-2 px-3">Açıklama</th><th class="py-2 px-3 text-right">Satış</th><th class="py-2 px-3 text-right">Ödeme</th><th class="py-2 pl-3 text-right">Bakiye</th></tr></thead><tbody>
        ${s.entries.slice().reverse().map(x => `<tr class="border-b"><td data-label="Tarih" class="py-2 pr-3 whitespace-nowrap">${x.date ? escapeHtml(fmtDate(x.date)) : 'Tarihsiz'}</td><td data-label="Açıklama" class="py-2 px-3">${escapeHtml(x.type === 'sale' ? orderProductsText(x.order) : 'Tahsilat' + (x.note ? ' · ' + x.note : ''))}</td><td data-label="Satış" class="py-2 px-3 text-right">${x.type === 'sale' ? fmtTRY(x.amount) : '—'}</td><td data-label="Ödeme" class="py-2 px-3 text-right">${x.type === 'payment' ? fmtTRY(x.amount) : '—'}</td><td data-label="Bakiye" class="py-2 pl-3 text-right font-semibold">${fmtTRY(x.balance)}</td></tr>`).join('') || '<tr><td colspan="5" class="py-4 text-[#60675e]">Henüz hareket yok.</td></tr>'}
        </tbody></table></div>`;
    }

    // Siparişler müşteriye adıyla bağlı olduğu için ad burada değiştirilmez.
    function editCustomer(row) {
      const record = row.record || {}, isDealer = String(record.note || '').trim() === 'Bayi';
      editWithDialog({
        title: 'Müşteri bilgileri', intro: row.name + ' · Bilgiler yalnız kendi hesabınızda saklanır.', submitLabel: 'Kaydet',
        fields: [{ key: 'phone', type: 'tel', required: false, label: 'Telefon', value: record.phone || '' },
          ...(isDealer ? [] : [{ key: 'note', required: false, label: 'Not / Bölge', value: record.note || '' }]),
          { key: 'address', wide: true, required: false, label: 'Adres', value: record.address || '' }]
      }, ask => {
        const phone = ask('Telefon', record.phone || '', 'phone');
        const note = isDealer ? record.note : ask('Not / Bölge', record.note || '', 'note');
        const address = ask('Adres', record.address || '', 'address');
        if (phone === null || note === null || address === null) return false;
        if (phone.trim() && !HasatLogic.normalizePhone(phone)) { showToast('Telefon numarası tanınmadı. Örnek: 0532 123 45 67'); return false; }
        let target = customerRecordOf(row.name);
        if (!target) { target = { id: 'c_' + Date.now(), name: row.name }; state.customers.push(target); }
        Object.assign(target, { phone: phone.trim(), note: note.trim(), address: address.trim() });
        if (!saveState()) return false;
        renderCustomerSelect(document.getElementById('orderCustomer').value);
        renderAll();
        return true;
      });
    }

    document.getElementById('customerSearch').addEventListener('input', e => { customerView.search = e.target.value; renderCustomers(); });
    document.getElementById('customerDebtFilter').addEventListener('click', () => { customerView.debtOnly = !customerView.debtOnly; renderCustomers(); });
    document.getElementById('customerAddBtn').addEventListener('click', () => setModalOpen('customerModal', true));
    document.getElementById('panel-customers').addEventListener('click', e => {
      const data = e.target.closest('button')?.dataset;
      if (!data) return;
      if ('customerOpen' in data) { customerView.selected = data.customerOpen; renderCustomers(); window.scrollTo?.(0, 0); return; }
      if ('customerBack' in data) { customerView.selected = ''; renderCustomers(); window.scrollTo?.(0, 0); return; }
      if (data.customerPayment) { openPaymentDialog(data.customerPayment); return; }
      if ('customerDealer' in data) { switchTab('orders'); document.getElementById('consList').scrollIntoView?.({ block: 'start' }); return; }
      if (data.customerReceipt) {
        const order = state.orders.find(o => o.id === data.customerReceipt);
        if (order) openWhatsApp(order.customer, orderReceiptText(order));
        return;
      }
      const row = customerRows().find(item => item.key === customerView.selected);
      if (!row) return;
      if ('customerStatement' in data) openWhatsApp(row.name, customerStatementText(row));
      else if ('customerPrint' in data) printStatement(row);
      else if ('customerCopy' in data) copyText(customerStatementText(row), 'Hesap özeti kopyalandı.', 'Hesap özeti kopyalanamadı.');
      else if ('customerEdit' in data) editCustomer(row);
      else if ('customerOrder' in data) {
        if (editingOrderId) { showToast('Önce düzenlediğiniz siparişi kaydedin veya düzenlemeyi iptal edin.'); return; }
        if (!row.record) { showToast('Önce “Bilgileri düzenle” ile bu kişiyi müşteri olarak kaydedin.'); return; }
        switchTab('orders'); setOrderFormOpen(true); renderCustomerSelect(row.record.name); window.scrollTo?.(0, 0);
      }
    });

    function renderRemindersUI() {
      const groupSel = document.getElementById('remGroupSelect');
      const assignWrap = document.getElementById('groupAssignments');
      const listEl = document.getElementById('reminderList');
      if (!groupSel || !assignWrap || !listEl) return;

      const groups = state.customerGroups || [];
      const customers = state.customers || [];

      groupSel.innerHTML = groups.map(g => `<option value="${escapeHtml(g.name)}">${escapeHtml(g.name)}</option>`).join('');

      assignWrap.innerHTML = groups.map(g => {
        const checks = customers.map(c => {
          const checked = (g.members || []).includes(c.name) ? 'checked' : '';
          return `
            <label class="flex items-center gap-2 text-xs py-0.5 cursor-pointer">
              <input type="checkbox" data-grp-member="${escapeHtml(g.id)}" data-cust-name="${escapeHtml(c.name)}" ${checked} class="accent-olive-800" />
              <span>${escapeHtml(c.name)}</span>
            </label>
          `;
        }).join('') || '<p class="text-xs text-[#8a9188]">Henüz kayıtlı müşteri yok.</p>';
        return `
          <div class="p-3 rounded-xl border border-[#e7e5de] bg-[#f8f7f4] space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-sm font-semibold">${escapeHtml(g.name)}</span>
              <span class="text-xs text-[#60675e]">${(g.members || []).length} kişi</span>
            </div>
            ${checks}
          </div>
        `;
      }).join('');

      const todayKey = HasatLogic.toLocalDateKey(new Date());
      const overdueConsignments = (state.consignments || []).filter(x => HasatLogic.countsAsSale(x) && x.paymentTerm === 'Vadeli' && x.dueDate && x.dueDate < todayKey && consignmentAmountDue(x) > 0);
      const overdueDealerOrders = (state.orders || []).filter(x => x.dealerSale === true && x.payment !== 'Ödendi' && x.paymentTerm === 'Vadeli' && x.dueDate && x.dueDate < todayKey);
      const overdueHtml = overdueConsignments.map(x => {
        const amount = consignmentAmountDue(x);
        return '<li class="py-3 flex flex-wrap items-center justify-between gap-2 bg-amber-50/70 px-3 rounded-lg"><div><p class="text-sm font-semibold text-amber-900">Vadesi geçen bayi ödemesi · ' + escapeHtml(x.partner) + '</p><p class="text-xs text-amber-800">' + escapeHtml(x.product) + ' · Vade: ' + escapeHtml(fmtDate(x.dueDate)) + ' · Tutar: ' + fmtTRY(amount) + '</p></div><button type="button" data-overdue-consignment="' + escapeHtml(x.id) + '" class="px-3 py-1.5 text-xs rounded-lg border border-amber-300 text-amber-900">Ödeme alındı</button></li>';
      }).join('') + overdueDealerOrders.map(x => {
        const amount = Number(x.saleTotal) || 0;
        return '<li class="py-3 flex flex-wrap items-center justify-between gap-2 bg-amber-50/70 px-3 rounded-lg"><div><p class="text-sm font-semibold text-amber-900">Vadesi geçen bayi net satışı · ' + escapeHtml(x.dealerName || x.customer) + '</p><p class="text-xs text-amber-800">' + escapeHtml(x.product || (orderLinesOf(x).map(l => l.product).join(', '))) + ' · Vade: ' + escapeHtml(fmtDate(x.dueDate)) + ' · Tutar: ' + fmtTRY(amount) + '</p></div><button type="button" data-overdue-order="' + escapeHtml(x.id) + '" class="px-3 py-1.5 text-xs rounded-lg border border-amber-300 text-amber-900">Ödeme alındı</button></li>';
      }).join('');
      listEl.innerHTML = overdueHtml + (state.reminders || []).map(r => {
        const grp = groups.find(g => g.name === r.groupName);
        const members = grp && grp.members && grp.members.length ? grp.members.join(', ') : 'Müşteri atanmamış';
        const msg = `Merhaba, HasatDefter ${r.product} siparişinizin ${r.periodDays} günlük tekrar zamanı yaklaştı. Yeni sipariş veya ambalaj tercihiniz için dönüş yapabilirsiniz.`;
        return `
          <li class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="space-y-0.5">
              <p class="text-sm font-semibold">${escapeHtml(r.groupName || r.customer || 'Grup belirtilmemiş')} · ${escapeHtml(r.product)}</p>
              <p class="text-xs text-[#60675e]">Periyot: ${escapeHtml(r.periodDays ? r.periodDays + ' gün' : '—')} · Sonraki tarih: ${escapeHtml(fmtDate(r.nextDate || '—'))} · Kişiler: ${escapeHtml(members)}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              ${(grp?.members || []).map(name => `<button type="button" class="row-cta" data-wa-rem="${escapeHtml(r.id)}" data-wa-name="${escapeHtml(name)}">WhatsApp: ${escapeHtml(name)}</button>`).join('')}
              <button type="button" data-copy-rem="${escapeHtml(r.id)}" data-rem-msg="${escapeHtml(msg)}" class="px-3 py-1.5 text-xs font-medium rounded-lg bg-olive-800 text-white hover:bg-olive-700">Mesaj Kopyala</button>
              <button type="button" data-del-rem="${escapeHtml(r.id)}" class="text-xs text-red-700 hover:underline">Sil</button>
            </div>
          </li>
        `;
      }).join('') || '<li class="py-4 text-sm text-[#60675e]">Henüz hatırlatma girdisi yok.</li>';
    }

    document.getElementById('groupForm').addEventListener('submit', e => {
      e.preventDefault();
      const inp = document.getElementById('groupNameInput');
      const name = inp.value.trim();
      if (!name) return;
      if ((state.customerGroups || []).some(group => String(group.name || '').trim().toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))) { showToast('Bu adla bir müşteri grubu zaten var.'); return; }
      state.customerGroups.push({ id: 'g_' + Date.now(), name, members: [] });
      inp.value = '';
      saveState();
      renderRemindersUI();
      showToast('Grup eklendi.');
    });

    document.getElementById('groupAssignments').addEventListener('change', e => {
      const gId = e.target.dataset.grpMember;
      const cName = e.target.dataset.custName;
      if (!gId || !cName) return;
      const grp = state.customerGroups.find(g => g.id === gId);
      if (!grp) return;
      grp.members = grp.members || [];
      if (e.target.checked) {
        if (!grp.members.includes(cName)) grp.members.push(cName);
      } else {
        grp.members = grp.members.filter(m => m !== cName);
      }
      saveState();
      renderRemindersUI();
    });

    document.getElementById('reminderForm').addEventListener('submit', e => {
      e.preventDefault();
      const groupName = document.getElementById('remGroupSelect').value || 'Genel';
      const product = document.getElementById('remProduct').value;
      const periodDays = parseInt(document.getElementById('remPeriodDays').value, 10) || 30;
      const nextDate = HasatLogic.toLocalDateKey(new Date(Date.now() + periodDays * 86400000));
      state.reminders.unshift({ id: 'r_' + Date.now(), groupName, product, periodDays, nextDate });
      saveState();
      renderRemindersUI();
      showToast('Hatırlatma eklendi.');
    });

    document.getElementById('reminderList').addEventListener('click', e => {
      const wa = e.target.dataset;
      if (wa?.waRem) {
        const reminder = (state.reminders || []).find(r => r.id === wa.waRem);
        if (reminder) openWhatsApp(wa.waName, 'Merhaba ' + wa.waName + ',\n' + reminder.product + ' siparişinizin tekrar zamanı yaklaştı. Yeni sipariş isterseniz bu mesaja yanıt verebilirsiniz.');
        return;
      }
      const overdueOrderId = e.target.dataset.overdueOrder;
      if (overdueOrderId) {
        const item = (state.orders || []).find(x => x.id === overdueOrderId);
        if (!item) return;
        const previousState = structuredClone(state);
        HasatLogic.setOrderCollected(item, Number(item.saleTotal) || 0);
        item.paidAt = HasatLogic.toLocalDateKey(new Date());
        if (!saveState()) { state = previousState; renderAll(); return; }
        renderAll(); renderRemindersUI(); renderOrders();
        showToast('Bayi net satış tahsilatı alındı olarak kaydedildi.');
        return;
      }
      const overdueId = e.target.dataset.overdueConsignment;
      if (overdueId) {
        collectConsignment(overdueId);
        return;
      }
      const msg = e.target.dataset.remMsg;
      const delId = e.target.dataset.delRem;
      if (msg) {
        copyText(msg, 'Hatırlatma mesajı kopyalandı.');
        return;
      }
      if (delId) {
        state.reminders = state.reminders.filter(r => r.id !== delId);
        saveState();
        renderRemindersUI();
        showToast('Hatırlatma silindi.');
      }
    });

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

    function orderReceiptText(o) {
      const total = Number(o.saleTotal) || 0, collected = getOrderCollected(o);
      return ['Merhaba ' + (o.customer || '') + ',', 'Sipariş bilgileriniz (' + fmtDate(o.orderDate || (o.createdAt || '').slice(0, 10)) + '):', '',
        ...orderLinesOf(o).map(line => {
          const product = line.product || o.product || 'Ürün';
          return '• ' + product + ' – ' + fmtNum(Number(line.qty) || 0, 2) + ' ' + (line.qtyUnit || productSaleUnit(product)) + (line.pkg ? ', ' + line.pkg : '');
        }), '',
        'Toplam: ' + fmtTRY(total), 'Ödenen: ' + fmtTRY(collected), 'Kalan: ' + fmtTRY(Math.max(0, total - collected)),
        'Teslimat: ' + (o.delivery === 'Teslim Edildi' ? 'Teslim edildi' : HasatLogic.promisedDay(o) >= HasatLogic.toLocalDateKey(new Date()) ? fmtDate(HasatLogic.promisedDay(o)) : 'Hazırlanıyor')].join('\n');
    }

    function customerStatementText(row) {
      const s = row.statement, open = s.openOrders.slice(0, 10);
      return ['Merhaba ' + row.name + ',', 'Hesap özetiniz (' + fmtDate(HasatLogic.toLocalDateKey(new Date())) + '):', '',
        ...(open.length ? ['Ödemesi tamamlanmamış siparişler:', ...open.map(x => '• ' + fmtDate(x.date) + ' – ' + orderProductsText(x.order) + ': kalan ' + fmtTRY(x.remaining) + (x.dueDate ? ' (vade ' + fmtDate(x.dueDate) + ')' : ''))] : []),
        ...(s.openOrders.length > open.length ? ['• ve ' + (s.openOrders.length - open.length) + ' sipariş daha'] : []), ...(open.length ? [''] : []),
        'Toplam alışveriş: ' + fmtTRY(s.sales), 'Toplam ödeme: ' + fmtTRY(s.collected), 'Kalan borç: ' + fmtTRY(s.balance),
        ...(s.advance > 0 ? ['Teslim edilecek sipariş için ön ödeme: ' + fmtTRY(s.advance)] : [])].join('\n');
    }

    /* ---------- Yazdırma / PDF: sipariş özeti, fiyat teklifi, hesap özeti ---------- */
    const DOCUMENT_HEADER_KEY = 'hasatdefter_document_header';
    // Belge başlığı cihazda saklanır; iş kaydına karışmaz. Müşterinin telefonu ve adresi belgeye yazılmaz.
    function printDocument(title, customer, build, extraFields = [], subtitle = '') {
      let header = {};
      try { header = JSON.parse(localStorage.getItem(DOCUMENT_HEADER_KEY) || '{}') || {}; } catch (_) {}
      const fields = [{ key: 'name', label: 'İşletme / satıcı adı', value: header.name || '' }, { key: 'contact', required: false, label: 'İletişim bilginiz (isteğe bağlı)', value: header.contact || '' }, ...extraFields];
      editWithDialog({ title: title + ' yazdır', intro: 'Açılan pencerede yazıcı yerine “PDF olarak kaydet” seçebilirsiniz.', submitLabel: 'Devam et', fields }, ask => {
        const values = {};
        for (const field of fields) { const value = ask(field.label, field.value, field.key); if (value === null) return false; values[field.key] = String(value).trim(); }
        if (!values.name) { showToast('Belgede görünecek adı yazın.'); return false; }
        try { localStorage.setItem(DOCUMENT_HEADER_KEY, JSON.stringify({ name: values.name, contact: values.contact })); } catch (_) {}
        const today = fmtDate(HasatLogic.toLocalDateKey(new Date()));
        document.getElementById('printSheet').innerHTML = '<div class="print-head"><div><strong>' + escapeHtml(values.name) + '</strong>' + (values.contact ? '<span>' + escapeHtml(values.contact) + '</span>' : '') + '</div><div><h1>' + escapeHtml(title) + '</h1><span>' + escapeHtml(today) + '</span></div></div>' +
          (subtitle ? '<p>' + escapeHtml(subtitle) + '</p>' : '<p>Sayın <strong>' + escapeHtml(customer || 'müşterimiz') + '</strong></p>') + build(values) + '<p class="print-note">Bu belge bilgilendirme amaçlıdır, fatura yerine geçmez.</p>';
        const pageTitle = document.title;
        document.title = [title, customer, today].filter(Boolean).join(' - ');
        document.body.classList.add('is-printing');
        // Telefonda baskı önizlemesi geç hazırlanır; ekran, kullanıcı uygulamaya dönünce eski hâline alınır.
        window.addEventListener('pointerdown', () => { document.body.classList.remove('is-printing'); document.title = pageTitle; }, { once: true });
        setTimeout(() => window.print(), 80);
        return true;
      });
    }
    const printTable = (heads, rows) => '<table><thead><tr>' + heads.map(head => '<th>' + head + '</th>').join('') + '</tr></thead><tbody>' + rows.map(cells => '<tr>' + cells.map(cell => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    const printTotals = rows => '<dl>' + rows.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + escapeHtml(value) + '</dd></div>').join('') + '</dl>';
    const printLines = (lines, fallback = '') => printTable(['Ürün', 'Ambalaj', 'Miktar', 'Birim fiyat', 'Tutar'], lines.map(line => {
      const product = line.product || fallback, qty = Number(line.qty) || 0, price = Number(line.unitPrice) || 0;
      return [product, line.pkg || 'Ambalajsız', fmtNum(qty, 3) + ' ' + (line.qtyUnit || productSaleUnit(product)), fmtTRY(price), fmtTRY(Math.round(qty * price * 100) / 100)];
    }));
    function printOrder(o) {
      if (!o) return;
      const total = Number(o.saleTotal) || 0, collected = getOrderCollected(o);
      printDocument('Sipariş özeti', o.customer, () => '<p>Sipariş tarihi: ' + escapeHtml(fmtDate(o.orderDate || (o.createdAt || '').slice(0, 10) || '—')) + ' · ' + (o.delivery === 'Teslim Edildi' ? 'Teslim edildi' + (o.deliveryDate ? ': ' + escapeHtml(fmtDate(o.deliveryDate)) : '') : 'Teslim edilecek' + (HasatLogic.promisedDay(o) >= HasatLogic.toLocalDateKey(new Date()) ? ': ' + escapeHtml(fmtDate(HasatLogic.promisedDay(o))) : '')) + '</p>' +
        printLines(orderLinesOf(o), o.product) + printTotals([['Toplam', fmtTRY(total)], ['Ödenen', fmtTRY(collected)], ['Kalan', fmtTRY(Math.max(0, total - collected))]]));
    }
    function printStatement(row) {
      const s = row.statement;
      printDocument('Hesap özeti', row.name, () => printTable(['Tarih', 'Açıklama', 'Satış', 'Ödeme', 'Bakiye'], s.entries.map(x => [x.date ? fmtDate(x.date) : 'Tarihsiz', x.type === 'sale' ? orderProductsText(x.order) : 'Tahsilat' + (x.note ? ' · ' + x.note : ''),
        x.type === 'sale' ? fmtTRY(x.amount) : '', x.type === 'sale' ? '' : fmtTRY(x.amount), fmtTRY(x.balance)])) +
        printTotals([['Toplam alışveriş', fmtTRY(s.sales)], ['Toplam ödeme', fmtTRY(s.collected)], ['Kalan borç', fmtTRY(s.balance)]]));
    }
    // Teklif formdaki satırlardan hazırlanır; sipariş oluşturmaz, stok ve kayıtları değiştirmez.
    function printQuote() {
      const lines = draftOrderLines.filter(line => Number(line.qty) > 0);
      if (!lines.length) { showToast('Teklif için en az bir ürün ve miktar girin.'); return; }
      const until = new Date(); until.setDate(until.getDate() + 7);
      const total = lines.reduce((sum, line) => sum + Math.round((Number(line.qty) || 0) * (Number(line.unitPrice) || 0) * 100), 0) / 100;
      printDocument('Fiyat teklifi', document.getElementById('orderCustomer').value, values => printLines(lines) + printTotals([['Toplam', fmtTRY(total)]]) + (values.until ? '<p>Teklif ' + escapeHtml(fmtDate(values.until)) + ' tarihine kadar geçerlidir.</p>' : ''),
        [{ key: 'until', type: 'date', required: false, label: 'Geçerlilik tarihi', value: HasatLogic.toLocalDateKey(until) }]);
    }
    document.getElementById('printQuoteBtn').addEventListener('click', printQuote);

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


    function getOrdersForWeek(weekKey) {
      return salesOrders().filter(order => {
        // Satış, teslim edildiği haftaya yazılır; geç teslim edilen sipariş kapanmış haftada kaybolmaz.
        const dateValue = HasatLogic.saleDateKey(order);
        return dateValue && HasatLogic.getISOWeekKey(dateValue) === weekKey;
      });
    }

    // Hafta içinde kasaya giren para: siparişin haftasına değil, ödemenin gününe bakılır.
    function cashReceivedInWeek(weekKey) {
      return HasatLogic.sumReceipts(HasatLogic.cashRecords(state), day => HasatLogic.getISOWeekKey(day) === weekKey);
    }

    // Hafta kapanışı siparişlerden türetilen bir sistem kaydıdır: kullanıcıdan onay istemez ve bulut
    // yazımı başlatmaz (iki cihaz aynı anda kapanış yaparsa çakışma oluşurdu); sonraki kayıtla eşitlenir.
    function closeElapsedWeeks() {
      const currentWeek = HasatLogic.getISOWeekKey(new Date());
      if (!currentWeek) return false;
      let changed = false;
      state.weeklyClosings = Array.isArray(state.weeklyClosings) ? state.weeklyClosings : [];

      // Future/current-week manual closings from the old control are invalid.
      state.weeklyClosings.forEach(closing => {
        if (closing && closing.week >= currentWeek && closing.voided !== true) {
          closing.voided = true;
          closing.voidReason = 'Hafta bitmeden manuel geçişle oluşturulmuş kayıt';
          changed = true;
        }
      });

      const validClosings = state.weeklyClosings.filter(item => item && item.voided !== true && item.week < currentWeek);
      const lastClosed = validClosings.map(item => item.week).sort().pop();
      let cursor = state.activeWeek;
      if (!/^\d{4}-W\d{2}$/.test(String(cursor || '')) || cursor > currentWeek) {
        cursor = lastClosed ? HasatLogic.addISOWeeks(lastClosed, 1) : currentWeek;
        changed = true;
      }

      while (cursor < currentWeek) {
        const alreadyClosed = state.weeklyClosings.some(item => item && item.week === cursor && item.voided !== true);
        if (!alreadyClosed) {
          const weeklyOrders = getOrdersForWeek(cursor);
          const revenue = weeklyOrders.reduce((sum, order) => sum + (Number(order.saleTotal) || 0), 0);
          const collected = weeklyOrders.reduce((sum, order) => sum + getOrderCollected(order), 0);
          state.weeklyClosings.push({
            week: cursor, revenue, collected,
            receivable: Math.max(0, revenue - collected),
            cashReceived: cashReceivedInWeek(cursor),
            orderCount: weeklyOrders.filter(order => !order.consignmentSale).length,
            autoClosed: true, forced: false, basis: 'delivery',
            closedAt: new Date().toISOString()
          });
          changed = true;
        }
        cursor = HasatLogic.addISOWeeks(cursor, 1);
      }

      if (state.activeWeek !== currentWeek) {
        state.activeWeek = currentWeek;
        changed = true;
      }
      if (state.weekReceiptPrinted !== false) {
        state.weekReceiptPrinted = false;
        changed = true;
      }
      if (changed) {
        committedStateSnapshot = structuredClone(state);
        persistCommittedLocally();
      }
      return changed;
    }

    // Kapanmış hafta değiştirilmez; o haftaya sonradan girilen veya düzeltilen satış tutarı cari raporda ayrı yazılır.
    function lateChangeOfLastWeek(currentWeek) {
      const last = (state.weeklyClosings || []).find(item => item && item.voided !== true && item.basis === 'delivery' && item.week === HasatLogic.addISOWeeks(currentWeek, -1));
      if (!last) return null;
      const change = Number((getOrdersForWeek(last.week).reduce((sum, order) => sum + (Number(order.saleTotal) || 0), 0) - (Number(last.revenue) || 0)).toFixed(2));
      return Math.abs(change) > 0.01 ? { week: last.week, change } : null;
    }

    function buildWeeklyReceiptText() {
      const currentWeek = HasatLogic.getISOWeekKey(new Date());
      const weeklyOrders = getOrdersForWeek(currentWeek);
      const rev = weeklyOrders.reduce((a, o) => a + (Number(o.saleTotal) || 0), 0);
      const col = weeklyOrders.reduce((a, o) => a + getOrderCollected(o), 0);
      const rem = Math.max(0, rev - col), late = lateChangeOfLastWeek(currentWeek);
      return [
        'HASATDEFTER — HAFTALIK RAPOR',
        `Hafta: ${currentWeek}`,
        `Dönem: ${fmtDate(HasatLogic.toLocalDateKey(new Date()))} itibarıyla devam ediyor`,
        `Teslim edilen sipariş: ${weeklyOrders.filter(o => !o.consignmentSale).length}`,
        ...(weeklyOrders.some(o => o.consignmentSale) ? [`Bayi konsinye satışı: ${fmtTRY(weeklyOrders.reduce((a, o) => a + (o.consignmentSale ? Number(o.saleTotal) || 0 : 0), 0))} (ciroya dahil)`] : []),
        `Ciro: ${fmtTRY(rev)} | Bu satışlardan tahsil edilen: ${fmtTRY(col)} | Kalan: ${fmtTRY(rem)}`,
        `Bu hafta alınan ödemeler (eski borçlar ve ön ödemeler dahil): ${fmtTRY(cashReceivedInWeek(currentWeek))}`,
        ...(late ? [`Geçen hafta (${late.week}) kapandıktan sonra o haftanın satışında ${late.change > 0 ? 'artış' : 'azalış'}: ${fmtTRY(Math.abs(late.change))} (bu haftanın cirosuna dahil değil)`] : []),
        'Kapanış: Pazar 23.59 (Europe/Istanbul) · Otomatik'
      ].join('\n');
    }

    function renderWeeklyClosing() {
      closeElapsedWeeks();
      renderWeeklyPreview();
    }

    // Yalnızca görüntüler; hafta kapatmaz ve kayıt yazmaz. Her veri değişikliğinde renderAll çağırır.
    function renderWeeklyPreview() {
      const st = document.getElementById('weekStatusText');
      const pre = document.getElementById('weekReceiptPreview');
      if (!st || !pre) return;
      const currentWeek = HasatLogic.getISOWeekKey(new Date());
      const doneCount = (state.weeklyClosings || []).filter(item => item && item.voided !== true && item.week < currentWeek).length;
      st.textContent = `${currentWeek} haftası, bugüne kadar · ${doneCount} hafta kapandı`;
      pre.textContent = buildWeeklyReceiptText();
      // Kutular kopyalanan metnin kendisinden okunur; ayrı hesap yapılmaz.
      document.getElementById('weekFigures').innerHTML = pre.textContent.split('\n').slice(3, -1).flatMap(line => line.split(' | ')).map(line => {
        const at = line.lastIndexOf(': '), [, value, note] = line.slice(at + 2).match(/^(.*?)(?: \((.*)\))?$/);
        const [, label, more] = line.slice(0, at).match(/^(.*?)(?: \(([^()]*)\))?$/);
        return '<div><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(value) + '</dd>' + (note || more ? '<small>' + escapeHtml(note || more) + '</small>' : '') + '</div>';
      }).join('');
    }

    document.getElementById('printWeekReceiptBtn').addEventListener('click', () => {
      const txt = buildWeeklyReceiptText();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(
          () => showToast('Haftalık rapor kopyalandı.'),
          () => showToast('Rapor ekranda hazır; kopyalama başarısız.')
        );
      } else showToast('Haftalık rapor ekranda hazır.');
    });

    // Check on startup, tab visibility, focus and periodically while the app remains open.
    function refreshWeeklyCalendar() {
      renderWeeklyClosing();
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshWeeklyCalendar();
    });
    window.addEventListener('focus', refreshWeeklyCalendar);
    setInterval(refreshWeeklyCalendar, 30000);

    document.getElementById('alertProductMin').addEventListener('change', e => {
      state.minStockThreshold = Math.max(0, parseFloat(e.target.value) || 0);
      saveState();
      renderAll();
    });
    document.getElementById('alertPkgMin').addEventListener('change', e => {
      state.pkgAlertThreshold = Math.max(0, parseFloat(e.target.value) || 0);
      saveState();
      renderAll();
      renderPackagingCosts();
    });



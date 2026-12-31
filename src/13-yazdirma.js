    // Yazdırma ve müşteriye giden metinler.

    function printDeliveryList() {
      const { day, list } = currentDeliveryList();
      if (!list.planned.length) { showToast('Bu gün için yazdırılacak teslimat yok.'); return; }
      printDocument('Teslimat listesi', '', values => {
        const withContact = values.contactInfo === 'evet';
        return printTable(['Müşteri', 'Ürünler', ...(withContact ? ['Adres ve telefon'] : []), 'Tahsil edilecek', 'Teslim'], list.planned.map(item => {
          const o = item.order, contact = customerRecordOf(o.customer) || {};
          return [(o.customer || 'Müşteri belirtilmemiş') + (item.late ? ' (' + item.late + ' gün gecikti)' : ''), orderProductsText(o) + (o.note ? ' · Not: ' + o.note : ''), ...(withContact ? [[contact.address, contact.phone].filter(Boolean).join(' · ') || '—'] : []), item.collect > 0 ? fmtTRY(item.collect) : 'Yok', '☐'];
        })) + '<h2>Yüklenecekler</h2>' + printTable(['Ürün', 'Ambalaj', 'Miktar'], list.load.map(item => [item.product, item.pkg && item.count > 0 ? item.pkg + ' × ' + fmtNum(item.count, 0) : 'Ambalajsız', fmtNum(item.qty, 3) + ' ' + item.unit])) +
          printTotals([['Toplam tahsil edilecek', fmtTRY(list.collect)]]);
      }, [{ key: 'contactInfo', type: 'select', wide: true, label: 'Müşteri adresi ve telefonu', value: 'hayir', options: () => [{ value: 'hayir', label: 'Yazılmasın' }, { value: 'evet', label: 'Yazılsın (yalnız kendi kullanımınız için)' }] }], fmtDate(day) + ' teslimatları');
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

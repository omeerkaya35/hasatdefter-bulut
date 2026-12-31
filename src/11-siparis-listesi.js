    // Sipariş listesi: teslimat, tahsilat, iade, teslimat listesi ve satır işlemleri.

    function showOrderDashboardDetail(orderId) {
      const order=(state.orders||[]).find(item=>String(item.id)===String(orderId));if(!order)return;
      const info=computeOrderNetProfit(order),lines=orderLinesOf(order);
      openDashboardDetail('Sipariş ayrıntısı · '+(order.customer||'Müşteri'),[
        'Müşteri: '+(order.customer||'—'),'Sipariş tarihi: '+(order.orderDate||order.date||'—'),
        'Teslim tarihi: '+(order.deliveryDate||'—'),'Teslim durumu: '+(order.delivery||'—'),
        'Ödeme durumu: '+(order.payment||'—'),'Sipariş cirosu: '+fmtTRY(order.saleTotal),
        'Tahsilat: '+fmtTRY(getOrderCollected(order)),
        ...HasatLogic.getOrderPayments(order).map(p=>'• '+(p.date?fmtDate(p.date):'Tarihsiz')+' · '+fmtTRY(p.amount)+(p.note?' · '+p.note:'')),
        'Kalan alacak: '+fmtTRY(Math.max(0,(Number(order.saleTotal)||0)-getOrderCollected(order))),
        'Ürünler:',...lines.map(line=>(line.product||order.product||'Ürün')+' · '+Number(line.qty||0).toLocaleString('tr-TR',{maximumFractionDigits:2})+' '+(line.qtyUnit||(line.product==='Zeytinyağı'?'L':'kg'))+' · '+fmtTRY((Number(line.qty)||0)*(Number(line.unitPrice)||0))),
        'Maliyet ve kâr:','Ürün maliyeti: '+(Array.isArray(order.stockMovements)&&order.stockMovements.length?fmtTRY(order.stockMovements.reduce((sum,movement)=>sum+(Number(movement.qty)||0)*(Number(movement.cost)||0),0)):'Eksik / stok hareketi yok'),
        'Ambalaj gideri: '+fmtTRY(info.pkgCost),'Satış nakliyesi: '+fmtTRY(info.ship),
        'Net kâr: '+(info.net===null?'Eksik maliyet':fmtTRY(info.net)),
        'Kullanılan parti hareketi: '+(Array.isArray(order.stockMovements)?order.stockMovements.length:0),
        ...(state.customerReturns||[]).filter(item=>item.orderId===order.id).map(item=>'İade: '+returnText(item)),
        'Bu görünüm salt okunurdur; sipariş kaydını değiştirmez.'
      ],/^Sipariş cirosu$/);
    }
    // Satış, ürün teslim edilince (konsinyede bayi satışı bildirince) doğar; bütün ekranlar ciro ve alacakta bu tek kuralı kullanır.
    // Konsinye satırları kayıttan türetilir: state içinde yoktur, kimlikleriyle sipariş aranmaz.
    function salesOrders() {
      return HasatLogic.salesRecords(state).filter(order => order.delivery === 'Teslim Edildi');
    }
    function saleCountText(rows) {
      const dealer = rows.filter(order => order.consignmentSale).length, orders = rows.length - dealer;
      return [orders || !dealer ? orders + ' sipariş' : '', dealer ? dealer + ' bayi satışı' : ''].filter(Boolean).join(', ');
    }

    function orderLinesOf(order) { return HasatLedger.orderLinesOf(order); }
    function getOrderListUnitPrice(product, pkgLabel, quantity) { return HasatLedger.getOrderListUnitPrice(state, product, pkgLabel, quantity); }
    function computeOrderNetProfit(order) { return HasatLedger.computeOrderNetProfit(state, order); }
    function getOrderCollected(order) { return HasatLogic.getOrderCollected(order); }
    function getOrderProductMetrics(order, productName) { return HasatLedger.getOrderProductMetrics(state, order, productName); }


    function filterOrdersByPeriod(orders) {
      const p = state.orderPeriod || 'all';
      if (p === 'all') return orders;
      const days = p === '7d' ? 7 : 30;
      const cutoff = Date.now() - days * 86400000;
      return orders.filter(o => {
        const date = o.orderDate
          ? new Date(`${o.orderDate}T12:00:00`)
          : new Date(o.createdAt || 0);
        return Number.isFinite(date.getTime()) && date.getTime() >= cutoff;
      });
    }

    let orderViewState={search:'',product:'',delivery:'',payment:'',minQuantity:'',maxQuantity:'',sort:'date',direction:'desc'},customerViewState={search:'',filter:'all',group:'all',sort:'revenue',direction:'desc'};
    function orderDateValue(o){return String(o.orderDate||o.date||(o.createdAt||'').slice(0,10)||'');}
    function orderQuantityValue(o,product=''){return orderLinesOf(o).filter(l=>!product||(l.product||o.product)===product).reduce((s,l)=>s+(Number(l.qty)||0),0);}
    function getVisibleOrders(){const q=orderViewState.search.trim().toLocaleLowerCase('tr');const rows=filterOrdersByPeriod(state.orders).filter(o=>{if(o.dealerSale)return false;const lines=orderLinesOf(o),s=[o.customer,o.note,...lines.map(l=>l.product)].join(' ').toLocaleLowerCase('tr');return(!q||s.includes(q))&&(!orderViewState.product||lines.some(l=>(l.product||o.product)===orderViewState.product))&&(!orderViewState.delivery||o.delivery===orderViewState.delivery)&&(!orderViewState.payment||o.payment===orderViewState.payment)&&(!orderViewState.product||((orderViewState.minQuantity===''||orderQuantityValue(o,orderViewState.product)>=Number(orderViewState.minQuantity))&&(orderViewState.maxQuantity===''||orderQuantityValue(o,orderViewState.product)<=Number(orderViewState.maxQuantity))));});const k=orderViewState.sort,d=orderViewState.direction==='asc'?1:-1;rows.sort((a,b)=>{let x,y;if(k==='customer'){x=String(a.customer||'');y=String(b.customer||'');}else if(k==='amount'){x=Number(a.saleTotal)||0;y=Number(b.saleTotal)||0;}else if(k==='product'){x=orderLinesOf(a).map(l=>l.product||a.product||'').sort((u,v)=>u.localeCompare(v,'tr'))[0]||'';y=orderLinesOf(b).map(l=>l.product||b.product||'').sort((u,v)=>u.localeCompare(v,'tr'))[0]||'';}else if(k==='quantity'){x=orderQuantityValue(a,orderViewState.product);y=orderQuantityValue(b,orderViewState.product);}else if(k==='profit'){x=computeOrderNetProfit(a).net;y=computeOrderNetProfit(b).net;}else{x=orderDateValue(a);y=orderDateValue(b);}return(typeof x==='string'?x.localeCompare(y,'tr'):x-y)*d;});return rows;}
    function bindOrderViewControls(){const ids={orderSearchFilter:'search',orderProductFilter:'product',orderDeliveryFilter:'delivery',orderPaymentFilter:'payment',orderSortField:'sort',orderSortDirection:'direction',orderMinQuantityFilter:'minQuantity',orderMaxQuantityFilter:'maxQuantity'};Object.entries(ids).forEach(([id,k])=>{const e=document.getElementById(id);if(!e||e.dataset.sortBound)return;e.dataset.sortBound='1';['input','change'].forEach(t=>e.addEventListener(t,()=>{orderViewState[k]=e.value;renderOrders();}));});const reset=document.getElementById('resetOrderView');if(reset&&!reset.dataset.sortBound){reset.dataset.sortBound='1';reset.addEventListener('click',()=>{orderViewState={search:'',product:'',delivery:'',payment:'',minQuantity:'',maxQuantity:'',sort:'date',direction:'desc'};Object.entries(ids).forEach(([id,k])=>{const e=document.getElementById(id);if(e)e.value=orderViewState[k];});renderOrders();});}}
    function orderParts(order) { return HasatLedger.orderParts(state, order); }
    // Parçalı teslimatın kayıtları, sıralama ne olursa olsun tek sipariş başlığı altında durur.
    function groupOrderParts(orders) {
      const sections = [], byGroup = new Map();
      for (const order of orders) {
        const parts = orderParts(order);
        if (!order.orderGroupId) { sections.push({ parts: null, rows: [order] }); continue; }
        let section = byGroup.get(order.orderGroupId);
        if (!section) { section = { parts, rows: [] }; byGroup.set(order.orderGroupId, section); sections.push(section); }
        section.rows.push(order);
      }
      const rank = order => order.delivery === 'Teslim Edildi' ? '0' + (order.deliveryDate || '') : '1';
      byGroup.forEach(section => section.rows.sort((a, b) => rank(a).localeCompare(rank(b))));
      return sections;
    }
    function orderGroupRow(section) {
      const first = section.parts[0], sum = HasatLogic.summarizeOrderParts(section.parts);
      const cell = html => '<td class="py-3 px-3">' + html + '</td>';
      const progress = sum.products.map(row => {
        const pct = row.total > 0 ? Math.min(100, row.delivered / row.total * 100) : 0;
        return '<div>' + (sum.products.length > 1 ? escapeHtml(row.product) + ': ' : '') + '<strong>' + fmtNum(row.delivered, 3) + ' / ' + fmtNum(row.total, 3) + ' ' + escapeHtml(row.unit) + '</strong> teslim edildi</div>' +
          '<div class="progress-track" role="progressbar" aria-label="Teslimat" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '"><span style="width:' + pct.toFixed(1) + '%"></span></div>';
      }).join('');
      return '<tr class="party-row order-group-row"><td class="py-3 pr-4 font-medium">' + escapeHtml(first.customer || '') + '<div class="text-xs font-normal text-[#60675e]">Parçalı teslimat · ' + section.parts.length + ' kayıt</div></td>' +
        cell(escapeHtml(sum.products.map(row => row.product).join(' · '))) + cell(progress) + cell('—') +
        cell('<span class="status-badge ' + (sum.pendingParts ? 'is-partial">Kısmen teslim' : 'is-done">Tamamı teslim edildi') + '</span>') +
        cell('<div class="font-semibold">' + fmtTRY(sum.total) + '</div><div class="text-xs text-[#60675e]">Tahsil: ' + fmtTRY(sum.collected) + '</div><div class="text-xs text-[#60675e]">Kalan: ' + fmtTRY(sum.receivable) + '</div>') + cell('—') +
        '<td class="py-3 pl-3 text-right">' + (sum.receivable > 0.004 ? '<button type="button" data-add-payment="' + escapeHtml(first.id) + '" class="row-cta">Tahsilat ekle</button>' : '') + '</td></tr>';
    }
    function commitOrderChange(previousState, message) {
      if (!saveState()) { state = previousState; renderAll(); renderOrders(); return false; }
      renderAll(); renderOrders(); renderPackagingCosts();
      showToast(message);
      return true;
    }
    function openDeliveryDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || order.delivery === 'Teslim Edildi' || order.stockDeducted) return;
      const lines = orderLinesOf(order), today = HasatLogic.toLocalDateKey(new Date()), promised = HasatLogic.promisedDay(order);
      const labelOf = line => (line.product || order.product) + (line.pkg ? ' · ' + line.pkg : '') + ' — teslim edilen (' + (line.qtyUnit || productSaleUnit(line.product || order.product)) + ')';
      editWithDialog({
        title: 'Teslimat kaydet', intro: (order.customer || 'Müşteri') + ' · Tamamı teslim edilmediyse miktarı azaltın; kalan kısım beklemeye devam eder.', submitLabel: 'Teslim et',
        fields: [...lines.map((line, i) => ({ key: 'qty' + i, type: 'number', wide: true, label: labelOf(line), value: Number(line.qty) || 0 })),
          { key: 'date', type: 'date', label: 'Teslim tarihi', value: today },
          { key: 'next', type: 'date', required: false, label: 'Kalan olursa söz verilen gün', value: promised > today ? promised : '' }]
      }, ask => {
        const quantities = lines.map((line, i) => { const value = ask(labelOf(line), String(line.qty), 'qty' + i); return value === null || value === '' ? NaN : Number(value); });
        const date = ask('Teslim tarihi', today, 'date');
        if (date === null) return false;
        const split = lines.some((line, i) => quantities[i] < Number(line.qty));
        const promisedDate = split ? ask('Kalan için söz verilen gün', promised > today ? promised : '', 'next') : '';
        return commitResult(HasatLedger.deliverOrder(state, orderId, { quantities, date: date || today, promisedDate }));
      });
    }
    // Söz verilen gün geçtiyse gecikme, yoksa tarih yazılır; tarihi olmayan siparişte boş metin.
    function promiseText(order) {
      const day = HasatLogic.promisedDay(order), today = HasatLogic.toLocalDateKey(new Date());
      if (!day) return '';
      return day < today ? Math.round((Date.parse(today) - Date.parse(day)) / 86400000) + ' gün gecikti' : day === today ? 'Bugün teslim' : 'Söz: ' + fmtDate(day);
    }
    function openPromiseDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || order.delivery === 'Teslim Edildi') return;
      editWithDialog({ title: 'Söz verilen teslim tarihi', intro: (order.customer || 'Müşteri') + ' · ' + orderProductsText(order),
        fields: [{ key: 'date', type: 'date', required: false, wide: true, label: 'Teslim tarihi (silmek için boş bırakın)', value: HasatLogic.promisedDay(order) }] }, ask => {
        const day = ask('Söz verilen teslim tarihi', HasatLogic.promisedDay(order), 'date');
        return day !== null && commitResult(HasatLedger.setPromisedDate(state, orderId, day));
      });
    }

    /* Günlük teslimat listesi: satırlar HasatLogic.deliveryList'ten gelir. Adres ve telefon müşteri kaydından okunur, siparişe yazılmaz. */
    let deliveryListDay = '';
    const currentDeliveryList = () => {
      const today = HasatLogic.toLocalDateKey(new Date()), day = deliveryListDay || today;
      return { today, day, list: HasatLogic.deliveryList(state.orders, day, today) };
    };
    const deliveryLoadText = row => row.product + (row.pkg && row.count > 0 ? ' · ' + row.pkg + ' × ' + fmtNum(row.count, 0) : '') + ' — ' + fmtNum(row.qty, 3) + ' ' + row.unit;
    function renderDeliveryList() {
      const { today, day, list } = currentDeliveryList(), isToday = day === today;
      const todayDue = isToday ? list.due.length : HasatLogic.deliveryList(state.orders, today, today).due.length;
      document.getElementById('deliveryListSummary').textContent = [todayDue ? 'bugün ' + todayDue : 'bugün yok', list.overdue.length ? list.overdue.length + ' gecikmiş' : '', list.undated.length ? list.undated.length + ' tarihsiz' : ''].filter(Boolean).join(' · ');
      const input = document.getElementById('deliveryListDate');
      if (document.activeElement !== input) input.value = day;
      document.getElementById('deliveryListDays').innerHTML = [...new Set([today, ...list.days.map(row => row.date)])].slice(0, 5).map(date =>
        '<button type="button" class="row-cta" data-delivery-day="' + escapeHtml(date) + '" aria-pressed="' + (date === day) + '">' + (date === today ? 'Bugün' : escapeHtml(fmtDate(date).slice(0, 5))) + ' (' + (list.days.find(row => row.date === date)?.count || 0) + ')</button>').join('');
      const row = item => {
        const o = item.order, contact = customerRecordOf(o.customer) || {}, phone = String(contact.phone || '').trim(), dial = HasatLogic.normalizePhone(phone);
        return '<li><div><strong>' + escapeHtml(o.customer || 'Müşteri belirtilmemiş') + '</strong>' + (item.late ? ' <span class="status-badge is-due">' + item.late + ' gün gecikti</span>' : '') +
          '<small>' + escapeHtml(orderProductsText(o)) + '</small>' + (o.note ? '<small>Not: ' + escapeHtml(o.note) + '</small>' : '') +
          (contact.address ? '<small>' + escapeHtml(contact.address) + '</small>' : '') + (phone ? '<small>' + (dial ? '<a href="tel:+' + escapeHtml(dial) + '">' + escapeHtml(phone) + '</a>' : escapeHtml(phone)) + '</small>' : '') +
          (item.collect > 0 ? '<small>Tahsil edilecek: <b>' + fmtTRY(item.collect) + '</b></small>' : '') + '</div><div class="delivery-actions">' +
          '<button type="button" class="row-cta" data-promise-order="' + escapeHtml(o.id) + '">' + (item.date ? 'Tarihi değiştir' : 'Tarih ver') + '</button><button type="button" class="row-cta is-primary" data-deliver-order="' + escapeHtml(o.id) + '">Teslim et</button></div></li>';
      };
      const section = (title, rows) => rows.length ? '<h3>' + escapeHtml(title) + ' <span>' + rows.length + '</span></h3><ul>' + rows.map(row).join('') + '</ul>' : '';
      document.getElementById('deliveryListPrint').disabled = !list.planned.length;
      document.getElementById('deliveryListBody').innerHTML = (isToday ? section('Gecikenler', list.overdue) : '') +
        (section(isToday ? 'Bugün teslim edilecekler' : fmtDate(day) + ' teslimatları', list.due) || '<p class="is-empty">' + (isToday ? 'Bugün için söz verilmiş teslimat yok.' : 'Bu gün için söz verilmiş teslimat yok.') + '</p>') +
        (list.load.length ? '<h3>Yüklenecekler</h3><ul class="delivery-load">' + list.load.map(item => '<li>' + escapeHtml(deliveryLoadText(item)) + '</li>').join('') + (list.collect > 0 ? '<li><b>Toplam tahsil edilecek: ' + fmtTRY(list.collect) + '</b></li>' : '') + '</ul>' : '') +
        (isToday ? section('Tarihi belli olmayanlar', list.undated) : '');
    }
    document.getElementById('deliveryListDate').addEventListener('change', event => { deliveryListDay = event.target.value; renderDeliveryList(); });
    document.getElementById('deliveryListPrint').addEventListener('click', printDeliveryList);
    document.getElementById('deliveryList').addEventListener('click', event => {
      const data = event.target.closest('button')?.dataset;
      if (data?.deliveryDay) { deliveryListDay = data.deliveryDay; renderDeliveryList(); }
      else if (data?.promiseOrder) openPromiseDialog(data.promiseOrder);
      else if (data?.deliverOrder) openDeliveryDialog(data.deliverOrder);
    });
    function undoDelivery(orderId) { return commitResult(HasatLedger.undoDelivery(state, orderId)); }
    const returnText = item => fmtDate(item.date) + ' · ' + item.summary + ' · ' + fmtTRY(item.amount) + (item.refund > 0 ? ' (geri ödenen ' + fmtTRY(item.refund) + ')' : '') + (item.stockChanged === false ? ' · stok değişmedi' : item.resellable ? ' · stoğa döndü' : ' · fireye yazıldı') + (item.reason ? ' · ' + item.reason : '');
    // Müşteri iadesi: miktarlar ve ürünün durumu burada sorulur; stok, tutar ve tahsilat hesabı defterdedir.
    function openReturnDialog(orderId) {
      const source = HasatLedger.returnSource(state, orderId);
      if (!source.ok) { if (source.message) showToast(source.message); return; }
      const { order, lines, untraced } = source, today = HasatLogic.toLocalDateKey(new Date());
      const labelOf = line => (line.product || order.product) + (line.pkg ? ' · ' + line.pkg : '') + ' — iade edilen (' + (line.qtyUnit || productSaleUnit(line.product || order.product)) + ', en çok ' + fmtNum(line.qty, 3) + ')';
      editWithDialog({
        title: 'Müşteriden iade al', intro: (order.customer || 'Müşteri') + ' · İade tutarı önce bu siparişin borcundan düşer. Fazla ödenen kısım müşteriye geri verilmiş olarak kaydedilir.' + (untraced.length ? ' Bu eski siparişte parti kaydı yok; ürünün hangi partiden olduğunu seçin.' : '') + (order.stockDeducted === true ? '' : ' Bu eski sipariş stoktan hiç düşülmemiş; iadede de stok değişmez.'), submitLabel: 'İadeyi hazırla',
        fields: [...lines.map((line, i) => ({ key: 'qty' + i, type: 'number', wide: true, label: labelOf(line), value: 0 })),
          { key: 'target', type: 'select', wide: true, label: 'Ürünün durumu', value: 'stock', options: () => [{ value: 'stock', label: 'Satılabilir, stoğa geri koy' }, { value: 'waste', label: 'Satılamaz, fireye yaz' }] },
          ...untraced.map(({ line, batches }, i) => ({ key: 'batch' + i, type: 'select', wide: true, label: (line.product || order.product) + ' hangi partiden?', value: '', options: () => batches.map(batch => ({ value: batch.id, label: (batch.batchCode || batch.name || 'Parti') + ' · kalan ' + fmtNum(batch.qty, 3) + ' ' + (batch.unit || 'kg') })) })),
          { key: 'date', type: 'date', label: 'İade tarihi', value: today }, { key: 'reason', required: false, label: 'Neden (isteğe bağlı)', value: '' }]
      }, ask => {
        const quantities = lines.map((line, i) => { const value = ask(labelOf(line), '0', 'qty' + i); return value === null || value === '' ? NaN : Number(value); });
        const target = ask('Ürünün durumu (stock / waste)', 'stock', 'target'), date = ask('İade tarihi', today, 'date'), reason = ask('Neden', '', 'reason');
        if (target === null || date === null || reason === null) return false;
        const chosen = new Map();
        for (const [i, { line, batches }] of untraced.entries()) {
          const id = ask('Parti', batches[0].id, 'batch' + i);
          if (!batches.some(batch => batch.id === id)) { showToast('Ürünün stok partisini seçin.'); return false; }
          chosen.set(line.productId || line.product, id);
        }
        return commitResult(HasatLedger.returnItems(state, orderId, quantities, { resellable: target !== 'waste', date: date || today, reason, batches: chosen }));
      });
    }
    function undoReturn(returnId) { return commitResult(HasatLedger.undoReturn(state, returnId)); }
    function renderOrderReturns() {
      const rows = state.customerReturns || [];
      document.getElementById('orderReturns').classList.toggle('hidden', !rows.length);
      document.getElementById('orderReturnsCount').textContent = rows.length + ' kayıt';
      document.getElementById('orderReturnsList').innerHTML = rows.map(item => '<li><div><strong>' + escapeHtml(item.customer || 'Müşteri belirtilmemiş') + '</strong><small>' + escapeHtml((item.full ? 'Siparişin tamamı · ' : '') + returnText(item)) + '</small></div>' +
        (item.undo ? '<button type="button" class="row-cta" data-undo-return="' + escapeHtml(item.id) + '">Geri al</button>' : '') + '</li>').join('');
    }
    document.getElementById('orderReturnsList').addEventListener('click', e => { if (e.target.dataset.undoReturn) undoReturn(e.target.dataset.undoReturn); });

    function openPaymentDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order) return;
      const receivable = HasatLogic.summarizeOrderParts(orderParts(order)).receivable, today = HasatLogic.toLocalDateKey(new Date());
      editWithDialog({
        title: 'Tahsilat ekle', intro: (order.customer || 'Müşteri') + ' · Kalan: ' + fmtTRY(receivable), submitLabel: 'Tahsilatı ekle',
        fields: [{ key: 'amount', type: 'number', min: 0.01, label: 'Alınan tutar (₺)', value: receivable.toFixed(2) },
          { key: 'date', type: 'date', label: 'Tahsilat tarihi', value: today },
          { key: 'note', wide: true, required: false, label: 'Not (isteğe bağlı)', value: '' }]
      }, ask => {
        const amount = ask('Alınan tutar (₺)', receivable.toFixed(2), 'amount');
        if (amount === null) return false;
        const date = ask('Tahsilat tarihi', today, 'date'), note = ask('Not', '', 'note');
        return date !== null && commitResult(HasatLedger.addOrderPayment(state, orderId, { amount, date: date || today, note }));
      });
    }
    // Yalnız ekrana çizilen satır sınırlanır; arama, sıralama ve toplamlar tüm kayıtları kullanır.
    const ORDER_PAGE_SIZE = 50;
    let orderPage = { view: '', limit: ORDER_PAGE_SIZE };
    function renderOrders() {
      const tbody = document.getElementById('orderTableBody');
      if (!tbody) return;
      const periodSel = document.getElementById('orderPeriodFilter');
      if (periodSel) periodSel.value = state.orderPeriod || 'all';
      bindOrderViewControls();
      const visibleOrders=getVisibleOrders();const count=document.getElementById('orderViewCount');const orderSections=groupOrderParts(visibleOrders);
      const view = JSON.stringify([state.orderPeriod || 'all', orderViewState]);
      if (orderPage.view !== view) orderPage = { view, limit: ORDER_PAGE_SIZE };
      const shownSections = orderSections.slice(0, orderPage.limit), hiddenCount = orderSections.length - shownSections.length;
      if (count) count.textContent = hiddenCount ? orderSections.length + ' siparişin ilk ' + shownSections.length + ' tanesi gösteriliyor.' : orderSections.length + ' sipariş gösteriliyor.';
      document.getElementById('orderMore').classList.toggle('hidden', !hiddenCount);
      document.getElementById('orderMoreText').textContent = orderSections.length + ' siparişin ilk ' + shownSections.length + ' tanesi gösteriliyor.';
      document.getElementById('orderMoreBtn').textContent = Math.min(ORDER_PAGE_SIZE, hiddenCount) + ' sipariş daha göster';
      const orderRow = o => {
        const customerRecord = (state.customers || []).find(c => String(c.name || '').trim().toLocaleLowerCase('tr-TR') === String(o.customer || '').trim().toLocaleLowerCase('tr-TR'));
        const customerNote = String(customerRecord && customerRecord.note || '').trim();
        const info = computeOrderNetProfit(o);
        const s = Number(o.saleTotal) || 0;
        const lines = orderLinesOf(o);
        // Present order lines grouped by product, while preserving every package/price line
        // as an independent underlying record for totals, stock and cost calculations.
        const productGroups = new Map();
        for (const line of lines) {
          const product = line.product || o.product || '-';
          if (!productGroups.has(product)) productGroups.set(product, { product, qty: 0, unit: line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg'), packages: new Map() });
          const group = productGroups.get(product);
          group.qty += Number(line.qty) || 0;
          const packageName = product === 'Ceviz' ? 'Ambalajsız' : (line.pkg || 'Ambalajsız');
          const packageCount = product === 'Ceviz' ? 0 : calcOrderPkgCost(product, line.qty, line.pkg).count;
          const packageKey = packageName;
          const current = group.packages.get(packageKey) || { name: packageName, count: 0, qty: 0, unit: group.unit };
          current.count += packageCount;
          current.qty += Number(line.qty) || 0;
          group.packages.set(packageKey, current);
        }
        const groupedProducts = [...productGroups.values()];
        const productLabel = groupedProducts.map(group => group.product).join(' · ');
        const qtyLabel = groupedProducts.map(group => groupedProducts.length > 1 ? `${group.product}: ${fmtNum(group.qty)} ${group.unit}` : `${fmtNum(group.qty)} ${group.unit}`).join(' · ');
        const pkgLabel = groupedProducts.map(group => {
          const details = [...group.packages.values()].map(pkg => pkg.name === 'Ambalajsız'
            ? 'Ambalajsız'
            : `${pkg.name} × ${pkg.count}`).join(', ');
          return groupedProducts.length > 1 ? `${group.product}: ${details}` : details;
        }).join(' · ');
        const returnableRequired = (returnableContainerRequirements(o) || []).reduce((sum, item) => sum + item.count, 0);
        const returnableOutstanding = returnableAssetsForOrder(o).length;
        const returnableReturned = (state.returnableContainerAssets || []).filter(asset =>
          asset.status === 'available' && asset.lastOrderId === o.id && asset.returnedAt).length;
        const returnableStatus = returnableRequired > 0
          ? (returnableOutstanding > 0 ? `<div class="text-xs text-amber-700 mt-1">İade bidonu müşteride: ${returnableOutstanding} adet</div>`
            : (returnableReturned >= returnableRequired ? '<div class="text-xs text-olive-700 mt-1">İade bidonu geri alındı</div>'
              : '<div class="text-xs text-amber-700 mt-1">İade bidonu kaydı kontrol edilmeli</div>'))
          : '';
        const canEdit = true;
        const isDelivered = o.delivery === 'Teslim Edildi';
        const collectedTotal = getOrderCollected(o);
        const payments = HasatLogic.getOrderPayments(o);
        return `
          <tr class="${o.orderGroupId && orderParts(o).length > 1 ? 'order-part' : ''}">
            <td class="py-3 pr-4 font-medium">${escapeHtml(o.customer || '')}${customerNote ? ` <span class="text-xs text-[#60675e] font-normal">(${escapeHtml(customerNote)})</span>` : ''}${o.note ? `<div class="text-xs text-[#60675e] font-normal">${escapeHtml(o.note)}</div>` : ''}</td>
            <td class="py-3 px-3 text-[#60675e]">${escapeHtml(productLabel)} ${info.discountPct >= 0.05 ? `<span class="text-xs text-amberwarm-700 whitespace-nowrap">(${fmtPct(info.discountPct)} indirim)</span>` : ''}</td>
            <td class="py-3 px-3 text-right">${escapeHtml(qtyLabel)}</td>
            <td class="py-3 px-3">${escapeHtml(pkgLabel)} <span class="text-xs text-[#60675e]">(${fmtTRY(info.pkgCost)} · Kargo ${fmtTRY(info.ship)})</span>${returnableStatus}</td>
            <td class="py-3 px-3 space-y-1 text-xs">
              <div class="text-[#60675e]">Sipariş: ${escapeHtml(fmtDate(o.orderDate || (o.createdAt || '').slice(0, 10) || '—'))}</div>
              ${isDelivered ? `<span class="status-badge is-done">Teslim edildi</span><input type="date" aria-label="Teslim tarihi" data-order-delivery-date="${escapeHtml(o.id)}" value="${escapeHtml(o.deliveryDate || '')}" class="px-1.5 py-0.5 text-xs rounded border border-[#dcd9cf] bg-white" />` : `<span class="status-badge ${promiseText(o).includes('gecikti') ? 'is-due' : 'is-waiting'}">Teslim bekliyor</span>${promiseText(o) ? `<div class="promise-text">${escapeHtml(promiseText(o))}</div>` : ''}<button type="button" data-promise-order="${escapeHtml(o.id)}" class="text-xs text-olive-700 hover:underline">${HasatLogic.promisedDay(o) ? 'Tarihi değiştir' : 'Teslim tarihi ver'}</button>`}
            </td>
            <td class="py-3 px-3">
              <div class="font-semibold whitespace-nowrap">${fmtTRY(s)}</div>
              <span class="status-badge ${{ 'Ödendi': 'is-done', 'Kısmen Ödendi': 'is-partial' }[o.payment] || 'is-due'}">${escapeHtml(o.payment || 'Ödenmedi')}</span>
              ${s - collectedTotal > 0.004 ? `<div class="text-xs text-[#60675e] mt-1">Kalan: ${fmtTRY(s - collectedTotal)}</div>` : ''}
              <details class="row-details"><summary>Ödeme${payments.length ? ' (' + payments.length + ')' : ''}</summary>
              <select aria-label="Ödeme durumu" data-order-payment="${escapeHtml(o.id)}" class="px-2 py-1 text-xs rounded-lg border border-[#dcd9cf] bg-white">
                <option value="Ödenmedi" ${o.payment === 'Ödenmedi' ? 'selected' : ''}>Ödenmedi</option>
                <option value="Kısmen Ödendi" ${o.payment === 'Kısmen Ödendi' ? 'selected' : ''}>Kısmen Ödendi</option>
                <option value="Ödendi" ${o.payment === 'Ödendi' ? 'selected' : ''}>Ödendi</option>
              </select>
              <div class="text-xs text-[#60675e] mt-1">Tahsil edilen (₺)</div>
              <input type="number" min="0" max="${Number(o.saleTotal) || 0}" step="0.01" inputmode="decimal"
                data-order-collected="${escapeHtml(o.id)}" aria-label="Tahsil edilen tutar"
                value="${getOrderCollected(o).toFixed(2)}"
                class="mt-1 w-full max-w-[125px] px-2 py-1 text-xs rounded-lg border border-[#dcd9cf] bg-white" />
              ${payments.length ? `<div class="text-xs text-[#60675e] mt-2"><strong>Tahsilat geçmişi</strong>${payments.map(p => `<div>${escapeHtml(p.date ? fmtDate(p.date) : 'Tarihsiz')} · <strong>${fmtTRY(p.amount)}</strong>${p.note ? ' · ' + escapeHtml(p.note) : ''}</div>`).join('')}</div>` : ''}
              </details>
            </td>
            <td class="py-3 px-3 text-right font-semibold ${info.net === null ? 'text-amber-700' : (info.net >= 0 ? 'text-olive-800' : 'text-red-700')}">${info.net === null ? 'Maliyet eksik' : fmtTRY(info.net)}${isDelivered ? '' : '<div class="text-xs font-normal text-[#60675e]">tahmini</div>'}</td>
            <td class="row-actions py-3 pl-3 text-right">
              <div class="row-acts"><div class="row-main">
              ${returnableOutstanding > 0 ? `<button type="button" data-returnable-container-order="${escapeHtml(o.id)}" class="row-cta">Bidon iade alındı</button>` : ''}
              ${isDelivered ? '' : `<button type="button" data-deliver-order="${escapeHtml(o.id)}" class="row-cta is-primary">Teslim et</button>`}
              ${!o.orderGroupId && s - collectedTotal > 0.004 ? `<button type="button" data-add-payment="${escapeHtml(o.id)}" class="row-cta">Tahsilat ekle</button>` : ''}
              </div>
              <button type="button" class="row-menu-btn" popovertarget="orderMenu-${escapeHtml(o.id)}" aria-label="${escapeHtml(o.customer || 'Müşteri')} siparişi, diğer işlemler" title="Diğer işlemler"><span aria-hidden="true">⋯</span></button>
              <div id="orderMenu-${escapeHtml(o.id)}" class="row-menu" popover>
                <p>${escapeHtml(o.customer || 'Müşteri belirtilmemiş')} · ${fmtTRY(s)}</p>
                <button type="button" data-order-detail="${escapeHtml(o.id)}">Detay</button>
                ${canEdit ? `<button type="button" data-edit-order="${escapeHtml(o.id)}">Düzenle</button>` : ''}
                ${isDelivered ? `<button type="button" data-return-order="${escapeHtml(o.id)}">İade al</button>` : ''}
                ${isDelivered && o.orderGroupId ? `<button type="button" data-undo-delivery="${escapeHtml(o.id)}">Teslimi geri al</button>` : ''}
                <button type="button" data-copy-order="${escapeHtml(o.id)}">Fişi kopyala</button>
                <button type="button" data-print-order="${escapeHtml(o.id)}">Yazdır / PDF</button>
                <button type="button" data-del-order="${escapeHtml(o.id)}" class="is-danger">Sil</button>
              </div></div>
            </td>
          </tr>
        `;
      };
      tbody.innerHTML = shownSections.map(section => (section.parts ? orderGroupRow(section) : '') + section.rows.map(orderRow).join('')).join('') || '<tr><td colspan="9" class="py-4 text-sm text-[#60675e]">Bu dönemde sipariş yok.</td></tr>';
      renderOrderReturns();
    }

    document.getElementById('orderMoreBtn').addEventListener('click', () => { orderPage.limit += ORDER_PAGE_SIZE; renderOrders(); });

    const orderPeriodEl = document.getElementById('orderPeriodFilter');
    if (orderPeriodEl) {
      orderPeriodEl.addEventListener('change', e => {
        setViewPreference('orderPeriod', e.target.value);
        renderOrders();
      });
    }

    document.getElementById('orderTableBody').addEventListener('change', e => {
      const { orderDeliveryDate, orderPayment, orderCollected } = e.target.dataset, value = e.target.value;
      const result = orderDeliveryDate ? HasatLedger.setDeliveryDate(state, orderDeliveryDate, value)
        : orderPayment ? HasatLedger.setOrderPaymentStatus(state, orderPayment, value)
          : orderCollected ? HasatLedger.setOrderCollectedTotal(state, orderCollected, value) : null;
      if (result && !commitResult(result)) renderOrders(); // Reddedilen değer kutuda kalmasın.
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
      if (action.dataset.returnableContainerOrder) {
        commitResult(HasatLedger.returnContainers(state, action.dataset.returnableContainerOrder, HasatLogic.toLocalDateKey(new Date())));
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

    function deleteOrder(orderId) {
      const item = state.orders.find(order => order.id === orderId), result = HasatLedger.deleteOrder(state, orderId);
      if (!item) return;
      if (result.ok && !confirm((item.customer || 'Müşterisiz') + ' · ' + fmtTRY(item.saleTotal) + ' tutarındaki ' + (item.dealerSale ? 'bayi satışı' : 'sipariş') + ' silinsin mi?' + (item.stockDeducted ? ' Ürün ve ambalaj stoğa döner.' : ''))) return;
      commitResult(result);
    }

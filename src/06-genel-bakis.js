    // Dashboard detail drill-down: read-only presentation, no business data mutation.
    function openDashboardDetail(title, rows, heroPattern) {
      const modal = document.getElementById('dashboardDetailModal');
      if (!modal) return;
      if (!modal.dataset.closeBound) {
        modal.addEventListener('click', event => { if (event.target === modal || event.target.closest('[data-close-dashboard-detail]')) closeDashboardDetail(); });
        modal.dataset.closeBound = '1';
      }
      document.getElementById('dashboardDetailTitle').textContent = fmtDate(title);
      const items = (rows && rows.length ? rows : ['Gösterilecek ayrıntı bulunamadı.']).map(detailRow);
      const lead = heroPattern ? items.findIndex(item => heroPattern.test(item.label || '')) : -1;
      if (lead >= 0) { const [first] = items.splice(lead, 1); items.unshift({ hero: first.value, label: first.label }); }
      document.getElementById('dashboardDetailRows').replaceChildren(...items.map(detailNode));
      setModalOpen('dashboardDetailModal', true);
    }
    // Düz metin satırlarını ("Etiket: değer", "ad · bilgi · tutar") tek görünüm biçimine çevirir; nesneler olduğu gibi geçer.
    function detailRow(row) {
      if (row && typeof row === 'object') return row;
      const text = fmtDate(row).trim(), parts = text.replace(/^• /, '').split(' · ');
      if (/^\d+\. \[/.test(text)) return { text };
      if (/^[^·:]{1,60}:$/.test(text)) return { section: text.slice(0, -1) };
      const pair = parts[0].match(/^([^:]{1,60}): (.+)$/);
      if (pair && pair[1] !== 'Not') return { label: pair[1], value: [pair[2], ...parts.slice(1)].join(' · ') };
      if (parts.length < 2) return { note: text.replace(/^Not: /, '') };
      const total = parts.findIndex(part => part.includes(' = '));
      if (total > 0) { const [sum, value] = parts[total].split(' = '); parts.splice(total, 1, sum); return { label: parts[0], sub: parts.slice(1).join(' · '), value }; }
      let at = parts.findIndex(part => part.includes('₺'));
      if (at < 0) at = parts.findIndex(part => /^-?[\d.,]+ (kg|L|adet)$/.test(part));
      const value = at > 0 ? parts.splice(at, 1)[0] : '';
      const name = Math.max(0, parts.findIndex(part => !/^(\d\d\.\d\d\.\d{4}|Tarihsiz|Tarih yok)$/.test(part) && !/^(kâr |maliyet eksik)/.test(part)));
      return { label: parts.splice(name, 1)[0], sub: parts.join(' · '), value };
    }
    function detailNode(row) {
      const make = (tag, className, text) => { const node = document.createElement(tag); node.className = className; if (text !== undefined && text !== '') node.textContent = fmtDate(text); return node; };
      if (row.hero !== undefined) {
        const box = make('div', 'dd-hero');
        box.append(make('p', 'dd-hero-label', row.label), make('p', 'dd-hero-value' + (String(row.hero).length > 18 ? ' is-long' : ''), row.hero));
        if (row.sub) box.append(make('p', 'dd-hero-sub', row.sub));
        if (Number.isFinite(row.share)) box.append(detailShare(row.share));
        return box;
      }
      if (row.section) { const head = make('h3', 'dd-section', row.section); if (row.value) head.append(make('span', '', row.value)); return head; }
      if (row.note || row.text) return make('p', row.text ? 'dd-text' : 'dd-note' + (row.tone ? ' is-' + row.tone : ''), row.note || row.text);
      const value = String(row.value ?? ''), line = make(row.items ? 'summary' : 'div', 'dd-row' + (row.tone ? ' is-' + row.tone : '') + (value.length > 34 ? ' is-stacked' : ''));
      const name = make('span', 'dd-name', row.label);
      if (row.sub) name.append(make('small', '', row.sub));
      line.append(name, make('span', 'dd-value', value));
      if (Number.isFinite(row.share)) line.append(detailShare(row.share));
      if (!row.items) return line;
      const group = make('details', 'dd-group'), list = make('div', 'dd-items');
      list.append(...row.items.map(detailNode));
      group.append(line, list);
      return group;
    }
    function detailShare(share) {
      const bar = document.createElement('i'), fill = document.createElement('b');
      bar.className = 'dd-share'; fill.style.width = Math.min(100, Math.max(0, share)).toFixed(1) + '%'; bar.append(fill);
      return bar;
    }
    function closeDashboardDetail() {
      setModalOpen('dashboardDetailModal', false);
    }
    function dashboardDetailRows(key) {
      const money = value => fmtTRY(Number(value) || 0);
      const metrics = HasatLogic.calculateSalesFinancials(HasatLogic.salesRecords(state), state.operatingExpenses || [], state.wasteLogs || []);
      const { products: lowProducts, packages: lowPackages } = HasatLogic.stockAlerts(state);
      if (key === 'lowStock' || key === 'tasks') {
        const productMin = Number(state.minStockThreshold) || 0, packageMin = Number(state.pkgAlertThreshold) || 0, openTasks = (state.tasks || []).filter(task => !task.done);
        const low = [
          { section: 'Azalan ürünler' },
          ...(lowProducts.length ? lowProducts.map(item => ({ label: item.name, value: item.qty > 0 ? fmtNum(item.qty) + ' ' + item.unit : 'Bitti', tone: 'warn' })) : [{ note: 'Kritik seviyede ürün stoğu yok.' }]),
          { section: 'Azalan ambalajlar' },
          ...(lowPackages.length ? lowPackages.map(item => ({ label: item.name, value: fmtNum(item.qty) + ' adet', tone: 'warn' })) : [{ note: 'Kritik seviyede ambalaj stoğu yok.' }]),
          { note: 'Uyarı sınırı: ürünlerde ' + fmtNum(productMin) + ', ambalajlarda ' + fmtNum(packageMin) + ' adet ve altı. Ürünün bütün partileri birlikte sayılır; hiç kullanılmamış ambalajlar listelenmez.' }
        ];
        const lowCount = lowProducts.length + lowPackages.length;
        if (key === 'lowStock') return [{ hero: String(lowCount), label: 'Kritik stok uyarısı', sub: lowProducts.length + ' ürün, ' + lowPackages.length + ' ambalaj' }, ...low];
        return [{ hero: String(openTasks.length), label: 'Açık görev', sub: lowCount + ' kritik stok uyarısı' }, { section: 'Görevler' },
          ...(openTasks.length ? openTasks.map(task => ({ text: task.text })) : [{ note: 'Açık görev bulunmuyor.' }]), ...low];
      }
      if (key === 'stockValue') {
        const groups = new Map(), batches = (state.stock || []).filter(item => Number(item.qty)), worth = item => (Number(item.qty) || 0) * (Number(item.cost) || 0);
        batches.forEach(item => { const name = String(item.category || item.name || 'Belirtilmemiş'); groups.set(name, [...(groups.get(name) || []), item]); });
        const packages = Object.entries(state.pkgStock || {}).filter(([, qty]) => Number(qty)).map(([name, qty]) => ({ name, qty: Number(qty), cost: Number((state.pkgCosts || {})[name]) || 0 })).sort((a, b) => b.qty * b.cost - a.qty * a.cost);
        const productTotal = batches.reduce((sum, item) => sum + worth(item), 0), packageTotal = packages.reduce((sum, item) => sum + item.qty * item.cost, 0), total = productTotal + packageTotal;
        const share = value => total > 0 ? value / total * 100 : 0, amount = item => fmtNum(item.qty) + ' ' + (item.unit || 'kg') + ' × ' + money(item.cost);
        const empty = (state.stock || []).length - batches.length;
        return [
          { hero: money(total), label: 'Bugünkü toplam', sub: 'Ürün ' + money(productTotal) + ' · Ambalaj ' + money(packageTotal) },
          { section: 'Ürünler' },
          ...[...groups].map(([name, items]) => ({ name, items, value: items.reduce((sum, item) => sum + worth(item), 0) })).sort((a, b) => b.value - a.value).map(group => ({
            label: group.name, value: money(group.value), share: share(group.value),
            sub: group.items.length > 1 ? group.items.length + ' parti · ' + fmtNum(group.items.reduce((sum, item) => sum + Number(item.qty), 0)) + ' ' + (group.items[0].unit || 'kg') : amount(group.items[0]),
            ...(group.items.length > 1 ? { items: group.items.map(item => ({ label: item.name, sub: amount(item), value: money(worth(item)) })) } : {})
          })),
          ...(batches.length ? [] : [{ note: 'Stokta ürün yok.' }]),
          { section: 'Ambalaj' },
          packages.length ? { label: 'Ambalaj stoğu', sub: packages.length + ' çeşit', value: money(packageTotal), share: share(packageTotal), items: packages.map(item => ({ label: item.name, sub: fmtNum(item.qty) + ' adet' + (item.cost ? ' × ' + money(item.cost) : ' · birim maliyeti girilmemiş'), value: money(item.qty * item.cost) })) } : { note: 'Stokta ambalaj yok.' },
          { note: 'Değerler kayıtlı birim maliyetlerle hesaplanır.' + (empty > 0 ? ' Stoğu biten ' + empty + ' parti gösterilmez.' : '') }
        ];
      }
      if (key === 'netProfit' || key === 'margin') {
        const less = value => value ? '− ' + money(value) : money(0), net = metrics.netProfit === null ? 'Eksik maliyet' : money(metrics.netProfit);
        const pct = metrics.profitMarginPct === null ? '—' : fmtPct(metrics.profitMarginPct, 2);
        return [
          key === 'margin' ? { hero: pct, label: 'Net kâr marjı', sub: metrics.profitMarginPct === null ? '' : 'Her 100 TL satıştan kalan: ' + money(metrics.profitMarginPct) }
            : { hero: net, label: 'Net kâr', sub: 'Net kâr marjı ' + pct },
          ...(metrics.incompleteCostOrders ? [{ note: metrics.incompleteCostOrders + ' satışın maliyeti eksik olduğu için net kâr kesinleşmedi.', tone: 'warn' }] : []),
          { section: 'Hesabın dökümü' },
          { label: 'Satış cirosu', sub: metrics.deliveredOrderCount + ' teslim edilmiş sipariş' + (metrics.consignmentSaleCount ? ' ve bayi konsinye satışı (' + money(metrics.consignmentRevenue) + ')' : ''), value: money(metrics.revenue) },
          { label: 'Ürün maliyeti', value: less(metrics.productCost) },
          { label: 'Ambalaj', value: less(metrics.packageCost) },
          { label: 'Satış nakliyesi', value: less(metrics.shippingCost) },
          { label: 'Satış kârı', value: metrics.salesProfit === null ? 'Hesaplanamıyor' : money(metrics.salesProfit), tone: 'sum' },
          { label: 'İşletme giderleri', value: less(metrics.operatingExpenseTotal) },
          { label: 'Fire, hediye, numune', value: less(metrics.wasteCost) },
          { label: 'Net kâr', value: net, tone: 'total' },
          ...(metrics.estimatedCostSales ? [{ note: metrics.estimatedCostSales + ' bayi satışında stok partisi kayıtlı değil; ürün maliyeti alış ortalamasıyla hesaplandı.' }] : [])
        ];
      }
      if (key === 'revenue') return [
        { hero: money(metrics.revenue), label: 'Teslim edilen satışlar', sub: metrics.deliveredOrderCount + ' sipariş' + (metrics.consignmentSaleCount ? ', ' + metrics.consignmentSaleCount + ' bayi satışı' : '') + (metrics.revenue > 0 ? ' · ' + fmtPct(metrics.collected / metrics.revenue * 100) + ' tahsil edildi' : ''), share: metrics.revenue > 0 ? metrics.collected / metrics.revenue * 100 : 0 },
        ...(metrics.consignmentSaleCount ? [{ label: 'Bayi konsinye satışı', sub: 'Yukarıdaki tutara dahil', value: money(metrics.consignmentRevenue) }] : []),
        { label: 'Tahsil edilen', value: money(metrics.collected) },
        { label: 'Kalan alacak', value: money(metrics.receivable), tone: 'total' },
        { section: 'Henüz teslim edilmeyenler' },
        { label: 'Sipariş tutarı', value: money(metrics.undeliveredValue) },
        { label: 'Önceden alınan ödeme', value: money(metrics.advanceCollected) },
        { note: 'Teslim edilmeyen siparişler ciroya ve alacağa katılmaz.' }
      ];
      return [];
    }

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
    // Hasat, asit, dolum ve son tüketim bilgisi yalnız tedarik kaydında tutulur; hepsi isteğe bağlıdır.
    function batchInfoRows(p) {
      if (!p) return [];
      return [p.harvestYear && 'Hasat yılı: ' + p.harvestYear, p.acidity !== undefined && p.acidity !== '' && p.acidity !== null && 'Asit: %' + fmtNum(p.acidity, 2),
        p.fillingDate && 'Dolum tarihi: ' + fmtDate(p.fillingDate), p.bestBefore && 'Son tüketim tarihi: ' + fmtDate(p.bestBefore)].filter(Boolean);
    }
    function batchTraceRows(batchId) {
      const rows = HasatLogic.traceBatch(state, batchId);
      if (!rows.length) return ['Bu parti kimlere gitti: henüz kayıtlı çıkış yok.'];
      const people = new Set(rows.filter(row => row.type === 'Satış').map(row => HasatLogic.customerKey(row.name)));
      return ['Bu parti kimlere gitti: ' + people.size + ' müşteri, ' + rows.length + ' çıkış, toplam ' + fmtNum(rows.reduce((sum, row) => sum + row.qty, 0), 3) + ' kg',
        ...rows.map(row => '• ' + (row.date ? fmtDate(row.date) : 'Tarihsiz') + ' · ' + row.type + ' · ' + (row.name || 'İsim yok') + ' · ' + fmtNum(row.qty, 3) + ' kg')];
    }
    function showStockBatchDetail(batchId, traceFirst = false) {
      const batch=(state.stock||[]).find(item=>String(item.id)===String(batchId));if(!batch)return;
      const procurement=(state.procurements||[]).find(item=>String(item.id)===String(batch.procurementId)||String(item.stockBatchId)===String(batch.id));
      const initial=procurement?Number(procurement.stockQtyAdded||procurement.qty||0):Number(batch.qty)||0;
      const remaining=Number(batch.qty)||0,consumed=Math.max(0,initial-remaining);
      openDashboardDetail((batch.batchCode||batch.name||'Stok partisi')+' · parti ayrıntısı',[
        ...(traceFirst?batchTraceRows(batch.id):[]),
        'Ürün: '+(batch.category||batch.name||'—'),'Parti adı: '+(batch.batchName||'—'),
        'Parti kodu: '+(batch.batchCode||'Tarihsel kayıt'),
        'Tedarikçi: '+(batch.supplier||(procurement&&procurement.supplier)||'—'),
        'Tedarik tarihi: '+(batch.procurementDate||(procurement&&procurement.procurementDate)||'—'),
        ...batchInfoRows(procurement),
        'Başlangıç miktarı: '+initial.toLocaleString('tr-TR',{maximumFractionDigits:2})+' kg',
        'Tüketilen miktar: '+consumed.toLocaleString('tr-TR',{maximumFractionDigits:2})+' kg',
        'Kalan miktar: '+remaining.toLocaleString('tr-TR',{maximumFractionDigits:2})+' kg',
        'Birim maliyet: '+fmtTRY(batch.cost),
        'Kalan stok değeri: '+fmtTRY(remaining*(Number(batch.cost)||0)),
        'Tedarik toplamı: '+(procurement?fmtTRY(procurementTotal(procurement)):'Tedarik bağlantısı yok'),
        'Tedarikçi borcu: '+(procurement?fmtTRY(getSupplierPayable(procurement)):'—'),
        ...(traceFirst?[]:batchTraceRows(batch.id)),
        'Parti geçmişi salt okunur gösterilir; satışta önce giren parti önce çıkar.'
      ],/^Kalan stok değeri$/);
    }
    document.addEventListener('click',event=>{
      const orderButton=event.target.closest('[data-order-detail]');
      if(orderButton){event.preventDefault();showOrderDashboardDetail(orderButton.dataset.orderDetail);return;}
      const batchRow=event.target.closest('[data-stock-batch]');
      if(batchRow){showStockBatchDetail(batchRow.dataset.stockBatch);}
    });
    document.addEventListener('keydown',event=>{
      if((event.key==='Enter'||event.key===' ')&&event.target.matches('[data-stock-batch]')){event.preventDefault();event.target.click();}
    });
    function showProductDashboardDetail(productName) {
      const rows = HasatLogic.aggregateProductProfitability(
        salesOrders(), state.operatingExpenses || [], state.wasteLogs || [], state.pkgCosts || {}, state.productCatalog || []
      );
      const row = rows.find(item => item.productId === productName || item.product === productName);
      if (!row) return openDashboardDetail(productName, ['Bu ürün için kârlılık kaydı bulunamadı.']);
      const orders = salesOrders().filter(order =>
        (Array.isArray(order.lines) ? order.lines : [order]).some(line => {
          const product = productCatalogEntry(line.productId || line.product, { includeArchived: true });
          return row.productId ? (line.productId === row.productId || product?.id === row.productId) :
            String(line.product || order.product || '') === row.product;
        }));
      const totalCost = Number(row.totalCost);
      const complete = row.profit !== null && Number.isFinite(Number(row.profit));
      openDashboardDetail(row.product + ' · genel kârlılık parametreleri', [
        'Satılan miktar: ' + Number(row.quantity || 0).toLocaleString('tr-TR',{maximumFractionDigits:2}),
        'Satış: ' + saleCountText(orders),
        'Toplam ciro: ' + fmtTRY(row.revenue),
        'Ürün maliyeti: ' + fmtTRY(row.productCost),
        'Ambalaj gideri: ' + fmtTRY(row.packageCost),
        'Satış nakliyesi: ' + fmtTRY(row.shippingCost),
        'İşletme gideri payı: ' + fmtTRY(row.operatingCost),
        'Fire / hediye / numune maliyeti: ' + fmtTRY(row.wasteCost),
        'Toplam maliyet: ' + (complete ? fmtTRY(totalCost) : 'Eksik maliyet nedeniyle kesinleştirilemiyor'),
        'Toplam kâr: ' + (complete ? fmtTRY(row.profit) : 'Eksik maliyet nedeniyle hesaplanamıyor'),
        'Birim kâr: ' + (row.unitProfit === null ? '—' : fmtTRY(row.unitProfit)),
        'Kâr / maliyet: ' + (row.profitOnCostPct === null ? '—' : fmtPct(row.profitOnCostPct, 2)),
        'Net kâr marjı: ' + (row.marginPct === null ? '—' : fmtPct(row.marginPct, 2)),
        'Ciro içindeki payı: ' + fmtPct(row.revenueSharePct, 2),
        'Maliyet veri durumu: ' + (complete ? 'Tam' : 'Eksik maliyet / doğrulama gerekli'),
        'Not: Bu pencere yalnızca toplulaştırılmış parametreleri gösterir; sipariş bazında kayıt listesi içermez.'
      ], /^Toplam kâr$/);
    }

    document.addEventListener('click', event => {
      const detail = event.target.closest('[data-dashboard-detail]');
      if (detail) {
        event.preventDefault();
        const key = detail.dataset.dashboardDetail;
        const titles = {stockValue:'Toplam stok değeri',netProfit:'Gerçekleşen net kâr',margin:'Gerçekleşen net kâr marjı',tasks:'Açık görevler ve kritik stoklar',lowStock:'Kritik stok uyarıları',revenue:'Satış cirosu, tahsilat ve alacak'};
        openDashboardDetail(titles[key] || 'Gösterge ayrıntısı', dashboardDetailRows(key));
        return;
      }
      const productRow = event.target.closest('[data-product-detail]');
      if (productRow) { showProductDashboardDetail(productRow.dataset.productDetail); return; }
    });
    document.addEventListener('keydown', event => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-dashboard-detail], [data-product-detail]')) {
        event.preventDefault();
        event.target.click();
      }
    });

    function renderSalesFinancialSummary() {
      const productRows = HasatLogic.aggregateProductProfitability(
        salesOrders(), state.operatingExpenses || [], state.wasteLogs || [], state.pkgCosts || {}, state.productCatalog || []
      );
      const productBody = document.getElementById('productProfitabilityBody');
      if (productBody) {
        productBody.innerHTML = productRows.map(row => {
          const unit = row.saleUnit || (row.product === 'Zeytinyağı' ? 'L' : 'kg');
          const qty = `${Number(row.quantity).toLocaleString('tr-TR',{minimumFractionDigits:0,maximumFractionDigits:2})} ${unit}`;
          const profit = row.profit === null ? 'Maliyet eksik' : fmtTRY(row.profit);
          const unitProfit = row.unitProfit === null ? '—' : `${fmtTRY(row.unitProfit)} / ${unit}`;
          const profitOnCost = row.profitOnCostPct === null ? '—' : fmtPct(row.profitOnCostPct, 1);
          const margin = row.marginPct === null ? '—' : fmtPct(row.marginPct, 1);
          return `<tr data-product-detail="${escapeHtml(row.productId || row.product)}" tabindex="0" role="button" class="cursor-pointer hover:bg-[#f7f8f4]"><td class="font-semibold whitespace-nowrap">${escapeHtml(row.product)}</td><td class="text-right whitespace-nowrap">${qty}</td><td class="text-right whitespace-nowrap">${fmtTRY(row.revenue)}</td><td class="text-right whitespace-nowrap">${unitProfit}</td><td class="text-right font-semibold whitespace-nowrap">${profit}</td><td class="text-right whitespace-nowrap">${profitOnCost}</td><td class="text-right whitespace-nowrap">${margin}</td></tr>`;
        }).join('') || '<tr><td colspan="7" class="py-4 text-center text-[#69766d]">Henüz teslim edilmiş satış bulunmuyor.</td></tr>';
      }
      const productNote = document.getElementById('productProfitabilityNote');
      if (productNote) {
        const incompleteProducts = productRows.filter(row => row.incompleteOrders > 0).length;
        document.getElementById('productProfitabilityWarn').textContent = incompleteProducts ? incompleteProducts + ' ürün grubunda maliyeti eksik sipariş var; bu grupların kârı gösterilmez.' : '';
        const hasLegacyPackageAllocation = (state.orders || []).some(order => Array.isArray(order.lines) && order.lines.some(line => line.pkgCostSnapshot === null || line.pkgCostSnapshot === undefined || line.pkgCostSnapshot === ''));
        productNote.textContent = `Ürün maliyeti, satışın düştüğü partilerin alış maliyetidir (önce giren önce çıkar). Yeni siparişlerde ambalaj maliyeti satış anında her ürün satırına sabitlenir; sonraki ambalaj fiyatı değişiklikleri, siz ambalaj düzenlerken istemedikçe geçmiş satışları değiştirmez. Eski satır bazlı maliyet kaydı bulunmayan siparişlerde kayıtlı sipariş toplamı, ambalaj adedi ve saklanan maliyet ağırlıklarıyla tahsis edilir. Nakliye ciro payına göre dağıtılır. ${hasLegacyPackageAllocation ? 'Geçmiş siparişlerin bir kısmında ambalaj dağıtımı tahsisidir; yeni siparişlerde kesin satış anı kaydı kullanılır. ' : ''}${incompleteProducts ? incompleteProducts + ' ürün grubunda eksik maliyet bulunan sipariş var; bu grupların kârı gösterilmez.' : 'Ürün maliyet kayıtları tamam.'} ${(state.operatingExpenses || []).length ? 'Kayıtlı işletme giderleri ciro payına göre dağıtıldı.' : 'İşletme gideri kaydı yok; bu nedenle gerçek net kâr, kaydedilmiş giderler üzerinden hesaplanır ve kayıt dışı giderleri içermez.'}`;
      }
    }

    function escapeHtml(str) {
      return String(str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
    }

    // Yedek tarihi cihaza özgüdür (dosya o cihaza iner); iş kaydına ve buluta yazılmaz.
    const BACKUP_DATE_KEY = 'hasatdefter_last_backup';
    function renderToday() {
      const fill = (id, items, empty) => {
        const extra = items.length - 4;
        document.getElementById(id).innerHTML = items.slice(0, 4).map(item => '<li><div><strong>' + escapeHtml(item.title) + '</strong><small>' + escapeHtml(item.note) + '</small></div>' +
          '<button type="button" class="row-cta" data-today="' + item.action + '" data-today-id="' + escapeHtml(item.id) + '" aria-label="' + escapeHtml(item.title + ': ' + item.label) + '">' + item.label + '</button></li>').join('') +
          (extra > 0 ? '<li class="is-more">ve ' + extra + ' kayıt daha</li>' : '') || '<li class="is-empty">' + empty + '</li>';
      };
      const waiting = (state.orders || []).filter(o => o && o.delivery !== 'Teslim Edildi')
        .sort((a, b) => (HasatLogic.promisedDay(a) || '9999').localeCompare(HasatLogic.promisedDay(b) || '9999') || String(a.orderDate || '').localeCompare(String(b.orderDate || '')));
      document.getElementById('todayDeliveryCount').textContent = String(waiting.length);
      fill('todayDeliveries', waiting.map(o => ({ id: o.id, action: 'deliver', label: 'Teslim et', title: o.customer || 'Müşteri belirtilmemiş', note: [promiseText(o), orderProductsText(o)].filter(Boolean).join(' · ') })), 'Bekleyen teslimat yok.');
      renderDeliveryList();

      const debtors = customerRows().filter(row => row.statement.balance > 0).sort((a, b) => b.statement.overdue - a.statement.overdue || b.statement.balance - a.statement.balance);
      document.getElementById('todayReceivable').textContent = fmtTRY(debtors.reduce((sum, row) => sum + Math.round(row.statement.balance * 100), 0) / 100);
      fill('todayReceivables', debtors.map(row => ({ id: row.key, action: 'customer', label: 'Aç', title: row.name, note: fmtTRY(row.statement.balance) + ' · ' + (row.statement.overdue > 0 ? 'vadesi geçti' : row.statement.oldestDays + ' gün') })), 'Açık alacak yok.');

      const limit = new Date(); limit.setDate(limit.getDate() + 30);
      const todayKey = HasatLogic.toLocalDateKey(new Date()), limitKey = HasatLogic.toLocalDateKey(limit);
      const expiring = (state.procurements || []).map(p => ({ p, batch: p && p.bestBefore && p.bestBefore <= limitKey ? findProcurementStockBatch(p) : null }))
        .filter(x => x.batch && Number(x.batch.qty) > 0).sort((a, b) => a.p.bestBefore.localeCompare(b.p.bestBefore));
      const alerts = HasatLogic.stockAlerts(state);
      const low = [
        ...expiring.map(({ p, batch }) => ({ title: p.batchCode || p.product, note: (p.bestBefore < todayKey ? 'Son tüketim tarihi geçti: ' : 'Son tüketim: ') + fmtDate(p.bestBefore) + ' · ' + fmtNum(batch.qty, 3) + ' ' + (batch.unit || 'kg') })),
        ...alerts.products.map(item => ({ title: item.name, note: item.qty > 0 ? 'Toplam ' + fmtNum(item.qty, 3) + ' ' + item.unit + ' kaldı' : 'Stokta kalmadı' })),
        ...alerts.packages.map(item => ({ title: item.name, action: 'packaging', label: 'Ambalaj', note: item.qty > 0 ? fmtNum(item.qty, 0) + ' adet kaldı' : 'Stokta kalmadı' }))
      ];
      document.getElementById('todayStockCount').textContent = String(low.length);
      fill('todayStock', low.map(item => ({ id: '', action: 'stock', label: 'Stok', ...item })), 'Stoklar yeterli.');

      renderCallList();

      let last = '';
      try { last = localStorage.getItem(BACKUP_DATE_KEY) || ''; } catch (_) {}
      const days = last ? Math.round((Date.parse(HasatLogic.toLocalDateKey(new Date())) - Date.parse(last)) / 86400000) : NaN;
      document.getElementById('todayBackup').classList.toggle('hidden', !(state.orders || []).length || days < 30);
      document.getElementById('todayBackupText').textContent = Number.isFinite(days) ? 'Bu cihazdaki son yedek ' + days + ' gün önce alındı.' : 'Bu cihazda henüz yedek alınmamış görünüyor.';
    }

    let callListOpen = false;
    function renderCallList() {
      const rows = HasatLogic.customersToCall(state, HasatLogic.toLocalDateKey(new Date())), shown = callListOpen ? rows : rows.slice(0, 4);
      document.getElementById('todayCalls').classList.toggle('hidden', !rows.length);
      document.getElementById('todayCallCount').textContent = String(rows.length);
      document.getElementById('todayCallList').innerHTML = shown.map(row => {
        const contact = customerRecordOf(row.name), dial = HasatLogic.normalizePhone(contact?.phone), id = ' data-today-id="' + escapeHtml(row.key) + '"';
        return '<li><div><strong>' + escapeHtml(row.name) + '</strong><small>Yaklaşık ' + row.usual + ' günde bir alır · ' + row.idle + ' gündür almadı</small><small>Son: ' + escapeHtml(fmtDate(row.lastDay) + ' · ' + orderProductsText(row.lastOrder)) + '</small></div><div class="call-actions">' +
          (dial ? '<a class="row-cta is-primary" href="tel:+' + escapeHtml(dial) + '">Ara</a><button type="button" class="row-cta" data-today="message"' + id + '>Mesaj yaz</button>' : '<button type="button" class="row-cta" data-today="customer"' + id + '>Müşteriyi aç</button>') +
          (contact ? '<button type="button" class="row-cta" data-today="called"' + id + '>Görüştüm</button>' : '') + '</div></li>';
      }).join('') + (rows.length > 4 ? '<li><button type="button" class="an-link" data-today="calls">' + (callListOpen ? 'Listeyi kısalt' : 'Hepsini göster (' + rows.length + ')') + '</button></li>' : '');
    }
    const callRow = key => HasatLogic.customersToCall(state, HasatLogic.toLocalDateKey(new Date())).find(row => row.key === key);
    function messageCustomer(key) {
      const row = callRow(key);
      if (row) openWhatsApp(row.name, 'Merhaba ' + row.name + ',\n' + fmtDate(row.lastDay) + ' tarihinde ' + orderProductsText(row.lastOrder) + ' almıştınız. Yeniden sipariş vermek isterseniz bu mesaja yanıt verebilirsiniz.');
    }
    // Görüşme günü müşteri kaydında durur; müşteri sipariş vermezse bir süre sonra yeniden listeye girer.
    function markCustomerCalled(key) {
      const row = callRow(key), contact = row && customerRecordOf(row.name);
      if (!contact) return;
      const previousState = structuredClone(state);
      contact.lastContactAt = HasatLogic.toLocalDateKey(new Date());
      if (!saveState()) { state = previousState; renderAll(); return; }
      renderAll();
      showToast(row.name + ' listeden çıktı. Sipariş vermezse ' + row.quiet + ' gün sonra yeniden görünür.');
    }


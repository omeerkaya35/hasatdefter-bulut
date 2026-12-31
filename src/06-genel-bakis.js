    // Bugün ve Genel Bakış: kartlar, aranacak müşteriler, ürün kârlılığı.

    function renderKpiTrendSparklines() {
      const delivered = salesOrders();
      const monday = date => { const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); const day = (d.getDay()+6)%7; d.setDate(d.getDate()-day); d.setHours(0,0,0,0); return d; };
      const currentWeek = monday(new Date());
      const buckets = Array.from({length:6},(_,i)=>({start:new Date(currentWeek.getTime()-(5-i)*7*86400000),revenue:0,profit:0,complete:true}));
      delivered.forEach(order=>{
        const date=new Date(HasatLogic.saleDateKey(order)+'T12:00:00');
        if(!Number.isFinite(date.getTime())) return;
        const week=monday(date), index=buckets.findIndex(b=>b.start.getTime()===week.getTime());
        if(index<0)return;
        buckets[index].revenue+=Number(order.saleTotal)||0;
        const profit=computeOrderNetProfit(order);
        if(profit.net===null){buckets[index].complete=false;} else buckets[index].profit+=Number(profit.net)||0;
      });
      const draw=(id,values,color)=>{
        const svg=document.getElementById(id);if(!svg)return;
        if(!values.length||values.every(v=>v===0)){svg.innerHTML='<path d="M2 20 L118 20" stroke="#cbd5c8" stroke-width="1.5" fill="none"/>';return;}
        const min=Math.min(0,...values),max=Math.max(1,...values),range=max-min||1;
        const points=values.map((v,i)=>(4+i*112/(values.length-1||1))+','+(20-((v-min)/range)*16)).join(' ');
        svg.innerHTML='<polyline points="'+points+'" fill="none" stroke="'+color+'" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>';
      };
      draw('kpiRevenueSpark',buckets.map(b=>b.revenue),'#5f7f3e');
      draw('kpiProfitSpark',buckets.map(b=>b.profit),'#c09a61');
      draw('kpiMarginSpark',buckets.map(b=>b.revenue>0&&b.complete?b.profit/b.revenue*100:0),'#86a9bd');
      const trend=(id,values,complete=true,points=false)=>{
        const el=document.getElementById(id);if(!el)return;
        // Süren hafta henüz tamamlanmadığı için son iki tamamlanmış hafta karşılaştırılır.
        const a=values[values.length-3]||0,b=values[values.length-2]||0;
        el.title='Son tamamlanan hafta, bir önceki haftayla karşılaştırılır.';
        if(!complete){el.textContent='Eksik maliyet';return;}
        if(a===0&&(b===0||!points)){el.textContent='Son 6 hafta';return;}
        const pct=points?b-a:(b-a)/Math.abs(a)*100;
        el.textContent=(pct>0?'↑ ':pct<0?'↓ ':'→ ')+(points?fmtNum(Math.abs(pct),1)+' puan':fmtPct(Math.abs(pct)));
        el.className='whitespace-nowrap text-xs '+(pct>0?'text-olive-700':pct<0?'text-amber-700':'text-[#69766d]');
      };
      trend('kpiRevenueTrend',buckets.map(b=>b.revenue));
      trend('kpiProfitTrend',buckets.map(b=>b.profit),buckets.slice(-3,-1).every(b=>b.complete));
      trend('kpiMarginTrend',buckets.map(b=>b.revenue>0&&b.complete?b.profit/b.revenue*100:0),buckets.slice(-3,-1).every(b=>b.complete),true);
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

    function renderOverviewCards(alerts) {
      const openTasks = state.tasks.filter(t => !t.done), { products: rawStockVal, packages: pkgCatalogVal } = stockWorth();
      const totalStockVal = rawStockVal + pkgCatalogVal;
      document.getElementById('kpiStockValue').textContent = fmtTRY(totalStockVal);
      const supplierDebt = (state.procurements || []).reduce((a, p) => {
        return a + getSupplierPayable(p);
      }, 0);
      const legacyProcurementBalance = (state.procurements || []).reduce((sum, p) => sum + getLegacyUnallocatedBalance(p), 0);
      const supplierAdvanceTotal = (state.procurements || []).reduce((sum, p) => sum + getSupplierAdvance(p), 0);
      document.getElementById('kpiStockMeta').textContent = [state.stock.filter(item => Number(item.qty) > 0.0005).length + ' parti stokta',
        ...[['Üretici borcu', supplierDebt], ['Tedarikçi avansı', supplierAdvanceTotal], ['Eski kayıt bakiyesi', legacyProcurementBalance]].filter(([, value]) => Math.abs(value) >= 0.005).map(([label, value]) => label + ': ' + fmtTRY(value))].join(' · ');
      const actualMetrics = HasatLogic.calculateSalesFinancials(
        HasatLogic.salesRecords(state), state.operatingExpenses || [], state.wasteLogs || []
      );
      document.getElementById('kpiProfitMeta').textContent = actualMetrics.costDataComplete
        ? `Kayıtlı gider + fire: ${fmtTRY(actualMetrics.operatingExpenseTotal + actualMetrics.wasteCost)}`
        : `${actualMetrics.incompleteCostOrders} satışta maliyet eksiği`;
      document.getElementById('kpiNetProfit').textContent = actualMetrics.netProfit === null
        ? 'Hesaplanamıyor' : fmtTRY(actualMetrics.netProfit);
      document.getElementById('kpiMargin').textContent = actualMetrics.profitMarginPct === null
        ? '—' : fmtPct(actualMetrics.profitMarginPct);
      document.getElementById('kpiBreakEven').textContent = actualMetrics.costDataComplete
        ? `Satış kârı: ${fmtTRY(actualMetrics.salesProfit)}`
        : 'Maliyet kayıtlarını tamamlayın';
      document.getElementById('kpiOpenTasks').textContent = String(openTasks.length);
      const totalRevenue = actualMetrics.revenue, collected = actualMetrics.collected;
      const remainingReceivable = Math.max(0, totalRevenue - collected);
      document.getElementById('kpiRevenue').textContent = fmtTRY(totalRevenue);
      document.getElementById('kpiCollected').textContent = `Tahsilat: ${fmtTRY(collected)} · Kalan: ${fmtTRY(remainingReceivable)}`;
      document.getElementById('kpiLowStock').textContent = `${alerts.products.length + alerts.packages.length} kritik stok uyarısı`;
      const stockComposition=document.getElementById('kpiStockComposition');
      if(stockComposition){const raw=Math.max(0,rawStockVal),total=raw+Math.max(0,pkgCatalogVal),pct=total>0?raw/total*100:100;stockComposition.innerHTML='<div class="h-full bg-[#5f7f3e] rounded-full" style="width:'+pct.toFixed(1)+'%"></div>';stockComposition.title='Ürün stok değeri '+fmtTRY(raw)+' · Ambalaj stok değeri '+fmtTRY(pkgCatalogVal);}
      renderKpiTrendSparklines();

      document.getElementById('overviewStockList').innerHTML = state.stock.filter(item => Number(item.qty) > 0.0005).slice(0, 4).map(item => `
        <div class="py-2.5 flex items-center justify-between text-sm">
          <div>
            <p class="font-medium">${escapeHtml(fmtDate(item.name))}</p>
            <p class="text-xs text-[#60675e]">${escapeHtml(item.category)} · ${fmtNum(item.qty)} ${escapeHtml(item.unit || 'kg')}</p>
          </div>
          <span class="font-semibold">${fmtTRY(item.qty * item.cost)}</span>
        </div>
      `).join('');

      document.getElementById('overviewTaskList').innerHTML = openTasks.slice(0, 4).map(t => `
        <div class="py-2.5 flex items-center gap-2.5 text-sm">
          <span class="w-2 h-2 rounded-full bg-amberwarm-600 shrink-0"></span>
          <span class="truncate">${escapeHtml(t.text)}</span>
        </div>
      `).join('') || '<p class="py-3 text-sm text-[#60675e]">Tüm görevler tamamlandı.</p>';
    }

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

    document.getElementById('panel-today').addEventListener('click', event => {
      const data = event.target.closest('button')?.dataset;
      if (data?.today === 'deliver') openDeliveryDialog(data.todayId);
      else if (data?.today === 'list') { deliveryListDay = ''; renderDeliveryList(); switchTab('orders'); const list = document.getElementById('deliveryList'); list.open = true; list.scrollIntoView({ block: 'start' }); }
      else if (data?.today === 'stock' || data?.today === 'packaging') { switchTab(data.today); window.scrollTo?.(0, 0); }
      else if (data?.today === 'message') messageCustomer(data.todayId);
      else if (data?.today === 'called') markCustomerCalled(data.todayId);
      else if (data?.today === 'calls') { callListOpen = !callListOpen; renderCallList(); }
      else if (data?.today === 'customer') { customerView.selected = data.todayId; switchTab('customers'); window.scrollTo?.(0, 0); }
    });
    function renderAnalyticsSummary() {
      const oilKg = state.stock.filter(s => s.category === 'Zeytinyağı').reduce((a, s) => a + (Number(s.qty) || 0), 0);
      const factor = Number(state.oilKgPerLiter) || DEFAULT_OIL_KG_PER_LITRE;
      const oilLitres = factor > 0 ? oilKg / factor : oilKg;
      const banner = document.getElementById('oilConversionBanner');
      if (banner) {
        banner.textContent = `Zeytinyağı kalan stok: ${fmtNum(oilKg, 1)} kg ≈ ${fmtNum(oilLitres, 1)} L (çevrim: ${fmtNum(factor, 3)} kg/L)`;
      }

      const tbody = document.getElementById('analyticsTableBody');
      if (!tbody) return;
      // Katalogdaki etkin ürünler ile geçmişte satılmış (arşivlenmiş) ürünler birlikte listelenir.
      const prods = [...new Set([
        ...activeProductDefinitions().map(product => product.name),
        ...state.orders.flatMap(order => orderLinesOf(order).map(line => line.product || order.product))
      ].filter(Boolean))];
      tbody.innerHTML = prods.map(p => {
        const listP = Number((state.listPrices || {})[p]) || 0;
        const pOrders = inAnalysisPeriod(salesOrders()).filter(o => orderLinesOf(o).some(line => line.product === p));
        const metrics = pOrders.map(o => getOrderProductMetrics(o, p));
        const rev = metrics.reduce((sum, item) => sum + item.revenue, 0);
        const avgDisc = metrics.length
          ? metrics.reduce((sum, item) => sum + item.discountPct, 0) / metrics.length
          : 0;
        const incompleteProfit = metrics.some(item => item.net === null);
        const netSum = metrics.reduce((sum, item) => sum + (item.net === null ? 0 : item.net), 0);
        return `
          <tr>
            <td class="py-2 pr-2 font-medium">${escapeHtml(p)}</td>
            <td class="py-2 px-2 text-right">${fmtTRY(listP)}</td>
            <td class="py-2 px-2 text-right">${fmtTRY(rev)}</td>
            <td class="py-2 px-2 text-right">${metrics.length ? fmtPct(avgDisc) : '—'}</td>
            <td class="py-2 pl-2 text-right font-semibold ${incompleteProfit ? 'text-amber-700' : (netSum >= 0 ? 'text-olive-800' : 'text-red-700')}">${!metrics.length ? '—' : incompleteProfit ? 'Eksik maliyet' : fmtTRY(netSum)}</td>
          </tr>
        `;
      }).join('');
    }

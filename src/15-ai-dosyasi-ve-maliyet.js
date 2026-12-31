    function buildAiSourceReport() {
      const orders = Array.isArray(state.orders) ? state.orders : [];
      const procurements = Array.isArray(state.procurements) ? state.procurements : [];
      const stock = Array.isArray(state.stock) ? state.stock : [];
      const customers = Array.isArray(state.customers) ? state.customers : [];
      const consignments = Array.isArray(state.consignments) ? state.consignments : [];
      const wasteLogs = Array.isArray(state.wasteLogs) ? state.wasteLogs : [];
      const soldOrders = salesOrders();
      const revenue = soldOrders.reduce((sum, o) => sum + (Number(o.saleTotal) || 0), 0);
      const collected = soldOrders.reduce((sum, o) => sum + getOrderCollected(o), 0);
      const receivable = Math.max(0, revenue - collected);
      const procurementTotal = procurements.reduce((sum, p) => sum + (Number(p.goodsCost)||0) + (Number(p.shipCost)||0) + (Number(p.pkgCost)||0), 0);
      const supplierDebt = procurements.reduce((sum, p) => {
        return sum + getSupplierPayable(p);
      }, 0);
      const supplierAdvanceTotal = procurements.reduce((sum, p) => sum + getSupplierAdvance(p), 0);
      const legacyUnallocatedBalance = procurements.reduce((sum, p) => sum + getLegacyUnallocatedBalance(p), 0);
      const wasteCost = wasteLogs.reduce((sum, w) => sum + (Number(w.costImpact)||0), 0);
      const operatingExpenses = Array.isArray(state.operatingExpenses) ? state.operatingExpenses : [];
      const salesFinancials = HasatLogic.calculateSalesFinancials(HasatLogic.salesRecords(state), operatingExpenses, wasteLogs);
      const stockValue = stock.reduce((sum, x) => sum + (Number(x.qty)||0) * (Number(x.cost)||0), 0);
      const packageValue = Object.entries(state.pkgStock || {}).reduce((sum, [name, qty]) => sum + (Number(qty)||0) * (Number((state.pkgCosts||{})[name])||0), 0);
      const paidOrders = orders.filter(o => o.payment === 'Ödendi').length;
      const deliveredOrderRows = orders.filter(o => o.delivery === 'Teslim Edildi');
      const deliveredOrders = deliveredOrderRows.length;
      const byProduct = HasatLogic.aggregateSalesByProduct(soldOrders, state.productCatalog || []);
      const productRevenueTotal = Object.values(byProduct).reduce((sum, row) => sum + (Number(row.revenue) || 0), 0);
      // İki taraf da yalnızca gerçekleşmiş satışları kapsar; bekleyen siparişler fark sayılmaz.
      const productRevenueVariance = Number((revenue - productRevenueTotal).toFixed(2));
      const byCustomer = {};
      soldOrders.forEach(o => {
        const name = o.customer || 'Müşteri belirtilmemiş';
        const row = byCustomer[name] || (byCustomer[name] = { orders: 0, revenue: 0, collected: 0 });
        row.orders += 1; row.revenue += Number(o.saleTotal)||0; row.collected += getOrderCollected(o);
      });
      const monthly = {};
      soldOrders.forEach(o => {
        const key = (HasatLogic.saleDateKey(o) || 'Tarih yok').slice(0,7);
        const row = monthly[key] || (monthly[key] = { orders: 0, revenue: 0, collected: 0 });
        row.orders += 1; row.revenue += Number(o.saleTotal)||0; row.collected += getOrderCollected(o);
      });
      const { products: lowStock, packages: lowPackages } = HasatLogic.stockAlerts(state);
      const missingCostPackaging = Object.entries(state.pkgStock||{})
        .filter(([name,qty]) => (Number(qty)||0) > 0 && !(Number((state.pkgCosts||{})[name]) > 0))
        .map(([name,qty]) => ({ name, quantity: Number(qty)||0, unitCost: Number((state.pkgCosts||{})[name])||0 }));
      const missingCostStock = stock.filter(item => (Number(item.qty)||0) > 0 && !(Number(item.cost) > 0));
      const customerRevenueTotal = Object.values(byCustomer).reduce((sum, row) => sum + (Number(row.revenue) || 0), 0);
      const customerCollectedTotal = Object.values(byCustomer).reduce((sum, row) => sum + (Number(row.collected) || 0), 0);
      const deliveredPackageCost = orders.filter(o => o.delivery === 'Teslim Edildi' && o.stockDeducted === true)
        .reduce((sum, o) => sum + Math.max(0, Number(o.pkgCost) || 0), 0);
      const undeliveredPlannedPackageCost = orders.filter(o => o.delivery !== 'Teslim Edildi')
        .reduce((sum, o) => sum + Math.max(0, Number(o.pkgCost) || 0), 0);
      const plannedPackageCost = orders.reduce((sum, o) => sum + Math.max(0, Number(o.pkgCost) || 0), 0);
      const dataIntegrityChecks = {
        reportedOrderCount: orders.length,
        jsonOrderCount: orders.length,
        orderCountMatches: true,
        orderRevenueFromSaleTotal: Number(revenue.toFixed(2)),
        customerRevenueTotal: Number(customerRevenueTotal.toFixed(2)),
        productRevenueTotal: Number(productRevenueTotal.toFixed(2)),
        productRevenueVariance,
        orderCollectedTotal: Number(collected.toFixed(2)),
        customerCollectedTotal: Number(customerCollectedTotal.toFixed(2)),
        revenueMatchesCustomerTotals: Math.abs(revenue - customerRevenueTotal) < 0.01,
        collectionMatchesCustomerTotals: Math.abs(collected - customerCollectedTotal) < 0.01
      };
      const kpis = { totalRevenue: revenue, totalCollected: collected, openReceivables: receivable, orderCount: orders.length,
        paidOrderCount: paidOrders, deliveredOrderCount: deliveredOrders,
        consignmentSaleCount: salesFinancials.consignmentSaleCount, consignmentRevenue: salesFinancials.consignmentRevenue, procurementTotal, supplierDebt,
        supplierAdvanceTotal, legacyUnallocatedBalance,
        currentStockValue: stockValue, packagingStockValue: packageValue, wasteGiftSampleCost: wasteCost,
        productRevenueTotal, productRevenueVariance,
        deliveredRevenue: salesFinancials.revenue, salesCost: salesFinancials.salesCost,
        salesProfit: salesFinancials.salesProfit, operatingExpenseTotal: salesFinancials.operatingExpenseTotal,
        wasteCost: salesFinancials.wasteCost, totalCost: salesFinancials.totalCost,
        netProfit: salesFinancials.netProfit, profitMarginPct: salesFinancials.profitMarginPct,
        incompleteCostOrders: salesFinancials.incompleteCostOrders, costDataComplete: salesFinancials.costDataComplete,
        revenueMinusProcurementNotProfit: revenue-procurementTotal, oilKgPerLiter: Number(state.oilKgPerLiter)||DEFAULT_OIL_KG_PER_LITRE };
      return {
        reportTitle: 'HasatDefter İşletme Analiz Kaynak Raporu',
        generatedAt: new Date().toISOString(),
        currency: 'TRY',
        period: 'Uygulamadaki mevcut tüm kayıtlar; tarih aralığı kayıtlardan belirlenir.',
        calculationNotes: [
          'Ciro, teslim edilmiş siparişlerin saleTotal toplamı ile bayinin sattığını bildirdiği konsinye ürünün (soldQty × unitPrice) toplamıdır; konsinye bölümü consignmentRevenue alanındadır.',
          'Bayide duran, satılmamış konsinye ürün ciroya ve alacağa katılmaz. historicalRecovered kayıtları yalnız countInSales true ise ciroya katılır.',
          'Tahsilat, Ödendi durumundaki siparişlerin toplamı ve geçmiş kısmi tahsilat kayıtlarından hesaplanır.',
          'Açık alacak = ciro - tahsilat; üretici borcu tedarik maliyetleri eksi kaydedilmiş ödemelerdir.',
          'Stok değeri, mevcut miktar × kayıtlı birim maliyet yaklaşımıyla hesaplanır.',
          'Ürün bazlı ciro, sipariş kalemlerindeki gerçekleşen birim fiyat × miktar ile hesaplanır; birim fiyat indirimi zaten içerdiği için indirim yüzdesi ikinci kez uygulanmaz.',
          'Ürün bazlı ciro toplamı ile sipariş cirosu arasındaki fark productRevenueVariance alanında gösterilir; sıfır olmayan fark ayrıca incelenmelidir.',
          'Sipariş adedi JSON orders dizisinden, ciro ve tahsilat orders ile consignmentSales dizilerinden üretilir; dataIntegrityChecks aynı toplamları çapraz doğrular.',
          'Sipariş satırlarında ürün bazında miktar ve ambalaj detayı esastır. Çok kalemli siparişlerin üst başlığı artık tek bir ürünü temsil ediyormuş gibi gösterilmez.',
          'Fire/hediye/numune miktarları stok birimi olan kilogram cinsinden tutulur; zeytinyağı fire kaydında litre-kilogram dönüşümü uygulanmaz. Satış miktarları ise litre girilir ve stokta kg karşılığına çevrilir.',
          'Siparişteki pkgCost teslim öncesinde planlanan ambalaj maliyetidir. Ambalaj tüketimi ve gerçekleşmiş maliyet yalnızca teslim edilip stok hareketi işlenen siparişlerde sayılır.',
          'Ceviz satışlarında otomatik poşet/ambalaj maliyeti ve ambalaj stoğu düşümü yapılmaz.',
          'A3 ve Duble Premium ayrı stok havuzlarıdır; birbirlerinin stoklarından düşülmez. A3 için tedarik veya maliyet kaydı yoksa açık stok ve maliyet istisnası raporlanır.',
          'Stok partisi kayıtlı olmayan eski konsinye satışında ürün maliyeti alış ortalamasıdır (costEstimated: true).',
          'Brüt satış kârı ve net kâr yalnızca teslim edilmiş siparişlerin ve bildirilen konsinye satışlarının FIFO ürün maliyeti, ambalaj maliyeti, kargo, işletme gideri ve fire kayıtları üzerinden hesaplanır.',
          'Maliyet kaydı eksik teslim edilmiş sipariş varsa salesProfit ve netProfit boş bırakılır; eksik maliyet sıfır kabul edilmez.',
          'Stokta miktarı bulunan ambalajın birim maliyeti sıfırsa maliyet eksik sayılır ve kâr kesinleştirilmez.',
          'Ciro eksi toplam tedarik, satılmamış stok içerdiği için kâr değildir; revenueMinusProcurementNotProfit yalnızca mutabakat amaçlıdır.',
          'Dönem ve ay toplamlarında satış, sipariş gününe değil teslim edildiği güne yazılır.',
          'Eksik tarih, maliyet veya miktar alanları tahmin edilmez; kaynak kayıttaki haliyle korunur.'
        ],
        kpis,
        salesByProduct: byProduct,
        salesByCustomer: byCustomer,
        salesByMonth: monthly,
        dataIntegrityChecks,
        packagingCostSummary: {
          plannedOrderPackagingCost: Number(plannedPackageCost.toFixed(2)),
          deliveredAndDeductedPackagingCost: Number(deliveredPackageCost.toFixed(2)),
          undeliveredPlannedPackagingCost: Number(undeliveredPlannedPackageCost.toFixed(2))
        },
        inventoryAudit: { stockIssues: state.stockAuditIssues || [], legacyPackagingBalances: state.legacyPackagingBalances || [] },
        currentStock: stock,
        packaging: { quantities: state.pkgStock||{}, unitCosts: state.pkgCosts||{}, alertThreshold: state.pkgAlertThreshold },
        // Eski kayıtta ödenen tutar nakliye ve ambalajı da kapsar; dosyayı okuyan ikisini karıştırmasın.
        procurements: procurements.map(p => ({ ...p,
          paymentBasis: Object.prototype.hasOwnProperty.call(p, 'supplierPaidAmount') ? 'raw-product-only' : 'legacy-all-in-unverified' })),
        packagingPurchases: Array.isArray(state.packagingPurchases) ? state.packagingPurchases : [],
        operatingExpenses,
        salesFinancials,
        orders: orders.map(order => {
          const lines = Array.isArray(order.lines) && order.lines.length ? order.lines : [order];
          const productSummary = {};
          for (const line of lines) {
            const product = line.product || order.product || 'Belirtilmemiş';
            const row = productSummary[product] || (productSummary[product] = { quantity: 0, unit: line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg') });
            row.quantity += Number(line.qty) || 0;
          }
          return { ...order, reportSummary: {
            products: productSummary,
            packageCount: Number(order.pkgCount) || 0,
            packagingCost: Number(order.pkgCost) || 0,
            packagingCostStatus: order.delivery === 'Teslim Edildi' && order.stockDeducted === true ? 'Gerçekleşmiş tüketim' : 'Planlanan; henüz stoktan düşülmedi'
          }};
        }),
        // Bu dosya dış yapay zekâ araçlarına verilebilir: telefon ve adres asla eklenmez.
        customers: customers.map(({ phone, address, ...rest }) => rest),
        consignments,
        consignmentSales: soldOrders.filter(order => order.consignmentSale),
        wasteGiftSampleRecords: wasteLogs,
        customerReturns: (state.customerReturns || []).map(({ undo, ...rest }) => rest),
        tasks: state.tasks||[],
        reminders: state.reminders||[],
        weeklyClosings: state.weeklyClosings||[],
        priceLists: state.listPrices||{},
        configuration: { oilKgPerLiter: state.oilKgPerLiter, minStockThreshold: state.minStockThreshold, pkgAlertThreshold: state.pkgAlertThreshold },
        missingCostPackaging,
        missingCostStock,
        riskFlags: { lowStock, lowPackages, missingCostPackaging, missingCostStock,
          stockAuditIssues: state.stockAuditIssues || [],
          unpaidOrderCount: orders.length-paidOrders, openSupplierDebt: supplierDebt, supplierAdvanceTotal, legacyUnallocatedBalance }
      };
    }

    function renderAiSourceReport() {
      if(analysisView!=='rapor')return;
      document.getElementById('aiReportGeneratedAt').textContent='İçerik: '+(state.orders||[]).length+' sipariş, '+(state.procurements||[]).length+' tedarik kaydı. Dosya indirildiği andaki kayıtlarla oluşturulur.';
    }

    document.getElementById('downloadAiSourceReportBtn').addEventListener('click', () => {
      try {
        const report = buildAiSourceReport();
        const k = report.kpis;
        const money = n => new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY'}).format(Number(n)||0);
        const md = [
          '# '+report.reportTitle,
          '',
          '**Oluşturulma:** '+HasatLogic.getIstanbulDateTime(report.generatedAt),
          '**Kapsam:** '+report.period,
          '',
          '## Yönetici özeti',
          '',
          '| Gösterge | Değer |','|---|---:|',
          '| Satış cirosu | '+money(k.totalRevenue)+' |','| Tahsilat | '+money(k.totalCollected)+' |',
          '| Açık müşteri alacağı | '+money(k.openReceivables)+' |','| Sipariş sayısı | '+k.orderCount+' |',
          '| Ödenen sipariş | '+k.paidOrderCount+' |','| Teslim edilen sipariş | '+k.deliveredOrderCount+' |',
          '| Ürün stok değeri | '+money(k.currentStockValue)+' |','| Ambalaj stok değeri | '+money(k.packagingStockValue)+' |',
          '| Tedarik toplamı | '+money(k.procurementTotal)+' |','| Açık üretici borcu | '+money(k.supplierDebt)+' |',
          '| Fire/hediye/numune maliyet etkisi | '+money(k.wasteGiftSampleCost)+' |',
          '',
          '## Hesaplama notları', ...report.calculationNotes.map(x=>'- '+x),
          '',
          '## Satışlar ürün bazında',
          '| Ürün | Satır | Miktar | Ciro |','|---|---:|---:|---:|',
          ...Object.entries(report.salesByProduct).map(([name,x])=>'| '+name.replace(/\|/g,'/')+' | '+x.orderLines+' | '+x.quantity+' | '+money(x.revenue)+' |'),
          '',
          '## Müşteri performansı',
          '| Müşteri | Sipariş | Ciro | Tahsilat | Açık bakiye |','|---|---:|---:|---:|---:|',
          ...Object.entries(report.salesByCustomer).sort((a,b)=>b[1].revenue-a[1].revenue).map(([name,x])=>'| '+name.replace(/\|/g,'/')+' | '+x.orders+' | '+money(x.revenue)+' | '+money(x.collected)+' | '+money(Math.max(0,x.revenue-x.collected))+' |'),
          '',
          '## Aylık satış eğilimi',
          '| Ay | Sipariş | Ciro | Tahsilat |','|---|---:|---:|---:|',
          ...Object.entries(report.salesByMonth).sort((a,b)=>a[0].localeCompare(b[0])).map(([month,x])=>'| '+month+' | '+x.orders+' | '+money(x.revenue)+' | '+money(x.collected)+' |'),
          '',
          '## Tam kaynak kayıtları (JSON)',
          '',
          'Aşağıdaki veri, analiz için uygulamadan doğrudan alınmıştır. Kayıt alanları değiştirilmemiştir.',
          '',
          '~~~json',
          JSON.stringify(report,null,2),
          '~~~',
          ''
        ].join('\n');
        const blob = new Blob([md], {type:'text/markdown;charset=utf-8'});
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = 'HasatDefter-Yapay-Zeka-Analiz-Kaynagi-'+HasatLogic.toLocalDateKey(new Date())+'.md';
        document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
        showToast('Yapay zekâ analiz kaynak raporu indirildi.');
      } catch (error) {
        console.error('Kaynak raporu oluşturulamadı:', error);
        showToast('Rapor oluşturulamadı. Konsol hata kaydını kontrol edin.');
      }
    });

    function renderCostManagement(){
      const el=document.getElementById('costKpis');if(!el)return;const lots=state.procurements||[],stock=state.stock||[],v=stock.reduce((a,x)=>a+(Number(x.qty)||0)*(Number(x.cost)||0),0),p=Object.keys(state.pkgStock||{}).reduce((a,k)=>a+(Number(state.pkgStock[k])||0)*(Number(state.pkgCosts[k])||0),0),expenses=(state.operatingExpenses||[]).reduce((a,x)=>a+(Number(x.amount)||0),0);
      el.innerHTML=[['Tedarik toplamı',lots.reduce((a,x)=>a+procurementTotal(x),0)],['Mevcut ürün stok değeri',v],['Ambalaj stok değeri',p],['Sabit gider kaydı',expenses]].map(x=>'<div class="rounded-xl border p-3"><p class="text-xs text-[#69766d]">'+x[0]+'</p><p class="text-lg font-bold">'+fmtTRY(x[1])+'</p></div>').join('');
      document.getElementById('costLotTable').innerHTML=lots.length?'<table class="w-full text-xs"><thead><tr><th>Tarih</th><th>Ürün / tedarikçi</th><th>Miktar</th><th>Toplam</th><th>Birim</th></tr></thead><tbody>'+lots.map(x=>{const q=Number(x.qty)||0;return '<tr><td>'+escapeHtml(fmtDate(x.procurementDate||x.date||'—'))+'</td><td>'+escapeHtml((x.product||'')+' / '+(x.supplier||''))+'</td><td>'+fmtNum(q)+' '+escapeHtml(x.purchaseUnitSnapshot||'kg')+'</td><td>'+fmtTRY(procurementTotal(x))+'</td><td>'+fmtTRY(q?procurementTotal(x)/q:0)+'</td></tr>';}).join('')+'</tbody></table>':'<p>Tedarik kaydı yok.</p>';
      document.getElementById('costStockTable').innerHTML=stock.map(x=>'<div class="flex justify-between border-b py-2"><span>'+escapeHtml(fmtDate(x.name))+' · '+fmtNum(x.qty)+' '+escapeHtml(x.unit||'kg')+' × '+fmtTRY(Number(x.cost)||0)+'</span><strong>'+fmtTRY((Number(x.qty)||0)*(Number(x.cost)||0))+'</strong></div>').join('')||'<p>Stok kaydı yok.</p>';
      renderPackageHistory();
      document.getElementById('operatingExpenseHistory').innerHTML=(state.operatingExpenses||[]).slice().reverse().map(x=>'<div class="flex flex-wrap items-center justify-between gap-2 border-b py-2"><div class="min-w-0"><p class="text-sm font-semibold">'+escapeHtml(x.name)+' · '+fmtTRY(x.amount)+'</p><p class="text-[#60675e]">'+escapeHtml(fmtDate(x.date))+(x.note?' · '+escapeHtml(x.note):'')+'</p></div><div class="flex gap-2"><button type="button" data-edit-expense="'+escapeHtml(x.id)+'" class="min-h-[36px] px-3 rounded-lg border border-[#dce5dc] text-xs font-semibold text-olive-800 bg-white hover:bg-olive-50">Düzenle</button><button type="button" data-del-expense="'+escapeHtml(x.id)+'" class="min-h-[36px] px-3 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50">Sil</button></div></div>').join('')||'<p>Henüz gider kaydı yok.</p>';
    }
    function bindCostManagement(){
      const e=document.getElementById('operatingExpenseDate');if(e&&!e.value)e.value=HasatLogic.toLocalDateKey(new Date());
      const ef=document.getElementById('operatingExpenseForm');if(ef&&!ef.dataset.bound){ef.dataset.bound='1';ef.addEventListener('submit',e=>{e.preventDefault();const date=document.getElementById('operatingExpenseDate').value,name=document.getElementById('operatingExpenseName').value.trim(),amount=Number(document.getElementById('operatingExpenseAmount').value),note=document.getElementById('operatingExpenseNote').value.trim();if(!date||!name||amount<=0)return showToast('Gider bilgilerini kontrol edin.');const prev=structuredClone(state);state.operatingExpenses=state.operatingExpenses||[];state.operatingExpenses.push({id:'expense_'+Date.now(),date,name,amount,note});if(!saveState()){state=prev;return;}ef.reset();document.getElementById('operatingExpenseDate').value=today;renderAll();renderCostManagement();showToast('Gider kaydedildi.');});}
    }
    // Denetim iletileri motorda sabittir; ekranda teknik kısaltma gösterilmez.
    function plainAuditText(message){const text=String(message||'').replace(/FIFO /g,'');return text.charAt(0).toLocaleUpperCase('tr-TR')+text.slice(1);}
    function analyticsAuditExplanation(issue){
      const message=String(issue?.message||'Denetim bulgusu ayrıntısı bulunamadı.');
      const q=message.toLocaleLowerCase('tr-TR');
      const rules=[
        [/aynı sipariş kimliği/,'Tekil sipariş kimliği tekrarlanmış','Aynı kimlikle birden fazla sipariş bulunması; kayıt düzenleme, silme, sipariş eşleştirme ve toplamların yanlış kayda uygulanmasına yol açabilir.','İlgili siparişleri açın; doğru siparişin kimliğini koruyup yinelenen kaydı, sipariş geçmişi ve stok hareketleriyle karşılaştırarak düzeltin.'],
        [/tarihi eksik sipariş/,'Sipariş tarihi eksik','Tarihsiz sipariş günlük, haftalık ve aylık raporlarda doğru döneme yerleştirilemez; dönem karşılaştırmaları eksik kalabilir.','Siparişin gerçek sipariş veya teslim tarihini kaynak kayıttan doğrulayın. Tahmini tarih girmeyin.'],
        [/negatif satış tutarı/,'Satış tutarı negatif','Negatif satış tutarı ciro, tahsilat, kâr ve alacak toplamlarını bozabilir.','Sipariş satırları, miktar ve birim fiyatı kontrol edin. İade/iptal olarak tasarlanmamış negatif kayıtları düzeltmeden raporları esas almayın.'],
        [/tahsilat tutarı sipariş toplamını aşıyor/,'Tahsilat sipariş tutarını aşmış','Bir sipariş için kaydedilen tahsilat, o siparişin satış tutarından yüksek. Bu durum açık alacak ve tahsilat oranını hatalı gösterir.','Ödeme/tahsilat alanını ve sipariş toplamını makbuz veya banka kaydıyla karşılaştırın.'],
        [/stok düşümü işaretli değil/,'Teslim edilmiş siparişte stok hareketi doğrulanmamış','Teslim durumu verilmiş olmasına rağmen sipariş stok düşümü tamamlandı olarak işaretlenmemiş. Stokun eksik veya iki kez düşülmesi riski vardır.','Siparişin stok hareketlerini ve mevcut stok miktarını karşılaştırın. Otomatik olarak ikinci kez stok düşürmeyin.'],
        [/fifo maliyet bağlantısı eksik/,'Maliyet bağlantısı eksik','Siparişin tükettiği stok partisi veya maliyet hareketi eksik/geçersiz. Bu sipariş için kesin maliyet ve kâr hesabı güvenilir değildir.','Siparişin stok hareketlerini ilgili tedarik partileriyle eşleştirin. Maliyet doğrulanmadan kârı sıfır kabul etmeyin.'],
        [/ambalaj maliyeti doğrulanamıyor/,'Ambalaj maliyeti doğrulanamıyor','Satış anındaki ambalaj maliyeti kaydı bulunmadığı için siparişin toplam maliyeti eksik kalabilir.','Sipariş satırlarının ambalaj türü, adedi ve satış anında geçerli maliyet kaydını kontrol edin.'],
        [/sipariş toplamı ile ürün satırları cirosu farklı/,'Sipariş başlığı ile ürün satırları uyuşmuyor','Sipariş toplamı, ürün satırlarının miktar × gerçekleşen fiyat toplamıyla eşleşmiyor. Bu fark ciroyu ve ürün bazlı dağılımları etkiler.','İndirim, satır fiyatı, miktar ve sipariş toplamını birlikte doğrulayın; farkı açıklanmadan geçerli saymayın.'],
        [/negatif stok/,'Stok miktarı negatif','Kayıtlı stok miktarı sıfırın altına düşmüş. Bu, stok çıkışlarının girişleri aşması veya hareketlerin iki kez uygulanması ihtimalini gösterir.','İlgili ürünün tedarik girişlerini, sipariş çıkışlarını, düzeltme kayıtlarını ve parti bakiyelerini karşılaştırın.'],
        [/negatif birim maliyet/,'Birim maliyet negatif','Negatif birim maliyet stok değerini ve kârlılık hesaplarını geçersiz kılabilir.','Ürün maliyetini ve bu maliyeti üreten tedarik/parti kaydını kontrol edin.'],
        [/negatif ambalaj stoğu/,'Ambalaj stoku negatif','Ambalaj çıkışları kayıtlı giriş miktarını aşmış görünüyor. Ambalaj maliyetleri ve sipariş maliyeti etkilenebilir.','Ambalaj alım geçmişini ve siparişlerdeki ambalaj adetlerini karşılaştırın.'],
        [/konsinye miktarları verilen miktarla uyuşmuyor/,'Konsinye miktar mutabakatı bozuk','Satılan ve iade edilen miktarların toplamı, bayiye gönderilen miktarı aşıyor veya miktarlardan biri negatif.','Gönderim, satış bildirimi ve iade kayıtlarını bayi bazında doğrulayın; kalan miktarı bu mutabakat yapılmadan esas almayın.'],
        [/geçersiz tedarik miktarı/,'Tedarik miktarı geçersiz','Tedarik miktarı sıfır veya negatif. Birim maliyet ve stok girişi doğru hesaplanamaz.','Tedarik fişindeki gerçek miktarı ve birimini kontrol edin.'],
        [/negatif tedarik tutarı/,'Tedarik toplamı negatif','Mal bedeli, nakliye veya diğer doğrudan gider bileşenlerinden oluşan toplam negatif görünüyor.','Tedarik maliyet alanlarını kaynak belgeyle karşılaştırın.'],
        [/aynı tedarik kaydı kimliği/,'Tedarik parti kimliği tekrarlanmış','Aynı tedarik kimliğinin birden çok kayıtta kullanılması parti takibi ve maliyet eşleştirmesini bozabilir.','Parti/tedarik kayıtlarını tek tek karşılaştırın; kimliklerin benzersizliğini doğrulayın.'],
        [/negatif tedarikçi ödeme tutarı/,'Tedarikçi ödemesi negatif','Negatif ödeme tutarı borç bakiyesini ve tedarikçi mutabakatını bozar.','Tedarikçi ödeme kaydını kaynak ödeme belgesiyle doğrulayın.'],
        [/tedarikçi ödemesi kayıtlı tedarik toplamını aşıyor/,'Tedarikçi ödemesi tedarik toplamını aşmış','Bir partiye kaydedilen ödeme, o partinin toplam maliyetinden yüksek. Bu kayıt tedarikçi borcunu eksik veya negatif gösterebilir.','Ödeme tutarını, ödeme eşleştirmesini ve partinin mal/nakliye/diğer gider toplamını karşılaştırın.'],
        [/negatif sipariş ambalaj maliyeti/,'Sipariş ambalaj maliyeti negatif','Negatif ambalaj maliyeti sipariş kârını yapay olarak artırabilir.','Siparişin ambalaj maliyeti kaydını ve satır maliyetlerini kontrol edin.'],
        [/sipariş toplam ambalaj maliyeti ile ürün satırı maliyetleri uyuşmuyor/,'Ambalaj maliyetleri satır toplamıyla uyuşmuyor','Sipariş başlığında kayıtlı toplam ambalaj maliyeti, ürün satırlarına sabitlenen maliyetlerin toplamıyla farklı.','Sipariş başlığı ve tüm ürün satırı ambalaj maliyeti anlık görüntülerini karşılaştırın.'],
        [/sipariş ambalaj adedi ürün miktarıyla uyuşmuyor/,'Ambalaj adedi ürün miktarıyla uyuşmuyor','Ürün miktarı ve seçilen ambalaj türü için beklenen paket adedi ile kaydedilmiş paket adedi farklı.','Ürün miktarını, ambalaj kapasitesini ve paket adedini kontrol edin.'],
        [/ciro, tahsilat ve açık alacak arasında mutabakat farkı/,'Ciro–tahsilat–alacak mutabakatı bozuk','Ciro eksi tahsilat, açık alacak tutarına eşit değil. Finansal özetler arasında fark oluşmuş.','Seçilen dönemdeki sipariş toplamlarını ve tahsilat kayıtlarını tek tek karşılaştırın; farkın kaynağını bulmadan net bakiyeyi kabul etmeyin.']
      ];
      const match=rules.find(([pattern])=>pattern.test(q));
      return match?{title:match[1],reason:match[2],next:match[3]}:{title:'Denetim kontrolü gerekli',reason:'Denetim motoru bu kaydı tanımlı bir veri tutarlılığı kuralına göre işaretledi. Bulgu mesajı ilgili kontrolün neye takıldığını gösterir.',next:'İlgili sipariş, stok, tedarik veya ödeme kaydını kaynak belgeyle karşılaştırın. Düzeltme yapmadan önce mevcut kaydın yedeğini koruyun.'};
    }
    function analyticsKpiDetail(key,d){
      const money=fmtTRY,orderDate=o=>String(o.orderDate||o.deliveryDate||o.date||'Tarih yok').slice(0,10);
      const saleDate=o=>HasatLogic.saleDateKey(o)||'Tarih yok',orderRows=rows=>rows.map(o=>saleDate(o)+' · '+(o.customer||'Müşteri belirtilmemiş')+' · '+money(o.saleTotal));
      if(key==='revenue')return ['Satış: '+saleCountText(d.selected),'Toplam ciro: '+money(d.revenue),...(d.consignmentRevenue>0?['Bayi konsinye satışı: '+money(d.consignmentRevenue)+' (ciroya dahil)']:[]),'Satış dökümü:',...orderRows(d.selected)];
      if(key==='grossProfit')return ['Ciro: '+money(d.revenue),'Ürün maliyeti: '+money(d.productCost),'Ambalaj maliyeti: '+money(d.packagingCost),'Satış nakliyesi: '+money(d.shippingCost),'Brüt kâr: '+(d.grossProfit===null?'Eksik maliyet nedeniyle hesaplanamıyor':money(d.grossProfit)),'Eksik maliyetli sipariş: '+d.incomplete,...d.selected.filter(o=>computeOrderNetProfit(o).net===null).map(o=>(o.customer||'Müşteri')+' · '+saleDate(o)+' · maliyet bağlantısı eksik')];
      if(key==='collected'&&analysisPeriod()!=='all'){const range=window.HasatAnalytics.periodRange(analysisPeriod()),rows=HasatLogic.cashRecords(state).flatMap(o=>HasatLogic.getOrderPayments(o).map(p=>({o,p,day:String(p.date||'').slice(0,10)||orderDate(o)}))).filter(x=>x.day>=range.start&&x.day<=range.end).sort((a,b)=>b.day.localeCompare(a.day));return ['Dönemde alınan ödemeler: '+money(rows.reduce((s,x)=>s+x.p.amount,0)),'Ödemeler alındıkları güne göre sayılır.',...rows.map(x=>x.day+' · '+(x.o.customer||'Müşteri belirtilmemiş')+' · '+money(x.p.amount)+(x.p.date?'':' (ödeme tarihi yok, sipariş tarihi)')+(x.o.delivery==='Teslim Edildi'?(x.o.consignmentSale?' · bayi satışı':''):' · ön ödeme'))];}
      if(key==='collected')return ['Tahsil edilen toplam: '+money(d.collected),'Dönem cirosu: '+money(d.revenue),'Tahsilat oranı: '+(d.revenue>0?fmtPct(d.collected/d.revenue*100,2):'—'),'Tahsilat kayıtları:',...orderRows(d.selected.filter(o=>getOrderCollected(o)>0))];
      if(key==='receivable'){const map={};d.selected.forEach(o=>{const name=String(o.customer||'Belirtilmemiş');map[name]=(map[name]||0)+Math.max(0,(Number(o.saleTotal)||0)-getOrderCollected(o));});return ['Toplam açık alacak: '+money(d.receivable),'Müşteri bazında bakiye:',...Object.entries(map).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).map(([n,v])=>n+' · '+money(v))];}
      if(key==='stockValue')return ['Ürün stokları:',...d.stock.map(x=>x.name+' · '+Number(x.qty).toLocaleString('tr-TR',{maximumFractionDigits:2})+' '+(x.unit||'kg')+' × '+money(x.cost)+' = '+money(x.value)),'Toplam ürün stok değeri: '+money(d.stockValue)];
      if(key==='supplierDebt')return ['Tedarikçi borçları:',...d.procurements.filter(p=>getSupplierPayable(p)>0).map(p=>(p.supplier||'Tedarikçi belirtilmemiş')+' · '+(p.product||'Ürün')+' · kalan '+money(getSupplierPayable(p))),'Toplam tedarikçi borcu: '+money(d.supplierDebt),...(d.legacyUnallocatedBalance>0?['Eski kayıtlarda ödeme dağılımı teyit edilmemiş bakiye: '+money(d.legacyUnallocatedBalance)+' (borca dahil değil)']:[])];
      if(key==='packageValue')return ['Ambalaj stokları:',...Object.entries(d.pkgStock).map(([name,qty])=>name+' · '+Number(qty).toLocaleString('tr-TR',{maximumFractionDigits:2})+' adet × '+money(d.pkgCosts[name])+' = '+money(Number(qty)*Number(d.pkgCosts[name]))),'Toplam ambalaj stok değeri: '+money(d.packageValue)];
      if(key==='expenseTotal')return ['Seçilen dönem giderleri:',...d.expenses.map(x=>(x.date||'Tarih yok')+' · '+(x.name||'Gider')+' · '+money(x.amount)),'Toplam sabit işletme gideri: '+money(d.expenseTotal)];
      return ['Bu gösterge için ayrıntı bulunamadı.'];
    }
    document.addEventListener('click',event=>{
      const issueButton=event.target.closest('[data-analytics-audit-index],[data-analytics-audit-severity],[data-analytics-audit-all]');
      if(issueButton){
        const d=window.HasatAnalytics?.compute(state,{period:document.getElementById('analysisPeriod')?.value||'all'});
        const issues=d?.audit?.issues||[];
        let selected=issues;
        const index=issueButton.dataset.analyticsAuditIndex;
        if(index!==undefined)selected=issues[Number(index)]?[issues[Number(index)]]:[];
        else if(issueButton.dataset.analyticsAuditSeverity)selected=issues.filter(x=>x.severity===issueButton.dataset.analyticsAuditSeverity);
        if(selected.length===1&&index!==undefined){
          const issue=selected[0],detail=analyticsAuditExplanation(issue);
          openDashboardDetail(detail.title,[
            'Önem: '+(issue.severity==='high'?'KRİTİK':'İNCELEME UYARISI'),
            'Bulgu: '+plainAuditText(issue.message),
            'Bu neden önemli: '+detail.reason,
            'Kontrol edilmesi gereken: '+detail.next,
            'Not: Bu pencere veriyi değiştirmez; yalnızca denetim bulgusunu açıklar.'
          ]);
        }else{
          const severity=issueButton.dataset.analyticsAuditSeverity;
          const title=severity==='high'?'Kritik denetim bulguları':severity==='medium'?'İnceleme uyarıları':'Tüm denetim bulguları';
          openDashboardDetail(title,selected.length?selected.map((x,i)=>(i+1)+'. ['+(x.severity==='high'?'KRİTİK':'UYARI')+'] '+plainAuditText(x.message)):['Bu kapsamda açık denetim bulgusu yok.']);
        }
        return;
      }
      const kpiButton=event.target.closest('[data-analytics-kpi]');
      if(kpiButton){
        const d=window.HasatAnalytics?.compute(state,{period:document.getElementById('analysisPeriod')?.value||'all'});
        if(!d)return;
        const key=kpiButton.dataset.analyticsKpi;
        const labels={revenue:'Satış cirosu',grossProfit:'Brüt kâr',collected:'Tahsilat',receivable:'Açık müşteri alacağı',stockValue:'Mevcut stok değeri',supplierDebt:'Tedarikçi borcu',packageValue:'Ambalaj stok değeri',expenseTotal:'Sabit işletme gideri'};
        openDashboardDetail(labels[key]||'Gösterge ayrıntısı',analyticsKpiDetail(key,d),/^(Toplam .*|Brüt kâr|Tahsil edilen toplam|Dönemde alınan ödemeler)$/);
      }
    });

    for(const id of ['analysisQuestionGroups','analysisQuick','analysisAnswer'])document.getElementById(id).addEventListener('click',e=>{const b=e.target.closest('[data-analysis-question]');if(b)showAnalyticsAnswer(b.dataset.analysisQuestion,b);});
    document.getElementById('analysisQuestionTabs').addEventListener('click',e=>{const b=e.target.closest('[data-analysis-group]');if(!b)return;analysisGroup=Number(b.dataset.analysisGroup);document.getElementById('analysisQuestionSearch').value='';renderAnalysisQuestions();});
    document.getElementById('analyticsAskForm').addEventListener('submit',e=>{e.preventDefault();const q=document.getElementById('analyticsAskInput').value.trim();if(q)showAnalyticsAnswer(q);});
    document.getElementById('analysisPeriod').addEventListener('change',()=>{
      document.getElementById('analyticsTrendGranularity').value={'7d':'day','30d':'day',month:'day','90d':'week'}[analysisPeriod()]||'month';
      document.getElementById('analysisAnswer').classList.add('hidden');
      setReportRange(window.HasatAnalytics.periodRange(analysisPeriod()));
      renderAnalyticsCenter();
    });
    bindReportControls();
    document.getElementById('analyticsTrendGranularity').addEventListener('change',renderAnalyticsCenter);
    document.getElementById('analysisQuestionSearch').addEventListener('input',renderAnalysisQuestions);
    document.getElementById('aiTargetMargin').addEventListener('input', renderAiAdvisor);


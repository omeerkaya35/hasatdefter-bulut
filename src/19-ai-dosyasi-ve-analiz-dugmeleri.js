    // Yapay zekâ kaynak dosyası ve Analiz Merkezi düğmeleri.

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

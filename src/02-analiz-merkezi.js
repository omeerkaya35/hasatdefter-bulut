    // Analiz Merkezi: bölümler, raporlar, sorular ve denetim açıklamaları.

    /* ---------- Analiz Merkezi ---------- */
    // Renkler renk körlüğü denetiminden geçti: zeytin = satış, altın = kâr/maliyet, kiremit = gecikme.
    const CHART_COLORS={olive:'#55802f',gold:'#cf8f2a',blue:'#2f7fb0',plum:'#8767b5',brick:'#b5533c'};
    let analyticsTrendChart=null,analysisView='ozet',analysisGroup=0;
    const analysisPeriod=()=>document.getElementById('analysisPeriod')?.value||'all';
    const inAnalysisPeriod=orders=>window.HasatAnalytics?window.HasatAnalytics.filterPeriod(orders,analysisPeriod()):orders;
    const compactMoney=value=>{const n=Math.abs(value),short=v=>v.toLocaleString('tr-TR',{maximumFractionDigits:1});return n>=1e6?'₺'+short(value/1e6)+' mn':n>=1000?'₺'+short(value/1000)+' bin':'₺'+short(value);};
    function applyChartTheme(){
      if(typeof Chart==='undefined')return false;
      const d=Chart.defaults;
      Object.assign(d.font,{family:"'Inter', system-ui, sans-serif",size:12});
      d.color='#5b6750';d.borderColor='rgba(75,92,68,.10)';d.animation.duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:450;
      Object.assign(d.plugins.legend.labels,{usePointStyle:true,pointStyle:'rectRounded',boxWidth:9,boxHeight:9,padding:16,color:'#3c4a32'});
      Object.assign(d.plugins.tooltip,{backgroundColor:'#24361a',titleColor:'#fff',bodyColor:'#edf3e9',padding:12,cornerRadius:10,usePointStyle:true,boxPadding:5});
      return true;
    }
    const chartScales=money=>({
      x:{grid:{display:false},border:{color:'#d5dcc8'},ticks:{maxRotation:0,autoSkip:true,autoSkipPadding:14}},
      y:{beginAtZero:true,border:{display:false},grid:{color:'rgba(75,92,68,.09)',drawTicks:false},ticks:{padding:8,maxTicksLimit:6,precision:0,callback:v=>money?compactMoney(v):v}}
    });
    const simpleTable=(heads,rows)=>'<table class="w-full text-sm"><thead><tr>'+heads.map((h,i)=>'<th class="py-2 '+(i?'text-right':'text-left')+'">'+escapeHtml(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((c,i)=>'<td class="py-2 '+(i?'text-right':'')+'">'+escapeHtml(String(c))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
    // Sıralı çubuk: ad ve tutar her zaman yazıyla da okunur, etiket kesilmez.
    function rankedBars(rows,empty){
      if(!rows.length)return '<p class="an-none">'+escapeHtml(empty)+'</p>';
      const max=Math.max(...rows.map(r=>r.value),0.01);
      return '<ul class="an-bars">'+rows.map(r=>{
        const tag=r.attr?'button type="button" '+r.attr:'div';
        return '<li><'+tag+' class="an-bar-row"><span class="an-bar-name">'+escapeHtml(r.name)+'</span><span class="an-bar-value">'+escapeHtml(r.text)+'</span><span class="an-track"><i style="width:'+Math.max(r.value>0?1.5:0,r.value/max*100).toFixed(1)+'%"></i></span><span class="an-bar-note">'+escapeHtml(r.note||'')+'</span></'+(r.attr?'button':'div')+'></li>';
      }).join('')+'</ul>';
    }
    const factLines=text=>String(text||'').split('\n').filter(line=>line.trim()).map(line=>{const i=line.indexOf(': ');return i>0&&i<70?'<div class="an-line"><span>'+escapeHtml(line.slice(0,i))+'</span><strong>'+escapeHtml(line.slice(i+2))+'</strong></div>':'<p>'+escapeHtml(line)+'</p>';}).join('');

    function setAnalysisView(view){
      analysisView=view;
      document.querySelectorAll('[data-analysis-view]').forEach(node=>node.classList.toggle('av-off',node.dataset.analysisView!==view));
      document.querySelectorAll('.an-tabs [data-analysis-tab]').forEach(node=>node.setAttribute('aria-pressed',String(node.dataset.analysisTab===view)));
      document.querySelector('.an-tabs [aria-pressed="true"]')?.scrollIntoView?.({block:'nearest',inline:'center'});
      renderAnalyticsCenter();
    }
    // Yalnızca açık bölüm çizilir; kapalı bölümler sayfayı yavaşlatmaz.
    function renderAnalyticsCenter(){
      if(!document.getElementById('analyticsKpis')||!window.HasatAnalytics)return;
      const d=window.HasatAnalytics.compute(state,{period:analysisPeriod()});
      const views={ozet:renderAnalysisOverview,satis:renderAnalysisSales,urun:renderAnalysisProducts,musteri:renderCustomerAnalytics,soru:renderAnalysisQuestions,rapor:renderAnalysisReport};
      (views[analysisView]||renderAnalysisOverview)(d);
    }
    function deltaHtml(now,before,label,neutral){
      if(before===null||before===undefined||now===null||!label)return '';
      if(!(before>0))return '<span class="an-delta">'+(before===0?'Önceki dönemde kayıt yok':'Önceki dönem: '+fmtTRY(before))+'</span>';
      const pct=(now-before)/before*100,flat=Math.abs(pct)<0.05,up=pct>0;
      return '<span class="an-delta '+(flat||neutral?'':up?'is-up':'is-down')+'"><b>'+(flat?'→ değişmedi':(up?'▲ ':'▼ ')+fmtPct(Math.abs(pct),1))+'</b> '+escapeHtml(label)+'</span>';
    }
    function renderAnalysisOverview(d){
      const period=analysisPeriod(),cmp=window.HasatAnalytics.comparison(state,{period}),openCount=d.selected.filter(o=>(Number(o.saleTotal)||0)-getOrderCollected(o)>0.01).length;
      const collected=period==='all'?d.collected:cmp.cash.total;
      const main=[
        ['revenue','Ciro',fmtTRY(d.revenue),deltaHtml(d.revenue,cmp.revenue,cmp.label)||d.selected.length+' teslimat'],
        ['grossProfit','Brüt kâr',d.grossProfit===null?'Maliyet eksik':fmtTRY(d.grossProfit),d.grossProfit===null?d.incomplete+' siparişin maliyeti tamamlanmalı':deltaHtml(d.grossProfit,cmp.grossProfit,cmp.label)||(d.grossMargin!==null?fmtPct(d.grossMargin,1)+' marj':'')],
        ['collected','Tahsilat',fmtTRY(collected),deltaHtml(collected,cmp.collected,cmp.label)||(d.revenue>0?'Cironun '+fmtPct(d.collectionRate,1)+' kadarı':'')],
        ['receivable','Açık alacak',fmtTRY(d.receivable),openCount?openCount+' siparişte ödeme bekleniyor':'Bekleyen ödeme yok']
      ];
      const side=[['stockValue','Ürün stoku',d.stockValue],['packageValue','Ambalaj stoku',d.packageValue],['supplierDebt','Tedarikçi borcu',d.supplierDebt],['expenseTotal','İşletme gideri',d.expenseTotal]];
      document.getElementById('analyticsKpis').innerHTML=main.map(x=>'<button type="button" data-analytics-kpi="'+x[0]+'" class="card an-kpi"><span class="an-kpi-label">'+x[1]+'</span><strong'+(x[2]==='Maliyet eksik'?' class="is-missing"':'')+'>'+x[2]+'</strong><span class="an-kpi-note">'+x[3]+'</span></button>').join('')+
        '<div class="card an-kpi-strip">'+side.map(x=>'<button type="button" data-analytics-kpi="'+x[0]+'"><span class="an-kpi-label">'+x[1]+'</span><strong>'+fmtTRY(x[2])+'</strong></button>').join('')+'</div>';
      const jobs=window.HasatAnalytics.priorities(state,{targetMargin:targetMargin()});
      document.getElementById('analyticsPriorities').innerHTML=jobs.slice(0,5).map(x=>'<li><button type="button" data-analysis-goto="'+escapeHtml(x.tab)+'"><span><strong>'+escapeHtml(x.title)+'</strong><small>'+escapeHtml(x.detail)+'</small></span><span class="an-go" aria-hidden="true">›</span></button></li>').join('')||'<li class="an-none">Şu anda acil görünen bir konu yok.</li>';
      const products=Object.values(d.productMap).sort((a,b)=>b.revenue-a.revenue),share=v=>d.revenue>0?fmtPct(v/d.revenue*100,1):'';
      document.getElementById('analyticsProductRows').innerHTML=rankedBars(products.slice(0,6).map(x=>({name:x.product,value:x.revenue,text:fmtTRY(x.revenue),note:share(x.revenue)+' · '+(x.unitMismatch?'farklı birimler':fmtNum(x.quantity)+' '+x.unit)})),'Bu dönemde teslim edilmiş satış yok.');
      const customers=Object.values(d.customers).sort((a,b)=>b.revenue-a.revenue);
      document.getElementById('analyticsCustomerRows').innerHTML=rankedBars(customers.slice(0,6).map(x=>({name:x.customer,value:x.revenue,text:fmtTRY(x.revenue),note:share(x.revenue)+' · '+x.orders+' teslimat'+(x.receivable>0?' · '+fmtTRY(x.receivable)+' açık':''),attr:'data-analytics-customer="'+escapeHtml(x.customer)+'"'})),'Bu dönemde teslim edilmiş satış yok.');
      renderAnalysisTrend(d,period);
    }
    function renderAnalysisTrend(d,period){
      const step=document.getElementById('analyticsTrendGranularity')?.value||'month',today=HasatLogic.toLocalDateKey(new Date()),range=window.HasatAnalytics.periodRange(period);
      const rows=window.HasatAnalytics.aggregateTrend(d.selected,step,{limit:step==='day'?31:step==='week'?14:12,fill:true,until:today,from:range?range.start:undefined}).map(bucket=>{
        const nets=bucket.orders.map(o=>computeOrderNetProfit(o).net);
        return {...bucket,profit:nets.includes(null)?null:nets.reduce((s,v)=>s+v,0)};
      });
      const missing=rows.filter(r=>r.profit===null).length,cell=v=>v===null?'Maliyet eksik':fmtTRY(v);
      document.getElementById('analyticsTrendNote').textContent=missing?missing+' dönemde maliyet eksik olduğu için kâr çubuğu yok.':'Ayrıntı için çubuğa dokunun';
      document.getElementById('analyticsTrendTable').innerHTML=simpleTable(['Dönem','Satış','Ciro','Satış kârı'],rows.map(r=>[r.label,r.orderCount,fmtTRY(r.revenue),cell(r.profit)]));
      document.getElementById('analyticsTrendEmpty').classList.toggle('hidden',rows.length>0);
      const canvas=document.getElementById('analyticsTrendChart');
      if(analyticsTrendChart){analyticsTrendChart.destroy();analyticsTrendChart=null;}
      if(!canvas||!rows.length||!applyChartTheme())return;
      const bar=(label,data,color)=>({label,data,backgroundColor:color,hoverBackgroundColor:color,borderRadius:4,borderSkipped:'start',maxBarThickness:26,categoryPercentage:.66,barPercentage:.88});
      analyticsTrendChart=new Chart(canvas,{type:'bar',data:{labels:rows.map(r=>r.label),datasets:[bar('Ciro',rows.map(r=>r.revenue),CHART_COLORS.olive),bar('Sipariş kârı',rows.map(r=>r.profit),CHART_COLORS.gold)]},
        options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},scales:chartScales(true),
          plugins:{legend:{position:'top',align:'start'},tooltip:{callbacks:{label:c=>' '+c.dataset.label+': '+cell(c.raw)}}},
          onClick:(event,elements)=>{
            const row=elements.length&&rows[elements[0].index];if(!row)return;
            openDashboardDetail(row.label,['Satış: '+saleCountText(row.orders),'Ciro: '+fmtTRY(row.revenue),'Sipariş kârı: '+cell(row.profit),...row.orders.map(o=>(HasatLogic.saleDateKey(o)||'Tarih yok')+' · '+(o.customer||'Müşteri belirtilmemiş')+' · '+fmtTRY(o.saleTotal))]);
          }}});
    }
    function renderAnalysisSales(d){
      const costs=[['Ürün maliyeti',d.productCost],['Ambalaj',d.packagingCost],['Satış kargosu',d.shippingCost]],late=[['İşletme giderleri',d.expenseTotal],['Fire, hediye, numune',d.wasteCost]];
      let left=d.revenue;const width=v=>d.revenue>0?Math.min(100,Math.max(0,v/d.revenue*100)):0;
      const total=(name,value,missing)=>'<div class="an-step is-total"><span>'+name+'</span><strong class="'+(value<0?'is-negative':'')+'">'+(value===null?missing:fmtTRY(value))+'</strong><span class="an-track"><i style="width:'+width(value||0).toFixed(1)+'%"></i></span></div>';
      const cost=([name,value])=>{left-=value;return '<div class="an-step"><span>'+name+'</span><strong>'+(value>0?'−'+fmtTRY(value):fmtTRY(0))+'</strong><span class="an-track"><i class="is-cost" style="margin-left:'+width(left).toFixed(1)+'%;width:'+Math.min(width(value),100-width(left)).toFixed(1)+'%"></i></span></div>';};
      document.getElementById('analyticsStatement').innerHTML=total('Ciro',d.revenue)+costs.map(cost).join('')+total('Brüt kâr',d.grossProfit,'Maliyet eksik')+late.map(cost).join('')+total('Net kâr',d.netProfit,d.periodWasteIncomplete?'Tarihsiz fire kaydı var':'Maliyet eksik')+
        (d.netMargin!==null?'<p class="an-note">Net marj '+fmtPct(d.netMargin,1)+'. Her 100 liralık satıştan '+fmtTRY(d.netMargin)+' kalıyor.</p>':d.incomplete?'<p class="an-note">'+d.incomplete+' siparişte ürün veya ambalaj maliyeti eksik; tamamlanınca kâr gösterilir.</p>':'');
      const today=HasatLogic.toLocalDateKey(new Date()),open=d.selected.map(o=>({o,left:Math.max(0,(Number(o.saleTotal)||0)-getOrderCollected(o))})).filter(x=>x.left>0.01),isLate=x=>/^\d{4}-\d{2}-\d{2}$/.test(x.o.dueDate||'')&&x.o.dueDate<today,sum=rows=>rows.reduce((s,x)=>s+x.left,0);
      const parts=[['Tahsil edildi',d.collected,'is-paid',''],['Bekliyor',sum(open.filter(x=>!isLate(x))),'is-open',open.filter(x=>!isLate(x)).length+' sipariş'],['Vadesi geçti',sum(open.filter(isLate)),'is-late',open.filter(isLate).length+' sipariş']];
      document.getElementById('analyticsPaymentStatus').innerHTML=d.revenue>0?'<p class="an-hero">'+fmtPct(d.collectionRate,1)+'<small>tahsil edildi</small></p><div class="an-split">'+parts.filter(p=>p[1]>0).map(p=>'<i class="'+p[2]+'" style="flex-grow:'+(p[1]/d.revenue*100).toFixed(2)+'"></i>').join('')+'</div><div class="an-lines">'+parts.map(p=>'<div class="an-line"><span><i class="an-key '+p[2]+'"></i>'+p[0]+(p[3]&&p[1]>0?' <small>'+p[3]+'</small>':'')+'</span><strong>'+fmtTRY(p[1])+'</strong></div>').join('')+'</div>'+(d.advanceCollected>0?'<p class="an-note">Teslim bekleyen siparişler için ayrıca '+fmtTRY(d.advanceCollected)+' ön ödeme alındı.</p>':''):'<p class="an-none">Bu dönemde teslim edilmiş satış yok.</p>';
      renderDailySalesAnalytics();
    }
    // Satış olmayan günler de çizilir; ödeme, sipariş gününe değil alındığı güne yazılır.
    function dailyAnalyticsRows(){
      const range=window.HasatAnalytics?.periodRange(analysisPeriod())||null,today=HasatLogic.toLocalDateKey(new Date()),inside=k=>!range||(k>=range.start&&k<=range.end);
      const days=new Map(HasatLogic.aggregateDailySales(salesOrders()).filter(r=>inside(r.date)).map(r=>[r.date,{...r,collected:0}]));
      const blank=date=>({date,revenue:0,salesCost:0,salesProfit:0,orderCount:0,collected:0,receivable:0,incompleteCostOrders:0});
      const orderDay=o=>String(o.orderDate||o.deliveryDate||o.date||o.createdAt||'').slice(0,10);
      for(const order of HasatLogic.cashRecords(state))for(const pay of HasatLogic.getOrderPayments(order)){
        const key=/^\d{4}-\d{2}-\d{2}/.test(pay.date||'')?pay.date.slice(0,10):orderDay(order);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(key)||!inside(key))continue;
        if(!days.has(key))days.set(key,blank(key));
        days.get(key).collected+=Number(pay.amount)||0;
      }
      const keys=[...days.keys()].sort();if(!keys.length)return [];
      const out=[],end=keys.at(-1)>today?keys.at(-1):today,cursor=new Date((range?range.start:keys[0])+'T12:00:00');
      for(let key=HasatLogic.toLocalDateKey(cursor);key<=end;cursor.setDate(cursor.getDate()+1),key=HasatLogic.toLocalDateKey(cursor))out.push(days.get(key)||blank(key));
      return out;
    }
    function renderDailySalesAnalytics(){
      const canvas=document.getElementById('dailySalesChart');if(!canvas||analysisView!=='satis')return;
      const metric=document.getElementById('dailyMetricSelect')?.value||'revenue',type=document.getElementById('dailyChartType')?.value||'bar';
      const configs={revenue:['Ciro','revenue',true,CHART_COLORS.olive],profit:['Satış kârı','salesProfit',true,CHART_COLORS.gold],cost:['Satış maliyeti','salesCost',true,CHART_COLORS.plum],orders:['Sipariş sayısı','orderCount',false,CHART_COLORS.olive],collected:['Alınan ödeme','collected',true,CHART_COLORS.blue],receivable:['Oluşan alacak','receivable',true,CHART_COLORS.brick]};
      const [label,key,isMoney,color]=configs[metric]||configs.revenue,rows=dailyAnalyticsRows(),show=v=>v===null?'Maliyet eksik':isMoney?fmtTRY(v):String(v);
      const active=rows.filter(r=>r[key]===null||r[key]!==0),missing=rows.filter(r=>r.salesProfit===null).length;
      document.getElementById('dailyAnalyticsNote').textContent=metric==='profit'&&missing?missing+' günde maliyet eksik olduğu için kâr çizilmedi.':active.length+' günde hareket var. Ayrıntı için grafiğe dokunun.';
      document.getElementById('dailySalesTable').innerHTML=simpleTable(['Tarih',label],active.slice().reverse().map(r=>[fmtDate(r.date),show(r[key])]));
      document.getElementById('dailySalesEmpty').classList.toggle('hidden',active.length>0);
      if(dailyAnalyticsChart){dailyAnalyticsChart.destroy();dailyAnalyticsChart=null;}
      if(!active.length||!applyChartTheme())return;
      dailyAnalyticsChart=new Chart(canvas,{type,data:{labels:rows.map(r=>r.date.slice(8,10)+'.'+r.date.slice(5,7)),datasets:[{label,data:rows.map(r=>r[key]),backgroundColor:type==='line'?color+'1f':color,borderColor:color,borderWidth:type==='line'?2:0,borderRadius:type==='bar'?4:0,maxBarThickness:22,fill:type==='line',tension:0,pointRadius:rows.length>45?0:3,pointHoverRadius:6,spanGaps:false}]},
        options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},scales:chartScales(isMoney),plugins:{legend:{display:false},tooltip:{callbacks:{title:items=>fmtDate(rows[items[0].dataIndex].date),label:c=>' '+label+': '+show(c.raw)}}},
          onClick:(event,elements)=>{
            const row=elements.length&&rows[elements[0].index];if(!row)return;
            const orders=salesOrders().filter(o=>HasatLogic.saleDateKey(o)===row.date);
            openDashboardDetail(row.date+' · '+label,[label+': '+show(row[key]),'Satış: '+saleCountText(orders),...orders.map(o=>(o.customer||'Müşteri belirtilmemiş')+' · '+fmtTRY(o.saleTotal))]);
          }}});
    }
    function renderAnalysisProducts(){
      renderAnalyticsSummary();
      document.getElementById('analyticsStockRows').innerHTML=rankedBars(window.HasatAnalytics.stockByProduct(state).map(x=>({name:x.product,value:x.value,text:fmtTRY(x.value),note:fmtNum(x.qty)+' '+x.unit+' · '+x.batches+' parti'+(x.days===null?'':' · yaklaşık '+x.days+' gün yeter')})),'Stokta ürün yok.');
      renderAiAdvisor();
    }
    const targetMargin=()=>Math.max(5,Math.min(70,parseFloat(document.getElementById('aiTargetMargin')?.value)||25));
    function renderAiAdvisor(){
      const box=document.getElementById('aiPricingBox');if(!box||!window.HasatAnalytics)return;
      const rows=window.HasatAnalytics.pricing(state,{targetMargin:targetMargin()});
      box.innerHTML=rows.length?'<div class="overflow-x-auto">'+simpleTable(['Ürün','Maliyet','Bugünkü fiyat','Marj','Hedef fiyat'],rows.map(x=>[x.product+' ('+x.unit+')',fmtTRY(x.cost)+(x.packageKnown?'':'*'),x.price>0?fmtTRY(x.price):'—',x.margin===null?'—':fmtPct(x.margin,1),fmtTRY(x.target)]))+'</div><p class="an-note">İşletme giderleri maliyete dahil değildir.'+(rows.some(x=>!x.packageKnown)?' * Henüz satışı olmadığı için ambalaj ve kargo eklenemedi.':'')+'</p>':'<p class="an-none">Stokta maliyeti bilinen ürün yok.</p>';
    }
    function renderAnalysisReport(d){
      const a=d.audit,health={risk:'Önemli kayıt tutarsızlıkları var',attention:'Bakılması gereken kayıtlar var',good:'Kayıtlarda sorun görünmüyor'};
      document.getElementById('analyticsHealthBanner').className='an-health is-'+a.health;
      document.getElementById('analyticsHealthTitle').textContent=health[a.health]||health.good;
      document.getElementById('analyticsHealthText').textContent=a.checkedOrders+' sipariş, '+d.procurements.length+' tedarik ve '+d.stock.length+' stok kaydı kontrol edildi.';
      document.getElementById('analyticsHealthCounts').innerHTML=[['high','kritik'],['medium','uyarı']].filter(x=>a.counts[x[0]]).map(x=>'<button type="button" data-analytics-audit-severity="'+x[0]+'">'+a.counts[x[0]]+' '+x[1]+'</button>').join('');
      document.getElementById('analyticsAuditBadge').textContent=a.issues.length+' bulgu';
      document.getElementById('analyticsAuditRows').innerHTML=(a.issues.length?'<ul class="an-todo">'+a.issues.slice(0,6).map((x,i)=>'<li><button type="button" data-analytics-audit-index="'+i+'"><span><small class="'+(x.severity==='high'?'is-high':'is-medium')+'">'+(x.severity==='high'?'Kritik':'Uyarı')+'</small><strong>'+escapeHtml(plainAuditText(x.message))+'</strong></span><span class="an-go" aria-hidden="true">›</span></button></li>').join('')+'</ul>':'')+(a.issues.length>6?'<button type="button" class="an-link" data-analytics-audit-all>Tüm '+a.issues.length+' bulguyu gör</button>':'');
      renderReport();renderAiSourceReport();
    }
    // Raporlar: satırlar HasatAnalytics.report'tan gelir; ekran, PDF ve Excel aynı veriyi gösterir.
    const REPORT_SCREEN_ROWS=40;
    const reportCell=(value,kind)=>value===null||value===undefined||value===''?(kind==='text'?'':'—'):kind==='money'?fmtTRY(value):kind==='qty'?fmtNum(value,3):kind==='int'?fmtNum(value,0):kind==='date'?fmtDate(value):String(value);
    const reportNumeric=kind=>['money','qty','int'].includes(kind);
    function currentReport(){
      const value=id=>document.getElementById(id)?.value||'',from=value('reportFrom'),to=value('reportTo');
      if(!window.HasatAnalytics||(from&&to&&from>to))return null;
      return window.HasatAnalytics.report(state,{type:value('reportType')||'ozet',from,to});
    }
    function reportTables(report,limit){
      const row=(cells,columns,tag)=>'<tr>'+cells.map((c,i)=>'<'+tag+(reportNumeric(columns[i].kind)?' class="is-num"':'')+'>'+escapeHtml(reportCell(c,columns[i].kind))+'</'+tag+'>').join('')+'</tr>';
      return report.sections.map(s=>'<section class="rp-section"><h4>'+escapeHtml(s.heading)+'</h4>'+(!s.rows.length?'<p class="an-none">Kayıt yok.</p>':
        '<div class="overflow-x-auto"><table class="rp-table"><thead><tr>'+s.columns.map(c=>'<th'+(reportNumeric(c.kind)?' class="is-num"':'')+'>'+escapeHtml(c.label)+'</th>').join('')+'</tr></thead><tbody>'+s.rows.slice(0,limit).map(r=>row(r,s.columns,'td')).join('')+
        (s.total?row(s.total.map((c,i)=>c===null?'':c),s.columns.map((c,i)=>!s.total[i]&&s.total[i]!==0&&i<s.total.length-1?{kind:'text'}:c),'td').replace('<tr>','<tr class="rp-total">'):'')+'</tbody></table></div>'+
        (s.rows.length>limit?'<p class="an-note">İlk '+limit+' satır gösteriliyor. '+fmtNum(s.rows.length,0)+' satırın tamamı PDF ve Excel’de yer alır.</p>':''))+'</section>').join('');
    }
    const reportTotals=report=>report.totals.map(([label,value,kind])=>[label,value===null?'Hesaplanamadı':reportCell(value,kind)]);
    // Muhasebeciye aylık dosya: son 12 ay listelenir, geçen ay seçili gelir.
    const monthRange=key=>{const [y,m]=key.split('-').map(Number);return {start:key+'-01',end:HasatLogic.toLocalDateKey(new Date(y,m,0))};};
    function fillAccountantMonths(){
      const select=document.getElementById('accountantMonth'),current=HasatLogic.toLocalDateKey(new Date()).slice(0,7);
      if(select.dataset.current===current)return;
      const [y,m]=current.split('-').map(Number),months=Array.from({length:12},(_,i)=>HasatLogic.toLocalDateKey(new Date(y,m-1-i,1)).slice(0,7));
      const name=key=>new Date(Number(key.slice(0,4)),Number(key.slice(5))-1,1).toLocaleDateString('tr-TR',{month:'long',year:'numeric'});
      select.innerHTML=months.map((key,i)=>'<option value="'+key+'">'+name(key)+(i?'':' (sürüyor)')+'</option>').join('');
      select.value=months[1];select.dataset.current=current;
    }
    function downloadReportWorkbook(report,name){
      if(!report.sections.some(s=>s.rows.length)){showToast('Bu dönemde kayıt yok, dosya indirilmedi.');return;}
      downloadBlob('hasatdefter-muhasebe-'+name+'.xlsx',new Blob([window.HasatAnalytics.reportWorkbook(report)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      showToast('Muhasebe dosyası indirildi.');
    }
    function renderReport(){
      const host=document.getElementById('reportBody');if(!host||analysisView!=='rapor')return;
      fillAccountantMonths();
      const report=currentReport();
      document.getElementById('reportPeriod').textContent=report?report.period:'';
      if(!report){host.innerHTML='<p class="an-note is-warn">Başlangıç tarihi bitişten sonra olamaz.</p>';return;}
      host.innerHTML='<div class="rp-totals">'+reportTotals(report).map(([label,value])=>'<div><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join('')+'</div>'+
        report.notes.map(n=>'<p class="an-note is-warn">'+escapeHtml(n)+'</p>').join('')+report.info.map(n=>'<p class="an-note">'+escapeHtml(n)+'</p>').join('')+reportTables(report,REPORT_SCREEN_ROWS);
    }
    function reportForOutput(){
      const report=currentReport();if(!report)showToast('Başlangıç tarihi bitişten sonra olamaz.');
      return report;
    }
    function setReportRange(range){
      document.getElementById('reportFrom').value=range?range.start:'';document.getElementById('reportTo').value=range?range.end:'';
      renderReport();
    }
    function bindReportControls(){
      ['reportType','reportFrom','reportTo'].forEach(id=>document.getElementById(id).addEventListener('change',renderReport));
      document.getElementById('reportLastMonth').addEventListener('click',()=>{const now=new Date(),key=HasatLogic.toLocalDateKey;setReportRange({start:key(new Date(now.getFullYear(),now.getMonth()-1,1)),end:key(new Date(now.getFullYear(),now.getMonth(),0))});});
      document.getElementById('accountantExcelBtn').addEventListener('click',()=>{const key=document.getElementById('accountantMonth').value,range=monthRange(key);downloadReportWorkbook(window.HasatAnalytics.report(state,{type:'muhasebe',from:range.start,to:range.end}),key);});
      document.getElementById('accountantViewBtn').addEventListener('click',()=>{document.getElementById('reportType').value='muhasebe';setReportRange(monthRange(document.getElementById('accountantMonth').value));document.getElementById('reportBody').closest('.card')?.scrollIntoView({behavior:'smooth',block:'start'});});
      document.getElementById('reportPrintBtn').addEventListener('click',()=>{const report=reportForOutput();if(report)printDocument(report.title,'',()=>'<div class="print-report">'+printTotals(reportTotals(report))+[...report.notes,...report.info].map(n=>'<p>'+escapeHtml(n)+'</p>').join('')+reportTables(report,Infinity)+'</div>',[],'Dönem: '+report.period);});
      document.getElementById('reportCsvBtn').addEventListener('click',()=>{
        const report=reportForOutput();if(!report)return;
        if(report.type==='muhasebe'){downloadReportWorkbook(report,[document.getElementById('reportFrom').value,document.getElementById('reportTo').value].filter(Boolean).join('_')||'tum-kayitlar');return;}
        const decimal=(v,digits)=>String(Number((Number(v)||0).toFixed(digits))).replace('.',','),cell=(v,kind)=>v===null||v===undefined||v===''?'':reportNumeric(kind)?decimal(v,kind==='money'?2:3):kind==='date'?fmtDate(v):v;
        const rows=[['HasatDefter · '+report.title],['Dönem',report.period],...report.totals.map(([label,v,kind])=>[label,v===null?'Hesaplanamadı':cell(v,kind)]),...report.notes.map(n=>['Not',n])];
        report.sections.forEach(s=>rows.push([],[s.heading],s.columns.map(c=>c.label),...[...s.rows,...(s.total?[s.total]:[])].map(r=>r.map((v,i)=>cell(v,s.columns[i].kind)))));
        downloadCsv('hasatdefter-'+report.type+'-raporu-'+HasatLogic.toLocalDateKey(new Date())+'.csv',rows);
        showToast('Rapor Excel dosyası olarak indirildi.');
      });
      document.getElementById('reportCopyBtn').addEventListener('click',()=>{const report=reportForOutput();if(report)copyText(['HasatDefter · '+report.title,'Dönem: '+report.period,...reportTotals(report).map(x=>x.join(': ')),...report.notes,...report.info].join('\n'),'Rapor özeti kopyalandı.');});
    }

    const ANALYTICS_FAVORITES=['Şu anda işletmemde en acil çözmem gereken üç konu nedir?','Geçen aya göre satış cirom ne kadar değişti?','Ürün bazında brüt kârım ne kadar?','Hangi müşterilerin ödenmemiş borcu var?','Stoklarım mevcut satış hızımla kaç gün yeter?'];
    const questionButton=(q,cls)=>'<button type="button" data-analysis-question="'+escapeHtml(q)+'" class="'+cls+'" aria-expanded="false">'+escapeHtml(q)+'</button>';
    function renderAnalysisQuestions(){
      const host=document.getElementById('analysisQuestionGroups');if(!host)return;
      // Liste hesap motorundan gelir: hesabı olmayan soru ekrana çıkmaz.
      const groups=window.HasatAnalytics?.questionGroups?.()||[],term=(document.getElementById('analysisQuestionSearch')?.value||'').trim().toLocaleLowerCase('tr');
      const found=term?groups.map(g=>({...g,questions:g.questions.filter(q=>q.toLocaleLowerCase('tr').includes(term))})).filter(g=>g.questions.length):groups.slice(analysisGroup,analysisGroup+1);
      document.getElementById('analysisQuestionCount').textContent=term?found.reduce((s,g)=>s+g.questions.length,0)+' soru bulundu':groups.reduce((s,g)=>s+g.questions.length,0)+' soru, '+groups.length+' konu';
      document.getElementById('analysisQuestionTabs').innerHTML=groups.map((g,i)=>'<button type="button" data-analysis-group="'+i+'" aria-pressed="'+(!term&&i===analysisGroup)+'">'+escapeHtml(g.name)+'</button>').join('');
      host.innerHTML=found.map(g=>(term?'<h4>'+escapeHtml(g.name)+'</h4>':'')+'<div class="an-questions">'+g.questions.map(q=>questionButton(q,'an-question')).join('')+'</div>').join('')||'<p class="an-none">Bu aramaya uyan soru yok. Sorunuzu yukarıdaki kutuya yazabilirsiniz.</p>';
      document.getElementById('analysisQuick').innerHTML=ANALYTICS_FAVORITES.map(q=>questionButton(q,'')).join('');
    }
    function analysisAnswerHtml(question){
      if(!window.HasatAnalytics)return '<p>Analiz bileşeni yüklenemedi. Sayfayı yenileyin.</p>';
      let r;
      try{r=window.HasatAnalytics.answer(question,state,{period:analysisPeriod(),targetMargin:targetMargin()});}
      catch(error){console.error('Analiz hatası:',error);return '<p>Bu soru hesaplanamadı. Kayıtlarınız değişmedi.</p>';}
      if(r.status==='unsupported')return '<p class="an-answer-title">Bu soruyu henüz yanıtlayamıyorum</p><p>Yanlış bir rakam göstermemek için tahmin yürütülmedi.'+(r.suggestions.length?' Şunlardan biri işinizi görebilir:':'')+'</p><div class="an-chips">'+r.suggestions.map(q=>questionButton(q,'')).join('')+'</div>';
      const value=String(r.value||'—'),status={partial:'Kısmi sonuç',incomplete:'Veri eksik',error:'Hata'}[r.status];
      return '<div class="an-answer-top"><p class="an-answer-title">'+escapeHtml(r.title||question)+'</p><span class="an-badge">'+escapeHtml(r.periodLabel||'')+'</span>'+(status?'<span class="an-badge is-warn">'+status+'</span>':'')+'</div>'+
        (value.includes('\n')||(value.includes(': ')&&value.length>44)?'<div class="an-lines">'+factLines(value)+'</div>':'<p class="an-answer-value'+(value.length>32?' is-text':'')+'">'+escapeHtml(value)+'</p>')+
        (r.detail?'<div class="an-lines is-soft">'+factLines(r.detail)+'</div>':'')+
        (r.formula?'<p class="an-note">Hesap: '+escapeHtml(r.formula)+'</p>':'')+
        (r.dataQuality?.critical?'<p class="an-note is-warn">'+r.dataQuality.critical+' kritik kayıt tutarsızlığı var; Rapor bölümünden inceleyin.</p>':'');
    }
    function showAnalyticsAnswer(question,anchor){
      const box=document.getElementById('analysisAnswer'),inline=!!anchor&&typeof anchor.insertAdjacentElement==='function'&&!!anchor.closest?.('.an-questions'),wasOpen=inline&&anchor.getAttribute('aria-expanded')==='true';
      document.querySelectorAll('[data-analysis-answer-inline]').forEach(node=>node.remove());
      document.querySelectorAll('[data-analysis-question][aria-expanded="true"]').forEach(node=>node.setAttribute('aria-expanded','false'));
      box.classList.add('hidden');
      if(wasOpen)return;
      if(!inline){box.classList.remove('hidden');box.innerHTML=analysisAnswerHtml(question);return;}
      const card=document.createElement('div');
      card.dataset.analysisAnswerInline='true';card.className='an-answer';card.setAttribute('aria-live','polite');card.innerHTML=analysisAnswerHtml(question);
      anchor.insertAdjacentElement('afterend',card);anchor.setAttribute('aria-expanded','true');
      card.scrollIntoView?.({block:'nearest'});
    }
    document.addEventListener('click',event=>{
      const customer=event.target.closest('[data-analytics-customer]');
      if(customer){
        const name=customer.dataset.analyticsCustomer,key=HasatLogic.customerKey(name),orders=window.HasatAnalytics.compute(state,{period:analysisPeriod(),skipAudit:true}).selected.filter(o=>HasatLogic.customerKey(String(o.customer||'').trim()||'Belirtilmemiş')===key),sum=fn=>orders.reduce((s,o)=>s+fn(o),0);
        openDashboardDetail(name,['Satış: '+saleCountText(orders),'Ciro: '+fmtTRY(sum(o=>Number(o.saleTotal)||0)),'Tahsilat: '+fmtTRY(sum(getOrderCollected)),'Açık bakiye: '+fmtTRY(sum(o=>Math.max(0,(Number(o.saleTotal)||0)-getOrderCollected(o)))),...orders.map(o=>{const net=computeOrderNetProfit(o).net;return (HasatLogic.saleDateKey(o)||'Tarih yok')+' · '+fmtTRY(o.saleTotal)+' · '+(net===null?'maliyet eksik':'kâr '+fmtTRY(net));})]);
        return;
      }
      const tab=event.target.closest('[data-analysis-tab]');
      if(tab){setAnalysisView(tab.dataset.analysisTab);if(!tab.closest('.an-tabs'))window.scrollTo({top:0});return;}
      const go=event.target.closest('[data-analysis-goto]');
      if(go){if(go.dataset.analysisGoto==='audit')setAnalysisView('rapor');else switchTab(go.dataset.analysisGoto);window.scrollTo({top:0});}
    });
    function customerAnalyticsRows(){const sold=inAnalysisPeriod(salesOrders());return(state.customers||[]).filter(c=>String(c.note||'').trim()!=='Bayi').map(c=>{const key=HasatLogic.customerKey(c.name),os=sold.filter(o=>HasatLogic.customerKey(o.customer)===key&&!o.dealerSale),revenue=os.reduce((s,o)=>s+(Number(o.saleTotal)||0),0),collected=os.reduce((s,o)=>s+getOrderCollected(o),0),discount=os.length?os.reduce((s,o)=>s+computeOrderNetProfit(o).discountPct,0)/os.length:0,groups=(state.customerGroups||[]).filter(g=>(g.members||[]).includes(c.name)).map(g=>g.name);return{name:c.name,note:String(c.note||c.region||'').trim(),groups,orders:os.length,revenue,collected,receivable:Math.max(0,revenue-collected),discount};});}
    function bindCustomerAnalyticsControls(){const ids={customerAnalyticsSearch:'search',customerAnalyticsFilter:'filter',customerAnalyticsGroupFilter:'group',customerAnalyticsSort:'sort',customerAnalyticsDirection:'direction'};Object.entries(ids).forEach(([id,k])=>{const e=document.getElementById(id);if(!e||e.dataset.sortBound)return;e.dataset.sortBound='1';['input','change'].forEach(t=>e.addEventListener(t,()=>{customerViewState[k]=e.value;renderCustomerAnalytics();}));});}
    function renderCustomerAnalytics() {
      const cBody=document.getElementById('customerAnalyticsBody');
      if(cBody){bindCustomerAnalyticsControls();const rows=customerAnalyticsRows();const groupSelect=document.getElementById('customerAnalyticsGroupFilter');if(groupSelect){const selected=customerViewState.group||'all';const groups=[...new Set((state.customerGroups||[]).map(g=>String(g.name||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'tr'));groupSelect.innerHTML='<option value="all">Tüm özel gruplar</option>'+groups.map(g=>`<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');groupSelect.value=groups.includes(selected)?selected:'all';customerViewState.group=groupSelect.value;}const q=(customerViewState.search||'').trim().toLocaleLowerCase('tr');let cs=rows.filter(c=>{const f=customerViewState.filter,g=customerViewState.group||'all',searchable=[c.name,c.note,...c.groups].join(' ').toLocaleLowerCase('tr');return(!q||searchable.includes(q))&&(g==='all'||c.groups.includes(g))&&(f==='all'||(f==='orders'&&c.orders>0)||(f==='receivable'&&c.receivable>0)||(f==='noorders'&&c.orders===0));});const k=customerViewState.sort,d=customerViewState.direction==='asc'?1:-1;cs.sort((x,y)=>k==='name'?x.name.localeCompare(y.name,'tr')*d:((x[k]||0)-(y[k]||0))*d);const count=document.getElementById('customerAnalyticsCount');if(count)count.textContent=cs.length+' müşteri gösteriliyor. Not / Bölge alanı müşteri kartındaki kayıtla, gruplar ise Müşteri Grupları tanımlarıyla eşleştirilir.';cBody.innerHTML=cs.map(c=>`<tr><td class="py-2 pr-3 font-medium">${escapeHtml(c.name)}</td><td class="py-2 px-2">${escapeHtml(c.note||'—')}</td><td class="py-2 px-2">${c.groups.length?c.groups.map(g=>`<span class="inline-block mr-1 mb-1 rounded-full bg-[#edf1ec] px-2 py-0.5">${escapeHtml(g)}</span>`).join(''):'—'}</td><td class="py-2 px-2 text-right">${c.orders}</td><td class="py-2 px-2 text-right">${fmtTRY(c.revenue)}</td><td class="py-2 px-2 text-right">${fmtPct(c.discount)}</td><td class="py-2 px-2 text-right">${fmtTRY(c.collected)}</td><td class="py-2 pl-2 text-right font-semibold ${c.receivable>0?'text-amberwarm-700':'text-olive-800'}">${fmtTRY(c.receivable)}</td></tr>`).join('')||'<tr><td colspan="8" class="py-3 text-xs text-[#60675e]">Filtreye uygun müşteri yok.</td></tr>';}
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

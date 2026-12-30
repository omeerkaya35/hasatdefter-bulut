(function(root,factory){const api=factory(root.HasatLogic||{});if(typeof module==='object'&&module.exports)module.exports=api;root.HasatAnalytics=api;})(typeof globalThis!=='undefined'?globalThis:this,function(L){
'use strict';
const N=v=>Number.isFinite(Number(v))?Number(v):0,A=v=>Array.isArray(v)?v:[],M=v=>Math.round((N(v)+Number.EPSILON)*100)/100;
const pctText=v=>'%'+N(v).toLocaleString('tr-TR',{minimumFractionDigits:1,maximumFractionDigits:1});
const norm=s=>String(s||'').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').trim();
// orderDay: siparişin alındığı gün. date: satışlarda teslim günü (HasatLogic.saleDateKey), diğer kayıtlarda kendi günü.
const orderDay=o=>{const explicit=String(o&&(o.orderDate||o.deliveryDate||o.date||(o.createdAt||'').slice(0,10))||'').slice(0,10);if(explicit)return explicit;const match=String(o&&o.id||'').match(/^w_(\d{13})$/);if(!match)return '';const created=new Date(Number(match[1]));return Number.isNaN(created.getTime())?'':created.getFullYear()+'-'+String(created.getMonth()+1).padStart(2,'0')+'-'+String(created.getDate()).padStart(2,'0');};
const lines=o=>A(o&&o.lines).length?o.lines:[o||{}], delivered=o=>o&&o.delivery==='Teslim Edildi';
const promised=o=>typeof L.promisedDay==='function'?L.promisedDay(o):'';
const date=o=>delivered(o)&&typeof L.saleDateKey==='function'&&L.saleDateKey(o)||orderDay(o);
const paid=o=>typeof L.getOrderCollected==='function'?L.getOrderCollected(o):(o&&o.payment==='Ödendi'?N(o.saleTotal):Math.min(N(o&&o.saleTotal),N(o&&o.collectedAmount)||N(o&&o.legacyPartialCollectedAmount)));const supplierKey=s=>String(s||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('tr-TR');
const appliedAdvance=p=>M(A(p&&p.supplierAdvanceApplications).reduce((sum,app)=>sum+Math.max(0,N(app&&app.amount)),0));
const advanceUseMap=rows=>{const map=new Map();A(rows).forEach(target=>A(target&&target.supplierAdvanceApplications).forEach(app=>{const id=String(app&&app.sourceProcurementId||'').trim();if(id)map.set(id,M((map.get(id)||0)+Math.max(0,N(app&&app.amount))));}));return map;};

const product=s=>{const x=norm(s);if(x==='zeytinyagi'||x==='zeytinyagi (natürel sizma)')return 'Zeytinyağı';if(x==='ceviz')return 'Ceviz';if(x==='kuru incir a3'||x==='incir a3'||x==='a3')return 'Kuru İncir A3';if(x==='kuru incir duble premium')return 'Kuru İncir Duble Premium';return String(s||'Diğer').trim();};
// Satış listesi teslim edilen siparişler ile bayinin bildirdiği konsinye satışlarıdır (app-logic türetir);
// para listesi, bayinin henüz satmadığı ürün için peşin ödediğini de içerir. Denetim ve parti izleme kayıtların kendisine bakar.
const soldRecords=state=>typeof L.salesRecords==='function'?L.salesRecords(state).filter(delivered):A(state.orders).filter(delivered);
const cashRecords=state=>typeof L.cashRecords==='function'?L.cashRecords(state):A(state.orders).filter(Boolean);
const countedSale=c=>typeof L.countsAsSale==='function'?L.countsAsSale(c):true;
const dealerSale=o=>!!o&&o.consignmentSale===true;
function filterPeriod(rows,p,range=periodRange(p)){return range?A(rows).filter(o=>inRange(date(o),range)):A(rows);}
function aggregateTrend(rows,granularity='month',options={}){
 const mode=['day','week','month'].includes(granularity)?granularity:'month';
 const defaults={day:30,week:12,month:12};
 const requested=Number(options.limit);
 const limit=Number.isFinite(requested)&&requested>0?Math.min(366,Math.floor(requested)):defaults[mode];
 const pad=n=>String(n).padStart(2,'0');
 const keyOf=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
 const parse=d=>{const m=String(d||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return null;const x=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]));return Number.isNaN(x.getTime())?null:x;};
 const dateLabel=d=>pad(d.getDate())+'.'+pad(d.getMonth()+1);
 const buckets=new Map();
 A(rows).forEach(order=>{
  if(!delivered(order))return;
  const raw=date(order),day=parse(raw);if(!day)return;
  let start=new Date(day.getFullYear(),day.getMonth(),day.getDate()),end=new Date(start),key;
  if(mode==='week'){const offset=(start.getDay()+6)%7;start.setDate(start.getDate()-offset);end=new Date(start);end.setDate(end.getDate()+6);key=keyOf(start);}
  else if(mode==='month'){start=new Date(start.getFullYear(),start.getMonth(),1);end=new Date(start.getFullYear(),start.getMonth()+1,0);key=start.getFullYear()+'-'+pad(start.getMonth()+1);}
  else key=keyOf(start);
  if(!buckets.has(key)){
   const label=mode==='month'
    ?new Intl.DateTimeFormat('tr-TR',{month:'short',year:'numeric'}).format(start)
    :mode==='week'?dateLabel(start)+'–'+dateLabel(end):dateLabel(start);
   buckets.set(key,{key,startDate:keyOf(start),endDate:keyOf(end),label,revenue:0,orderCount:0,orders:[]});
  }
  const bucket=buckets.get(key);bucket.revenue+=Math.max(0,N(order.saleTotal));bucket.orderCount++;bucket.orders.push(order);
 });
 // Satışsız dönemler atlanırsa çizgi iki uzak ayı yan yana gösterir; istenirse boş dönemler ₺0 eklenir.
 if(options.fill&&buckets.size){
  const keys=[...buckets.values()].map(b=>b.startDate).sort(),until=options.until&&options.until>keys.at(-1)?options.until:keys.at(-1);
  let cursor=parse(options.from&&options.from<keys[0]?options.from:keys[0]);
  if(mode==='month')cursor=new Date(cursor.getFullYear(),cursor.getMonth(),1);
  if(mode==='week')cursor.setDate(cursor.getDate()-((cursor.getDay()+6)%7));
  for(;keyOf(cursor)<=until;){
   const start=new Date(cursor),key=mode==='month'?keyOf(start).slice(0,7):keyOf(start);
   const next=mode==='month'?new Date(start.getFullYear(),start.getMonth()+1,1):new Date(start.getFullYear(),start.getMonth(),start.getDate()+(mode==='week'?7:1));
   if(!buckets.has(key)){const end=new Date(next.getFullYear(),next.getMonth(),next.getDate()-1);buckets.set(key,{key,startDate:keyOf(start),endDate:keyOf(end),label:mode==='month'?new Intl.DateTimeFormat('tr-TR',{month:'short',year:'numeric'}).format(start):mode==='week'?dateLabel(start)+'–'+dateLabel(end):dateLabel(start),revenue:0,orderCount:0,orders:[]});}
   cursor=next;
  }
 }
 return [...buckets.values()].sort((a,b)=>a.startDate.localeCompare(b.startDate)).slice(-limit).map(bucket=>({...bucket,revenue:M(bucket.revenue)}));
}
// Ambalaj adedi, programdaki ve ürün tanımındaki kapasiteyle hesaplanır; ikisi de bilinmiyorsa liste boştur ve uyarı verilmez.
function expectedPackageCounts(state,o,l){
 const name=l.product||o.product,id=l.productId||o.productId,qty=N(l.qty),counts=[],scale={kg:['m',1000],g:['m',1],L:['v',1000],ml:['v',1]};
 const definition=A(state.productCatalog).find(p=>p&&(id?p.id===id:p.name===name)),pack=definition&&A(definition.packages).find(p=>p&&p.name===l.pkg);
 if(pack&&pack.isPackaging===false)counts.push(0);
 else if(pack&&N(pack.capacity)>0){
  const from=String(l.saleUnitSnapshot||l.qtyUnit||definition.saleUnit||''),to=String(pack.unit||from),a=scale[from],b=scale[to];
  const same=from===to?1:a&&b&&a[0]===b[0]?a[1]/b[1]:0;
  if(same)counts.push(Math.ceil(qty*same/N(pack.capacity)-0.0000001));
 }
 if(typeof L.hasKnownPackageCapacity==='function'?L.hasKnownPackageCapacity(name,l.pkg):!pack)counts.push(L.getPackageCount(name,qty,l.pkg));
 return counts;
}
const stockAlerts=state=>typeof L.stockAlerts==='function'?L.stockAlerts(state):{products:[],packages:[]};
function fmtAudit(v){return new Intl.NumberFormat('tr-TR',{maximumFractionDigits:2}).format(N(v));}
function audit(state,d){const issues=[],ids=new Set();A(state.orders).forEach((o,i)=>{const id=String(o.id||'');if(id&&ids.has(id))issues.push(['high','Aynı sipariş kimliği birden fazla kez kullanılmış: '+id]);if(id)ids.add(id);if(!date(o))issues.push(['medium','Tarihi eksik sipariş: '+(o.customer||id||i)]);if(N(o.saleTotal)<0)issues.push(['high','Negatif satış tutarı: '+(o.customer||id||i)]);if(paid(o)>N(o.saleTotal)+.01)issues.push(['high','Tahsilat tutarı sipariş toplamını aşıyor: '+(o.customer||id||i)]);if(delivered(o)){const ms=A(o.stockMovements),valid=ms.filter(m=>m&&!m.missingCost&&N(m.qty)>0&&N(m.cost)>0);if(o.stockDeducted!==true)issues.push(['high','Teslim edilmiş siparişte stok düşümü işaretli değil: '+(o.customer||id||i)]);if(!ms.length||valid.length!==ms.length||A(o.costExceptions).length)issues.push(['medium','FIFO maliyet bağlantısı eksik: '+(o.customer||id||i)]);if(typeof L.hasRecordedPackageCost==='function'&&!L.hasRecordedPackageCost(o))issues.push(['medium','Ambalaj maliyeti doğrulanamıyor: '+(o.customer||id||i)]);const lr=lines(o).reduce((s,l)=>s+N(l.qty)*N(l.unitPrice),0);if(lines(o).length>1&&lr>0&&Math.abs(lr-N(o.saleTotal))>1)issues.push(['medium','Sipariş toplamı ile ürün satırları cirosu farklı: '+(o.customer||id||i)]);}});
const stockById=new Map(),linkedBatchIds=new Set();d.stock.forEach(x=>{if(x.qty<0)issues.push(['high','Negatif stok: '+x.name]);if(N(x.cost)<0)issues.push(['high','Negatif birim maliyet: '+x.name]);const id=String(x.id||'').trim();if(id){if(stockById.has(id))issues.push(['high','Aynı FIFO stok parti kimliği birden fazla kez kullanılmış: '+id]);else stockById.set(id,x);}});A(state.procurements).forEach((p,i)=>{const batchId=String(p.stockBatchId||'').trim();if(!batchId)return;const label=p.batchCode||p.product||p.id||i;if(linkedBatchIds.has(batchId))issues.push(['high','Birden fazla tedarik kaydı aynı FIFO stok partisine bağlı: '+batchId]);linkedBatchIds.add(batchId);const batch=stockById.get(batchId);if(!batch){issues.push(['high','Tedarik kaydına bağlı FIFO stok partisi bulunamadı: '+label]);return;}if(batch.procurementId&&String(batch.procurementId)!==String(p.id||''))issues.push(['high','Tedarik kaydı ile FIFO stok partisinin kimliği uyuşmuyor: '+label]);else if(!batch.procurementId)issues.push(['medium','FIFO stok partisinde tedarik kaydı bağlantısı eksik: '+label]);const expectedCategory=typeof L.getStockCategory==='function'?L.getStockCategory(p.product):'';if(expectedCategory&&String(batch.category||'')!==expectedCategory)issues.push(['high','Tedarik kaydı ile FIFO stok partisinin ürün grubu uyuşmuyor: '+label]);const purchaseFactor=N(p.purchaseToStockFactorSnapshot)>0?N(p.purchaseToStockFactorSnapshot):N((A(state.productCatalog).find(x=>x&&x.id===p.productId)||{}).purchaseToStockFactor)||1,boughtQty=N(p.qty)*purchaseFactor,addedQty=p.stockQtyAdded===null||p.stockQtyAdded===undefined?boughtQty:N(p.stockQtyAdded);if(addedQty<=0||Math.abs(addedQty-boughtQty)>0.001)issues.push(['high','Tedarik miktarı ile FIFO başlangıç miktarı uyuşmuyor: '+label]);if(N(batch.qty)>addedQty+0.001)issues.push(['high','FIFO stok partisinin kalan miktarı başlangıç miktarını aşıyor: '+label]);const total=N(p.goodsCost)+N(p.shipCost)+N(p.pkgCost);if(addedQty>0&&Number.isFinite(Number(batch.cost))&&Math.abs(N(batch.cost)-total/addedQty)>0.00011)issues.push(['medium','FIFO stok partisi birim maliyeti tedarik kaydıyla uyuşmuyor: '+label]);});Object.entries(state.pkgStock||{}).forEach(([name,qty])=>{if(N(qty)<0)issues.push(['high','Negatif ambalaj stoğu: '+name]);});A(state.consignments).forEach(c=>{const sent=N(c.sentQty),sold=N(c.soldQty),returned=N(c.returnedQty);if(sold<0||returned<0||sent<0||sold+returned>sent+0.000001)issues.push(['high','Konsinye miktarları verilen miktarla uyuşmuyor: '+(c.partner||c.id||'Bayi')]);});

const movementByBatch=new Map(),inventoryLedgerUnknownProducts=new Set();
const addBatchMovements=(rows,productHint)=>{
 const hint=product(productHint||'');
 A(rows).forEach(m=>{
  const stockId=String(m&&m.stockId||'').trim(),qty=Number(m&&m.qty);
  if(!stockId||!Number.isFinite(qty)||qty<0.000001){
   if(hint)inventoryLedgerUnknownProducts.add(hint);
   return;
  }
  movementByBatch.set(stockId,(movementByBatch.get(stockId)||0)+qty);
 });
};
A(state.orders).forEach(o=>{
 const rows=A(o&&o.stockMovements);
 if(o&&o.stockDeducted===true&&rows.length){
  addBatchMovements(rows,lines(o).map(l=>l.product||o.product).filter(Boolean)[0]||o.product);
 }else if(delivered(o)){
  lines(o).forEach(l=>{const name=product(l.product||o.product);if(name)inventoryLedgerUnknownProducts.add(name);});
 }
 if(o&&A(o.costExceptions).length){
  lines(o).forEach(l=>{const name=product(l.product||o.product);if(name)inventoryLedgerUnknownProducts.add(name);});
 }
});
A(state.wasteLogs).forEach(w=>{
 const rows=A(w&&w.stockMovements);
 if(rows.length){addBatchMovements(rows,w.product);return;}
 const untrackedQty=typeof L.getWasteStockQty==='function'
  ? L.getWasteStockQty(w,state.oilKgPerLiter)
  : Math.max(0,N(w&&w.stockQty));
 if(untrackedQty>0.000001){const name=product(w&&w.product);if(name)inventoryLedgerUnknownProducts.add(name);}
});
A(state.consignments).forEach(c=>{
 const rows=A(c&&c.stockMovements),returned=A(c&&c.returnedStockMovements);
 const remaining= Math.max(0,N(c&&c.sentQty)-N(c&&c.returnedQty));
 if(!rows.length){
  if(remaining>0.000001){const name=product(c&&c.product);if(name)inventoryLedgerUnknownProducts.add(name);}
  return;
 }
 const net=new Map();
 rows.forEach(m=>{const id=String(m&&m.stockId||'').trim(),qty=Number(m&&m.qty);if(!id||!Number.isFinite(qty)||qty<=0){const name=product(c&&c.product);if(name)inventoryLedgerUnknownProducts.add(name);return;}net.set(id,(net.get(id)||0)+qty);});
 returned.forEach(m=>{const id=String(m&&m.stockId||'').trim(),qty=Number(m&&m.qty);if(!id||!Number.isFinite(qty)||qty<=0){const name=product(c&&c.product);if(name)inventoryLedgerUnknownProducts.add(name);return;}net.set(id,(net.get(id)||0)-qty);});
 for(const [id,qty] of net){if(qty<-.001){const name=product(c&&c.product);if(name)inventoryLedgerUnknownProducts.add(name);}else if(qty>0.000001)movementByBatch.set(id,(movementByBatch.get(id)||0)+qty);}
});
A(state.procurements).forEach((p,i)=>{
 const batchId=String(p&&p.stockBatchId||'').trim();
 if(!batchId||!stockById.has(batchId))return;
 const name=product(p.product||'');
 if(name&&inventoryLedgerUnknownProducts.has(name))return;
 const batch=stockById.get(batchId);
 const addedQty=p.stockQtyAdded===null||p.stockQtyAdded===undefined?N(p.qty):N(p.stockQtyAdded);
 const expectedRemaining=addedQty-(movementByBatch.get(batchId)||0);
 const difference=N(batch.qty)-expectedRemaining;
 if(Math.abs(difference)>0.01){
  const label=p.batchCode||p.batchName||p.product||p.id||i;
  issues.push(['medium','FIFO parti bakiyesi kayıtlı stok çıkışlarıyla uyuşmuyor: '+label+' · fark '+fmtAudit(Math.abs(difference))]);
 }
});
d.procurements.forEach((p,i)=>{if(N(p.qty)<=0)issues.push(['high','Geçersiz tedarik miktarı: '+(p.product||i)]);if(N(p.goodsCost)+N(p.shipCost)+N(p.pkgCost)<0)issues.push(['high','Negatif tedarik tutarı: '+(p.product||i)]);});
const procurementIds=new Set(),procurementById=new Map(A(state.procurements).map(p=>[String(p&&p.id||''),p])),advanceUse=new Map();
A(state.procurements).forEach((p,i)=>{
 const id=String(p.id||''); if(id&&procurementIds.has(id))issues.push(['high','Aynı tedarik kaydı kimliği birden fazla kez kullanılmış: '+id]); if(id)procurementIds.add(id);
 const total=N(p.goodsCost)+N(p.shipCost)+N(p.pkgCost),hasNewPayment=Object.prototype.hasOwnProperty.call(p,'supplierPaidAmount'),payment=hasNewPayment?N(p.supplierPaidAmount):N(p.paidAmount),advance=N(p.supplierAdvanceAmount),confirmedLegacyAdvance=!hasNewPayment&&p.supplierAdvanceConfirmed===true?Math.max(0,advance):0,limit=hasNewPayment?N(p.goodsCost):total+confirmedLegacyAdvance,applications=A(p.supplierAdvanceApplications),applied=applications.reduce((sum,app)=>sum+Math.max(0,N(app&&app.amount)),0);
 if(payment<0)issues.push(['high','Negatif tedarik ödeme tutarı: '+(p.supplier||id||i)]);
 if(payment>limit+0.01)issues.push(['high',hasNewPayment?'Üretici ödemesi ham ürün bedelini aşıyor: '+(p.supplier||id||i):'Tedarikçi ödemesi kayıtlı tedarik toplamını aşıyor: '+(p.supplier||id||i)]);
 if(advance<0)issues.push(['high','Negatif tedarikçi avansı: '+(p.supplier||id||i)]);
 if(advance>0&&p.supplierAdvanceConfirmed!==true)issues.push(['medium','Tedarikçi avansı kullanıcı onayıyla doğrulanmamış: '+(p.supplier||id||i)]);
 if(advance>0&&!String(p.supplierAdvanceRecipient||p.supplier||'').trim())issues.push(['medium','Tedarikçi avansının alıcısı belirtilmemiş: '+(p.supplier||id||i)]);
 if(p.paidAmount!==null&&p.paidAmount!==undefined&&p.paidAmount!=='' ){const excess=Math.max(0,N(p.paidAmount)-total);if(excess>0.01&&Math.abs(excess-advance)>0.01)issues.push(['high','Kayıtlı fazla ödeme ile teyitli tedarikçi avansı uyuşmuyor: '+(p.supplier||id||i)]);}
 const sourceSeen=new Set();
 applications.forEach(app=>{const sourceId=String(app&&app.sourceProcurementId||'').trim(),amount=N(app&&app.amount);if(!sourceId||!Number.isFinite(Number(app&&app.amount))||amount<=0){issues.push(['high','Geçersiz tedarikçi avans mahsup satırı: '+(p.supplier||id||i)]);return;}if(sourceSeen.has(sourceId))issues.push(['high','Aynı avans kaynağı aynı alımda birden fazla mahsup edilmiş: '+sourceId]);sourceSeen.add(sourceId);if(sourceId===id)issues.push(['high','Tedarikçi avansı kendi kaynak tedarikine mahsup edilmiş: '+id]);const source=procurementById.get(sourceId);if(!source){issues.push(['high','Mahsup edilen tedarikçi avansının kaynak kaydı bulunamadı: '+sourceId]);return;}if(source.supplierAdvanceConfirmed!==true)issues.push(['high','Mahsup edilen avansın kaynağı kullanıcı tarafından teyit edilmemiş: '+sourceId]);if(supplierKey(source.supplierAdvanceRecipient||source.supplier)!==supplierKey(p.supplier))issues.push(['high','Tedarikçi avansı farklı tedarikçiye mahsup edilmiş: '+sourceId]);advanceUse.set(sourceId,M((advanceUse.get(sourceId)||0)+amount));});
 if(p.supplierAdvanceAppliedAmount!==undefined&&Math.abs(N(p.supplierAdvanceAppliedAmount)-applied)>0.01)issues.push(['high','Tedarik alımındaki mahsup özeti ile avans hareketleri uyuşmuyor: '+(p.supplier||id||i)]);
 if(applied>0&&!hasNewPayment)issues.push(['high','Eski ödeme dağılımı doğrulanmamış bir tedarike avans mahsup edilmiş: '+(p.supplier||id||i)]);
 if(hasNewPayment&&N(p.supplierPaidAmount)+applied>N(p.goodsCost)+0.01)issues.push(['high','Nakit üretici ödemesi ile mahsup edilen avans ham ürün bedelini aşıyor: '+(p.supplier||id||i)]);
});
A(state.procurements).forEach((p,i)=>{const used=advanceUse.get(String(p.id||''))||0;if(used>N(p.supplierAdvanceAmount)+0.01)issues.push(['high','Tedarikçi avansı kaynak bakiyesinden fazla kullanılmış: '+(p.supplier||p.id||i)]);});
A(state.orders).forEach(o=>{if(o.pkgCost!==null&&o.pkgCost!==undefined&&N(o.pkgCost)<0)issues.push(['high','Negatif sipariş ambalaj maliyeti: '+(o.customer||o.id||'Sipariş')]);const ls=lines(o);if(ls.length&&ls.every(l=>l.unitPrice!==null&&l.unitPrice!==undefined&&l.unitPrice!==''&&Number.isFinite(Number(l.unitPrice)))){const lr=ls.reduce((s,l)=>s+N(l.qty)*N(l.unitPrice),0);if(Math.abs(lr-N(o.saleTotal))>1)issues.push(['medium','Sipariş toplamı ile ürün satırları cirosu farklı: '+(o.customer||o.id||'Sipariş')]);}});
A(state.orders).forEach(o=>{const ls=lines(o);const snapshotsComplete=ls.length>0&&ls.every(l=>l.pkgCostSnapshot!==null&&l.pkgCostSnapshot!==undefined&&l.pkgCostSnapshot!==''&&Number.isFinite(Number(l.pkgCostSnapshot))&&Number(l.pkgCostSnapshot)>=0);if(snapshotsComplete&&o.pkgCost!==null&&o.pkgCost!==undefined&&o.pkgCost!=='' ){const snapshotTotal=ls.reduce((sum,l)=>sum+Number(l.pkgCostSnapshot),0);if(Math.abs(snapshotTotal-N(o.pkgCost))>0.01)issues.push(['high','Sipariş toplam ambalaj maliyeti ile ürün satırı maliyetleri uyuşmuyor: '+(o.customer||o.id||'Sipariş')]);}if(typeof L.getPackageCount==='function')ls.forEach(l=>{if(l.pkgCount===null||l.pkgCount===undefined)return;const qty=N(l.qty),productName=l.product||o.product,pkg=l.pkg||'';if(qty<=0||!pkg)return;const expected=expectedPackageCounts(state,o,l);if(expected.length&&!expected.some(count=>Math.abs(count-N(l.pkgCount))<=0.001))issues.push(['high','Sipariş ambalaj adedi ürün miktarıyla uyuşmuyor: '+(o.customer||o.id||'Sipariş')+' · '+productName]);});});if(d&&d.reconciliation&&d.reconciliation.collection&&!d.reconciliation.collection.balanced)issues.push(['high','Ciro, tahsilat ve açık alacak arasında mutabakat farkı: '+fmtAudit(d.reconciliation.collection.difference)]);const counts={high:0,medium:0,low:0};issues.forEach(x=>counts[x[0]]++);return {issues:issues.map(x=>({severity:x[0],message:x[1]})),counts,health:counts.high?'risk':counts.medium?'attention':'good',checkedOrders:A(state.orders).length};}
function compute(state={},opts={}){const orders=A(state.orders),allDelivered=soldRecords(state),range=opts.range!==undefined?opts.range:periodRange(opts.period),selected=filterPeriod(allDelivered,null,range),pending=orders.filter(o=>!delivered(o));let revenue=0,collected=0,receivable=0,productCost=0,packagingCost=0,shippingCost=0,incomplete=0;
selected.forEach(o=>{revenue+=N(o.saleTotal);collected+=paid(o);receivable+=Math.max(0,N(o.saleTotal)-paid(o));const ms=A(o.stockMovements),valid=ms.filter(m=>m&&!m.missingCost&&N(m.qty)>0&&N(m.cost)>0);productCost+=valid.reduce((s,m)=>s+N(m.qty)*N(m.cost),0);const fifo=typeof L.hasCompleteProductCost==='function'?L.hasCompleteProductCost(o):(o.stockDeducted===true&&ms.length>0&&valid.length===ms.length&&!A(o.costExceptions).length);const pkg=typeof L.hasRecordedPackageCost==='function'?L.hasRecordedPackageCost(o):(o.pkgCost!==null&&o.pkgCost!==undefined&&Number.isFinite(Number(o.pkgCost)));if(!fifo||!pkg)incomplete++;if(pkg)packagingCost+=N(o.pkgCost);shippingCost+=N(o.shippingCost);});
 const expenses=A(state.operatingExpenses),waste=A(state.wasteLogs),periodExpenses=filterPeriod(expenses,null,range),periodWaste=filterPeriod(waste,null,range),expenseTotal=periodExpenses.reduce((s,x)=>s+N(x.amount),0),wasteCost=periodWaste.reduce((s,x)=>s+N(x.costImpact),0),salesCost=productCost+packagingCost+shippingCost,costComplete=incomplete===0,periodWasteIncomplete=!!range&&waste.some(x=>Math.abs(N(x.costImpact))>0.000001&&!date(x));
const catalog=A(state.productCatalog);
const findCatalogProduct=value=>{const raw=String(value||'').trim();if(!raw)return null;const lower=raw.toLocaleLowerCase('tr-TR');return catalog.find(p=>p&&p.id===raw)||catalog.find(p=>p&&[p.name,...A(p.aliases)].some(name=>String(name||'').trim().toLocaleLowerCase('tr-TR')===lower))||null;};
const productMap={},customers={};selected.forEach(o=>{const ls=lines(o),lineRows=ls.map(l=>{const definition=findCatalogProduct(l.productId||o.productId)||findCatalogProduct(l.product||o.product);const rawName=String(l.product||o.product||'').trim();const displayName=definition?String(definition.name||rawName):product(rawName);const key=definition?String(definition.id):displayName;const qty=N(l.qty);const unit=String(l.saleUnitSnapshot||l.qtyUnit||definition&&definition.saleUnit||o.qtyUnit||(displayName==='Zeytinyağı'?'L':'kg')).trim();const snapshot=Number(l.saleToStockFactorSnapshot);const factor=Number.isFinite(snapshot)&&snapshot>0?snapshot:(definition?N(definition.saleToStockFactor):(displayName==='Zeytinyağı'?(N(state.oilKgPerLiter)>0?N(state.oilKgPerLiter):0.910):1));const stockUnit=String(l.stockUnitSnapshot||definition&&definition.stockUnit||(displayName==='Zeytinyağı'?'kg':unit));const stockQuantity=qty*factor;const aliases=[rawName,displayName,...A(definition&&definition.aliases)].filter(Boolean);return {line:l,key,name:displayName,productId:definition?definition.id:null,aliases:[...new Set(aliases)],qty,unit,stockUnit,stockQuantity,saleToStockFactor:factor,hasSaleFactorSnapshot:Number.isFinite(snapshot)&&snapshot>0,lineRevenue:l.unitPrice!==null&&l.unitPrice!==''&&Number.isFinite(Number(l.unitPrice))?Math.max(0,qty*N(l.unitPrice)):(ls.length===1?Math.max(0,N(o.saleTotal)):0)};}),lineTotal=lineRows.reduce((s,x)=>s+x.lineRevenue,0),actualTotal=Math.max(0,N(o.saleTotal)),scale=lineTotal>0?actualTotal/lineTotal:0;lineRows.forEach(x=>{const r=productMap[x.key]||(productMap[x.key]={product:x.name,productId:x.productId,aliases:[],quantity:0,stockQuantity:0,stockUnit:x.stockUnit,unit:x.unit,unitMismatch:false,quantityByUnit:{},revenue:0,orders:0,conversionSnapshotCount:0});r.product=x.name||r.product;r.productId=x.productId||r.productId;r.aliases=[...new Set([...A(r.aliases),...x.aliases])];if(!r.unit)r.unit=x.unit;if(r.unit!==x.unit)r.unitMismatch=true;if(r.stockUnit!==x.stockUnit)r.stockUnitMismatch=true;r.quantityByUnit[x.unit]=(r.quantityByUnit[x.unit]||0)+x.qty;r.quantity+=x.qty;r.stockQuantity+=x.stockQuantity;if(x.hasSaleFactorSnapshot)r.conversionSnapshotCount++;r.revenue+=x.lineRevenue*scale;r.orders++;});const name=String(o.customer||'').trim()||'Belirtilmemiş',who=customerId(name),r=customers[who]||(customers[who]={customer:name,revenue:0,orders:0,collected:0,receivable:0});r.revenue+=N(o.saleTotal);r.orders++;r.collected+=paid(o);r.receivable+=Math.max(0,N(o.saleTotal)-paid(o));});
Object.values(productMap).forEach(x=>{x.revenue=M(x.revenue);x.quantity=M(x.quantity);x.stockQuantity=M(x.stockQuantity);Object.keys(x.quantityByUnit||{}).forEach(u=>x.quantityByUnit[u]=M(x.quantityByUnit[u]));});Object.values(customers).forEach(x=>{x.revenue=M(x.revenue);x.collected=M(x.collected);x.receivable=M(x.receivable);});
const stock=A(state.stock).map(x=>({...x,qty:N(x.qty),value:M(N(x.qty)*N(x.cost))})),stockValue=stock.reduce((s,x)=>s+x.value,0),procurements=A(state.procurements),advanceUsedBySource=advanceUseMap(procurements),procTotal=p=>N(p.goodsCost)+N(p.shipCost)+N(p.pkgCost),hasSupplierPayment=p=>Object.prototype.hasOwnProperty.call(p,'supplierPaidAmount'),supplierPayable=p=>hasSupplierPayment(p)?Math.max(0,N(p.goodsCost)-N(p.supplierPaidAmount)-appliedAdvance(p)):0,legacyUnallocated=p=>!hasSupplierPayment(p)?Math.max(0,procTotal(p)-N(p.paidAmount)):0,procurementSpend=procurements.reduce((s,p)=>s+procTotal(p),0),supplierDebt=procurements.reduce((s,p)=>s+supplierPayable(p),0),supplierAdvanceTotal=procurements.reduce((sum,p)=>sum+Math.max(0,N(p.supplierAdvanceAmount)-(advanceUsedBySource.get(String(p.id||''))||0)),0),supplierAdvanceAppliedTotal=procurements.reduce((sum,p)=>sum+appliedAdvance(p),0),legacyUnallocatedBalance=procurements.reduce((s,p)=>s+legacyUnallocated(p),0),pkgStock=state.pkgStock||{},pkgCosts=state.pkgCosts||{},packageValue=Object.keys(pkgStock).reduce((s,k)=>s+N(pkgStock[k])*N(pkgCosts[k]),0);
const d={orders,allDelivered,selected,pending,revenue:M(revenue),allRevenue:M(allDelivered.reduce((s,o)=>s+N(o.saleTotal),0)),collected:M(collected),receivable:M(receivable),productCost:M(productCost),packagingCost:M(packagingCost),shippingCost:M(shippingCost),salesCost:M(salesCost),grossProfit:costComplete?M(revenue-salesCost):null,netProfit:costComplete&&!periodWasteIncomplete?M(revenue-salesCost-expenseTotal-wasteCost):null,periodWasteIncomplete,expenseTotal:M(expenseTotal),wasteCost:M(wasteCost),costComplete,incomplete,productMap,customers,stock,stockValue:M(stockValue),procurements,procurementSpend:M(procurementSpend),supplierDebt:M(supplierDebt),supplierAdvanceTotal:M(supplierAdvanceTotal),supplierAdvanceAppliedTotal:M(supplierAdvanceAppliedTotal),legacyUnallocatedBalance:M(legacyUnallocatedBalance),pkgStock,pkgCosts,packageValue:M(packageValue),consignments:A(state.consignments),waste:periodWaste,expenses:periodExpenses};d.consignmentRevenue=M(selected.filter(dealerSale).reduce((s,o)=>s+N(o.saleTotal),0));d.pendingValue=M(pending.reduce((s,o)=>s+N(o.saleTotal),0));d.advanceCollected=M(pending.reduce((s,o)=>s+paid(o),0));{const own=selected.filter(o=>!dealerSale(o));d.averageOrderValue=own.length?M(own.reduce((s,o)=>s+N(o.saleTotal),0)/own.length):0;}d.collectionRate=d.revenue>0?M(d.collected/d.revenue*100):0;d.grossMargin=d.grossProfit!==null&&d.revenue>0?M(d.grossProfit/d.revenue*100):null;d.netMargin=d.netProfit!==null&&d.revenue>0?M(d.netProfit/d.revenue*100):null;d.reconciliation={collection:{revenue:d.revenue,collected:d.collected,receivable:d.receivable,difference:M(d.revenue-d.collected-d.receivable),balanced:Math.abs(d.revenue-d.collected-d.receivable)<=0.01},salesCost:{productCost:d.productCost,packagingCost:d.packagingCost,shippingCost:d.shippingCost,total:d.salesCost,balanced:Math.abs(d.salesCost-d.productCost-d.packagingCost-d.shippingCost)<=0.01},profit:{grossProfit:d.grossProfit,netProfit:d.netProfit,costComplete:d.costComplete}};if(!opts.skipAudit)d.audit=audit(state,d);return d;}
function answerCore(question,state={},opts={}){
const q=norm(question),today=new Date(),period=opts.period||'all',range=opts.range!==undefined?opts.range:periodRange(period,today);
const d=compute(state,{range}),fmt=v=>new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY',maximumFractionDigits:2}).format(N(v));
const list=(xs,fn)=>xs.length?xs.map(fn).join('\n'):'Bu ölçütte kayıt bulunmuyor.';
const customers=Object.values(d.customers).sort((a,b)=>b.revenue-a.revenue),products=Object.values(d.productMap).sort((a,b)=>b.revenue-a.revenue);
const out=(title,value,detail='',status='ok',chart=null)=>({title,value,detail,status,chart,period,basis:'Teslim edilmiş siparişler ve kayıtlı uygulama verileri'});
const allOrders=d.allDelivered,monthly={};allOrders.forEach(o=>{const k=date(o).slice(0,7);if(/^\d{4}-\d{2}$/.test(k))monthly[k]=(monthly[k]||0)+N(o.saleTotal);});
const monthKeys=Object.keys(monthly).sort(),monthNow=localDateKey(today).slice(0,7);
const previousMonth=(()=>{const x=new Date(today.getFullYear(),today.getMonth()-1,1);return localDateKey(x).slice(0,7);})();
const currentMonth=allOrders.filter(o=>date(o).startsWith(monthNow)),prevMonth=allOrders.filter(o=>date(o).startsWith(previousMonth));
const sumSales=xs=>M(xs.reduce((s,o)=>s+N(o.saleTotal),0));
const productQty=products.slice().sort((a,b)=>b.quantity-a.quantity);const compact=q.replace(/[^a-z0-9]/g,'');const queryProduct=products.find(x=>[x.product,...A(x.aliases)].some(label=>{const name=norm(label).replace(/[^a-z0-9]/g,'');if(name==='zeytinyagi')return q.includes('zeytinyagi')||q.includes('zeytin yagi')||compact.includes('zeytinyagi');return name.length>=4&&compact.includes(name);}));const asksQuantity=/\b(kac|miktar|kilo|kilogram|kg|litre|lt|adet)\b/.test(q)||q.includes('sattim')||q.includes('satis miktari');
const usedAdvanceBySource=advanceUseMap(d.procurements);
const supplierMap={};d.procurements.forEach(p=>{const k=String(p.supplier||'Belirtilmemiş');const x=supplierMap[k]||(supplierMap[k]={name:k,total:0,qty:0,count:0,debt:0,advance:0,advanceApplied:0,legacyUnallocated:0});const t=N(p.goodsCost)+N(p.shipCost)+N(p.pkgCost),applied=appliedAdvance(p),used=usedAdvanceBySource.get(String(p.id||''))||0;x.total+=t;x.qty+=N(p.qty);x.count++;x.debt+=Object.prototype.hasOwnProperty.call(p,'supplierPaidAmount')?Math.max(0,N(p.goodsCost)-N(p.supplierPaidAmount)-applied):0;x.advance+=Math.max(0,N(p.supplierAdvanceAmount)-used);x.advanceApplied+=applied;x.legacyUnallocated+=Object.prototype.hasOwnProperty.call(p,'supplierPaidAmount')?0:Math.max(0,t-N(p.paidAmount));});
const suppliers=Object.values(supplierMap).sort((a,b)=>b.total-a.total);
const cons=d.consignments.map(x=>({...x,remaining:Math.max(0,N(x.sentQty)-N(x.soldQty)-N(x.returnedQty)),soldValue:countedSale(x)?N(x.soldQty)*N(x.unitPrice):0}));
const sumConsSold=M(cons.reduce((s,x)=>s+x.soldValue,0)),consRemaining=M(cons.reduce((s,x)=>s+x.remaining,0)),consSent=M(cons.reduce((s,x)=>s+N(x.sentQty),0)),consSoldQty=M(cons.reduce((s,x)=>s+N(x.soldQty),0)),consReturned=M(cons.reduce((s,x)=>s+N(x.returnedQty),0));
if(q.includes('gecen aya gore')||q.includes('gecen ayla')||q.includes('onceki aya gore')){const a=sumSales(currentMonth),b=sumSales(prevMonth),diff=a-b,pct=b?diff/b*100:null;return out('Aylık ciro karşılaştırması',fmt(a)+' · Önceki ay '+fmt(b),(diff>=0?'Artış: ':'Azalış: ')+fmt(Math.abs(diff))+' · Değişim: '+(pct===null?'Önceki ay verisi yok':pctText(pct)),b?'ok':'partial');}
if(q.includes('gecen yil')||q.includes('onceki yil')){const y=today.getFullYear(),prev=String(y-1),cur=String(y);const a=sumSales(allOrders.filter(o=>date(o).startsWith(cur))),b=sumSales(allOrders.filter(o=>date(o).startsWith(prev)));return out('Yıllık ciro karşılaştırması',fmt(a)+' · Geçen yıl '+fmt(b),(b?'Değişim: '+pctText((a-b)/b*100):'Karşılaştırılacak geçen yıl kaydı yok.'),b?'ok':'partial');}
if(q.includes('ciro')||q.includes('satis tutari')||q.includes('satis geliri')){if(q.includes('urun'))return out('Ürün bazında satış cirosu',list(products,x=>x.product+': '+fmt(x.revenue)),products.length+' ürün grubu.');if(q.includes('musteri'))return out('Müşteri bazında satış cirosu',list(customers,x=>x.customer+': '+fmt(x.revenue)),customers.length+' müşteri.');return out(period==='month'?'Bu ay satış cirosu':period==='year'?'Bu yıl satış cirosu':'Toplam satış cirosu',fmt(d.revenue),saleText(d.selected,'teslim edilmiş sipariş')+'.');}
// Product-specific quantities retain their recorded unit; unlike units are never silently added.
if(queryProduct&&asksQuantity&&!q.includes('konsinye')){if(queryProduct.unitMismatch)return out(queryProduct.product+' satış miktarı doğrulanamadı','Aynı ürün için farklı miktar birimleri kayıtlı.','Farklı miktar birimleri ('+Object.keys(queryProduct.quantityByUnit||{}).join(', ')+') birbirine eklenmedi; önce sipariş satırlarının birimleri mutabıklaştırılmalı.','incomplete');const qty=N(queryProduct.quantity),unit=String(queryProduct.unit||'kg').toLowerCase(),wantsKg=/\b(kg|kilo|kilogram)\b/.test(q),wantsL=/\b(litre|lt)\b/.test(q);if((queryProduct.productId==='prd_oil'||norm(queryProduct.product)==='zeytinyagi')&&unit==='l'&&wantsKg){const kg=queryProduct.stockQuantity;const averageFactor=qty>0?kg/qty:0;return out(queryProduct.product+' satış miktarı',new Intl.NumberFormat('tr-TR',{maximumFractionDigits:3}).format(kg)+' kg',new Intl.NumberFormat('tr-TR',{maximumFractionDigits:3}).format(qty)+' L × '+averageFactor.toLocaleString('tr-TR')+' kg/L. İşlem satırlarına kaydedilmiş dönüşüm katsayıları kullanıldı.');}if((queryProduct.productId==='prd_oil'||norm(queryProduct.product)==='zeytinyagi')&&unit==='kg'&&wantsL){const factor=qty>0?queryProduct.stockQuantity/qty:(N(state.oilKgPerLiter)>0?N(state.oilKgPerLiter):0.910);const litres=factor>0?queryProduct.stockQuantity/factor:0;return out(queryProduct.product+' satış miktarı',new Intl.NumberFormat('tr-TR',{maximumFractionDigits:3}).format(litres)+' L',new Intl.NumberFormat('tr-TR',{maximumFractionDigits:3}).format(qty)+' kg ÷ '+factor.toLocaleString('tr-TR')+' kg/L. İşlem satırlarına kaydedilmiş dönüşüm katsayıları kullanıldı.');}return out(queryProduct.product+' toplam satış miktarı',new Intl.NumberFormat('tr-TR',{maximumFractionDigits:3}).format(qty)+' '+queryProduct.unit,queryProduct.orders+' teslim edilmiş sipariş satırındaki miktarların toplamı.');}if((q.includes('miktar')||asksQuantity)&&(q.includes('urun')||q.includes('satis miktari')||q.includes('satis adedi')||q.includes('sattim'))&&!q.includes('konsinye'))return out('Ürün bazında satış miktarı',list(productQty,x=>x.product+': '+new Intl.NumberFormat('tr-TR',{maximumFractionDigits:3}).format(x.quantity)+' '+(x.unitMismatch?'(birim karışık)':x.unit||'birim')),productQty.length+' ürün grubu.');
if(q.includes('en cok sattigim urun')||q.includes('en cok satilan urun'))return out('En çok satılan ürün',productQty[0]?.product||'Kayıt yok',productQty[0]?productQty[0].quantity.toLocaleString('tr-TR')+' birim':'Ürün satışı bulunmuyor.');
if(q.includes('en az sattigim urun'))return out('En az satılan ürün',productQty.at(-1)?.product||'Kayıt yok',productQty.at(-1)?productQty.at(-1).quantity.toLocaleString('tr-TR')+' birim':'Ürün satışı bulunmuyor.');
if(q.includes('musteri')&&(q.includes('borc')||q.includes('odenmemis')||q.includes('alacak')))return out('Müşteri açık bakiyeleri',list(customers.filter(x=>x.receivable>0).sort((a,b)=>b.receivable-a.receivable),x=>x.customer+': '+fmt(x.receivable)),'Toplam açık müşteri alacağı: '+fmt(d.receivable));
if(q.includes('musteri')&&(q.includes('en cok')||q.includes('yuksek')||q.includes('performans')||q.includes('duzenli')))return out('Müşteri performansı',list(customers,x=>x.customer+': '+fmt(x.revenue)+' · '+x.orders+' sipariş'),'Sıralama ciroya göredir. Müşteri bazında kâr, sipariş maliyetlerinin müşteriye güvenilir biçimde dağıtılmasını gerektirir.','partial');
if(q.includes('yeni musteri')){const first={};allOrders.forEach(o=>{const k=String(o.customer||'Belirtilmemiş');const dt=date(o);if(dt&&(!first[k]||dt<first[k]))first[k]=dt;});const names=Object.entries(first).filter(([,dt])=>dt.startsWith(period==='month'?monthNow:String(today.getFullYear())));const rev=allOrders.filter(o=>names.some(([n])=>n===String(o.customer||'Belirtilmemiş'))).reduce((s,o)=>s+N(o.saleTotal),0);return out('Yeni müşteri performansı',names.length+' ilk kez görülen müşteri','İlk kayıt tarihi seçilen döneme düşen müşteriler: '+names.map(x=>x[0]).join(', ')+'\nBu müşterilerin tüm dönem cirosu: '+fmt(rev),'partial');}
if((q.includes('urun')&&(q.includes('brut kar')||q.includes('kar marji')||q.includes('karlilik')||q.includes('satis fiyatini artir')||q.includes('maliyeti satis fiyatina')||q.includes('zarar etmeden')||q.includes('hedefledigim brut')||q.includes('indirimler toplam brut')||q.includes('fiyat senaryosu')||q.includes('fiyat tabani')||q.includes('kar oranina')))||q.includes('en yuksek brut kar oranina')||q.includes('en dusuk brut kar oranina')||q.includes('urunlerimin karlilik siralamasi')||q.includes('hangi urunun satis fiyatini artirmam')||q.includes('bir urunu zarar etmeden')||q.includes('hedefledigim brut kar oranina')||q.includes('indirimler toplam brut karimi'))return out('Ürün bazında kârlılık doğrulanamadı','Ürün satırları ile FIFO maliyet hareketleri güvenilir biçimde eşleştirilmeden ürün kârı veya fiyat önerisi üretilemez.','Mevcut hesaplama toplam işletme maliyetini doğrulayabilir; ancak ürün bazında brüt kâr, marj, fiyat tabanı veya indirim etkisini kanıtlayacak veri bağlantısı yok.','incomplete');
if(q.includes('brut kar')||q.includes('kar marji')||q.includes('karlilik')||q.includes('net kar')){if(q.includes('net kar')&&d.periodWasteIncomplete)return out('Dönem net kârı doğrulanamadı','Satış dışı çıkışların tarihi kayıtlı değil.','Fire, hediye veya numune maliyetlerini seçilen döneme güvenilir biçimde atamak mümkün değil.','incomplete');if(!d.costComplete)return out('Kârlılık hesabı doğrulanamadı','Eksik maliyet bağlantılı '+d.incomplete+' sipariş var.','FIFO ürün maliyeti veya ambalaj maliyeti doğrulanmadan kesin kâr rakamı üretilmez.','incomplete');return out(q.includes('net kar')?'Net kâr':'Brüt kâr',fmt(q.includes('net kar')?d.netProfit:d.grossProfit),'Ciro: '+fmt(d.revenue)+'\nFIFO ürün maliyeti: '+fmt(d.productCost)+'\nAmbalaj: '+fmt(d.packagingCost)+'\nNakliye: '+fmt(d.shippingCost)+'\nSabit gider: '+fmt(d.expenseTotal)+'\nSatış dışı çıkış maliyeti: '+fmt(d.wasteCost));}
if(q.includes('vadesi gecmis')||q.includes('gecikmis alacak')||q.includes('vadesi dolan')){
const todayKey=typeof L.toLocalDateKey==='function'?L.toLocalDateKey(today):today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
const open=d.allDelivered.filter(o=>N(o.saleTotal)-paid(o)>.01);
const missing=open.filter(o=>!/^\d{4}-\d{2}-\d{2}$/.test(String(o.dueDate||'')));
const overdue=open.filter(o=>/^\d{4}-\d{2}-\d{2}$/.test(String(o.dueDate||''))&&String(o.dueDate)<todayKey);
const detail=list(overdue,o=>String(o.customer||'Müşteri')+' · vade '+trDate(o.dueDate)+' · kalan '+fmt(Math.max(0,N(o.saleTotal)-paid(o))));
if(missing.length)return out('Vadesi geçmiş alacaklar — kısmi kontrol',detail,'Vade tarihi bulunmayan '+missing.length+' açık sipariş nedeniyle liste eksik olabilir. Sipariş tarihi vade tarihi yerine kullanılmadı.','partial');
return out('Vadesi geçmiş alacaklar',detail,overdue.length+' açık siparişin vade tarihi bugünden önce.','ok');
}
if(q.includes('kac gun')||q.includes('satis hizim')||q.includes('yeniden alimi ne zaman')||q.includes('ne zaman yeniden alim'))return out('Stok yeterlilik süresi doğrulanamadı','Gün cinsinden stok yeterliliği hesaplanmadı.','Güvenilir günlük satış hızı için tarihli ve ürün bazında yeterli satış geçmişi ile stok birimlerinin aynı ölçü biriminde eşleşmesi gerekir. Mevcut özet stok miktarından gün tahmini üretmiyorum.','incomplete');
if((q.includes('tedarikci')||q.includes('tedarik'))&&(q.includes('daha uygun fiyat')||q.includes('fiyatlari zaman')||q.includes('birim fiyat arasinda'))&&!q.includes('urun'))return out('Tedarikçi fiyat karşılaştırması doğrulanamadı','Farklı ürünleri aynı birim fiyat üzerinden kıyaslamak yanıltıcı olabilir.','Tedarikçi kayıtları ürün bazında eşleştirilmeden fiyat avantajı veya fiyat değişim eğilimi çıkarılmadı.','incomplete');
if(q.includes('stok')&&!q.includes('fifo')){if(q.includes('ambalaj'))return out('Ambalaj stokları',list(Object.keys(d.pkgStock).map(k=>({name:k,qty:N(d.pkgStock[k]),value:N(d.pkgStock[k])*N(d.pkgCosts[k])})),x=>x.name+': '+x.qty+' adet · '+fmt(x.value)),'Toplam ambalaj stok değeri: '+fmt(d.packageValue));if(q.includes('kritik')||q.includes('yenile')){const threshold=N(state.minStockThreshold),low=stockAlerts(state).products;return out('Kritik ürün stokları',list(low,x=>x.name+': '+x.qty+' '+(x.unit||'birim')),'Tanımlı kritik stok eşiği: '+threshold);}return out('Mevcut ürün stokları',list(d.stock,x=>x.name+': '+x.qty+' '+(x.unit||'birim')+' · '+fmt(x.value)),'Toplam kayıtlı stok değeri: '+fmt(d.stockValue));}
if(q.includes('tedarikci avans')||q.includes('tedarik avans')||q.includes('fazla odeme'))return out('Tedarikçi avansları / fazla ödemeler',fmt(d.supplierAdvanceTotal),list(suppliers.filter(x=>x.advance>0).sort((a,b)=>b.advance-a.advance),x=>x.name+': '+fmt(x.advance))+'\nBu tutarlar gider veya borç değil, tedarikçi lehine ayrı avans/alacak bakiyesidir; kullanım veya mahsup şekli ayrıca kaydedilmelidir.');
if(q.includes('tedarikci borc')||q.includes('tedarik borc'))return out('Tedarikçi borçları',fmt(d.supplierDebt),list(suppliers.filter(x=>x.debt>0).sort((a,b)=>b.debt-a.debt),x=>x.name+': '+fmt(x.debt))+'\nTeyit edilmemiş eski kayıt bakiyesi: '+fmt(d.legacyUnallocatedBalance)+'. Bu tutar üretici borcuna dahil edilmemiştir.');
if(q.includes('tedarikci')&&q.includes('ortalama')&&q.includes('alis'))return out('Tedarikçi bazında ortalama birim tedarik maliyeti',list(suppliers.filter(x=>x.qty>0).map(x=>({...x,unitCost:x.total/x.qty})).sort((a,b)=>a.unitCost-b.unitCost),x=>x.name+': '+fmt(x.unitCost)+' / birim · '+x.qty+' birim'),'Birim maliyet, mal bedeli + nakliye + diğer doğrudan giderlerin toplamının miktara bölünmesiyle hesaplandı. Ürün karması farklı tedarikçiler doğrudan fiyat karşılaştırması için eşdeğer olmayabilir.','partial');
if(q.includes('tedarikci')&&q.includes('toplam alis'))return out('Tedarikçi bazında toplam alım',list(suppliers,x=>x.name+': '+fmt(x.total)+' · '+x.count+' alım'),'Toplam tedarik harcaması: '+fmt(d.procurementSpend));
if(q.includes('parti')&&q.includes('nakliye'))return out('Parti bazında doğrudan giderler',list(d.procurements,x=>trDate(procurementDate(x))+' · '+(x.product||'Ürün')+' · Nakliye '+fmt(x.shipCost)+(N(x.handlingCost)>0?' (hamaliye '+fmt(x.handlingCost)+')':'')+' · Diğer '+fmt(x.pkgCost)),'Tedarik kayıtlarında saklanan nakliye ve diğer doğrudan gider alanları.');
if(q.includes('parti')&&q.includes('maliyet'))return out('Tedarik partisi maliyetleri',list(d.procurements,x=>trDate(procurementDate(x))+' · '+(x.product||'Ürün')+' · '+N(x.qty)+' birim · Toplam '+fmt(d.procTotal?d.procTotal(x):N(x.goodsCost)+N(x.shipCost)+N(x.pkgCost))+' · Birim '+fmt(N(x.qty)>0?(N(x.goodsCost)+N(x.shipCost)+N(x.pkgCost))/N(x.qty):0)),'Parti maliyeti mal bedeli, nakliye ve diğer doğrudan giderleri içerir.');
if(q.includes('birim maliyet')&&q.includes('urun'))return out('Ürün bazında kayıtlı birim stok maliyeti',list(d.stock,x=>x.name+': '+fmt(x.unitCost||x.cost)+' / '+(x.unit||'birim')),'Stok kartındaki kayıtlı maliyet kullanıldı; bu değer FIFO parti maliyeti olarak yorumlanmamalıdır.');
if(q.includes('ambalaj')&&q.includes('birim maliyet'))return out('Ambalaj bazında birim maliyet',list(Object.keys(d.pkgCosts).map(k=>({name:k,cost:N(d.pkgCosts[k])})),x=>x.name+': '+fmt(x.cost)+'/adet'),'Ambalaj stok kartında kayıtlı birim maliyetler.');
if(q.includes('mevcut stok')&&q.includes('fifo'))return out('Mevcut stok FIFO değeri doğrulanamadı','Stok kartları toplam miktar ve birim maliyet tutuyor; açık FIFO katman dökümü mevcut değil.','Bu nedenle FIFO parti değerini stok kartı maliyetinden türetmiyorum.','incomplete');
if(q.includes('tedarikci')||q.includes('tedarik'))return out('Tedarikçi ve satın alma',list(suppliers,x=>x.name+': '+fmt(x.total)+' · '+x.qty+' kg/L · '+x.count+' alım'), 'Toplam tedarik tutarı: '+fmt(d.procurementSpend));
if(q.includes('nakliye'))return out('Tedarik nakliye giderleri',fmt(d.procurements.reduce((s,p)=>s+N(p.shipCost),0)),d.procurements.length+' tedarik kaydı. Nakliye hamaliyesi dahildir.');
if((q.includes('fifo')||q.includes('maliyet'))&&!q.includes('konsinye')&&!q.includes('fire')&&!q.includes('hediye')&&!q.includes('numune'))return out('Maliyet ve FIFO özeti',fmt(d.productCost)+' doğrulanmış satış ürün maliyeti','Maliyet bağlantısı eksik sipariş: '+d.incomplete+'\nTedarik harcaması: '+fmt(d.procurementSpend),d.incomplete?'partial':'ok');
if(q.includes('teslim bekleyen')||q.includes('teslim edilmemis')||q.includes('on tahsilat'))return out('Bekleyen teslimatlar',fmt(d.pendingValue)+' · '+d.pending.length+' kayıt',list(d.pending,o=>String(o.customer||'Müşteri')+' · '+lines(o).map(l=>String(l.product||o.product||'Ürün')+' '+N(l.qty).toLocaleString('tr-TR')+' '+String(l.qtyUnit||(l.product==='Zeytinyağı'?'L':'kg'))).join(', ')+' · '+fmt(o.saleTotal))+'\nTeslimat öncesi alınan ödeme: '+fmt(d.advanceCollected)+'. Bekleyen tutarlar ciroya ve açık alacağa dahil değildir.');
if(q.includes('tahsil')&&(q.includes('oran')||q.includes('yuzde')))return out('Tahsilat oranı',pctText(d.collectionRate),fmt(d.collected)+' tahsil edildi / '+fmt(d.revenue)+' teslim edilmiş satış cirosu. Formül: tahsilat ÷ ciro × 100.');
if(q.includes('tahsil')||q.includes('alacak'))return out('Tahsilat ve açık alacak',fmt(d.collected)+' tahsil edildi · '+fmt(d.receivable)+' açık alacak','Tahsilat oranı: '+pctText(d.collectionRate));
if(q.includes('siparis')){const own=d.selected.filter(o=>!dealerSale(o)).length;if(q.includes('ortalama'))return out('Ortalama sipariş tutarı',fmt(d.averageOrderValue),own+' teslim edilmiş sipariş.');if(q.includes('kac siparis')||q.includes('toplam kac'))return out('Sipariş sayısı',String(own), 'Seçilen dönemde teslim edilmiş sipariş.');return out('Sipariş özeti',own+' teslim edilmiş · '+d.pending.length+' teslim bekleyen','Seçilen dönem cirosu: '+fmt(d.revenue));}
if(q.includes('fire')||q.includes('hediye')||q.includes('numune')){if(q.includes('hediye')&&q.includes('numune')){const subset=d.waste.filter(x=>['hediye','numune'].includes(norm(x.type)));return out('Hediye ve numune çıkış maliyeti',fmt(subset.reduce((s,x)=>s+N(x.costImpact),0)),subset.length+' kayıt; iki çıkış türünün costImpact toplamı.');}if(q.includes('brut kar'))return out('Satış dışı çıkışların maliyet etkisi',fmt(d.wasteCost),d.waste.length+' fire, hediye ve numune kaydının toplam maliyet etkisi.');const kind=q.includes('hediye')?'Hediye':q.includes('numune')?'Numune':'Fire',subset=d.waste.filter(x=>norm(x.type)===norm(kind));if(q.includes('miktar')||q.includes('ne kadar urun'))return out(kind+' çıkış miktarı',M(subset.reduce((s,x)=>s+N(x.qty),0)).toLocaleString('tr-TR')+' birim',subset.length+' kayıt.');return out(kind+' çıkış maliyeti',fmt(subset.reduce((s,x)=>s+N(x.costImpact),0)),subset.length+' kayıt; costImpact alanlarının toplamı.');}
if(q.includes('konsinye')){if(q.includes('maliyet'))return out('Konsinye maliyeti doğrulanamadı','Parti maliyet bağlantısı yok.','Konsinye kaydında gönderilen, satılan ve iade edilen miktar var; fakat çıkış anındaki FIFO parti maliyeti saklanmıyor. Kesin maliyet hesaplanamaz.','incomplete');if(q.includes('gelir')||q.includes('ciro'))return out('Konsinye satış geliri',fmt(sumConsSold),'Satılan miktar × kayıtlı birim satış fiyatı.');if(q.includes('geri donmeyen')||q.includes('kalan'))return out('Geri dönmeyen konsinye miktarı',consRemaining.toLocaleString('tr-TR')+' birim','Gönderilen '+consSent+' − satılan '+consSoldQty+' − iade '+consReturned+'.');if(q.includes('toplam miktar')||q.includes('verdigim urun'))return out('Konsinye verilen miktar',consSent.toLocaleString('tr-TR')+' birim',cons.length+' konsinye kaydı.');return out('Konsinye performansı',cons.length+' kayıt · '+consRemaining.toLocaleString('tr-TR')+' birim kalan','Gönderilen: '+consSent+' · Satılan: '+consSoldQty+' · İade: '+consReturned+' · Satış değeri: '+fmt(sumConsSold),'partial');}
if(q.includes('gider'))return out('Sabit işletme giderleri',fmt(d.expenseTotal),d.expenses.length+' gider kaydı.');
if(q.includes('ambalaj'))return out('Ambalaj stok değeri',fmt(d.packageValue),Object.keys(d.pkgStock).length+' ambalaj türü.');
if(q.includes('aylara gore')||q.includes('aylik'))return out('Aylık satış eğilimi',list(monthKeys.slice(-12),k=>monthLabel(k)+': '+fmt(monthly[k])),'Son 12 takvim ayı.');
if(q.includes('bu ay')||q.includes('bu yil')||q.includes('donem')||q.includes('hafta'))return out('Dönem satış özeti',fmt(d.revenue),saleText(d.selected,'teslim edilmiş sipariş')+'.');
if(q.includes('acil')||q.includes('risk')||q.includes('oner')||q.includes('karar')){const top=d.audit.issues.slice(0,3).map(x=>x.message);if(d.incomplete)top.unshift(d.incomplete+' siparişte FIFO/ambalaj maliyeti eksik.');if(d.receivable>0)top.push('Açık müşteri alacağı '+fmt(d.receivable)+'.');return out('Yönetici değerlendirmesi',top.length?top.slice(0,5).join('\n'):'Mevcut temel kontrollerde öncelikli risk görünmüyor.','Bu değerlendirme kayıtlı veriye dayalı kural tabanlı uyarıdır; tahmin değildir.',top.length?'partial':'ok');}
return out('Bu analiz henüz desteklenmiyor','Hesaplama eşlemesi bulunamadı.','Sistem yanlış bir metrikle cevap vermek yerine soruyu desteklenmeyen olarak işaretledi.','unsupported');
}


// Deterministic natural-language layer: resolve common Turkish business phrasing
// to auditable metrics. This is deliberately not a generative model.
const localDateKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const INTENTS=[
 {id:'product_revenue',canonical:'Ürün bazında toplam satış cirom nedir?',phrases:['urun bazinda satis cirom','urunlere gore ciro','urun bazinda ciro','hangi urunden ne kadar ciro','urun satis gelirleri'],formula:'Ürün satırlarının gerçekleşen satış tutarları sipariş toplamına oransal olarak mutabıklaştırılır.'},
 {id:'customer_revenue',canonical:'En yüksek ciroyu hangi müşteriden elde ettim?',phrases:['musteri bazinda ciro','musterilere gore ciro','en cok ciro yapan musteri','hangi musteriden ne kadar satis','musteri satis tutarlari'],formula:'Teslim edilmiş siparişlerin saleTotal tutarları müşteri bazında toplanır.'},
 {id:'product_quantity',canonical:'Ürün bazında toplam satış miktarım nedir?',phrases:['urun bazinda satis miktari','urunlere gore miktar','hangi urunden kac adet sattim','urun bazinda miktar','satis adetleri urun'],formula:'Teslim edilmiş sipariş satırlarındaki miktarlar ürün bazında toplanır.'},
 {id:'top_product',canonical:'En çok satılan ürün hangisi?',phrases:['en cok sattigim urun','en cok satilan urun','hangi urun daha cok satildi','satis lideri urun'],formula:'Ürün bazında teslim edilmiş satış miktarları azalan sıralanır.'},
 {id:'top_customer',canonical:'Hangi müşterilerin toplam alışveriş tutarı en yüksek?',phrases:['en cok satis yaptigim musteri','en yuksek ciroyu hangi musteriden','en cok alisveris yapan musteri','musteri ciro siralamasi','en degerli musteriler'],formula:'Teslim edilmiş sipariş cirosu müşteri bazında toplanır ve sıralanır.'},
 {id:'customer_receivables',canonical:'Hangi müşterilerin ödenmemiş borcu var?',phrases:['musteri alacaklari','acik musteri bakiyesi','odenmemis musteri borclari','kimden alacagim var','musteri bazinda kalan borc'],formula:'Teslim edilmiş sipariş toplamından kayıtlı tahsilat çıkarılır; negatif bakiye sıfırlanır.'},
 {id:'total_receivables',canonical:'Toplam tahsil edilmemiş alacağım ne kadar?',phrases:['toplam acik alacagim','tahsil edilmemis alacak','kalan musteri alacagi','musterilerden toplam alacagim'],formula:'Teslim edilmiş siparişlerin saleTotal toplamı eksi tahsilat toplamı.'},
 {id:'collection_total',canonical:'Toplam tahsil ettiğim tutar ne kadar?',phrases:['toplam tahsilat','ne kadar para tahsil ettim','kasaya giren satis parasi','tahsil ettigim toplam tutar'],formula:'Teslim edilmiş siparişlerde getOrderCollected toplamı.'},
 {id:'collection_rate',canonical:'Tahsilat oranım yüzde kaç?',phrases:['tahsilat oranim','ciromun ne kadari tahsil edildi','satis tahsilat yuzdesi','tahsil edilen satis orani'],formula:'Tahsilat toplamı / teslim edilmiş satış cirosu × 100.'},
 {id:'supplier_debt',canonical:'Tedarikçi borçlarımın toplamı ne kadar?',phrases:['tedarikci borclari','ureticiye ne kadar borcum var','tedarikcilere kalan borc','tedarikci acik bakiye'],formula:'Yeni kayıtlarda ham ürün bedeli eksi supplierPaidAmount; eski kayıtlardaki genel ödeme dağılımı teyit edilmediği için ayrı bakiye olarak gösterilir.'},
 {id:'supplier_spend',canonical:'Tedarikçi bazında toplam alım tutarım ne kadar?',phrases:['tedarikci bazinda toplam alim','tedarikcilere gore alis tutari','hangi tedarikciden ne kadar aldim','tedarikci harcamalari'],formula:'Mal bedeli + nakliye + diğer doğrudan giderler tedarikçi bazında toplanır.'},
 {id:'stock_quantity',canonical:'Mevcut ürün stoklarımın miktarı nedir?',phrases:['mevcut urun stok miktari','hangi urunden ne kadar stok var','eldeki urun miktarlari','stok durumum'],formula:'Güncel ürün stok kartlarındaki miktarlar listelenir.'},
 {id:'stock_value',canonical:'Mevcut ürün stoklarımın mali değeri nedir?',phrases:['stoklarimin toplam degeri','mevcut stok mali degeri','eldeki urunlerin parasal degeri'],formula:'Her stok kartında miktar × kayıtlı birim maliyet; FIFO parti değerlemesi değildir.'},
 {id:'package_stock',canonical:'Ambalaj stoklarımın mevcut miktarı nedir?',phrases:['ambalaj stok miktari','hangi ambalajdan kac adet var','ambalaj adetlerim'],formula:'Ambalaj stok kartlarındaki adetler listelenir.'},
 {id:'package_value',canonical:'Ambalaj stoklarımın toplam mali değeri nedir?',phrases:['ambalaj stok degeri','ambalajlarimin toplam maliyeti','ambalaj envanter degeri'],formula:'Ambalaj adedi × kayıtlı ambalaj birim maliyeti.'},
 {id:'expense_total',canonical:'Sabit işletme giderlerimin toplamı ne kadar?',phrases:['isletme giderlerim','sabit gider toplamim','toplam gider kaydim','genel giderlerim ne kadar'],formula:'Seçilen dönemdeki operatingExpenses amount toplamı.'},
 {id:'gross_profit',canonical:'Brüt kârım ne kadar?',phrases:['brut karim','brut kar tutari','satislardan kalan brut kar','brut karlilik'],formula:'Teslim edilmiş satış cirosu − FIFO ürün maliyeti − ambalaj maliyeti − sipariş nakliyesi. Tüm maliyetler eksiksiz olmalıdır.'},
 {id:'net_profit',canonical:'Net kârım ne kadar?',phrases:['net karim','net kar tutari','tum giderlerden sonra karim','isletme net karliligi'],formula:'Ciro − satış maliyetleri − dönem işletme giderleri − dönem satış dışı çıkış maliyetleri.'},
 {id:'order_count',canonical:'Toplam kaç sipariş aldım?',phrases:['kac siparis aldim','toplam siparis sayisi','siparis adedim'],formula:'Seçilen dönemdeki teslim edilmiş sipariş sayısı.'},
 {id:'pending_deliveries',canonical:'Teslim bekleyen siparişlerim hangileri?',phrases:['teslim bekleyen siparis','teslim edilmemis siparis','bekleyen teslimat','kismi teslimat','teslimat oncesi alinan odeme'],formula:'Teslim edilmemiş siparişlerin saleTotal ve tahsilat toplamı; ciroya dahil edilmez.'},
 {id:'average_order',canonical:'Ortalama sipariş tutarı ne kadar?',phrases:['ortalama siparis tutari','siparis basina ortalama ciro','ortalama sepet tutari'],formula:'Seçilen dönem teslim edilmiş sipariş cirosu / sipariş sayısı.'},
 {id:'consignment_revenue',canonical:'Konsinye satışlardan elde ettiğim gelir ne kadar?',phrases:['konsinye satis geliri','konsinye cirosu','bayi konsinye satislarindan gelir'],formula:'Konsinye satılan miktar × kaydedilmiş birim satış fiyatı.'},
 {id:'consignment_remaining',canonical:'Henüz geri dönmeyen konsinye ürünler hangileri?',phrases:['geri donmeyen konsinye','konsinye kalan miktar','bayide kalan konsinye urun'],formula:'Gönderilen miktar − satılan miktar − iade edilen miktar.'},
 {id:'consignment_quantity',canonical:'Konsinye olarak verdiğim ürünlerin toplam miktarı nedir?',phrases:['konsinye verdigim miktar','bayilere gonderdigim konsinye urun','toplam konsinye miktari'],formula:'Konsinye kayıtlarındaki sentQty toplamı.'},
 {id:'waste_cost',canonical:'Fire kayıtlarının toplam maliyeti ne kadar?',phrases:['fire maliyetim','firelerin toplam maliyeti','fire kaynakli kayip'],formula:'Seçilen dönemde fire kayıtlarının costImpact toplamı.'},
 {id:'gift_sample_cost',canonical:'Hediye ve numune çıkışlarının toplam maliyeti nedir?',phrases:['hediye numune maliyeti','numune ve hediye gideri','bedelsiz urun maliyeti'],formula:'Hediye ve numune kayıtlarının costImpact toplamı.'}
];
// ---------------------------------------------------------------------------
// Analiz kütüphanesi: hazır soruların tek kaynağı. Ekrandaki liste de buradan gelir;
// böylece listede hesabı yazılmamış soru bulunamaz.
// ---------------------------------------------------------------------------
const DAY=86400000,DATE_RE=/^\d{4}-\d{2}-\d{2}$/;
const dayNo=key=>{const [y,m,d]=key.split('-').map(Number);return Math.round(Date.UTC(y,m-1,d)/DAY);};
const trDate=key=>DATE_RE.test(String(key||''))?key.slice(8,10)+'.'+key.slice(5,7)+'.'+key.slice(0,4):'tarihsiz';
const monthLabel=key=>new Intl.DateTimeFormat('tr-TR',{month:'long',year:'numeric'}).format(new Date(Number(key.slice(0,4)),Number(key.slice(5,7))-1,1));
const nextMonth=key=>localDateKey(new Date(Number(key.slice(0,4)),Number(key.slice(5,7)),1)).slice(0,7);
const money=v=>new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY',maximumFractionDigits:2}).format(M(v));
const minus=v=>N(v)>0?'−'+money(v):money(0);
const num=(v,digits=2)=>N(v).toLocaleString('tr-TR',{maximumFractionDigits:digits});
const PERIOD_LABELS={all:'Tüm zamanlar',year:'Bu yıl',month:'Bu ay','90d':'Son 90 gün','30d':'Son 30 gün','7d':'Son 7 gün'};
const MONTH_NAMES=['ocak','subat','mart','nisan','mayis','haziran','temmuz','agustos','eylul','ekim','kasim','aralik'];

function periodRange(period,today=new Date()){
 if(!period||period==='all')return null;
 const y=today.getFullYear(),m=today.getMonth(),d=today.getDate(),key=(...a)=>localDateKey(new Date(...a)),end=key(y,m,d);
 if(period==='month')return {start:key(y,m,1),end};
 if(period==='year')return {start:key(y,0,1),end};
 return {start:key(y,m,d-(period==='7d'?6:period==='30d'?29:89)),end};
}
// Eş uzunlukta önceki dönem: ayın ilk 10 günü, geçen ayın ilk 10 günüyle karşılaştırılır.
function previousRange(period,today=new Date()){
 if(!period||period==='all')return null;
 const y=today.getFullYear(),m=today.getMonth(),d=today.getDate(),key=(...a)=>localDateKey(new Date(...a));
 if(period==='month'){const last=new Date(y,m,0).getDate();return {start:key(y,m-1,1),end:key(y,m-1,Math.min(d,last)),label:'geçen ayın aynı günlerine göre'};}
 if(period==='year'){const last=new Date(y-1,m+1,0).getDate();return {start:key(y-1,0,1),end:key(y-1,m,Math.min(d,last)),label:'geçen yılın aynı dönemine göre'};}
 const n=period==='7d'?7:period==='30d'?30:90;
 return {start:key(y,m,d-2*n+1),end:key(y,m,d-n),label:'önceki '+n+' güne göre'};
}
// Serbest soruda geçen dönemi tanır; tanımadığı dönemi uydurmaz.
function textRange(q,today=new Date()){
 const y=today.getFullYear(),m=today.getMonth(),d=today.getDate(),key=(...a)=>localDateKey(new Date(...a)),end=key(y,m,d);
 const make=(label,start,stop)=>({label,range:{start,end:stop}});
 if(/\bbugune kadar\b|\btum zaman/.test(q))return {label:PERIOD_LABELS.all,range:null};
 if(/\bdun\b/.test(q))return make('Dün',key(y,m,d-1),key(y,m,d-1));
 if(/\bbugun\b/.test(q))return make('Bugün',end,end);
 const monday=d-((today.getDay()+6)%7);
 if(/\bgecen hafta\b/.test(q))return make('Geçen hafta',key(y,m,monday-7),key(y,m,monday-1));
 if(/\bbu hafta\b/.test(q))return make('Bu hafta',key(y,m,monday),end);
 if(/\bgecen ay\b/.test(q))return make('Geçen ay',key(y,m-1,1),key(y,m,0));
 if(/\bgecen yil\b/.test(q))return make('Geçen yıl',key(y-1,0,1),key(y-1,11,31));
 if(/\bbu ay\b/.test(q))return {label:PERIOD_LABELS.month,period:'month',range:periodRange('month',today)};
 if(/\bbu yil\b/.test(q))return {label:PERIOD_LABELS.year,period:'year',range:periodRange('year',today)};
 const days=q.match(/\bson (\d{1,3}) gun/);
 if(days&&Number(days[1])>0){const n=Number(days[1]);return make('Son '+n+' gün',key(y,m,d-n+1),end);}
 if(/\bson (uc|3) ay\b/.test(q))return {label:PERIOD_LABELS['90d'],period:'90d',range:periodRange('90d',today)};
 const named=q.match(new RegExp('\\b('+MONTH_NAMES.join('|')+')(?: ayi(?:nda|nin)?|(?:da|de|ta|te))?(?: (\\d{4}))?\\b'));
 if(named){const i=MONTH_NAMES.indexOf(named[1]),year=named[2]?Number(named[2]):(i>m?y-1:y);return make(monthLabel(year+'-'+String(i+1).padStart(2,'0')),key(year,i,1),key(year,i+1,0));}
 return null;
}
const inRange=(key,range)=>!range||(!!key&&key>=range.start&&key<=range.end);
const procurementDate=p=>String(p&&(p.procurementDate||p.date||p.createdAt)||'').slice(0,10);
const procurementCost=p=>N(p&&p.goodsCost)+N(p&&p.shipCost)+N(p&&p.pkgCost);
const customerId=name=>typeof L.customerKey==='function'?L.customerKey(name):String(name||'').trim().toLocaleLowerCase('tr-TR');
// Parçalı teslimat ayrı kayıtlardır ama tek sipariştir.
const orderCount=rows=>new Set(rows.filter(o=>!dealerSale(o)).map((o,i)=>o.orderGroupId?'g:'+o.orderGroupId:'o:'+(o.id||i))).size;
const paymentRows=o=>typeof L.getOrderPayments==='function'?L.getOrderPayments(o):(paid(o)>0?[{date:'',amount:paid(o)}]:[]);
const dealerCount=rows=>rows.filter(dealerSale).length,saleCount=rows=>orderCount(rows)+dealerCount(rows);
const saleText=(rows,word='sipariş')=>{const n=orderCount(rows),k=dealerCount(rows);return [n||!k?n+' '+word:'',k?k+' bayi satışı':''].filter(Boolean).join(', ');};
// Dönem tahsilatı paranın alındığı güne göre sayılır; tarihsiz eski tahsilatta sipariş tarihi kullanılır.
function cashIn(orders,range){
 let total=0,undated=0,advance=0;
 A(orders).forEach(o=>paymentRows(o).forEach(p=>{
  const has=DATE_RE.test(String(p.date||'').slice(0,10)),key=has?String(p.date).slice(0,10):orderDay(o);
  if(!inRange(key,range))return;
  total+=N(p.amount);if(!has)undated+=N(p.amount);if(!delivered(o))advance+=N(p.amount);
 }));
 return {total:M(total),undated:M(undated),advance:M(advance)};
}

function makeContext(state,opts){
 const today=opts.today||new Date(),todayKey=localDateKey(today),period=opts.period||'all';
 const range=opts.range!==undefined?opts.range:periodRange(period,today);
 const label=opts.label||PERIOD_LABELS[period]||'Seçilen dönem';
 const orders=A(state.orders).filter(Boolean),done=soldRecords(state),cash=cashRecords(state),waiting=orders.filter(o=>!delivered(o));
 const catalog=A(state.productCatalog),procurements=A(state.procurements).filter(Boolean);
 const pick=(rows,r)=>rows.filter(o=>inRange(date(o),r));
 const cache={};
 const once=(key,fn)=>key in cache?cache[key]:(cache[key]=fn());
 const ident=(id,name)=>{
  const find=value=>{const raw=String(value||'').trim();if(!raw)return null;const low=raw.toLocaleLowerCase('tr-TR');return catalog.find(p=>p&&p.id===raw)||catalog.find(p=>p&&[p.name,...A(p.aliases)].some(x=>String(x||'').trim().toLocaleLowerCase('tr-TR')===low))||null;};
  const def=find(id)||find(name),plain=def?String(def.name||name):product(name),oil=(def&&def.id==='prd_oil')||plain==='Zeytinyağı';
  return {key:def?String(def.id):plain,name:plain,unit:def&&def.saleUnit||(oil?'L':'kg'),stockUnit:def&&def.stockUnit||'kg',
   factor:oil?(N(state.oilKgPerLiter)>0?N(state.oilKgPerLiter):0.91):(def&&N(def.saleToStockFactor)>0?N(def.saleToStockFactor):1)};
 };
 const compute1=r=>once('d:'+JSON.stringify(r),()=>compute(state,{range:r,skipAudit:true}));
 const sum=(rows,fn)=>M(rows.reduce((s,x)=>s+N(fn(x)),0));
 const sales=rows=>sum(rows,o=>o.saleTotal);
 const open=o=>Math.max(0,M(N(o.saleTotal)-paid(o)));
 const profitRows=rows=>typeof L.aggregateProductProfitability==='function'?L.aggregateProductProfitability(rows,[],[],state.pkgCosts||{},catalog).filter(x=>x.quantity>0||x.revenue>0):null;
 // Satış satırları: indirimli sipariş toplamı satırlara oranlanır, liste fiyatı satış anındaki kayıttır.
 const items=rows=>rows.flatMap(o=>{
  const ls=lines(o).map(l=>{const id=ident(l.productId||o.productId,l.product||o.product),qty=N(l.qty),hasPrice=l.unitPrice!==null&&l.unitPrice!==undefined&&l.unitPrice!=='';return {order:o,...id,unit:String(l.saleUnitSnapshot||l.qtyUnit||id.unit),qty,gross:hasPrice?Math.max(0,qty*N(l.unitPrice)):(lines(o).length===1?Math.max(0,N(o.saleTotal)):0),list:N(l.listUnitPriceSnapshot)*qty};});
  const gross=ls.reduce((s,x)=>s+x.gross,0),scale=gross>0?Math.max(0,N(o.saleTotal))/gross:0;
  return ls.map(x=>({...x,revenue:x.gross*scale}));
 });
 const byProduct=rows=>{const map=new Map();rows.forEach(x=>{const r=map.get(x.key)||{key:x.key,name:x.name,unit:x.unit,qty:0,revenue:0,list:0,listed:0,listedQty:0,noList:0,mixed:false};if(r.unit!==x.unit)r.mixed=true;r.qty+=x.qty;r.revenue+=x.revenue;if(x.list>0){r.list+=x.list;r.listed+=x.revenue;r.listedQty+=x.qty;}else r.noList++;map.set(x.key,r);});return [...map.values()].sort((a,b)=>b.revenue-a.revenue);};
 const byCustomer=rows=>{const map=new Map();rows.forEach(o=>{const key=customerId(o.customer),r=map.get(key)||{key,name:String(o.customer||'').trim()||'Belirtilmemiş',revenue:0,open:0,rows:[]};r.revenue+=N(o.saleTotal);r.open+=open(o);r.rows.push(o);map.set(key,r);});return [...map.values()].map(r=>({...r,revenue:M(r.revenue),open:M(r.open),orders:saleCount(r.rows)})).sort((a,b)=>b.revenue-a.revenue);};
 const stock=()=>once('stock',()=>{const map=new Map();A(state.stock).forEach((s,i)=>{const id=ident(s.productId,s.category||s.name),r=map.get(id.key)||{...id,qty:0,value:0,batches:[]};r.stockUnit=s.unit||r.stockUnit;r.qty+=N(s.qty);r.value+=N(s.qty)*N(s.cost);r.batches.push({...s,qty:N(s.qty),cost:N(s.cost),date:String(s.procurementDate||s.receivedAt||s.createdAt||'').slice(0,10),i});map.set(id.key,r);});
  return [...map.values()].map(r=>{const live=r.batches.filter(b=>b.qty>0.0005).sort((a,b)=>a.date.localeCompare(b.date)||a.i-b.i);return {...r,qty:M(r.qty),value:M(r.value),live,avg:r.qty>0?r.value/r.qty:0,next:live.length?live[0].cost:0};});});
 const purchases=()=>once('purchases',()=>procurements.filter(p=>N(p.qty)>0).map(p=>({...ident(p.productId,p.product),row:p,date:procurementDate(p),qty:N(p.qty),total:procurementCost(p),unitCost:procurementCost(p)/N(p.qty),goodsUnit:N(p.goodsCost)/N(p.qty),supplier:String(p.supplier||'').trim()||'Belirtilmemiş'})).sort((a,b)=>a.date.localeCompare(b.date)));
 // Bugünkü satışın maliyeti: sıradaki parti + son satışlardaki ortalama ambalaj ve kargo payı.
 const saleCost=()=>once('saleCost',()=>{const rows=profitRows(done)||[];return stock().filter(s=>s.next>0).map(s=>{const p=rows.find(x=>(x.productId||x.product)===s.key)||{quantity:0},extra=p.quantity>0?(p.packageCost+p.shippingCost)/p.quantity:0,base=s.next*s.factor,sold=byProduct(items(done)).find(x=>x.key===s.key),listPrice=N((state.listPrices||{})[s.name]);return {...s,base,extra,sold:p.quantity>0,cost:M(base+extra),listPrice,avgPrice:sold&&sold.qty>0?sold.revenue/sold.qty:0,price:listPrice||(sold&&sold.qty>0?sold.revenue/sold.qty:0)};});});
 // Satış hızı son 90 günün teslim edilmiş satışlarından; iki satıştan azsa tahmin üretilmez.
 const coverage=()=>once('coverage',()=>stock().map(s=>{
  const all=items(done).filter(x=>x.key===s.key&&date(x.order)),from=localDateKey(new Date(today.getFullYear(),today.getMonth(),today.getDate()-89)),recent=all.filter(x=>date(x.order)>=from&&date(x.order)<=todayKey);
  const first=all.map(x=>date(x.order)).sort()[0],span=first?Math.min(90,dayNo(todayKey)-dayNo(first)+1):0;
  const used=recent.reduce((t,x)=>t+(typeof L.orderLineStockQty==='function'&&x.unit===x.stockUnit?x.qty:x.qty*x.factor),0);
  const known=new Set(recent.map(x=>x.order)).size>=2&&span>=14&&used>0;
  return {...s,known,perDay:known?used/span:0,days:known?Math.floor(s.qty/(used/span)):null,span};
 }));
 const months=(rows,fn)=>{const keys=rows.map(x=>date(x).slice(0,7)).filter(k=>/^\d{4}-\d{2}$/.test(k)).sort();if(!keys.length)return [];const out=[],last=todayKey.slice(0,7)>keys.at(-1)?todayKey.slice(0,7):keys.at(-1);for(let k=keys[0];k<=last;k=nextMonth(k)){const list=rows.filter(x=>date(x).startsWith(k));out.push({key:k,label:monthLabel(k),rows:list,...(fn?fn(list,k):{})});}return out;};
 const overdue=()=>once('overdue',()=>{const list=done.filter(o=>open(o)>0.01);return {late:list.filter(o=>DATE_RE.test(String(o.dueDate||''))&&o.dueDate<todayKey).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)),undated:list.filter(o=>!DATE_RE.test(String(o.dueDate||'')))};});
 const suppliers=rows=>{const used=advanceUseMap(procurements),map=new Map();rows.forEach(p=>{const name=String(p.supplier||'').trim()||'Belirtilmemiş',key=supplierKey(name),r=map.get(key)||{name,total:0,count:0,debt:0,legacy:0,advance:0,units:{}};const has=Object.prototype.hasOwnProperty.call(p,'supplierPaidAmount'),id=ident(p.productId,p.product);r.total+=procurementCost(p);r.count++;r.debt+=has?Math.max(0,N(p.goodsCost)-N(p.supplierPaidAmount)-appliedAdvance(p)):0;r.legacy+=has?0:Math.max(0,procurementCost(p)-N(p.paidAmount));r.advance+=Math.max(0,N(p.supplierAdvanceAmount)-(used.get(String(p.id||''))||0));const u=r.units[id.key]||(r.units[id.key]={name:id.name,unit:String(p.purchaseUnitSnapshot||id.stockUnit),qty:0,total:0,goods:0,count:0});u.qty+=N(p.qty);u.total+=procurementCost(p);u.goods+=N(p.goodsCost);u.count++;map.set(key,r);});return [...map.values()].sort((a,b)=>b.total-a.total);};
 const consignments=()=>once('cons',()=>A(state.consignments).filter(Boolean).map(c=>{const id=ident(c.productId,c.product),left=Math.max(0,N(c.sentQty)-N(c.soldQty)-N(c.returnedQty)),value=xs=>A(xs).reduce((t,m)=>t+N(m.qty)*N(m.cost),0),valid=A(c.stockMovements).length>0&&A(c.stockMovements).every(m=>m&&!m.missingCost&&N(m.qty)>0&&N(m.cost)>0),net=N(c.sentQty)-N(c.returnedQty);return {...id,partner:String(c.partner||'Bayi'),unit:String(c.qtyUnit||id.unit),sent:N(c.sentQty),sold:N(c.soldQty),returned:N(c.returnedQty),left,income:countedSale(c)?M(N(c.soldQty)*N(c.unitPrice)):0,cost:valid&&net>0?(value(c.stockMovements)-value(c.returnedStockMovements))*left/net:(left>0?null:0),date:String(c.date||'').slice(0,10)};}));
 return {state,opts,today,todayKey,period,range,label,orders,cash,done,waiting,procurements,pick,compute:compute1,d:compute1(range),
  rows:pick(done,range),sum,sales,open,ident,profitRows,items,byProduct,byCustomer,stock,purchases,saleCost,coverage,months,overdue,suppliers,consignments,
  wasteRows:A(state.wasteLogs).filter(w=>w&&inRange(date(w),range)),targetMargin:Math.max(1,Math.min(80,N(opts.targetMargin)||25))};
}

const linesOf=(rows,fn,empty='Bu dönemde kayıt yok.')=>rows.length?rows.map(fn).join('\n'):empty;
const result=(title,value,detail='',formula='',status='ok')=>({title,value,detail,formula,status});
const missingCost=(what,detail)=>result('Ürün bazında kârlılık doğrulanamadı',what||'Ürün maliyeti satışla eşleşmiyor.',detail||'Satışın stok partisi veya ambalaj maliyeti eksik olduğu için ürün kârı ya da fiyat önerisi üretilmedi.','Eksik maliyetle tahmin yapılmaz.','incomplete');
const change=(now,before)=>before>0?(now>=before?'Artış ':'Azalış ')+money(Math.abs(now-before))+' ('+pctText(Math.abs((now-before)/before*100))+')':now>0?'Önceki dönemde satış yok; oran hesaplanamaz.':'İki dönemde de satış yok.';
const qtyByUnit=rows=>{const map=new Map();rows.forEach(x=>{const key=x.key+'|'+x.unit,r=map.get(key)||{name:x.name,unit:x.unit,qty:0};r.qty+=x.qty;map.set(key,r);});return [...map.values()].map(x=>x.name+': '+num(x.qty,3)+' '+x.unit);};
const needProfit=(c,rows,fn)=>{const all=c.profitRows(rows);if(!all||!all.length)return all&&!rows.length?result('Ürün bazında kârlılık','Bu dönemde teslim edilmiş satış yok.'):missingCost();const ok=all.filter(x=>x.profit!==null),bad=all.filter(x=>x.profit===null);if(!ok.length)return missingCost();const r=fn(ok);if(bad.length){r.status='partial';r.detail=(r.detail?r.detail+'\n':'')+'Maliyeti eksik olduğu için dışarıda kalan: '+bad.map(x=>x.product).join(', ');}return r;};
const unitText=x=>x.saleUnit==='L'?'L':x.saleUnit||'kg';
const F={
 revenue:'Teslim edilmiş siparişlerin satış tutarları ile bayinin bildirdiği konsinye satışları toplanır. Satış, teslim edildiği güne yazılır.',
 gross:'Ciro − ürün maliyeti (stok partisinden) − ambalaj − satış kargosu.',
 cost:'Mal bedeli + nakliye + diğer doğrudan giderler, alınan miktara bölünür.',
 collected:'Ödemeler alındıkları güne göre sayılır.'
};
const orderText=(c,o)=>trDate(date(o))+' · '+(o.customer||'Müşteri belirtilmemiş')+' · '+lines(o).map(l=>(l.product||o.product||'Ürün')+' '+num(l.qty)+' '+(l.qtyUnit||c.ident(l.productId,l.product||o.product).unit)).join(', ');
const monthTable=c=>c.months(c.range?c.rows:c.done,(rows,k)=>{const d=c.compute(rows.length?{start:k+'-01',end:k+'-31'}:{start:'0000-01-01',end:'0000-01-01'});return {revenue:c.sales(rows),d};});
const revenueAnswer=(c,title,range)=>{const rows=c.pick(c.done,range);return result(title,money(c.sales(rows)),saleText(rows,'teslim edilmiş sipariş')+'.'+(c.waiting.length&&!range?'\nTeslim bekleyen '+orderCount(c.waiting)+' sipariş ('+money(c.sales(c.waiting))+') ciroya dahil değil.':''),F.revenue);};
const compareAnswer=(c,period,title,a,b)=>{const prev=previousRange(period,c.today),nowRows=c.pick(c.done,periodRange(period,c.today)),oldRows=c.pick(c.done,prev),now=c.sales(nowRows),old=c.sales(oldRows);return result(title,change(now,old),a+': '+money(now)+' · '+saleText(nowRows)+'\n'+b+' ('+trDate(prev.start)+' – '+trDate(prev.end)+'): '+money(old)+' · '+saleText(oldRows),'Bugüne kadarki dönem, önceki dönemin aynı günleriyle karşılaştırılır.',old?'ok':'partial');};
const extremeMonth=(c,best,rows,title)=>{const list=c.months(rows,r=>({revenue:c.sales(r)}));if(!list.length)return result(title,'Tarihli satış yok.');const s=[...list].sort((a,b)=>best?b.revenue-a.revenue:a.revenue-b.revenue)[0],current=c.todayKey.slice(0,7);return result(title,s.label+': '+money(s.revenue),linesOf(list.slice(-12),x=>x.label+(x.key===current?' (sürüyor)':'')+': '+money(x.revenue)),'Aylık cirolar karşılaştırılır; satışsız aylar ₺0 sayılır.');};
const productQty=c=>{const rows=c.byProduct(c.items(c.rows));return result('Ürün bazında satış miktarı',linesOf(rows,x=>x.name+': '+(x.mixed?'birimler karışık, toplanmadı':num(x.qty,3)+' '+x.unit)),'','Teslim edilmiş sipariş satırlarındaki miktarlar toplanır.');};
const topCustomers=(c,asc)=>{const rows=c.byCustomer(c.rows),list=asc?[...rows].reverse():rows;return result(asc?'En az satış yapılan müşteriler':'En çok satış yapılan müşteriler',linesOf(list.slice(0,10),x=>x.name+': '+money(x.revenue)+' · '+x.orders+' sipariş'),rows.length+' müşteri, toplam '+money(c.sales(c.rows))+'.',F.revenue);};
const receivables=c=>{const rows=c.byCustomer(c.done).filter(x=>x.open>0.01).sort((a,b)=>b.open-a.open);return result('Müşteri alacakları',linesOf(rows,x=>x.name+': '+money(x.open),'Ödenmemiş müşteri borcu yok.'),'Toplam: '+money(rows.reduce((s,x)=>s+x.open,0)),'Teslim edilmiş siparişin tutarından tahsilat çıkarılır.');};
const supplierDebt=c=>{const rows=c.suppliers(c.procurements),debt=M(rows.reduce((s,x)=>s+x.debt,0)),old=M(rows.reduce((s,x)=>s+x.legacy,0));return result('Tedarikçi borçları',money(debt),linesOf(rows.filter(x=>x.debt>0.01).sort((a,b)=>b.debt-a.debt),x=>x.name+': '+money(x.debt),'Açık tedarikçi borcu yok.')+(old>0?'\nTeyit edilmemiş eski kayıt bakiyesi: '+money(old)+' (borca dahil değil)':''),'Mal bedelinden tedarikçiye ödenen ve mahsup edilen avans çıkarılır.');};
const productRevenue=c=>result('Ürün bazında satış cirosu',linesOf(c.byProduct(c.items(c.rows)),x=>x.name+': '+money(x.revenue)),'','Çok ürünlü siparişte tutar, satırların payına göre dağıtılır.');
const priceRaise=c=>{const goal=c.targetMargin,rows=c.saleCost();if(!rows.length)return missingCost('Stokta maliyeti bilinen ürün yok.');const low=rows.filter(x=>x.price>0&&(x.price-x.cost)/x.price*100<goal-0.05);return result('Fiyatı gözden geçirilecek ürünler',linesOf(low,x=>x.name+': '+money(x.price)+' → en az '+money(x.cost/(1-goal/100))+' / '+x.unit,'Tüm ürünler %'+num(goal)+' hedef marjın üzerinde.'),rows.filter(x=>x.price>0).map(x=>x.name+' bugünkü marj: '+pctText((x.price-x.cost)/x.price*100)).join('\n'),'Hedef marjın (%'+num(goal)+') altında kalan ürünler listelenir. Fiyat: liste fiyatı, yoksa ortalama satış fiyatı.');};
const criticalStock=c=>{const min=N(c.state.minStockThreshold),low=c.stock().filter(x=>x.qty<=min),cover=c.coverage().filter(x=>x.days!==null&&x.days<=30&&x.qty>min);return result('Yenilenmesi gereken ürün stokları',linesOf([...low.map(x=>x.name+': '+num(x.qty)+' '+x.stockUnit+' kaldı (eşik '+num(min)+')'),...cover.map(x=>x.name+': '+num(x.qty)+' '+x.stockUnit+', satış hızına göre yaklaşık '+x.days+' gün')],x=>x,'Yenilenmesi gereken ürün yok.'),'','Tüm partilerin toplamı, tanımlı kritik eşik ve son 90 günün satış hızıyla karşılaştırılır.');};
const coverageAnswer=c=>{const rows=c.coverage().filter(x=>x.qty>0),known=rows.filter(x=>x.days!==null);if(!known.length)return result('Stok yeterlilik süresi doğrulanamadı','Yeterli satış geçmişi yok.','Tahmin için bir üründe en az iki satış ve iki haftalık geçmiş gerekir.','','incomplete');const add=n=>trDate(localDateKey(new Date(c.today.getFullYear(),c.today.getMonth(),c.today.getDate()+n)));return result('Stok ne kadar yeter?',linesOf(known.sort((a,b)=>a.days-b.days),x=>x.name+': yaklaşık '+x.days+' gün ('+(x.days>365?'1 yıldan uzun':add(x.days))+')'),known.map(x=>x.name+' günlük satış: '+num(x.perDay,2)+' '+x.stockUnit).join('\n')+(rows.length>known.length?'\nSatış geçmişi yetersiz: '+rows.filter(x=>x.days===null).map(x=>x.name).join(', '):''),'Kalan stok ÷ son 90 günün günlük ortalama satışı. Mevsimlik değişim hesaba katılmaz.','partial');};
const wasteAnswer=(c,types,title,mode)=>{const rows=c.wasteRows.filter(w=>types.includes(norm(w.type)));const q=rows.map(w=>({...c.ident(w.productId,w.product),unit:String(w.qtyUnit||c.ident(w.productId,w.product).unit),qty:N(w.qty)}));return mode==='qty'?result(title,linesOf(qtyByUnit(q),x=>x),rows.length+' kayıt · maliyeti '+money(c.sum(rows,w=>w.costImpact)),'Farklı ürün ve birimler birbirine eklenmez.'):result(title,money(c.sum(rows,w=>w.costImpact)),rows.length+' kayıt.'+(q.length?'\n'+qtyByUnit(q).join('\n'):''),'Çıkışların kayıtlı ürün ve ambalaj maliyeti toplanır.');};
const profitAnswer=(c,net)=>{const d=c.d;if(!d.costComplete)return result(net?'Net kâr doğrulanamadı':'Brüt kâr doğrulanamadı',d.incomplete+' siparişte maliyet eksik.','Eksik maliyetler tamamlanmadan kâr gösterilmez.',F.gross,'incomplete');if(net&&d.periodWasteIncomplete)return result('Dönem net kârı doğrulanamadı','Bazı fire, hediye veya numune kayıtlarının tarihi yok.','Bu maliyetler döneme yerleştirilemediği için net kâr gösterilmez.','','incomplete');const parts='Ciro: '+money(d.revenue)+'\nÜrün maliyeti: '+minus(d.productCost)+'\nAmbalaj: '+minus(d.packagingCost)+'\nSatış kargosu: '+minus(d.shippingCost);return net?result('Net kâr',money(d.netProfit),parts+'\nİşletme giderleri: '+minus(d.expenseTotal)+'\nFire, hediye, numune: '+minus(d.wasteCost)+(d.netMargin!==null?'\nNet marj: '+pctText(d.netMargin):''),'Brüt kâr − işletme giderleri − fire, hediye ve numune maliyeti.'):result('Brüt kâr',money(d.grossProfit),parts+(d.grossMargin!==null?'\nBrüt marj: '+pctText(d.grossMargin):''),F.gross);};
const discounts=c=>c.byProduct(c.items(c.rows)).filter(x=>x.list>0);
const noList=(c)=>c.items(c.rows).some(x=>!(x.list>0))?'\nListe fiyatı kayıtlı olmayan satışlar hesaba katılmadı.':'';
const monthly=(c,pickValue,title,formula)=>{const rows=monthTable(c);if(!rows.length)return result(title,'Tarihli satış yok.');const bad=rows.filter(x=>pickValue(x)===null).length;return result(title,linesOf(rows.slice(-12),x=>x.label+': '+(pickValue(x)===null?'maliyet eksik':money(pickValue(x)))),rows.length>12?'Son 12 ay gösterilir.':'',formula,bad?'partial':'ok');};
const lastPurchases=c=>{const map=new Map();c.purchases().forEach(p=>{if(!map.has(p.key))map.set(p.key,[]);map.get(p.key).push(p);});return [...map.values()];};
const orderGross=(c,o)=>{const d=compute({...c.state,orders:[o]},{skipAudit:true});return d.grossProfit;};

/* Öncelikli işler: para ve teslimat riski en üstte. Ekrandaki kart ve yönetici soruları aynı listeyi kullanır. */
function priorityList(c){
 const list=[],add=(score,title,detail,tab)=>list.push({score,title,detail,tab});
 const late=c.overdue().late,lateSum=M(late.reduce((s,o)=>s+c.open(o),0));
 if(late.length)add(100,'Vadesi geçmiş alacak: '+money(lateSum),late.slice(0,3).map(o=>(o.customer||'Müşteri')+' · '+(dayNo(c.todayKey)-dayNo(o.dueDate))+' gün gecikti').join(', '),'customers');
 const a=c.audit();
 if(a.counts.high)add(95,a.counts.high+' kritik kayıt tutarsızlığı',a.issues.find(x=>x.severity==='high').message,'audit');
 const min=N(c.state.minStockThreshold);
 c.coverage().forEach(x=>{if(x.qty<=0.0005)add(80,x.name+' stokta kalmadı','Yeni alım planlayın.','procurement');else if(x.days!==null&&x.days<=30)add(90-x.days,x.name+' yaklaşık '+x.days+' gün yeter',num(x.qty)+' '+x.stockUnit+' kaldı.','procurement');else if(x.qty<=min)add(60,x.name+' kritik eşikte',num(x.qty)+' '+x.stockUnit+' kaldı, eşik '+num(min)+'.','procurement');});
 const broken=c.waiting.filter(o=>promised(o)&&promised(o)<c.todayKey),dueToday=c.waiting.filter(o=>promised(o)===c.todayKey),names=rows=>rows.slice(0,3).map(o=>o.customer||'Müşteri').join(', ')+' · '+money(c.sales(rows));
 if(broken.length)add(92,orderCount(broken)+' siparişin söz verilen teslim günü geçti',names(broken),'orders');
 if(dueToday.length)add(86,'Bugün teslim edilecek '+orderCount(dueToday)+' sipariş var',names(dueToday),'orders');
 const old=c.waiting.filter(o=>!promised(o)&&date(o)&&dayNo(c.todayKey)-dayNo(date(o))>=3);
 if(old.length)add(75,orderCount(old)+' sipariş 3 günden uzun süredir teslim bekliyor',old.slice(0,3).map(o=>o.customer||'Müşteri').join(', ')+' · '+money(c.sales(old)),'orders');
 const all=c.compute(null);
 if(all.incomplete)add(70,all.incomplete+' satışın maliyeti eksik','Tamamlanmadan kâr hesaplanamaz.','audit');
 const rows=c.saleCost().filter(x=>x.price>0&&x.price<x.cost);
 rows.forEach(x=>add(85,x.name+' maliyetinin altında fiyatlı','Fiyat '+money(x.price)+', maliyet '+money(x.cost)+' / '+x.unit+'.','products'));
 const soon=c.done.filter(o=>c.open(o)>0.01&&!late.includes(o)),soonSum=M(soon.reduce((s,o)=>s+c.open(o),0));
 if(soonSum>0)add(50,'Vadesi geçmemiş alacak: '+money(soonSum),soon.length+' siparişte tahsilat bekleniyor.','customers');
 const pk=stockAlerts(c.state).packages.map(x=>[x.name,x.qty]);
 if(pk.length)add(55,'Azalan ambalaj: '+pk.map(([k])=>k).slice(0,3).join(', '),pk.map(([k,v])=>k+' '+num(v)+' adet').slice(0,3).join(', '),'stock');
 const debt=c.compute(null).supplierDebt;
 if(debt>0)add(45,'Tedarikçi borcu: '+money(debt),'Ödeme planınıza ekleyin.','procurement');
 return list.sort((x,y)=>y.score-x.score);
}
const priorityText=xs=>linesOf(xs,(x,i)=>(i+1)+'. '+x.title+(x.detail?' — '+x.detail:''),'Şu anda acil görünen bir konu yok.');

const LIBRARY=[
['Satış ve Ciro',[
 ['Bugüne kadar toplam satış cirom ne kadar?',c=>revenueAnswer(c,'Toplam satış cirosu',null)],
 ['Bu ay toplam satış cirom ne kadar?',c=>revenueAnswer(c,'Bu ay satış cirosu',periodRange('month',c.today))],
 ['Bu yıl toplam satış cirom ne kadar?',c=>revenueAnswer(c,'Bu yıl satış cirosu',periodRange('year',c.today))],
 ['Geçen aya göre satış cirom ne kadar değişti?',c=>compareAnswer(c,'month','Aylık ciro karşılaştırması','Bu ay','Geçen ay'),['Bu ay ile geçen ayın satışlarını karşılaştır.']],
 ['Geçen yılın aynı dönemine göre satışlarım nasıl değişti?',c=>compareAnswer(c,'year','Yıllık ciro karşılaştırması','Bu yıl','Geçen yıl'),['Bu yıl ile geçen yılın satışlarını karşılaştır.']],
 ['En çok satış yaptığım ay hangisi?',c=>extremeMonth(c,true,c.rows,'En yüksek cirolu ay')],
 ['En az satış yaptığım ay hangisi?',c=>extremeMonth(c,false,c.rows,'En düşük cirolu ay')],
 ['Haftalık ortalama satış tutarım ne kadar?',c=>{const keys=c.rows.map(date).filter(Boolean).sort();if(!keys.length)return result('Haftalık ortalama satış','Tarihli satış yok.');const end=c.range?c.range.end:c.todayKey,days=Math.max(7,dayNo(end<c.todayKey?end:c.todayKey)-dayNo(keys[0])+1);return result('Haftalık ortalama satış',money(c.sales(c.rows)/(days/7)),money(c.sales(c.rows))+' ciro, '+num(days/7,1)+' hafta ('+trDate(keys[0])+' tarihinden itibaren).','Ciro ÷ ilk satıştan bu yana geçen hafta sayısı; satışsız haftalar dahildir.');}],
 ['Satış miktarım ve satış cirom zaman içinde nasıl değişiyor?',c=>{const rows=c.months(c.rows,r=>({revenue:c.sales(r),qty:c.byProduct(c.items(r)).map(x=>x.name+' '+num(x.qty)+' '+x.unit).join(', ')}));return result('Aylık satış miktarı ve ciro',linesOf(rows.slice(-12),x=>x.label+': '+money(x.revenue)+(x.qty?' · '+x.qty:'')),'',F.revenue);}]
]],
['Müşteriler',[
 ['En çok satış yaptığım müşteriler kimler?',c=>topCustomers(c),['En yüksek ciroyu hangi müşteriden elde ettim?','Hangi müşterilerin toplam alışveriş tutarı en yüksek?']],
 ['En az satış yaptığım müşteriler kimler?',c=>topCustomers(c,true)],
 ['En çok sipariş hangi müşteriden geliyor?',c=>{const rows=c.byCustomer(c.rows).sort((a,b)=>b.orders-a.orders||b.revenue-a.revenue);return result('Sipariş sayısına göre müşteriler',linesOf(rows.slice(0,10),x=>x.name+': '+x.orders+' sipariş · '+money(x.revenue)),'','Parçalı teslimatlar tek sipariş sayılır.');}],
 ['En düzenli sipariş veren müşteriler kimler?',c=>{const rows=c.byCustomer(c.rows).map(x=>{const days=[...new Set(x.rows.map(orderDay).filter(Boolean))].sort();return {...x,days,gap:days.length>1?(dayNo(days.at(-1))-dayNo(days[0]))/(days.length-1):0};}).filter(x=>x.days.length>=2).sort((a,b)=>b.days.length-a.days.length||a.gap-b.gap);return result('Tekrar sipariş veren müşteriler',linesOf(rows.slice(0,10),x=>x.name+': '+x.days.length+' farklı gün · ortalama '+num(x.gap,0)+' günde bir','Birden fazla kez alışveriş yapan müşteri yok.'),'','En az iki farklı günde alışveriş yapanlar, sıklığa göre sıralanır.');}],
 ['Uzun süredir sipariş vermeyen müşteriler hangileri?',c=>{const rows=c.byCustomer(c.orders).map(x=>({...x,last:x.rows.map(orderDay).filter(Boolean).sort().at(-1)})).filter(x=>x.last).map(x=>({...x,idle:dayNo(c.todayKey)-dayNo(x.last)})).filter(x=>x.idle>=60).sort((a,b)=>b.idle-a.idle);return result('60 günden uzun süredir sipariş vermeyenler',linesOf(rows.slice(0,15),x=>x.name+': '+x.idle+' gün önce ('+trDate(x.last)+')','Herkes son 60 gün içinde sipariş vermiş.'),'','Son sipariş tarihinden bugüne geçen gün; seçilen dönemden bağımsızdır.');}],
 ['Müşteri başına ortalama satış tutarım ne kadar?',c=>{const n=c.byCustomer(c.rows).length;return result('Müşteri başına ortalama satış',n?money(c.sales(c.rows)/n):'Satış yok.',n+' müşteri · toplam '+money(c.sales(c.rows)),'Ciro ÷ alışveriş yapan müşteri sayısı.');}],
 ['Yeni müşterilerden elde ettiğim ciro ne kadar?',c=>{const range=c.range||periodRange('90d',c.today),label=c.range?c.label:'Son 90 gün',rows=c.byCustomer(c.done).filter(x=>{const first=x.rows.map(date).filter(Boolean).sort()[0];return first&&inRange(first,range);}).map(x=>({...x,now:c.sales(c.pick(x.rows,range))}));return result('Yeni müşterilerden ciro ('+label+')',money(rows.reduce((s,x)=>s+x.now,0)),linesOf(rows,x=>x.name+': '+money(x.now),'Bu dönemde ilk kez alışveriş yapan müşteri yok.'),'İlk alışverişi bu döneme denk gelen müşterilerin aynı dönemdeki cirosu.');}],
 ['Hangi müşteriler satışlarımın büyük bölümünü oluşturuyor?',c=>{const rows=c.byCustomer(c.rows),total=c.sales(c.rows);let run=0;const top=[];for(const x of rows){if(run>=total*0.8)break;run+=x.revenue;top.push(x);}return result('Cironun %80\'ini oluşturan müşteriler',linesOf(top,x=>x.name+': '+pctText(x.revenue/total*100)+' · '+money(x.revenue)),top.length?top.length+' / '+rows.length+' müşteri cironun '+pctText(run/total*100)+' kadarını oluşturuyor.':'','Müşteriler cirodaki paylarına göre sıralanıp %80\'e kadar toplanır.');}],
 ['Müşteri bazında dönemsel satış değişimini göster.',c=>{const p=c.range&&PERIOD_LABELS[c.period]&&c.period!=='all'?c.period:'90d',prev=previousRange(p,c.today),now=c.byCustomer(c.pick(c.done,periodRange(p,c.today))),old=c.byCustomer(c.pick(c.done,prev)),names=new Map([...old,...now].map(x=>[x.key,x.name]));const rows=[...names].map(([k,name])=>({name,a:(now.find(x=>x.key===k)||{revenue:0}).revenue,b:(old.find(x=>x.key===k)||{revenue:0}).revenue})).sort((x,y)=>Math.abs(y.a-y.b)-Math.abs(x.a-x.b));return result('Müşteri bazında değişim ('+PERIOD_LABELS[p]+')',linesOf(rows.slice(0,12),x=>x.name+': '+money(x.b)+' → '+money(x.a)),'Değişim '+prev.label+' gösterilir.','İki eş uzunluktaki dönemin müşteri ciroları karşılaştırılır.');}]
]],
['Ürün ve Kârlılık',[
 ['En çok sattığım ürün hangisi?',c=>{const r=c.byProduct(c.items(c.rows));return result('En çok satan ürün',r.length?r[0].name+': '+money(r[0].revenue):'Satış yok.',linesOf(r,x=>x.name+': '+money(x.revenue)+' · '+num(x.qty)+' '+x.unit,''),'Litre ve kilogram karşılaştırılamadığı için sıralama ciroya göredir.');},['En çok satılan ürün hangisi?']],
 ['En az sattığım ürün hangisi?',c=>{const r=c.byProduct(c.items(c.rows)),x=r.at(-1);return result('En az satan ürün',x?x.name+': '+money(x.revenue):'Satış yok.',linesOf([...r].reverse(),y=>y.name+': '+money(y.revenue)+' · '+num(y.qty)+' '+y.unit,''),'Satışı olan ürünler ciroya göre sıralanır.');}],
 ['Ürün bazında toplam satış miktarım nedir?',productQty,['Toplam satış miktarım ürün bazında nedir?']],
 ['Ürün bazında toplam satış cirom nedir?',productRevenue],
 ['Ürün bazında brüt kârım ne kadar?',c=>needProfit(c,c.rows,xs=>result('Ürün bazında brüt kâr',linesOf([...xs].sort((a,b)=>b.profit-a.profit),x=>x.product+': '+money(x.profit)+' · marj '+pctText(x.marginPct)),'Toplam: '+money(xs.reduce((s,x)=>s+x.profit,0)),F.gross)),['Ürünlerimin kârlılık sıralaması nasıl?']],
 ['En yüksek brüt kâr oranına sahip ürün hangisi?',c=>needProfit(c,c.rows,xs=>{const s=[...xs].sort((a,b)=>b.marginPct-a.marginPct);return result('En yüksek brüt marj',s[0].product+': '+pctText(s[0].marginPct),linesOf(s,x=>x.product+': '+pctText(x.marginPct)),'Brüt kâr ÷ ciro × 100.');})],
 ['En düşük brüt kâr oranına sahip ürün hangisi?',c=>needProfit(c,c.rows,xs=>{const s=[...xs].sort((a,b)=>a.marginPct-b.marginPct);return result('En düşük brüt marj',s[0].product+': '+pctText(s[0].marginPct),linesOf(s,x=>x.product+': '+pctText(x.marginPct)),'Brüt kâr ÷ ciro × 100.');})],
 ['Hangi ürünün maliyeti satış fiyatına göre çok yüksek?',c=>needProfit(c,c.rows,xs=>{const s=xs.map(x=>({...x,share:100-x.marginPct})).sort((a,b)=>b.share-a.share);return result('Maliyetin satış fiyatındaki payı',linesOf(s,x=>x.product+': '+pctText(x.share)),s[0].product+' için her 100 liralık satışın '+num(s[0].share,0)+' lirası maliyet.','Ürün + ambalaj + kargo maliyeti ÷ ciro × 100.');})]
]],
['Fiyat ve İndirim',[
 ['Hangi ürünün satış fiyatını artırmam gerekiyor?',priceRaise,['Mevcut fiyatlarımı artırmam gereken ürünler hangileri?']],
 ['Bir ürünü zarar etmeden satabileceğim en düşük fiyat nedir?',c=>{const r=c.saleCost();return r.length?result('Zarar etmeden en düşük satış fiyatı',linesOf(r,x=>x.name+': '+money(x.cost)+' / '+x.unit),linesOf(r,x=>x.name+': ürün '+money(x.base)+(x.sold?' + ambalaj ve kargo '+money(x.extra):' (satışı olmadığı için ambalaj payı eklenemedi)')),'Sıradaki partinin maliyeti + geçmiş satışlardaki ortalama ambalaj ve kargo payı. İşletme giderleri dahil değildir.',r.every(x=>x.sold)?'ok':'partial'):missingCost('Stokta maliyeti bilinen ürün yok.');}],
 ['Hedeflediğim brüt kâr oranına göre satış fiyatım ne olmalı?',c=>{const r=c.saleCost(),g=c.targetMargin;return r.length?result('%'+num(g)+' brüt marj için satış fiyatı',linesOf(r,x=>x.name+': '+money(x.cost/(1-g/100))+' / '+x.unit),linesOf(r,x=>x.name+': maliyet '+money(x.cost)+(x.price?', bugünkü fiyat '+money(x.price):'')),'Birim maliyet ÷ (1 − hedef marj). Hedefi Ürün bölümündeki fiyat hesabından değiştirebilirsiniz.'):missingCost('Stokta maliyeti bilinen ürün yok.');}],
 ['Farklı satış fiyatı senaryolarında tahmini brüt kârım ne olur?',c=>{const r=c.saleCost().filter(x=>x.price>0);return r.length?result('Fiyat senaryoları (birim brüt kâr)',linesOf(r,x=>x.name+': '+[-10,0,10].map(p=>{const price=x.price*(1+p/100);return (p>0?'%'+p+' zam ':p<0?'%'+-p+' indirim ':'bugün ')+money(price-x.cost);}).join(' · ')),linesOf(r,x=>x.name+': fiyat '+money(x.price)+', maliyet '+money(x.cost)+' / '+x.unit),'Satış fiyatı − birim maliyet. Fiyatın satış miktarına etkisi tahmin edilmez.','partial'):missingCost('Fiyatı ve maliyeti birlikte bilinen ürün yok.');}],
 ['Ürün bazında ortalama gerçekleşen satış fiyatım nedir?',c=>result('Ortalama gerçekleşen satış fiyatı',linesOf(c.byProduct(c.items(c.rows)).filter(x=>x.qty>0),x=>x.name+': '+(x.mixed?'birimler karışık':money(x.revenue/x.qty)+' / '+x.unit)),'','Ürün cirosu ÷ satılan miktar.')],
 ['Liste fiyatı ile gerçekleşen satış fiyatı arasındaki fark nedir?',c=>{const r=discounts(c);return result('Liste ve gerçekleşen fiyat',linesOf(r,x=>x.name+': liste '+money(x.list/x.listedQty)+', gerçekleşen '+money(x.listed/x.listedQty)+' / '+x.unit,'Liste fiyatı kayıtlı satış yok.'),(r.length?'Toplam fark: '+money(r.reduce((s,x)=>s+x.list-x.listed,0)):'')+noList(c),'Liste fiyatı, satış anında kaydedilen fiyattır.',noList(c)?'partial':'ok');}],
 ['Ürün bazında uyguladığım ortalama indirim oranı nedir?',c=>{const r=discounts(c);return result('Ürün bazında ortalama indirim',linesOf(r,x=>x.name+': '+pctText(Math.max(0,(x.list-x.listed)/x.list*100)),'Liste fiyatı kayıtlı satış yok.'),noList(c).trim(),'(Liste tutarı − satış tutarı) ÷ liste tutarı × 100.',noList(c)?'partial':'ok');}],
 ['En fazla indirim yaptığım müşteriler kimler?',c=>{const map=new Map();c.items(c.rows).filter(x=>x.list>0).forEach(x=>{const k=customerId(x.order.customer),r=map.get(k)||{name:String(x.order.customer||'Belirtilmemiş').trim(),list:0,off:0};r.list+=x.list;r.off+=x.list-x.revenue;map.set(k,r);});const r=[...map.values()].filter(x=>x.off>0.01).sort((a,b)=>b.off-a.off);return result('Müşteri bazında indirim',linesOf(r.slice(0,10),x=>x.name+': '+money(x.off)+' · '+pctText(x.off/x.list*100),'İndirimli satış yok.'),noList(c).trim(),'Liste tutarından satış tutarı çıkarılır.',noList(c)?'partial':'ok');}],
 ['İndirimler toplam brüt kârımı ne kadar etkiledi?',c=>{const off=M(discounts(c).reduce((s,x)=>s+x.list-x.listed,0));return result('İndirimlerin brüt kâra etkisi',off>0?'−'+money(off):off<0?'+'+money(-off)+' (liste fiyatının üzerinde satış)':money(0),(c.d.grossProfit===null?'Brüt kâr, eksik maliyet nedeniyle gösterilemiyor.':'Gerçekleşen brüt kâr: '+money(c.d.grossProfit)+'\nListe fiyatıyla satılsaydı: '+money(c.d.grossProfit+off))+noList(c),'Liste tutarı − satış tutarı. Aynı miktarın liste fiyatından da satılacağı varsayılır.','partial');}],
 ['Hangi müşteriye uyguladığım indirim kârlılığımı fazla düşürüyor?',c=>{const r=c.byCustomer(c.rows).map(x=>{const its=c.items(x.rows).filter(i=>i.list>0),off=its.reduce((s,i)=>s+i.list-i.revenue,0),g=x.rows.map(o=>orderGross(c,o));return {...x,off,gross:g.some(v=>v===null)?null:g.reduce((s,v)=>s+v,0)};}).filter(x=>x.off>0.01).sort((a,b)=>b.off-a.off);return result('İndirimin müşteri kârına etkisi',linesOf(r.slice(0,10),x=>x.name+': indirim '+money(x.off)+' · kalan brüt kâr '+(x.gross===null?'maliyet eksik':money(x.gross)),'İndirimli satış yok.'),noList(c).trim(),'İndirim tutarı, müşterinin siparişlerinden kalan brüt kârla yan yana gösterilir.',r.some(x=>x.gross===null)||noList(c)?'partial':'ok');}]
]],
['Maliyet ve Partiler',[
 ['Her ürünün güncel birim maliyeti nedir?',c=>result('Güncel birim maliyet (sıradaki parti)',linesOf(c.stock().filter(x=>x.next>0),x=>x.name+': '+money(x.next)+' / '+x.stockUnit+(x.unit!==x.stockUnit?' ('+money(x.next*x.factor)+' / '+x.unit+')':''),'Stokta maliyeti bilinen ürün yok.'),'','İlk giren ilk çıkar: satışta önce en eski parti kullanılır.')],
 ['Her ürünün ağırlıklı ortalama maliyeti nedir?',c=>result('Ağırlıklı ortalama stok maliyeti',linesOf(c.stock().filter(x=>x.qty>0),x=>x.name+': '+money(x.avg)+' / '+x.stockUnit+' · '+x.live.length+' parti','Stok yok.'),'','Kalan partilerin toplam değeri ÷ toplam miktar.')],
 ['Parti bazında alış maliyetlerim nasıl değişti?',c=>result('Alış partilerinin maliyeti',linesOf(c.purchases(),p=>trDate(p.date)+' · '+(p.row.batchCode?p.row.batchCode+' · ':'')+p.name+': '+money(p.total)+' · '+money(p.unitCost)+' / '+(p.row.purchaseUnitSnapshot||p.stockUnit),'Alış kaydı yok.'),'',F.cost)],
 ['Partilerde nakliye ve diğer doğrudan giderler ne kadar?',c=>result('Partilerin nakliye ve diğer giderleri',money(c.sum(c.procurements,p=>N(p.shipCost)+N(p.pkgCost))),linesOf(c.purchases(),p=>trDate(p.date)+' · '+p.name+': nakliye '+money(p.row.shipCost)+(N(p.row.handlingCost)>0?' (hamaliye '+money(p.row.handlingCost)+')':'')+' · diğer '+money(p.row.pkgCost),'Alış kaydı yok.'),'Alış kayıtlarındaki nakliye ve diğer gider alanları.')],
 ['Mevcut stokumun FIFO yöntemine göre toplam maliyeti nedir?',c=>{const live=c.stock().flatMap(x=>x.live.map(b=>({...b,product:x.name,u:x.stockUnit}))),ids=new Set(c.procurements.map(p=>String(p.stockBatchId||'')).filter(Boolean)),linked=live.filter(b=>b.procurementId||ids.has(String(b.id||'')));if(live.length&&!linked.length)return result('Stokun FIFO değeri doğrulanamadı','Stok, alış partilerine bağlı değil.','Partisi bilinmeyen stok için FIFO değeri türetilmez. Kayıtlı stok değeri: '+money(c.now.stockValue),'','incomplete');return result('Stokun FIFO değeri',money(live.reduce((s,b)=>s+b.qty*b.cost,0)),linesOf(live,b=>(b.batchCode||b.name||b.product)+': '+num(b.qty)+' '+b.u+' × '+money(b.cost)+' = '+money(b.qty*b.cost),'Stok yok.')+(linked.length<live.length?'\nAlış kaydına bağlı olmayan parti: '+(live.length-linked.length):''),'Her partide kalan miktar × o partinin alış maliyeti.',linked.length<live.length?'partial':'ok');},['Stok partilerimin kalan miktar ve değeri nedir?']],
 ['Satılmış ürünlerin FIFO yöntemine göre maliyeti nedir?',c=>result('Satılan ürünlerin maliyeti',money(c.d.productCost),'Ambalaj: '+money(c.d.packagingCost)+'\nSatış kargosu: '+money(c.d.shippingCost)+'\nToplam satış maliyeti: '+money(c.d.salesCost)+(c.d.incomplete?'\nMaliyeti eksik sipariş: '+c.d.incomplete:''),'Satışta düşülen partilerin miktarı × alış maliyeti.',c.d.incomplete?'partial':'ok')],
 ['Ürün maliyetlerimdeki artışın temel nedeni nedir?',c=>{const r=lastPurchases(c).filter(x=>x.length>1).map(x=>{const a=x.at(-2),b=x.at(-1),part=k=>N(b.row[k])/b.qty-N(a.row[k])/a.qty,parts=[['mal bedeli',part('goodsCost')],['nakliye',part('shipCost')],['diğer giderler',part('pkgCost')]],diff=b.unitCost-a.unitCost,main=[...parts].sort((m,n)=>diff>=0?n[1]-m[1]:m[1]-n[1])[0];return {b,diff,main,parts};});return r.length?result('Son alıştaki maliyet değişiminin nedeni',linesOf(r,x=>x.b.name+': '+(Math.abs(x.diff)<0.005?'değişmedi':(x.diff>0?'+':'−')+money(Math.abs(x.diff))+' / '+x.b.stockUnit+' · en çok '+x.main[0])),linesOf(r,x=>x.b.name+': '+x.parts.map(p=>p[0]+' '+(p[1]<0?'−':'+')+money(Math.abs(p[1]))).join(', ')),'Aynı ürünün son iki alışının birim maliyeti kalem kalem karşılaştırılır.'):result('Maliyet değişimi','Karşılaştırılacak ikinci alış yok.','Her ürünün tek alış kaydı var; artış veya azalış hesaplanamaz.','','incomplete');}],
 ['Ambalaj maliyetleri ürün maliyetini nasıl etkiliyor?',c=>needProfit(c,c.rows,xs=>result('Ambalajın maliyetteki payı',linesOf(xs.filter(x=>x.totalCost>0),x=>x.product+': '+pctText(x.packageCost/x.totalCost*100)+' · birim başına '+money(x.quantity>0?x.packageCost/x.quantity:0)+' / '+unitText(x)),'Toplam ambalaj maliyeti: '+money(xs.reduce((s,x)=>s+x.packageCost,0)),'Ambalaj ÷ (ürün + ambalaj + kargo) × 100.'))]
]],
['Tedarik',[
 ['Tedarikçi bazında toplam alış tutarım nedir?',c=>{const rows=c.suppliers(c.procurements.filter(p=>inRange(procurementDate(p),c.range)));return result('Tedarikçi bazında toplam alım',linesOf(rows,x=>x.name+': '+money(x.total)+' · '+x.count+' alım'),'Toplam: '+money(rows.reduce((s,x)=>s+x.total,0)),'Mal bedeli + nakliye + diğer doğrudan giderler.');},['Tedarikçi bazında toplam alım tutarım ne kadar?']],
 ['Tedarikçi bazında ortalama alış fiyatım nedir?',c=>result('Tedarikçi bazında ortalama birim maliyet',linesOf(c.suppliers(c.procurements).flatMap(s=>Object.values(s.units).filter(u=>u.qty>0).map(u=>({s,u}))),x=>x.s.name+' · '+x.u.name+': '+money(x.u.total/x.u.qty)+' / '+x.u.unit,'Alış kaydı yok.'),'',F.cost)],
 ['Hangi tedarikçiden daha uygun fiyatla alım yaptım?',c=>{const map=new Map();c.suppliers(c.procurements).forEach(s=>Object.entries(s.units).forEach(([k,u])=>{if(u.qty>0){if(!map.has(k))map.set(k,[]);map.get(k).push({name:s.name,u,cost:u.total/u.qty});}}));const r=[...map.values()].filter(x=>x.length>1).map(x=>x.sort((a,b)=>a.cost-b.cost));return r.length?result('Aynı üründe en uygun tedarikçi',linesOf(r,x=>x[0].u.name+': '+x[0].name+' '+money(x[0].cost)+' / '+x[0].u.unit),linesOf(r,x=>x[0].u.name+': '+x.map(y=>y.name+' '+money(y.cost)).join(' · ')),'Yalnız aynı ürünü satan tedarikçiler karşılaştırılır. Kalite farkı hesaba katılmaz.'):result('Tedarikçi fiyat karşılaştırması yapılamadı','Aynı ürünü birden fazla tedarikçiden almamışsınız.','Farklı ürünlerin fiyatını karşılaştırmak yanıltıcı olur.','','incomplete');}],
 ['Son alımlarımda birim maliyetim ne kadar değişti?',c=>{const r=lastPurchases(c);return r.length?result('Son alıştaki birim maliyet',linesOf(r,x=>{const b=x.at(-1),a=x.at(-2);return b.name+': '+money(b.unitCost)+' / '+b.stockUnit+(a?' · öncekine göre '+(b.unitCost>=a.unitCost?'+':'−')+pctText(Math.abs((b.unitCost-a.unitCost)/a.unitCost*100)):' · ilk alış');}),linesOf(r,x=>x[0].name+': '+x.slice(-5).map(p=>trDate(p.date)+' '+money(p.unitCost)).join(' → ')),F.cost,r.some(x=>x.length>1)?'ok':'partial'):result('Son alıştaki birim maliyet','Alış kaydı yok.');},['Tedarikçilerimin fiyatları zaman içinde nasıl değişti?']],
 ['Bu dönem toplam ürün tedarik maliyetim nedir?',c=>{const rows=c.procurements.filter(p=>inRange(procurementDate(p),c.range));return result('Dönemin tedarik maliyeti',money(c.sum(rows,procurementCost)),rows.length+' alım\nMal bedeli: '+money(c.sum(rows,p=>p.goodsCost))+'\nNakliye: '+money(c.sum(rows,p=>p.shipCost))+(c.sum(rows,p=>N(p.handlingCost))>0?' (hamaliye '+money(c.sum(rows,p=>N(p.handlingCost)))+')':'')+'\nDiğer doğrudan giderler: '+money(c.sum(rows,p=>p.pkgCost)),'Alış tarihi seçilen döneme düşen kayıtlar toplanır.');},['Toplam nakliye ve tedarik giderim ne kadar?']],
 ['Tedarik alımlarımın dönemlere göre dağılımı nedir?',c=>{const map=new Map();c.procurements.forEach(p=>{const k=procurementDate(p).slice(0,7)||'';const r=map.get(k)||{total:0,count:0};r.total+=procurementCost(p);r.count++;map.set(k,r);});const rows=[...map].sort((a,b)=>a[0].localeCompare(b[0]));return result('Aylara göre tedarik',linesOf(rows.slice(-12),([k,x])=>(k?monthLabel(k):'Tarihsiz')+': '+money(x.total)+' · '+x.count+' alım','Alış kaydı yok.'),'','Alış tarihine göre aylık toplam.');}],
 ['Alım miktarı ve birim fiyat arasında nasıl bir ilişki var?',c=>{const r=lastPurchases(c).filter(x=>x.length>1);return r.length?result('Miktar ve birim fiyat',linesOf(r,x=>{const s=[...x].sort((a,b)=>a.qty-b.qty),lo=s[0],hi=s.at(-1);return x[0].name+': '+num(lo.qty)+' '+lo.stockUnit+' alımda '+money(lo.goodsUnit)+', '+num(hi.qty)+' '+hi.stockUnit+' alımda '+money(hi.goodsUnit);}),linesOf(r,x=>x[0].name+': '+[...x].sort((a,b)=>a.qty-b.qty).map(p=>num(p.qty)+' → '+money(p.goodsUnit)).join(' · ')),'En küçük ve en büyük alımın mal bedeli karşılaştırılır. Fiyatı tarih ve kalite de etkiler.','partial'):result('Miktar ve birim fiyat','Aynı üründen en az iki alım gerekir.','','','incomplete');}],
 ['Tedarikçi borçlarımın toplamı ne kadar?',supplierDebt,['Tedarikçilere ödenmemiş borcum ne kadar?']],
 ['Tedarikçi avanslarımın toplamı ne kadar?',c=>{const r=c.suppliers(c.procurements).filter(x=>x.advance>0.01);return result('Tedarikçi avansları',money(r.reduce((s,x)=>s+x.advance,0)),linesOf(r,x=>x.name+': '+money(x.advance),'Kullanılmamış avans yok.'),'Fazla ödemeden sonraki alımlara mahsup edilen tutar çıkarılır.');}]
]],
['Stok ve Ambalaj',[
 ['Mevcut ürün stoklarımın miktarı nedir?',c=>result('Mevcut ürün stokları',linesOf(c.stock(),x=>x.name+': '+num(x.qty,3)+' '+x.stockUnit+(x.unit!==x.stockUnit?' (≈ '+num(x.qty/x.factor,1)+' '+x.unit+')':''),'Stok yok.'),'','Ürünün tüm partilerinde kalan miktar toplanır.')],
 ['Mevcut ürün stoklarımın mali değeri nedir?',c=>result('Ürün stok değeri',money(c.now.stockValue),linesOf(c.stock(),x=>x.name+': '+money(x.value),''),'Kalan miktar × partinin alış maliyeti.')],
 ['Hangi ürünün stoğu kritik seviyede?',criticalStock,['Hangi ürün için yeniden tedarik yapmam gerekiyor?','Hangi ürünlerin stoklarını yenilemeliyim?']],
 ['Stoklarım mevcut satış hızımla kaç gün yeter?',coverageAnswer,['Mevcut stok ve satış hızına göre ne zaman yeniden alım yapmalıyım?']],
 ['Ambalaj stoklarımın mevcut miktarı nedir?',c=>result('Ambalaj stokları',linesOf(Object.entries(c.now.pkgStock),([k,v])=>k+': '+num(v)+' adet','Ambalaj stok kaydı yok.'),'','Ambalaj stok kartlarındaki adetler.')],
 ['Ambalaj stoklarımın toplam mali değeri nedir?',c=>result('Ambalaj stok değeri',money(c.now.packageValue),linesOf(Object.entries(c.now.pkgStock).filter(([k,v])=>N(v)*N(c.now.pkgCosts[k])>0).sort((a,b)=>N(b[1])*N(c.now.pkgCosts[b[0]])-N(a[1])*N(c.now.pkgCosts[a[0]])),([k,v])=>k+': '+money(N(v)*N(c.now.pkgCosts[k])),''),'Adet × kayıtlı birim maliyet.')],
 ['Ambalaj türlerine göre güncel birim maliyetim nedir?',c=>result('Ambalaj birim maliyetleri',linesOf(Object.entries(c.now.pkgCosts),([k,v])=>k+': '+(N(v)>0?money(v)+' / adet':'maliyet girilmemiş'),'Ambalaj maliyeti kaydı yok.'),'','Ambalaj alımlarından hesaplanan ağırlıklı ortalama.')],
 ['Hangi ambalajı ne zaman ve hangi fiyattan satın aldım?',c=>{const r=A(c.state.packagingPurchases).slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));return result('Ambalaj alımları',linesOf(r.slice(0,20),x=>trDate(String(x.date||'').slice(0,10))+' · '+x.name+': '+num(x.qty)+' adet × '+money(x.unitPrice)+(N(x.shipCost)>0?' + '+money(x.shipCost)+' nakliye':''),'Kayıtlı ambalaj alımı yok.'),r.length?'Toplam: '+money(r.reduce((s,x)=>s+N(x.qty)*N(x.unitPrice)+N(x.shipCost),0)):'Ambalaj alımlarını Ambalaj sayfasından kaydedebilirsiniz.','Ambalaj tedariki kayıtları.');}],
 ['Hangi ürün ve ambalajlar için stok takibi öncelikli?',c=>{const min=N(c.state.minStockThreshold),pm=N(c.state.pkgAlertThreshold),p=c.coverage().filter(x=>x.qty<=min||(x.days!==null&&x.days<=30)).map(x=>x.name+': '+num(x.qty)+' '+x.stockUnit+(x.days!==null?' · yaklaşık '+x.days+' gün':'')),k=stockAlerts(c.state).packages.map(x=>x.name+': '+num(x.qty)+' adet');return result('Öncelikli stok takibi',linesOf([...p,...k],x=>x,'Eşiğin altında ürün veya kullanılan ambalaj yok.'),'','Kritik eşikler: ürün '+num(min)+', ambalaj '+num(pm)+'. Hiç kullanılmamış ambalajlar listelenmez.');}],
 ['Toplam stok değerimin ürün ve ambalaj dağılımı nedir?',c=>{const a=c.now.stockValue,b=c.now.packageValue,t=a+b;return result('Toplam stok değeri',money(t),t>0?'Ürün: '+money(a)+' · '+pctText(a/t*100)+'\nAmbalaj: '+money(b)+' · '+pctText(b/t*100):'Stok yok.','Ürün partilerinin değeri + ambalaj stok değeri.');}]
]],
['Tahsilat ve Nakit',[
 ['Toplam tahsil ettiğim tutar ne kadar?',c=>{const all=cashIn(c.cash,null);return result('Toplam tahsilat',money(all.total),all.advance>0?'Teslim edilmiş siparişlerden: '+money(all.total-all.advance)+'\nTeslimattan önce alınan: '+money(all.advance):'Tamamı teslim edilmiş siparişlerden.','Tüm siparişlere kaydedilen ödemeler toplanır.');}],
 ['Toplam tahsil edilmemiş alacağım ne kadar?',c=>{const r=c.done.filter(o=>c.open(o)>0.01);return result('Toplam açık alacak',money(c.sum(r,c.open)),r.length+' satışta ödeme bekleniyor.','Satış tutarı − tahsilat.');}],
 ['Bu ay ne kadar tahsilat yaptım?',c=>{const r=cashIn(c.cash,periodRange('month',c.today));return result('Bu ayki tahsilat',money(r.total),(r.advance>0?'Teslimattan önce alınan: '+money(r.advance)+'\n':'')+(r.undated>0?money(r.undated)+' tutarındaki eski ödemenin tarihi yok; sipariş tarihi esas alındı.':''),F.collected,r.undated>0?'partial':'ok');}],
 ['Bu ay ne kadar tahsilat bekliyorum?',c=>{const end=localDateKey(new Date(c.today.getFullYear(),c.today.getMonth()+1,0)),open=c.done.filter(o=>c.open(o)>0.01),due=open.filter(o=>DATE_RE.test(String(o.dueDate||''))&&o.dueDate<=end),free=open.filter(o=>!DATE_RE.test(String(o.dueDate||'')));return result('Bu ay beklenen tahsilat',money(c.sum(due,c.open)),linesOf(due,o=>(o.customer||'Müşteri')+': '+money(c.open(o))+' · vade '+trDate(o.dueDate),'Vadesi bu ay sonuna kadar olan alacak yok.')+(free.length?'\nVadesi girilmemiş açık alacak: '+money(c.sum(free,c.open)):''),'Vadesi ay sonuna kadar dolan (gecikenler dahil) açık alacaklar.',free.length?'partial':'ok');}],
 ['Hangi müşterilerin ödenmemiş borcu var?',receivables,['En yüksek alacağı bulunan müşteriler kimler?']],
 ['Vadesi geçmiş veya gecikmiş alacaklarım var mı?',c=>{const {late,undated}=c.overdue();return result('Vadesi geçmiş alacaklar',linesOf(late,o=>(o.customer||'Müşteri')+': '+money(c.open(o))+' · '+(dayNo(c.todayKey)-dayNo(o.dueDate))+' gün gecikti','Vadesi geçmiş alacak yok.'),(late.length?'Toplam: '+money(c.sum(late,c.open))+'\n':'')+(undated.length?'Vade tarihi olmayan '+undated.length+' açık sipariş ('+money(c.sum(undated,c.open))+') bu listede yer almaz.':''),'Vade tarihi bugünden önce olan açık siparişler. Sipariş tarihi vade yerine kullanılmaz.',undated.length?'partial':'ok');}],
 ['Satışlarımın ne kadarı tahsil edilmiş durumda?',c=>result('Tahsilat oranı',c.d.revenue>0?pctText(c.d.collectionRate):'Satış yok.','Tahsil edilen: '+money(c.d.collected)+'\nSatış cirosu: '+money(c.d.revenue)+'\nAçık alacak: '+money(c.d.receivable),'Tahsilat ÷ teslim edilmiş satış cirosu × 100.')],
 ['Belirli bir dönemde satış ve tahsilat farkım ne kadar?',c=>{const r=cashIn(c.cash,c.range),diff=M(c.d.revenue-r.total);return result('Satış ve tahsilat farkı ('+c.label+')',money(Math.abs(diff))+(diff>0?' tahsilat satışın gerisinde':diff<0?' tahsilat satıştan fazla':' fark yok'),'Dönem satışı: '+money(c.d.revenue)+'\nDönemde alınan ödemeler: '+money(r.total),F.collected+' Önceki dönemin borcu bu dönemde ödenmiş olabilir.',r.undated>0&&c.range?'partial':'ok');}],
 ['Mevcut alacak ve borç durumum işletme açısından ne gösteriyor?',c=>{const all=c.compute(null),net=M(all.receivable-all.supplierDebt),late=c.sum(c.overdue().late,c.open);return result('Alacak ve borç dengesi',net>=0?'Alacak borçtan '+money(net)+' fazla':'Borç alacaktan '+money(-net)+' fazla','Müşteri alacağı: '+money(all.receivable)+(late>0?' ('+money(late)+' vadesi geçmiş)':'')+'\nTedarikçi borcu: '+money(all.supplierDebt)+'\n'+(net>=0?'Alacaklar tahsil edilirse tedarikçi borcu karşılanıyor.':'Alacakların tamamı tahsil edilse bile borcu karşılamıyor.'),'Açık müşteri alacağı − açık tedarikçi borcu. Kasa ve banka bakiyesi uygulamada tutulmaz.','partial');}]
]],
['Sipariş ve Teslimat',[
 ['Toplam kaç sipariş aldım?',c=>{const all=c.pick(c.orders,c.range),w=all.filter(o=>!delivered(o));return result('Alınan sipariş',orderCount(all)+' sipariş','Teslim edilen kayıt: '+(all.length-w.length)+'\nTeslim bekleyen kayıt: '+w.length,'Teslim edilen ve bekleyen siparişler sayılır; parçalı teslimat tek sipariştir.');}],
 ['Bu ay kaç sipariş aldım?',c=>{const month=periodRange('month',c.today),all=c.orders.filter(o=>inRange(orderDay(o),month)),w=all.filter(o=>!delivered(o));return result('Bu ay alınan sipariş',orderCount(all)+' sipariş','Tutarı: '+money(c.sales(all))+(w.length?'\nTeslim bekleyen: '+orderCount(w):''),'Sipariş tarihi bu ay olan kayıtlar; teslim bekleyenler dahil.');}],
 ['Teslim edilmiş siparişlerimin toplam tutarı nedir?',c=>result('Teslim edilmiş siparişler',money(c.sales(c.rows.filter(o=>!dealerSale(o)))),orderCount(c.rows)+' sipariş.'+(c.d.consignmentRevenue>0?'\nBayi konsinye satışı ayrıca: '+money(c.d.consignmentRevenue):''),F.revenue)],
 ['Henüz teslim edilmemiş siparişler hangileri?',c=>result('Teslim bekleyen siparişler',linesOf([...c.waiting].sort((a,b)=>date(a).localeCompare(date(b))),o=>orderText(c,o)+': '+money(o.saleTotal),'Teslim bekleyen sipariş yok.'),c.waiting.length?'Toplam: '+money(c.sales(c.waiting))+'\nTeslimattan önce alınan ödeme: '+money(c.sum(c.waiting,paid)):'','Bekleyen tutarlar ciroya dahil değildir.')],
 ['Ödemesi yapılmamış siparişler hangileri?',c=>{const r=c.done.filter(o=>c.open(o)>0.01).sort((a,b)=>c.open(b)-c.open(a));return result('Ödemesi tamamlanmamış siparişler',linesOf(r.slice(0,20),o=>orderText(c,o)+': kalan '+money(c.open(o)),'Tüm siparişlerin ödemesi tamam.'),'Toplam: '+money(c.sum(r,c.open)),'Teslim edilmiş siparişlerde satış tutarı − tahsilat.');}],
 ['En yüksek tutarlı siparişler hangileri?',c=>result('En yüksek tutarlı siparişler',linesOf([...c.rows].sort((a,b)=>N(b.saleTotal)-N(a.saleTotal)).slice(0,10),o=>orderText(c,o)+': '+money(o.saleTotal)),'','Teslim edilmiş siparişler tutara göre sıralanır.')],
 ['Ortalama sipariş tutarım ne kadar?',c=>{const n=orderCount(c.rows),t=c.sales(c.rows.filter(o=>!dealerSale(o)));return result('Ortalama sipariş tutarı',n?money(t/n):'Satış yok.',n+' teslim edilmiş sipariş · toplam '+money(t),'Sipariş cirosu ÷ sipariş sayısı.');},['Ortalama sipariş tutarı ne kadar?']],
 ['Zamanında teslim edemediğim siparişler var mı?',c=>{const w=c.waiting.filter(o=>date(o)).map(o=>({o,days:dayNo(c.todayKey)-dayNo(date(o))})).sort((a,b)=>b.days-a.days),lag=c.rows.filter(o=>DATE_RE.test(String(o.orderDate||''))&&DATE_RE.test(String(o.deliveryDate||''))&&o.deliveryDate>=o.orderDate).map(o=>dayNo(o.deliveryDate)-dayNo(o.orderDate));const sent=c.rows.filter(o=>promised(o)&&DATE_RE.test(String(o.deliveryDate||''))),lateSent=sent.filter(o=>o.deliveryDate>promised(o)),lateText=x=>{const day=promised(x.o),days=day?dayNo(c.todayKey)-dayNo(day):0;return (x.o.customer||'Müşteri')+': '+(days>0?days+' gün gecikti (söz: '+trDate(day)+')':x.days+' gündür bekliyor'+(day?', söz: '+trDate(day):''));};w.sort((a,b)=>(promised(b.o)&&promised(b.o)<c.todayKey?1:0)-(promised(a.o)&&promised(a.o)<c.todayKey?1:0));return result('Teslimat süreleri',linesOf(w,lateText,'Teslim bekleyen sipariş yok.'),[sent.length?'Söz verilen günü olan '+sent.length+' teslimattan '+lateSent.length+' tanesi geç yapıldı.':'',lag.length?'Teslim edilenlerde ortalama süre: '+num(lag.reduce((a,b)=>a+b,0)/lag.length,1)+' gün, en uzun '+Math.max(...lag)+' gün.':''].filter(Boolean).join('\n'),'Gecikme, söz verilen teslim tarihi olan siparişlerde hesaplanır; diğerlerinde bekleme süresi gösterilir.',c.waiting.concat(c.rows).some(promised)?'ok':'partial');}],
 ['Sipariş miktarı ile gerçekleşen satış miktarı arasında fark var mı?',c=>{const all=c.byProduct(c.items(c.pick(c.orders,c.range))),sold=c.byProduct(c.items(c.rows));return result('Sipariş edilen ve teslim edilen miktar',linesOf(all,x=>{const s=sold.find(y=>y.key===x.key)||{qty:0};return x.name+': sipariş '+num(x.qty)+', teslim '+num(s.qty)+' '+x.unit+(x.qty-s.qty>0.0005?' · bekleyen '+num(x.qty-s.qty)+' '+x.unit:'');}),A(c.state.customerReturns).length?'İadeler sipariş miktarından düşülmüştür: '+A(c.state.customerReturns).length+' iade.':'','Sipariş satırlarındaki miktarlar karşılaştırılır.');}]
]],
['Fire, Hediye ve Konsinye',[
 ['Bugüne kadar toplam ne kadar ürün fire verdim?',c=>wasteAnswer({...c,wasteRows:A(c.state.wasteLogs)},['fire'],'Toplam fire miktarı','qty')],
 ['Fire kayıtlarının toplam maliyeti ne kadar?',c=>wasteAnswer(c,['fire'],'Fire maliyeti')],
 ['Ne kadar ürünü hediye veya numune olarak çıkardım?',c=>wasteAnswer(c,['hediye','numune'],'Hediye ve numune miktarı','qty')],
 ['Hediye ve numune çıkışlarının toplam maliyeti nedir?',c=>wasteAnswer(c,['hediye','numune'],'Hediye ve numune maliyeti')],
 ['Fire, hediye ve numune çıkışları brüt kârımı ne kadar etkiledi?',c=>{const w=c.d.wasteCost,g=c.d.grossProfit;return result('Satış dışı çıkışların kâra etkisi',minus(w),g===null?'Brüt kâr, eksik maliyet nedeniyle gösterilemiyor.':'Brüt kâr: '+money(g)+'\nÇıkışlar düşülünce: '+money(g-w)+(g>0?'\nBrüt kârın '+pctText(w/g*100)+' kadarı.':''),'Fire, hediye ve numune maliyeti brüt kârdan ayrıca düşülür.',g===null||c.d.periodWasteIncomplete?'partial':'ok');}],
 ['Ürün bazında satış dışı çıkış miktarları nasıl değişti?',c=>{const r=c.months(A(c.state.wasteLogs),rows=>({text:qtyByUnit(rows.map(w=>({...c.ident(w.productId,w.product),unit:String(w.qtyUnit||c.ident(w.productId,w.product).unit),qty:N(w.qty)}))).join(', '),cost:c.sum(rows,w=>w.costImpact)})).filter(x=>x.rows.length);return result('Aylara göre satış dışı çıkışlar',linesOf(r.slice(-12),x=>x.label+': '+money(x.cost)+' · '+x.text.replace(/: /g,' '),'Satış dışı çıkış kaydı yok.'),'','Fire, hediye ve numune kayıtları aylara göre toplanır.');}],
 ['Konsinye olarak verdiğim ürünlerin toplam miktarı nedir?',c=>result('Konsinye verilen miktar',linesOf(qtyByUnit(c.consignments().map(x=>({...x,qty:x.sent}))),x=>x,'Konsinye kaydı yok.'),c.consignments().length?c.consignments().length+' konsinye kaydı.':'','Farklı ürün ve birimler birbirine eklenmez.')],
 ['Konsinyedeki ürünlerin toplam maliyeti nedir?',c=>{const r=c.consignments().filter(x=>x.left>0);if(r.some(x=>x.cost===null))return result('Konsinye maliyeti doğrulanamadı','Bazı kayıtlarda stok partisi bağlantısı yok.','Maliyeti bilinen kısım: '+money(r.reduce((s,x)=>s+(x.cost||0),0)),'','incomplete');return result('Konsinyedeki ürünlerin maliyeti',money(r.reduce((s,x)=>s+x.cost,0)),linesOf(r,x=>x.partner+' · '+x.name+': '+num(x.left)+' '+x.unit+' · '+money(x.cost),'Bayide bekleyen ürün yok.'),'Bayide kalan miktarın alış maliyeti.');}],
 ['Konsinye satışlardan elde ettiğim gelir ne kadar?',c=>{const r=c.consignments();return result('Konsinye satış geliri',money(r.reduce((s,x)=>s+x.income,0)),linesOf(r.filter(x=>x.income>0),x=>x.partner+' · '+x.name+': '+num(x.sold)+' '+x.unit+' · '+money(x.income),'Konsinye satış yok.'),'Satılan miktar × kayıtlı birim fiyat.');}],
 ['Henüz geri dönmeyen konsinye ürünler hangileri?',c=>{const r=c.consignments().filter(x=>x.left>0.0005);return result('Bayide kalan konsinye ürünler',linesOf(r,x=>x.partner+' · '+x.name+': '+num(x.left)+' '+x.unit,'Bayide bekleyen ürün yok.'),linesOf(r,x=>x.partner+': gönderilen '+num(x.sent)+', satılan '+num(x.sold)+', iade '+num(x.returned),''),'Gönderilen − satılan − iade edilen.');}]
]],
['Dönem Karşılaştırmaları',[
 ['Aylara göre satış cirom nasıl değişti?',c=>monthly(c,x=>x.revenue,'Aylık satış cirosu',F.revenue)],
 ['Aylara göre ürün maliyetlerim nasıl değişti?',c=>monthly(c,x=>x.d.incomplete?null:x.d.salesCost,'Aylık satış maliyeti','Satılan ürün + ambalaj + kargo maliyeti.')],
 ['Aylara göre brüt kârım nasıl değişti?',c=>monthly(c,x=>x.d.grossProfit,'Aylık brüt kâr',F.gross)],
 ['Bu yıl en başarılı satış dönemim hangisi?',c=>extremeMonth(c,true,c.pick(c.done,periodRange('year',c.today)),'Bu yılın en yüksek cirolu ayı')],
 ['Bu yıl en düşük performans gösteren dönem hangisi?',c=>extremeMonth(c,false,c.pick(c.done,periodRange('year',c.today)),'Bu yılın en düşük cirolu ayı')],
 ['Satış miktarı ile maliyet artışını dönemlere göre karşılaştır.',c=>{const r=c.months(c.rows,rows=>({products:c.profitRows(rows)||[]})).filter(x=>x.rows.length).slice(-6),bad=r.some(x=>!x.products.length||x.products.some(p=>p.profit===null));return result('Aylık miktar ve birim maliyet',linesOf(r.flatMap(x=>x.products.map(p=>({x,p}))),({x,p})=>x.label+' · '+p.product+': '+num(p.quantity)+' '+unitText(p)+' · '+(p.profit===null?'maliyet eksik':'birim maliyet '+money(p.totalCost/p.quantity)),'Bu dönemde satış yok.'),'','Birim maliyet: ürün + ambalaj + kargo ÷ satılan miktar. Son altı satış ayı gösterilir.',bad?'partial':'ok');}],
 ['Son üç ayın satış, maliyet ve brüt kâr eğilimini değerlendir.',c=>{const m=c.today.getMonth(),y=c.today.getFullYear(),r=[2,1,0].map(i=>{const k=localDateKey(new Date(y,m-i,1)).slice(0,7),d=c.compute({start:k+'-01',end:k+'-31'});return {label:monthLabel(k)+(i?'':' (sürüyor)'),d};}),a=r[0].d.revenue,b=r[1].d.revenue;return result('Son üç ay',linesOf(r,x=>x.label+': ciro '+money(x.d.revenue)+' · maliyet '+(x.d.incomplete?'eksik':money(x.d.salesCost))+' · brüt kâr '+(x.d.grossProfit===null?'maliyet eksik':money(x.d.grossProfit))),a>0||b>0?'Tamamlanan son ayda ciro bir öncekine göre '+(b>=a?'arttı':'azaldı')+'.':'',F.gross,r.some(x=>x.d.incomplete)?'partial':'ok');}]
]],
['Yönetici Özeti',[
 ['Şu anda işletmemde en acil çözmem gereken üç konu nedir?',c=>result('Öncelikli üç konu',priorityText(priorityList(c).slice(0,3)),'','Gecikmiş alacak, kayıt tutarsızlığı, biten stok ve bekleyen teslimat önem sırasına konur.')],
 ['İşletmemin toplam brüt kârı ne kadar?',c=>profitAnswer(c,false)],
 ['Sabit giderlerimi de hesaba kattığımda net kârım ne kadar?',c=>profitAnswer(c,true)],
 ['Sabit işletme giderlerimin toplamı ne kadar?',c=>{const map=new Map();c.d.expenses.forEach(x=>map.set(x.name||'Gider',(map.get(x.name||'Gider')||0)+N(x.amount)));return result('İşletme giderleri',money(c.d.expenseTotal),linesOf([...map].sort((a,b)=>b[1]-a[1]),([k,v])=>k+': '+money(v)),'Seçilen döneme ait gider kayıtları toplanır.');}],
 ['Satış, maliyet ve tahsilat verilerime göre işletmenin genel durumu nedir?',c=>{const d=c.d,all=c.compute(null);return result('Genel durum ('+c.label+')',d.grossProfit===null?'Ciro '+money(d.revenue)+' · kâr için maliyet eksik':'Ciro '+money(d.revenue)+' · brüt kâr '+money(d.grossProfit),(d.netProfit!==null?'Net kâr: '+money(d.netProfit)+'\n':'')+'Tahsilat oranı: '+pctText(d.collectionRate)+'\nAçık alacak: '+money(all.receivable)+'\nTedarikçi borcu: '+money(all.supplierDebt)+'\nStok değeri: '+money(all.stockValue)+'\nTeslim bekleyen: '+money(all.pendingValue),'Kayıtlardaki ciro, maliyet, tahsilat ve borç toplamları.',d.incomplete?'partial':'ok');}],
 ['Önümüzdeki dönem için hangi somut işletme kararlarını almalıyım?',c=>{const r=[],late=c.overdue().late,goal=c.targetMargin;if(late.length)r.push('Tahsilat: '+[...new Set(late.map(o=>o.customer||'Müşteri'))].slice(0,3).join(', ')+' ile görüşün ('+money(c.sum(late,c.open))+').');c.coverage().filter(x=>x.qty<=N(c.state.minStockThreshold)||(x.days!==null&&x.days<=30)).forEach(x=>r.push('Alım: '+x.name+' için yeni parti planlayın.'));c.saleCost().filter(x=>x.price>0&&(x.price-x.cost)/x.price*100<goal-0.05).forEach(x=>r.push('Fiyat: '+x.name+' için '+money(x.cost/(1-goal/100))+' / '+x.unit+' üzerini değerlendirin.'));const idle=c.byCustomer(c.done).filter(x=>{const k=x.rows.map(date).filter(Boolean).sort().at(-1);return k&&dayNo(c.todayKey)-dayNo(k)>=60;});if(idle.length)r.push('Satış: 60 gündür alışveriş yapmayan '+idle.length+' müşteriyi arayın.');return result('Önerilen kararlar',linesOf(r,(x,i)=>(i+1)+'. '+x,'Kayıtlara göre hemen alınması gereken bir karar görünmüyor.'),'','Vadesi geçen alacak, stok süresi, %'+num(goal)+' hedef marj ve müşteri hareketine göre üretilir; son karar sizindir.','partial');}],
 ['Maliyet artışları ve açık alacaklar birlikte değerlendirildiğinde risklerim nelerdir?',c=>{const r=[],all=c.compute(null),late=c.sum(c.overdue().late,c.open);lastPurchases(c).filter(x=>x.length>1).forEach(x=>{const a=x.at(-2),b=x.at(-1),p=(b.unitCost-a.unitCost)/a.unitCost*100;if(p>=1)r.push(b.name+' alış maliyeti son alımda '+pctText(p)+' arttı.');});if(all.receivable>0)r.push('Cironun '+pctText(all.receivable/all.revenue*100)+' kadarı ('+money(all.receivable)+') tahsil edilmedi.');if(late>0)r.push('Alacağın '+money(late)+' kadarının vadesi geçti.');if(all.supplierDebt>all.receivable)r.push('Tedarikçi borcu açık alacaktan yüksek.');const top=c.byCustomer(c.done)[0];if(top&&all.revenue>0&&top.revenue/all.revenue>=0.4)r.push('Cironun '+pctText(top.revenue/all.revenue*100)+' kadarı tek müşteriye bağlı: '+top.name+'.');return result('Başlıca riskler',linesOf(r,(x,i)=>(i+1)+'. '+x,'Belirgin bir maliyet veya alacak riski görünmüyor.'),'','Son iki alış, açık alacak, borç ve müşteri yoğunluğu birlikte incelenir.');}],
 ['Kayıtlarıma göre en önemli üç maliyet kontrolü önerin nedir?',c=>{const d=c.d,r=[];const zero=Object.entries(c.state.pkgCosts||{}).filter(([k,v])=>!(N(v)>0)&&c.orders.some(o=>lines(o).some(l=>l.pkg===k)));if(zero.length)r.push([1e9,'Maliyeti girilmemiş ambalajları tamamlayın: '+zero.map(x=>x[0]).join(', ')+'.']);if(d.incomplete)r.push([1e8,d.incomplete+' siparişin eksik maliyetini tamamlayın.']);[['Ambalaj',d.packagingCost,'toplu alım fiyatı isteyin'],['Satış kargosu',d.shippingCost,'teslimatları birleştirin'],['İşletme gideri',d.expenseTotal,'en büyük kalemi gözden geçirin'],['Fire, hediye ve numune',d.wasteCost,'çıkışlara aylık sınır koyun']].forEach(([n,v,t])=>{if(v>0)r.push([v,n+' '+money(v)+(d.revenue>0?' (cironun '+pctText(v/d.revenue*100)+')':'')+': '+t+'.']);});return result('Maliyet kontrolü önerileri',linesOf(r.sort((a,b)=>b[0]-a[0]).slice(0,3),(x,i)=>(i+1)+'. '+x[1],'Öneri üretecek maliyet kaydı yok.'),'','Önce eksik maliyetler, sonra ürün dışındaki en büyük maliyet kalemleri.');}]
]]
];
const LIBRARY_INDEX=new Map(LIBRARY.flatMap(([,rows])=>rows.flatMap(([q,run,aka])=>[q,...A(aka)].map(text=>[questionKey(text),{question:q,run}]))));
function questionKey(text){return norm(text).replace(/[^a-z0-9]+/g,' ').trim();}
const questionGroups=()=>LIBRARY.map(([name,rows])=>({name,questions:rows.map(x=>x[0])}));
function suggest(question,limit=3){
 const stop=new Set(['ne','kadar','hangi','hangisi','hangileri','nedir','nasil','var','mi','mu','bir','ve','ile','toplam','kac','kim','kimler','bu','bana','goster','en','cok']);
 const words=questionKey(question).split(' ').filter(w=>w.length>2&&!stop.has(w)).map(w=>w.slice(0,5));
 if(!words.length)return [];
 return LIBRARY.flatMap(([,rows])=>rows.map(x=>x[0])).map(q=>{const own=questionKey(q).split(' ').map(w=>w.slice(0,5));return {q,score:words.filter(w=>own.includes(w)).length};}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,limit).map(x=>x.q);
}
function buildContext(state,opts={}){
 const raw=makeContext(state||{},opts),c={...raw};let a=null;
 // Döneme hiç bakmayan yanıt (ör. eldeki stok) "Güncel durum" diye etiketlenir.
 ['d','rows','range','wasteRows'].forEach(key=>Object.defineProperty(c,key,{enumerable:true,configurable:true,get(){c.usesPeriod=true;return raw[key];}}));
 Object.defineProperty(c,'now',{enumerable:true,get(){return raw.compute(null);}});
 c.audit=()=>a||(a=compute(state||{},{period:'all'}).audit);
 return c;
}
// Serbest soruda müşteri adı, stok, tahsilat ve kargo doğrudan ilgili hesaba gider.
function freeAnswer(q,c){
 const has=re=>re.test(q);
 const who=c.byCustomer(c.done).filter(x=>{const n=norm(x.name);return n.length>2&&(' '+q.replace(/[^a-z0-9]+/g,' ')+' ').includes(' '+n.replace(/[^a-z0-9]+/g,' ')+' ');}).sort((a,b)=>b.name.length-a.name.length)[0];
 if(who&&!has(/\bkar\b|karlilik|marj/)){const rows=c.pick(who.rows,c.range),items=c.byProduct(c.items(rows));return {...result(who.name,money(c.sales(rows))+' alışveriş',saleText(rows)+'\n'+items.map(x=>x.name+': '+num(x.qty)+' '+x.unit).join('\n')+(who.open>0?'\nAçık borcu: '+money(who.open):'\nAçık borcu yok.'),F.revenue),period:c.period};}
 if(has(/\bsto[kg]/)&&has(/kac gun|yeter|ne zaman biter/)&&!has(/ambalaj/))return coverageAnswer(c);
 if(has(/\bstogu/)&&!has(/ambalaj|kritik/))return LIBRARY_INDEX.get(questionKey('Mevcut ürün stoklarımın miktarı nedir?')).run(c);
 if(has(/\bkargo/)){const d=c.d;return result('Satış kargosu',money(d.shippingCost),d.revenue>0?'Cironun '+pctText(d.shippingCost/d.revenue*100)+' kadarı.':'','Teslim edilmiş siparişlere yazılan kargo tutarları.');}
 if(has(/tahsil/)&&c.range&&!has(/oran|yuzde|alaca|edilmemis|bekl/)){const r=cashIn(c.cash,c.range);return result('Tahsilat ('+c.label+')',money(r.total),r.undated>0?money(r.undated)+' tutarındaki eski ödemenin tarihi yok; sipariş tarihi esas alındı.':'',F.collected,r.undated>0?'partial':'ok');}
 return null;
}
// Ürün bazında eldeki stok: miktar, değer ve satış hızına göre kalan gün.
const stockByProduct=(state={},opts={})=>buildContext(state,opts).coverage().map(x=>({product:x.name,qty:x.qty,unit:x.stockUnit,value:x.value,batches:x.live.length,days:x.days})).sort((a,b)=>b.value-a.value);
const priorities=(state={},opts={})=>priorityList(buildContext(state,opts));
// Fiyat hesabı: stoktaki her ürün için maliyet, bugünkü fiyat ve hedef marjın gerektirdiği fiyat.
const pricing=(state={},opts={})=>{const c=buildContext(state,opts);return c.saleCost().map(x=>({product:x.name,unit:x.unit,cost:x.cost,packageKnown:x.sold,price:M(x.price),margin:x.price>0?(x.price-x.cost)/x.price*100:null,target:M(x.cost/(1-c.targetMargin/100))}));};
// Seçilen dönemi eş uzunluktaki önceki dönemle karşılaştırır; tüm zamanlarda karşılaştırma yoktur.
function comparison(state={},opts={}){
 const today=opts.today||new Date(),period=opts.period||'all',range=periodRange(period,today),prev=previousRange(period,today),orders=cashRecords(state),cash=cashIn(orders,range);
 if(!prev)return {label:'',cash,revenue:null,grossProfit:null,collected:null,expenseTotal:null};
 const b=compute(state,{range:prev,skipAudit:true}),old=cashIn(orders,prev);
 return {label:prev.label,cash,revenue:b.revenue,grossProfit:b.grossProfit,collected:old.total,expenseTotal:b.expenseTotal};
}

function resolveIntent(question){
 const q=norm(question),tokens=q.split(/[^a-z0-9]+/).filter(Boolean);
 // Product-level profit/pricing requires product-to-FIFO allocation; never map it to aggregate profit.
 if(q.includes('urun')&&(q.includes('kar')||q.includes('karlilik')||q.includes('marj')||q.includes('fiyat')))return null;
 let best=null;
 for(const intent of INTENTS){
  for(const phrase of intent.phrases){
   const p=norm(phrase);
   if(q.includes(p)){
    const specificity=Math.min(1,p.split(' ').length/5);
    const score=Math.min(.99,.91+specificity*.08);
    if(!best||score>best.confidence)best={intent,matched:phrase,confidence:score,method:'phrase'};
   }
  }
 }
 // Conservative typo tolerance: only accept a near-complete multiword phrase match.
 if(!best&&tokens.length>=3){
  for(const intent of INTENTS){
   for(const phrase of intent.phrases){
    const pt=norm(phrase).split(' ');
    if(pt.length<3)continue;
    const matched=pt.filter(word=>tokens.some(token=>token===word||(word.length>=6&&token.length>=6&&levenshtein(word,token)<=1))).length;
    const coverage=matched/pt.length;
    if(coverage>=.75&&(!best||coverage>best.confidence))best={intent,matched:phrase,confidence:Math.min(.89,.72+coverage*.17),method:'fuzzy-token'};
   }
  }
 }
 return best;
}
function levenshtein(a,b){
 const row=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  let prev=row[0];row[0]=i;
  for(let j=1;j<=b.length;j++){
   const old=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;
  }
 }
 return row[b.length];
}
function answer(question,state={},opts={}){
 const original=String(question||'').trim(),q=norm(original);
 // Soruda dönem yazıyorsa o geçerlidir; yazmıyorsa ekranda seçilen dönem kullanılır.
 const said=textRange(q,opts.today),scope=said?{...opts,period:said.period||(said.range?'custom':'all'),range:said.range,label:said.label}:{...opts};
 const entry=LIBRARY_INDEX.get(questionKey(original));
 const resolved=resolveIntent(original);
 const target=entry?original:resolved?resolved.intent.canonical:original,known=entry||LIBRARY_INDEX.get(questionKey(target));
 const c=buildContext(state,entry?opts:scope);
 const result=known?{chart:null,period:c.period,basis:'Kayıtlı sipariş, stok ve tedarik verileri',...known.run(c)}:(freeAnswer(q,c)||answerCore(target,state,scope));
 const periodLabel=entry&&said?said.label:known&&!c.usesPeriod?'Güncel durum':c.label;
 const d={...c.d,audit:c.audit()};
 const warnings=[];
 if(d.incomplete)warnings.push(d.incomplete+' satışta FIFO veya ambalaj maliyeti eksik.');
 if(d.audit.counts.high)warnings.push(d.audit.counts.high+' kritik veri bütünlüğü uyarısı var.');
 if(d.audit.counts.medium)warnings.push(d.audit.counts.medium+' inceleme uyarısı var.');
 if(result.status==='partial'&&!warnings.length)warnings.push('Sonuç yalnızca kayıtlı alanların kapsadığı ölçüde yorumlanmalıdır.');
 if(result.status==='incomplete')warnings.push('Gerekli veri bağlantısı doğrulanmadığı için kesin tutar üretilmedi.');
 const metric=resolved?.intent?.id||(entry?'library':'unresolved');
 return {
  ...result,
  query:original,
  intent:metric,
  confidence:entry?1:resolved?resolved.confidence:(result.status==='unsupported'?0:0.7),
  resolutionMethod:entry?'library':resolved?resolved.method:'existing-rule',
  periodLabel,suggestions:result.status==='unsupported'?suggest(original):[],
  matchedTerms:resolved?[resolved.matched]:[],
  formula:result.formula||(resolved?resolved.intent.formula:'Soruya özgü mevcut hesaplama kuralı.'),
  engineVersion:'2.0.0',
  dataQuality:{health:d.audit.health,critical:d.audit.counts.high,warnings:d.audit.counts.medium,incompleteCostOrders:d.incomplete},
  evidence:{orders:d.selected.length,deliveredOrders:d.allDelivered.length,procurements:d.procurements.length,stockItems:d.stock.length},
  warnings
 };
}
function explain(question,state={},opts={}){
 const result=answer(question,state,opts);
 return {
  question:result.query,
  intent:result.intent,
  confidence:result.confidence,
  status:result.status,
  metric:result.title,
  value:result.value,
  formula:result.formula,
  basis:result.basis,
  period:result.period,
  evidence:result.evidence,
  dataQuality:result.dataQuality,
  warnings:result.warnings
 };
}

// ---------------------------------------------------------------------------
// Raporlar: ekran, PDF ve Excel aynı satırları kullanır; toplamlar compute() ile aynı hesaptan gelir.
// Sütun türleri: text, date, money, qty, int. Boş değer null'dır, 0 yazılmaz. notes uyarıdır, info yalnız açıklamadır.
// ---------------------------------------------------------------------------
const REPORT_TYPES=[['ozet','Dönem özeti'],['satis','Satış dökümü'],['tahsilat','Tahsilat ve alacak'],['stok','Stok ve parti'],['tedarik','Tedarik ve gider'],['muhasebe','Muhasebe dökümü']];
const reportRange=(from,to)=>{
 const start=DATE_RE.test(from||'')?from:'',end=DATE_RE.test(to||'')?to:'';
 return start||end?{start:start||'0000-01-01',end:end||'9999-12-31'}:null;
};
function report(state,opts={}){
 const type=REPORT_TYPES.some(x=>x[0]===opts.type)?opts.type:'ozet',from=opts.from||'',to=opts.to||'';
 const range=reportRange(from,to),todayKey=localDateKey(opts.today||new Date()),d=compute(state,{range,skipAudit:true});
 const sections=[],notes=[],info=[],add=(heading,columns,rows,total)=>sections.push({heading,columns:columns.map(([label,kind='text'])=>({label,kind})),rows,total:total||null});
 const done=(totals)=>({type,title:REPORT_TYPES.find(x=>x[0]===type)[1],period:!range?'Tüm zamanlar':(from?trDate(from):'Başlangıç')+' – '+(to?trDate(to):trDate(todayKey)),totals,sections,notes,info});
 const undated=(rows,dateOf,name)=>{const n=range?A(rows).filter(x=>!dateOf(x)).length:0;if(n)notes.push(n+' '+name+' tarihsiz olduğu için bu aralığa alınmadı.');};
 const byDate=(a,b)=>String(a[0]).localeCompare(String(b[0])),sum=(rows,i)=>M(rows.reduce((s,r)=>s+N(r[i]),0)),who=o=>String(o.customer||'').trim()||'Belirtilmemiş';
 undated(type==='ozet'||type==='satis'?d.allDelivered:[],date,'teslim edilmiş sipariş');

 // Muhasebeciye verilen aylık dosya: yeni hesap yapmaz, öbür raporların bölümlerini bir araya getirir.
 if(type==='muhasebe'){
  const of=t=>report(state,{...opts,type:t}),sale=of('satis'),cash=of('tahsilat'),supply=of('tedarik'),pick=(r,heading)=>r.sections.find(s=>s.heading===heading),total=(r,label)=>r.totals.find(x=>x[0]===label)[1];
  const cargo=d.selected.filter(o=>N(o.shippingCost)>0).map(o=>[date(o),who(o),N(o.shippingCost)]).sort(byDate);
  const returns=A(state.customerReturns).map(x=>[String(x.date||'').slice(0,10),who(x),x.summary||'',String(x.orderDate||'').slice(0,10),N(x.amount),N(x.refund)]).filter(r=>inRange(r[0],range)).sort(byDate);
  sections.push(pick(sale,'Teslim edilen satışlar'),pick(cash,'Alınan ödemeler'),pick(supply,'Üreticiden alımlar'),pick(supply,'Ambalaj alımları'),pick(supply,'İşletme giderleri'));
  add('Satış kargosu',[['Tarih','date'],['Müşteri'],['Tutar','money']],cargo,['Toplam','',d.shippingCost]);
  add('Müşteri iadeleri',[['İade tarihi','date'],['Müşteri'],['Ürün'],['Sipariş tarihi','date'],['Satıştan düşülen','money'],['Geri ödenen','money']],returns,['Toplam','','','',sum(returns,4),sum(returns,5)]);
  sections.push(pick(supply,'Fire, hediye, numune'));
  info.push('Tutarlar programa girildiği gibidir, KDV ayrılmamıştır. Bu döküm fatura veya resmî belge yerine geçmez.','Satışlar teslim gününe, alınan ödemeler paranın alındığı güne göre listelenir.');
  if(pick(supply,'Üreticiden alımlar').rows.length)info.push('Alımlar alım gününe göredir. Üreticiye yapılan ödemelerin günü programda tutulmadığı için ayrıca listelenmez.');
  if(returns.length)info.push('İadeler satış tutarından zaten düşülmüştür, ikinci kez düşülmemelidir. Önceki bir ayın siparişine ait iade, o ayın satış toplamını da azaltır.');
  notes.push(...new Set([...sale.notes,...supply.notes.filter(n=>n.includes('tarihsiz'))]));
  return done([['Satış toplamı',d.revenue,'money'],['Alınan ödemeler',total(cash,'Dönemde alınan ödemeler'),'money'],['Üreticiden alım',total(supply,'Üreticiden alım'),'money'],['Ambalaj alımı',total(supply,'Ambalaj alımı'),'money'],['İşletme gideri',d.expenseTotal,'money'],['Satış kargosu',d.shippingCost,'money']]);
 }

 if(type==='ozet'){
  const cash=cashIn(cashRecords(state),range);
  if(!d.costComplete)notes.push(d.incomplete+' satışın maliyeti eksik; kâr hesaplanamadı.');
  else if(d.netProfit===null)notes.push('Tarihsiz fire veya hediye kaydı var; net kâr hesaplanamadı.');
  if(cash.undated>0)notes.push(money(cash.undated)+' tutarındaki eski ödemenin tarihi yok; sipariş tarihi esas alındı.');
  add('Gelir ve gider',[['Kalem'],['Tutar','money']],[['Ciro',d.revenue],...(d.consignmentRevenue>0?[['Bunun bayi konsinye satışı',d.consignmentRevenue]]:[]),['Ürün maliyeti',-d.productCost],['Ambalaj',-d.packagingCost],['Satış kargosu',-d.shippingCost],['Brüt kâr',d.grossProfit],['İşletme giderleri',-d.expenseTotal],['Fire, hediye, numune',-d.wasteCost]].map(r=>[r[0],r[1]===null?null:r[1]+0]),['Net kâr',d.netProfit]);
  add('Ürünlere göre satış',[['Ürün'],['Miktar','qty'],['Birim'],['Ciro','money']],Object.values(d.productMap).sort((a,b)=>b.revenue-a.revenue).flatMap(p=>{const units=Object.entries(p.quantityByUnit);return units.map(([unit,qty],i)=>[p.product,qty,unit,i===0?p.revenue:null]);}),['Toplam',null,'',d.revenue]);
  const months=new Map();d.selected.forEach(o=>{const key=date(o).slice(0,7)||'',row=months.get(key)||[key?monthLabel(key):'Tarihsiz',[],0];row[1].push(o);row[2]+=N(o.saleTotal);months.set(key,row);});
  add('Aylara göre satış',[['Ay'],['Satış adedi','int'],['Ciro','money']],[...months.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([,r])=>[r[0],saleCount(r[1]),M(r[2])]),['Toplam',saleCount(d.selected),d.revenue]);
  return done([['Ciro',d.revenue,'money'],['Net kâr',d.netProfit,'money'],['Dönemde alınan ödemeler',cash.total,'money'],['Bu satışlardan açık alacak',d.receivable,'money']]);
 }

 if(type==='satis'){
  const rows=[];
  d.selected.slice().sort((a,b)=>date(a).localeCompare(date(b))).forEach(o=>{
   const ls=lines(o),total=Math.round(N(o.saleTotal)*100),weights=ls.map(l=>Math.max(0,N(l.qty)*N(l.unitPrice))),all=weights.reduce((s,x)=>s+x,0);let left=total;
   // Satır tutarları sipariş toplamına kuruşu kuruşuna eşittir; yuvarlama farkı son satırda kalır.
   ls.forEach((l,i)=>{const share=i===ls.length-1?left:Math.round(total*(all>0?weights[i]/all:1/ls.length));left-=share;const name=l.product||o.product||'Ürün';
    rows.push([date(o),who(o)+(dealerSale(o)?' (bayi satışı)':''),name,l.pkg||'',N(l.qty),String(l.saleUnitSnapshot||l.qtyUnit||o.qtyUnit||(product(name)==='Zeytinyağı'?'L':'kg')),share/100]);});
  });
  add('Teslim edilen satışlar',[['Tarih','date'],['Müşteri'],['Ürün'],['Ambalaj'],['Miktar','qty'],['Birim'],['Tutar','money']],rows,['Toplam','','','',null,'',d.revenue]);
  const waiting=d.pending.filter(o=>inRange(date(o),range));
  if(waiting.length)notes.push('Teslim bekleyen '+orderCount(waiting)+' sipariş ('+money(waiting.reduce((s,o)=>s+N(o.saleTotal),0))+') satış sayılmadığı için listede yok.');
  return done([['Satış adedi',saleCount(d.selected),'int'],['Ciro',d.revenue,'money'],['Bu satışlardan tahsil edilen',d.collected,'money'],['Açık alacak',d.receivable,'money']]);
 }

 if(type==='tahsilat'){
  const cash=cashIn(cashRecords(state),range),paidRows=[],openRows=[],people=new Map();
  cashRecords(state).forEach(o=>paymentRows(o).forEach(p=>{const has=DATE_RE.test(String(p.date||'').slice(0,10)),key=has?String(p.date).slice(0,10):orderDay(o);if(inRange(key,range))paidRows.push([key,who(o),[has?'':'Tarihsiz; sipariş günü yazıldı',dealerSale(o)?'Bayi satışı':delivered(o)?'':'Ön ödeme',has?p.note||'':''].filter(Boolean).join(' · '),N(p.amount)]);}));
  add('Alınan ödemeler',[['Tarih','date'],['Müşteri'],['Açıklama'],['Tutar','money']],paidRows.sort(byDate),['Toplam','','',cash.total]);
  const now=compute(state,{range:null,skipAudit:true});
  now.allDelivered.forEach(o=>{const left=M(N(o.saleTotal)-paid(o));if(!(left>0))return;const day=String(o.deliveryDate||date(o)).slice(0,10),due=o.paymentTerm==='Vadeli'?String(o.dueDate||'').slice(0,10):'',key=customerId(who(o)),p=people.get(key)||[who(o),0,0,0];
   const age=DATE_RE.test(day)?Math.max(0,dayNo(todayKey)-dayNo(day)):null;p[1]++;p[2]=Math.max(p[2],N(age));p[3]=M(p[3]+left);people.set(key,p);openRows.push([who(o),orderDay(o),due,age,N(o.saleTotal),M(paid(o)),left]);});
  add('Müşterilere göre açık alacak (bugünkü durum)',[['Müşteri'],['Açık sipariş','int'],['En eski (gün)','int'],['Kalan','money']],[...people.values()].sort((a,b)=>b[3]-a[3]),['Toplam',openRows.length,null,now.receivable]);
  add('Açık siparişler (bugünkü durum)',[['Müşteri'],['Sipariş','date'],['Vade','date'],['Gün','int'],['Tutar','money'],['Ödenen','money'],['Kalan','money']],openRows.sort((a,b)=>N(b[3])-N(a[3])),['Toplam','','',null,sum(openRows,4),sum(openRows,5),now.receivable]);
  const late=M(openRows.filter(r=>r[2]&&r[2]<todayKey).reduce((s,r)=>s+r[6],0));
  return done([['Dönemde alınan ödemeler',cash.total,'money'],['Bugünkü açık alacak',now.receivable,'money'],['Vadesi geçen',late,'money'],['Borçlu müşteri',people.size,'int']]);
 }

 if(type==='stok'){
  const lots=d.stock.filter(s=>s.qty>0.0005),names=new Map(),exits=[];
  d.stock.forEach(s=>names.set(String(s.id),[s.name||s.batchCode||s.category,s.unit||'kg']));
  [...d.orders,...d.consignments,...A(state.wasteLogs)].forEach(x=>A(x&&x.stockMovements).forEach(m=>{const id=String(m&&m.stockId||'');if(id&&!names.has(id))names.set(id,[m.name||m.category||'Silinmiş parti','kg']);}));
  const records={orders:d.orders,consignments:d.consignments,wasteLogs:A(state.wasteLogs)};
  if(typeof L.traceBatch==='function')names.forEach(([name,unit],id)=>L.traceBatch(records,id).filter(r=>inRange(r.date,range)).forEach(r=>exits.push([r.date,name,r.type,r.name,r.qty,unit])));
  add('Eldeki ürün (bugünkü durum)',[['Parti'],['Ürün'],['Kalan','qty'],['Birim'],['Birim maliyet','money'],['Değer','money']],lots.map(s=>[s.name||s.batchCode||'',s.category||'',s.qty,s.unit||'kg',N(s.cost),s.value]).sort((a,b)=>a[1].localeCompare(b[1],'tr')||a[0].localeCompare(b[0],'tr')),['Toplam','',null,'',null,d.stockValue]);
  add('Eldeki ambalaj (bugünkü durum)',[['Ambalaj'],['Adet','int'],['Birim maliyet','money'],['Değer','money']],Object.keys(d.pkgStock).filter(k=>N(d.pkgStock[k])!==0).sort((a,b)=>a.localeCompare(b,'tr')).map(k=>[k,N(d.pkgStock[k]),N(d.pkgCosts[k]),M(N(d.pkgStock[k])*N(d.pkgCosts[k]))]),['Toplam',null,null,d.packageValue]);
  add('Partilerden çıkışlar',[['Tarih','date'],['Parti'],['Tür'],['Kime'],['Miktar','qty'],['Birim']],exits.sort(byDate));
  return done([['Ürün stoku',d.stockValue,'money'],['Ambalaj stoku',d.packageValue,'money'],['Toplam stok değeri',M(d.stockValue+d.packageValue),'money'],['Stoktaki parti',lots.length,'int']]);
 }

 const buyDate=p=>String(p.procurementDate||p.date||'').slice(0,10),bought=d.procurements.filter(p=>inRange(buyDate(p),range)),packs=A(state.packagingPurchases).filter(p=>inRange(date(p),range));
 undated(d.procurements,buyDate,'tedarik kaydı');undated(state.operatingExpenses,date,'gider kaydı');undated(state.wasteLogs,date,'fire veya hediye kaydı');
 const buys=bought.map(p=>[buyDate(p),p.supplier||'Belirtilmemiş',p.product||'',N(p.qty),p.purchaseUnitSnapshot||p.qtyUnit||'kg',N(p.goodsCost),N(p.shipCost),N(p.pkgCost),M(N(p.goodsCost)+N(p.shipCost)+N(p.pkgCost))]).sort(byDate);
 add('Üreticiden alımlar',[['Tarih','date'],['Üretici'],['Ürün'],['Miktar','qty'],['Birim'],['Ürün bedeli','money'],['Nakliye ve hamaliye','money'],['Ambalaj','money'],['Toplam','money']],buys,['Toplam','','',null,'',sum(buys,5),sum(buys,6),sum(buys,7),sum(buys,8)]);
 const debts=d.procurements.map(p=>[p.supplier||'Belirtilmemiş',buyDate(p),p.product||'',N(p.goodsCost),M(N(p.supplierPaidAmount)+appliedAdvance(p)),Object.prototype.hasOwnProperty.call(p,'supplierPaidAmount')?M(Math.max(0,N(p.goodsCost)-N(p.supplierPaidAmount)-appliedAdvance(p))):0]).filter(r=>r[5]>0).sort((a,b)=>b[5]-a[5]);
 add('Üreticilere borç (bugünkü durum)',[['Üretici'],['Alım','date'],['Ürün'],['Ürün bedeli','money'],['Ödenen','money'],['Kalan','money']],debts,['Toplam','','',sum(debts,3),sum(debts,4),d.supplierDebt]);
 if(d.legacyUnallocatedBalance>0)notes.push('Eski tedarik kayıtlarında '+money(d.legacyUnallocatedBalance)+' ayrıştırılmamış bakiye var; borca eklenmedi.');
 if(d.supplierAdvanceTotal>0)notes.push('Üreticilerde '+money(d.supplierAdvanceTotal)+' kullanılmamış avans var.');
 const extra=waived=>M(d.procurements.reduce((s,p)=>s+((p.supplierExtraStatus==='Geri istenmeyecek')===waived?N(p.supplierExtraAmount):0),0)),undecided=extra(false),waived=extra(true);
 if(undecided+waived>0)notes.push('Üreticilere ek ödeme: '+money(undecided)+' karar bekliyor, '+money(waived)+' geri istenmeyecek. Borca, maliyete ve kâra katılmadı.');
 const packRows=packs.map(p=>[date(p),p.name||'',N(p.qty),N(p.unitPrice),N(p.shipCost),N(p.shipCost)>0?M(N(p.qty)*N(p.unitPrice)+N(p.shipCost)):M(N(p.total)||N(p.qty)*N(p.unitPrice))]).sort(byDate),costs=d.expenses.map(x=>[date(x),x.name||'',x.note||'',N(x.amount)]).sort(byDate);
 add('Ambalaj alımları',[['Tarih','date'],['Ambalaj'],['Adet','int'],['Birim fiyat','money'],['Nakliye','money'],['Tutar','money']],packRows,['Toplam','',null,null,sum(packRows,4),sum(packRows,5)]);
 add('İşletme giderleri',[['Tarih','date'],['Gider'],['Not'],['Tutar','money']],costs,['Toplam','','',d.expenseTotal]);
 add('Fire, hediye, numune',[['Tarih','date'],['Tür'],['Ürün'],['Maliyet','money']],d.waste.map(w=>[date(w),w.type||'',w.product||w.package||'',N(w.costImpact)]).sort(byDate),['Toplam','','',d.wasteCost]);
 return done([['Üreticiden alım',sum(buys,8),'money'],['Ambalaj alımı',sum(packRows,5),'money'],['İşletme gideri',d.expenseTotal,'money'],['Bugünkü üretici borcu',d.supplierDebt,'money']]);
}

// Rapordan .xlsx dosyası: ilk sayfa özet, sonra her bölüm ayrı sayfa. Tarih ve tutarlar Excel'de gerçek tarih ve sayıdır;
// metinler satır içi metin olarak yazılır, formül gibi çalışmaz. Dosya sıkıştırılmamış ZIP'tir, kütüphane gerekmez.
function reportWorkbook(rep){
 const enc=new TextEncoder(),esc=v=>String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').slice(0,32000).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 const letter=i=>i<26?String.fromCharCode(65+i):letter(Math.floor(i/26)-1)+letter(i%26),serial=v=>dayNo(v)-dayNo('1899-12-30');
 // Biçimler: 0 düz, 1 başlık, 2 sütun başlığı, 3 kalın, 4/5 tutar, 6 tarih, 7/8 adet, 9/10 miktar (ikinci numara kalın toplam satırı), 11 kaydırmalı metin.
 const STYLE={money:[4,5],int:[7,8],qty:[9,10]};
 const cell=(v,kind,bold,at)=>{
  if(v===null||v===undefined||v==='')return bold?'<c r="'+at+'" s="3"/>':'';
  if(kind==='date'&&DATE_RE.test(v))return '<c r="'+at+'" s="6"><v>'+serial(v)+'</v></c>';
  if(STYLE[kind]&&Number.isFinite(Number(v)))return '<c r="'+at+'" s="'+STYLE[kind][bold?1:0]+'"><v>'+Number(v)+'</v></c>';
  return text(v,bold?3:0,at);
 };
 const text=(v,style,at)=>'<c r="'+at+'" s="'+style+'" t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>';
 const row=(n,cells)=>'<row r="'+n+'">'+cells.join('')+'</row>',head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',ns='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
 const sheet=(widths,rows,extra='',view='',merge='')=>head+'<worksheet '+ns+'><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0">'+view+'</sheetView></sheetViews><cols>'+widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+rows.join('')+'</sheetData>'+extra+merge+'<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
 const shown=(v,kind)=>v===null||v===undefined?'':kind==='date'?'00.00.0000':kind==='money'?money(v):String(v);
 const summary=[row(1,[text('HasatDefter · '+rep.title,1,'A1')]),row(2,[text('Dönem',0,'A2'),text(rep.period,0,'B2')])];
 rep.totals.forEach(([label,v,kind],i)=>summary.push(row(4+i,[text(label,0,'A'+(4+i)),v===null?text('Hesaplanamadı',3,'B'+(4+i)):cell(v,kind,true,'B'+(4+i))])));
 const noteAt=5+rep.totals.length,merges=[];
 [...rep.notes,...rep.info].forEach((n,i)=>{const r=noteAt+i;merges.push('<mergeCell ref="A'+r+':D'+r+'"/>');summary.push('<row r="'+r+'" ht="'+(15*Math.max(1,Math.ceil(String(n).length/90))+3)+'" customHeight="1">'+text(n,11,'A'+r)+'</row>');});
 const used=new Set(['özet']),names=['Özet',...rep.sections.map(s=>{const base=s.heading.replace(/[\\/?*[\]:]/g,' ').replace(/ \(bugünkü durum\)/,'').slice(0,28).trim()||'Sayfa';let name=base,i=2;while(used.has(name.toLocaleLowerCase('tr')))name=base+' '+i++;used.add(name.toLocaleLowerCase('tr'));return name;})];
 const sheets=[sheet([28,26,22,22],summary,'','',merges.length?'<mergeCells count="'+merges.length+'">'+merges.join('')+'</mergeCells>':''),...rep.sections.map(s=>{
  const cols=s.columns,last=letter(cols.length-1),all=[...s.rows,...(s.total?[s.total]:[])];
  const widths=cols.map((c,i)=>Math.min(46,Math.max(10,c.label.length+4,...all.map(r=>shown(r[i],c.kind).length+3))));
  const rows=[row(1,cols.map((c,i)=>text(c.label,2,letter(i)+1)))];
  if(!s.rows.length)rows.push(row(2,[text('Bu dönemde kayıt yok.',0,'A2')]));
  else all.forEach((r,j)=>rows.push(row(j+2,r.map((v,i)=>cell(v,cols[i].kind,j===s.rows.length,letter(i)+(j+2))))));
  return sheet(widths,rows,s.rows.length?'<autoFilter ref="A1:'+last+(s.rows.length+1)+'"/>':'','<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
 })];
 const border='<border><left/><right/><top/><bottom/><diagonal/></border>',xf=(num,font,fill=0,line=0,align='')=>'<xf numFmtId="'+num+'" fontId="'+font+'" fillId="'+fill+'" borderId="'+line+'" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"'+(align?' applyAlignment="1">'+align+'</xf>':'/>');
 const styles=head+'<styleSheet '+ns+'><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00&quot; ₺&quot;"/><numFmt numFmtId="165" formatCode="dd\\.mm\\.yyyy"/></numFmts><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="15"/><color rgb="FF3F5426"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4F6A2F"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2">'+border+border.replace('<top/>','<top style="thin"><color rgb="FF4F6A2F"/></top>')+'</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12">'+[xf(0,0),xf(0,2),xf(0,3,2,0,'<alignment vertical="center"/>'),xf(0,1,0,1),xf(164,0),xf(164,1,0,1),xf(165,0,0,0,'<alignment horizontal="left"/>'),xf(3,0),xf(3,1,0,1),xf(0,0),xf(0,1,0,1),xf(0,0,0,0,'<alignment vertical="top" wrapText="1"/>')].join('')+'</cellXfs></styleSheet>';
 const rels='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/',mime='application/vnd.openxmlformats-officedocument.spreadsheetml.';
 const filters=rep.sections.map((s,i)=>s.rows.length?'<definedName name="_xlnm._FilterDatabase" localSheetId="'+(i+1)+'" hidden="1">\''+esc(names[i+1].replace(/'/g,"''"))+'\'!$A$1:$'+letter(s.columns.length-1)+'$'+(s.rows.length+1)+'</definedName>':'').join('');
 const files=[
  ['[Content_Types].xml',head+'<Types xmlns="'+pkg+'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+mime+'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="'+mime+'styles+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="'+mime+'worksheet+xml"/>').join('')+'</Types>'],
  ['_rels/.rels',head+'<Relationships xmlns="'+pkg+'relationships"><Relationship Id="rId1" Type="'+rels+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
  ['xl/workbook.xml',head+'<workbook '+ns+' xmlns:r="'+rels+'"><sheets>'+names.map((n,i)=>'<sheet name="'+esc(n)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets>'+(filters?'<definedNames>'+filters+'</definedNames>':'')+'</workbook>'],
  ['xl/_rels/workbook.xml.rels',head+'<Relationships xmlns="'+pkg+'relationships">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rels+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(sheets.length+1)+'" Type="'+rels+'/styles" Target="styles.xml"/></Relationships>'],
  ['xl/styles.xml',styles],...sheets.map((x,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',x])
 ].map(([name,body])=>[enc.encode(name),enc.encode(body)]);
 const crc=bytes=>{let c=-1;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=c&1?c>>>1^0xEDB88320:c>>>1;}return (c^-1)>>>0;};
 // Sabit zaman damgası (1980-01-01): aynı rapor her zaman aynı dosyayı verir.
 const out=[],central=[];let offset=0;const bytes=(...pairs)=>{const list=[];pairs.forEach(([v,size])=>{for(let i=0;i<size;i++)list.push(Math.floor(v/256**i)%256);});return Uint8Array.from(list);};
 files.forEach(([name,body])=>{const common=[[20,2],[2048,2],[0,2],[0,2],[33,2],[crc(body),4],[body.length,4],[body.length,4],[name.length,2],[0,2]];
  out.push(bytes([0x04034b50,4],...common),name,body);central.push(bytes([0x02014b50,4],[20,2],...common,[0,2],[0,2],[0,2],[0,4],[offset,4]),name);offset+=30+name.length+body.length;});
 const size=central.reduce((s,x)=>s+x.length,0);out.push(...central,bytes([0x06054b50,4],[0,2],[0,2],[files.length,2],[files.length,2],[size,4],[offset,4],[0,2]));
 const result=new Uint8Array(out.reduce((s,x)=>s+x.length,0));let at=0;out.forEach(x=>{result.set(x,at);at+=x.length;});
 return result;
}

return Object.freeze({compute,report,reportWorkbook,reportTypes:REPORT_TYPES,answer,audit,filterPeriod,aggregateTrend,resolveIntent,explain,questionGroups,priorities,pricing,comparison,stockByProduct,periodRange,version:'3.0.0'});
});
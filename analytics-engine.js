(function(root,factory){const api=factory(root.HasatLogic||{});if(typeof module==='object'&&module.exports)module.exports=api;root.HasatAnalytics=api;})(typeof globalThis!=='undefined'?globalThis:this,function(L){
'use strict';
const N=v=>Number.isFinite(Number(v))?Number(v):0,A=v=>Array.isArray(v)?v:[],M=v=>Math.round((N(v)+Number.EPSILON)*100)/100;
const pctText=v=>'%'+N(v).toLocaleString('tr-TR',{minimumFractionDigits:1,maximumFractionDigits:1});
const norm=s=>String(s||'').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').trim();
const date=o=>{const explicit=String(o&&(o.orderDate||o.deliveryDate||o.date||(o.createdAt||'').slice(0,10))||'').slice(0,10);if(explicit)return explicit;const match=String(o&&o.id||'').match(/^w_(\d{13})$/);if(!match)return '';const created=new Date(Number(match[1]));return Number.isNaN(created.getTime())?'':created.getFullYear()+'-'+String(created.getMonth()+1).padStart(2,'0')+'-'+String(created.getDate()).padStart(2,'0');};
const lines=o=>A(o&&o.lines).length?o.lines:[o||{}], delivered=o=>o&&o.delivery==='Teslim Edildi';
const paid=o=>typeof L.getOrderCollected==='function'?L.getOrderCollected(o):(o&&o.payment==='Ödendi'?N(o.saleTotal):Math.min(N(o&&o.saleTotal),N(o&&o.legacyPartialCollectedAmount)));const supplierKey=s=>String(s||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('tr-TR');
const appliedAdvance=p=>M(A(p&&p.supplierAdvanceApplications).reduce((sum,app)=>sum+Math.max(0,N(app&&app.amount)),0));
const advanceUseMap=rows=>{const map=new Map();A(rows).forEach(target=>A(target&&target.supplierAdvanceApplications).forEach(app=>{const id=String(app&&app.sourceProcurementId||'').trim();if(id)map.set(id,M((map.get(id)||0)+Math.max(0,N(app&&app.amount))));}));return map;};

const product=s=>{const x=norm(s);if(x==='zeytinyagi'||x==='zeytinyagi (natürel sizma)')return 'Zeytinyağı';if(x==='ceviz')return 'Ceviz';if(x==='kuru incir a3'||x==='incir a3'||x==='a3')return 'Kuru İncir A3';if(x==='kuru incir duble premium')return 'Kuru İncir Duble Premium';return String(s||'Diğer').trim();};
function filterPeriod(rows,p){if(!p||p==='all')return A(rows);const end=new Date(),start=new Date(end);if(p==='month')start.setDate(1);else if(p==='year')start.setMonth(0,1);else start.setDate(end.getDate()-(p==='7d'?6:p==='30d'?29:89));const key=d=>{const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,'0'),day=String(d.getDate()).padStart(2,'0');return y+'-'+m+'-'+day;},s=key(start),e=key(end);return A(rows).filter(o=>{const k=date(o);return k&&k>=s&&k<=e;});}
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
 return [...buckets.values()].sort((a,b)=>a.startDate.localeCompare(b.startDate)).slice(-limit).map(bucket=>({...bucket,revenue:M(bucket.revenue)}));
}
function fmtAudit(v){return new Intl.NumberFormat('tr-TR',{maximumFractionDigits:2}).format(N(v));}
function audit(state,d){const issues=[],ids=new Set();A(state.orders).forEach((o,i)=>{const id=String(o.id||'');if(id&&ids.has(id))issues.push(['high','Aynı sipariş kimliği birden fazla kez kullanılmış: '+id]);if(id)ids.add(id);if(!date(o))issues.push(['medium','Tarihi eksik sipariş: '+(o.customer||id||i)]);if(N(o.saleTotal)<0)issues.push(['high','Negatif satış tutarı: '+(o.customer||id||i)]);if(paid(o)>N(o.saleTotal)+.01)issues.push(['high','Tahsilat tutarı sipariş toplamını aşıyor: '+(o.customer||id||i)]);if(delivered(o)){const ms=A(o.stockMovements),valid=ms.filter(m=>m&&!m.missingCost&&N(m.qty)>0&&N(m.cost)>0);if(o.stockDeducted!==true)issues.push(['high','Teslim edilmiş siparişte stok düşümü işaretli değil: '+(o.customer||id||i)]);if(!ms.length||valid.length!==ms.length||A(o.costExceptions).length)issues.push(['medium','FIFO maliyet bağlantısı eksik: '+(o.customer||id||i)]);if(typeof L.hasRecordedPackageCost==='function'&&!L.hasRecordedPackageCost(o))issues.push(['medium','Ambalaj maliyeti doğrulanamıyor: '+(o.customer||id||i)]);const lr=lines(o).reduce((s,l)=>s+N(l.qty)*N(l.unitPrice),0);if(lines(o).length>1&&lr>0&&Math.abs(lr-N(o.saleTotal))>1)issues.push(['medium','Sipariş toplamı ile ürün satırları cirosu farklı: '+(o.customer||id||i)]);}});
const stockById=new Map(),linkedBatchIds=new Set();d.stock.forEach(x=>{if(x.qty<0)issues.push(['high','Negatif stok: '+x.name]);if(N(x.cost)<0)issues.push(['high','Negatif birim maliyet: '+x.name]);const id=String(x.id||'').trim();if(id){if(stockById.has(id))issues.push(['high','Aynı FIFO stok parti kimliği birden fazla kez kullanılmış: '+id]);else stockById.set(id,x);}});A(state.procurements).forEach((p,i)=>{const batchId=String(p.stockBatchId||'').trim();if(!batchId)return;const label=p.batchCode||p.product||p.id||i;if(linkedBatchIds.has(batchId))issues.push(['high','Birden fazla tedarik kaydı aynı FIFO stok partisine bağlı: '+batchId]);linkedBatchIds.add(batchId);const batch=stockById.get(batchId);if(!batch){issues.push(['high','Tedarik kaydına bağlı FIFO stok partisi bulunamadı: '+label]);return;}if(batch.procurementId&&String(batch.procurementId)!==String(p.id||''))issues.push(['high','Tedarik kaydı ile FIFO stok partisinin kimliği uyuşmuyor: '+label]);else if(!batch.procurementId)issues.push(['medium','FIFO stok partisinde tedarik kaydı bağlantısı eksik: '+label]);const expectedCategory=typeof L.getStockCategory==='function'?L.getStockCategory(p.product):'';if(expectedCategory&&String(batch.category||'')!==expectedCategory)issues.push(['high','Tedarik kaydı ile FIFO stok partisinin ürün grubu uyuşmuyor: '+label]);const addedQty=p.stockQtyAdded===null||p.stockQtyAdded===undefined?N(p.qty):N(p.stockQtyAdded);if(addedQty<=0||Math.abs(addedQty-N(p.qty))>0.001)issues.push(['high','Tedarik miktarı ile FIFO başlangıç miktarı uyuşmuyor: '+label]);if(N(batch.qty)>addedQty+0.001)issues.push(['high','FIFO stok partisinin kalan miktarı başlangıç miktarını aşıyor: '+label]);const total=N(p.goodsCost)+N(p.shipCost)+N(p.pkgCost);if(addedQty>0&&Number.isFinite(Number(batch.cost))&&Math.abs(N(batch.cost)-total/addedQty)>0.00011)issues.push(['medium','FIFO stok partisi birim maliyeti tedarik kaydıyla uyuşmuyor: '+label]);});Object.entries(state.pkgStock||{}).forEach(([name,qty])=>{if(N(qty)<0)issues.push(['high','Negatif ambalaj stoğu: '+name]);});A(state.consignments).forEach(c=>{const sent=N(c.sentQty),sold=N(c.soldQty),returned=N(c.returnedQty);if(sold<0||returned<0||sent<0||sold+returned>sent+0.000001)issues.push(['high','Konsinye miktarları verilen miktarla uyuşmuyor: '+(c.partner||c.id||'Bayi')]);});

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
A(state.orders).forEach(o=>{const ls=lines(o);const snapshotsComplete=ls.length>0&&ls.every(l=>l.pkgCostSnapshot!==null&&l.pkgCostSnapshot!==undefined&&l.pkgCostSnapshot!==''&&Number.isFinite(Number(l.pkgCostSnapshot))&&Number(l.pkgCostSnapshot)>=0);if(snapshotsComplete&&o.pkgCost!==null&&o.pkgCost!==undefined&&o.pkgCost!=='' ){const snapshotTotal=ls.reduce((sum,l)=>sum+Number(l.pkgCostSnapshot),0);if(Math.abs(snapshotTotal-N(o.pkgCost))>0.01)issues.push(['high','Sipariş toplam ambalaj maliyeti ile ürün satırı maliyetleri uyuşmuyor: '+(o.customer||o.id||'Sipariş')]);}if(typeof L.getPackageCount==='function')ls.forEach(l=>{if(l.pkgCount===null||l.pkgCount===undefined)return;const qty=N(l.qty),productName=l.product||o.product,pkg=l.pkg||'';if(qty<=0||!pkg)return;const expected=L.getPackageCount(productName,qty,pkg);if(Math.abs(expected-N(l.pkgCount))>0.001)issues.push(['high','Sipariş ambalaj adedi ürün miktarıyla uyuşmuyor: '+(o.customer||o.id||'Sipariş')+' · '+productName]);});});if(d&&d.reconciliation&&d.reconciliation.collection&&!d.reconciliation.collection.balanced)issues.push(['high','Ciro, tahsilat ve açık alacak arasında mutabakat farkı: '+fmtAudit(d.reconciliation.collection.difference)]);const counts={high:0,medium:0,low:0};issues.forEach(x=>counts[x[0]]++);return {issues:issues.map(x=>({severity:x[0],message:x[1]})),counts,health:counts.high?'risk':counts.medium?'attention':'good',checkedOrders:A(state.orders).length};}
function compute(state={},opts={}){const orders=A(state.orders),allDelivered=orders.filter(delivered),selected=filterPeriod(allDelivered,opts.period||'all'),pending=orders.filter(o=>!delivered(o));let revenue=0,collected=0,receivable=0,productCost=0,packagingCost=0,shippingCost=0,incomplete=0;
selected.forEach(o=>{revenue+=N(o.saleTotal);collected+=paid(o);receivable+=Math.max(0,N(o.saleTotal)-paid(o));const ms=A(o.stockMovements),valid=ms.filter(m=>m&&!m.missingCost&&N(m.qty)>0&&N(m.cost)>0);productCost+=valid.reduce((s,m)=>s+N(m.qty)*N(m.cost),0);const fifo=typeof L.hasCompleteProductCost==='function'?L.hasCompleteProductCost(o):(o.stockDeducted===true&&ms.length>0&&valid.length===ms.length&&!A(o.costExceptions).length);const pkg=typeof L.hasRecordedPackageCost==='function'?L.hasRecordedPackageCost(o):(o.pkgCost!==null&&o.pkgCost!==undefined&&Number.isFinite(Number(o.pkgCost)));if(!fifo||!pkg)incomplete++;if(pkg)packagingCost+=N(o.pkgCost);shippingCost+=N(o.shippingCost);});
 const period=opts.period||'all',expenses=A(state.operatingExpenses),waste=A(state.wasteLogs),periodExpenses=filterPeriod(expenses,period),periodWaste=filterPeriod(waste,period),expenseTotal=periodExpenses.reduce((s,x)=>s+N(x.amount),0),wasteCost=periodWaste.reduce((s,x)=>s+N(x.costImpact),0),salesCost=productCost+packagingCost+shippingCost,costComplete=incomplete===0,periodWasteIncomplete=period!=='all'&&waste.some(x=>Math.abs(N(x.costImpact))>0.000001&&!date(x));
const catalog=A(state.productCatalog);
const findCatalogProduct=value=>{const raw=String(value||'').trim();if(!raw)return null;const lower=raw.toLocaleLowerCase('tr-TR');return catalog.find(p=>p&&p.id===raw)||catalog.find(p=>p&&[p.name,...A(p.aliases)].some(name=>String(name||'').trim().toLocaleLowerCase('tr-TR')===lower))||null;};
const productMap={},customers={};selected.forEach(o=>{const ls=lines(o),lineRows=ls.map(l=>{const definition=findCatalogProduct(l.productId||o.productId)||findCatalogProduct(l.product||o.product);const rawName=String(l.product||o.product||'').trim();const displayName=definition?String(definition.name||rawName):product(rawName);const key=definition?String(definition.id):displayName;const qty=N(l.qty);const unit=String(l.saleUnitSnapshot||l.qtyUnit||definition&&definition.saleUnit||o.qtyUnit||(displayName==='Zeytinyağı'?'L':'kg')).trim();const snapshot=Number(l.saleToStockFactorSnapshot);const factor=Number.isFinite(snapshot)&&snapshot>0?snapshot:(definition?N(definition.saleToStockFactor):(displayName==='Zeytinyağı'?(N(state.oilKgPerLiter)>0?N(state.oilKgPerLiter):0.910):1));const stockUnit=String(l.stockUnitSnapshot||definition&&definition.stockUnit||(displayName==='Zeytinyağı'?'kg':unit));const stockQuantity=qty*factor;const aliases=[rawName,displayName,...A(definition&&definition.aliases)].filter(Boolean);return {line:l,key,name:displayName,productId:definition?definition.id:null,aliases:[...new Set(aliases)],qty,unit,stockUnit,stockQuantity,saleToStockFactor:factor,hasSaleFactorSnapshot:Number.isFinite(snapshot)&&snapshot>0,lineRevenue:l.unitPrice!==null&&l.unitPrice!==''&&Number.isFinite(Number(l.unitPrice))?Math.max(0,qty*N(l.unitPrice)):(ls.length===1?Math.max(0,N(o.saleTotal)):0)};}),lineTotal=lineRows.reduce((s,x)=>s+x.lineRevenue,0),actualTotal=Math.max(0,N(o.saleTotal)),scale=lineTotal>0?actualTotal/lineTotal:0;lineRows.forEach(x=>{const r=productMap[x.key]||(productMap[x.key]={product:x.name,productId:x.productId,aliases:[],quantity:0,stockQuantity:0,stockUnit:x.stockUnit,unit:x.unit,unitMismatch:false,quantityByUnit:{},revenue:0,orders:0,conversionSnapshotCount:0});r.product=x.name||r.product;r.productId=x.productId||r.productId;r.aliases=[...new Set([...A(r.aliases),...x.aliases])];if(!r.unit)r.unit=x.unit;if(r.unit!==x.unit)r.unitMismatch=true;if(r.stockUnit!==x.stockUnit)r.stockUnitMismatch=true;r.quantityByUnit[x.unit]=(r.quantityByUnit[x.unit]||0)+x.qty;r.quantity+=x.qty;r.stockQuantity+=x.stockQuantity;if(x.hasSaleFactorSnapshot)r.conversionSnapshotCount++;r.revenue+=x.lineRevenue*scale;r.orders++;});const name=String(o.customer||'Belirtilmemiş').trim(),r=customers[name]||(customers[name]={customer:name,revenue:0,orders:0,collected:0,receivable:0});r.revenue+=N(o.saleTotal);r.orders++;r.collected+=paid(o);r.receivable+=Math.max(0,N(o.saleTotal)-paid(o));});
Object.values(productMap).forEach(x=>{x.revenue=M(x.revenue);x.quantity=M(x.quantity);x.stockQuantity=M(x.stockQuantity);Object.keys(x.quantityByUnit||{}).forEach(u=>x.quantityByUnit[u]=M(x.quantityByUnit[u]));});Object.values(customers).forEach(x=>{x.revenue=M(x.revenue);x.collected=M(x.collected);x.receivable=M(x.receivable);});
const stock=A(state.stock).map(x=>({...x,qty:N(x.qty),value:M(N(x.qty)*N(x.cost))})),stockValue=stock.reduce((s,x)=>s+x.value,0),procurements=A(state.procurements),advanceUsedBySource=advanceUseMap(procurements),procTotal=p=>N(p.goodsCost)+N(p.shipCost)+N(p.pkgCost),hasSupplierPayment=p=>Object.prototype.hasOwnProperty.call(p,'supplierPaidAmount'),supplierPayable=p=>hasSupplierPayment(p)?Math.max(0,N(p.goodsCost)-N(p.supplierPaidAmount)-appliedAdvance(p)):0,legacyUnallocated=p=>!hasSupplierPayment(p)?Math.max(0,procTotal(p)-N(p.paidAmount)):0,procurementSpend=procurements.reduce((s,p)=>s+procTotal(p),0),supplierDebt=procurements.reduce((s,p)=>s+supplierPayable(p),0),supplierAdvanceTotal=procurements.reduce((sum,p)=>sum+Math.max(0,N(p.supplierAdvanceAmount)-(advanceUsedBySource.get(String(p.id||''))||0)),0),supplierAdvanceAppliedTotal=procurements.reduce((sum,p)=>sum+appliedAdvance(p),0),legacyUnallocatedBalance=procurements.reduce((s,p)=>s+legacyUnallocated(p),0),pkgStock=state.pkgStock||{},pkgCosts=state.pkgCosts||{},packageValue=Object.keys(pkgStock).reduce((s,k)=>s+N(pkgStock[k])*N(pkgCosts[k]),0);
const d={orders,allDelivered,selected,pending,revenue:M(revenue),allRevenue:M(allDelivered.reduce((s,o)=>s+N(o.saleTotal),0)),collected:M(collected),receivable:M(receivable),productCost:M(productCost),packagingCost:M(packagingCost),shippingCost:M(shippingCost),salesCost:M(salesCost),grossProfit:costComplete?M(revenue-salesCost):null,netProfit:costComplete&&!periodWasteIncomplete?M(revenue-salesCost-expenseTotal-wasteCost):null,periodWasteIncomplete,expenseTotal:M(expenseTotal),wasteCost:M(wasteCost),costComplete,incomplete,productMap,customers,stock,stockValue:M(stockValue),procurements,procurementSpend:M(procurementSpend),supplierDebt:M(supplierDebt),supplierAdvanceTotal:M(supplierAdvanceTotal),supplierAdvanceAppliedTotal:M(supplierAdvanceAppliedTotal),legacyUnallocatedBalance:M(legacyUnallocatedBalance),pkgStock,pkgCosts,packageValue:M(packageValue),consignments:A(state.consignments),waste:periodWaste,expenses:periodExpenses};d.pendingValue=M(pending.reduce((s,o)=>s+N(o.saleTotal),0));d.advanceCollected=M(pending.reduce((s,o)=>s+paid(o),0));d.averageOrderValue=d.selected.length?M(d.revenue/d.selected.length):0;d.collectionRate=d.revenue>0?M(d.collected/d.revenue*100):0;d.grossMargin=d.grossProfit!==null&&d.revenue>0?M(d.grossProfit/d.revenue*100):null;d.netMargin=d.netProfit!==null&&d.revenue>0?M(d.netProfit/d.revenue*100):null;d.reconciliation={collection:{revenue:d.revenue,collected:d.collected,receivable:d.receivable,difference:M(d.revenue-d.collected-d.receivable),balanced:Math.abs(d.revenue-d.collected-d.receivable)<=0.01},salesCost:{productCost:d.productCost,packagingCost:d.packagingCost,shippingCost:d.shippingCost,total:d.salesCost,balanced:Math.abs(d.salesCost-d.productCost-d.packagingCost-d.shippingCost)<=0.01},profit:{grossProfit:d.grossProfit,netProfit:d.netProfit,costComplete:d.costComplete}};d.audit=audit(state,d);return d;}
function answerCore(question,state={},opts={}){
const q=norm(question),today=new Date(),period=opts.period&&opts.period!=='all'?opts.period:(q.includes('bu ay')?'month':q.includes('bu yil')?'year':q.includes('son 7 gun')?'7d':q.includes('son 30 gun')?'30d':q.includes('son uc ay')?'90d':'all');
const d=compute(state,{period}),fmt=v=>new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY',maximumFractionDigits:2}).format(N(v));
const list=(xs,fn)=>xs.length?xs.map(fn).join('\n'):'Bu ölçütte kayıt bulunmuyor.';
const customers=Object.values(d.customers).sort((a,b)=>b.revenue-a.revenue),products=Object.values(d.productMap).sort((a,b)=>b.revenue-a.revenue);
const out=(title,value,detail='',status='ok',chart=null)=>({title,value,detail,status,chart,period,basis:'Teslim edilmiş siparişler ve kayıtlı uygulama verileri'});
const allOrders=d.allDelivered,monthly={};allOrders.forEach(o=>{const k=date(o).slice(0,7);if(/^\\d{4}-\\d{2}$/.test(k))monthly[k]=(monthly[k]||0)+N(o.saleTotal);});
const monthKeys=Object.keys(monthly).sort(),monthNow=today.toISOString().slice(0,7);
const previousMonth=(()=>{const x=new Date(today.getFullYear(),today.getMonth()-1,1);return localDateKey(x).slice(0,7);})();
const currentMonth=allOrders.filter(o=>date(o).startsWith(monthNow)),prevMonth=allOrders.filter(o=>date(o).startsWith(previousMonth));
const sumSales=xs=>M(xs.reduce((s,o)=>s+N(o.saleTotal),0));
const productQty=products.slice().sort((a,b)=>b.quantity-a.quantity);const compact=q.replace(/[^a-z0-9]/g,'');const queryProduct=products.find(x=>[x.product,...A(x.aliases)].some(label=>{const name=norm(label).replace(/[^a-z0-9]/g,'');if(name==='zeytinyagi')return q.includes('zeytinyagi')||q.includes('zeytin yagi')||compact.includes('zeytinyagi');return name.length>=4&&compact.includes(name);}));const asksQuantity=/\b(kac|miktar|kilo|kilogram|kg|litre|lt|adet)\b/.test(q)||q.includes('sattim')||q.includes('satis miktari');
const usedAdvanceBySource=advanceUseMap(d.procurements);
const supplierMap={};d.procurements.forEach(p=>{const k=String(p.supplier||'Belirtilmemiş');const x=supplierMap[k]||(supplierMap[k]={name:k,total:0,qty:0,count:0,debt:0,advance:0,advanceApplied:0,legacyUnallocated:0});const t=N(p.goodsCost)+N(p.shipCost)+N(p.pkgCost),applied=appliedAdvance(p),used=usedAdvanceBySource.get(String(p.id||''))||0;x.total+=t;x.qty+=N(p.qty);x.count++;x.debt+=Object.prototype.hasOwnProperty.call(p,'supplierPaidAmount')?Math.max(0,N(p.goodsCost)-N(p.supplierPaidAmount)-applied):0;x.advance+=Math.max(0,N(p.supplierAdvanceAmount)-used);x.advanceApplied+=applied;x.legacyUnallocated+=Object.prototype.hasOwnProperty.call(p,'supplierPaidAmount')?0:Math.max(0,t-N(p.paidAmount));});
const suppliers=Object.values(supplierMap).sort((a,b)=>b.total-a.total);
const cons=d.consignments.map(x=>({...x,remaining:Math.max(0,N(x.sentQty)-N(x.soldQty)-N(x.returnedQty)),soldValue:N(x.soldQty)*N(x.unitPrice)}));
const sumConsSold=M(cons.reduce((s,x)=>s+x.soldValue,0)),consRemaining=M(cons.reduce((s,x)=>s+x.remaining,0)),consSent=M(cons.reduce((s,x)=>s+N(x.sentQty),0)),consSoldQty=M(cons.reduce((s,x)=>s+N(x.soldQty),0)),consReturned=M(cons.reduce((s,x)=>s+N(x.returnedQty),0));
if(q.includes('gecen aya gore')||q.includes('gecen ayla')||q.includes('onceki aya gore')){const a=sumSales(currentMonth),b=sumSales(prevMonth),diff=a-b,pct=b?diff/b*100:null;return out('Aylık ciro karşılaştırması',fmt(a)+' · Önceki ay '+fmt(b),(diff>=0?'Artış: ':'Azalış: ')+fmt(Math.abs(diff))+' · Değişim: '+(pct===null?'Önceki ay verisi yok':pctText(pct)),b?'ok':'partial');}
if(q.includes('gecen yil')||q.includes('onceki yil')){const y=today.getFullYear(),prev=String(y-1),cur=String(y);const a=sumSales(allOrders.filter(o=>date(o).startsWith(cur))),b=sumSales(allOrders.filter(o=>date(o).startsWith(prev)));return out('Yıllık ciro karşılaştırması',fmt(a)+' · Geçen yıl '+fmt(b),(b?'Değişim: '+pctText((a-b)/b*100):'Karşılaştırılacak geçen yıl kaydı yok.'),b?'ok':'partial');}
if(q.includes('ciro')||q.includes('satis tutari')||q.includes('satis geliri')){if(q.includes('urun'))return out('Ürün bazında satış cirosu',list(products,x=>x.product+': '+fmt(x.revenue)),products.length+' ürün grubu.');if(q.includes('musteri'))return out('Müşteri bazında satış cirosu',list(customers,x=>x.customer+': '+fmt(x.revenue)),customers.length+' müşteri.');return out(period==='month'?'Bu ay satış cirosu':period==='year'?'Bu yıl satış cirosu':'Toplam satış cirosu',fmt(d.revenue),d.selected.length+' teslim edilmiş sipariş.');}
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
const detail=list(overdue,o=>String(o.customer||'Müşteri')+' · vade '+o.dueDate+' · kalan '+fmt(Math.max(0,N(o.saleTotal)-paid(o))));
if(missing.length)return out('Vadesi geçmiş alacaklar — kısmi kontrol',detail,'Vade tarihi bulunmayan '+missing.length+' açık sipariş nedeniyle liste eksik olabilir. Sipariş tarihi vade tarihi yerine kullanılmadı.','partial');
return out('Vadesi geçmiş alacaklar',detail,overdue.length+' açık siparişin vade tarihi bugünden önce.','ok');
}
if(q.includes('kac gun')||q.includes('satis hizim')||q.includes('yeniden alimi ne zaman')||q.includes('ne zaman yeniden alim'))return out('Stok yeterlilik süresi doğrulanamadı','Gün cinsinden stok yeterliliği hesaplanmadı.','Güvenilir günlük satış hızı için tarihli ve ürün bazında yeterli satış geçmişi ile stok birimlerinin aynı ölçü biriminde eşleşmesi gerekir. Mevcut özet stok miktarından gün tahmini üretmiyorum.','incomplete');
if((q.includes('tedarikci')||q.includes('tedarik'))&&(q.includes('daha uygun fiyat')||q.includes('fiyatlari zaman')||q.includes('birim fiyat arasinda'))&&!q.includes('urun'))return out('Tedarikçi fiyat karşılaştırması doğrulanamadı','Farklı ürünleri aynı birim fiyat üzerinden kıyaslamak yanıltıcı olabilir.','Tedarikçi kayıtları ürün bazında eşleştirilmeden fiyat avantajı veya fiyat değişim eğilimi çıkarılmadı.','incomplete');
if(q.includes('stok')&&!q.includes('fifo')){if(q.includes('ambalaj'))return out('Ambalaj stokları',list(Object.keys(d.pkgStock).map(k=>({name:k,qty:N(d.pkgStock[k]),value:N(d.pkgStock[k])*N(d.pkgCosts[k])})),x=>x.name+': '+x.qty+' adet · '+fmt(x.value)),'Toplam ambalaj stok değeri: '+fmt(d.packageValue));if(q.includes('kritik')||q.includes('yenile')){const threshold=N(state.minStockThreshold),low=d.stock.filter(x=>x.qty<=threshold);return out('Kritik ürün stokları',list(low,x=>x.name+': '+x.qty+' '+(x.unit||'birim')),'Tanımlı kritik stok eşiği: '+threshold+' '+(low.length?'birden fazla ürün':'ürün bulunamadı'));}return out('Mevcut ürün stokları',list(d.stock,x=>x.name+': '+x.qty+' '+(x.unit||'birim')+' · '+fmt(x.value)),'Toplam kayıtlı stok değeri: '+fmt(d.stockValue));}
if(q.includes('tedarikci avans')||q.includes('tedarik avans')||q.includes('fazla odeme'))return out('Tedarikçi avansları / fazla ödemeler',fmt(d.supplierAdvanceTotal),list(suppliers.filter(x=>x.advance>0).sort((a,b)=>b.advance-a.advance),x=>x.name+': '+fmt(x.advance))+'\nBu tutarlar gider veya borç değil, tedarikçi lehine ayrı avans/alacak bakiyesidir; kullanım veya mahsup şekli ayrıca kaydedilmelidir.');
if(q.includes('tedarikci borc')||q.includes('tedarik borc'))return out('Tedarikçi borçları',fmt(d.supplierDebt),list(suppliers.filter(x=>x.debt>0).sort((a,b)=>b.debt-a.debt),x=>x.name+': '+fmt(x.debt))+'\nTeyit edilmemiş eski kayıt bakiyesi: '+fmt(d.legacyUnallocatedBalance)+'. Bu tutar üretici borcuna dahil edilmemiştir.');
if(q.includes('tedarikci')&&q.includes('ortalama')&&q.includes('alis'))return out('Tedarikçi bazında ortalama birim tedarik maliyeti',list(suppliers.filter(x=>x.qty>0).map(x=>({...x,unitCost:x.total/x.qty})).sort((a,b)=>a.unitCost-b.unitCost),x=>x.name+': '+fmt(x.unitCost)+' / birim · '+x.qty+' birim'),'Birim maliyet, mal bedeli + nakliye + diğer doğrudan giderlerin toplamının miktara bölünmesiyle hesaplandı. Ürün karması farklı tedarikçiler doğrudan fiyat karşılaştırması için eşdeğer olmayabilir.','partial');
if(q.includes('tedarikci')&&q.includes('toplam alis'))return out('Tedarikçi bazında toplam alım',list(suppliers,x=>x.name+': '+fmt(x.total)+' · '+x.count+' alım'),'Toplam tedarik harcaması: '+fmt(d.procurementSpend));
if(q.includes('parti')&&q.includes('nakliye'))return out('Parti bazında doğrudan giderler',list(d.procurements,x=>(x.date||'Tarih yok')+' · '+(x.product||'Ürün')+' · Nakliye '+fmt(x.shipCost)+' · Diğer '+fmt(x.pkgCost)),'Tedarik kayıtlarında saklanan nakliye ve diğer doğrudan gider alanları.');
if(q.includes('parti')&&q.includes('maliyet'))return out('Tedarik partisi maliyetleri',list(d.procurements,x=>(x.date||'Tarih yok')+' · '+(x.product||'Ürün')+' · '+N(x.qty)+' birim · Toplam '+fmt(d.procTotal?d.procTotal(x):N(x.goodsCost)+N(x.shipCost)+N(x.pkgCost))+' · Birim '+fmt(N(x.qty)>0?(N(x.goodsCost)+N(x.shipCost)+N(x.pkgCost))/N(x.qty):0)),'Parti maliyeti mal bedeli, nakliye ve diğer doğrudan giderleri içerir.');
if(q.includes('birim maliyet')&&q.includes('urun'))return out('Ürün bazında kayıtlı birim stok maliyeti',list(d.stock,x=>x.name+': '+fmt(x.unitCost||x.cost)+' / '+(x.unit||'birim')),'Stok kartındaki kayıtlı maliyet kullanıldı; bu değer FIFO parti maliyeti olarak yorumlanmamalıdır.');
if(q.includes('ambalaj')&&q.includes('birim maliyet'))return out('Ambalaj bazında birim maliyet',list(Object.keys(d.pkgCosts).map(k=>({name:k,cost:N(d.pkgCosts[k])})),x=>x.name+': '+fmt(x.cost)+'/adet'),'Ambalaj stok kartında kayıtlı birim maliyetler.');
if(q.includes('mevcut stok')&&q.includes('fifo'))return out('Mevcut stok FIFO değeri doğrulanamadı','Stok kartları toplam miktar ve birim maliyet tutuyor; açık FIFO katman dökümü mevcut değil.','Bu nedenle FIFO parti değerini stok kartı maliyetinden türetmiyorum.','incomplete');
if(q.includes('tedarikci')||q.includes('tedarik'))return out('Tedarikçi ve satın alma',list(suppliers,x=>x.name+': '+fmt(x.total)+' · '+x.qty+' kg/L · '+x.count+' alım'), 'Toplam tedarik tutarı: '+fmt(d.procurementSpend));
if(q.includes('nakliye'))return out('Tedarik nakliye giderleri',fmt(d.procurements.reduce((s,p)=>s+N(p.shipCost),0)),d.procurements.length+' tedarik kaydı.');
if((q.includes('fifo')||q.includes('maliyet'))&&!q.includes('konsinye')&&!q.includes('fire')&&!q.includes('hediye')&&!q.includes('numune'))return out('Maliyet ve FIFO özeti',fmt(d.productCost)+' doğrulanmış satış ürün maliyeti','Maliyet bağlantısı eksik sipariş: '+d.incomplete+'\nTedarik harcaması: '+fmt(d.procurementSpend),d.incomplete?'partial':'ok');
if(q.includes('teslim bekleyen')||q.includes('teslim edilmemis')||q.includes('on tahsilat'))return out('Bekleyen teslimatlar',fmt(d.pendingValue)+' · '+d.pending.length+' kayıt',list(d.pending,o=>String(o.customer||'Müşteri')+' · '+lines(o).map(l=>String(l.product||o.product||'Ürün')+' '+N(l.qty).toLocaleString('tr-TR')+' '+String(l.qtyUnit||(l.product==='Zeytinyağı'?'L':'kg'))).join(', ')+' · '+fmt(o.saleTotal))+'\nTeslimat öncesi alınan ödeme: '+fmt(d.advanceCollected)+'. Bekleyen tutarlar ciroya ve açık alacağa dahil değildir.');
if(q.includes('tahsil')&&(q.includes('oran')||q.includes('yuzde')))return out('Tahsilat oranı',pctText(d.collectionRate),fmt(d.collected)+' tahsil edildi / '+fmt(d.revenue)+' teslim edilmiş satış cirosu. Formül: tahsilat ÷ ciro × 100.');
if(q.includes('tahsil')||q.includes('alacak'))return out('Tahsilat ve açık alacak',fmt(d.collected)+' tahsil edildi · '+fmt(d.receivable)+' açık alacak','Tahsilat oranı: %'+(d.revenue?d.collected/d.revenue*100:0).toFixed(1));
if(q.includes('siparis')){if(q.includes('ortalama'))return out('Ortalama sipariş tutarı',fmt(d.selected.length?d.revenue/d.selected.length:0),d.selected.length+' teslim edilmiş sipariş.');if(q.includes('kac siparis')||q.includes('toplam kac'))return out('Sipariş sayısı',String(d.selected.length), 'Seçilen dönemde teslim edilmiş sipariş.');return out('Sipariş özeti',d.selected.length+' teslim edilmiş · '+d.pending.length+' teslim bekleyen','Seçilen dönem cirosu: '+fmt(d.revenue));}
if(q.includes('fire')||q.includes('hediye')||q.includes('numune')){if(q.includes('hediye')&&q.includes('numune')){const subset=d.waste.filter(x=>['hediye','numune'].includes(norm(x.type)));return out('Hediye ve numune çıkış maliyeti',fmt(subset.reduce((s,x)=>s+N(x.costImpact),0)),subset.length+' kayıt; iki çıkış türünün costImpact toplamı.');}if(q.includes('brut kar'))return out('Satış dışı çıkışların maliyet etkisi',fmt(d.wasteCost),d.waste.length+' fire, hediye ve numune kaydının toplam maliyet etkisi.');const kind=q.includes('hediye')?'Hediye':q.includes('numune')?'Numune':'Fire',subset=d.waste.filter(x=>norm(x.type)===norm(kind));if(q.includes('miktar')||q.includes('ne kadar urun'))return out(kind+' çıkış miktarı',M(subset.reduce((s,x)=>s+N(x.qty),0)).toLocaleString('tr-TR')+' birim',subset.length+' kayıt.');return out(kind+' çıkış maliyeti',fmt(subset.reduce((s,x)=>s+N(x.costImpact),0)),subset.length+' kayıt; costImpact alanlarının toplamı.');}
if(q.includes('konsinye')){if(q.includes('maliyet'))return out('Konsinye maliyeti doğrulanamadı','Parti maliyet bağlantısı yok.','Konsinye kaydında gönderilen, satılan ve iade edilen miktar var; fakat çıkış anındaki FIFO parti maliyeti saklanmıyor. Kesin maliyet hesaplanamaz.','incomplete');if(q.includes('gelir')||q.includes('ciro'))return out('Konsinye satış geliri',fmt(sumConsSold),'Satılan miktar × kayıtlı birim satış fiyatı.');if(q.includes('geri donmeyen')||q.includes('kalan'))return out('Geri dönmeyen konsinye miktarı',consRemaining.toLocaleString('tr-TR')+' birim','Gönderilen '+consSent+' − satılan '+consSoldQty+' − iade '+consReturned+'.');if(q.includes('toplam miktar')||q.includes('verdigim urun'))return out('Konsinye verilen miktar',consSent.toLocaleString('tr-TR')+' birim',cons.length+' konsinye kaydı.');return out('Konsinye performansı',cons.length+' kayıt · '+consRemaining.toLocaleString('tr-TR')+' birim kalan','Gönderilen: '+consSent+' · Satılan: '+consSoldQty+' · İade: '+consReturned+' · Satış değeri: '+fmt(sumConsSold),'partial');}
if(q.includes('gider'))return out('Sabit işletme giderleri',fmt(d.expenseTotal),d.expenses.length+' gider kaydı.');
if(q.includes('ambalaj'))return out('Ambalaj stok değeri',fmt(d.packageValue),Object.keys(d.pkgStock).length+' ambalaj türü.');
if(q.includes('aylara gore')||q.includes('aylik'))return out('Aylık satış eğilimi',list(monthKeys.slice(-12),k=>k+': '+fmt(monthly[k])),'Son 12 takvim ayı.');
if(q.includes('bu ay')||q.includes('bu yil')||q.includes('donem')||q.includes('hafta'))return out('Dönem satış özeti',fmt(d.revenue),d.selected.length+' teslim edilmiş sipariş.');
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
 const original=String(question||'').trim();
 const resolved=resolveIntent(original);
 const target=resolved?resolved.intent.canonical:original;
 const result=answerCore(target,state,opts);
 const d=compute(state,opts);
 const warnings=[];
 if(d.incomplete)warnings.push(d.incomplete+' teslim edilmiş siparişte FIFO veya ambalaj maliyeti eksik.');
 if(d.audit.counts.high)warnings.push(d.audit.counts.high+' kritik veri bütünlüğü uyarısı var.');
 if(d.audit.counts.medium)warnings.push(d.audit.counts.medium+' inceleme uyarısı var.');
 if(result.status==='partial'&&!warnings.length)warnings.push('Sonuç yalnızca kayıtlı alanların kapsadığı ölçüde yorumlanmalıdır.');
 if(result.status==='incomplete')warnings.push('Gerekli veri bağlantısı doğrulanmadığı için kesin tutar üretilmedi.');
 const metric=resolved?.intent?.id||'unresolved';
 return {
  ...result,
  query:original,
  intent:metric,
  confidence:resolved?resolved.confidence:(result.status==='unsupported'?0:0.7),
  resolutionMethod:resolved?resolved.method:'existing-rule',
  matchedTerms:resolved?[resolved.matched]:[],
  formula:resolved?resolved.intent.formula:(result.formula||'Soruya özgü mevcut hesaplama kuralı.'),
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

return Object.freeze({compute,answer,audit,filterPeriod,aggregateTrend,resolveIntent,explain,version:'2.1.0'});
});
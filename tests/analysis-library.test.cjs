const test=require('node:test');
const assert=require('node:assert/strict');
globalThis.HasatLogic=require('../app-logic.js');
const Analytics=require('../analytics-engine.js');

// Elle hesaplanmış küçük defter: 6 teslimat, 1 bekleyen sipariş.
const today=new Date(2026,11,23,12);
const line=(product,qty,unitPrice)=>product==='oil'
 ?{product:'Zeytinyağı',productId:'prd_oil',qty,qtyUnit:'L',pkg:'5L Teneke',pkgCount:qty/5,pkgCostSnapshot:qty/5*145,unitPrice,listUnitPriceSnapshot:400,saleToStockFactorSnapshot:0.91}
 :{product:'Ceviz',productId:'prd_walnut',qty,qtyUnit:'kg',pkg:'',pkgCount:0,pkgCostSnapshot:0,unitPrice,listUnitPriceSnapshot:690,saleToStockFactorSnapshot:1};
const order=(id,customer,day,rows,paid,extra={})=>{
 const saleTotal=rows.reduce((s,l)=>s+l.qty*l.unitPrice,0);
 return {id,customer,delivery:'Teslim Edildi',stockDeducted:true,orderDate:day,deliveryDate:day,saleTotal,collectedAmount:paid,
  payment:paid>=saleTotal?'Ödendi':paid?'Kısmen Ödendi':'Ödenmedi',payments:paid?[{id:'p'+id,date:extra.paidOn||day,amount:paid}]:[],
  pkgCost:rows.reduce((s,l)=>s+l.pkgCostSnapshot,0),shippingCost:0,lines:rows,
  stockMovements:rows.map(l=>({stockId:l.product==='Ceviz'?'w1':'b1',productId:l.productId,category:l.product,name:l.product,qty:Number((l.qty*l.saleToStockFactorSnapshot).toFixed(3)),cost:l.product==='Ceviz'?410:200})),...extra};
};
const state=()=>({
 customers:[],pkgStock:{'5L Teneke':30},pkgCosts:{'5L Teneke':145},wasteLogs:[],consignments:[],minStockThreshold:5,
 orders:[
  order('1','Ali','2025-12-10',[line('oil',10,380)],3800),
  order('2','Veli','2026-09-05',[line('oil',20,390)],7800),
  order('3','ALİ','2026-11-12',[line('oil',10,400),line('walnut',5,650)],7250,{paidOn:'2026-12-02'}),
  order('4','Ayşe','2026-12-03',[line('oil',40,390)],9000,{dueDate:'2026-12-10'}),
  order('5','Veli','2026-12-15',[line('walnut',4,690)],0),
  order('6','Ali','2026-12-20',[line('oil',5,400)],2000),
  {...order('7','Can','2026-12-21',[line('oil',10,400)],500),delivery:'Teslim Edilmedi',stockDeducted:false,stockMovements:[]}
 ],
 stock:[{id:'b1',name:'ZY01',category:'Zeytinyağı',productId:'prd_oil',qty:22.65,cost:200,unit:'kg',procurementId:'p1',procurementDate:'2025-11-01'},{id:'w1',name:'CV01',category:'Ceviz',productId:'prd_walnut',qty:31,cost:410,unit:'kg',procurementId:'p2',procurementDate:'2026-10-01'}],
 procurements:[
  {id:'p1',product:'Zeytinyağı',productId:'prd_oil',supplier:'Üretici A',qty:100,goodsCost:19000,shipCost:1000,pkgCost:0,supplierPaidAmount:15000,procurementDate:'2025-11-01',stockBatchId:'b1',stockQtyAdded:100},
  {id:'p2',product:'Ceviz',productId:'prd_walnut',supplier:'Üretici B',qty:40,goodsCost:16000,shipCost:400,pkgCost:0,supplierPaidAmount:16000,procurementDate:'2026-10-01',stockBatchId:'w1',stockQtyAdded:40}
 ],
 operatingExpenses:[{id:'e',date:'2026-12-01',name:'Kira',amount:1000}]
});
const ask=(q,opts={})=>Analytics.answer(q,state(),{today,...opts});

test('ekrandaki her hazır sorunun hesabı vardır ve her dönemde okunur yanıt verir',()=>{
 const groups=Analytics.questionGroups(),questions=groups.flatMap(g=>g.questions);
 assert.ok(questions.length>=100);
 assert.equal(new Set(questions).size,questions.length);
 for(const data of [state(),{}])for(const period of ['all','year','month','90d','30d','7d'])for(const q of questions){
  const r=Analytics.answer(q,data,{today,period}),text=r.title+'\n'+r.value+'\n'+r.detail;
  assert.notEqual(r.status,'unsupported',q);
  assert.equal(r.resolutionMethod,'library',q);
  assert.ok(r.value,q);
  assert.doesNotMatch(text,/NaN|undefined|Infinity|null|\d{4}-\d{2}-\d{2}|−₺0,00/,period+' · '+q);
 }
});
test('satış ve sipariş soruları bekleyen siparişi ciroya katmaz, sipariş sayısına katar',()=>{
 assert.equal(ask('Bugüne kadar toplam satış cirom ne kadar?').value,'₺39.210,00');
 assert.equal(ask('Bu ay toplam satış cirom ne kadar?').value,'₺20.360,00');
 assert.equal(ask('Bu ay kaç sipariş aldım?').value,'4 sipariş');
 assert.equal(ask('Ürün bazında toplam satış miktarım nedir?').value,'Zeytinyağı: 85 L\nCeviz: 9 kg');
 assert.match(ask('En çok satış yaptığım ay hangisi?').value,/^Aralık 2026: ₺20\.360,00$/);
 assert.match(ask('Geçen aya göre satış cirom ne kadar değişti?').value,/Artış ₺13\.110,00/);
 assert.match(ask('En az sattığım ürün hangisi?').value,/Ceviz/);
});
test('müşteri soruları aynı adı büyük küçük harf farkıyla bölmez',()=>{
 assert.match(ask('En çok sipariş hangi müşteriden geliyor?').value,/^Ali: 3 sipariş/i);
 assert.equal(Object.keys(Analytics.compute(state()).customers).length,3);
 assert.match(ask('Yeni müşterilerden elde ettiğim ciro ne kadar?').value,/₺15\.600,00/);
});
test('ürün kârı, başabaş ve hedef fiyat parti maliyeti ile ambalajdan hesaplanır',()=>{
 assert.match(ask('Ürün bazında brüt kârım ne kadar?').value,/Zeytinyağı: ₺15\.265,00.*\nCeviz: ₺2\.320,00/);
 assert.match(ask('Bir ürünü zarar etmeden satabileceğim en düşük fiyat nedir?').value,/Zeytinyağı: ₺211,00 \/ L/);
 const [oil]=Analytics.pricing(state(),{today,targetMargin:50});
 assert.equal(oil.cost,211);assert.equal(oil.target,422);
});
test('dönem tahsilatı paranın alındığı güne göre sayılır',()=>{
 assert.equal(ask('Bu ay ne kadar tahsilat yaptım?').value,'₺18.750,00');
 assert.equal(ask('Satışlarımın ne kadarı tahsil edilmiş durumda?').value,'%76,1');
 const cmp=Analytics.comparison(state(),{today,period:'month'});
 assert.equal(cmp.cash.total,18750);assert.equal(cmp.revenue,7250);assert.equal(cmp.collected,0);
});
test('tarihsiz eski ödeme sipariş tarihine yazılır ve belirtilir',()=>{
 const s=state();s.orders[3].payments=[];
 const r=Analytics.answer('Bu ay ne kadar tahsilat yaptım?',s,{today});
 assert.equal(r.value,'₺18.750,00');assert.equal(r.status,'partial');assert.match(r.detail,/₺9\.000,00/);
});
test('stok yeterliliği son 90 günün satış hızından hesaplanır, az veride tahmin üretilmez',()=>{
 assert.match(ask('Stoklarım mevcut satış hızımla kaç gün yeter?').value,/Zeytinyağı: yaklaşık 40 gün/);
 const s=state();s.orders=s.orders.slice(5,6);
 assert.equal(Analytics.answer('Stoklarım mevcut satış hızımla kaç gün yeter?',s,{today}).status,'incomplete');
});
test('serbest sorular dönemi ve müşteriyi tanır, bilmediğine rakam vermez',()=>{
 const last=ask('Geçen ay cirom ne kadardı?');assert.equal(last.value,'₺7.250,00');assert.equal(last.periodLabel,'Geçen ay');
 assert.match(ask('Kasım ayında ne kadar sattım').value,/Zeytinyağı: 10 L/);
 assert.match(ask('Ayşe ne kadar aldı').value,/₺15\.600,00/);
 assert.match(ask('Zeytinyağı stoğum kaç gün yeter?').value,/40 gün/);
 const none=ask('Kiracımın telefonu kaç?');assert.equal(none.status,'unsupported');assert.doesNotMatch(none.value,/₺/);
});
test('öncelikli işlerde vadesi geçmiş alacak en üsttedir',()=>{
 const jobs=Analytics.priorities(state(),{today});
 assert.match(jobs[0].title,/Vadesi geçmiş alacak: ₺6\.600,00/);
 assert.equal(jobs[0].tab,'customers');
});
test('parçalı teslimat tek sipariş sayılır',()=>{
 const s=state();s.orders[5].orderGroupId='g';s.orders[6]={...s.orders[6],orderGroupId:'g'};
 assert.equal(Analytics.answer('Toplam kaç sipariş aldım?',s,{today}).value,'6 sipariş');
});
test('eğilim grafiği satışsız ayları sıfır olarak gösterir',()=>{
 const rows=Analytics.aggregateTrend(state().orders,'month',{fill:true,until:'2026-12-23',from:'2026-08-15'});
 assert.deepEqual(rows.slice(-5).map(x=>x.revenue),[0,7800,0,7250,20360]);
});

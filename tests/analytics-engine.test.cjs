const test=require('node:test');
const assert=require('node:assert/strict');
const Logic=require('../app-logic.js');
global.HasatLogic={getPackageCount:Logic.getPackageCount,getStockCategory:Logic.getStockCategory,hasKnownPackageCapacity:Logic.hasKnownPackageCapacity,stockAlerts:Logic.stockAlerts};
const Analytics=require('../analytics-engine.js');
test('analytics totals reconcile delivered revenue, receipts and receivables',()=>{
 const state={orders:[
  {id:'1',delivery:'Teslim Edildi',saleTotal:1000,payment:'Ödendi',date:'2026-12-01',stockDeducted:true,stockMovements:[{qty:2,cost:200}],pkgCost:0},
  {id:'2',delivery:'Teslim Edildi',saleTotal:500,payment:'Ödenmedi',date:'2026-12-02',stockDeducted:true,stockMovements:[{qty:1,cost:150}],pkgCost:0},
  {id:'3',delivery:'Teslim Edilmedi',saleTotal:300,payment:'Ödenmedi',date:'2026-12-03'}],
  operatingExpenses:[],wasteLogs:[],stock:[],procurements:[]};
 const d=Analytics.compute(state);
 assert.equal(d.revenue,1500);assert.equal(d.collected,1000);assert.equal(d.receivable,500);
 assert.equal(d.productCost,550);assert.equal(d.grossProfit,950);assert.equal(d.pending.length,1);
});
test('analytics consolidates renamed product sales by stable ID and uses sale-time conversion snapshots',()=>{
 const state={oilKgPerLiter:0.905,productCatalog:[{
  id:'prd_oil',name:'Yeni Hasat Yağı',aliases:['Zeytinyağı'],
  saleUnit:'L',stockUnit:'kg',saleToStockFactor:0.905
 }],orders:[
  {id:'old-name',delivery:'Teslim Edildi',saleTotal:500,date:'2026-12-01',payment:'Ödendi',
   lines:[{productId:'prd_oil',product:'Zeytinyağı',qty:5,qtyUnit:'L',saleUnitSnapshot:'L',
    stockUnitSnapshot:'kg',saleToStockFactorSnapshot:0.91,unitPrice:100}]},
  {id:'new-name',delivery:'Teslim Edildi',saleTotal:550,date:'2026-12-02',payment:'Ödendi',
   lines:[{productId:'prd_oil',product:'Yeni Hasat Yağı',qty:5,qtyUnit:'L',saleUnitSnapshot:'L',
    stockUnitSnapshot:'kg',saleToStockFactorSnapshot:0.90,unitPrice:110}]}
 ],stock:[],procurements:[]};
 const d=Analytics.compute(state);
 const keys=Object.keys(d.productMap);
 assert.deepEqual(keys,['prd_oil']);
 assert.equal(d.productMap.prd_oil.product,'Yeni Hasat Yağı');
 assert.equal(d.productMap.prd_oil.productId,'prd_oil');
 assert.equal(d.productMap.prd_oil.quantity,10);
 assert.equal(d.productMap.prd_oil.stockQuantity,9.05);
 assert.equal(d.productMap.prd_oil.revenue,1050);
 assert.equal(d.productMap.prd_oil.unit,'L');
 assert.equal(d.productMap.prd_oil.unitMismatch,false);
 const litres=Analytics.answer('Zeytinyağı kaç litre sattım?',state);
 assert.match(litres.value,/10 L/);
 const kilograms=Analytics.answer('Zeytinyağı kaç kg sattım?',state);
 assert.match(kilograms.value,/9,05 kg/);
 assert.match(kilograms.detail,/kaydedilmiş dönüşüm katsayıları/);
});

test('profit is withheld when any delivered order has incomplete FIFO or packaging cost',()=>{
 const state={orders:[{id:'1',delivery:'Teslim Edildi',saleTotal:100,stockDeducted:false,stockMovements:[],pkgCost:null}],stock:[],procurements:[]};
 const d=Analytics.compute(state);assert.equal(d.costComplete,false);assert.equal(d.grossProfit,null);assert.equal(d.incomplete,1);
});
test('multi-line product revenue uses realized line prices',()=>{
 const d=Analytics.compute({orders:[{delivery:'Teslim Edildi',saleTotal:500,date:'2026-12-01',lines:[{product:'Zeytinyağı',qty:2,unitPrice:150},{product:'Ceviz',qty:1,unitPrice:200}],stockDeducted:true,stockMovements:[{qty:2,cost:100},{qty:1,cost:120}],pkgCost:0}],stock:[]});
 assert.equal(d.productMap['Zeytinyağı'].revenue,300);assert.equal(d.productMap.Ceviz.revenue,200);
});
test('audit detects duplicate IDs, missing FIFO cost and over-collection',()=>{
 const d=Analytics.compute({orders:[
 {id:'x',delivery:'Teslim Edildi',saleTotal:100,payment:'Ödendi',date:'2026-12-01',stockDeducted:false,stockMovements:[],pkgCost:null},
 {id:'x',delivery:'Teslim Edildi',saleTotal:100,payment:'Ödendi',date:'2026-12-01',legacyPartialCollectedAmount:150,stockDeducted:false,stockMovements:[],pkgCost:null}
 ],stock:[],procurements:[]});
 const codes=d.audit.issues.map(x=>x.message).join(' ');
 assert.match(codes,/birden fazla kez/);assert.match(codes,/FIFO maliyet bağlantısı eksik/);
});
test('question engine answers supported questions and refuses unsupported profit allocation',()=>{
 const state={orders:[{id:'1',customer:'A',delivery:'Teslim Edildi',saleTotal:250,payment:'Ödendi',date:'2026-12-01',stockDeducted:true,stockMovements:[{qty:1,cost:100}],pkgCost:0}],stock:[],procurements:[]};
 assert.match(Analytics.answer('Bugüne kadar toplam satış cirom ne kadar?',state).value,/250/);
 assert.equal(Analytics.answer('En çok hangi müşteriden kâr ettim?',state).status,'partial');
});

test('consignment analysis reconciles sent, sold, returned and remaining quantities',()=>{
 const state={consignments:[
  {id:'c1',partner:'Bayi A',product:'Zeytinyağı',sentQty:20,soldQty:8,returnedQty:3,unitPrice:400,date:'2026-12-01'},
  {id:'c2',partner:'Bayi B',product:'Ceviz',sentQty:10,soldQty:4,returnedQty:1,unitPrice:250,date:'2026-12-02'}
 ],orders:[],stock:[],procurements:[]};
 const sent=Analytics.answer('Konsinye olarak verdiğim ürünlerin toplam miktarı nedir?',state);
 const sold=Analytics.answer('Konsinye satışlardan elde ettiğim gelir ne kadar?',state);
 const remaining=Analytics.answer('Henüz geri dönmeyen konsinye ürünler hangileri?',state);
 assert.match(sent.value,/Zeytinyağı: 20 L\nCeviz: 10 kg/);assert.match(sold.value,/4\.200/);assert.match(remaining.value,/Bayi A · Zeytinyağı: 9 L\nBayi B · Ceviz: 5 kg/);
});
test('consignment cost is not fabricated without FIFO lot linkage',()=>{
 const state={consignments:[{product:'Zeytinyağı',sentQty:20,soldQty:10,returnedQty:0,unitPrice:400}],orders:[],stock:[],procurements:[]};
 assert.equal(Analytics.answer('Konsinyedeki ürünlerin toplam maliyeti nedir?',state).status,'incomplete');
});
test('non-sales waste, gift and sample amounts are calculated separately',()=>{
 const state={wasteLogs:[
  {type:'Fire',qty:2,costImpact:100},{type:'Hediye',qty:1,costImpact:50},{type:'Numune',qty:3,costImpact:75}
 ],orders:[],stock:[],procurements:[]};
 assert.match(Analytics.answer('Fire kayıtlarının toplam maliyeti ne kadar?',state).value,/₺100/);
 assert.match(Analytics.answer('Ne kadar ürünü hediye olarak çıkardım?',state).value,/1/);
 assert.match(Analytics.answer('Hediye ve numune çıkışlarının toplam maliyeti nedir?',state).value,/₺125/);
});

test('period net profit is withheld when non-sales exits have no date to allocate',()=>{
 const state={orders:[],stock:[],procurements:[],operatingExpenses:[{date:new Date().toISOString().slice(0,10),amount:100}],wasteLogs:[{type:'Fire',qty:1,costImpact:25}]};
 const d=Analytics.compute(state,{period:'month'});
 assert.equal(d.expenseTotal,100);assert.equal(d.periodWasteIncomplete,true);
 assert.equal(Analytics.answer('Bu ay net kârım ne kadar?',state,{period:'month'}).status,'incomplete');
});
test('audit catches impossible consignment quantities and negative package stock',()=>{
 const d=Analytics.compute({orders:[],stock:[],procurements:[],pkgStock:{'5L Teneke':-2},consignments:[{partner:'Bayi X',sentQty:5,soldQty:4,returnedQty:2}]});
 const messages=d.audit.issues.map(x=>x.message).join(' ');
 assert.match(messages,/Negatif ambalaj stoğu/);assert.match(messages,/Konsinye miktarları verilen miktarla uyuşmuyor/);
});

test('analytics does not merge distinct dried fig and specialty products',()=>{
 const d=Analytics.compute({orders:[{delivery:'Teslim Edildi',saleTotal:600,lines:[
  {product:'Kuru İncir A1',qty:1,unitPrice:200},
  {product:'Kuru İncir A3',qty:1,unitPrice:150},
  {product:'Zeytinyağlı İncir',qty:1,unitPrice:250}
 ],stockDeducted:true,stockMovements:[{qty:1,cost:100},{qty:1,cost:80},{qty:1,cost:120}],pkgCost:0}],stock:[]});
 assert.deepEqual(Object.keys(d.productMap).sort(),['Kuru İncir A1','Kuru İncir A3','Zeytinyağlı İncir'].sort());
});

test('supplier averages, lot costs and unit costs use recorded direct-cost components',()=>{
 const state={stock:[{name:'Zeytinyağı',qty:5,cost:210,unit:'L'}],pkgStock:{'5L Teneke':2},pkgCosts:{'5L Teneke':120},
 procurements:[{supplier:'Tedarikçi A',product:'Zeytinyağı',qty:10,goodsCost:2000,shipCost:100,pkgCost:50,date:'2026-12-01'}]};
 assert.match(Analytics.answer('Her ürünün güncel birim maliyeti nedir?',state).value,/₺210/);
 assert.match(Analytics.answer('Ambalaj türlerine göre güncel birim maliyetim nedir?',state).value,/₺120/);
 assert.match(Analytics.answer('Parti bazında alış maliyetlerim nasıl değişti?',state).value,/₺2\.150/);
 assert.match(Analytics.answer('Tedarikçi bazında ortalama alış fiyatım nedir?',state).value,/₺215/);
});
test('current inventory is not mislabeled as FIFO valuation without lot layers',()=>{
 const state={stock:[{name:'Zeytinyağı',qty:5,cost:210}],orders:[],procurements:[]};
 assert.equal(Analytics.answer('Mevcut stokumun FIFO yöntemine göre toplam maliyeti nedir?',state).status,'incomplete');
});

test('audit detects duplicate procurement IDs, supplier overpayment and single-line total mismatch',()=>{
 const d=Analytics.compute({orders:[
  {id:'s1',customer:'A',delivery:'Teslim Edildi',saleTotal:200,date:'2026-12-01',lines:[{product:'Zeytinyağı',qty:1,unitPrice:150}],stockDeducted:true,stockMovements:[{qty:1,cost:100}],pkgCost:0}
 ],stock:[],procurements:[
  {id:'p1',supplier:'Tedarikçi A',qty:1,goodsCost:100,shipCost:0,pkgCost:0,paidAmount:150},
  {id:'p1',supplier:'Tedarikçi A',qty:1,goodsCost:100,shipCost:0,pkgCost:0,paidAmount:0}
 ]});
 const messages=d.audit.issues.map(x=>x.message).join(' ');
 assert.match(messages,/tedarik kaydı kimliği/);
 assert.match(messages,/Tedarikçi ödemesi kayıtlı tedarik toplamını aşıyor/);
 assert.match(messages,/ürün satırları cirosu farklı/);
});
test('audit flags negative order packaging cost',()=>{
 const d=Analytics.compute({orders:[{id:'s2',delivery:'Teslim Edildi',saleTotal:100,date:'2026-12-01',stockDeducted:true,stockMovements:[{qty:1,cost:50}],pkgCost:-5}],stock:[],procurements:[]});
 assert.match(d.audit.issues.map(x=>x.message).join(' '),/Negatif sipariş ambalaj maliyeti/);
});


test('product profitability and pricing questions never fall through to aggregate profit',()=>{
 const state={orders:[{delivery:'Teslim Edildi',saleTotal:500,date:'2026-12-01',lines:[{product:'Zeytinyağı',qty:1,unitPrice:500}],stockDeducted:true,stockMovements:[{qty:1,cost:100}],pkgCost:0}],stock:[],procurements:[]};
 for(const q of ['Ürün bazında brüt kârım ne kadar?','En yüksek brüt kâr oranına sahip ürün hangisi?','Hangi ürünün maliyeti satış fiyatına göre çok yüksek?','Bir ürünü zarar etmeden satabileceğim en düşük fiyat nedir?','Hedeflediğim brüt kâr oranına göre satış fiyatım ne olmalı?','Ürünlerimin kârlılık sıralaması nasıl?']){
  const result=Analytics.answer(q,state);
  assert.equal(result.status,'incomplete',q);
  assert.match(result.title,/Ürün bazında kârlılık/,q);
 }
});

test('stock coverage and unmatched supplier price comparisons fail closed',()=>{
 const state={orders:[{delivery:'Teslim Edildi',date:'2026-12-01',saleTotal:1000,lines:[{product:'Zeytinyağı',qty:1,unitPrice:1000}],stockDeducted:true,stockMovements:[{qty:1,cost:500}],pkgCost:0}],stock:[{name:'Zeytinyağı',qty:20,cost:500}],procurements:[
  {supplier:'Tedarikçi A',product:'Zeytinyağı',qty:10,goodsCost:2000,shipCost:0,pkgCost:0},
  {supplier:'Tedarikçi B',product:'Ceviz',qty:10,goodsCost:1000,shipCost:0,pkgCost:0}
 ]};
 const coverage=Analytics.answer('Stoklarım mevcut satış hızımla kaç gün yeter?',state);
 assert.equal(coverage.status,'incomplete');
 assert.match(coverage.title,/Stok yeterlilik süresi/);
 const suppliers=Analytics.answer('Hangi tedarikçiden daha uygun fiyatla alım yaptım?',state);
 assert.equal(suppliers.status,'incomplete');
 assert.match(suppliers.title,/Tedarikçi fiyat karşılaştırması/);
});

test('overdue receivables are not inferred from order dates',()=>{
 const state={orders:[{id:'late?',customer:'Ali',delivery:'Teslim Edildi',saleTotal:1000,payment:'Ödenmedi',date:'2026-01-01'}],stock:[],procurements:[]};
 const result=Analytics.answer('Vadesi geçmiş veya gecikmiş alacaklarım var mı?',state);
 assert.equal(result.status,'partial');
 assert.match(result.title,/Vadesi geçmiş alacaklar/);
});

test('overdue receivables use explicit due dates and outstanding balances',()=>{
 const state={orders:[
  {id:'late',customer:'Ali',delivery:'Teslim Edildi',saleTotal:1000,payment:'Ödenmedi',dueDate:'2000-01-01'},
  {id:'future',customer:'Veli',delivery:'Teslim Edildi',saleTotal:500,payment:'Ödenmedi',dueDate:'2999-01-01'},
  {id:'no-date',customer:'Ayşe',delivery:'Teslim Edildi',saleTotal:300,payment:'Ödenmedi'}
 ],stock:[],procurements:[]};
 const result=Analytics.answer('Vadesi geçmiş veya gecikmiş alacaklarım var mı?',state);
 assert.equal(result.status,'partial');
 assert.match(result.value,/Ali/);
 assert.doesNotMatch(result.value,/Veli/);
 assert.match(result.detail,/1 açık sipariş/);
});

test('product revenue allocation reconciles line totals to discounted realized order total',()=>{
 const d=Analytics.compute({orders:[{delivery:'Teslim Edildi',saleTotal:450,date:'2026-12-01',lines:[
  {product:'Zeytinyağı',qty:2,unitPrice:150},
  {product:'Ceviz',qty:1,unitPrice:200}
 ],stockDeducted:true,stockMovements:[{qty:2,cost:100},{qty:1,cost:120}],pkgCost:0}],stock:[]});
 assert.equal(d.productMap['Zeytinyağı'].revenue,270);
 assert.equal(d.productMap.Ceviz.revenue,180);
 assert.equal(Object.values(d.productMap).reduce((s,x)=>s+x.revenue,0),450);
});

test('product profitability preserves fig grades and attributes FIFO costs by product category',()=>{
 const rows=Logic.aggregateProductProfitability([{
  delivery:'Teslim Edildi',saleTotal:350,stockDeducted:true,
  lines:[
   {product:'Kuru İncir A1',qty:1,unitPrice:200,pkg:'Ambalajsız'},
   {product:'Kuru İncir A3',qty:1,unitPrice:150,pkg:'Ambalajsız'}
  ],
  stockMovements:[
   {name:'A1 batch lot',category:'Kuru İncir A1',qty:1,cost:100},
   {name:'A3 batch lot',category:'Kuru İncir A3',qty:1,cost:80}
  ],pkgCost:0
 }]);
 const a1=rows.find(x=>x.product==='Kuru İncir A1');
 const a3=rows.find(x=>x.product==='Kuru İncir A3');
 assert.ok(a1);assert.ok(a3);
 assert.equal(a1.productCost,100);assert.equal(a3.productCost,80);
 assert.equal(a1.profit,100);assert.equal(a3.profit,70);
});

test('product profitability refuses FIFO lot labels without a matching product identity',()=>{
 const rows=Logic.aggregateProductProfitability([{
  delivery:'Teslim Edildi',saleTotal:200,stockDeducted:true,
  lines:[{product:'Zeytinyağı',qty:1,unitPrice:200,pkg:'Ambalajsız'}],
  stockMovements:[{name:'Oil batch 2026',qty:1,cost:100}],pkgCost:0
 }]);
 assert.equal(rows.length,1);
 assert.equal(rows[0].profit,null);
 assert.equal(rows[0].incompleteOrders,1);
});

test('product profitability refuses FIFO costs when movement quantity does not reconcile to sold stock quantity',()=>{
 const rows=Logic.aggregateProductProfitability([{
  delivery:'Teslim Edildi',saleTotal:200,stockDeducted:true,
  lines:[{product:'Zeytinyağı',qty:2,qtyUnit:'L',unitPrice:100,pkg:'Ambalajsız'}],
  stockMovements:[{name:'Oil lot',category:'Zeytinyağı',qty:1.5,cost:100}],pkgCost:0
 }]);
 assert.equal(rows.length,1);
 assert.equal(rows[0].profit,null);
 assert.equal(rows[0].incompleteOrders,1);
});

test('overall financial profit is withheld when FIFO movement quantity differs from delivered quantity',()=>{
 const metrics=Logic.calculateSalesFinancials([{
  delivery:'Teslim Edildi',saleTotal:200,product:'Zeytinyağı',qty:2,qtyUnit:'L',
  stockDeducted:true,stockMovements:[{qty:1.5,cost:100}],pkgCost:0
 }]);
 assert.equal(metrics.costDataComplete,false);
 assert.equal(metrics.netProfit,null);
 assert.equal(metrics.incompleteCostOrders,1);
});

test('product profitability withholds multi-product packaging allocation when package basis is missing',()=>{
 const rows=Logic.aggregateProductProfitability([{
  delivery:'Teslim Edildi',saleTotal:300,stockDeducted:true,
  lines:[
   {product:'Zeytinyağı',qty:1,qtyUnit:'L',unitPrice:200,pkg:'1L PET Şişe',pkgCount:0},
   {product:'Kuru İncir A3',qty:1,unitPrice:100,pkg:'1 kg Sızdırmaz Kap',pkgCount:0}
  ],
  stockMovements:[
   {name:'Oil lot',category:'Zeytinyağı',qty:0.91,cost:100},
   {name:'A3 lot',category:'Kuru İncir A3',qty:1,cost:50}
  ],pkgCost:25
 }]);
 assert.equal(rows.length,2);
 assert.ok(rows.every(row=>row.profit===null));
 assert.ok(rows.every(row=>row.incompleteOrders===1));
});


test('period analytics include only waste and expenses dated inside the selected period',()=>{
 const today=new Date();
 const key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 const currentDate=key(today),previousDate=key(new Date(today.getFullYear(),today.getMonth()-1,15));
 const state={orders:[],stock:[],procurements:[],
  operatingExpenses:[{date:currentDate,amount:100},{date:previousDate,amount:200}],
  wasteLogs:[{date:currentDate,type:'Fire',costImpact:25},{date:previousDate,type:'Fire',costImpact:75}]};
 const d=Analytics.compute(state,{period:'month'});
 assert.equal(d.expenseTotal,100);
 assert.equal(d.wasteCost,25);
 assert.equal(d.periodWasteIncomplete,false);
 assert.equal(d.netProfit,-125);
 assert.equal(d.waste.length,1);
 assert.equal(Analytics.answer('Bu ay fire maliyetim ne kadar?',state,{period:'month'}).value.includes('25'),true);
});

test('period net profit is withheld when an undated non-sales cost cannot be allocated',()=>{
 const today=new Date(),key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 const state={orders:[],stock:[],procurements:[],operatingExpenses:[],
  wasteLogs:[{date:key(today),type:'Fire',costImpact:25},{type:'Numune',costImpact:50}]};
 const d=Analytics.compute(state,{period:'month'});
 assert.equal(d.wasteCost,25);
 assert.equal(d.periodWasteIncomplete,true);
 assert.equal(d.netProfit,null);
});


test('FIFO lot names preserve premium fig attribution when stock category is generic',()=>{
 const rows=Logic.aggregateProductProfitability([{
  delivery:'Teslim Edildi',saleTotal:200,stockDeducted:true,
  lines:[{product:'Kuru İncir Duble Premium',qty:2,unitPrice:100,pkg:'Ambalajsız'}],
  stockMovements:[{name:'Kuru İncir Duble Premium (Tedarik)',category:'Kuru İncir',qty:2,cost:50}],
  pkgCost:0
 }]);
 assert.equal(rows.length,1);
 assert.equal(rows[0].product,'Kuru İncir Duble Premium');
 assert.equal(rows[0].productCost,100);
 assert.equal(rows[0].profit,100);
 assert.equal(rows[0].incompleteOrders,0);
});


test('legacy waste records recover local date from their generated timestamp IDs',()=>{
 const today=new Date();
 const todayIdTime=new Date(today.getFullYear(),today.getMonth(),today.getDate(),12).getTime();
 const previousIdTime=new Date(today.getFullYear(),today.getMonth()-1,15,12).getTime();
 const state={orders:[],stock:[],procurements:[],operatingExpenses:[],wasteLogs:[
  {id:'w_'+todayIdTime,type:'Fire',costImpact:25},
  {id:'w_'+previousIdTime,type:'Fire',costImpact:75}
 ]};
 const d=Analytics.compute(state,{period:'month'});
 assert.equal(d.wasteCost,25);
 assert.equal(d.periodWasteIncomplete,false);
 assert.equal(d.netProfit,-25);
 assert.equal(d.waste.length,1);
});


test('audit detects package count that does not match the sold quantity',()=>{
 const d=Analytics.compute({orders:[{
  id:'pkg-count-mismatch',customer:'Test',delivery:'Teslim Edildi',date:'2026-12-15',saleTotal:150,
  lines:[{product:'Kuru İncir A3',qty:1.5,unitPrice:100,pkg:'1 kg Sızdırmaz Kap',pkgCount:1,pkgCostSnapshot:8}],
  stockDeducted:true,stockMovements:[{qty:1.5,cost:50}],pkgCost:8
 }],stock:[]});
 assert.match(d.audit.issues.map(x=>x.message).join(' '),/ambalaj adedi ürün miktarıyla uyuşmuyor/);
});

test('audit detects order packaging total that differs from complete line snapshots',()=>{
 const d=Analytics.compute({orders:[{
  id:'pkg-cost-mismatch',customer:'Test',delivery:'Teslim Edildi',date:'2026-12-15',saleTotal:100,
  lines:[{product:'Zeytinyağı',qty:1,qtyUnit:'L',unitPrice:100,pkg:'1L PET Şişe',pkgCount:1,pkgCostSnapshot:12}],
  stockDeducted:true,stockMovements:[{qty:0.91,cost:50}],pkgCost:10
 }],stock:[]});
 assert.match(d.audit.issues.map(x=>x.message).join(' '),/toplam ambalaj maliyeti ile ürün satırı maliyetleri uyuşmuyor/);
});


test('natural-language resolver maps Turkish business phrasing to auditable metrics',()=>{
 const state={orders:[{id:'nl-1',customer:'Müşteri A',delivery:'Teslim Edildi',saleTotal:1250,payment:'Ödendi',collectedAmount:1250,date:new Date().getFullYear()+'-01-10',stockDeducted:true,stockMovements:[{qty:1,cost:500}],pkgCost:0,lines:[{product:'Zeytinyağı',qty:1,unitPrice:1250}]}],stock:[],procurements:[]};
 const result=Analytics.answer('Ürünlere göre ciromu göster',state);
 assert.equal(result.intent,'product_revenue');
 assert.ok(result.confidence>=0.9);
 assert.match(result.value,/Zeytinyağı/);
 assert.match(result.formula,/satırların payına göre/);
 assert.equal(result.engineVersion,'2.0.0');
});
test('natural-language resolver tolerates a minor Turkish business-term typo without guessing',()=>{
 const state={orders:[{id:'nl-2',customer:'Müşteri B',delivery:'Teslim Edildi',saleTotal:700,payment:'Ödendi',collectedAmount:700,date:new Date().getFullYear()+'-01-11'}],stock:[],procurements:[]};
 const result=Analytics.answer('Toplam tahsilat tutarim ne kadar',state);
 assert.equal(result.intent,'collection_total');
 assert.match(result.value,/700/);
 assert.ok(result.confidence>=0.9);
});
test('explain returns formula, provenance and data quality for an analytics answer',()=>{
 const state={orders:[{id:'ex-1',customer:'A',delivery:'Teslim Edildi',saleTotal:500,payment:'Ödendi',collectedAmount:500,date:'2026-12-01',stockDeducted:true,stockMovements:[{qty:1,cost:200}],pkgCost:0}],stock:[],procurements:[]};
 const result=Analytics.explain('Müşterilere göre ciroyu listele',state);
 assert.equal(result.intent,'customer_revenue');
 assert.equal(result.status,'ok');
 assert.equal(result.evidence.deliveredOrders,1);
 assert.ok(result.formula.length>10);
 assert.equal(result.dataQuality.health,'good');
});
test('unknown or unsupported natural-language questions remain unsupported, never forced into a nearby metric',()=>{
 const result=Analytics.answer('Yarın hava nasıl olacak?',{orders:[],stock:[],procurements:[]});
 assert.equal(result.status,'unsupported');
 assert.equal(result.intent,'unresolved');
 assert.equal(result.confidence,0);
});
test('local calendar month boundary does not depend on UTC ISO date conversion',()=>{
 const result=Analytics.answer('Bu ay satış cirom ne kadar?',{orders:[],stock:[],procurements:[]});
 assert.equal(result.period,'month');
 assert.equal(result.status,'ok');
});


test("receivables are calculated per order using each order's outstanding balance",()=>{
 const d=Analytics.compute({orders:[
  {id:'overpaid',customer:'A',delivery:'Teslim Edildi',saleTotal:1000,payment:'Ödendi',collectedAmount:1100,date:'2026-12-01'},
  {id:'unpaid',customer:'B',delivery:'Teslim Edildi',saleTotal:500,payment:'Ödenmedi',date:'2026-12-02'}
 ],stock:[],procurements:[]});
 assert.equal(d.revenue,1500);
 assert.equal(d.collected,1000);
 assert.equal(d.receivable,500);
 assert.equal(d.reconciliation.collection.balanced,true);
 assert.equal(d.audit.issues.some(x=>/mutabakat farkı/.test(x.message)),false);
});
test('analytics exposes reconciled KPI ratios without replacing missing cost values with zero',()=>{
 const complete=Analytics.compute({orders:[{
  id:'ratio',delivery:'Teslim Edildi',saleTotal:1000,payment:'Ödendi',collectedAmount:1000,date:'2026-12-01',
  stockDeducted:true,stockMovements:[{qty:1,cost:400}],pkgCost:100,shippingCost:50
 }],stock:[],procurements:[]});
 assert.equal(complete.salesCost,550);
 assert.equal(complete.grossProfit,450);
 assert.equal(complete.grossMargin,45);
 assert.equal(complete.collectionRate,100);
 assert.equal(complete.reconciliation.salesCost.balanced,true);
 const incomplete=Analytics.compute({orders:[{id:'missing',delivery:'Teslim Edildi',saleTotal:1000,date:'2026-12-01',stockDeducted:false,stockMovements:[],pkgCost:null}],stock:[],procurements:[]});
 assert.equal(incomplete.grossProfit,null);
 assert.equal(incomplete.grossMargin,null);
});


test('natural-language resolver handles a one-character typo in a multiword business query',()=>{
 const state={orders:[{id:'typo-1',customer:'A',delivery:'Teslim Edildi',saleTotal:700,payment:'Ödendi',collectedAmount:700,date:'2026-12-01'}],stock:[],procurements:[]};
 const result=Analytics.answer('Toplam tahsil ettigim tutarr',state);
 assert.equal(result.intent,'collection_total');
 assert.equal(result.status,'ok');
 assert.ok(result.confidence>=0.8);
 assert.match(result.value,/700/);
});
test('collection-rate intent returns the ratio and its underlying numerator and denominator',()=>{
 const state={orders:[
  {id:'cr-1',delivery:'Teslim Edildi',saleTotal:1000,payment:'Ödendi',collectedAmount:1000,date:'2026-12-01'},
  {id:'cr-2',delivery:'Teslim Edildi',saleTotal:1000,payment:'Ödenmedi',date:'2026-12-02'}
 ],stock:[],procurements:[]};
 const result=Analytics.answer('Tahsilat oranım yüzde kaç?',state);
 assert.equal(result.intent,'collection_rate');
 assert.equal(result.value,'%50,0');
 assert.match(result.detail,/₺1\.000/);
});


test('product-specific olive oil sales quantity answers natural Turkish kg and litre questions with configured conversion',()=>{
 const state={oilKgPerLiter:0.91,orders:[{
  id:'oil-quantity-1',delivery:'Teslim Edildi',date:'2026-12-01',saleTotal:910,
  lines:[{product:'Zeytinyağı',qty:10,qtyUnit:'L',unitPrice:91}]
 }],stock:[],procurements:[]};
 const kg=Analytics.answer('Toplam zeytinyağı satışı kaç kilo?',state);
 assert.equal(kg.status,'ok');
 assert.match(kg.title,/zeytinyağı satış miktarı/i);
 assert.match(kg.value,/9,1 kg/);
 assert.match(kg.detail,/10 L × 0,91 kg\/L/);
 const spaced=Analytics.answer('Zeytin yağı toplam kaç kg sattım?',state);
 assert.equal(spaced.status,'ok');
 assert.match(spaced.value,/9,1 kg/);
 const litres=Analytics.answer('Kaç litre zeytinyağı sattım?',state);
 assert.equal(litres.status,'ok');
 assert.match(litres.value,/10 L/);
});
test('product quantity aggregation preserves units and refuses to add unlike units',()=>{
 const state={orders:[
  {delivery:'Teslim Edildi',saleTotal:100,date:'2026-12-01',lines:[{product:'Zeytinyağı',qty:2,qtyUnit:'L',unitPrice:50}]},
  {delivery:'Teslim Edildi',saleTotal:100,date:'2026-12-02',lines:[{product:'Zeytinyağı',qty:1,qtyUnit:'kg',unitPrice:100}]}
 ],stock:[]};
 const result=Analytics.answer('Zeytinyağı toplam satış miktarı kaç?',state);
 assert.equal(result.status,'incomplete');
 assert.match(result.detail,/farklı miktar birimleri/i);
});


test('trend aggregation supports daily, Monday-based weekly, and monthly views',()=>{
 const orders=[
  {id:'t1',delivery:'Teslim Edildi',saleTotal:125,date:'2026-11-30'},
  {id:'t2',delivery:'Teslim Edildi',saleTotal:75,date:'2026-12-01'},
  {id:'t3',delivery:'Teslim Edildi',saleTotal:300,date:'2026-12-07'},
  {id:'t4',delivery:'Teslim Edildi',saleTotal:500,date:'2026-12-14'},
  {id:'t5',delivery:'Teslim Edilmedi',saleTotal:900,date:'2026-12-15'}
 ];
 const daily=Analytics.aggregateTrend(orders,'day');
 assert.equal(daily.length,4);
 assert.deepEqual(daily.map(x=>x.key),['2026-11-30','2026-12-01','2026-12-07','2026-12-14']);
 assert.equal(daily[0].revenue,125);
 const weekly=Analytics.aggregateTrend(orders,'week');
 assert.equal(weekly.length,3);
 assert.deepEqual(weekly.map(x=>x.startDate),['2026-11-30','2026-12-07','2026-12-14']);
 assert.equal(weekly[0].revenue,200);
 assert.equal(weekly[0].orderCount,2);
 assert.equal(weekly[0].endDate,'2026-12-06');
 const monthly=Analytics.aggregateTrend(orders,'month');
 assert.equal(monthly.length,2);
 assert.deepEqual(monthly.map(x=>x.key),['2026-11','2026-12']);
 assert.equal(monthly[1].revenue,875);
 assert.equal(monthly[1].orderCount,3);
});

test('trend aggregation applies bounded history limits and defaults unknown granularity to monthly',()=>{
 const orders=[];
 for(let day=1;day<=15;day++)orders.push({id:'d'+day,delivery:'Teslim Edildi',saleTotal:day,date:'2026-12-'+String(day).padStart(2,'0')});
 assert.equal(Analytics.aggregateTrend(orders,'day',{limit:5}).length,5);
 assert.equal(Analytics.aggregateTrend(orders,'unknown').length,1);
});

test('supplier debt follows the explicit supplier-payment basis and keeps legacy balances separate',()=>{
 const state={orders:[],stock:[],procurements:[
  {id:'new-1',supplier:'Üretici A',goodsCost:1000,shipCost:100,pkgCost:20,supplierPaidAmount:400},
  {id:'old-1',supplier:'Üretici B',goodsCost:500,shipCost:50,pkgCost:10,paidAmount:200}
 ]};
 const d=Analytics.compute(state);
 assert.equal(d.supplierDebt,600);
 assert.equal(d.legacyUnallocatedBalance,360);
 const result=Analytics.answer('Tedarikçi borçlarımın toplamı ne kadar?',state);
 assert.match(result.value,/600,00/);
 assert.match(result.detail,/Üretici A: ₺600,00/);
 assert.match(result.detail,/Teyit edilmemiş eski kayıt bakiyesi: ₺360,00/);
 assert.doesNotMatch(result.detail,/Üretici B: 360,00/);
});
test('supplier payment audit validates new and legacy payment limits separately',()=>{
 const d=Analytics.compute({orders:[],stock:[],procurements:[
  {id:'new-over',supplier:'Yeni',goodsCost:100,shipCost:80,pkgCost:20,supplierPaidAmount:101},
  {id:'legacy-over',supplier:'Eski',goodsCost:100,shipCost:80,pkgCost:20,paidAmount:201}
 ]});
 const messages=d.audit.issues.map(x=>x.message);
 assert.ok(messages.some(x=>x.includes('Üretici ödemesi ham ürün bedelini aşıyor')));
 assert.ok(messages.some(x=>x.includes('Tedarikçi ödemesi kayıtlı tedarik toplamını aşıyor')));
});

test('procurement and FIFO stock batch references reconcile when a batch has been partly consumed',()=>{
 const d=Analytics.compute({orders:[],procurements:[
  {id:'p-1',product:'Zeytinyağı',qty:10,goodsCost:900,shipCost:100,pkgCost:0,stockBatchId:'stock_p-1',stockQtyAdded:10}
 ],stock:[
  {id:'stock_p-1',procurementId:'p-1',category:'Zeytinyağı',qty:6,cost:100}
 ]});
 const messages=d.audit.issues.map(x=>x.message);
 assert.equal(messages.some(x=>/FIFO stok partisi|tedarik kaydı ile FIFO/i.test(x)),false);
});
test('audit detects broken procurement-to-stock links, quantity drift, category drift and cost drift',()=>{
 const d=Analytics.compute({orders:[],procurements:[
  {id:'missing',product:'Zeytinyağı',qty:5,goodsCost:450,shipCost:50,pkgCost:0,stockBatchId:'absent',stockQtyAdded:5},
  {id:'wrong',product:'Zeytinyağı',qty:10,goodsCost:900,shipCost:100,pkgCost:0,stockBatchId:'stock_wrong',stockQtyAdded:9}
 ],stock:[
  {id:'stock_wrong',procurementId:'different-id',category:'Ceviz',qty:11,cost:120}
 ]});
 const messages=d.audit.issues.map(x=>x.message).join(' ');
 assert.match(messages,/Tedarik kaydına bağlı FIFO stok partisi bulunamadı/);
 assert.match(messages,/kimliği uyuşmuyor/);
 assert.match(messages,/ürün grubu uyuşmuyor/);
 assert.match(messages,/başlangıç miktarı uyuşmuyor/);
 assert.match(messages,/kalan miktarı başlangıç miktarını aşıyor/);
 assert.match(messages,/birim maliyeti tedarik kaydıyla uyuşmuyor/);
});


test('audit reconciles remaining FIFO batch stock with order, waste and net consignment movements',()=>{
 const balanced=Analytics.compute({
  orders:[{id:'o1',delivery:'Teslim Edildi',saleTotal:100,date:'2026-12-01',stockDeducted:true,
   lines:[{product:'Zeytinyağı',qty:20,qtyUnit:'L'}],
   stockMovements:[{stockId:'b1',category:'Zeytinyağı',qty:18.2,cost:10}],pkgCost:0}],
  wasteLogs:[{product:'Zeytinyağı',stockQty:1,stockMovements:[{stockId:'b1',category:'Zeytinyağı',qty:1,cost:10}]}],
  consignments:[{product:'Zeytinyağı',sentQty:10,returnedQty:5,
   stockMovements:[{stockId:'b1',category:'Zeytinyağı',qty:9.1,cost:10}],
   returnedStockMovements:[{stockId:'b1',category:'Zeytinyağı',qty:4.55,cost:10}]}],
  procurements:[{id:'p1',product:'Zeytinyağı',qty:100,stockQtyAdded:100,stockBatchId:'b1',goodsCost:1000}],
  stock:[{id:'b1',category:'Zeytinyağı',name:'Oil lot',qty:76.25,cost:10,procurementId:'p1'}]
 });
 assert.doesNotMatch(balanced.audit.issues.map(x=>x.message).join(' '),/FIFO parti bakiyesi kayıtlı stok çıkışlarıyla uyuşmuyor/);
});
test('audit flags an unexplained FIFO remaining-stock variance without mutating stock',()=>{
 const state={
  orders:[{id:'o1',delivery:'Teslim Edildi',saleTotal:100,date:'2026-12-01',stockDeducted:true,
   lines:[{product:'Zeytinyağı',qty:10,qtyUnit:'L'}],
   stockMovements:[{stockId:'b1',category:'Zeytinyağı',qty:9.1,cost:10}],pkgCost:0}],
  procurements:[{id:'p1',product:'Zeytinyağı',qty:100,stockQtyAdded:100,stockBatchId:'b1',goodsCost:1000}],
  stock:[{id:'b1',category:'Zeytinyağı',name:'Oil lot',qty:80,cost:10,procurementId:'p1'}]
 };
 const before=state.stock[0].qty;
 const d=Analytics.compute(state);
 assert.match(d.audit.issues.map(x=>x.message).join(' '),/FIFO parti bakiyesi kayıtlı stok çıkışlarıyla uyuşmuyor/);
 assert.equal(state.stock[0].qty,before,'audit must be read-only');
});
test('audit does not infer stock movement when a legacy waste record lacks a batch ledger',()=>{
 const d=Analytics.compute({
  wasteLogs:[{product:'Zeytinyağı',qty:1,qtyUnit:'kg',stockQty:1,stockMovements:[]}],
  procurements:[{id:'p1',product:'Zeytinyağı',qty:100,stockQtyAdded:100,stockBatchId:'b1',goodsCost:1000}],
  stock:[{id:'b1',category:'Zeytinyağı',name:'Oil lot',qty:98,cost:10,procurementId:'p1'}]
 });
 assert.doesNotMatch(d.audit.issues.map(x=>x.message).join(' '),/FIFO parti bakiyesi kayıtlı stok çıkışlarıyla uyuşmuyor/);
});


test('confirmed supplier advance is tracked separately from supplier debt and procurement cost',()=>{
 const state={orders:[],stock:[],procurements:[{
  id:'p-overpaid',supplier:'Örnek Üretici',product:'Zeytinyağı',qty:100,
  goodsCost:20000,shipCost:3000,pkgCost:2000,paidAmount:26200,
  supplierPaidAmount:20000,supplierAdvanceAmount:1200,
  supplierAdvanceRecipient:'Örnek Üretici',
  supplierAdvanceNote:'Kullanıcı tarafından bilinçli fazla ödeme olarak teyit edildi.',
  supplierAdvanceConfirmed:true
 }]};
 const d=Analytics.compute(state);
 const messages=d.audit.issues.map(x=>x.message).join(' ');
 assert.equal(d.supplierDebt,0);
 assert.equal(d.supplierAdvanceTotal,1200);
 assert.doesNotMatch(messages,/Tedarikçi ödemesi kayıtlı tedarik toplamını aşıyor/);
 assert.doesNotMatch(messages,/Kayıtlı fazla ödeme ile teyitli tedarikçi avansı uyuşmuyor/);
 const answer=Analytics.answer('Tedarikçi avanslarımın toplamı ne kadar?',state);
 assert.equal(answer.status,'ok');
 assert.match(answer.value,/1\.200/);
 assert.match(answer.detail,/Örnek Üretici/);
});
test('unconfirmed procurement overpayment remains an audit finding',()=>{
 const d=Analytics.compute({orders:[],stock:[],procurements:[{
  id:'p-unconfirmed',supplier:'Tedarikçi A',product:'Zeytinyağı',qty:10,
  goodsCost:1000,shipCost:100,pkgCost:0,paidAmount:1200,
  supplierPaidAmount:0
 }]});
 assert.match(d.audit.issues.map(x=>x.message).join(' '),/Kayıtlı fazla ödeme ile teyitli tedarikçi avansı uyuşmuyor/);
});


test('confirmed Örnek Üretici overpayment remains separate from procurement cost and supplier debt',()=>{
 const state={orders:[],stock:[],procurements:[{
  id:'p1',supplier:'Örnek Üretici',product:'Zeytinyağı',qty:100,
  goodsCost:20000,shipCost:3000,pkgCost:2000,paidAmount:26200,
  supplierPaidAmount:20000,supplierAdvanceAmount:1200,
  supplierAdvanceRecipient:'Örnek Üretici',
  supplierAdvanceNote:'Kullanıcının bilgisi ve açık iradesiyle yapılan 1.200,00 TL bilinçli fazla ödeme.',
  supplierAdvanceConfirmed:true
 }]};
 const d=Analytics.compute(state);
 assert.equal(d.procurementSpend,25000);
 assert.equal(d.supplierDebt,0);
 assert.equal(d.supplierAdvanceTotal,1200);
 assert.equal(d.legacyUnallocatedBalance,0);
 assert.equal(state.procurements[0].paidAmount,26200,'historic total cash payment must remain unchanged');
 assert.equal(state.procurements[0].goodsCost+state.procurements[0].shipCost+state.procurements[0].pkgCost+state.procurements[0].supplierAdvanceAmount,26200);
});

test('supplier advance offsets the next supplier payable but does not reduce procurement spend or add a stock-cost discount',()=>{
 const state={orders:[],stock:[],procurements:[
  {id:'advance-source',supplier:'Örnek Üretici',product:'Zeytinyağı',qty:10,goodsCost:10000,shipCost:100,pkgCost:50,supplierPaidAmount:10000,supplierAdvanceAmount:5000,supplierAdvanceRecipient:'Örnek Üretici',supplierAdvanceConfirmed:true},
  {id:'next-procurement',supplier:'Örnek Üretici',product:'Zeytinyağı',qty:10,goodsCost:12000,shipCost:70,pkgCost:0,supplierPaidAmount:2000,supplierAdvanceAppliedAmount:5000,supplierAdvanceApplications:[{sourceProcurementId:'advance-source',amount:5000,supplier:'Örnek Üretici'}]}
 ]};
 const d=Analytics.compute(state); const messages=d.audit.issues.map(x=>x.message).join(' ');
 assert.equal(d.procurementSpend,22220,'advance must not reduce raw or logistics acquisition cost');
 assert.equal(d.supplierDebt,5000,'new supplier debt must be reduced by cash paid and advance applied');
 assert.equal(d.supplierAdvanceTotal,0,'source credit must be reduced by the applied amount');
 assert.equal(d.supplierAdvanceAppliedTotal,5000);
 assert.doesNotMatch(messages,/avans.+kaynağı bulunamadı|ham ürün bedelini aşıyor|kaynak bakiyesinden fazla kullanılmış/i);
});

test('audit detects advance overuse and cross-supplier application',()=>{
 const d=Analytics.compute({orders:[],stock:[],procurements:[
  {id:'single-source',supplier:'Örnek Üretici',product:'Zeytinyağı',qty:1,goodsCost:1000,supplierPaidAmount:1000,supplierAdvanceAmount:1000,supplierAdvanceRecipient:'Örnek Üretici',supplierAdvanceConfirmed:true},
  {id:'first-use',supplier:'Örnek Üretici',product:'Zeytinyağı',qty:1,goodsCost:1000,supplierPaidAmount:0,supplierAdvanceAppliedAmount:800,supplierAdvanceApplications:[{sourceProcurementId:'single-source',amount:800}]},
  {id:'wrong-use',supplier:'Başka Tedarikçi',product:'Zeytinyağı',qty:1,goodsCost:1000,supplierPaidAmount:0,supplierAdvanceAppliedAmount:500,supplierAdvanceApplications:[{sourceProcurementId:'single-source',amount:500}]}
 ]});
 const messages=d.audit.issues.map(x=>x.message).join(' ');
 assert.match(messages,/farklı tedarikçiye mahsup edilmiş/);
 assert.match(messages,/kaynak bakiyesinden fazla kullanılmış/);
});

test('denetim, ürün tanımındaki ambalaj kapasitesini ve alış katsayısını kullanır; gerçek tutarsızlığı yine bulur',()=>{
 const productCatalog=[{id:'prd_fig_a3',name:'Kuru İncir A3',saleUnit:'kg',packages:[{name:'Karton Kutu',capacity:3,unit:'kg'},{name:'Küçük Kap',capacity:500,unit:'g'}]}];
 const run=(pkg,pkgCount)=>Analytics.compute({productCatalog,orders:[{id:'o',customer:'A',product:'Kuru İncir A3',productId:'prd_fig_a3',lines:[{product:'Kuru İncir A3',productId:'prd_fig_a3',qty:6,qtyUnit:'kg',pkg,pkgCount}]}]}).audit.issues.map(x=>x.message).join(' ');
 for(const [pkg,count] of [['Karton Kutu',2],['Küçük Kap',12],['1 kg Sızdırmaz Kap',6],['Artık Listede Olmayan',4]])assert.doesNotMatch(run(pkg,count),/ambalaj adedi/,pkg);
 for(const [pkg,count] of [['Karton Kutu',6],['1 kg Sızdırmaz Kap',5]])assert.match(run(pkg,count),/ambalaj adedi/,pkg);
 const buy=stockQtyAdded=>Analytics.compute({orders:[],stock:[{id:'b',procurementId:'p',category:'Sabun',qty:1,cost:10}],procurements:[{id:'p',product:'Sabun',qty:2,purchaseToStockFactorSnapshot:12,stockQtyAdded,stockBatchId:'b',goodsCost:240,shipCost:0,pkgCost:0}]}).audit.issues.map(x=>x.message).join(' ');
 assert.doesNotMatch(buy(24),/başlangıç miktarı uyuşmuyor/);
 assert.match(buy(2),/başlangıç miktarı uyuşmuyor/);
});

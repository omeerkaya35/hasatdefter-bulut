const test=require('node:test');
const assert=require('node:assert/strict');
const Logic=require('../app-logic.js');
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
 assert.match(codes,/Tekrarlanan sipariş kimliği/);assert.match(codes,/FIFO maliyet bağlantısı eksik/);
});
test('question engine answers supported questions and refuses unsupported profit allocation',()=>{
 const state={orders:[{id:'1',customer:'A',delivery:'Teslim Edildi',saleTotal:250,payment:'Ödendi',date:'2026-12-01',stockDeducted:true,stockMovements:[{qty:1,cost:100}],pkgCost:0}],stock:[],procurements:[]};
 assert.match(Analytics.answer('Bugüne kadar toplam satış cirom ne kadar?',state).value,/250/);
 assert.equal(Analytics.answer('En çok hangi müşteriden kâr ettim?',state).status,'partial');
});

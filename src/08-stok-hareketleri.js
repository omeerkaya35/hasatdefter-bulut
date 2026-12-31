    // FIFO stok hareketleri ve parti ayrıntısı.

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
    function stockWorth() {
      return {
        products: state.stock.reduce((acc, item) => acc + item.qty * item.cost, 0),
        packages: Object.keys(state.pkgCosts || {}).reduce((a, k) => a + (Number(state.pkgCosts[k]) || 0) * (Number((state.pkgStock || {})[k]) || 0), 0)
      };
    }
    function renderStockPanel(alerts) {
      const lowProducts = new Set(alerts.products.map(row => row.key)), rawStockVal = stockWorth().products;
      const alertProdEl = document.getElementById('alertProductMin');
      if (alertProdEl) alertProdEl.value = String(Number(state.minStockThreshold) || 0);
      const stockSummary=document.getElementById('stockSummaryGrid');
      if(stockSummary){const lotCount=(state.stock||[]).filter(item=>Number(item.qty)>0.0005).length,stockQty=(state.stock||[]).reduce((sum,item)=>sum+(Number(item.qty)||0),0);stockSummary.innerHTML=[['Stoktaki parti',String(lotCount)],['Toplam stok',stockQty.toLocaleString('tr-TR',{maximumFractionDigits:2})+' kg'],['Ürün stok değeri',fmtTRY(rawStockVal)]].map(([label,value])=>'<div class="rounded-xl border border-[#e7e9e1] bg-[#fbfcf9] p-3"><p class="text-xs text-[#758071]">'+label+'</p><p class="mt-1 text-base font-semibold text-[#26382b]">'+value+'</p></div>').join('');}
      const productStockSummary=document.getElementById('productStockSummaryGrid');
      if(productStockSummary){
        const groups=new Map();
        (state.stock||[]).forEach(batch=>{
          const product=String(batch.category||batch.name||'Belirtilmemiş');
          const row=groups.get(product)||{qty:0,value:0,lots:0};
          const qty=Number(batch.qty)||0,cost=Number(batch.cost)||0;
          row.qty+=qty;row.value+=qty*cost;row.lots+=1;groups.set(product,row);
        });
        const rows=[...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0],'tr'));
        productStockSummary.innerHTML=rows.length
          ? '<div class="overflow-x-auto rounded-xl border border-[#e7e9e1] bg-white"><div class="px-3.5 py-2.5 border-b border-[#edf0ea] text-xs font-semibold text-[#4b5b4d]">Ürün bazında toplam stok</div><table class="w-full text-sm"><thead class="bg-[#f8faf7] text-xs text-[#69766d]"><tr><th class="px-3 py-2 text-left">Ürün</th><th class="px-3 py-2 text-right">Parti</th><th class="px-3 py-2 text-right">Toplam stok</th><th class="px-3 py-2 text-right">Ort. maliyet / kg</th><th class="px-3 py-2 text-right">Stok değeri</th></tr></thead><tbody class="stock-products divide-y divide-[#edf0ea]">'+rows.map(([product,row])=>'<tr><td class="px-3 py-2.5 font-medium">'+escapeHtml(product)+'</td><td class="px-3 py-2.5 text-right">'+row.lots+'</td><td class="px-3 py-2.5 text-right font-semibold">'+row.qty.toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+' kg</td><td class="px-3 py-2.5 text-right">'+fmtTRY(row.qty>0?row.value/row.qty:0)+'</td><td class="px-3 py-2.5 text-right">'+fmtTRY(row.value)+'</td></tr>').join('')+'</tbody></table></div>'
          : '<div class="rounded-xl border border-dashed border-[#dfe5dc] p-3 text-xs text-[#758071]">Henüz ürün stoğu bulunmuyor.</div>';
      }

      const tbody = document.getElementById('stockTableBody');
      const inStock = state.stock.filter(item => Number(item.qty) > 0.0005), finished = state.stock.filter(item => !(Number(item.qty) > 0.0005));
      document.getElementById('stockFinished').classList.toggle('hidden', !finished.length);
      document.getElementById('stockFinishedCount').textContent = finished.length + ' parti';
      document.getElementById('stockFinishedList').innerHTML = finished.map(item => `<li data-stock-batch="${escapeHtml(item.id)}" tabindex="0" role="button"><span>${escapeHtml(fmtDate(item.name))}<small>${escapeHtml(item.category)}</small></span><span>${fmtTRY(item.cost)} / ${escapeHtml(item.unit || 'kg')}</span></li>`).join('');
      tbody.innerHTML = inStock.map(item => {
        const isLow = lowProducts.has(String(item.productId || item.category));
        return `
          <tr data-stock-batch="${escapeHtml(item.id)}" tabindex="0" role="button" class="cursor-pointer hover:bg-[#f7f8f4]">
            <td class="py-3 pr-4 font-medium">${escapeHtml(fmtDate(item.name))}</td>
            <td class="py-3 px-3 text-[#60675e]">${escapeHtml(item.category)}</td>
            <td class="py-3 px-3 text-right ${isLow ? 'text-amberwarm-700 font-semibold' : ''}">${fmtNum(item.qty)} ${escapeHtml(item.unit || 'kg')}</td>
            <td class="py-3 px-3 text-right">${fmtTRY(item.cost)}</td>
            <td class="py-3 pl-3 text-right font-medium">${fmtTRY(item.qty * item.cost)}</td>
          </tr>
        `;
      }).join('') || '<tr><td colspan="5" class="py-4 text-xs text-[#60675e]">Stokta ürün yok.</td></tr>';
    }

    function getStockCategory(product) { return HasatLogic.getStockCategory(product); }
    function getStockMatches(product) { return HasatLedger.getStockMatches(state, product); }
    function calcOrderPkgCost(product, qty, pkgLabel) { return HasatLedger.calcOrderPkgCost(state, product, qty, pkgLabel); }
    function orderLineStockQty(line) { return HasatLedger.orderLineStockQty(state, line); }
    function applyFifoStockDelta(product, qty, sign, movementLog) { return HasatLedger.applyFifoStockDelta(state, product, qty, sign, movementLog); }
    function restoreOrderStockMovements(movements) { return HasatLedger.restoreOrderStockMovements(state, movements); }

    function applyOrderStockDelta(order, sign) {
      const result = HasatLedger.applyOrderStockDelta(state, order, sign);
      if (result.message) showToast(result.message);
      return result.ok;
    }

    document.getElementById('alertProductMin').addEventListener('change', e => {
      state.minStockThreshold = Math.max(0, parseFloat(e.target.value) || 0);
      saveState();
      renderAll();
    });
    function findProcurementStockBatch(record) {
      if (!record || !record.id) return null;
      const ownerMatches = (state.stock || []).filter(item =>
        item && String(item.procurementId || '') === String(record.id));
      const explicitMatch = record.stockBatchId
        ? (state.stock || []).find(item => item && String(item.id) === String(record.stockBatchId))
        : null;
      if (ownerMatches.length > 1 ||
          (ownerMatches.length === 1 && explicitMatch && ownerMatches[0].id !== explicitMatch.id) ||
          (ownerMatches.length === 0 && explicitMatch && explicitMatch.procurementId &&
            String(explicitMatch.procurementId) !== String(record.id))) return null;
      return ownerMatches[0] || explicitMatch || null;
    }

    function getBatchMovementQuantity(records, batchId, field = 'stockMovements') {
      if (!batchId) return 0;
      return (Array.isArray(records) ? records : []).reduce((total, record) => {
        const movements = Array.isArray(record && record[field]) ? record[field] : [];
        return total + movements.reduce((sum, movement) =>
          String(movement && movement.stockId || '') === String(batchId)
            ? sum + Math.max(0, Number(movement && movement.qty) || 0) : sum, 0);
      }, 0);
    }

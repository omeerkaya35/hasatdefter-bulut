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

    const PKG_OPTIONS = {
      'Zeytinyağı': ['750 ml Cam Şişe', '1L Cam Şişe', '1L PET Şişe', '3L PET Şişe', '3L Teneke', '5L PET Şişe', '5L Teneke', '80L İade Bidon', 'Ambalajsız'],
      'Kuru İncir Duble Premium': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet'],
      'Kuru İncir A3': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet']
    };

    function getOilPkgCapacity(pkgLabel) { return HasatLogic.getOilPkgCapacity(pkgLabel); }

    function getFigPkgCapacity(pkgLabel) { return HasatLogic.getFigPkgCapacity(pkgLabel); }

    function getStockCategory(product) { return HasatLogic.getStockCategory(product); }

    function getStockMatches(product) {
      return HasatLogic.stockMatches(state.stock, productStockReference(product));
    }

    function calcOrderPkgCost(product, qty, pkgLabel) {
      const costs = state.pkgCosts || DEFAULT_STATE.pkgCosts;
      const n = Math.max(0, Number(qty) || 0);
      const packages = productPackageDefinitions(product);
      const package = packages.find(item => item.name === pkgLabel);
      const packageKey = package && package.isPackaging !== false ? package.name : null;
      const count = packageKey ? HasatProductCatalog.packageCount(package, n) : 0;
      const configuredCost = packageKey && Object.prototype.hasOwnProperty.call(costs, packageKey)
        ? Number(costs[packageKey]) : Number(package && package.cost) || 0;
      const unitCost = Number.isFinite(configuredCost) && configuredCost >= 0 ? configuredCost : 0;
      const totalPkg = packageKey && !(package.returnable || HasatLogic.isReturnableContainer(package.name))
        ? Number((count * unitCost).toFixed(2)) : 0;
      return { bags: count, totalPkg, packageKey, count, returnable: !!(package && (package.returnable || HasatLogic.isReturnableContainer(package.name))) };
    }

    function orderLinePhysicalQty(line) { return HasatLogic.orderLinePhysicalQty(line); }

    // Oil orders are entered in litres, while inventory and procurement are kept in kg.
    function orderLineStockQty(line) {
      const product = productCatalogEntry(line && (line.productId || line.product), { includeArchived: true });
      if (!product) return HasatLogic.orderLineStockQty(line, state.oilKgPerLiter);
      const quantity = Math.max(0, Number(line && line.qty) || 0);
      const unit = String(line && line.qtyUnit || product.saleUnit);
      if (product.id === 'prd_oil' && unit !== 'L' && !line.saleToStockFactorSnapshot) {
        return HasatLogic.orderLineStockQty(line, state.oilKgPerLiter);
      }
      const factor = Number(line && line.saleToStockFactorSnapshot) ||
        (product.id === 'prd_oil' ? Number(state.oilKgPerLiter) : Number(product.saleToStockFactor)) || 1;
      return Number((quantity * factor).toFixed(6));
    }

    function applyFifoStockDelta(product, qty, sign, movementLog) {
      return HasatLogic.applyFifoStockDelta(state.stock, productStockReference(product), qty, sign, movementLog);
    }

    function restoreOrderStockMovements(movements) {
      const rows = Array.isArray(movements) ? movements : [];
      // Validate the complete ledger before changing any batch. Never invent a new
      // identity for a movement that cannot be traced to its original stock row.
      if (!rows.length || rows.some(movement =>
        !movement || !String(movement.stockId || '').trim() ||
        !(Number(movement.qty) > 0) || !Number.isFinite(Number(movement.qty)) ||
        !String(movement.category || '').trim()
      )) return false;
      for (const movement of rows) {
        const batch = state.stock.find(item => item.id === movement.stockId);
        if (!batch) continue;
        const batchCategory = String(batch.category || '').trim();
        const movementProduct = String(movement.product || movement.category || '').trim();
        const stableIdMatches = movement.productId && batch.productId
          ? String(movement.productId) === String(batch.productId) : false;
        if (movement.productId && batch.productId && !stableIdMatches) return false;
        const categoryMatches = stableIdMatches || (batchCategory && movementProduct && (
          batchCategory === movementProduct ||
          HasatLogic.stockMatches([batch], productStockReference(movement.productId || movementProduct)).length > 0 ||
          HasatLogic.stockMatches([{
            productId: movement.productId || null,
            category: movementProduct,
            name: movement.batchName || movement.name || movementProduct
          }], productStockReference(batch.productId || batchCategory)).length > 0
        ));
        if (!categoryMatches) return false;
        // A movement with a recorded procurement identity must still point to
        // that exact source batch owner. Missing/changed ownership is not inferred.
        if (movement.procurementId &&
            String(batch.procurementId || '') !== String(movement.procurementId)) return false;
      }
      for (const movement of rows) {
        let batch = state.stock.find(item => item.id === movement.stockId);
        if (!batch) {
          batch = {
            id: movement.stockId,
            productId: movement.productId || null,
            name: movement.batchName || movement.name || movement.category,
            category: movement.product || movement.category,
            qty: 0,
            cost: Number(movement.cost) || 0,
            procurementId: movement.procurementId || null,
            batchCode: movement.batchCode || null,
            batchName: movement.batchName || movement.name || null,
            procurementDate: movement.procurementDate || null,
            supplier: movement.supplier || null
          };
          state.stock.push(batch);
        }
        batch.qty = Number(((Number(batch.qty) || 0) + Number(movement.qty)).toFixed(3));
      }
      return true;
    }

    function applyOrderStockDelta(order, sign) {
      if (!order || (sign !== 1 && sign !== -1)) return false;
      // Make repeated delivery/edit/delete callbacks idempotent.
      if (sign > 0 && order.stockDeducted !== true) return true;
      if (sign < 0 && order.stockDeducted === true) return true;

      const previousStock = structuredClone(state.stock || []);
      const previousPkgStock = structuredClone(state.pkgStock || {});
      const previousReturnableAssets = structuredClone(state.returnableContainerAssets || []);
      const previousMovements = Array.isArray(order.stockMovements)
        ? structuredClone(order.stockMovements) : null;
      const previousDeducted = order.stockDeducted;
      const rollback = () => {
        state.stock = previousStock;
        state.pkgStock = previousPkgStock;
        state.returnableContainerAssets = previousReturnableAssets;
        order.stockDeducted = previousDeducted;
        if (previousMovements) order.stockMovements = previousMovements;
        else delete order.stockMovements;
      };

      try {
        if (sign > 0 && hasOutstandingReturnableContainersForOrder(order)) {
          showToast('Bu siparişin iade bidonu hâlâ müşteride. Önce fiziksel bidon iadesini kaydedin; ardından sipariş düzenlenebilir veya geri alınabilir.');
          rollback();
          return false;
        }
        const lines = orderLinesOf(order);
        const stockNeeds = new Map();
        const stockLabels = new Map();
        const packageNeeds = new Map();
        for (const line of lines) {
          const product = line.product || order.product;
          const definition = productCatalogEntry(line.productId || product, { includeArchived: true });
          const productKey = definition ? definition.id : getStockCategory(product);
          const stockQty = orderLineStockQty(line);
          stockNeeds.set(productKey, (stockNeeds.get(productKey) || 0) + stockQty);
          stockLabels.set(productKey, definition ? definition.name : product);
          const packageLabel = String(line.pkg || '');
          const pkg = calcOrderPkgCost(product, line.qty, packageLabel);
          const packageDefinition = productPackageDefinition(
            line.productId || product, packageLabel, { includeInactive: true }
          );
          const isReturnable = line.packageReturnableSnapshot === true ||
            !!(packageDefinition && packageDefinition.returnable) ||
            HasatLogic.isReturnableContainer(packageLabel);
          const isPackaging = line.packageIsPackagingSnapshot === undefined
            ? !!packageLabel && packageLabel !== 'Ambalajsız' &&
              !(packageDefinition && packageDefinition.isPackaging === false)
            : line.packageIsPackagingSnapshot === true;
          const hasPackageCountSnapshot = line.pkgCount !== null && line.pkgCount !== undefined &&
            line.pkgCount !== '' && Number.isFinite(Number(line.pkgCount)) && Number(line.pkgCount) >= 0;
          const packageCount = hasPackageCountSnapshot
            ? Number(line.pkgCount)
            : (pkg.count || (packageDefinition
              ? HasatProductCatalog.packageCount(
                packageDefinition, Number(line.qty) || 0,
                line.saleUnitSnapshot || line.qtyUnit || packageDefinition.saleUnit
              ) : 0));
          if (packageLabel && packageCount > 0 && isPackaging && !isReturnable) {
            packageNeeds.set(packageLabel, (packageNeeds.get(packageLabel) || 0) + packageCount);
          }
        }

        if (sign > 0 && Array.isArray(order.stockMovements) && order.stockMovements.length) {
          const restoredByProduct = new Map();
          for (const movement of order.stockMovements) {
            const movementQty = Number(movement && movement.qty);
            if (!Number.isFinite(movementQty) || movementQty <= 0) {
              showToast('Siparişin stok hareketi miktarı geçersiz. Stok güvenliği için geri alma durduruldu.');
              rollback();
              return false;
            }
            const batch = state.stock.find(item => item.id === movement.stockId);
            const source = batch || {
              productId: movement.productId || null,
              category: movement.category || movement.product,
              name: movement.batchName || movement.name || movement.category || movement.product
            };
            const movementProductId = String(movement.productId || source.productId || '').trim();
            const explicitProduct = String(movement.product || movement.category || '').trim();
            const candidates = [...stockNeeds.keys()].filter(productKey => {
              if (movementProductId && movementProductId !== productKey) return false;
              if (!movementProductId && explicitProduct) {
                const explicitDefinition = productCatalogEntry(explicitProduct, { includeArchived: true });
                if (explicitDefinition ? explicitDefinition.id !== productKey : explicitProduct !== productKey) return false;
              }
              return HasatLogic.stockMatches([source], productStockReference(productKey)).length > 0;
            });
            if (candidates.length !== 1) {
              showToast('Siparişin stok hareketi ürün kalemleriyle kesin eşleşmiyor. Stok güvenliği için geri alma durduruldu.');
              rollback();
              return false;
            }
            const product = candidates[0];
            restoredByProduct.set(product, (restoredByProduct.get(product) || 0) + movementQty);
          }
          const quantityMatches = [...stockNeeds.entries()].every(([product, required]) =>
            Math.abs((restoredByProduct.get(product) || 0) - required) <= 0.001) &&
            [...restoredByProduct.keys()].every(product => stockNeeds.has(product));
          if (!quantityMatches) {
            showToast('Siparişin stok hareketi miktarları sipariş kalemleriyle uyuşmuyor. Stok güvenliği için geri alma durduruldu.');
            rollback();
            return false;
          }
        }

        if (sign < 0) {
          for (const [productKey, required] of stockNeeds) {
            const available = getStockMatches(productKey).reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
            if (available + 0.000001 < required) {
              const category = stockLabels.get(productKey) || productKey;
              showToast(category + ' stoğu yetersiz (' + fmtNum(available) + ' stok birimi / ' + fmtNum(required) + ' stok birimi). Teslim kaydedilmedi.');
              rollback();
              return false;
            }
          }
          for (const [key, required] of packageNeeds) {
            const available = Number((state.pkgStock || {})[key]) || 0;
            if (available < required) {
              showToast(`${key} ambalaj stoğu yetersiz (${available} / ${required}). Teslim kaydedilmedi.`);
              rollback();
              return false;
            }
          }
        }

        if (sign > 0 && Array.isArray(order.stockMovements) && order.stockMovements.length) {
          if (!restoreOrderStockMovements(order.stockMovements)) {
            showToast('Siparişin parti bilgileri doğrulanamadı. Stok güvenliği için işlem durduruldu.');
            rollback();
            return false;
          }
        } else {
          const movements = [];
          for (const line of lines) {
            const product = line.product || order.product;
            const definition = productCatalogEntry(line.productId || product, { includeArchived: true });
            const productKey = definition ? definition.id : product;
            const stockQty = orderLineStockQty(line);
            if (stockQty > 0 && !applyFifoStockDelta(productKey, stockQty, sign, sign < 0 ? movements : undefined)) {
              showToast((definition ? definition.name : product) + ' stok hareketi uygulanamadı.');
              rollback();
              return false;
            }
          }
          if (sign < 0) order.stockMovements = movements;
        }

        for (const [key, required] of packageNeeds) {
          state.pkgStock = state.pkgStock || structuredClone(DEFAULT_STATE.pkgStock);
          state.pkgStock[key] = Math.max(0, (Number(state.pkgStock[key]) || 0) + sign * required);
        }
        if (sign < 0 && !assignReturnableContainersForOrder(order)) {
          rollback();
          return false;
        }
        order.stockDeducted = sign < 0;
        if (sign > 0) delete order.stockMovements;
        return true;
      } catch (error) {
        rollback();
        console.error('Sipariş stok hareketi geri alındı:', error);
        return false;
      }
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

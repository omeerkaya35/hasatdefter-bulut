    function renderCustomerSelect(selectedName) {
      const sel = document.getElementById('orderCustomer');
      if (!sel) return;
      const list = Array.isArray(state.customers) ? state.customers : [];
      sel.innerHTML = '<option value="">Müşteri seçin…</option>' + (list.length
        ? list.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}${c.note ? ' (' + escapeHtml(c.note) + ')' : ''}</option>`).join('')
        : '<option value="" disabled>Henüz müşteri yok — önce “+ Yeni” ile ekleyin</option>');
      sel.value = selectedName && list.some(c => c.name === selectedName) ? selectedName : '';
      renderOrderRepeat();
    }

    // Seçili müşterinin son siparişi. Parçalı teslimat tek sipariş sayılır, aynı kalemler birleşir.
    function lastOrderLines(customer) {
      const key = HasatLogic.customerKey(customer), dateOf = o => String(o.orderDate || o.createdAt || '').slice(0, 10);
      const last = key ? (state.orders || []).filter(o => o && HasatLogic.customerKey(o.customer) === key).reduce((best, o) => !best || dateOf(o) > dateOf(best) ? o : best, null) : null;
      if (!last) return null;
      const lines = new Map();
      orderParts(last).forEach(part => orderLinesOf(part).forEach(line => {
        const product = line.product || part.product, id = [line.productId || product, line.pkg || '', line.unitPrice].join('|');
        const row = lines.get(id) || { product, productId: line.productId, pkg: line.pkg || '', unitPrice: Number(line.unitPrice), qty: 0 };
        row.qty = Number((row.qty + (Number(line.qty) || 0)).toFixed(3));
        lines.set(id, row);
      }));
      return { date: dateOf(last), lines: [...lines.values()].filter(line => line.qty > 0) };
    }
    function renderOrderRepeat() {
      const last = editingOrderId ? null : lastOrderLines(document.getElementById('orderCustomer').value);
      document.getElementById('orderRepeat').classList.toggle('hidden', !last || !last.lines.length);
      if (last) document.getElementById('orderRepeatText').textContent = 'Son sipariş ' + fmtDate(last.date) + ': ' + last.lines.map(line => line.product + ' ' + fmtNum(line.qty, 3) + ' ' + productSaleUnit(line.product) + (line.pkg ? ' (' + line.pkg + ')' : '')).join(' + ');
    }
    function repeatLastOrder() {
      const last = lastOrderLines(document.getElementById('orderCustomer').value);
      if (!last || editingOrderId) return;
      const next = [];
      let changed = false;
      for (const line of last.lines) {
        const definition = productCatalogEntry(line.productId || line.product);
        if (!definition || definition.active === false) { changed = true; continue; }
        const names = productPackageNames(definition.name), pkg = names.includes(line.pkg) ? line.pkg : (names[0] || '');
        if (pkg !== line.pkg) changed = true;
        const listUnit = getOrderListUnitPrice(definition.name, pkg, line.qty), unitPrice = pkg === line.pkg && Number.isFinite(line.unitPrice) ? line.unitPrice : listUnit;
        next.push({ product: definition.name, productId: definition.id, qty: line.qty, qtyUnit: definition.saleUnit, pkg, unitPrice, listUnitPriceSnapshot: listUnit,
          discountPct: listUnit > 0 ? Math.max(0, Math.min(100, (listUnit - unitPrice) / listUnit * 100)) : 0, pkgCostSnapshot: calcOrderPkgCost(definition.name, line.qty, pkg).totalPkg });
      }
      if (!next.length) { showToast('Son siparişteki ürünler artık katalogda yok.'); return; }
      draftOrderLines = next;
      renderDraftOrderLines();
      updateDraftOrderTotals();
      showToast(changed ? 'Son sipariş dolduruldu; değişen ürün veya ambalajı kontrol edin.' : 'Son sipariş, o günkü fiyatlarla dolduruldu. Fiyatı kontrol edin.');
    }
    function renderOrderExtras() {
      const value = id => document.getElementById(id).value, shipping = Number(value('orderShipping')) || 0;
      document.getElementById('orderExtrasSummary').textContent = ['Sipariş ' + fmtDate(value('orderDate') || HasatLogic.toLocalDateKey(new Date())),
        value('orderDeliveryDate') ? 'teslim ' + fmtDate(value('orderDeliveryDate')) : '', shipping > 0 ? 'kargo ' + fmtTRY(shipping) : '', value('orderNote') ? 'not var' : ''].filter(Boolean).join(' · ');
    }

    function computeOrderNetProfit(order) {
      const lines = orderLinesOf(order);
      let productCost = 0;
      let calculatedPkgCost = 0;
      let listTotal = 0;
      const hasFifoCostRecord = order.stockDeducted && Array.isArray(order.stockMovements) && order.stockMovements.length > 0;
      // Delivered orders must use their own reconciled FIFO movements. Never
      // substitute today's remaining-stock average for a historical sale.
      if (order.delivery === 'Teslim Edildi' &&
          (!HasatLogic.calculateSalesFinancials([order]).costDataComplete)) {
        const saleTotal = Number(order.saleTotal) || 0;
        const linesTotal = lines.reduce((sum, line) => sum +
          Math.max(0, Number(line.qty) || 0) * Math.max(0, Number(line.listUnitPriceSnapshot) || Number(line.unitPrice) || 0), 0);
        const discountPct = linesTotal > 0 ? Math.max(0, ((linesTotal - saleTotal) / linesTotal) * 100) : 0;
        return { net: null, pkgCost: Number(order.pkgCost) || 0,
          ship: Number(order.shippingCost) || 0, discountPct };
      }
      if (hasFifoCostRecord) {
        productCost = order.stockMovements.reduce((sum, movement) => sum + (Number(movement.qty) || 0) * (Number(movement.cost) || 0), 0);
      }
      for (const line of lines) {
        const product = line.product || order.product;
        const qty = Math.max(0, Number(line.qty) || 0);
        if (!hasFifoCostRecord) {
          const matches = getStockMatches(product);
          const stockQty = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
          const stockValue = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.cost) || 0), 0);
          const stockCost = stockQty > 0 ? stockValue / stockQty : 0;
          const physicalQty = orderLinePhysicalQty(line);
          const kgFactor = product === 'Zeytinyağı' ? (Number(state.oilKgPerLiter) || DEFAULT_OIL_KG_PER_LITRE) : 1;
          productCost += physicalQty * stockCost * kgFactor;
        }
        calculatedPkgCost += calcOrderPkgCost(product, qty, line.pkg).totalPkg;
        const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(product, line.pkg, qty) || Number(line.unitPrice) || 0;
        listTotal += qty * listUnit;
      }
      const pkgCost = typeof order.pkgCost === 'number' ? order.pkgCost : calculatedPkgCost;
      const saleTotal = Number(order.saleTotal) || 0;
      const discountPct = listTotal > 0 ? Math.max(0, ((listTotal - saleTotal) / listTotal) * 100) : 0;
      const ship = Number(order.shippingCost) || 0;
      const net = saleTotal - productCost - pkgCost - ship;
      return { net, pkgCost, ship, discountPct };
    }

    function getOrderCollected(order) { return HasatLogic.getOrderCollected(order); }

    function getOrderProductMetrics(order, productName) {
      const lines = orderLinesOf(order).filter(line => (line.product || order.product) === productName);
      if (!lines.length) return { revenue: 0, net: 0, discountPct: 0 };
      const allLines = orderLinesOf(order);
      const grossOf = line => Math.max(0, Number(line.qty) || 0) * Math.max(0, Number(line.unitPrice) || 0);
      const allGross = allLines.reduce((sum, line) => sum + grossOf(line), 0);
      const selectedGross = lines.reduce((sum, line) => sum + grossOf(line), 0);
      const orderRevenue = Math.max(0, Number(order.saleTotal) || 0);
      const revenue = allLines.length === 1 ? orderRevenue : (allGross > 0 ? orderRevenue * selectedGross / allGross : 0);
      const selectedQty = lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
      const factor = Number(state.oilKgPerLiter) || DEFAULT_OIL_KG_PER_LITRE;
      const expectedStockQty = lines.reduce((sum, line) => sum + orderLineStockQty(line), 0);
      const movements = Array.isArray(order.stockMovements) ? order.stockMovements : [];
      const matchingMovements = movements.filter(m => {
        const batch = state.stock.find(item => item.id === m.stockId);
        const labels = [m.product, m.name, m.category, batch && batch.name, batch && batch.category]
          .filter(Boolean).map(value => String(value).trim());
        return labels.some(value => value === productName || value.startsWith(productName + ' ('));
      });
      const movedQty = matchingMovements.reduce((sum, m) => sum + Math.max(0, Number(m.qty) || 0), 0);
      const hasProductCostException = (Array.isArray(order.costExceptions) ? order.costExceptions : [])
        .some(issue => !issue.product || issue.product === productName);
      const fifoQtyReconciles = Math.abs(movedQty - expectedStockQty) < 0.001;
      const fifoCostComplete = order.stockDeducted === true && expectedStockQty > 0 &&
        matchingMovements.length > 0 && !hasProductCostException &&
        (order.delivery !== 'Teslim Edildi' || fifoQtyReconciles) &&
        matchingMovements.every(m => !m.missingCost && Number.isFinite(Number(m.cost)) && Number(m.cost) > 0);
      let productCost = 0;
      let productCostComplete = fifoCostComplete;
      if (fifoCostComplete) {
        productCost = matchingMovements.reduce((sum, m) =>
          sum + Math.max(0, Number(m.qty) || 0) * Math.max(0, Number(m.cost) || 0), 0);
      } else if (order.delivery !== 'Teslim Edildi') {
        const matches = getStockMatches(productName);
        const stockQty = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
        const stockValue = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.cost) || 0), 0);
        const unitCost = stockQty > 0 ? stockValue / stockQty : 0;
        productCost = lines.reduce((sum, line) => {
          const physical = orderLinePhysicalQty(line);
          const lineFactor = productName === 'Zeytinyağı' ? factor : 1;
          return sum + physical * unitCost * lineFactor;
        }, 0);
        productCostComplete = unitCost > 0;
      }
      const packageCost = lines.reduce((sum, line) => sum + calcOrderPkgCost(productName, Number(line.qty) || 0, line.pkg).totalPkg, 0);
      const shippingShare = orderRevenue > 0 ? (Number(order.shippingCost) || 0) * revenue / orderRevenue : 0;
      const listTotal = lines.reduce((sum, line) => sum + (Number(line.listUnitPriceSnapshot) || Number(line.unitPrice) || 0) * (Number(line.qty) || 0), 0);
      const discountPct = listTotal > 0 ? Math.max(0, (listTotal - revenue) / listTotal * 100) : 0;
      return { revenue, net: productCostComplete ? revenue - productCost - packageCost - shippingShare : null, discountPct, selectedQty, productCostComplete };
    }


    function renderAnalyticsSummary() {
      const oilKg = state.stock.filter(s => s.category === 'Zeytinyağı').reduce((a, s) => a + (Number(s.qty) || 0), 0);
      const factor = Number(state.oilKgPerLiter) || DEFAULT_OIL_KG_PER_LITRE;
      const oilLitres = factor > 0 ? oilKg / factor : oilKg;
      const banner = document.getElementById('oilConversionBanner');
      if (banner) {
        banner.textContent = `Zeytinyağı kalan stok: ${fmtNum(oilKg, 1)} kg ≈ ${fmtNum(oilLitres, 1)} L (çevrim: ${fmtNum(factor, 3)} kg/L)`;
      }

      const tbody = document.getElementById('analyticsTableBody');
      if (!tbody) return;
      // Katalogdaki etkin ürünler ile geçmişte satılmış (arşivlenmiş) ürünler birlikte listelenir.
      const prods = [...new Set([
        ...activeProductDefinitions().map(product => product.name),
        ...state.orders.flatMap(order => orderLinesOf(order).map(line => line.product || order.product))
      ].filter(Boolean))];
      tbody.innerHTML = prods.map(p => {
        const listP = Number((state.listPrices || {})[p]) || 0;
        const pOrders = inAnalysisPeriod(salesOrders()).filter(o => orderLinesOf(o).some(line => line.product === p));
        const metrics = pOrders.map(o => getOrderProductMetrics(o, p));
        const rev = metrics.reduce((sum, item) => sum + item.revenue, 0);
        const avgDisc = metrics.length
          ? metrics.reduce((sum, item) => sum + item.discountPct, 0) / metrics.length
          : 0;
        const incompleteProfit = metrics.some(item => item.net === null);
        const netSum = metrics.reduce((sum, item) => sum + (item.net === null ? 0 : item.net), 0);
        return `
          <tr>
            <td class="py-2 pr-2 font-medium">${escapeHtml(p)}</td>
            <td class="py-2 px-2 text-right">${fmtTRY(listP)}</td>
            <td class="py-2 px-2 text-right">${fmtTRY(rev)}</td>
            <td class="py-2 px-2 text-right">${metrics.length ? fmtPct(avgDisc) : '—'}</td>
            <td class="py-2 pl-2 text-right font-semibold ${incompleteProfit ? 'text-amber-700' : (netSum >= 0 ? 'text-olive-800' : 'text-red-700')}">${!metrics.length ? '—' : incompleteProfit ? 'Eksik maliyet' : fmtTRY(netSum)}</td>
          </tr>
        `;
      }).join('');
    }

    function filterOrdersByPeriod(orders) {
      const p = state.orderPeriod || 'all';
      if (p === 'all') return orders;
      const days = p === '7d' ? 7 : 30;
      const cutoff = Date.now() - days * 86400000;
      return orders.filter(o => {
        const date = o.orderDate
          ? new Date(`${o.orderDate}T12:00:00`)
          : new Date(o.createdAt || 0);
        return Number.isFinite(date.getTime()) && date.getTime() >= cutoff;
      });
    }

    let orderViewState={search:'',product:'',delivery:'',payment:'',minQuantity:'',maxQuantity:'',sort:'date',direction:'desc'},customerViewState={search:'',filter:'all',group:'all',sort:'revenue',direction:'desc'};
    function orderDateValue(o){return String(o.orderDate||o.date||(o.createdAt||'').slice(0,10)||'');}
    function orderQuantityValue(o,product=''){return orderLinesOf(o).filter(l=>!product||(l.product||o.product)===product).reduce((s,l)=>s+(Number(l.qty)||0),0);}
    function getVisibleOrders(){const q=orderViewState.search.trim().toLocaleLowerCase('tr');const rows=filterOrdersByPeriod(state.orders).filter(o=>{if(o.dealerSale)return false;const lines=orderLinesOf(o),s=[o.customer,o.note,...lines.map(l=>l.product)].join(' ').toLocaleLowerCase('tr');return(!q||s.includes(q))&&(!orderViewState.product||lines.some(l=>(l.product||o.product)===orderViewState.product))&&(!orderViewState.delivery||o.delivery===orderViewState.delivery)&&(!orderViewState.payment||o.payment===orderViewState.payment)&&(!orderViewState.product||((orderViewState.minQuantity===''||orderQuantityValue(o,orderViewState.product)>=Number(orderViewState.minQuantity))&&(orderViewState.maxQuantity===''||orderQuantityValue(o,orderViewState.product)<=Number(orderViewState.maxQuantity))));});const k=orderViewState.sort,d=orderViewState.direction==='asc'?1:-1;rows.sort((a,b)=>{let x,y;if(k==='customer'){x=String(a.customer||'');y=String(b.customer||'');}else if(k==='amount'){x=Number(a.saleTotal)||0;y=Number(b.saleTotal)||0;}else if(k==='product'){x=orderLinesOf(a).map(l=>l.product||a.product||'').sort((u,v)=>u.localeCompare(v,'tr'))[0]||'';y=orderLinesOf(b).map(l=>l.product||b.product||'').sort((u,v)=>u.localeCompare(v,'tr'))[0]||'';}else if(k==='quantity'){x=orderQuantityValue(a,orderViewState.product);y=orderQuantityValue(b,orderViewState.product);}else if(k==='profit'){x=computeOrderNetProfit(a).net;y=computeOrderNetProfit(b).net;}else{x=orderDateValue(a);y=orderDateValue(b);}return(typeof x==='string'?x.localeCompare(y,'tr'):x-y)*d;});return rows;}
    function bindOrderViewControls(){const ids={orderSearchFilter:'search',orderProductFilter:'product',orderDeliveryFilter:'delivery',orderPaymentFilter:'payment',orderSortField:'sort',orderSortDirection:'direction',orderMinQuantityFilter:'minQuantity',orderMaxQuantityFilter:'maxQuantity'};Object.entries(ids).forEach(([id,k])=>{const e=document.getElementById(id);if(!e||e.dataset.sortBound)return;e.dataset.sortBound='1';['input','change'].forEach(t=>e.addEventListener(t,()=>{orderViewState[k]=e.value;renderOrders();}));});const reset=document.getElementById('resetOrderView');if(reset&&!reset.dataset.sortBound){reset.dataset.sortBound='1';reset.addEventListener('click',()=>{orderViewState={search:'',product:'',delivery:'',payment:'',minQuantity:'',maxQuantity:'',sort:'date',direction:'desc'};Object.entries(ids).forEach(([id,k])=>{const e=document.getElementById(id);if(e)e.value=orderViewState[k];});renderOrders();});}}
    function customerAnalyticsRows(){const sold=inAnalysisPeriod(salesOrders());return(state.customers||[]).filter(c=>String(c.note||'').trim()!=='Bayi').map(c=>{const key=HasatLogic.customerKey(c.name),os=sold.filter(o=>HasatLogic.customerKey(o.customer)===key&&!o.dealerSale),revenue=os.reduce((s,o)=>s+(Number(o.saleTotal)||0),0),collected=os.reduce((s,o)=>s+getOrderCollected(o),0),discount=os.length?os.reduce((s,o)=>s+computeOrderNetProfit(o).discountPct,0)/os.length:0,groups=(state.customerGroups||[]).filter(g=>(g.members||[]).includes(c.name)).map(g=>g.name);return{name:c.name,note:String(c.note||c.region||'').trim(),groups,orders:os.length,revenue,collected,receivable:Math.max(0,revenue-collected),discount};});}
    function bindCustomerAnalyticsControls(){const ids={customerAnalyticsSearch:'search',customerAnalyticsFilter:'filter',customerAnalyticsGroupFilter:'group',customerAnalyticsSort:'sort',customerAnalyticsDirection:'direction'};Object.entries(ids).forEach(([id,k])=>{const e=document.getElementById(id);if(!e||e.dataset.sortBound)return;e.dataset.sortBound='1';['input','change'].forEach(t=>e.addEventListener(t,()=>{customerViewState[k]=e.value;renderWasteAndCrm();}));});}
    function orderParts(order) {
      return order.orderGroupId ? state.orders.filter(item => item.orderGroupId === order.orderGroupId) : [order];
    }
    // Parçalı teslimatın kayıtları, sıralama ne olursa olsun tek sipariş başlığı altında durur.
    function groupOrderParts(orders) {
      const sections = [], byGroup = new Map();
      for (const order of orders) {
        const parts = orderParts(order);
        if (!order.orderGroupId) { sections.push({ parts: null, rows: [order] }); continue; }
        let section = byGroup.get(order.orderGroupId);
        if (!section) { section = { parts, rows: [] }; byGroup.set(order.orderGroupId, section); sections.push(section); }
        section.rows.push(order);
      }
      const rank = order => order.delivery === 'Teslim Edildi' ? '0' + (order.deliveryDate || '') : '1';
      byGroup.forEach(section => section.rows.sort((a, b) => rank(a).localeCompare(rank(b))));
      return sections;
    }
    function orderGroupRow(section) {
      const first = section.parts[0], sum = HasatLogic.summarizeOrderParts(section.parts);
      const cell = html => '<td class="py-3 px-3">' + html + '</td>';
      const progress = sum.products.map(row => {
        const pct = row.total > 0 ? Math.min(100, row.delivered / row.total * 100) : 0;
        return '<div>' + (sum.products.length > 1 ? escapeHtml(row.product) + ': ' : '') + '<strong>' + fmtNum(row.delivered, 3) + ' / ' + fmtNum(row.total, 3) + ' ' + escapeHtml(row.unit) + '</strong> teslim edildi</div>' +
          '<div class="progress-track" role="progressbar" aria-label="Teslimat" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '"><span style="width:' + pct.toFixed(1) + '%"></span></div>';
      }).join('');
      return '<tr class="party-row order-group-row"><td class="py-3 pr-4 font-medium">' + escapeHtml(first.customer || '') + '<div class="text-xs font-normal text-[#60675e]">Parçalı teslimat · ' + section.parts.length + ' kayıt</div></td>' +
        cell(escapeHtml(sum.products.map(row => row.product).join(' · '))) + cell(progress) + cell('—') +
        cell('<span class="status-badge ' + (sum.pendingParts ? 'is-partial">Kısmen teslim' : 'is-done">Tamamı teslim edildi') + '</span>') +
        cell('<div class="font-semibold">' + fmtTRY(sum.total) + '</div><div class="text-xs text-[#60675e]">Tahsil: ' + fmtTRY(sum.collected) + '</div><div class="text-xs text-[#60675e]">Kalan: ' + fmtTRY(sum.receivable) + '</div>') + cell('—') +
        '<td class="py-3 pl-3 text-right">' + (sum.receivable > 0.004 ? '<button type="button" data-add-payment="' + escapeHtml(first.id) + '" class="row-cta">Tahsilat ekle</button>' : '') + '</td></tr>';
    }
    function deliveryQuantityProblem(lines, quantities) {
      let any = false, all = true;
      for (let i = 0; i < lines.length; i += 1) {
        const total = Number(lines[i].qty) || 0, qty = Number(quantities[i]);
        const step = productQuantityStep(lines[i].productId || lines[i].product);
        if (!Number.isFinite(qty) || qty < 0 || qty > total + 0.000001) return (lines[i].product || 'Ürün') + ' için teslim edilen miktar 0 ile ' + fmtNum(total, 3) + ' arasında olmalıdır.';
        const full = Math.abs(qty - total) < 0.000001;
        if (!full && Math.abs(qty / step - Math.round(qty / step)) > 0.000001) return (lines[i].product || 'Ürün') + ' miktarı ' + fmtNum(step, 3) + ' ve katları olmalıdır.';
        if (qty > 0) any = true;
        if (!full) all = false;
      }
      return !any ? 'En az bir ürün için teslim edilen miktarı girin.' : (all && lines === draftOrderLines ? 'Tüm miktar teslim edildiyse Teslimat alanında “Tamamı teslim edildi” seçin.' : '');
    }
    // Ambalaj gideri, ambalaj stoktan çıktığı andaki güncel birim maliyetle sabitlenir.
    function splitForDelivery(order, quantities, deliveryDate) {
      return HasatLogic.splitOrderForDelivery(order, quantities, {
        deliveryDate, remainingId: 'o_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        packageFor: (line, qty) => {
          const pkg = calcOrderPkgCost(line.product || order.product, qty, line.pkg);
          return { count: pkg.count, cost: pkg.totalPkg };
        }
      });
    }
    function commitOrderChange(previousState, message) {
      if (!saveState()) { state = previousState; renderAll(); renderOrders(); return false; }
      renderAll(); renderOrders(); renderPackagingCosts();
      showToast(message);
      return true;
    }
    function openDeliveryDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || order.delivery === 'Teslim Edildi' || order.stockDeducted) return;
      const lines = orderLinesOf(order), today = HasatLogic.toLocalDateKey(new Date()), promised = HasatLogic.promisedDay(order);
      const labelOf = line => (line.product || order.product) + (line.pkg ? ' · ' + line.pkg : '') + ' — teslim edilen (' + (line.qtyUnit || productSaleUnit(line.product || order.product)) + ')';
      editWithDialog({
        title: 'Teslimat kaydet', intro: (order.customer || 'Müşteri') + ' · Tamamı teslim edilmediyse miktarı azaltın; kalan kısım beklemeye devam eder.', submitLabel: 'Teslim et',
        fields: [...lines.map((line, i) => ({ key: 'qty' + i, type: 'number', wide: true, label: labelOf(line), value: Number(line.qty) || 0 })),
          { key: 'date', type: 'date', label: 'Teslim tarihi', value: today },
          { key: 'next', type: 'date', required: false, label: 'Kalan olursa söz verilen gün', value: promised > today ? promised : '' }]
      }, ask => {
        const quantities = lines.map((line, i) => { const value = ask(labelOf(line), String(line.qty), 'qty' + i); return value === null || value === '' ? NaN : Number(value); });
        const date = ask('Teslim tarihi', today, 'date');
        if (date === null) return false;
        const problem = deliveryQuantityProblem(lines, quantities);
        if (problem) { showToast(problem); return false; }
        const index = state.orders.findIndex(item => item.id === orderId);
        if (index < 0 || state.orders[index].stockDeducted) return false;
        const previousState = structuredClone(state);
        const parts = splitForDelivery(state.orders[index], quantities, date || today);
        const next = parts.remaining ? ask('Kalan için söz verilen gün', promised > today ? promised : '', 'next') : null;
        if (parts.remaining) { if (next) parts.remaining.promisedDate = next; else delete parts.remaining.promisedDate; }
        if (!applyOrderStockDelta(parts.delivered, -1)) { state = previousState; return false; }
        state.orders.splice(index, 1, ...[parts.delivered, parts.remaining].filter(Boolean));
        return commitOrderChange(previousState, parts.remaining ? 'Kısmi teslimat kaydedildi; kalan kısım bekliyor.' : 'Teslimat kaydedildi; stok güncellendi.');
      });
    }
    // Söz verilen gün geçtiyse gecikme, yoksa tarih yazılır; tarihi olmayan siparişte boş metin.
    function promiseText(order) {
      const day = HasatLogic.promisedDay(order), today = HasatLogic.toLocalDateKey(new Date());
      if (!day) return '';
      return day < today ? Math.round((Date.parse(today) - Date.parse(day)) / 86400000) + ' gün gecikti' : day === today ? 'Bugün teslim' : 'Söz: ' + fmtDate(day);
    }
    function openPromiseDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || order.delivery === 'Teslim Edildi') return;
      editWithDialog({ title: 'Söz verilen teslim tarihi', intro: (order.customer || 'Müşteri') + ' · ' + orderProductsText(order),
        fields: [{ key: 'date', type: 'date', required: false, wide: true, label: 'Teslim tarihi (silmek için boş bırakın)', value: HasatLogic.promisedDay(order) }] }, ask => {
        const day = ask('Söz verilen teslim tarihi', HasatLogic.promisedDay(order), 'date'), target = state.orders.find(item => item.id === orderId);
        if (day === null || !target) return false;
        if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) { showToast('Geçerli bir tarih seçin.'); return false; }
        if (day && day < String(target.orderDate || '')) { showToast('Söz verilen teslim tarihi sipariş tarihinden önce olamaz.'); return false; }
        const previousState = structuredClone(state);
        if (day) target.promisedDate = day; else delete target.promisedDate;
        return commitOrderChange(previousState, day ? 'Söz verilen teslim tarihi: ' + fmtDate(day) + '.' : 'Söz verilen teslim tarihi kaldırıldı.');
      });
    }

    /* Günlük teslimat listesi: satırlar HasatLogic.deliveryList'ten gelir. Adres ve telefon müşteri kaydından okunur, siparişe yazılmaz. */
    let deliveryListDay = '';
    const currentDeliveryList = () => {
      const today = HasatLogic.toLocalDateKey(new Date()), day = deliveryListDay || today;
      return { today, day, list: HasatLogic.deliveryList(state.orders, day, today) };
    };
    const deliveryLoadText = row => row.product + (row.pkg && row.count > 0 ? ' · ' + row.pkg + ' × ' + fmtNum(row.count, 0) : '') + ' — ' + fmtNum(row.qty, 3) + ' ' + row.unit;
    function renderDeliveryList() {
      const { today, day, list } = currentDeliveryList(), isToday = day === today;
      const todayDue = isToday ? list.due.length : HasatLogic.deliveryList(state.orders, today, today).due.length;
      document.getElementById('deliveryListSummary').textContent = [todayDue ? 'bugün ' + todayDue : 'bugün yok', list.overdue.length ? list.overdue.length + ' gecikmiş' : '', list.undated.length ? list.undated.length + ' tarihsiz' : ''].filter(Boolean).join(' · ');
      const input = document.getElementById('deliveryListDate');
      if (document.activeElement !== input) input.value = day;
      document.getElementById('deliveryListDays').innerHTML = [...new Set([today, ...list.days.map(row => row.date)])].slice(0, 5).map(date =>
        '<button type="button" class="row-cta" data-delivery-day="' + escapeHtml(date) + '" aria-pressed="' + (date === day) + '">' + (date === today ? 'Bugün' : escapeHtml(fmtDate(date).slice(0, 5))) + ' (' + (list.days.find(row => row.date === date)?.count || 0) + ')</button>').join('');
      const row = item => {
        const o = item.order, contact = customerRecordOf(o.customer) || {}, phone = String(contact.phone || '').trim(), dial = HasatLogic.normalizePhone(phone);
        return '<li><div><strong>' + escapeHtml(o.customer || 'Müşteri belirtilmemiş') + '</strong>' + (item.late ? ' <span class="status-badge is-due">' + item.late + ' gün gecikti</span>' : '') +
          '<small>' + escapeHtml(orderProductsText(o)) + '</small>' + (o.note ? '<small>Not: ' + escapeHtml(o.note) + '</small>' : '') +
          (contact.address ? '<small>' + escapeHtml(contact.address) + '</small>' : '') + (phone ? '<small>' + (dial ? '<a href="tel:+' + escapeHtml(dial) + '">' + escapeHtml(phone) + '</a>' : escapeHtml(phone)) + '</small>' : '') +
          (item.collect > 0 ? '<small>Tahsil edilecek: <b>' + fmtTRY(item.collect) + '</b></small>' : '') + '</div><div class="delivery-actions">' +
          '<button type="button" class="row-cta" data-promise-order="' + escapeHtml(o.id) + '">' + (item.date ? 'Tarihi değiştir' : 'Tarih ver') + '</button><button type="button" class="row-cta is-primary" data-deliver-order="' + escapeHtml(o.id) + '">Teslim et</button></div></li>';
      };
      const section = (title, rows) => rows.length ? '<h3>' + escapeHtml(title) + ' <span>' + rows.length + '</span></h3><ul>' + rows.map(row).join('') + '</ul>' : '';
      document.getElementById('deliveryListPrint').disabled = !list.planned.length;
      document.getElementById('deliveryListBody').innerHTML = (isToday ? section('Gecikenler', list.overdue) : '') +
        (section(isToday ? 'Bugün teslim edilecekler' : fmtDate(day) + ' teslimatları', list.due) || '<p class="is-empty">' + (isToday ? 'Bugün için söz verilmiş teslimat yok.' : 'Bu gün için söz verilmiş teslimat yok.') + '</p>') +
        (list.load.length ? '<h3>Yüklenecekler</h3><ul class="delivery-load">' + list.load.map(item => '<li>' + escapeHtml(deliveryLoadText(item)) + '</li>').join('') + (list.collect > 0 ? '<li><b>Toplam tahsil edilecek: ' + fmtTRY(list.collect) + '</b></li>' : '') + '</ul>' : '') +
        (isToday ? section('Tarihi belli olmayanlar', list.undated) : '');
    }
    function printDeliveryList() {
      const { day, list } = currentDeliveryList();
      if (!list.planned.length) { showToast('Bu gün için yazdırılacak teslimat yok.'); return; }
      printDocument('Teslimat listesi', '', values => {
        const withContact = values.contactInfo === 'evet';
        return printTable(['Müşteri', 'Ürünler', ...(withContact ? ['Adres ve telefon'] : []), 'Tahsil edilecek', 'Teslim'], list.planned.map(item => {
          const o = item.order, contact = customerRecordOf(o.customer) || {};
          return [(o.customer || 'Müşteri belirtilmemiş') + (item.late ? ' (' + item.late + ' gün gecikti)' : ''), orderProductsText(o) + (o.note ? ' · Not: ' + o.note : ''), ...(withContact ? [[contact.address, contact.phone].filter(Boolean).join(' · ') || '—'] : []), item.collect > 0 ? fmtTRY(item.collect) : 'Yok', '☐'];
        })) + '<h2>Yüklenecekler</h2>' + printTable(['Ürün', 'Ambalaj', 'Miktar'], list.load.map(item => [item.product, item.pkg && item.count > 0 ? item.pkg + ' × ' + fmtNum(item.count, 0) : 'Ambalajsız', fmtNum(item.qty, 3) + ' ' + item.unit])) +
          printTotals([['Toplam tahsil edilecek', fmtTRY(list.collect)]]);
      }, [{ key: 'contactInfo', type: 'select', wide: true, label: 'Müşteri adresi ve telefonu', value: 'hayir', options: () => [{ value: 'hayir', label: 'Yazılmasın' }, { value: 'evet', label: 'Yazılsın (yalnız kendi kullanımınız için)' }] }], fmtDate(day) + ' teslimatları');
    }
    document.getElementById('deliveryListDate').addEventListener('change', event => { deliveryListDay = event.target.value; renderDeliveryList(); });
    document.getElementById('deliveryListPrint').addEventListener('click', printDeliveryList);
    document.getElementById('deliveryList').addEventListener('click', event => {
      const data = event.target.closest('button')?.dataset;
      if (data?.deliveryDay) { deliveryListDay = data.deliveryDay; renderDeliveryList(); }
      else if (data?.promiseOrder) openPromiseDialog(data.promiseOrder);
      else if (data?.deliverOrder) openDeliveryDialog(data.deliverOrder);
    });
    function undoDelivery(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || !order.stockDeducted) return;
      const previousState = structuredClone(state);
      if (!applyOrderStockDelta(order, 1)) { state = previousState; return; }
      order.delivery = 'Teslim Edilmedi';
      order.awaitingDelivery = true;
      order.deliveryDate = '';
      commitOrderChange(previousState, 'Teslimat geri alındı; ürün ve ambalaj stoğa döndü.');
    }
    const returnText = item => fmtDate(item.date) + ' · ' + item.summary + ' · ' + fmtTRY(item.amount) + (item.refund > 0 ? ' (geri ödenen ' + fmtTRY(item.refund) + ')' : '') + (item.stockChanged === false ? ' · stok değişmedi' : item.resellable ? ' · stoğa döndü' : ' · fireye yazıldı') + (item.reason ? ' · ' + item.reason : '');
    // Müşteri iadesi: satılabilir ürün aynı partiye ve ambalaj stoğuna döner, satılamayan ürün fire kaydı olur.
    function openReturnDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || order.delivery !== 'Teslim Edildi') return;
      if (hasOutstandingReturnableContainersForOrder(order)) { showToast('Bu siparişin iade bidonu müşteride görünüyor. Önce “Bidon iade alındı” kaydını yapın.'); return; }
      const lines = orderLinesOf(order), untraced = [];
      // Deneme hesabı: hangi ürünlerin parti izi yoksa partisi kullanıcıya sorulur.
      try {
        HasatLogic.splitOrderForReturn(order, lines.map(line => line.qty), { stockQtyOf: orderLineStockQty, untracedMovement: (line, qty) => { untraced.push(line); return { stockId: 'deneme', qty }; } });
      } catch (error) { showToast(error.message); return; }
      const askBatch = order.stockDeducted === true ? untraced : [];
      const batchesOf = line => getStockMatches(line.productId || line.product || order.product);
      const noBatch = askBatch.find(line => !batchesOf(line).length);
      if (noBatch) { showToast((noBatch.product || order.product) + ' için iadenin bağlanacağı stok partisi yok. Önce bu ürünün tedarik kaydını ekleyin.'); return; }
      const today = HasatLogic.toLocalDateKey(new Date());
      const labelOf = line => (line.product || order.product) + (line.pkg ? ' · ' + line.pkg : '') + ' — iade edilen (' + (line.qtyUnit || productSaleUnit(line.product || order.product)) + ', en çok ' + fmtNum(line.qty, 3) + ')';
      editWithDialog({
        title: 'Müşteriden iade al', intro: (order.customer || 'Müşteri') + ' · İade tutarı önce bu siparişin borcundan düşer. Fazla ödenen kısım müşteriye geri verilmiş olarak kaydedilir.' + (askBatch.length ? ' Bu eski siparişte parti kaydı yok; ürünün hangi partiden olduğunu seçin.' : '') + (order.stockDeducted === true ? '' : ' Bu eski sipariş stoktan hiç düşülmemiş; iadede de stok değişmez.'), submitLabel: 'İadeyi hazırla',
        fields: [...lines.map((line, i) => ({ key: 'qty' + i, type: 'number', wide: true, label: labelOf(line), value: 0 })),
          { key: 'target', type: 'select', wide: true, label: 'Ürünün durumu', value: 'stock', options: () => [{ value: 'stock', label: 'Satılabilir, stoğa geri koy' }, { value: 'waste', label: 'Satılamaz, fireye yaz' }] },
          ...askBatch.map((line, i) => ({ key: 'batch' + i, type: 'select', wide: true, label: (line.product || order.product) + ' hangi partiden?', value: '', options: () => batchesOf(line).map(batch => ({ value: batch.id, label: (batch.batchCode || batch.name || 'Parti') + ' · kalan ' + fmtNum(batch.qty, 3) + ' ' + (batch.unit || 'kg') })) })),
          { key: 'date', type: 'date', label: 'İade tarihi', value: today }, { key: 'reason', required: false, label: 'Neden (isteğe bağlı)', value: '' }]
      }, ask => {
        const quantities = lines.map((line, i) => { const value = ask(labelOf(line), '0', 'qty' + i); return value === null || value === '' ? NaN : Number(value); });
        const target = ask('Ürünün durumu (stock / waste)', 'stock', 'target'), date = ask('İade tarihi', today, 'date'), reason = ask('Neden', '', 'reason');
        if (target === null || date === null || reason === null) return false;
        const batches = new Map();
        for (const [i, line] of askBatch.entries()) {
          const options = batchesOf(line), id = ask('Parti', options[0].id, 'batch' + i), batch = options.find(item => item.id === id);
          if (!batch) { showToast('Ürünün stok partisini seçin.'); return false; }
          batches.set(line.productId || line.product, batch.id);
        }
        return returnOrderItems(orderId, quantities, { resellable: target !== 'waste', date: date || today, reason: reason.trim().slice(0, 100), batches });
      });
    }

    function returnOrderItems(orderId, quantities, { resellable, date, reason, batches = new Map() }) {
      const index = state.orders.findIndex(item => item.id === orderId), order = state.orders[index];
      if (!order || order.delivery !== 'Teslim Edildi') return false;
      const tracked = order.stockDeducted === true;
      const lines = orderLinesOf(order), countOf = (line, qty) => calcOrderPkgCost(line.product || order.product, qty, line.pkg).count;
      const problem = deliveryQuantityProblem(lines, quantities).replace(/teslim edilen miktar/g, 'iade miktarı');
      if (problem) { showToast(problem); return false; }
      const broken = lines.find((line, i) => quantities[i] > 0 && line.productId !== 'prd_walnut' && line.product !== 'Ceviz' &&
        countOf(line, quantities[i]) + countOf(line, Number(line.qty) - quantities[i]) !== countOf(line, line.qty));
      if (broken) { showToast((broken.product || 'Ürün') + ' için iade miktarı tam ambalaj olmalıdır (' + broken.pkg + ').'); return false; }
      let parts;
      const untracedMovement = (line, qty) => {
        if (!tracked) return { stockId: 'stok-dışı', qty, cost: 0 };
        const batch = state.stock.find(item => item.id === batches.get(line.productId || line.product));
        return batch ? { stockId: batch.id, productId: batch.productId || line.productId || null, name: batch.name, category: batch.category, cost: Number(batch.cost) || 0, qty,
          procurementId: batch.procurementId || null, batchCode: batch.batchCode || null, batchName: batch.batchName || batch.name || null, procurementDate: batch.procurementDate || null, supplier: batch.supplier || null } : null;
      };
      try { parts = HasatLogic.splitOrderForReturn(order, quantities, { date, stockQtyOf: orderLineStockQty, packageCountOf: countOf, untracedMovement }); }
      catch (error) { showToast(error.message); return false; }

      const previousState = structuredClone(state), stamp = Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const fail = message => { state = previousState; showToast(message); return false; };
      const restored = tracked && resellable ? parts.returnedLines.flatMap(item => item.stockMovements) : [];
      const undo = { order: structuredClone(order), index, restored: structuredClone(restored), packages: [], wasteLogs: [], expenseId: '', kept: null };
      if (restored.length && !restoreOrderStockMovements(restored)) return fail('İade edilen ürünün stok partisi doğrulanamadı; hiçbir kayıt değişmedi.');
      const summary = [];
      parts.returnedLines.forEach((item, i) => {
        const { line, qty } = item, product = line.product || order.product, unit = line.qtyUnit || productSaleUnit(product);
        const definition = productCatalogEntry(line.productId || product, { includeArchived: true });
        const pack = productPackageDefinition(line.productId || product, line.pkg || '', { includeInactive: true });
        const returnable = line.packageReturnableSnapshot === true || !!(pack && pack.returnable) || HasatLogic.isReturnableContainer(line.pkg || '');
        const isPackaging = !!line.pkg && line.pkg !== 'Ambalajsız' && (line.packageIsPackagingSnapshot === undefined ? !(pack && pack.isPackaging === false) : line.packageIsPackagingSnapshot === true);
        const count = isPackaging && !returnable ? item.packageCount : 0;
        summary.push(product + ' ' + fmtNum(qty, 3) + ' ' + unit + (line.pkg ? ' (' + line.pkg + ')' : ''));
        if (!tracked) return;
        if (resellable) {
          if (count > 0) { state.pkgStock[line.pkg] = (Number(state.pkgStock[line.pkg]) || 0) + count; undo.packages.push([line.pkg, count]); }
          return;
        }
        // Stok zaten satışta düşmüştü; çıkış hareketi siparişten fire kaydına taşınır, stok ikinci kez düşmez.
        const productCost = item.stockMovements.reduce((sum, row) => sum + Number(row.qty) * (Number(row.cost) || 0), 0);
        const factor = Number(line.saleToStockFactorSnapshot) || (definition && definition.id === 'prd_oil' ? Number(state.oilKgPerLiter) : Number(definition && definition.saleToStockFactor)) || 1;
        state.wasteLogs = state.wasteLogs || [];
        state.wasteLogs.unshift({
          id: 'w_' + stamp + '_' + i, date, type: 'Fire', personName: (order.customer || 'Müşteri') + ' (iade)', product, productId: definition ? definition.id : null,
          saleUnitSnapshot: unit, saleToStockFactorSnapshot: factor, stockUnitSnapshot: definition ? definition.stockUnit : 'kg',
          package: count > 0 ? line.pkg : 'Ambalajsız', packageCount: count, qty, qtyUnit: unit,
          stockQty: Number(item.stockMovements.reduce((sum, row) => sum + Number(row.qty), 0).toFixed(3)),
          costImpact: Number((productCost + item.packageCost).toFixed(2)), productCostImpact: Number(productCost.toFixed(2)), packageCostImpact: item.packageCost,
          stockMovements: item.stockMovements.map(row => ({ ...row }))
        });
        undo.wasteLogs.push({ id: state.wasteLogs[0].id, mark: wasteMark(state.wasteLogs[0]) });
      });
      const shipping = Number(order.shippingCost) || 0;
      // Tüm sipariş iade edilirse satış kalkar, ama ödenmiş kargo gerçek bir giderdir ve kaybolmaz.
      if (!parts.kept && shipping > 0) {
        state.operatingExpenses = state.operatingExpenses || [];
        undo.expenseId = 'expense_' + stamp;
        state.operatingExpenses.push({ id: undo.expenseId, date, name: 'İade edilen siparişin kargosu', amount: shipping, note: order.customer || '' });
      }
      if (parts.kept) undo.kept = { mark: orderMark(parts.kept), paymentIds: (parts.kept.payments || []).map(row => row.id) };
      state.customerReturns = Array.isArray(state.customerReturns) ? state.customerReturns : [];
      state.customerReturns.unshift({ id: 'ret_' + stamp, orderId, orderDate: order.orderDate || '', date, customer: order.customer || '', summary: summary.join(' + '), amount: parts.amount, refund: parts.refund, resellable, stockChanged: tracked, full: !parts.kept, reason, undo });
      state.orders.splice(index, 1, ...(parts.kept ? [parts.kept] : []));
      return commitOrderChange(previousState, 'İade: ' + fmtTRY(parts.amount) + ' satıştan düştü' + (parts.refund > 0 ? '; müşteriye geri ödenen ' + fmtTRY(parts.refund) : '') + (!tracked ? '. Stok değişmedi.' : resellable ? '. Ürün stoğa döndü.' : '. Ürün fireye yazıldı.'));
    }

    // İadeyi geri alma: iade edilen miktar, tutar, ambalaj ve fire kaydı birebir eski hâline döner.
    // İadeden sonra ilgili kayıt değiştiyse tahmin yürütülmez, işlem durur.
    const movementMark = rows => (rows || []).reduce((map, row) => ({ ...map, [row.stockId]: Number(((map[row.stockId] || 0) + Number(row.qty)).toFixed(3)) }), {});
    const orderMark = o => JSON.stringify([o.delivery, Number(o.saleTotal), orderLinesOf(o).map(line => [line.product, line.pkg || '', Number(line.qty)]), Object.entries(movementMark(o.stockMovements)).sort()]);
    const wasteMark = w => JSON.stringify([w.product, Number(w.qty), Number(w.packageCount), Object.entries(movementMark(w.stockMovements)).sort()]);
    function undoReturn(returnId) {
      const record = (state.customerReturns || []).find(item => item.id === returnId), undo = record && record.undo;
      if (!undo) return false;
      const stop = message => { showToast('İade geri alınamadı: ' + message + ' Hiçbir kayıt değişmedi.'); return false; };
      const index = state.orders.findIndex(item => item.id === record.orderId), current = state.orders[index];
      if (undo.kept ? !current || orderMark(current) !== undo.kept.mark : current) return stop('sipariş iadeden sonra değişmiş. Aynı siparişte daha yeni bir iade varsa önce onu geri alın.');
      const needs = Object.entries(movementMark(undo.restored));
      if (needs.some(([id, qty]) => !(Number((state.stock.find(item => item.id === id) || {}).qty) + 0.0005 >= qty))) return stop('stoğa dönen ürün yeniden satılmış veya partisi değişmiş.');
      const packs = undo.packages.reduce((map, [name, count]) => ({ ...map, [name]: (map[name] || 0) + count }), {});
      if (Object.entries(packs).some(([name, count]) => !(Number(state.pkgStock[name]) >= count))) return stop('stoğa dönen ambalaj yeniden kullanılmış.');
      const logs = undo.wasteLogs.map(item => ({ ...item, log: (state.wasteLogs || []).find(log => log.id === item.id) }));
      if (logs.some(item => !item.log || wasteMark(item.log) !== item.mark)) return stop('iadenin fire kaydı sonradan düzenlenmiş.');

      const previousState = structuredClone(state), restored = structuredClone(undo.order);
      for (const [id, qty] of needs) { const batch = state.stock.find(item => item.id === id); batch.qty = Math.max(0, Number((Number(batch.qty) - qty).toFixed(3))); }
      for (const [name, count] of Object.entries(packs)) state.pkgStock[name] -= count;
      state.wasteLogs = (state.wasteLogs || []).filter(log => !undo.wasteLogs.some(item => item.id === log.id));
      if (undo.expenseId) state.operatingExpenses = (state.operatingExpenses || []).filter(item => item.id !== undo.expenseId);
      if (current) {
        // İadeden sonra yazılan not, tarih ve tahsilatlar korunur.
        for (const key of ['customer', 'note', 'shippingCost', 'orderDate', 'deliveryDate', 'paymentTerm', 'dueDate']) if (key in current) restored[key] = current[key];
        for (const row of HasatLogic.getOrderPayments(current).filter(row => !undo.kept.paymentIds.includes(row.id))) {
          HasatLogic.setOrderCollected(restored, getOrderCollected(restored) + Number(row.amount), row);
        }
        state.orders[index] = restored;
      } else state.orders.splice(Math.min(undo.index, state.orders.length), 0, restored);
      state.customerReturns = state.customerReturns.filter(item => item.id !== returnId);
      return commitOrderChange(previousState, 'İade geri alındı; sipariş, tahsilat ve stok iade öncesine döndü.');
    }
    function renderOrderReturns() {
      const rows = state.customerReturns || [];
      document.getElementById('orderReturns').classList.toggle('hidden', !rows.length);
      document.getElementById('orderReturnsCount').textContent = rows.length + ' kayıt';
      document.getElementById('orderReturnsList').innerHTML = rows.map(item => '<li><div><strong>' + escapeHtml(item.customer || 'Müşteri belirtilmemiş') + '</strong><small>' + escapeHtml((item.full ? 'Siparişin tamamı · ' : '') + returnText(item)) + '</small></div>' +
        (item.undo ? '<button type="button" class="row-cta" data-undo-return="' + escapeHtml(item.id) + '">Geri al</button>' : '') + '</li>').join('');
    }
    document.getElementById('orderReturnsList').addEventListener('click', e => { if (e.target.dataset.undoReturn) undoReturn(e.target.dataset.undoReturn); });

    function openPaymentDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order) return;
      const receivable = HasatLogic.summarizeOrderParts(orderParts(order)).receivable, today = HasatLogic.toLocalDateKey(new Date());
      editWithDialog({
        title: 'Tahsilat ekle', intro: (order.customer || 'Müşteri') + ' · Kalan: ' + fmtTRY(receivable), submitLabel: 'Tahsilatı ekle',
        fields: [{ key: 'amount', type: 'number', min: 0.01, label: 'Alınan tutar (₺)', value: receivable.toFixed(2) },
          { key: 'date', type: 'date', label: 'Tahsilat tarihi', value: today },
          { key: 'note', wide: true, required: false, label: 'Not (isteğe bağlı)', value: '' }]
      }, ask => {
        const raw = ask('Alınan tutar (₺)', receivable.toFixed(2), 'amount');
        const amount = Math.round(Number(raw) * 100) / 100;
        if (raw === null || !Number.isFinite(amount) || amount <= 0 || amount > receivable + 0.004) {
          if (raw !== null) showToast('Tutar sıfırdan büyük olmalı ve kalan ' + fmtTRY(receivable) + ' tutarını aşmamalıdır.');
          return false;
        }
        const date = ask('Tahsilat tarihi', today, 'date'), note = ask('Not', '', 'note');
        if (date === null) return false;
        const previousState = structuredClone(state);
        // Önce teslim edilmiş kısmın alacağı kapanır; artan tutar bekleyen kısma ön ödeme olur.
        const parts = orderParts(state.orders.find(item => item.id === orderId))
          .sort((a, b) => (a.delivery === 'Teslim Edildi' ? 0 : 1) - (b.delivery === 'Teslim Edildi' ? 0 : 1));
        let left = amount;
        for (const part of parts) {
          const share = Math.min(left, Math.max(0, (Number(part.saleTotal) || 0) - getOrderCollected(part)));
          if (share < 0.005) continue;
          HasatLogic.setOrderCollected(part, getOrderCollected(part) + share, { date: date || today, note: String(note || '').trim() });
          left -= share;
        }
        return commitOrderChange(previousState, 'Tahsilat kaydedildi: ' + fmtTRY(amount));
      });
    }
    // Yalnız ekrana çizilen satır sınırlanır; arama, sıralama ve toplamlar tüm kayıtları kullanır.
    const ORDER_PAGE_SIZE = 50;
    let orderPage = { view: '', limit: ORDER_PAGE_SIZE };
    function renderOrders() {
      const tbody = document.getElementById('orderTableBody');
      if (!tbody) return;
      const periodSel = document.getElementById('orderPeriodFilter');
      if (periodSel) periodSel.value = state.orderPeriod || 'all';
      bindOrderViewControls();
      const visibleOrders=getVisibleOrders();const count=document.getElementById('orderViewCount');const orderSections=groupOrderParts(visibleOrders);
      const view = JSON.stringify([state.orderPeriod || 'all', orderViewState]);
      if (orderPage.view !== view) orderPage = { view, limit: ORDER_PAGE_SIZE };
      const shownSections = orderSections.slice(0, orderPage.limit), hiddenCount = orderSections.length - shownSections.length;
      if (count) count.textContent = hiddenCount ? orderSections.length + ' siparişin ilk ' + shownSections.length + ' tanesi gösteriliyor.' : orderSections.length + ' sipariş gösteriliyor.';
      document.getElementById('orderMore').classList.toggle('hidden', !hiddenCount);
      document.getElementById('orderMoreText').textContent = orderSections.length + ' siparişin ilk ' + shownSections.length + ' tanesi gösteriliyor.';
      document.getElementById('orderMoreBtn').textContent = Math.min(ORDER_PAGE_SIZE, hiddenCount) + ' sipariş daha göster';
      const orderRow = o => {
        const customerRecord = (state.customers || []).find(c => String(c.name || '').trim().toLocaleLowerCase('tr-TR') === String(o.customer || '').trim().toLocaleLowerCase('tr-TR'));
        const customerNote = String(customerRecord && customerRecord.note || '').trim();
        const info = computeOrderNetProfit(o);
        const s = Number(o.saleTotal) || 0;
        const lines = orderLinesOf(o);
        // Present order lines grouped by product, while preserving every package/price line
        // as an independent underlying record for totals, stock and cost calculations.
        const productGroups = new Map();
        for (const line of lines) {
          const product = line.product || o.product || '-';
          if (!productGroups.has(product)) productGroups.set(product, { product, qty: 0, unit: line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg'), packages: new Map() });
          const group = productGroups.get(product);
          group.qty += Number(line.qty) || 0;
          const packageName = product === 'Ceviz' ? 'Ambalajsız' : (line.pkg || 'Ambalajsız');
          const packageCount = product === 'Ceviz' ? 0 : calcOrderPkgCost(product, line.qty, line.pkg).count;
          const packageKey = packageName;
          const current = group.packages.get(packageKey) || { name: packageName, count: 0, qty: 0, unit: group.unit };
          current.count += packageCount;
          current.qty += Number(line.qty) || 0;
          group.packages.set(packageKey, current);
        }
        const groupedProducts = [...productGroups.values()];
        const productLabel = groupedProducts.map(group => group.product).join(' · ');
        const qtyLabel = groupedProducts.map(group => groupedProducts.length > 1 ? `${group.product}: ${fmtNum(group.qty)} ${group.unit}` : `${fmtNum(group.qty)} ${group.unit}`).join(' · ');
        const pkgLabel = groupedProducts.map(group => {
          const details = [...group.packages.values()].map(pkg => pkg.name === 'Ambalajsız'
            ? 'Ambalajsız'
            : `${pkg.name} × ${pkg.count}`).join(', ');
          return groupedProducts.length > 1 ? `${group.product}: ${details}` : details;
        }).join(' · ');
        const returnableRequired = (returnableContainerRequirements(o) || []).reduce((sum, item) => sum + item.count, 0);
        const returnableOutstanding = returnableAssetsForOrder(o).length;
        const returnableReturned = (state.returnableContainerAssets || []).filter(asset =>
          asset.status === 'available' && asset.lastOrderId === o.id && asset.returnedAt).length;
        const returnableStatus = returnableRequired > 0
          ? (returnableOutstanding > 0 ? `<div class="text-xs text-amber-700 mt-1">İade bidonu müşteride: ${returnableOutstanding} adet</div>`
            : (returnableReturned >= returnableRequired ? '<div class="text-xs text-olive-700 mt-1">İade bidonu geri alındı</div>'
              : '<div class="text-xs text-amber-700 mt-1">İade bidonu kaydı kontrol edilmeli</div>'))
          : '';
        const canEdit = true;
        const isDelivered = o.delivery === 'Teslim Edildi';
        const collectedTotal = getOrderCollected(o);
        const payments = HasatLogic.getOrderPayments(o);
        return `
          <tr class="${o.orderGroupId && orderParts(o).length > 1 ? 'order-part' : ''}">
            <td class="py-3 pr-4 font-medium">${escapeHtml(o.customer || '')}${customerNote ? ` <span class="text-xs text-[#60675e] font-normal">(${escapeHtml(customerNote)})</span>` : ''}${o.note ? `<div class="text-xs text-[#60675e] font-normal">${escapeHtml(o.note)}</div>` : ''}</td>
            <td class="py-3 px-3 text-[#60675e]">${escapeHtml(productLabel)} ${info.discountPct >= 0.05 ? `<span class="text-xs text-amberwarm-700 whitespace-nowrap">(${fmtPct(info.discountPct)} indirim)</span>` : ''}</td>
            <td class="py-3 px-3 text-right">${escapeHtml(qtyLabel)}</td>
            <td class="py-3 px-3">${escapeHtml(pkgLabel)} <span class="text-xs text-[#60675e]">(${fmtTRY(info.pkgCost)} · Kargo ${fmtTRY(info.ship)})</span>${returnableStatus}</td>
            <td class="py-3 px-3 space-y-1 text-xs">
              <div class="text-[#60675e]">Sipariş: ${escapeHtml(fmtDate(o.orderDate || (o.createdAt || '').slice(0, 10) || '—'))}</div>
              ${isDelivered ? `<span class="status-badge is-done">Teslim edildi</span><input type="date" aria-label="Teslim tarihi" data-order-delivery-date="${escapeHtml(o.id)}" value="${escapeHtml(o.deliveryDate || '')}" class="px-1.5 py-0.5 text-xs rounded border border-[#dcd9cf] bg-white" />` : `<span class="status-badge ${promiseText(o).includes('gecikti') ? 'is-due' : 'is-waiting'}">Teslim bekliyor</span>${promiseText(o) ? `<div class="promise-text">${escapeHtml(promiseText(o))}</div>` : ''}<button type="button" data-promise-order="${escapeHtml(o.id)}" class="text-xs text-olive-700 hover:underline">${HasatLogic.promisedDay(o) ? 'Tarihi değiştir' : 'Teslim tarihi ver'}</button>`}
            </td>
            <td class="py-3 px-3">
              <div class="font-semibold whitespace-nowrap">${fmtTRY(s)}</div>
              <span class="status-badge ${{ 'Ödendi': 'is-done', 'Kısmen Ödendi': 'is-partial' }[o.payment] || 'is-due'}">${escapeHtml(o.payment || 'Ödenmedi')}</span>
              ${s - collectedTotal > 0.004 ? `<div class="text-xs text-[#60675e] mt-1">Kalan: ${fmtTRY(s - collectedTotal)}</div>` : ''}
              <details class="row-details"><summary>Ödeme${payments.length ? ' (' + payments.length + ')' : ''}</summary>
              <select aria-label="Ödeme durumu" data-order-payment="${escapeHtml(o.id)}" class="px-2 py-1 text-xs rounded-lg border border-[#dcd9cf] bg-white">
                <option value="Ödenmedi" ${o.payment === 'Ödenmedi' ? 'selected' : ''}>Ödenmedi</option>
                <option value="Kısmen Ödendi" ${o.payment === 'Kısmen Ödendi' ? 'selected' : ''}>Kısmen Ödendi</option>
                <option value="Ödendi" ${o.payment === 'Ödendi' ? 'selected' : ''}>Ödendi</option>
              </select>
              <div class="text-xs text-[#60675e] mt-1">Tahsil edilen (₺)</div>
              <input type="number" min="0" max="${Number(o.saleTotal) || 0}" step="0.01" inputmode="decimal"
                data-order-collected="${escapeHtml(o.id)}" aria-label="Tahsil edilen tutar"
                value="${getOrderCollected(o).toFixed(2)}"
                class="mt-1 w-full max-w-[125px] px-2 py-1 text-xs rounded-lg border border-[#dcd9cf] bg-white" />
              ${payments.length ? `<div class="text-xs text-[#60675e] mt-2"><strong>Tahsilat geçmişi</strong>${payments.map(p => `<div>${escapeHtml(p.date ? fmtDate(p.date) : 'Tarihsiz')} · <strong>${fmtTRY(p.amount)}</strong>${p.note ? ' · ' + escapeHtml(p.note) : ''}</div>`).join('')}</div>` : ''}
              </details>
            </td>
            <td class="py-3 px-3 text-right font-semibold ${info.net === null ? 'text-amber-700' : (info.net >= 0 ? 'text-olive-800' : 'text-red-700')}">${info.net === null ? 'Maliyet eksik' : fmtTRY(info.net)}${isDelivered ? '' : '<div class="text-xs font-normal text-[#60675e]">tahmini</div>'}</td>
            <td class="row-actions py-3 pl-3 text-right">
              <div class="row-acts"><div class="row-main">
              ${returnableOutstanding > 0 ? `<button type="button" data-returnable-container-order="${escapeHtml(o.id)}" class="row-cta">Bidon iade alındı</button>` : ''}
              ${isDelivered ? '' : `<button type="button" data-deliver-order="${escapeHtml(o.id)}" class="row-cta is-primary">Teslim et</button>`}
              ${!o.orderGroupId && s - collectedTotal > 0.004 ? `<button type="button" data-add-payment="${escapeHtml(o.id)}" class="row-cta">Tahsilat ekle</button>` : ''}
              </div>
              <button type="button" class="row-menu-btn" popovertarget="orderMenu-${escapeHtml(o.id)}" aria-label="${escapeHtml(o.customer || 'Müşteri')} siparişi, diğer işlemler" title="Diğer işlemler"><span aria-hidden="true">⋯</span></button>
              <div id="orderMenu-${escapeHtml(o.id)}" class="row-menu" popover>
                <p>${escapeHtml(o.customer || 'Müşteri belirtilmemiş')} · ${fmtTRY(s)}</p>
                <button type="button" data-order-detail="${escapeHtml(o.id)}">Detay</button>
                ${canEdit ? `<button type="button" data-edit-order="${escapeHtml(o.id)}">Düzenle</button>` : ''}
                ${isDelivered ? `<button type="button" data-return-order="${escapeHtml(o.id)}">İade al</button>` : ''}
                ${isDelivered && o.orderGroupId ? `<button type="button" data-undo-delivery="${escapeHtml(o.id)}">Teslimi geri al</button>` : ''}
                <button type="button" data-copy-order="${escapeHtml(o.id)}">Fişi kopyala</button>
                <button type="button" data-print-order="${escapeHtml(o.id)}">Yazdır / PDF</button>
                <button type="button" data-del-order="${escapeHtml(o.id)}" class="is-danger">Sil</button>
              </div></div>
            </td>
          </tr>
        `;
      };
      tbody.innerHTML = shownSections.map(section => (section.parts ? orderGroupRow(section) : '') + section.rows.map(orderRow).join('')).join('') || '<tr><td colspan="9" class="py-4 text-sm text-[#60675e]">Bu dönemde sipariş yok.</td></tr>';
      renderOrderReturns();
      renderAnalyticsSummary();
    }

    document.getElementById('orderMoreBtn').addEventListener('click', () => { orderPage.limit += ORDER_PAGE_SIZE; renderOrders(); });

    const addReturnableContainerBtn = document.getElementById('addReturnableContainerBtn');
    if (addReturnableContainerBtn) addReturnableContainerBtn.addEventListener('click', addReturnableContainerAsset);

    document.getElementById('addCustomerBtn').addEventListener('click', () => { setModalOpen('customerModal', true); });
    document.getElementById('closeCustomerBtn').addEventListener('click', () => { setModalOpen('customerModal', false); });
    document.getElementById('customerForm').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('newCustomerName').value.trim();
      const note = document.getElementById('newCustomerNote').value.trim();
      if (!name) return;
      // Siparişler müşteriye adıyla bağlıdır; aynı adla ikinci kayıt alacakları birbirine karıştırır.
      const sameName = (state.customers || []).find(customer => String(customer.name || '').trim().toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'));
      if (sameName) { showToast('Bu adla kayıtlı bir müşteri var. Listeden seçin veya ayırt edici bir ad yazın.'); return; }
      const phone = document.getElementById('newCustomerPhone').value.trim(), address = document.getElementById('newCustomerAddress').value.trim();
      if (phone && !HasatLogic.normalizePhone(phone)) { showToast('Telefon numarası tanınmadı. Örnek: 0532 123 45 67'); return; }
      state.customers.push({ id: 'c_' + Date.now(), name, note, ...(phone && { phone }), ...(address && { address }) });
      saveState();
      renderCustomerSelect(name);
      renderAll();
      e.target.reset();
      setModalOpen('customerModal', false);
      showToast('Müşteri kaydedildi.');
    });
    
    

  // Müşteri iadesi: satılabilir ürün aynı partiye ve ambalaj stoğuna döner, satılamayan ürün fire kaydı olur.

  const packageCountOf = (state, order) => (line, qty) => calcOrderPkgCost(state, line.product || order.product, qty, line.pkg).count;

  // İadeden önce: siparişin kalemleri ve stok izi olmadığı için partisi kullanıcıya sorulacak olanlar.
  function returnSource(state, orderId) {
    const order = findOrder(state, orderId);
    if (!order || order.delivery !== 'Teslim Edildi') return refuse('');
    if (hasOutstandingReturnableContainersForOrder(state, order)) return refuse('Bu siparişin iade bidonu müşteride görünüyor. Önce “Bidon iade alındı” kaydını yapın.');
    const lines = orderLinesOf(order), untraced = [];
    try {
      HasatLogic.splitOrderForReturn(order, lines.map(line => line.qty), { stockQtyOf: line => orderLineStockQty(state, line),
        untracedMovement: (line, qty) => { untraced.push(line); return { stockId: 'deneme', qty }; } });
    } catch (error) { return refuse(error.message); }
    const toAsk = (order.stockDeducted === true ? untraced : []).map(line => ({ line, batches: getStockMatches(state, line.productId || line.product || order.product) }));
    const noBatch = toAsk.find(item => !item.batches.length);
    if (noBatch) return refuse((noBatch.line.product || order.product) + ' için iadenin bağlanacağı stok partisi yok. Önce bu ürünün tedarik kaydını ekleyin.');
    return { ok: true, order, lines, untraced: toAsk };
  }

  // batches: partisi bilinmeyen ürünün anahtarı → seçilen stok partisinin kimliği.
  function returnItems(state, orderId, quantities, { resellable, date, reason, batches = new Map() }) {
    return change(state, book => {
      const index = book.orders.findIndex(item => item.id === orderId), order = book.orders[index];
      if (!order || order.delivery !== 'Teslim Edildi') return refuse('');
      const tracked = order.stockDeducted === true, lines = orderLinesOf(order), countOf = packageCountOf(book, order);
      const problem = deliveryQuantityProblem(book, lines, quantities);
      if (problem) return refuse(problem.replace('teslim edilen miktarı', 'iade miktarını').replace('teslim edilen miktar', 'iade miktarı'));
      const broken = lines.find((line, i) => quantities[i] > 0 && line.productId !== 'prd_walnut' && line.product !== 'Ceviz' &&
        countOf(line, quantities[i]) + countOf(line, Number(line.qty) - quantities[i]) !== countOf(line, line.qty));
      if (broken) return refuse((broken.product || 'Ürün') + ' için iade miktarı tam ambalaj olmalıdır (' + broken.pkg + ').');
      const untracedMovement = (line, qty) => {
        if (!tracked) return { stockId: 'stok-dışı', qty, cost: 0 };
        const batch = book.stock.find(item => item.id === batches.get(line.productId || line.product));
        return batch ? { stockId: batch.id, productId: batch.productId || line.productId || null, name: batch.name, category: batch.category, cost: Number(batch.cost) || 0, qty,
          procurementId: batch.procurementId || null, batchCode: batch.batchCode || null, batchName: batch.batchName || batch.name || null, procurementDate: batch.procurementDate || null, supplier: batch.supplier || null } : null;
      };
      let parts;
      try { parts = HasatLogic.splitOrderForReturn(order, quantities, { date, stockQtyOf: line => orderLineStockQty(book, line), packageCountOf: countOf, untracedMovement }); }
      catch (error) { return refuse(error.message); }

      const stamp = recordStamp(), restored = tracked && resellable ? parts.returnedLines.flatMap(item => item.stockMovements) : [];
      const undo = { order: structuredClone(order), index, restored: structuredClone(restored), packages: [], wasteLogs: [], expenseId: '', kept: null };
      if (restored.length && !restoreOrderStockMovements(book, restored)) return refuse('İade edilen ürünün stok partisi doğrulanamadı; hiçbir kayıt değişmedi.');
      const summary = [];
      parts.returnedLines.forEach((item, i) => {
        const { line, qty } = item, count = returnedPackageCount(book, order, item);
        summary.push((line.product || order.product) + ' ' + num(qty, 3) + ' ' + (line.qtyUnit || productSaleUnit(book, line.product || order.product)) + (line.pkg ? ' (' + line.pkg + ')' : ''));
        if (!tracked) return;
        if (!resellable) { undo.wasteLogs.push(returnedAsWaste(book, order, item, count, date, 'w_' + stamp + '_' + i)); return; }
        if (count > 0) { addPackages(book, line.pkg, count); undo.packages.push([line.pkg, count]); }
      });
      const shipping = Number(order.shippingCost) || 0;
      // Tüm sipariş iade edilirse satış kalkar, ama ödenmiş kargo gerçek bir giderdir ve kaybolmaz.
      if (!parts.kept && shipping > 0) {
        book.operatingExpenses = book.operatingExpenses || [];
        undo.expenseId = 'expense_' + stamp;
        book.operatingExpenses.push({ id: undo.expenseId, date, name: 'İade edilen siparişin kargosu', amount: shipping, note: order.customer || '' });
      }
      if (parts.kept) undo.kept = { mark: orderMark(parts.kept), paymentIds: (parts.kept.payments || []).map(row => row.id) };
      book.customerReturns = [{ id: 'ret_' + stamp, orderId, orderDate: order.orderDate || '', date, customer: order.customer || '', summary: summary.join(' + '), amount: parts.amount, refund: parts.refund, resellable,
        stockChanged: tracked, full: !parts.kept, reason: String(reason || '').trim().slice(0, 100), undo }, ...(Array.isArray(book.customerReturns) ? book.customerReturns : [])];
      book.orders.splice(index, 1, ...(parts.kept ? [parts.kept] : []));
      return done('İade: ' + money(parts.amount) + ' satıştan düştü' + (parts.refund > 0 ? '; müşteriye geri ödenen ' + money(parts.refund) : '') +
        (!tracked ? '. Stok değişmedi.' : resellable ? '. Ürün stoğa döndü.' : '. Ürün fireye yazıldı.'));
    });
  }

  function returnedPackageCount(state, order, { line, packageCount }) {
    const pack = productPackageDefinition(state, line.productId || line.product || order.product, line.pkg || '', { includeInactive: true });
    const returnable = line.packageReturnableSnapshot === true || !!(pack && pack.returnable) || HasatLogic.isReturnableContainer(line.pkg || '');
    const isPackaging = !!line.pkg && line.pkg !== 'Ambalajsız' && (line.packageIsPackagingSnapshot === undefined ? !(pack && pack.isPackaging === false) : line.packageIsPackagingSnapshot === true);
    return isPackaging && !returnable ? packageCount : 0;
  }

  // Stok zaten satışta düşmüştü; çıkış hareketi siparişten fire kaydına taşınır, stok ikinci kez düşmez.
  function returnedAsWaste(book, order, { line, qty, stockMovements, packageCost }, count, date, id) {
    const product = line.product || order.product, unit = line.qtyUnit || productSaleUnit(book, product);
    const definition = productCatalogEntry(book, line.productId || product, { includeArchived: true });
    const productCost = stockMovements.reduce((sum, row) => sum + Number(row.qty) * (Number(row.cost) || 0), 0);
    const factor = Number(line.saleToStockFactorSnapshot) || (definition && definition.id === 'prd_oil' ? Number(book.oilKgPerLiter) : Number(definition && definition.saleToStockFactor)) || 1;
    const log = {
      id, date, type: 'Fire', personName: (order.customer || 'Müşteri') + ' (iade)', product, productId: definition ? definition.id : null,
      saleUnitSnapshot: unit, saleToStockFactorSnapshot: factor, stockUnitSnapshot: definition ? definition.stockUnit : 'kg',
      package: count > 0 ? line.pkg : 'Ambalajsız', packageCount: count, qty, qtyUnit: unit,
      stockQty: Number(stockMovements.reduce((sum, row) => sum + Number(row.qty), 0).toFixed(3)),
      costImpact: Number((productCost + packageCost).toFixed(2)), productCostImpact: Number(productCost.toFixed(2)), packageCostImpact: packageCost,
      stockMovements: stockMovements.map(row => ({ ...row }))
    };
    book.wasteLogs = [log, ...(book.wasteLogs || [])];
    return { id, mark: wasteMark(log) };
  }

  // İadeyi geri alma: iade edilen miktar, tutar, ambalaj ve fire kaydı birebir eski hâline döner.
  // İadeden sonra ilgili kayıt değiştiyse tahmin yürütülmez, işlem durur.
  function movementMark(rows) {
    return (rows || []).reduce((map, row) => ({ ...map, [row.stockId]: Number(((map[row.stockId] || 0) + Number(row.qty)).toFixed(3)) }), {});
  }
  function orderMark(order) {
    return JSON.stringify([order.delivery, Number(order.saleTotal), orderLinesOf(order).map(line => [line.product, line.pkg || '', Number(line.qty)]), Object.entries(movementMark(order.stockMovements)).sort()]);
  }
  function wasteMark(log) {
    return JSON.stringify([log.product, Number(log.qty), Number(log.packageCount), Object.entries(movementMark(log.stockMovements)).sort()]);
  }

  function undoReturn(state, returnId) {
    return change(state, book => {
      const record = (book.customerReturns || []).find(item => item.id === returnId), undo = record && record.undo;
      if (!undo) return refuse('');
      const stop = message => refuse('İade geri alınamadı: ' + message + ' Hiçbir kayıt değişmedi.');
      const index = book.orders.findIndex(item => item.id === record.orderId), current = book.orders[index];
      if (undo.kept ? !current || orderMark(current) !== undo.kept.mark : current) return stop('sipariş iadeden sonra değişmiş. Aynı siparişte daha yeni bir iade varsa önce onu geri alın.');
      const batchOf = id => book.stock.find(item => item.id === id), needs = Object.entries(movementMark(undo.restored));
      if (needs.some(([id, qty]) => !(Number((batchOf(id) || {}).qty) + 0.0005 >= qty))) return stop('stoğa dönen ürün yeniden satılmış veya partisi değişmiş.');
      const packs = undo.packages.reduce((map, [name, count]) => ({ ...map, [name]: (map[name] || 0) + count }), {});
      if (Object.entries(packs).some(([name, count]) => !(Number(book.pkgStock[name]) >= count))) return stop('stoğa dönen ambalaj yeniden kullanılmış.');
      const logs = undo.wasteLogs.map(item => ({ ...item, log: (book.wasteLogs || []).find(log => log.id === item.id) }));
      if (logs.some(item => !item.log || wasteMark(item.log) !== item.mark)) return stop('iadenin fire kaydı sonradan düzenlenmiş.');

      const restored = structuredClone(undo.order);
      for (const [id, qty] of needs) { const batch = batchOf(id); batch.qty = Math.max(0, Number((Number(batch.qty) - qty).toFixed(3))); }
      for (const [name, count] of Object.entries(packs)) book.pkgStock[name] -= count;
      book.wasteLogs = (book.wasteLogs || []).filter(log => !undo.wasteLogs.some(item => item.id === log.id));
      if (undo.expenseId) book.operatingExpenses = (book.operatingExpenses || []).filter(item => item.id !== undo.expenseId);
      if (current) {
        // İadeden sonra yazılan not, tarih ve tahsilatlar korunur.
        for (const key of ['customer', 'note', 'shippingCost', 'orderDate', 'deliveryDate', 'paymentTerm', 'dueDate']) if (key in current) restored[key] = current[key];
        for (const row of HasatLogic.getOrderPayments(current).filter(row => !undo.kept.paymentIds.includes(row.id))) {
          HasatLogic.setOrderCollected(restored, HasatLogic.getOrderCollected(restored) + Number(row.amount), row);
        }
        book.orders[index] = restored;
      } else book.orders.splice(Math.min(undo.index, book.orders.length), 0, restored);
      book.customerReturns = book.customerReturns.filter(item => item.id !== returnId);
      return done('İade geri alındı; sipariş, tahsilat ve stok iade öncesine döndü.');
    });
  }

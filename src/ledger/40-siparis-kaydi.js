  // Sipariş ekleme, düzeltme ve birleştirme.

  const newOrderId = () => 'o_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);

  // Kalemlere bakmadan önce formun kendisi denetlenir; ilk eksik söylenir.
  function orderRequestProblem(state, request) {
    if (!request.customer) return refuse('Siparişi kaydetmeden önce müşteri seçin.');
    if (request.deliveryMode === 'partial') {
      const problem = deliveryQuantityProblem(state, request.lines, request.deliverNow, true);
      if (problem) return refuse(problem);
    }
    if (request.payment === 'Kısmen Ödendi' && (!Number.isFinite(request.partialCollected) || request.partialCollected <= 0)) {
      return refuse('Kısmi ödeme seçildi. Tahsil edilen tutarı sıfırdan büyük girin.', 'collected');
    }
    if (request.promisedDate && request.promisedDate < request.orderDate) return refuse('Söz verilen teslim tarihi sipariş tarihinden önce olamaz.');
    if (!Number.isFinite(request.shippingCost) || request.shippingCost < 0) return refuse('Nakliye gideri sıfır veya pozitif, geçerli bir sayı olmalıdır.');
    return request.lines.length ? null : refuse('En az bir sipariş kalemi ekleyin.');
  }

  // Formdaki kalemi kayda çevirir: o günkü birim, çevrim katsayısı, liste fiyatı ve ambalaj maliyeti satırda sabitlenir.
  function orderLineRecord(state, line, source) {
    const definition = productCatalogEntry(state, line.productId || line.product, { includeArchived: true });
    const qty = Number(line.qty), unitPrice = Number(line.unitPrice);
    const step = definition ? Number(definition.quantityStep) || 1 : 1;
    const validStep = Number.isFinite(qty) && Math.abs(qty / step - Math.round(qty / step)) < 0.000001;
    if (!line.product || !Number.isFinite(qty) || qty <= 0 || !validStep || !definition) {
      return refuse('Ürün, miktar ve ürün tanımındaki miktar adımı birbiriyle uyumlu olmalıdır.');
    }
    if (line.unitPrice === '' || line.unitPrice === null || !Number.isFinite(unitPrice) || unitPrice < 0) {
      return refuse('Birim satış fiyatı sıfır veya pozitif, geçerli bir sayı olmalıdır.');
    }
    const original = source.lines[line.sourceIndex] || null;
    const sameAmount = !!original && Math.abs((Number(original.qty) || 0) - qty) < 0.000001 && String(original.pkg || '') === String(line.pkg || '');
    const samePackage = sameAmount && String(original.productId || original.product || source.order.product) === String(definition.id);
    const chosen = productPackageDefinition(state, definition.id, line.pkg);
    const pkg = calcOrderPkgCost(state, line.product, qty, line.pkg);
    // Yeni siparişte ambalaj maliyeti satış günündeki fiyattır. Düzeltmede değişmeyen kalem eski maliyetini korur;
    // maliyeti satır satır yazılmamış eski siparişte ise siparişin eski toplamı geçerli kalır.
    const pkgCostSnapshot = !source.editing ? pkg.totalPkg
      : source.costsRecorded
        ? (sameAmount && String(original.product || source.order.product) === String(line.product) ? Number(original.pkgCostSnapshot) : pkg.totalPkg)
        : (line.pkgCostSnapshot !== undefined && line.pkgCostSnapshot !== null ? Number(line.pkgCostSnapshot) : null);
    const record = {
      ...line,
      productId: definition.id,
      qty: Number(qty.toFixed(3)),
      qtyUnit: definition.saleUnit,
      saleUnitSnapshot: definition.saleUnit,
      saleToStockFactorSnapshot: Number(definition.id === 'prd_oil' ? state.oilKgPerLiter : definition.saleToStockFactor) || 1,
      stockUnitSnapshot: definition.stockUnit,
      listUnitPriceSnapshot: Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(state, line.product, line.pkg, qty),
      pkg: definition.id === 'prd_walnut' ? '' : line.pkg,
      packageIsPackagingSnapshot: samePackage && original.packageIsPackagingSnapshot !== undefined
        ? original.packageIsPackagingSnapshot === true
        : !!(chosen ? chosen.isPackaging !== false : line.pkg && line.pkg !== 'Ambalajsız'),
      packageReturnableSnapshot: samePackage && original.packageReturnableSnapshot !== undefined
        ? original.packageReturnableSnapshot === true
        : !!(chosen && chosen.returnable || HasatLogic.isReturnableContainer(line.pkg)),
      pkgCount: pkg.count,
      pkgCostSnapshot
    };
    delete record.deliverNow;
    delete record.sourceIndex;
    if (definition.id === 'prd_oil') record.effectiveQty = record.qty;
    return { ok: true, line: record };
  }

  function dayNumber(key) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return NaN;
    const [y, m, d] = key.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  }

  // Birleştirme yalnız kullanıcı isterse yapılır; aynı gün, yoksa bir gün önceki teslim edilmiş sipariş önerilir.
  // Bekleyen veya parçalı siparişler önerilmez; yoksa teslimat ilerlemesi karışırdı.
  function recentOrderToMerge(state, { customer, orderDate, dealerSale }) {
    const nameKey = value => String(value || '').trim().toLocaleLowerCase('tr-TR'), wanted = nameKey(customer), newDay = dayNumber(orderDate);
    const find = daysAgo => state.orders.findIndex(item => {
      if (dealerSale ? (!item.dealerSale || nameKey(item.dealerName) !== wanted) : !!item.dealerSale) return false;
      if (nameKey(item.customer) !== wanted) return false;
      if (item.delivery !== 'Teslim Edildi' || item.orderGroupId || !item.stockDeducted) return false;
      return newDay - dayNumber(item.orderDate || (item.createdAt || '').slice(0, 10)) === daysAgo;
    });
    const sameDay = find(0), index = sameDay >= 0 ? sameDay : find(1);
    return index >= 0 ? { index, order: state.orders[index], sameDay: sameDay >= 0 } : null;
  }

  // Tahsil edilen toplam: düzeltmede yazılan tutar geçerlidir, birleştirmede önceki tahsilata eklenir.
  function orderCollection(request, saleTotal, incomingTotal, alreadyCollected) {
    const paidOf = total => request.payment === 'Ödendi' ? total : (request.payment === 'Kısmen Ödendi' ? request.partialCollected : 0);
    const amount = request.editing ? paidOf(saleTotal) : Math.min(saleTotal, alreadyCollected + paidOf(incomingTotal));
    if (!Number.isFinite(amount) || amount < 0 || amount > saleTotal + 0.005) return refuse('Tahsil edilen tutar sipariş toplamı ile uyumlu olmalıdır.');
    if (request.payment === 'Kısmen Ödendi' && (amount <= 0 || amount + 0.005 >= saleTotal)) {
      return refuse(request.editing
        ? 'Kısmi ödeme, sipariş toplamından düşük olmalıdır. Tamamı tahsil edildiyse Ödendi seçin.'
        : 'Kısmi ödeme tutarı, mevcut tahsilatla birlikte sipariş toplamından düşük olmalıdır. Tamamı tahsil edildiyse Ödendi seçin.', 'collected');
    }
    return { ok: true, amount, payment: amount + 0.005 >= saleTotal ? 'Ödendi' : (amount > 0 ? 'Kısmen Ödendi' : 'Ödenmedi') };
  }

  // Düzeltmede yazılan tarih geçerlidir; birleştirmede önceki siparişin tarihi korunur.
  function orderDates(request, oldOrder) {
    const saved = oldOrder && oldOrder.orderDate || '';
    const orderDate = request.editing && request.typedOrderDate ? request.typedOrderDate : saved || request.orderDate;
    const start = oldOrder && (oldOrder.mergeWindowStart || saved) || request.orderDate;
    const end = oldOrder && (oldOrder.mergeWindowEnd || saved) || request.orderDate;
    if (request.editing && start === end) return { orderDate, mergeWindowStart: orderDate, mergeWindowEnd: orderDate };
    const added = request.editing ? orderDate : request.orderDate;
    return { orderDate, mergeWindowStart: [start, added].sort()[0], mergeWindowEnd: [end, added].sort()[1] };
  }

  function buildOrder(state, request, lines, oldOrder) {
    const joined = oldOrder && !request.editing ? oldOrder : null; // birleştirilen önceki sipariş
    const incomingTotal = Number(lines.reduce((sum, line) => sum + (Number(line.qty) || 0) * (Number(line.unitPrice) || 0), 0).toFixed(2));
    const saleTotal = Number(((joined ? Number(joined.saleTotal) || 0 : 0) + incomingTotal).toFixed(2));
    const collection = orderCollection(request, saleTotal, incomingTotal, oldOrder ? HasatLogic.getOrderCollected(oldOrder) : 0);
    if (!collection.ok) return collection;
    const incomingPkgCost = lines.reduce((sum, line) => sum + (Number.isFinite(Number(line.pkgCostSnapshot))
      ? Math.max(0, Number(line.pkgCostSnapshot)) : calcOrderPkgCost(state, line.product, line.qty, line.pkg).totalPkg), 0);
    // Satır maliyeti yazılmamış eski siparişin toplamı, yalnız düzeltildi diye yeniden hesaplanmaz.
    const pkgCost = request.editing && oldOrder && !lines.every(line => isRecordedCost(line.pkgCostSnapshot))
      ? (Number(oldOrder.pkgCost) || 0) : (joined ? Number(joined.pkgCost) || 0 : 0) + incomingPkgCost;
    const allLines = joined ? [...orderLinesOf(joined), ...lines] : lines, first = allLines[0];
    const firstProduct = productCatalogEntry(state, first.product, { includeArchived: true }) || {};
    const dates = orderDates(request, oldOrder), delivered = request.deliveryMode !== 'none';
    const order = {
      ...(oldOrder || {}),
      id: oldOrder ? oldOrder.id : newOrderId(),
      customer: request.customer,
      note: request.editing ? request.note : [oldOrder && oldOrder.note, request.note].filter(Boolean).join(' | ').slice(0, 200),
      lines: allLines,
      product: first.product,
      productId: first.productId || firstProduct.id || null,
      qty: Number(first.qty) || 0,
      qtyUnit: first.qtyUnit || productSaleUnit(state, first.product),
      saleUnitSnapshot: first.saleUnitSnapshot || first.qtyUnit || productSaleUnit(state, first.product),
      saleToStockFactorSnapshot: Number(first.saleToStockFactorSnapshot) || 1,
      stockUnitSnapshot: first.stockUnitSnapshot || firstProduct.stockUnit || 'kg',
      pkg: first.product === 'Ceviz' ? 'Ambalaj seçimi yok' : (first.pkg || 'Standart'),
      pkgCount: allLines.reduce((sum, line) => sum + (Number(line.pkgCount) || 0), 0),
      pkgCost,
      shippingCost: (joined ? Number(joined.shippingCost) || 0 : 0) + request.shippingCost,
      ...dates,
      deliveryDate: delivered ? (request.deliveryDate || (oldOrder && oldOrder.deliveryDate) || request.orderDate) : '',
      delivery: delivered ? 'Teslim Edildi' : 'Teslim Edilmedi',
      payment: collection.payment,
      saleTotal,
      collectedAmount: Number(collection.amount.toFixed(2)),
      discountPct: 0,
      stockDeducted: oldOrder ? !!oldOrder.stockDeducted : false,
      createdAt: oldOrder && oldOrder.createdAt ? oldOrder.createdAt : request.now.toISOString(),
      ...(request.dealerMeta || {})
    };
    if (!delivered) order.awaitingDelivery = true; else delete order.awaitingDelivery;
    if (request.promisedDate) order.promisedDate = request.promisedDate;
    else if (request.deliveryMode !== 'full') delete order.promisedDate;
    HasatLogic.setOrderCollected(order, collection.amount,
      { date: request.editing ? HasatLogic.toLocalDateKey(request.now) : request.orderDate }, oldOrder);
    HasatLogic.applyOrderHeaderSummary(order);
    return { ok: true, order };
  }

  // Yeni sipariş, düzeltme ve birleştirme. Verilen kayda dokunmaz; üç yanıttan biri döner:
  // { ok: false, message, field }: kaydedilmedi, gerekçesi budur.
  // { ok: false, ask: { order, sameDay } }: önceki siparişe eklensin mi diye kullanıcıya sorulmalı.
  // { ok: true, state, message, order, remaining, outcome }: yeni kayıt; outcome 'new', 'edited' veya 'merged'.
  function placeOrder(state, input) {
    const now = input.now || new Date(), deliveryMode = input.deliveryMode, lines = Array.isArray(input.lines) ? input.lines : [];
    const request = {
      ...input, now, lines,
      editing: !!input.editingOrderId,
      customer: String(input.customer || '').trim(),
      note: String(input.note || '').trim().slice(0, 100),
      deliverNow: lines.map(line => Number(line.deliverNow) || 0),
      payment: ['Kısmen Ödendi', 'Ödendi'].includes(input.payment) ? input.payment : 'Ödenmedi',
      partialCollected: Number(input.partialCollected),
      shippingCost: Number(input.shippingCost),
      orderDate: input.typedOrderDate || HasatLogic.toLocalDateKey(now),
      promisedDate: deliveryMode === 'full' ? '' : input.promisedDate
    };
    const problem = orderRequestProblem(state, request);
    if (problem) return problem;

    let index = request.editing ? state.orders.findIndex(item => item.id === input.editingOrderId) : -1;
    const edited = index >= 0 ? state.orders[index] : null, editedLines = edited ? orderLinesOf(edited) : [];
    const source = {
      editing: request.editing, order: edited, lines: editedLines,
      costsRecorded: editedLines.length > 0 && editedLines.every(line => isRecordedCost(line.pkgCostSnapshot))
    };
    const records = [];
    for (const line of lines) {
      const result = orderLineRecord(state, line, source);
      if (!result.ok) return result;
      records.push(result.line);
    }

    let outcome = edited ? 'edited' : 'new';
    const recent = !edited && deliveryMode === 'full'
      ? recentOrderToMerge(state, { ...request, dealerSale: !!(input.dealerMeta && input.dealerMeta.dealerSale) }) : null;
    if (recent) {
      const answer = input.mergeAnswer;
      if (!answer || answer.id !== recent.order.id) return { ok: false, message: '', ask: { order: recent.order, sameDay: recent.sameDay } };
      if (answer.merge) { index = recent.index; outcome = 'merged'; }
    }

    const book = structuredClone(state), oldOrder = index >= 0 ? book.orders[index] : null;
    const savedDate = oldOrder && oldOrder.orderDate || '';
    const built = buildOrder(book, request, records, oldOrder);
    if (!built.ok) return built;
    let order = built.order, remaining = null;
    if (oldOrder && oldOrder.stockDeducted) {
      if (!applyOrderStockDelta(book, oldOrder, 1).ok) return refuse('Eski siparişin stok hareketi geri alınamadı; kayıt değiştirilmedi.');
      // Yeni kayıt eskisinden kopyalandı; eski düşüm işareti silinir ki kalemler stoktan bir kez düşsün.
      order.stockDeducted = false;
      delete order.stockMovements;
    }
    if (deliveryMode === 'partial') {
      const parts = splitForDelivery(book, order, request.deliverNow, order.deliveryDate);
      order = parts.delivered;
      remaining = parts.remaining;
    }
    if (deliveryMode === 'none') {
      order.stockDeducted = false;
      delete order.stockMovements;
    } else {
      const moved = applyOrderStockDelta(book, order, -1);
      if (!moved.ok) return refuse(moved.message);
    }
    if (oldOrder) book.orders[index] = order; else book.orders.unshift(order);
    if (remaining) book.orders.splice(book.orders.indexOf(order) + 1, 0, remaining);
    // Parçalı teslimatın kayıtları tek siparişe aittir; düzeltilen sipariş tarihi hepsine yazılır.
    if (request.editing && order.orderDate !== savedDate) orderParts(book, order).forEach(part => { part.orderDate = order.orderDate; });
    return { ok: true, state: book, order, remaining, outcome, message: orderSavedText(state, request, outcome, !!remaining) };
  }

  function orderSavedText(state, request, outcome, split) {
    const dealer = !!(request.dealerMeta && request.dealerMeta.dealerSale), estimate = estimateOrder(state, request);
    const text = split ? 'Teslim edilen kısım stoktan düşüldü; kalan kısım bekleyen teslimat olarak kaydedildi.'
      : request.deliveryMode === 'none' ? 'Sipariş, teslim bekliyor olarak kaydedildi; stok düşülmedi.'
        : outcome === 'new' ? (dealer ? 'Bayi net satışı sipariş olarak kaydedildi.' : 'Sipariş kaydedildi; stok güncellendi.')
          : outcome === 'merged' ? (dealer ? 'Bayi net satışı, bayinin önceki siparişine eklendi.' : 'Kalemler, müşterinin önceki siparişine eklendi.')
            : dealer ? 'Bayi satışı düzeltildi; stok ve tutar güncellendi.' : 'Sipariş güncellendi.';
    return text + (estimate.known && estimate.profit < -0.005 ? ' Dikkat: bu satış ' + money(-estimate.profit) + ' zararına.' : '');
  }

  // Kaydedilmemiş siparişin tahmini kârı; kayıttaki miktar çevrimi, FIFO sırası ve ambalaj hesabıyla aynıdır.
  function estimateOrder(state, { lines, shippingCost, editingOrderId }) {
    const editing = editingOrderId ? findOrder(state, editingOrderId) : null;
    return HasatLogic.estimateOrderProfit({
      stock: state.stock, shipping: Number(shippingCost) || 0, returned: editing && editing.stockDeducted ? editing.stockMovements : [],
      lines: lines.map(line => {
        const reference = line.productId || line.product, pack = calcOrderPkgCost(state, line.product, line.qty, line.pkg), saved = editing && Number.isFinite(line.pkgCostSnapshot);
        const packageCost = saved ? line.pkgCostSnapshot : pack.totalPkg, spent = pack.packageKey && !pack.returnable && pack.count > 0;
        return { product: productStockReference(state, reference), label: productCatalogEntry(state, reference, { includeArchived: true })?.name || line.product, qty: Number(line.qty) || 0, stockQty: orderLineStockQty(state, line),
          revenue: (Number(line.qty) || 0) * (Number(line.unitPrice) || 0), packageLabel: line.pkg, packageCost: spent && !(packageCost > 0) ? null : packageCost };
      })
    });
  }

  // Kayıtlı siparişin düzenleme taslağı: formun ve bayi satışı düzeltmesinin başlangıç değerleri.
  function orderDraft(state, order) {
    if (hasOutstandingReturnableContainersForOrder(state, order)) return refuse('Bu siparişteki 80L iade bidonu henüz müşteride. Önce bidon iadesini kaydedin; sonra siparişi düzenleyebilirsiniz.');
    const saved = orderLinesOf(order), qtyOf = line => Number(line.qty) || Number(order.qty) || 1;
    // Fiyatı yazılmamış eski kalem, toplamın açıklanmayan kısmını alır; toplam tamsa 0 TL hediye fiyatıdır.
    const unpriced = (Number(order.saleTotal) || 0) - saved.reduce((sum, line) => sum + qtyOf(line) * (Number(line.unitPrice) || 0), 0);
    const lines = saved.map((line, sourceIndex) => {
      const product = line.product || order.product, qty = qtyOf(line), pkg = line.pkg || '';
      const unitPrice = Number(line.unitPrice) || (unpriced > 0.01 ? unpriced / Math.max(1, qty) : 0);
      return { ...line, sourceIndex, product, qty, qtyUnit: line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg'), pkg, unitPrice,
        listUnitPriceSnapshot: Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(state, product, pkg, qty), discountPct: unitPrice === 0 ? 100 : Number(line.discountPct) || 0 };
    });
    return { ok: true, lines, customer: order.customer || '', note: order.note || '', payment: order.payment || 'Ödenmedi',
      partialCollected: HasatLogic.getOrderCollected(order).toFixed(2), shippingCost: order.shippingCost || 0,
      typedOrderDate: order.orderDate || (order.createdAt || '').slice(0, 10), deliveryDate: order.deliveryDate || '', promisedDate: HasatLogic.promisedDay(order),
      deliveryMode: order.delivery === 'Teslim Edildi' ? 'full' : 'none' };
  }

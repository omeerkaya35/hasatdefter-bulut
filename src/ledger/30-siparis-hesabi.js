  // Siparişin stok hareketi, teslimat miktarı ve kârı.

  function orderLinesOf(order) {
    if (Array.isArray(order.lines) && order.lines.length) return order.lines;
    return [{ product: order.product, qty: order.qty, pkg: order.pkg, effectiveQty: order.effectiveQty }];
  }

  // Satış, ürün teslim edilince (konsinyede bayi satışı bildirince) doğar; bütün ekranlar ciro ve alacakta bu tek kuralı kullanır.
  // Konsinye satırları kayıttan türetilir: kayıtta yoktur, kimlikleriyle sipariş aranmaz.
  function salesOrders(state) {
    return HasatLogic.salesRecords(state).filter(order => order.delivery === 'Teslim Edildi');
  }

  function orderParts(state, order) {
    return order.orderGroupId ? state.orders.filter(item => item.orderGroupId === order.orderGroupId) : [order];
  }

  // sign -1 stoktan düşer, 1 geri koyar. { ok, message } döner; olmazsa hiçbir şey değişmez.
  function applyOrderStockDelta(state, order, sign) {
    if (!order || (sign !== 1 && sign !== -1)) return { ok: false, message: '' };
    // Make repeated delivery/edit/delete callbacks idempotent.
    if (sign > 0 && order.stockDeducted !== true) return { ok: true };
    if (sign < 0 && order.stockDeducted === true) return { ok: true };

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
    const fail = message => { rollback(); return { ok: false, message }; };

    try {
      if (sign > 0 && hasOutstandingReturnableContainersForOrder(state, order)) {
        return fail('Bu siparişin iade bidonu hâlâ müşteride. Önce fiziksel bidon iadesini kaydedin; ardından sipariş düzenlenebilir veya geri alınabilir.');
      }
      const lines = orderLinesOf(order);
      const stockNeeds = new Map();
      const stockLabels = new Map();
      const packageNeeds = new Map();
      for (const line of lines) {
        const product = line.product || order.product;
        const definition = productCatalogEntry(state, line.productId || product, { includeArchived: true });
        const productKey = definition ? definition.id : HasatLogic.getStockCategory(product);
        const stockQty = orderLineStockQty(state, line);
        stockNeeds.set(productKey, (stockNeeds.get(productKey) || 0) + stockQty);
        stockLabels.set(productKey, definition ? definition.name : product);
        const packageLabel = String(line.pkg || '');
        const pkg = calcOrderPkgCost(state, product, line.qty, packageLabel);
        const packageDefinition = productPackageDefinition(state,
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
            return fail('Siparişin stok hareketi miktarı geçersiz. Stok güvenliği için geri alma durduruldu.');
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
              const explicitDefinition = productCatalogEntry(state, explicitProduct, { includeArchived: true });
              if (explicitDefinition ? explicitDefinition.id !== productKey : explicitProduct !== productKey) return false;
            }
            return HasatLogic.stockMatches([source], productStockReference(state, productKey)).length > 0;
          });
          if (candidates.length !== 1) {
            return fail('Siparişin stok hareketi ürün kalemleriyle kesin eşleşmiyor. Stok güvenliği için geri alma durduruldu.');
          }
          const product = candidates[0];
          restoredByProduct.set(product, (restoredByProduct.get(product) || 0) + movementQty);
        }
        const quantityMatches = [...stockNeeds.entries()].every(([product, required]) =>
          Math.abs((restoredByProduct.get(product) || 0) - required) <= 0.001) &&
          [...restoredByProduct.keys()].every(product => stockNeeds.has(product));
        if (!quantityMatches) {
          return fail('Siparişin stok hareketi miktarları sipariş kalemleriyle uyuşmuyor. Stok güvenliği için geri alma durduruldu.');
        }
      }

      if (sign < 0) {
        for (const [productKey, required] of stockNeeds) {
          const available = getStockMatches(state, productKey).reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
          if (available + 0.000001 < required) {
            const category = stockLabels.get(productKey) || productKey;
            return fail(category + ' stoğu yetersiz (' + HasatLogic.formatNumber(available) + ' stok birimi / ' + HasatLogic.formatNumber(required) + ' stok birimi). Teslim kaydedilmedi.');
          }
        }
        for (const [key, required] of packageNeeds) {
          const available = Number((state.pkgStock || {})[key]) || 0;
          if (available < required) {
            return fail(`${key} ambalaj stoğu yetersiz (${available} / ${required}). Teslim kaydedilmedi.`);
          }
        }
      }

      if (sign > 0 && Array.isArray(order.stockMovements) && order.stockMovements.length) {
        if (!restoreOrderStockMovements(state, order.stockMovements)) {
          return fail('Siparişin parti bilgileri doğrulanamadı. Stok güvenliği için işlem durduruldu.');
        }
      } else {
        const movements = [];
        for (const line of lines) {
          const product = line.product || order.product;
          const definition = productCatalogEntry(state, line.productId || product, { includeArchived: true });
          const productKey = definition ? definition.id : product;
          const stockQty = orderLineStockQty(state, line);
          if (stockQty > 0 && !applyFifoStockDelta(state, productKey, stockQty, sign, sign < 0 ? movements : undefined)) {
            return fail((definition ? definition.name : product) + ' stok hareketi uygulanamadı.');
          }
        }
        if (sign < 0) order.stockMovements = movements;
      }

      for (const [key, required] of packageNeeds) {
        state.pkgStock = state.pkgStock || {};
        state.pkgStock[key] = Math.max(0, (Number(state.pkgStock[key]) || 0) + sign * required);
      }
      const containerProblem = sign < 0 ? assignReturnableContainersForOrder(state, order) : '';
      if (containerProblem) return fail(containerProblem);
      order.stockDeducted = sign < 0;
      if (sign > 0) delete order.stockMovements;
      return { ok: true };
    } catch (error) {
            console.error('Sipariş stok hareketi geri alındı:', error);
      return fail('');
    }
  }

  function deliveryQuantityProblem(state, lines, quantities, fromOrderForm) {
    let any = false, all = true;
    for (let i = 0; i < lines.length; i += 1) {
      const total = Number(lines[i].qty) || 0, qty = Number(quantities[i]);
      const step = productQuantityStep(state, lines[i].productId || lines[i].product);
      if (!Number.isFinite(qty) || qty < 0 || qty > total + 0.000001) return (lines[i].product || 'Ürün') + ' için teslim edilen miktar 0 ile ' + HasatLogic.formatNumber(total, 3) + ' arasında olmalıdır.';
      const full = Math.abs(qty - total) < 0.000001;
      if (!full && Math.abs(qty / step - Math.round(qty / step)) > 0.000001) return (lines[i].product || 'Ürün') + ' miktarı ' + HasatLogic.formatNumber(step, 3) + ' ve katları olmalıdır.';
      if (qty > 0) any = true;
      if (!full) all = false;
    }
    return !any ? 'En az bir ürün için teslim edilen miktarı girin.' : (all && fromOrderForm ? 'Tüm miktar teslim edildiyse Teslimat alanında “Tamamı teslim edildi” seçin.' : '');
  }

  // Ambalaj gideri, ambalaj stoktan çıktığı andaki güncel birim maliyetle sabitlenir.
  function splitForDelivery(state, order, quantities, deliveryDate) {
    return HasatLogic.splitOrderForDelivery(order, quantities, {
      deliveryDate, remainingId: newOrderId(),
      packageFor: (line, qty) => {
        const pkg = calcOrderPkgCost(state, line.product || order.product, qty, line.pkg);
        return { count: pkg.count, cost: pkg.totalPkg };
      }
    });
  }

  function computeOrderNetProfit(state, order) {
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
        const matches = getStockMatches(state, product);
        const stockQty = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
        const stockValue = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.cost) || 0), 0);
        const stockCost = stockQty > 0 ? stockValue / stockQty : 0;
        const physicalQty = HasatLogic.orderLinePhysicalQty(line);
        const kgFactor = product === 'Zeytinyağı' ? (Number(state.oilKgPerLiter) || HasatLogic.DEFAULT_OIL_KG_PER_LITRE) : 1;
        productCost += physicalQty * stockCost * kgFactor;
      }
      calculatedPkgCost += calcOrderPkgCost(state, product, qty, line.pkg).totalPkg;
      const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(state, product, line.pkg, qty) || Number(line.unitPrice) || 0;
      listTotal += qty * listUnit;
    }
    const pkgCost = typeof order.pkgCost === 'number' ? order.pkgCost : calculatedPkgCost;
    const saleTotal = Number(order.saleTotal) || 0;
    const discountPct = listTotal > 0 ? Math.max(0, ((listTotal - saleTotal) / listTotal) * 100) : 0;
    const ship = Number(order.shippingCost) || 0;
    const net = saleTotal - productCost - pkgCost - ship;
    return { net, pkgCost, ship, discountPct };
  }

  function getOrderProductMetrics(state, order, productName) {
    const lines = orderLinesOf(order).filter(line => (line.product || order.product) === productName);
    if (!lines.length) return { revenue: 0, net: 0, discountPct: 0 };
    const allLines = orderLinesOf(order);
    const grossOf = line => Math.max(0, Number(line.qty) || 0) * Math.max(0, Number(line.unitPrice) || 0);
    const allGross = allLines.reduce((sum, line) => sum + grossOf(line), 0);
    const selectedGross = lines.reduce((sum, line) => sum + grossOf(line), 0);
    const orderRevenue = Math.max(0, Number(order.saleTotal) || 0);
    const revenue = allLines.length === 1 ? orderRevenue : (allGross > 0 ? orderRevenue * selectedGross / allGross : 0);
    const selectedQty = lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
    const factor = Number(state.oilKgPerLiter) || HasatLogic.DEFAULT_OIL_KG_PER_LITRE;
    const expectedStockQty = lines.reduce((sum, line) => sum + orderLineStockQty(state, line), 0);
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
      const matches = getStockMatches(state, productName);
      const stockQty = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
      const stockValue = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.cost) || 0), 0);
      const unitCost = stockQty > 0 ? stockValue / stockQty : 0;
      productCost = lines.reduce((sum, line) => {
        const physical = HasatLogic.orderLinePhysicalQty(line);
        const lineFactor = productName === 'Zeytinyağı' ? factor : 1;
        return sum + physical * unitCost * lineFactor;
      }, 0);
      productCostComplete = unitCost > 0;
    }
    const packageCost = lines.reduce((sum, line) => sum + calcOrderPkgCost(state, productName, Number(line.qty) || 0, line.pkg).totalPkg, 0);
    const shippingShare = orderRevenue > 0 ? (Number(order.shippingCost) || 0) * revenue / orderRevenue : 0;
    const listTotal = lines.reduce((sum, line) => sum + (Number(line.listUnitPriceSnapshot) || Number(line.unitPrice) || 0) * (Number(line.qty) || 0), 0);
    const discountPct = listTotal > 0 ? Math.max(0, (listTotal - revenue) / listTotal * 100) : 0;
    return { revenue, net: productCostComplete ? revenue - productCost - packageCost - shippingShare : null, discountPct, selectedQty, productCostComplete };
  }

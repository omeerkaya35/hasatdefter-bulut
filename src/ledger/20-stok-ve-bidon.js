  // Stok hareketi ve geri dönüşlü bidonlar.

  function getStockMatches(state, product) {
    return HasatLogic.stockMatches(state.stock, productStockReference(state, product));
  }

  // Oil orders are entered in litres, while inventory and procurement are kept in kg.
  function orderLineStockQty(state, line) {
    const product = productCatalogEntry(state, line && (line.productId || line.product), { includeArchived: true });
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

  function applyFifoStockDelta(state, product, qty, sign, movementLog) {
    return HasatLogic.applyFifoStockDelta(state.stock, productStockReference(state, product), qty, sign, movementLog);
  }

  function restoreOrderStockMovements(state, movements) {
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
        HasatLogic.stockMatches([batch], productStockReference(state, movement.productId || movementProduct)).length > 0 ||
        HasatLogic.stockMatches([{
          productId: movement.productId || null,
          category: movementProduct,
          name: movement.batchName || movement.name || movementProduct
        }], productStockReference(state, batch.productId || batchCategory)).length > 0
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

  function returnableContainerRequirements(state, order) {
    const requirements = {};
    if (!order) return requirements;
    for (const line of orderLinesOf(order)) {
      const product = line.product || order.product;
      const productId = String(line.productId || order.productId || '').trim();
      const packageLabel = String(line.pkg || '');
      const packageDefinition = productPackageDefinition(state,
        productId || product, packageLabel, { includeInactive: true }
      );
      const isReturnable = line.packageReturnableSnapshot === true ||
        !!(packageDefinition && packageDefinition.returnable) ||
        HasatLogic.isReturnableContainer(packageLabel);
      if (!isReturnable) continue;
      if (!packageDefinition && line.packageReturnableSnapshot === true) return null;
      const resolvedProduct = productCatalogEntry(state, productId || product, { includeArchived: true });
      const stableProductId = String(productId || (resolvedProduct && resolvedProduct.id) || '').trim();
      if (!stableProductId) return null;
      const packageId = packageDefinition && packageDefinition.id
        ? String(packageDefinition.id) : null;
      // Legacy 80L oil assets predate product/package IDs; keep their exact
      // label mapping while all catalog-defined reusable packages use both IDs.
      if (!packageId && !(stableProductId === 'prd_oil' && HasatLogic.isReturnableContainer(packageLabel))) return null;
      const hasPackageCountSnapshot = line.pkgCount !== null && line.pkgCount !== undefined &&
        line.pkgCount !== '' && Number.isFinite(Number(line.pkgCount)) && Number(line.pkgCount) >= 0;
      const count = hasPackageCountSnapshot
        ? Number(line.pkgCount)
        : (packageDefinition
          ? HasatProductCatalog.packageCount(
            packageDefinition, Number(line.qty) || 0,
            line.saleUnitSnapshot || line.qtyUnit || packageDefinition.saleUnit
          )
          : HasatLogic.getPackageCount(product, Number(line.qty) || 0, packageLabel));
      if (count <= 0) return null;
      const key = stableProductId + '::' + (packageId || ('legacy:' + packageLabel));
      const entry = requirements[key] || (requirements[key] = {
        productId: stableProductId, packageId, package: packageLabel, count: 0
      });
      entry.count += count;
    }
    return Object.values(requirements);
  }

  function returnableAssetMatchesRequirement(asset, requirement) {
    if (!asset || !requirement || asset.package !== requirement.package) return false;
    if (asset.productId || asset.packageId) {
      return String(asset.productId || '') === requirement.productId &&
        String(asset.packageId || '') === String(requirement.packageId || '');
    }
    // Legacy asset rows are intentionally matched by label only for the
    // historical 80L oil returnable-container type.
    return requirement.productId === 'prd_oil' && !requirement.packageId &&
      HasatLogic.isReturnableContainer(requirement.package);
  }

  function returnableAssetsForOrder(state, order) {
    if (!order || !order.id) return [];
    return (state.returnableContainerAssets || []).filter(asset =>
      asset && asset.status === 'with_customer' && asset.currentOrderId === order.id);
  }

  function hasOutstandingReturnableContainersForOrder(state, order) {
    return returnableAssetsForOrder(state, order).length > 0;
  }

  // Sorun yoksa boş metin, varsa gerekçe döner; yarım kalan atamayı çağıran geri alır.
  function assignReturnableContainersForOrder(state, order) {
    const requirements = returnableContainerRequirements(state, order);
    if (!requirements) {
      return 'İade edilebilir ambalajın ürün tanımı veya kapasitesi çözümlenemedi. Sipariş varlık hareketi güvenlik nedeniyle durduruldu.';
    }
    const assets = state.returnableContainerAssets || (state.returnableContainerAssets = []);
    for (const requirement of requirements) {
      const { package: packageLabel, count: required } = requirement;
      const assigned = assets.filter(asset =>
        returnableAssetMatchesRequirement(asset, requirement) &&
        asset.status === 'with_customer' && asset.currentOrderId === order.id).length;
      const missing = Math.max(0, required - assigned);
      const available = assets.filter(asset =>
        returnableAssetMatchesRequirement(asset, requirement) && asset.status === 'available');
      if (available.length < missing) {
        return `${packageLabel} (${requirement.productId}) mevcut işletme varlığında yetersiz. Kullanılabilir: ${available.length}, gerekli: ${missing}. Önce aynı ürün ve ambalaja ait varlığı kaydedin veya iadesini alın.`;
      }
      for (const asset of available.slice(0, missing)) {
        const issuedAt = order.deliveryDate || order.orderDate || HasatLogic.toLocalDateKey(new Date());
        asset.status = 'with_customer';
        asset.currentCustomer = order.customer || '';
        asset.currentOrderId = order.id || null;
        asset.issuedAt = issuedAt;
        asset.returnedAt = null;
        asset.lastCustomer = order.customer || '';
        asset.lastOrderId = order.id || null;
        asset.movements = Array.isArray(asset.movements) ? asset.movements : [];
        asset.movements.push({ type: 'issued', date: issuedAt, customer: order.customer || '',
          orderId: order.id || null, note: 'Sipariş tesliminde işletme malı geri dönüşlü ambalaj müşteriye verildi.' });
      }
    }
    return '';
  }

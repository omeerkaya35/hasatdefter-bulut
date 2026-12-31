// Defter işlemleri: kaydı ve isteği alır, ya yeni kaydı ya da gerekçeli reddi döndürür.
// Ekrana, depoya ve buluta dokunmaz; ekran formu okur, sonucu gösterir.
(function (root, factory) {
  const inNode = typeof module === 'object' && module.exports;
  const api = inNode ? factory(require('./app-logic.js'), require('./product-catalog.js')) : factory(root.HasatLogic, root.HasatProductCatalog);
  if (inNode) module.exports = api;
  root.HasatLedger = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (HasatLogic, HasatProductCatalog) {
  'use strict';

  // Ürün tanımında ambalaj listesi olmayan eski kayıtlar için.
  const PKG_OPTIONS = {
    'Zeytinyağı': ['750 ml Cam Şişe', '1L Cam Şişe', '1L PET Şişe', '3L PET Şişe', '3L Teneke', '5L PET Şişe', '5L Teneke', '80L İade Bidon', 'Ambalajsız'],
    'Kuru İncir Duble Premium': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet'],
    'Kuru İncir A3': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet']
  };

  // ---- Ürün ve ambalaj tanımları ----

  function productCatalogEntry(state, value, options) {
    return HasatProductCatalog.findProduct(state.productCatalog || [], value, options);
  }

  function productStockReference(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    return product ? { id: product.id, name: product.name, aliases: product.aliases || [] } : value;
  }

  function productSaleUnit(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    return product ? product.saleUnit : (value === 'Zeytinyağı' ? 'L' : 'kg');
  }

  function productQuantityStep(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    return product ? Number(product.quantityStep) || 1 : (String(value || '').startsWith('Kuru İncir') ? 0.5 : 1);
  }

  function productPackageDefinitions(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    if (product && Array.isArray(product.packages) && product.packages.length) {
      return product.packages.filter(item => item.active !== false).map(item => ({
        id: item.id, name: item.name, capacity: Number(item.capacity), unit: item.unit,
        saleUnit: product.saleUnit, cost: Number(item.cost) || 0,
        isPackaging: item.isPackaging !== false, returnable: item.returnable === true
      }));
    }
    const name = product ? product.name : String(value || '');
    const legacyNames = product ? [product.name, ...(product.aliases || [])] : [name];
    const legacyKey = legacyNames.find(key => Object.prototype.hasOwnProperty.call(PKG_OPTIONS, key));
    const options = legacyKey ? PKG_OPTIONS[legacyKey] : [];
    const legacyPackageFamily = product
      ? (product.id === 'prd_oil' ? 'oil' :
        (product.id === 'prd_fig_duble' || product.id === 'prd_fig_a3' ? 'fig' : product.family))
      : (legacyKey === 'Zeytinyağı' ? 'oil' : (legacyKey && legacyKey.startsWith('Kuru İncir') ? 'fig' : 'general'));
    return options.map(label => ({
      name: label,
      capacity: legacyPackageFamily === 'oil' ? HasatLogic.getOilPkgCapacity(label) :
        (legacyPackageFamily === 'fig' ? HasatLogic.getFigPkgCapacity(label) : 1),
      unit: productSaleUnit(state, value),
      saleUnit: productSaleUnit(state, value),
      cost: Number((state.pkgCosts || {})[label]) || 0,
      isPackaging: label !== 'Ambalajsız',
      returnable: HasatLogic.isReturnableContainer(label)
    }));
  }

  function productPackageDefinition(state, value, label, options) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    if (options && options.includeInactive === true && product) {
      const historical = (product.packages || []).find(item => item && item.name === String(label || ''));
      if (historical) return { ...historical, saleUnit: product.saleUnit };
    }
    return productPackageDefinitions(state, value).find(item => item.name === String(label || '')) || null;
  }

  // Ceviz ve incirde poşet sayısı elle girilmez, miktardan hesaplanır: 5 kg'a kadar bir poşet.
  function isAutoBag(definition, label) {
    return label === 'Poşet' && !!definition && ['prd_walnut', 'prd_fig_duble', 'prd_fig_a3'].includes(definition.id);
  }

  function autoBagCount(state, definition, qty) {
    const own = definition.id === 'prd_walnut' ? null : productPackageDefinition(state, definition.id, 'Poşet', { includeInactive: true });
    return own ? HasatProductCatalog.packageCount(own, qty) : HasatLogic.getWalnutBagCount(qty);
  }

  function productPackageCapacity(state, value, label) {
    const definition = productPackageDefinitions(state, value).find(item => item.name === label);
    if (definition && definition.capacity > 0) {
      return HasatProductCatalog.convertQuantityUnit(
        definition.capacity, definition.unit || definition.saleUnit, definition.saleUnit || definition.unit
      );
    }
    if (value === 'Zeytinyağı') return HasatLogic.getOilPkgCapacity(label);
    if (String(value || '').startsWith('Kuru İncir')) return HasatLogic.getFigPkgCapacity(label);
    return 1;
  }

  function getOrderListUnitPrice(state, product, pkgLabel, quantity) {
    const prices = state.listPrices || {};
    const definition = productCatalogEntry(state, product, { includeArchived: true });
    const name = definition ? definition.name : String(product || '');
    const known = Object.prototype.hasOwnProperty.call(prices, name) ? Number(prices[name]) :
      (Object.prototype.hasOwnProperty.call(prices, product) ? Number(prices[product]) : NaN);
    if (definition) {
      const regularPrice = Number.isFinite(known) ? Math.max(0, known) : Math.max(0, Number(definition.price) || 0);
      const bulkPrice = Math.max(0, Number(definition.bulkPrice) || 0);
      const threshold = Number(definition.bulkPriceThreshold) || 0;
      const requested = Number(quantity);
      return bulkPrice > 0 && threshold > 0 && Number.isFinite(requested) && requested >= threshold
        ? bulkPrice : regularPrice;
    }
    if (product === 'Zeytinyağı') return HasatLogic.getOrderListUnitPrice(product, pkgLabel, quantity, prices);
    return Number.isFinite(known) ? Math.max(0, known) : HasatLogic.getOrderListUnitPrice(product, pkgLabel, quantity, prices);
  }

  function calcOrderPkgCost(state, product, qty, pkgLabel) {
    const costs = state.pkgCosts || {};
    const n = Math.max(0, Number(qty) || 0);
    const packages = productPackageDefinitions(state, product);
    const chosen = packages.find(item => item.name === pkgLabel);
    const packageKey = chosen && chosen.isPackaging !== false ? chosen.name : null;
    const count = packageKey ? HasatProductCatalog.packageCount(chosen, n) : 0;
    const configuredCost = packageKey && Object.prototype.hasOwnProperty.call(costs, packageKey)
      ? Number(costs[packageKey]) : Number(chosen && chosen.cost) || 0;
    const unitCost = Number.isFinite(configuredCost) && configuredCost >= 0 ? configuredCost : 0;
    const totalPkg = packageKey && !(chosen.returnable || HasatLogic.isReturnableContainer(chosen.name))
      ? Number((count * unitCost).toFixed(2)) : 0;
    return { bags: count, totalPkg, packageKey, count, returnable: !!(chosen && (chosen.returnable || HasatLogic.isReturnableContainer(chosen.name))) };
  }

  // ---- Stok hareketi ----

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

  // ---- Geri dönüşlü bidonlar ----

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

  // ---- Sipariş: stok, teslimat ve kâr ----

  function orderLinesOf(order) {
    if (Array.isArray(order.lines) && order.lines.length) return order.lines;
    return [{ product: order.product, qty: order.qty, pkg: order.pkg, effectiveQty: order.effectiveQty }];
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

  // ---- Sipariş kaydı ----

  const refuse = (message, field) => ({ ok: false, message, field: field || '' });
  const newOrderId = () => 'o_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  const isRecordedCost = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;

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
  // { ok: true, state, order, remaining, outcome }: yeni kayıt; outcome 'new', 'edited' veya 'merged'.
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
    return { ok: true, state: book, order, remaining, outcome };
  }

  return Object.freeze({
    productCatalogEntry,
    productStockReference,
    productSaleUnit,
    productQuantityStep,
    productPackageDefinitions,
    productPackageDefinition,
    isAutoBag,
    autoBagCount,
    productPackageCapacity,
    getOrderListUnitPrice,
    calcOrderPkgCost,
    getStockMatches,
    orderLineStockQty,
    applyFifoStockDelta,
    restoreOrderStockMovements,
    returnableContainerRequirements,
    returnableAssetMatchesRequirement,
    returnableAssetsForOrder,
    hasOutstandingReturnableContainersForOrder,
    orderLinesOf,
    orderParts,
    applyOrderStockDelta,
    deliveryQuantityProblem,
    splitForDelivery,
    computeOrderNetProfit,
    getOrderProductMetrics,
    recentOrderToMerge,
    placeOrder
  });
});

// npm run build üretir, elle düzenlenmez: kaynak src/ledger/ altındadır.
(function (root, factory) {
  const inNode = typeof module === 'object' && module.exports;
  const api = inNode ? factory(require('./app-logic.js'), require('./product-catalog.js')) : factory(root.HasatLogic, root.HasatProductCatalog);
  if (inNode) module.exports = api;
  root.HasatLedger = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (HasatLogic, HasatProductCatalog) {
  'use strict';

  // Defter işlemleri, ortak kısım. Kaydı değiştiren her işlem kopyada çalışır, verilen kayda dokunmaz:
  // { ok: false, message } reddeder ve gerekçesini söyler (boş metin: vazgeçildi veya yapılacak iş yok);
  // { ok: true, state, message } yeni kaydı ve gösterilecek bildirimi verir.
  // Eksik bilgi read(alan, varsayılan) ile sorulur; null yanıt vazgeçmek demektir.

  const num = HasatLogic.formatNumber, money = HasatLogic.formatMoney;
  const refuse = (message, field) => ({ ok: false, message, field: field || '' });
  const done = message => ({ ok: true, message: message || '' });
  function change(state, work) {
    const book = structuredClone(state), result = work(book);
    return result.ok ? { ...result, state: book } : result;
  }
  const positive = value => Math.max(0, Number(value) || 0);
  const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const recordStamp = () => Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const isRecordedCost = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
  const addPackages = (book, name, count) => { book.pkgStock[name] = (Number(book.pkgStock[name]) || 0) + count; };

  // Ürün ve ambalaj tanımları, fiyat ve ambalaj maliyeti.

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

  function activeProductDefinitions(state) {
    return HasatProductCatalog.validateCatalog(state.productCatalog || []).filter(product => product.active);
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

  // Yalnız ambalajsız satılan cevizde ambalaj seçimi yoktur.
  function productHasPackages(state, value) {
    const product = productCatalogEntry(state, value, { includeArchived: true });
    return productPackageDefinitions(state, value).length > 0 || !(product && product.id === 'prd_walnut');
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

  // Siparişin stok hareketi, teslimat miktarı ve kârı.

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

  // Kayıtlı siparişte teslimat, söz verilen gün, tahsilat, bidon iadesi ve silme.

  const findOrder = (state, orderId) => (state.orders || []).find(item => item.id === orderId);

  // Teslim edilen miktar siparişin tamamı değilse kalan kısım bekleyen ayrı kayıt olur.
  function deliverOrder(state, orderId, { quantities, date, promisedDate }) {
    return change(state, book => {
      const index = book.orders.findIndex(item => item.id === orderId), order = book.orders[index];
      if (!order || order.stockDeducted) return refuse('');
      const problem = deliveryQuantityProblem(book, orderLinesOf(order), quantities);
      if (problem) return refuse(problem);
      const { delivered, remaining } = splitForDelivery(book, order, quantities, date);
      if (remaining) { if (promisedDate) remaining.promisedDate = promisedDate; else delete remaining.promisedDate; }
      const moved = applyOrderStockDelta(book, delivered, -1);
      if (!moved.ok) return refuse(moved.message);
      book.orders.splice(index, 1, ...[delivered, remaining].filter(Boolean));
      return done(remaining ? 'Kısmi teslimat kaydedildi; kalan kısım bekliyor.' : 'Teslimat kaydedildi; stok güncellendi.');
    });
  }

  function undoDelivery(state, orderId) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order || !order.stockDeducted) return refuse('');
      const moved = applyOrderStockDelta(book, order, 1);
      if (!moved.ok) return refuse(moved.message);
      order.delivery = 'Teslim Edilmedi';
      order.awaitingDelivery = true;
      order.deliveryDate = '';
      return done('Teslimat geri alındı; ürün ve ambalaj stoğa döndü.');
    });
  }

  function setPromisedDate(state, orderId, day) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      if (day && !isDay(day)) return refuse('Geçerli bir tarih seçin.');
      if (day && day < String(order.orderDate || '')) return refuse('Söz verilen teslim tarihi sipariş tarihinden önce olamaz.');
      if (day) order.promisedDate = day; else delete order.promisedDate;
      return done(day ? 'Söz verilen teslim tarihi: ' + HasatLogic.formatDate(day) + '.' : 'Söz verilen teslim tarihi kaldırıldı.');
    });
  }

  function setDeliveryDate(state, orderId, day) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      order.deliveryDate = day;
      return done();
    });
  }

  // Parçalı siparişte önce teslim edilmiş kısmın alacağı kapanır; artan tutar bekleyen kısma ön ödeme olur.
  function addOrderPayment(state, orderId, { amount, date, note }) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      const parts = orderParts(book, order), receivable = HasatLogic.summarizeOrderParts(parts).receivable, paid = Math.round(Number(amount) * 100) / 100;
      if (!Number.isFinite(paid) || paid <= 0 || paid > receivable + 0.004) return refuse('Tutar sıfırdan büyük olmalı ve kalan ' + money(receivable) + ' tutarını aşmamalıdır.');
      let left = paid;
      for (const part of parts.sort((a, b) => (a.delivery === 'Teslim Edildi' ? 0 : 1) - (b.delivery === 'Teslim Edildi' ? 0 : 1))) {
        const collected = HasatLogic.getOrderCollected(part), share = Math.min(left, Math.max(0, (Number(part.saleTotal) || 0) - collected));
        if (share < 0.005) continue;
        HasatLogic.setOrderCollected(part, collected + share, { date, note: String(note || '').trim() });
        left -= share;
      }
      return done('Tahsilat kaydedildi: ' + money(paid));
    });
  }

  function setOrderPaymentStatus(state, orderId, status) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      const collected = HasatLogic.getOrderCollected(order), total = Number(order.saleTotal) || 0;
      if (status === 'Kısmen Ödendi' && (collected <= 0 || collected + 0.005 >= total)) {
        return refuse('Kısmen ödendi durumunu seçmek için önce Tahsil Edilen alanına geçerli bir tutar girin.');
      }
      HasatLogic.setOrderCollected(order, status === 'Ödendi' ? total : (status === 'Kısmen Ödendi' ? collected : 0));
      order.payment = status;
      return done();
    });
  }

  function setOrderCollectedTotal(state, orderId, amount) {
    return change(state, book => {
      const order = findOrder(book, orderId), total = Number(amount);
      if (!order) return refuse('');
      if (!Number.isFinite(total) || total < 0 || total > positive(order.saleTotal) + 0.005) return refuse('Tahsilat tutarı sıfır ile sipariş toplamı arasında olmalıdır.');
      HasatLogic.setOrderCollected(order, total);
      return done();
    });
  }

  function returnContainers(state, orderId, day) {
    return change(state, book => {
      const order = findOrder(book, orderId), assets = returnableAssetsForOrder(book, order);
      if (!assets.length) return refuse('Bu siparişe bağlı, müşteride görünen iade bidonu bulunamadı.');
      for (const asset of assets) {
        Object.assign(asset, { status: 'available', returnedAt: day, lastCustomer: asset.currentCustomer || order.customer || '', lastOrderId: order.id,
          currentCustomer: null, currentOrderId: null, issuedAt: null, movements: Array.isArray(asset.movements) ? asset.movements : [] });
        asset.movements.push({ type: 'returned', date: day, customer: order.customer || '', orderId: order.id, note: 'Müşteriden fiziksel iade alındı.' });
      }
      return done('İade bidonu depoya geri alındı olarak kaydedildi.');
    });
  }

  function deleteOrder(state, orderId) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order) return refuse('');
      if (hasOutstandingReturnableContainersForOrder(book, order)) return refuse('Sipariş silinemez: 80L iade bidonu hâlâ müşteride. Önce fiziksel iade kaydını yapın.');
      if (order.stockDeducted && !applyOrderStockDelta(book, order, 1).ok) return refuse('Sipariş silinmedi; stok geri yükleme işlemi başarısız.');
      book.orders = book.orders.filter(item => item.id !== orderId);
      return done(order.dealerSale ? 'Bayi satışı silindi; ürün ve ambalaj stoğa geri alındı.' : 'Sipariş silindi.');
    });
  }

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

  // Satış dışı çıkışlar: fire, numune, hediye.

  const WASTE_TYPES = ['Fire', 'Hediye', 'Numune'], EMPTY_BOTTLE = 'Boş 750 ml Cam Şişe', EMPTY_BOTTLE_ID = '__empty_bottle__';
  const movementCost = movements => movements.reduce((sum, movement) => sum + (Number(movement.qty) || 0) * (Number(movement.cost) || 0), 0);
  const saleFactor = (state, definition) => Number(definition.id === 'prd_oil' ? state.oilKgPerLiter : definition.saleToStockFactor) || 1;

  // Poşetin içi değişir; fire ve hediye çıkışında poşetli miktar elle yazılır.
  function wastePackageCapacity(name) { return name === 'Poşet' ? 0 : HasatLogic.knownPackageCapacity(name); }

  function recordWaste(state, input) {
    return change(state, book => {
      const { type, product } = input, qty = Number(input.qty), pkg = input.package || 'Ambalajsız', personName = String(input.personName || '').trim();
      const definition = productCatalogEntry(book, product, { includeArchived: true }), isEmptyBottle = type === 'Hediye' && product === EMPTY_BOTTLE;
      const packageCount = pkg === 'Ambalajsız' ? 0 : (isAutoBag(definition, pkg) ? autoBagCount(book, definition, qty) : Math.max(1, Math.floor(Number(input.packageCount) || 0)));
      const step = definition ? Number(definition.quantityStep) || 1 : 1, validStep = packageCount > 0 || Math.abs(qty / step - Math.round(qty / step)) < 0.000001;
      if (!personName || !Number.isFinite(qty) || qty <= 0 || !validStep || (!isEmptyBottle && !definition)) return refuse('İlgili kişi, ürün ve ürün tanımındaki miktar adımını kontrol edin.');
      const inStock = Number((book.pkgStock || {})[pkg]) || 0;
      if (packageCount > 0 && inStock < packageCount) return refuse(pkg + ' ambalaj stoğu yetersiz (' + inStock + ' / ' + packageCount + '). Çıkış kaydedilmedi.');

      const stockQty = isEmptyBottle ? 0 : HasatProductCatalog.toStockQuantity(definition, qty, 'sale'), movements = [];
      if (!isEmptyBottle && !applyFifoStockDelta(book, definition.id, stockQty, -1, movements)) return refuse('Yetersiz ürün stoğu. Fire/hediye/numune kaydı oluşturulmadı.');
      if (packageCount > 0) addPackages(book, pkg, -packageCount);
      const productCost = movementCost(movements), packageCost = packageCount * (Number((book.pkgCosts || {})[pkg]) || 0);
      const qtyUnit = isEmptyBottle ? 'adet' : definition.saleUnit;
      book.wasteLogs = [{
        id: 'w_' + input.now.getTime(), date: HasatLogic.toLocalDateKey(input.now), type, personName, product,
        productId: definition ? definition.id : null, saleUnitSnapshot: qtyUnit,
        saleToStockFactorSnapshot: definition ? saleFactor(book, definition) : 1,
        stockUnitSnapshot: definition ? definition.stockUnit : 'adet', package: pkg,
        packageCount, qty, qtyUnit, stockQty, costImpact: Number((productCost + packageCost).toFixed(2)),
        productCostImpact: Number(productCost.toFixed(2)), packageCostImpact: Number(packageCost.toFixed(2)), stockMovements: movements
      }, ...(book.wasteLogs || [])];
      return done(type + ' çıkışı ürün ve ambalaj stoğundan düşüldü.');
    });
  }

  function wasteEditProducts(state, item) {
    const current = productCatalogEntry(state, item.productId || item.product, { includeArchived: true }), products = activeProductDefinitions(state).slice();
    if (current && !products.some(product => product.id === current.id)) products.unshift(current);
    return [...products.map(product => ({ id: product.id, name: product.name, unit: product.saleUnit })), { id: EMPTY_BOTTLE_ID, name: EMPTY_BOTTLE, unit: 'adet' }];
  }

  function wasteEditPackages(state, item, choice) {
    if (choice.id === EMPTY_BOTTLE_ID) return ['750 ml Cam Şişe', 'Ambalajsız'];
    const names = productPackageDefinitions(state, choice.id).map(pkg => pkg.name);
    if (choice.id === 'prd_walnut' && !names.includes('Poşet')) names.push('Poşet');
    if (!names.includes('Ambalajsız')) names.push('Ambalajsız');
    if (item.productId === choice.id && item.package && !names.includes(item.package)) names.unshift(item.package);
    return names;
  }

  // Düzeltme yanıtlarını okur ve denetler. { ok: true, type, person, definition, ... } veya ret döner.
  function readWasteEdit(state, item, read) {
    const typeInput = read('type', String(Math.max(0, WASTE_TYPES.indexOf(item.type)) + 1));
    if (typeInput === null) return refuse('');
    const type = WASTE_TYPES[Number(typeInput) - 1];
    if (!type) return refuse('Geçersiz çıkış türü.');

    const current = productCatalogEntry(state, item.productId || item.product, { includeArchived: true }), products = wasteEditProducts(state, item);
    const currentKey = current ? current.id : (item.product === EMPTY_BOTTLE ? EMPTY_BOTTLE_ID : item.product);
    const productInput = read('product', String(Math.max(0, products.findIndex(choice => choice.id === currentKey || choice.name === item.product)) + 1));
    if (productInput === null) return refuse('');
    const choice = products[Number(productInput) - 1];
    if (!choice) return refuse('Geçersiz ürün seçimi.');
    const isEmptyBottle = choice.id === EMPTY_BOTTLE_ID, definition = isEmptyBottle ? null : productCatalogEntry(state, choice.id, { includeArchived: true });
    if (!isEmptyBottle && !definition) return refuse('Ürün tanımı bulunamadı; düzeltme yapılmadı.');
    if (type !== 'Hediye' && isEmptyBottle) return refuse('Boş şişe yalnızca hediye çıkışı olarak kaydedilebilir.');

    const person = read('person', item.personName || item.name || '');
    if (person === null) return refuse('');
    if (!person.trim()) return refuse('İlgili kişi / alıcı adı boş bırakılamaz.');

    const packages = wasteEditPackages(state, item, choice), packageInput = read('package', String(Math.max(0, packages.indexOf(item.package || 'Ambalajsız')) + 1));
    if (packageInput === null) return refuse('');
    const pkg = packages[Number(packageInput) - 1];
    if (!pkg) return refuse('Geçersiz ambalaj seçimi.');
    // Kapatılmış ambalaj yalnız kaydın kendi ambalajıysa geçerlidir.
    const packageDefinition = isEmptyBottle ? null : productPackageDefinitions(state, definition.id).find(entry => entry.name === pkg) ||
      (current && current.id === definition.id && item.package === pkg ? (definition.packages || []).find(entry => entry && entry.name === pkg) : null) || null;
    const unpackaged = pkg === 'Ambalajsız' || !!(packageDefinition && packageDefinition.isPackaging === false), autoBag = isAutoBag(definition, pkg);
    const countInput = unpackaged || autoBag ? '0' : read('count', String(Math.max(1, Number(item.packageCount) || 1)));
    if (countInput === null) return refuse('');
    const count = HasatLogic.parseDecimal(countInput);
    if (!Number.isInteger(count) || (!unpackaged && !autoBag && count < 1)) return refuse('Ambalaj adedi geçersiz.');

    const unit = isEmptyBottle ? 'adet' : definition.saleUnit;
    const declared = packageDefinition && Number(packageDefinition.capacity) > 0
      ? HasatProductCatalog.convertQuantityUnit(Number(packageDefinition.capacity), packageDefinition.unit || unit, unit) : 0;
    const capacity = isEmptyBottle ? 1 : (declared || wastePackageCapacity(pkg) || 0), filled = !unpackaged && !autoBag && capacity > 0;
    const packedQty = capacity > 0 ? Number((capacity * Math.max(1, count)).toFixed(3)) : Number(item.qty) || 1;
    const qtyInput = filled ? (isEmptyBottle ? String(count) : String(packedQty)) : read('qty', String(Number(item.qty) || packedQty));
    if (qtyInput === null) return refuse('');
    const qty = HasatLogic.parseDecimal(qtyInput), step = isEmptyBottle ? 1 : Number(definition.quantityStep) || 1;
    if (!Number.isFinite(qty) || qty <= 0 || (!isEmptyBottle && !filled && Math.abs(qty / step - Math.round(qty / step)) > 0.000001)) {
      return refuse('Çıkış miktarı geçersiz; ürünün miktar adımını kontrol edin.');
    }
    if (filled && !isEmptyBottle && Math.abs(qty - capacity * count) > 0.001) return refuse('Miktar, ambalaj kapasitesi ile ambalaj adedine eşit olmalıdır.');
    if (isEmptyBottle && qty !== count) return refuse('Boş şişe adedi ile çıkış miktarı aynı olmalıdır.');
    const returnable = !!(packageDefinition && packageDefinition.returnable) || HasatLogic.isReturnableContainer(pkg);
    if (returnable && type === 'Hediye') return refuse('İade edilebilir ambalajlı hediye, müşteri iade takibi olan sipariş üzerinden kaydedilmelidir.');
    return { ok: true, type, person: person.trim(), product: isEmptyBottle ? EMPTY_BOTTLE : definition.name, definition, unit, pkg, packageDefinition, unpackaged, returnable,
      packageCount: autoBag ? autoBagCount(state, definition, qty) : (unpackaged ? 0 : count), qty };
  }

  // Kayıtlı çıkışın ürününü ve ambalajını stoğa geri koyar; ret metni veya boş metin döner.
  function restoreWaste(book, item) {
    const stockQty = HasatLogic.getWasteStockQty(item, book.oilKgPerLiter), movements = Array.isArray(item.stockMovements) ? item.stockMovements : [];
    if (!(item.type === 'Hediye' && item.product === EMPTY_BOTTLE) && stockQty > 0) {
      if (movements.length) {
        const moved = movements.reduce((sum, movement) => sum + positive(movement && movement.qty), 0);
        if (movements.some(movement => !movement || !String(movement.stockId || '').trim() || !book.stock.some(batch => batch.id === movement.stockId)) ||
            Math.abs(moved - stockQty) > 0.002 || !restoreOrderStockMovements(book, movements)) return 'Eski stok hareketi doğrulanamadı; düzeltme uygulanmadı.';
      } else {
        const current = productCatalogEntry(book, item.productId || item.product, { includeArchived: true });
        if (!applyFifoStockDelta(book, item.productId || (current && current.id) || item.product, stockQty, 1)) return 'Eski ürün stoğu güvenle geri yüklenemedi; düzeltme uygulanmadı.';
      }
    }
    const pkg = item.package || 'Ambalajsız', count = positive(item.packageCount);
    if (count > 0 && pkg !== 'Ambalajsız' && !item.packageReturnableSnapshot && !HasatLogic.isReturnableContainer(pkg)) addPackages(book, pkg, count);
    return '';
  }

  // Düzeltme: eski çıkış stoğa geri alınır, düzeltilmiş çıkış aynı FIFO kurallarıyla yeniden düşülür.
  function correctWaste(state, wasteId, read) {
    return change(state, book => {
      const item = (book.wasteLogs || []).find(row => row.id === wasteId);
      if (!item) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      const next = readWasteEdit(book, item, read);
      if (!next.ok) return next;
      const problem = restoreWaste(book, item);
      if (problem) return refuse(problem);

      const { definition, pkg } = next, packages = !next.unpackaged && !next.returnable ? next.packageCount : 0;
      if (packages > 0 && (Number((book.pkgStock || {})[pkg]) || 0) < packages) return refuse(pkg + ' ambalaj stoğu yetersiz. Düzeltme uygulanmadı.');
      const stockQty = definition ? HasatProductCatalog.toStockQuantity(definition, next.qty, 'sale') : 0, movements = [];
      if (stockQty > 0 && !applyFifoStockDelta(book, definition.id, stockQty, -1, movements)) return refuse('Düzeltilen ürün için yeterli stok yok. Düzeltme uygulanmadı.');
      if (packages > 0) addPackages(book, pkg, -packages);
      const costs = book.pkgCosts || {}, unitCost = Object.prototype.hasOwnProperty.call(costs, pkg) ? costs[pkg] : next.packageDefinition && next.packageDefinition.cost;
      const productCost = movementCost(movements), packageCost = Number((packages * positive(unitCost)).toFixed(2));
      Object.assign(item, {
        type: next.type, personName: next.person, product: next.product,
        productId: definition ? definition.id : null, saleUnitSnapshot: next.unit,
        saleToStockFactorSnapshot: definition ? saleFactor(book, definition) : 1,
        stockUnitSnapshot: definition ? definition.stockUnit : 'adet',
        package: pkg, packageCount: next.packageCount, qty: next.qty, qtyUnit: next.unit, stockQty,
        packageIsPackagingSnapshot: next.unpackaged ? false : !next.returnable, packageReturnableSnapshot: next.returnable,
        productCostImpact: Number(productCost.toFixed(2)), packageCostImpact: packageCost,
        costImpact: Number((productCost + packageCost).toFixed(2)), stockMovements: movements
      });
      return done('Satış dışı çıkış düzeltildi; stok, maliyet ve analizler güncellendi.');
    });
  }

  // Konsinye: bayiye verilen, satılan ve geri alınan ürün; stok, ambalaj ve ödeme.

  function consignmentSaleUnit(state, c) {
    const product = productCatalogEntry(state, c && (c.productId || c.product), { includeArchived: true });
    return String(c && c.saleUnitSnapshot || (product && product.saleUnit) ||
      (c && c.qtyUnit) || (c && c.product === 'Zeytinyağı' ? 'L' : 'kg'));
  }

  function consignmentStockQuantity(state, c, quantity) {
    const product = productCatalogEntry(state, c && (c.productId || c.product), { includeArchived: true });
    const qty = Math.max(0, Number(quantity) || 0);
    const isOil = c && (c.productId === 'prd_oil' || (product && product.id === 'prd_oil') || c.product === 'Zeytinyağı');
    if (isOil && c.qtyUnit === 'kg') return Number(qty.toFixed(3));
    if (!product) return isOil ? HasatLogic.oilLitresToKg(qty, state.oilKgPerLiter) : qty;
    const snapshot = Number(c && c.saleToStockFactorSnapshot);
    const factor = Number.isFinite(snapshot) && snapshot > 0
      ? snapshot
      : (product.id === 'prd_oil' && !c?.productId
        ? Number(state.oilKgPerLiter) || Number(product.saleToStockFactor) || 1
        : Number(product.saleToStockFactor) || 1);
    return Number((qty * factor).toFixed(6));
  }

  function getConsignmentOutstandingMovements(state, c) {
    if (!c || c.stockMovementsComplete !== true || !Array.isArray(c.stockMovements)) return null;
    const ledgerTotal = c.stockMovements.reduce((sum, movement) =>
      sum + Math.max(0, Number(movement && movement.qty) || 0), 0);
    const recordedTotal = Number(c.stockQty) || consignmentStockQuantity(state, c, Number(c.sentQty) || 0);
    if (Math.abs(ledgerTotal - recordedTotal) > 0.002) return null;
    const soldStockQty = consignmentStockQuantity(state, c, Number(c.soldQty) || 0);
    const afterSales = HasatLogic.splitStockMovements(c.stockMovements, soldStockQty);
    if (!afterSales) return null;
    const returned = Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : [];
    if ((Number(c.returnedQty) || 0) > 0 && !Array.isArray(c.returnedStockMovements)) return null;
    const outstanding = HasatLogic.subtractStockMovements(afterSales.remaining, returned);
    if (!outstanding) return null;
    const expectedOutstanding = consignmentStockQuantity(state, c,
      Math.max(0, (Number(c.sentQty)||0) - (Number(c.soldQty)||0) - (Number(c.returnedQty)||0)));
    const actualOutstanding = outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0);
    return Math.abs(actualOutstanding - expectedOutstanding) <= 0.002 ? outstanding : null;
  }

  function restoreConsignmentStock(state, c, stockQty) {
    const quantity = Number(stockQty) || 0;
    if (quantity <= 0.000001) return true;
    if (c && c.stockMovementsComplete === true) {
      const outstanding = getConsignmentOutstandingMovements(state, c);
      const outstandingTotal = Array.isArray(outstanding)
        ? outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;
      return outstanding && Math.abs(outstandingTotal - quantity) <= 0.002 &&
        restoreOrderStockMovements(state, outstanding);
    }
    // Historical consignments predate batch-level movement snapshots. Preserve
    // their existing recovery path, but never fabricate historical batch links.
    if (c && Object.prototype.hasOwnProperty.call(c, 'stockMovements')) return false;
    return applyFifoStockDelta(state, c.productId || c.product, quantity, 1);
  }

  function consignmentPackageDefinition(state, c) {
    const product = productCatalogEntry(state, c && (c.productId || c.product), { includeArchived: true });
    if (!product || !c || !c.package) return null;
    return (product.packages || []).find(item => item && item.name === String(c.package)) || null;
  }

  function consignmentPackageCapacity(state, c) {
    const product = productCatalogEntry(state, c && (c.productId || c.product), { includeArchived: true });
    const packageDefinition = consignmentPackageDefinition(state, c);
    if (packageDefinition && Number(packageDefinition.capacity) > 0) {
      const unit = consignmentSaleUnit(state, c) || String((product && product.saleUnit) || packageDefinition.unit || '');
      return HasatProductCatalog.convertQuantityUnit(
        Number(packageDefinition.capacity), packageDefinition.unit || unit, unit
      );
    }
    return HasatLogic.knownPackageCapacity(c && c.package);
  }

  function consignmentPackageIsReturnable(state, c) {
    const packageDefinition = consignmentPackageDefinition(state, c);
    return !!(packageDefinition && packageDefinition.returnable) ||
      HasatLogic.isReturnableContainer(c && c.package);
  }

  function consignmentPackageStockCount(state, c) {
    if (!c || c.packageStockDeducted !== true || !c.package ||
        c.package === 'Ambalajsız' || consignmentPackageIsReturnable(state, c)) return 0;
    const packageDefinition = consignmentPackageDefinition(state, c);
    if (packageDefinition && packageDefinition.isPackaging === false) return 0;
    return Math.max(0, Number(c.packageCount) || 0);
  }

  // Kalan ürün geri alınınca dönecek ambalaj: satışta açılanlar ve daha önce dönenler dışındakilerin hepsi.
  function consignmentUnusedPackageCount(state, c) {
    const stockCount = consignmentPackageStockCount(state, c), sold = Number(c && c.soldQty) || 0, capacity = consignmentPackageCapacity(state, c);
    if (stockCount <= 0 || (sold > 0 && !(capacity > 0))) return 0; // Eski kayıtta ambalaj büyüklüğü bilinmiyorsa kaçının açıldığı tahmin edilmez.
    const used = sold > 0 ? Math.ceil(sold / capacity - 0.0000001) : 0;
    return Math.max(0, stockCount - used - Math.max(0, Number(c.returnedPackageCount) || 0));
  }

  // Bayiden şimdi istenecek para: satılanın kalan bedeli; satış bildirilmediyse teslim edilen ürünün bedeli.
  function consignmentAmountDue(c) {
    const sums = HasatLogic.consignmentMoney(c);
    return Number(c.soldQty) > 0 ? sums.due : Math.max(0, Number((sums.total - sums.paid).toFixed(2)));
  }

  const findConsignment = (state, id) => (state.consignments || []).find(item => item.id === id);
  const consignmentRemaining = c => Math.max(0, (Number(c.sentQty) || 0) - (Number(c.soldQty) || 0) - (Number(c.returnedQty) || 0));
  const movedTotal = movements => Array.isArray(movements) ? movements.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;

  // Bayi formunda (konsinye ve net satış) ortak zorunlu bilgiler.
  function dealerFormValid(state, form) {
    const chosen = productPackageDefinition(state, form.product, form.package), needsChoice = productPackageDefinitions(state, form.product).some(item => item.isPackaging !== false);
    const needsCount = !!form.package && form.package !== 'Ambalajsız' && (chosen ? chosen.isPackaging !== false : true);
    return !!form.partner && form.qty > 0 && form.unitPrice > 0 && !(form.paymentTerm === 'Vadeli' && !form.dueDate) && !(needsChoice && !form.package) && !(needsCount && form.packageCount <= 0);
  }
  function readDealerForm(input) {
    return { ...input, partner: String(input.partner || '').trim(), package: input.package || '', dueDate: input.dueDate || '',
      packageCount: positive(input.packageCount), qty: positive(input.qty), unitPrice: positive(input.unitPrice) };
  }

  function sendConsignment(state, input) {
    return change(state, book => {
      const form = readDealerForm(input), { product, unitPrice, date } = form, label = form.package;
      if (!dealerFormValid(book, form)) return refuse('Bayi, miktar, ambalaj ve birim fiyat bilgilerini kontrol edin.');
      const definition = productCatalogEntry(book, product);
      if (!definition) return refuse('Konsinye için aktif ürün seçilmelidir.');
      const chosen = productPackageDefinition(book, definition.id, label);
      if ((chosen && chosen.returnable) || HasatLogic.isReturnableContainer(label)) {
        return refuse('İade edilebilir ambalajlı konsinye henüz fiziksel varlık takibine bağlı değil. Bu ambalaj türünü sipariş teslimatında kullanın.');
      }
      const packages = label && label !== 'Ambalajsız' && !(chosen && chosen.isPackaging === false) ? form.packageCount : 0;
      if (packages > 0 && (Number((book.pkgStock || {})[label]) || 0) < packages) return refuse(label + ' ambalaj stoğu yetersiz.');
      const factor = saleFactor(book, definition), stockMovements = [];
      const stockQty = consignmentStockQuantity(book, { product, productId: definition.id, saleToStockFactorSnapshot: factor }, form.qty);
      if (!applyFifoStockDelta(book, definition.id, stockQty, -1, stockMovements)) return refuse('Konsinye çıkışı yapılamadı; yeterli stok bulunmuyor.');
      if (packages > 0) addPackages(book, label, -packages);
      const packageUnitCost = Number((book.pkgCosts || {})[label]), total = Number((form.qty * unitPrice).toFixed(2)), stamp = form.now.getTime();
      book.consignments = [{
        id: 'cn_' + stamp, partner: form.partner, product, productId: definition.id, package: label,
        packageCount: packages, sentQty: form.qty, stockQty, qtyUnit: definition.saleUnit,
        saleUnitSnapshot: definition.saleUnit, saleToStockFactorSnapshot: factor, stockUnitSnapshot: definition.stockUnit,
        stockMovements, stockMovementsComplete: true, returnedStockMovements: [],
        unitPrice, total, payment: form.payment, paymentTerm: form.paymentTerm, dueDate: form.dueDate, date,
        soldQty: 0, returnedQty: 0, returnedPackageCount: 0, packageStockDeducted: packages > 0,
        ...(packages > 0 && packageUnitCost > 0 ? { packageUnitCostSnapshot: packageUnitCost } : {}),
        sales: [], payments: form.payment === 'Ödendi' ? [{ id: 'pay_' + stamp, date, amount: total }] : [],
        createdAt: form.now.toISOString()
      }, ...(book.consignments || [])];
      return done('Konsinye çıkışı kaydedildi; ürün en eski partiden düşüldü.');
    });
  }

  // Tek dokunuş: istenecek tutarın tamamı bugün alınmış yazılır; farklı tutar düzeltme penceresinden girilir.
  function collectConsignment(state, id) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('');
      const amount = consignmentAmountDue(c);
      if (!(amount > 0)) return refuse('Bu kayıtta alınacak ödeme yok.');
      HasatLogic.setConsignmentPaid(c, HasatLogic.consignmentMoney(c).paid + amount);
      return done('Bayi ödemesi alındı olarak kaydedildi: ' + money(amount) + '.');
    });
  }

  // Bugüne kadarki toplam satış yazılır; yeni satılan bölüm verilen günde ciroya girer.
  function reportConsignmentSale(state, id, { sold, day }) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('Bu konsinye kaydı artık yok; değişiklik uygulanmadı.');
      const soldQty = HasatLogic.parseDecimal(sold), before = Number(c.soldQty) || 0;
      if (!Number.isFinite(soldQty) || soldQty < 0 || soldQty + (Number(c.returnedQty) || 0) > (Number(c.sentQty) || 0) + 0.000001) {
        return refuse('Satılan miktar ile iade edilen miktar, verilen miktarı aşamaz.');
      }
      if (isDay(day) && c.date && day < c.date && soldQty > before) return refuse('Satış tarihi, ürünün bayiye verildiği tarihten (' + HasatLogic.formatDate(c.date) + ') önce olamaz.');
      HasatLogic.setConsignmentSold(c, soldQty, isDay(day) ? day : '');
      return done('Bayi satışı kaydedildi; ciro ve alacak güncellendi.');
    });
  }

  function toggleConsignmentCount(state, id) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('');
      c.countInSales = !HasatLogic.countsAsSale(c);
      return done(c.countInSales ? 'Bu bayi satışı ciroya katıldı.' : 'Bu bayi satışı cirodan çıkarıldı.');
    });
  }

  // Bayide kalan ürün ve açılmamış ambalajı stoğa döner; satılan bölüm ciroda kalır.
  function returnConsignment(state, id) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('');
      if (consignmentPackageIsReturnable(book, c)) return refuse('İade edilebilir ambalaj için fiziksel varlık takibi tamamlanmadan konsinye iadesi yapılamaz.');
      const remaining = consignmentRemaining(c);
      if (remaining <= 0) return refuse('İade alınacak kalan ürün yok.');
      const stockQty = consignmentStockQuantity(book, c, remaining), packages = consignmentUnusedPackageCount(book, c);
      if (c.stockMovementsComplete === true) {
        const outstanding = getConsignmentOutstandingMovements(book, c);
        if (!outstanding || Math.abs(movedTotal(outstanding) - stockQty) > 0.002 || !restoreOrderStockMovements(book, outstanding)) return refuse('İade stoğu geldiği partilere güvenle aktarılamadı.');
        c.returnedStockMovements = [...(Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : []), ...outstanding.map(movement => ({ ...movement }))];
      } else if (!restoreConsignmentStock(book, c, stockQty)) return refuse('İade stoğu güvenle aktarılamadı.');
      if (c.package && packages > 0) {
        addPackages(book, c.package, packages);
        c.returnedPackageCount = (Number(c.returnedPackageCount) || 0) + packages;
      }
      c.returnedQty = (Number(c.returnedQty) || 0) + remaining;
      if (Array.isArray(c.payments)) c.payment = HasatLogic.consignmentMoney(c).status;
      return done('Kalan konsinye ürün stoğa iade edildi.');
    });
  }

  // Kaydı siler. Satış bildirilmişse satış da cirodan çıkar ve ürünün tamamı stoğa döner.
  function deleteConsignment(state, id) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('');
      if (consignmentPackageIsReturnable(book, c)) return refuse('İade edilebilir ambalaj için konsinye kayıt silme işlemi desteklenmiyor; fiziksel varlık takibi korunuyor.');
      const sold = Number(c.soldQty) || 0;
      if (sold > 0) {
        const movements = c.stockMovementsComplete === true ? HasatLogic.subtractStockMovements(c.stockMovements, Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : []) : null;
        const restored = c.stockMovementsComplete === true ? !!movements && restoreOrderStockMovements(book, movements)
          : restoreConsignmentStock(book, c, consignmentStockQuantity(book, c, positive((Number(c.sentQty) || 0) - (Number(c.returnedQty) || 0))));
        if (!restored) return refuse('Ürün, çıktığı stok partilerine güvenle geri alınamadı; kayıt silinmedi.');
      } else {
        const remaining = consignmentRemaining(c);
        if (remaining > 0.000001 && !restoreConsignmentStock(book, c, consignmentStockQuantity(book, c, remaining))) return refuse('Konsinye stoğu geldiği partilere güvenle iade edilemedi; kayıt silinmedi.');
      }
      const packages = sold > 0 ? Math.max(0, consignmentPackageStockCount(book, c) - (Number(c.returnedPackageCount) || 0)) : consignmentUnusedPackageCount(book, c);
      if (packages > 0) addPackages(book, c.package, packages);
      book.consignments = book.consignments.filter(item => item.id !== id);
      return done(sold > 0 ? 'Konsinye kaydı silindi; ürünün tamamı stoğa geri alındı ve satış cirodan çıktı.' : 'Konsinye kaydı silindi; ürün ve ambalaj stoğa geri alındı.');
    });
  }

  function consignmentEditPackages(state, c, definition) {
    const definitions = productPackageDefinitions(state, definition.id), choices = definitions.map(item => item.name);
    if (c.package && !choices.includes(c.package)) choices.unshift(c.package);
    if (choices.length && !choices.includes('Ambalajsız')) choices.push('Ambalajsız');
    return { choices, selectable: choices.length > 1 && (definitions.some(item => item.isPackaging !== false) || Boolean(c.package)) };
  }

  // Düzeltme yanıtlarını okur ve denetler; stok ve ambalaj değişikliği correctConsignment içindedir.
  function readConsignmentEdit(state, c, definition, read) {
    const partner = read('partner', c.partner || ''), date = partner === null ? null : read('date', c.date || '');
    if (date === null) return refuse('');
    const unit = consignmentSaleUnit(state, c), { choices, selectable } = consignmentEditPackages(state, c, definition);
    let label = c.package || '';
    if (selectable) {
      const picked = read('package', String(Math.max(0, choices.indexOf(label || 'Ambalajsız')) + 1));
      if (picked === null) return refuse('');
      label = choices[Number(picked) - 1];
      if (!label) return refuse('Geçersiz ambalaj seçimi.');
    }
    const chosen = productPackageDefinitions(state, definition.id).find(item => item.name === label) || (definition.packages || []).find(item => item && item.name === label) || null;
    const unpackaged = !label || label === 'Ambalajsız' || !!(chosen && chosen.isPackaging === false);
    if ((chosen && chosen.returnable) || HasatLogic.isReturnableContainer(label)) {
      return refuse('İade edilebilir ambalajlı konsinye henüz fiziksel varlık takibine bağlı değil. Kayıt düzenlenmedi.');
    }
    const capacity = unpackaged ? 0 : chosen && Number(chosen.capacity) > 0
      ? HasatProductCatalog.convertQuantityUnit(Number(chosen.capacity), chosen.unit || unit, unit) : HasatLogic.knownPackageCapacity(label) || 0;
    const autoBag = isAutoBag(definition, label);
    let packageCount = 0, sentQty;
    if (unpackaged || autoBag || !capacity) {
      const answer = read('qty', String(Number(c.sentQty) || 0));
      if (answer === null) return refuse('');
      sentQty = HasatLogic.parseDecimal(answer);
      if (unpackaged) label = label || 'Ambalajsız';
      if (!Number.isFinite(sentQty) || sentQty <= 0) return refuse('Miktar sıfırdan büyük olmalı.');
      if (autoBag) packageCount = autoBagCount(state, definition, sentQty);
    } else {
      const answer = read('count', String(Number(c.packageCount) || 1));
      if (answer === null) return refuse('');
      packageCount = HasatLogic.parseDecimal(answer);
      if (!Number.isInteger(packageCount) || packageCount < 1) return refuse('Ambalaj adedi en az 1 olmalı.');
      sentQty = Number((packageCount * capacity).toFixed(3));
    }

    const soldInput = read('sold', String(Number(c.soldQty) || 0));
    if (soldInput === null) return refuse('');
    const soldQty = HasatLogic.parseDecimal(soldInput), returnedQty = Number(c.returnedQty) || 0;
    if (!Number.isFinite(soldQty) || soldQty < 0 || sentQty + 0.000001 < soldQty + returnedQty) return refuse('Satılan + iade edilen miktar, verilen miktarı aşamaz.');
    const priceInput = read('price', String(c.unitPrice || 0));
    if (priceInput === null) return refuse('');
    const unitPrice = HasatLogic.parseDecimal(priceInput);
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return refuse('Birim fiyat sıfırdan büyük olmalı.');
    const term = read('term', c.paymentTerm === 'Vadeli' ? '2' : '1');
    if (term === null) return refuse('');
    if (!['1', '2'].includes(term.trim())) return refuse('Ödeme anlaşması için 1 veya 2 girin.');
    const onCredit = term.trim() === '2', dueDate = onCredit ? read('due', c.dueDate || '') : '';
    if (onCredit && !dueDate) return refuse('Vade tarihi girin.');

    const before = HasatLogic.consignmentMoney(c), paymentInput = read('payment', { 'Ödendi': '2', 'Kısmen Ödendi': '3' }[before.status] || '1');
    if (paymentInput === null) return refuse('');
    const payment = paymentInput.trim();
    if (!['1', '2', '3'].includes(payment)) return refuse('Ödeme durumu için 1, 2 veya 3 girin.');
    const netTotal = Number((Math.max(0, sentQty - returnedQty) * unitPrice).toFixed(2)), paid = payment === '3' ? HasatLogic.parseDecimal(read('paid', String(before.paid))) : 0;
    if (!Number.isFinite(paid) || paid < 0 || (paid > netTotal + 0.005 && paid > before.paid + 0.005)) return refuse('Alınan ödeme, bayideki ürünün toplam bedelini (' + money(netTotal) + ') aşamaz.');
    const counted = String(read('counted', HasatLogic.countsAsSale(c) ? '1' : '2') || '').trim();
    return { ok: true, partner: partner.trim(), date, unit, label, packageCount, stockPackages: unpackaged ? 0 : packageCount, sentQty, soldQty, unitPrice,
      paymentTerm: onCredit ? 'Vadeli' : 'Peşin', dueDate, payment, paid, counted };
  }

  // Verilen miktar değişince yalnız bayideki (satılmamış, geri alınmamış) bölümün farkı stoktan düşer veya stoğa döner.
  function moveConsignmentStock(book, c, reference, record, sentQty) {
    const settled = Number((positive(c.soldQty) + positive(c.returnedQty)).toFixed(3));
    if (sentQty + 0.000001 < settled) return 'Verilen miktar, satılmış ve iade edilmiş miktarın altına düşemez.';
    const oldStock = consignmentStockQuantity(book, record, positive((Number(c.sentQty) || 0) - settled)), newStock = consignmentStockQuantity(book, record, positive(sentQty - settled));
    const delta = Number((newStock - oldStock).toFixed(6)), short = 'Miktar artırılamadı; yeterli stok bulunmuyor.';
    if (c.stockMovementsComplete !== true) {
      // Eski kaydın parti izi yoktur; yalnız fark işlenir, geçmişe parti uydurulmaz.
      if (delta > 0 && !applyFifoStockDelta(book, reference, delta, -1)) return short;
      return delta < 0 && !applyFifoStockDelta(book, reference, -delta, 1) ? 'Stok düzeltmesi yapılamadı.' : '';
    }
    const outstanding = getConsignmentOutstandingMovements(book, c);
    if (!outstanding || Math.abs(movedTotal(outstanding) - oldStock) > 0.002) return 'Konsinye stok hareketleri satılmamış/iade edilmemiş miktarla uyuşmuyor. Veri güvenliği için düzeltme durduruldu.';
    if (delta > 0) {
      const added = [];
      if (!applyFifoStockDelta(book, reference, delta, -1, added)) return short;
      c.stockMovements = [...c.stockMovements, ...added];
    } else if (delta < 0) {
      const split = HasatLogic.splitStockMovements(outstanding, Number((-delta).toFixed(3)), true), kept = split && HasatLogic.subtractStockMovements(c.stockMovements, split.taken);
      if (!split || !split.taken.length || !kept || !restoreOrderStockMovements(book, split.taken)) return 'Parti dağılımı güvenle düzeltilemedi; işlem geri alındı.';
      c.stockMovements = kept;
    }
    return '';
  }

  // Bayiden geri alınmış ambalaj zaten stoktadır; ne ikinci kez eklenir ne de yeniden düşülür.
  function moveConsignmentPackages(book, c, next) {
    const { label, stockPackages, sentQty } = next, oldLabel = String(c.package || ''), same = oldLabel === label;
    const oldCount = consignmentPackageStockCount(book, c), oldReturned = Math.min(oldCount, positive(c.returnedPackageCount));
    const returned = same ? Math.min(oldReturned, stockPackages) : (stockPackages > 0 ? Math.floor((Number(c.returnedQty) || 0) * stockPackages / sentQty + 0.0000001) : 0);
    const needed = (stockPackages - returned) - (same ? oldCount - oldReturned : 0), inStock = Number(book.pkgStock[label]) || 0;
    if (needed > 0 && inStock < needed) return label + ' stoğu yetersiz: ' + num(needed) + ' adet gerekiyor, stokta ' + num(inStock) + ' var. Önce Ambalaj bölümünden alımını girin; düzeltme uygulanmadı.';
    if (!same && oldCount > oldReturned) addPackages(book, oldLabel, oldCount - oldReturned);
    const unitCost = Number((book.pkgCosts || {})[label]) || 0;
    if (!(stockPackages > 0) || (!same && !(unitCost > 0))) delete c.packageUnitCostSnapshot;
    else if (unitCost > 0 && (!same || !(Number(c.packageUnitCostSnapshot) > 0))) c.packageUnitCostSnapshot = unitCost;
    if (needed !== 0 && label) book.pkgStock[label] = positive(inStock - needed);
    Object.assign(c, { package: label, packageCount: next.packageCount, packageStockDeducted: stockPackages > 0, returnedPackageCount: returned });
    return '';
  }

  // "Ödendi" değiştirilmediyse ödenen miktar korunur: fiyat düzeltmesi tutarı izler, yeni satış ödenmiş sayılmaz.
  function correctedConsignmentPaid(before, after, { payment, paid, soldQty }) {
    if (payment === '1') return 0;
    if (payment === '3') return paid;
    if (before.status !== 'Ödendi') return Math.max(soldQty > 0 ? after.soldValue : after.total, Math.min(before.paid, after.total));
    if (before.paid + 0.005 >= before.total) return after.total;
    return Math.min(after.total, before.price > 0 ? before.paid * after.price / before.price : before.paid);
  }

  function correctConsignment(state, id, read) {
    return change(state, book => {
      const c = findConsignment(book, id);
      if (!c) return refuse('Bu konsinye kaydı artık yok; değişiklik uygulanmadı.');
      const definition = productCatalogEntry(book, c.productId || c.product, { includeArchived: true });
      if (!definition) return refuse('Konsinye ürün tanımı bulunamadı; kayıt değiştirilemedi.');
      const next = readConsignmentEdit(book, c, definition, read);
      if (!next.ok) return next;
      const factor = Number(c.saleToStockFactorSnapshot) > 0 ? Number(c.saleToStockFactorSnapshot)
        : (definition.id === 'prd_oil' && !c.productId ? Number(book.oilKgPerLiter) || Number(definition.saleToStockFactor) || 1 : Number(definition.saleToStockFactor) || 1);
      const record = { ...c, productId: c.productId || definition.id, saleUnitSnapshot: c.saleUnitSnapshot || next.unit, saleToStockFactorSnapshot: factor };
      const before = HasatLogic.consignmentMoney(c);
      const problem = moveConsignmentStock(book, c, c.productId || definition.id, record, next.sentQty) || moveConsignmentPackages(book, c, next);
      if (problem) return refuse(problem);
      if (!next.partner || !isDay(next.date)) return refuse('Bayi adı veya tarih geçersiz.');

      Object.assign(c, {
        partner: next.partner, date: next.date, payments: before.payments, sentQty: next.sentQty, stockQty: consignmentStockQuantity(book, record, next.sentQty),
        productId: record.productId, saleUnitSnapshot: record.saleUnitSnapshot, saleToStockFactorSnapshot: factor, stockUnitSnapshot: c.stockUnitSnapshot || definition.stockUnit,
        qtyUnit: next.unit, unitPrice: next.unitPrice, total: Number((next.sentQty * next.unitPrice).toFixed(2))
      });
      HasatLogic.setConsignmentSold(c, next.soldQty);
      HasatLogic.setConsignmentPaid(c, correctedConsignmentPaid(before, HasatLogic.consignmentMoney(c), next));
      if (next.counted === '2') c.countInSales = false;
      else if (next.counted === '1') { if (c.historicalRecovered === true) c.countInSales = true; else delete c.countInSales; }
      c.paymentTerm = next.paymentTerm;
      c.dueDate = next.dueDate;
      return done('Konsinye kaydı düzeltildi; stok farkı otomatik işlendi.');
    });
  }

  // Bayi net satışı: sipariş olarak yazılır; stok, ambalaj, tutar ve tahsilat placeOrder içinde hesaplanır.

  // Bayi müşteri kaydı yoksa eklenir; satış kaydedilmezse yeni müşteri de yazılmaz.
  function withDealer(state, name) {
    const known = (state.customers || []).find(item => HasatLogic.customerKey(item.name) === HasatLogic.customerKey(name));
    if (known) return { book: state, buyer: known };
    const buyer = { id: 'c_' + Date.now(), name, note: 'Bayi' };
    return { book: { ...state, customers: [...(state.customers || []), buyer] }, buyer };
  }

  function sellToDealer(state, input) {
    const form = readDealerForm(input), { product, unitPrice, date } = form;
    if (!dealerFormValid(state, form)) return refuse('Bayi, miktar, ambalaj, fiyat ve vade bilgilerini kontrol edin.');
    const definition = productCatalogEntry(state, product);
    if (!definition) return refuse('Seçilen ürün aktif katalogda bulunamadı.');
    const { book, buyer } = withDealer(state, form.partner), listPrice = getOrderListUnitPrice(state, product, form.package, form.qty) || unitPrice;
    const result = placeOrder(book, {
      customer: buyer.name, note: 'Bayi net satışı', deliveryMode: 'full', payment: form.payment, partialCollected: '0', shippingCost: '0',
      typedOrderDate: date, deliveryDate: date, promisedDate: '', editingOrderId: null, mergeAnswer: form.mergeAnswer, now: form.now,
      lines: [{ product, productId: definition.id, qty: Number(form.qty.toFixed(3)), qtyUnit: definition.saleUnit, pkg: productHasPackages(state, product) ? form.package : '', unitPrice,
        listUnitPriceSnapshot: listPrice, discountPct: Math.max(0, (listPrice - unitPrice) / listPrice * 100) }],
      dealerMeta: { dealerSale: true, dealerName: buyer.name, paymentTerm: form.paymentTerm, dueDate: form.paymentTerm === 'Vadeli' ? form.dueDate : '' }
    });
    return result.ok || result.ask ? result : refuse(result.message ? result.message + ' Bayi satışı kaydedilmedi.' : 'Bayi satışı kaydedilemedi; stok değişmedi.');
  }

  // Düzeltme penceresindeki bir satır: seçilebilen ambalajlar ve her ambalajın aldığı miktar (0: miktar elle yazılır).
  function dealerSaleLine(state, line, order) {
    const product = line.product || order.product, reference = line.productId || product, definition = productCatalogEntry(state, reference, { includeArchived: true });
    const choices = definition && definition.id === 'prd_walnut' ? [] : productPackageDefinitions(state, reference).map(item => item.name);
    const current = line.pkg || (choices.length ? 'Ambalajsız' : '');
    if (choices.length && !choices.includes(current)) choices.unshift(current);
    const unit = line.qtyUnit || (definition ? definition.saleUnit : productSaleUnit(state, product));
    const capacity = name => {
      const pkg = productPackageDefinition(state, reference, name, { includeInactive: true });
      if (!name || name === 'Ambalajsız' || isAutoBag(definition, name) || !pkg || pkg.isPackaging === false || !(Number(pkg.capacity) > 0)) return 0;
      return HasatProductCatalog.convertQuantityUnit(Number(pkg.capacity), pkg.unit || unit, unit);
    };
    return { product, reference, choices, unit, capacity, pkg: current, qty: Number(line.qty) || Number(order.qty) || 0, unitPrice: Number(line.unitPrice) || 0 };
  }

  // Bir satırın yeni ambalajı, miktarı ve fiyatı; hiçbir şey değişmediyse changed false olur.
  function readDealerLine(row, i, read) {
    const pkg = row.choices.length > 1 ? row.choices[Number(read('pkg' + i, String(Math.max(0, row.choices.indexOf(row.pkg)) + 1))) - 1] : row.pkg;
    if (pkg === undefined) return refuse('Geçersiz ambalaj seçimi.');
    const capacity = row.capacity(pkg);
    let qty = row.qty;
    if (capacity > 0) {
      const before = pkg === row.pkg ? Math.ceil(row.qty / capacity - 0.0000001) : 0, count = HasatLogic.parseDecimal(read('count' + i, String(before || 1)));
      if (!Number.isInteger(count) || count < 1) return refuse('Ambalaj adedi en az 1 olmalı.');
      if (count !== before) qty = Number((count * capacity).toFixed(3));
    } else qty = HasatLogic.parseDecimal(read('qty' + i, String(row.qty)));
    const unitPrice = HasatLogic.parseDecimal(read('price' + i, String(row.unitPrice)));
    if (!(qty > 0) || !(unitPrice > 0) || !Number.isFinite(qty * unitPrice)) return refuse('Miktar ve birim fiyat sıfırdan büyük olmalı.');
    return { ok: true, pkg, qty, unitPrice, changed: pkg !== row.pkg || qty !== row.qty || unitPrice !== row.unitPrice };
  }

  function correctDealerSale(state, orderId, answer, now) {
    const order = findOrder(state, orderId), read = (key, fallback) => String(answer(key, fallback) ?? '').trim();
    if (!order || !order.dealerSale) return refuse('Bu bayi satışı artık yok; değişiklik uygulanmadı.');
    const savedDate = order.orderDate || (order.createdAt || '').slice(0, 10);
    const partner = read('partner', order.dealerName || order.customer || ''), date = read('date', savedDate);
    if (!partner || !isDay(date)) return refuse('Bayi adı veya tarih geçersiz.');
    const changes = [];
    for (const [i, line] of orderLinesOf(order).entries()) {
      const next = readDealerLine(dealerSaleLine(state, line, order), i, read);
      if (!next.ok) return next;
      changes.push(next);
    }
    const term = read('term', order.paymentTerm === 'Vadeli' ? '2' : '1'), dueDate = term === '2' ? read('due', order.dueDate || '') : '';
    if (!['1', '2'].includes(term) || (term === '2' && !dueDate)) return refuse('Vade tarihi girin.');
    const payment = { 1: 'Ödenmedi', 2: 'Ödendi', 3: 'Kısmen Ödendi' }[read('payment', { 'Ödendi': '2', 'Kısmen Ödendi': '3' }[order.payment] || '1')];
    if (!payment) return refuse('Ödeme durumunu seçin.');
    const paid = payment === 'Kısmen Ödendi' ? HasatLogic.parseDecimal(read('paid', String(HasatLogic.getOrderCollected(order)))) : 0;
    const draft = orderDraft(state, order);
    if (!draft.ok) return draft;
    const { book, buyer } = withDealer(state, partner);
    const result = placeOrder(book, {
      ...draft, customer: buyer.name, payment, partialCollected: paid, deliveryMode: 'full', editingOrderId: orderId, now,
      ...(date !== savedDate ? { typedOrderDate: date, deliveryDate: date } : {}),
      lines: draft.lines.map((line, i) => {
        const { changed, pkg, qty, unitPrice } = changes[i];
        if (!changed) return line;
        const listPrice = getOrderListUnitPrice(state, line.product, pkg, qty) || unitPrice;
        return { ...line, pkg, qty, unitPrice, listUnitPriceSnapshot: listPrice, discountPct: Math.max(0, (listPrice - unitPrice) / listPrice * 100) };
      }),
      dealerMeta: { dealerSale: true, dealerName: buyer.name, paymentTerm: term === '2' ? 'Vadeli' : 'Peşin', dueDate }
    });
    return result.ok ? result : refuse(result.message ? result.message + ' Düzeltme uygulanmadı.' : 'Bayi satışı düzeltilemedi; kayıt ve stok değişmedi.');
  }

  function collectDealerSale(state, orderId, day) {
    return change(state, book => {
      const order = findOrder(book, orderId);
      if (!order || !order.dealerSale) return refuse('');
      HasatLogic.setOrderCollected(order, Number(order.saleTotal) || 0);
      order.paidAt = day;
      return done('Bayi net satış ödemesi alındı olarak kaydedildi.');
    });
  }

  return Object.freeze({
    change,
    productCatalogEntry,
    activeProductDefinitions,
    productStockReference,
    productSaleUnit,
    productQuantityStep,
    productPackageDefinitions,
    productHasPackages,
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
    assignReturnableContainersForOrder,
    orderLinesOf,
    orderParts,
    applyOrderStockDelta,
    deliveryQuantityProblem,
    splitForDelivery,
    computeOrderNetProfit,
    getOrderProductMetrics,
    orderRequestProblem,
    orderLineRecord,
    dayNumber,
    recentOrderToMerge,
    orderCollection,
    orderDates,
    buildOrder,
    placeOrder,
    orderSavedText,
    estimateOrder,
    orderDraft,
    deliverOrder,
    undoDelivery,
    setPromisedDate,
    setDeliveryDate,
    addOrderPayment,
    setOrderPaymentStatus,
    setOrderCollectedTotal,
    returnContainers,
    deleteOrder,
    returnSource,
    returnItems,
    returnedPackageCount,
    returnedAsWaste,
    movementMark,
    orderMark,
    wasteMark,
    undoReturn,
    wastePackageCapacity,
    recordWaste,
    wasteEditProducts,
    wasteEditPackages,
    readWasteEdit,
    restoreWaste,
    correctWaste,
    consignmentSaleUnit,
    consignmentStockQuantity,
    getConsignmentOutstandingMovements,
    restoreConsignmentStock,
    consignmentPackageDefinition,
    consignmentPackageCapacity,
    consignmentPackageIsReturnable,
    consignmentPackageStockCount,
    consignmentUnusedPackageCount,
    consignmentAmountDue,
    dealerFormValid,
    readDealerForm,
    sendConsignment,
    collectConsignment,
    reportConsignmentSale,
    toggleConsignmentCount,
    returnConsignment,
    deleteConsignment,
    consignmentEditPackages,
    readConsignmentEdit,
    moveConsignmentStock,
    moveConsignmentPackages,
    correctedConsignmentPaid,
    correctConsignment,
    withDealer,
    sellToDealer,
    dealerSaleLine,
    readDealerLine,
    correctDealerSale,
    collectDealerSale
  });
});

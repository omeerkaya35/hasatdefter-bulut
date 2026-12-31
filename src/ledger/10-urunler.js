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

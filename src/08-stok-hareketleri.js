    const PKG_OPTIONS = {
      'Zeytinyağı': ['750 ml Cam Şişe', '1L Cam Şişe', '1L PET Şişe', '3L PET Şişe', '3L Teneke', '5L PET Şişe', '5L Teneke', '80L İade Bidon', 'Ambalajsız'],
      'Kuru İncir Duble Premium': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet'],
      'Kuru İncir A3': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet']
    };

    function syncOrderPackagingUI() { renderDraftOrderLines(); }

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

    function returnableContainerRequirements(order) {
      const requirements = {};
      if (!order) return requirements;
      for (const line of orderLinesOf(order)) {
        const product = line.product || order.product;
        const productId = String(line.productId || order.productId || '').trim();
        const packageLabel = String(line.pkg || '');
        const packageDefinition = productPackageDefinition(
          productId || product, packageLabel, { includeInactive: true }
        );
        const isReturnable = line.packageReturnableSnapshot === true ||
          !!(packageDefinition && packageDefinition.returnable) ||
          HasatLogic.isReturnableContainer(packageLabel);
        if (!isReturnable) continue;
        if (!packageDefinition && line.packageReturnableSnapshot === true) return null;
        const resolvedProduct = productCatalogEntry(productId || product, { includeArchived: true });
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

    function returnableAssetsForOrder(order) {
      if (!order || !order.id) return [];
      return (state.returnableContainerAssets || []).filter(asset =>
        asset && asset.status === 'with_customer' && asset.currentOrderId === order.id);
    }

    function hasOutstandingReturnableContainersForOrder(order) {
      return returnableAssetsForOrder(order).length > 0;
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

    function assignReturnableContainersForOrder(order) {
      const requirements = returnableContainerRequirements(order);
      if (!requirements) {
        showToast('İade edilebilir ambalajın ürün tanımı veya kapasitesi çözümlenemedi. Sipariş varlık hareketi güvenlik nedeniyle durduruldu.');
        return false;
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
          showToast(`${packageLabel} (${requirement.productId}) mevcut işletme varlığında yetersiz. Kullanılabilir: ${available.length}, gerekli: ${missing}. Önce aynı ürün ve ambalaja ait varlığı kaydedin veya iadesini alın.`);
          return false;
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
      return true;
    }

    function markReturnableContainersReturned(orderId) {
      const order = (state.orders || []).find(item => item.id === orderId);
      if (!order) return false;
      const assets = returnableAssetsForOrder(order);
      if (!assets.length) return false;
      const returnedAt = HasatLogic.toLocalDateKey(new Date());
      for (const asset of assets) {
        asset.status = 'available';
        asset.returnedAt = returnedAt;
        asset.lastCustomer = asset.currentCustomer || order.customer || '';
        asset.lastOrderId = order.id;
        asset.currentCustomer = null;
        asset.currentOrderId = null;
        asset.issuedAt = null;
        asset.movements = Array.isArray(asset.movements) ? asset.movements : [];
        asset.movements.push({ type: 'returned', date: returnedAt, customer: order.customer || '',
          orderId: order.id, note: 'Müşteriden fiziksel iade alındı.' });
      }
      return true;
    }

    function renderReturnableContainerPanel() {
      const panel = document.getElementById('returnableContainerPanel');
      if (!panel) return;
      const assets = state.returnableContainerAssets || [];
      const available = assets.filter(asset => asset.status === 'available').length;
      const withCustomers = assets.filter(asset => asset.status === 'with_customer').length;
      const cards = [
        ['Toplam işletme bidonu', assets.length, 'İşletme mülkiyetinde'],
        ['Depoda kullanılabilir', available, 'Yeni teslimata hazır'],
        ['Müşterilerde', withCustomers, 'İadesi bekleniyor']
      ];
      panel.innerHTML = !assets.length ? '<p class="sm:col-span-3 text-xs text-[#60675e]">Henüz iade bidonu kaydedilmedi.</p>' : cards.map(([label, value, note]) => `
        <div class="rounded-lg border border-[#e7e5de] bg-[#f8f7f4] p-3">
          <div class="text-xs text-[#60675e]">${label}</div>
          <div class="text-xl font-semibold text-[#30372f] tabular-nums">${value} adet</div>
          <div class="text-xs text-[#737a70]">${note}</div>
        </div>`).join('') + `
        <div class="sm:col-span-3 space-y-1.5 pt-1">${assets.map(asset => `
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e7e5de] px-3 py-2 text-xs">
            <span class="font-medium">${escapeHtml(asset.product || (asset.productId === 'prd_oil' ? 'Zeytinyağı' : 'Ürün'))} · ${escapeHtml(asset.package || '80L İade Bidon')} · ${escapeHtml(asset.id)}</span>
            <span class="${asset.status === 'with_customer' ? 'text-amber-700' : 'text-olive-800'}">${asset.status === 'with_customer' ? 'Müşteride' : 'Depoda'}</span>
            <span class="text-[#60675e]">${asset.status === 'with_customer' ? escapeHtml(asset.currentCustomer || 'Müşteri belirtilmemiş') : (asset.returnedAt ? 'Son iade: ' + escapeHtml(fmtDate(asset.returnedAt)) : 'Henüz kullanılmadı')}</span>
          </div>`).join('')}</div>`;
    }

    function addReturnableContainerAsset() {
      state.returnableContainerAssets = Array.isArray(state.returnableContainerAssets) ? state.returnableContainerAssets : [];
      const eligible = activeProductDefinitions().flatMap(product =>
        (product.packages || []).filter(item => item && item.active !== false &&
          item.returnable === true && item.isPackaging !== false).map(item => ({
            productId: product.id, product: product.name,
            packageId: item.id, package: item.name,
            capacity: Number(item.capacity), capacityUnit: item.unit || product.saleUnit
          }))
      );
      const options = eligible.slice();
      if (!options.some(item => item.package === '80L İade Bidon' && item.productId === 'prd_oil')) {
        options.push({
          productId: 'prd_oil', product: productCatalogEntry('prd_oil', { includeArchived: true })?.name || 'Zeytinyağı',
          packageId: null, package: '80L İade Bidon', capacity: 80, capacityUnit: 'L', legacy: true
        });
      }
      const defaultOption = String(Math.max(0, options.findIndex(item => item.package === '80L İade Bidon' && item.productId === 'prd_oil')) + 1);
      editWithDialog({
        title: 'Geri dönüşlü varlık kaydet', intro: 'İşletmeye ait bidon, kasa veya kaplar. Bu kayıt gider ya da stok maliyeti oluşturmaz.',
        fields: [
          { key: 'package', label: 'Ambalaj', type: 'select', value: defaultOption, options: () => options.map((item, i) => ({ value: i + 1, label: item.product + ' · ' + item.package })) },
          { key: 'count', label: 'Adet', type: 'number', min: 1, step: () => 1, value: 1 }
        ]
      }, ask => {
      const selectedInput = ask('Kaydedilecek geri dönüşlü ambalajı seçin:\n' +
        options.map((item, index) => (index + 1) + ' = ' + item.product + ' · ' + item.package).join('\n'),
        defaultOption, 'package');
      if (selectedInput === null) return;
      const selectedIndex = Number(selectedInput) - 1;
      if (!Number.isInteger(selectedIndex) || !options[selectedIndex]) {
        showToast('Geçersiz geri dönüşlü ambalaj seçimi.'); return;
      }
      const selected = options[selectedIndex];
      const countInput = ask('Eklenecek fiziksel varlık adedi:', '1', 'count');
      if (countInput === null) return;
      const count = parseDecimal(countInput);
      if (!Number.isInteger(count) || count < 1 || count > 500) {
        showToast('Varlık adedi 1 ile 500 arasında tam sayı olmalıdır.'); return;
      }
      const existing = (state.returnableContainerAssets || []).filter(asset =>
        returnableAssetMatchesRequirement(asset, selected)
      ).length;
      const date = HasatLogic.toLocalDateKey(new Date());
      for (let index = 0; index < count; index++) {
        const sequence = existing + index + 1;
        const id = 'rc_' + String(selected.productId).replace(/[^A-Za-z0-9_-]/g, '') + '_' +
          String(selected.packageId || 'legacy').replace(/[^A-Za-z0-9_-]/g, '') + '_' +
          Date.now().toString(36) + '_' + sequence;
        state.returnableContainerAssets.push({
          id, productId: selected.productId, packageId: selected.packageId || null,
          product: selected.product, package: selected.package,
          capacity: selected.capacity, capacityUnit: selected.capacityUnit,
          ...(selected.package === '80L İade Bidon' ? { capacityL: 80 } : {}),
          status: 'available', acquisitionDate: date, acquisitionCost: null,
          acquisitionNote: 'İşletmeye ait geri dönüşlü ambalaj fiziksel varlığı. Kayıt tek başına yeni gider veya stok maliyeti oluşturmaz.',
          currentCustomer: null, currentOrderId: null, issuedAt: null, returnedAt: null,
          movements: [{ type: 'acquired', date, note: 'İşletme varlığı olarak kaydedildi; ayrıca maliyet yazılmadı.' }]
        });
      }
      if (!saveState()) return;
      renderReturnableContainerPanel();
      showToast(count + ' adet ' + selected.package + ' işletme varlığı olarak kaydedildi.');
        return true;
      });
    }

    // Satış, ürün teslim edilince (konsinyede bayi satışı bildirince) doğar; bütün ekranlar ciro ve alacakta bu tek kuralı kullanır.
    // Konsinye satırları kayıttan türetilir: state içinde yoktur, kimlikleriyle sipariş aranmaz.
    function salesOrders() {
      return HasatLogic.salesRecords(state).filter(order => order.delivery === 'Teslim Edildi');
    }
    function saleCountText(rows) {
      const dealer = rows.filter(order => order.consignmentSale).length, orders = rows.length - dealer;
      return [orders || !dealer ? orders + ' sipariş' : '', dealer ? dealer + ' bayi satışı' : ''].filter(Boolean).join(', ');
    }

    function orderLinesOf(order) {
      if (Array.isArray(order.lines) && order.lines.length) return order.lines;
      return [{ product: order.product, qty: order.qty, pkg: order.pkg, effectiveQty: order.effectiveQty }];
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

    function getOrderListUnitPrice(product, pkgLabel, quantity) {
      const prices = state.listPrices || {};
      const definition = productCatalogEntry(product, { includeArchived: true });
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

    function consignmentSaleUnit(c) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
      return String(c && c.saleUnitSnapshot || (product && product.saleUnit) ||
        (c && c.qtyUnit) || (c && c.product === 'Zeytinyağı' ? 'L' : 'kg'));
    }

    function consignmentStockQuantity(c, quantity) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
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

    function getConsignmentOutstandingMovements(c) {
      if (!c || c.stockMovementsComplete !== true || !Array.isArray(c.stockMovements)) return null;
      const ledgerTotal = c.stockMovements.reduce((sum, movement) =>
        sum + Math.max(0, Number(movement && movement.qty) || 0), 0);
      const recordedTotal = Number(c.stockQty) || consignmentStockQuantity(c, Number(c.sentQty) || 0);
      if (Math.abs(ledgerTotal - recordedTotal) > 0.002) return null;
      const soldStockQty = consignmentStockQuantity(c, Number(c.soldQty) || 0);
      const afterSales = HasatLogic.splitStockMovements(c.stockMovements, soldStockQty);
      if (!afterSales) return null;
      const returned = Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : [];
      if ((Number(c.returnedQty) || 0) > 0 && !Array.isArray(c.returnedStockMovements)) return null;
      const outstanding = HasatLogic.subtractStockMovements(afterSales.remaining, returned);
      if (!outstanding) return null;
      const expectedOutstanding = consignmentStockQuantity(c,
        Math.max(0, (Number(c.sentQty)||0) - (Number(c.soldQty)||0) - (Number(c.returnedQty)||0)));
      const actualOutstanding = outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0);
      return Math.abs(actualOutstanding - expectedOutstanding) <= 0.002 ? outstanding : null;
    }

    function restoreConsignmentStock(c, stockQty) {
      const quantity = Number(stockQty) || 0;
      if (quantity <= 0.000001) return true;
      if (c && c.stockMovementsComplete === true) {
        const outstanding = getConsignmentOutstandingMovements(c);
        const outstandingTotal = Array.isArray(outstanding)
          ? outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;
        return outstanding && Math.abs(outstandingTotal - quantity) <= 0.002 &&
          restoreOrderStockMovements(outstanding);
      }
      // Historical consignments predate batch-level movement snapshots. Preserve
      // their existing recovery path, but never fabricate historical batch links.
      if (c && Object.prototype.hasOwnProperty.call(c, 'stockMovements')) return false;
      return applyFifoStockDelta(c.productId || c.product, quantity, 1);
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


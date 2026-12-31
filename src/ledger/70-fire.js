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

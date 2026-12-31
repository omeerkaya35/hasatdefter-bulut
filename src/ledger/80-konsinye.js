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

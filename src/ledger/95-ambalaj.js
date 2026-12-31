  // Ambalaj: tür ekleme, birim maliyet, stok ve ad düzeltme, sayım ve geri dönüşlü varlık kaydı.

  const packageStockOf = (state, name) => Number((state.pkgStock || {})[name]) || 0;
  const packageCostOf = (state, name) => Number((state.pkgCosts || {})[name]) || 0;
  const packagePurchaseList = state => state.packagingPurchases || [];
  const hasPackageType = (state, name) => Object.prototype.hasOwnProperty.call(state.pkgCosts || {}, name);

  // Ürün stoğu ile ambalaj stoğunun parasal değeri; bütün ekranlar buradan okur.
  function stockWorth(state) {
    return {
      products: (state.stock || []).reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.cost) || 0), 0),
      packages: Object.keys(state.pkgCosts || {}).reduce((sum, name) => sum + packageCostOf(state, name) * packageStockOf(state, name), 0)
    };
  }

  // Stok, sebebini söyleyen bir iz bırakarak değişir.
  function setPackageStock(book, name, newQty, source, id, now) {
    const previousQty = packageStockOf(book, name);
    book.pkgStock[name] = newQty;
    book.packageStockAdjustments = [...(Array.isArray(book.packageStockAdjustments) ? book.packageStockAdjustments : []),
      { id: 'pkg_adj_' + now.getTime() + '_' + id, date: now.toISOString(), name, previousQty, newQty, delta: newQty - previousQty, source }];
  }
  const randomTail = () => Math.random().toString(36).slice(2, 6);

  // 1L cam şişe 0 TL ile tanımlandı. Gerçek maliyet girilince yalnızca maliyeti 0 kalmış
  // 1L cam şişe satırları tamamlanır; başka ambalajın veya dolu bir maliyetin kaydı değişmez.
  function fillMissingGlassLitreCost(book) {
    const name = '1L Cam Şişe', unitCost = packageCostOf(book, name);
    if (!(unitCost > 0)) return;
    for (const order of book.orders || []) {
      let added = 0;
      for (const line of Array.isArray(order.lines) ? order.lines : []) {
        if (line.pkg !== name || line.pkgCostSnapshot !== 0 || !(Number(line.pkgCount) > 0)) continue;
        line.pkgCostSnapshot = cents(Number(line.pkgCount) * unitCost);
        added += line.pkgCostSnapshot;
      }
      if (added > 0) order.pkgCost = cents((Number(order.pkgCost) || 0) + added);
    }
  }
  // Ambalajı değiştiren her işlem böyle biter; message, tamamlama yapılmadan önce hazırlanmış olur.
  const packageDone = (book, message) => { fillMissingGlassLitreCost(book); return done(message); };

  // ---- Ambalajın kullanımı ----

  // O günden bugüne sipariş, fire ve konsinyeyle çıkan net adet.
  function packageUsedSince(state, name, purchase) {
    const day = String(purchase.date || '').slice(0, 10), since = value => String(value || '').slice(0, 10) >= day;
    let moved = 0;
    for (const order of state.orders || []) if (order.stockDeducted === true && since(order.deliveryDate || order.orderDate)) {
      for (const line of orderLinesOf(order)) if (line.pkg === name) moved += positive(line.pkgCount);
    }
    for (const log of state.wasteLogs || []) if (log.package === name && since(log.date)) moved += positive(log.packageCount);
    for (const c of state.consignments || []) if (c.package === name && since(c.date)) moved += Math.max(0, consignmentPackageStockCount(state, c) - positive(c.returnedPackageCount));
    return moved;
  }

  // Alımdan sonra stoktan net çıkan adet: kullanım ile sonradan elle yapılan stok düzeltmeleri.
  function packageMovedSince(state, name, purchase) {
    const stamp = Number((/^pkg_(\d{13})/.exec(purchase.id) || [])[1]) || Date.parse(String(purchase.date || '').slice(0, 10)) || 0;
    return (state.packageStockAdjustments || []).reduce((moved, row) =>
      row.name === name && Date.parse(row.date) > stamp ? moved - (Number(row.delta) || 0) : moved, packageUsedSince(state, name, purchase));
  }

  function repricePackage(book, name, unitOf) {
    return HasatLogic.repricePackageUse(book, name, unitOf, line => calcOrderPkgCost(book, line.productId || line.product, line.qty, name).count);
  }

  function packageEffectText(effect) {
    const parts = [effect.orders && effect.orders + ' sipariş', effect.waste && effect.waste + ' fire/hediye kaydı', effect.consignments && effect.consignments + ' konsinye kaydı'].filter(Boolean);
    return (parts.length ? ' ' + parts.join(' ve ') + ' güncellendi (ambalaj maliyeti ' + (effect.difference > 0 ? '+' : '') + money(effect.difference) + ').' : '') +
      (effect.skipped ? ' Satır maliyeti kayıtlı olmayan ' + effect.skipped + ' eski sipariş değişmedi.' : '');
  }

  // Stoğu eskiden elle yazılmış ambalajlar: kullanılıyor ya da stokta duruyor ama hiç alım kaydı yok.
  function unrecordedPackages(state) {
    const recorded = new Set(packagePurchaseList(state).map(record => record.name)), used = HasatLogic.usedPackageNames(state);
    return Object.keys(state.pkgCosts || {}).filter(name => used.has(name) && !recorded.has(name));
  }

  // ---- Tür ekleme ve düzeltme ----

  function addPackageType(state, input) {
    return change(state, book => {
      const name = String(input.name || '').trim(), qty = Math.max(0, parseInt(input.qty, 10) || 0);
      if (!name) return refuse('');
      book.pkgCosts[name] = Math.max(0, parseFloat(input.cost) || 0);
      if (qty > 0) setPackageStock(book, name, packageStockOf(book, name) + qty, 'package_type_opening_or_addition', randomTail(), input.now);
      else book.pkgStock[name] = packageStockOf(book, name);
      return packageDone(book, 'Ambalaj kalemi eklendi/güncellendi.');
    });
  }

  // Siparişler ambalaja adıyla bağlıdır; ad değişince bağlı kayıtların hepsi birlikte değişir.
  function renamePackage(book, from, to) {
    const swap = (row, field) => { if (row && row[field] === from) row[field] = to; };
    const fixOrder = order => { swap(order, 'pkg'); swap(order, 'package'); (order.lines || []).forEach(line => swap(line, 'pkg')); };
    const returns = (book.customerReturns || []).filter(item => item.undo);
    // Sonradan değişmemiş siparişin iadesi, ad değişse de geri alınabilir kalır.
    const marked = returns.filter(item => item.undo.kept).map(item => ({ undo: item.undo, order: findOrder(book, item.orderId) }))
      .filter(item => item.order && orderMark(item.order) === item.undo.kept.mark);
    for (const map of [book.pkgCosts, book.pkgStock]) if (Object.prototype.hasOwnProperty.call(map, from)) { map[to] = map[from]; delete map[from]; }
    (book.orders || []).forEach(fixOrder);
    for (const { undo } of returns) {
      if (undo.order) fixOrder(undo.order);
      for (const pair of undo.packages || []) if (pair[0] === from) pair[0] = to;
    }
    for (const item of marked) item.undo.kept.mark = orderMark(item.order);
    for (const row of [...(book.consignments || []), ...(book.wasteLogs || []), ...(book.returnableContainerAssets || [])]) swap(row, 'package');
    for (const row of [...packagePurchaseList(book), ...(book.packageStockAdjustments || [])]) swap(row, 'name');
    for (const product of book.productCatalog || []) (product.packages || []).forEach(item => swap(item, 'name'));
  }

  // fixedName: hazır ambalajların litre/kg kapasitesi ada bağlıdır; ad yalnız sonradan eklenenlerde değişir.
  function correctPackage(state, name, fixedName, read, now) {
    return change(state, book => {
      if (!hasPackageType(book, name)) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      const answers = [], ask = (key, fallback) => { const answer = answers.includes(null) ? null : read(key, fallback); answers.push(answer); return answer; };
      const stock = packageStockOf(book, name), nextName = fixedName ? name : ask('name', name), costText = ask('cost', String(packageCostOf(book, name)));
      const stockText = ask('stock', String(stock)), reflect = ask('reflect', '1'), from = reflect === '2' ? ask('from', HasatLogic.toLocalDateKey(now)) : '';
      if (answers.includes(null)) return refuse('');
      const target = nextName.trim(), cost = HasatLogic.parseDecimal(costText), newStock = HasatLogic.parseDecimal(stockText), key = text => text.toLocaleLowerCase('tr-TR');
      if (!target || !Number.isFinite(cost) || cost < 0 || !Number.isInteger(newStock) || newStock < 0 || (reflect === '2' && !isDay(from))) return refuse('Ad, birim maliyet, stok adedi ve tarihi kontrol edin.');
      if (target !== name && (target === 'Ambalajsız' || Object.keys(book.pkgCosts).some(other => other !== name && key(other) === key(target)))) return refuse('Bu adla başka bir ambalaj var.');
      if (reflect !== '1' && !(cost > 0)) return refuse('Eski siparişlere yansıtmak için birim maliyet sıfırdan büyük olmalı.');

      book.pkgCosts[name] = Number(cost.toFixed(4));
      if (newStock !== stock) setPackageStock(book, name, newStock, 'manual_stock_adjustment', randomTail(), now);
      const effect = reflect === '1' ? { difference: 0 } : repricePackage(book, name, date => reflect === '3' || date >= from ? cost : null);
      if (target !== name) renamePackage(book, name, target);
      return { ...packageDone(book, target + ' güncellendi.' + packageEffectText(effect)), name: target };
    });
  }

  // ---- Sayım ----

  // counts: [ambalaj, yazılan adet]. Boş satır sayılmamış demektir.
  function packageCountRows(state, counts) {
    return counts.filter(([name, text]) => hasPackageType(state, name) && String(text ?? '').trim() !== '')
      .map(([name, text]) => ({ name, counted: Number(text), stock: packageStockOf(state, name), cost: packageCostOf(state, name) }));
  }

  function countDifference(value) {
    return (value > 0 ? '+' : '−') + num(Math.abs(value));
  }

  // Yalnız yazılan satırlar değişir, her fark iz bırakır; maliyete dokunulmaz.
  function countPackages(state, counts, now) {
    return change(state, book => {
      const rows = packageCountRows(book, counts), different = rows.filter(row => row.counted !== row.stock), wrong = rows.find(row => !Number.isInteger(row.counted) || row.counted < 0);
      if (!rows.length) return refuse('Saydığınız en az bir ambalajın adedini yazın.');
      if (wrong) return refuse(wrong.name + ': adet sıfır veya daha büyük bir tam sayı olmalı.');
      if (!different.length) return { ...refuse(rows.length + ' ambalaj sayıldı, hepsi tutuyor. Stok değişmedi.'), matches: true };
      different.forEach((row, i) => setPackageStock(book, row.name, row.counted, 'stock_count', i, now));
      const text = different.slice(0, 3).map(row => row.name + ' ' + countDifference(row.counted - row.stock)).join(', ') + (different.length > 3 ? ' ve ' + (different.length - 3) + ' ambalaj daha' : '');
      return packageDone(book, 'Sayım kaydedildi: ' + rows.length + ' ambalaj sayıldı, ' + different.length + ' fark düzeltildi (' + text + ').');
    });
  }

  // ---- Geri dönüşlü varlık: gider ya da stok maliyeti oluşturmaz ----

  function returnablePackageChoices(state) {
    const choices = activeProductDefinitions(state).flatMap(product => (product.packages || [])
      .filter(item => item && item.active !== false && item.returnable === true && item.isPackaging !== false)
      .map(item => ({ productId: product.id, product: product.name, packageId: item.id, package: item.name, capacity: Number(item.capacity), capacityUnit: item.unit || product.saleUnit })));
    const isOilDrum = item => item.package === '80L İade Bidon' && item.productId === 'prd_oil';
    if (!choices.some(isOilDrum)) choices.push({ productId: 'prd_oil', product: productCatalogEntry(state, 'prd_oil', { includeArchived: true })?.name || 'Zeytinyağı', packageId: null, package: '80L İade Bidon', capacity: 80, capacityUnit: 'L' });
    return { choices, initial: String(choices.findIndex(isOilDrum) + 1) };
  }

  function addReturnableAssets(state, read, now) {
    return change(state, book => {
      const { choices, initial } = returnablePackageChoices(book), picked = read('package', initial);
      if (picked === null) return refuse('');
      const choice = choices[Number(picked) - 1];
      if (!choice) return refuse('Geçersiz geri dönüşlü ambalaj seçimi.');
      const answer = read('count', '1'), count = answer === null ? 0 : HasatLogic.parseDecimal(answer);
      if (answer === null) return refuse('');
      if (!Number.isInteger(count) || count < 1 || count > 500) return refuse('Varlık adedi 1 ile 500 arasında tam sayı olmalıdır.');
      const assets = book.returnableContainerAssets = Array.isArray(book.returnableContainerAssets) ? book.returnableContainerAssets : [];
      const existing = assets.filter(asset => returnableAssetMatchesRequirement(asset, choice)).length, date = HasatLogic.toLocalDateKey(now), plain = value => String(value).replace(/[^A-Za-z0-9_-]/g, '');
      for (let i = 1; i <= count; i++) {
        assets.push({
          id: 'rc_' + plain(choice.productId) + '_' + plain(choice.packageId || 'legacy') + '_' + now.getTime().toString(36) + '_' + (existing + i),
          productId: choice.productId, packageId: choice.packageId || null, product: choice.product, package: choice.package,
          capacity: choice.capacity, capacityUnit: choice.capacityUnit, ...(choice.package === '80L İade Bidon' ? { capacityL: 80 } : {}),
          status: 'available', acquisitionDate: date, acquisitionCost: null,
          acquisitionNote: 'İşletmeye ait geri dönüşlü ambalaj fiziksel varlığı. Kayıt tek başına yeni gider veya stok maliyeti oluşturmaz.',
          currentCustomer: null, currentOrderId: null, issuedAt: null, returnedAt: null,
          movements: [{ type: 'acquired', date, note: 'İşletme varlığı olarak kaydedildi; ayrıca maliyet yazılmadı.' }]
        });
      }
      return done(count + ' adet ' + choice.package + ' işletme varlığı olarak kaydedildi.');
    });
  }

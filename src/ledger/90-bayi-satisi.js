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

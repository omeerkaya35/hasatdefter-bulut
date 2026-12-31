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

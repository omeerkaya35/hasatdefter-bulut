  // Haftalık toplamlar ve hafta kapanışı. Satışın haftası teslim gününe göredir; geç teslim edilen sipariş kapanmış haftada kaybolmaz.

  function weekTotals(state, week) {
    const rows = salesOrders(state).filter(order => { const day = HasatLogic.saleDateKey(order); return day && HasatLogic.getISOWeekKey(day) === week; });
    const sum = (list, read) => list.reduce((total, order) => total + read(order), 0), sale = order => Number(order.saleTotal) || 0;
    const revenue = sum(rows, sale), collected = sum(rows, HasatLogic.getOrderCollected), dealer = rows.filter(order => order.consignmentSale);
    return { week, revenue, collected, receivable: Math.max(0, revenue - collected),
      // Kasaya giren paraya, satışın haftasına değil ödemenin gününe göre bakılır.
      cashReceived: HasatLogic.sumReceipts(HasatLogic.cashRecords(state), day => HasatLogic.getISOWeekKey(day) === week),
      orderCount: rows.length - dealer.length, dealerSaleCount: dealer.length, dealerRevenue: sum(dealer, sale) };
  }

  const isClosed = closing => !!closing && closing.voided !== true;

  function closedWeeks(state, currentWeek) {
    return listOf(state.weeklyClosings).filter(item => isClosed(item) && item.week < currentWeek);
  }

  // Biten haftaları kapatır; kapanmış hafta yeniden hesaplanmaz. Yapılacak iş yoksa boş ret döner.
  function closeElapsedWeeks(state, now) {
    const currentWeek = HasatLogic.getISOWeekKey(now), isEarly = closing => isClosed(closing) && closing.week >= currentWeek;
    if (!currentWeek || (state.activeWeek === currentWeek && state.weekReceiptPrinted === false && !listOf(state.weeklyClosings).some(isEarly))) return refuse('');
    return change(state, book => {
      const closings = book.weeklyClosings = listOf(book.weeklyClosings);
      for (const closing of closings.filter(isEarly)) Object.assign(closing, { voided: true, voidReason: 'Hafta bitmeden manuel geçişle oluşturulmuş kayıt' });
      const last = closedWeeks(book, currentWeek).map(item => item.week).sort().pop();
      let week = book.activeWeek;
      if (!/^\d{4}-W\d{2}$/.test(String(week || '')) || week > currentWeek) week = last ? HasatLogic.addISOWeeks(last, 1) : currentWeek;
      for (; week < currentWeek; week = HasatLogic.addISOWeeks(week, 1)) {
        if (closings.some(item => isClosed(item) && item.week === week)) continue;
        const { revenue, collected, receivable, cashReceived, orderCount } = weekTotals(book, week);
        closings.push({ week, revenue, collected, receivable, cashReceived, orderCount, autoClosed: true, forced: false, basis: 'delivery', closedAt: now.toISOString() });
      }
      Object.assign(book, { activeWeek: currentWeek, weekReceiptPrinted: false });
      return done();
    });
  }

  // Geçen hafta kapandıktan sonra o haftaya girilen veya düzeltilen satışın tutarı; cari raporda ayrı yazılır.
  function lateChangeOfLastWeek(state, currentWeek) {
    const last = closedWeeks(state, currentWeek).find(item => item.basis === 'delivery' && item.week === HasatLogic.addISOWeeks(currentWeek, -1));
    const change = last ? cents(weekTotals(state, last.week).revenue - (Number(last.revenue) || 0)) : 0;
    return Math.abs(change) > 0.01 ? { week: last.week, change } : null;
  }

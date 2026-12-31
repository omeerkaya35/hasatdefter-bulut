    // Haftalık rapor ve hafta kapanışı.

    function getOrdersForWeek(weekKey) {
      return salesOrders().filter(order => {
        // Satış, teslim edildiği haftaya yazılır; geç teslim edilen sipariş kapanmış haftada kaybolmaz.
        const dateValue = HasatLogic.saleDateKey(order);
        return dateValue && HasatLogic.getISOWeekKey(dateValue) === weekKey;
      });
    }

    // Hafta içinde kasaya giren para: siparişin haftasına değil, ödemenin gününe bakılır.
    function cashReceivedInWeek(weekKey) {
      return HasatLogic.sumReceipts(HasatLogic.cashRecords(state), day => HasatLogic.getISOWeekKey(day) === weekKey);
    }

    // Hafta kapanışı siparişlerden türetilen bir sistem kaydıdır: kullanıcıdan onay istemez ve bulut
    // yazımı başlatmaz (iki cihaz aynı anda kapanış yaparsa çakışma oluşurdu); sonraki kayıtla eşitlenir.
    function closeElapsedWeeks() {
      const currentWeek = HasatLogic.getISOWeekKey(new Date());
      if (!currentWeek) return false;
      let changed = false;
      state.weeklyClosings = Array.isArray(state.weeklyClosings) ? state.weeklyClosings : [];

      // Future/current-week manual closings from the old control are invalid.
      state.weeklyClosings.forEach(closing => {
        if (closing && closing.week >= currentWeek && closing.voided !== true) {
          closing.voided = true;
          closing.voidReason = 'Hafta bitmeden manuel geçişle oluşturulmuş kayıt';
          changed = true;
        }
      });

      const validClosings = state.weeklyClosings.filter(item => item && item.voided !== true && item.week < currentWeek);
      const lastClosed = validClosings.map(item => item.week).sort().pop();
      let cursor = state.activeWeek;
      if (!/^\d{4}-W\d{2}$/.test(String(cursor || '')) || cursor > currentWeek) {
        cursor = lastClosed ? HasatLogic.addISOWeeks(lastClosed, 1) : currentWeek;
        changed = true;
      }

      while (cursor < currentWeek) {
        const alreadyClosed = state.weeklyClosings.some(item => item && item.week === cursor && item.voided !== true);
        if (!alreadyClosed) {
          const weeklyOrders = getOrdersForWeek(cursor);
          const revenue = weeklyOrders.reduce((sum, order) => sum + (Number(order.saleTotal) || 0), 0);
          const collected = weeklyOrders.reduce((sum, order) => sum + getOrderCollected(order), 0);
          state.weeklyClosings.push({
            week: cursor, revenue, collected,
            receivable: Math.max(0, revenue - collected),
            cashReceived: cashReceivedInWeek(cursor),
            orderCount: weeklyOrders.filter(order => !order.consignmentSale).length,
            autoClosed: true, forced: false, basis: 'delivery',
            closedAt: new Date().toISOString()
          });
          changed = true;
        }
        cursor = HasatLogic.addISOWeeks(cursor, 1);
      }

      if (state.activeWeek !== currentWeek) {
        state.activeWeek = currentWeek;
        changed = true;
      }
      if (state.weekReceiptPrinted !== false) {
        state.weekReceiptPrinted = false;
        changed = true;
      }
      if (changed) {
        committedStateSnapshot = structuredClone(state);
        persistCommittedLocally();
      }
      return changed;
    }

    // Kapanmış hafta değiştirilmez; o haftaya sonradan girilen veya düzeltilen satış tutarı cari raporda ayrı yazılır.
    function lateChangeOfLastWeek(currentWeek) {
      const last = (state.weeklyClosings || []).find(item => item && item.voided !== true && item.basis === 'delivery' && item.week === HasatLogic.addISOWeeks(currentWeek, -1));
      if (!last) return null;
      const change = Number((getOrdersForWeek(last.week).reduce((sum, order) => sum + (Number(order.saleTotal) || 0), 0) - (Number(last.revenue) || 0)).toFixed(2));
      return Math.abs(change) > 0.01 ? { week: last.week, change } : null;
    }

    function buildWeeklyReceiptText() {
      const currentWeek = HasatLogic.getISOWeekKey(new Date());
      const weeklyOrders = getOrdersForWeek(currentWeek);
      const rev = weeklyOrders.reduce((a, o) => a + (Number(o.saleTotal) || 0), 0);
      const col = weeklyOrders.reduce((a, o) => a + getOrderCollected(o), 0);
      const rem = Math.max(0, rev - col), late = lateChangeOfLastWeek(currentWeek);
      return [
        'HASATDEFTER — HAFTALIK RAPOR',
        `Hafta: ${currentWeek}`,
        `Dönem: ${fmtDate(HasatLogic.toLocalDateKey(new Date()))} itibarıyla devam ediyor`,
        `Teslim edilen sipariş: ${weeklyOrders.filter(o => !o.consignmentSale).length}`,
        ...(weeklyOrders.some(o => o.consignmentSale) ? [`Bayi konsinye satışı: ${fmtTRY(weeklyOrders.reduce((a, o) => a + (o.consignmentSale ? Number(o.saleTotal) || 0 : 0), 0))} (ciroya dahil)`] : []),
        `Ciro: ${fmtTRY(rev)} | Bu satışlardan tahsil edilen: ${fmtTRY(col)} | Kalan: ${fmtTRY(rem)}`,
        `Bu hafta alınan ödemeler (eski borçlar ve ön ödemeler dahil): ${fmtTRY(cashReceivedInWeek(currentWeek))}`,
        ...(late ? [`Geçen hafta (${late.week}) kapandıktan sonra o haftanın satışında ${late.change > 0 ? 'artış' : 'azalış'}: ${fmtTRY(Math.abs(late.change))} (bu haftanın cirosuna dahil değil)`] : []),
        'Kapanış: Pazar 23.59 (Europe/Istanbul) · Otomatik'
      ].join('\n');
    }

    function renderWeeklyClosing() {
      closeElapsedWeeks();
      renderWeeklyPreview();
    }

    // Yalnızca görüntüler; hafta kapatmaz ve kayıt yazmaz. Her veri değişikliğinde renderAll çağırır.
    function renderWeeklyPreview() {
      const st = document.getElementById('weekStatusText');
      const pre = document.getElementById('weekReceiptPreview');
      if (!st || !pre) return;
      const currentWeek = HasatLogic.getISOWeekKey(new Date());
      const doneCount = (state.weeklyClosings || []).filter(item => item && item.voided !== true && item.week < currentWeek).length;
      st.textContent = `${currentWeek} haftası, bugüne kadar · ${doneCount} hafta kapandı`;
      pre.textContent = buildWeeklyReceiptText();
      // Kutular kopyalanan metnin kendisinden okunur; ayrı hesap yapılmaz.
      document.getElementById('weekFigures').innerHTML = pre.textContent.split('\n').slice(3, -1).flatMap(line => line.split(' | ')).map(line => {
        const at = line.lastIndexOf(': '), [, value, note] = line.slice(at + 2).match(/^(.*?)(?: \((.*)\))?$/);
        const [, label, more] = line.slice(0, at).match(/^(.*?)(?: \(([^()]*)\))?$/);
        return '<div><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(value) + '</dd>' + (note || more ? '<small>' + escapeHtml(note || more) + '</small>' : '') + '</div>';
      }).join('');
    }

    document.getElementById('printWeekReceiptBtn').addEventListener('click', () => {
      const txt = buildWeeklyReceiptText();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(
          () => showToast('Haftalık rapor kopyalandı.'),
          () => showToast('Rapor ekranda hazır; kopyalama başarısız.')
        );
      } else showToast('Haftalık rapor ekranda hazır.');
    });

    // Check on startup, tab visibility, focus and periodically while the app remains open.
    function refreshWeeklyCalendar() {
      renderWeeklyClosing();
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshWeeklyCalendar();
    });
    window.addEventListener('focus', refreshWeeklyCalendar);
    setInterval(refreshWeeklyCalendar, 30000);

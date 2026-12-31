    // Haftalık rapor ve hafta kapanışı.

    // Hafta kapanışı siparişlerden türetilen bir sistem kaydıdır: kullanıcıdan onay istemez ve bulut
    // yazımı başlatmaz (iki cihaz aynı anda kapanış yaparsa çakışma oluşurdu).
    function closeElapsedWeeks() { return keepDerived(HasatLedger.closeElapsedWeeks(state, new Date())); }

    function buildWeeklyReceiptText() {
      const currentWeek = HasatLogic.getISOWeekKey(new Date()), total = HasatLedger.weekTotals(state, currentWeek), late = HasatLedger.lateChangeOfLastWeek(state, currentWeek);
      return [
        'HASATDEFTER — HAFTALIK RAPOR',
        `Hafta: ${currentWeek}`,
        `Dönem: ${fmtDate(HasatLogic.toLocalDateKey(new Date()))} itibarıyla devam ediyor`,
        `Teslim edilen sipariş: ${total.orderCount}`,
        ...(total.dealerSaleCount ? [`Bayi konsinye satışı: ${fmtTRY(total.dealerRevenue)} (ciroya dahil)`] : []),
        `Ciro: ${fmtTRY(total.revenue)} | Bu satışlardan tahsil edilen: ${fmtTRY(total.collected)} | Kalan: ${fmtTRY(total.receivable)}`,
        `Bu hafta alınan ödemeler (eski borçlar ve ön ödemeler dahil): ${fmtTRY(total.cashReceived)}`,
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
      const doneCount = HasatLedger.closedWeeks(state, currentWeek).length;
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

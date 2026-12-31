    // Ortak yardımcılar: biçimlendirme, sayı okuma, kopyalama ve dosya indirme.

    // Tek biçimlendirme noktası: sayı, yüzde ve tarihler her ekranda Türkçe yazılır.
    function fmtTRY(value) { return HasatLogic.formatMoney(value); }
    function fmtNum(value, maxDigits = 2, minDigits = 0) { return HasatLogic.formatNumber(value, maxDigits, minDigits); }
    function fmtDate(value) { return HasatLogic.formatDate(value); }
    function parseDecimal(value) { return HasatLogic.parseDecimal(value); }
    function fmtPct(value, digits = 1) {
      const n = Number(value) || 0;
      return (n < 0 && Number(n.toFixed(digits)) !== 0 ? '-' : '') + '%' + fmtNum(Math.abs(n), digits, digits);
    }
    function copyText(text, okMessage, failMessage) {
      const fail = () => showToast(failMessage || 'Kopyalama başarısız. Tarayıcı izinlerini kontrol edin.');
      if (!navigator.clipboard || !navigator.clipboard.writeText) { fail(); return; }
      navigator.clipboard.writeText(text).then(() => showToast(okMessage), fail);
    }

    function escapeHtml(str) {
      return String(str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
    }

    function downloadText(text, name) {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    function downloadCsv(filename, rows) {
      // Türkçe Excel noktalı virgül ve ondalık virgül bekler; formül gibi başlayan metinler etkisizleştirilir.
      const cell = value => {
        const text = String(value);
        return `"${(/^[=+\-@\t\r]/.test(text) && !/^-?[\d,]+$/.test(text) ? "'" + text : text).replace(/"/g, '""')}"`;
      };
      const csv = rows.map(row => row.map(cell).join(';')).join('\r\n');
      downloadBlob(filename, new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }));
    }
    function downloadBlob(filename, blob) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

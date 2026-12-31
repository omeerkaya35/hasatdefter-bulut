    // Ortak yardımcılar: biçimlendirme, sayı okuma, kopyalama ve dosya indirme.

    function fmtTRY(val) {
      const n = Number.isFinite(val) ? val : 0;
      return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
    }

    // Tek biçimlendirme noktası: sayı, yüzde ve tarihler her ekranda Türkçe yazılır.
    function fmtNum(value, maxDigits = 2, minDigits = 0) {
      return (Number(value) || 0).toLocaleString('tr-TR', { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits });
    }
    function fmtPct(value, digits = 1) {
      const n = Number(value) || 0;
      return (n < 0 && Number(n.toFixed(digits)) !== 0 ? '-' : '') + '%' + fmtNum(Math.abs(n), digits, digits);
    }
    // Kayıtlarda ISO saklanan tarihleri (2026-12-10) metin içinde 10.12.2026 olarak gösterir.
    function fmtDate(value) {
      return String(value ?? '').replace(/(^|[^\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g, '$1$4.$3.$2');
    }
    // Türkçe klavyede yazılan "2,5" ile "2.5" aynı sayıdır.
    function parseDecimal(value) {
      const text = String(value ?? '').trim();
      return text === '' ? NaN : Number(text.replace(',', '.'));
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

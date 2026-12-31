  // Defter işlemleri, ortak kısım. Kaydı değiştiren her işlem kopyada çalışır, verilen kayda dokunmaz:
  // { ok: false, message } reddeder ve gerekçesini söyler (boş metin: vazgeçildi veya yapılacak iş yok);
  // { ok: true, state, message } yeni kaydı ve gösterilecek bildirimi verir.
  // Eksik bilgi read(alan, varsayılan) ile sorulur; null yanıt vazgeçmek demektir.

  const num = HasatLogic.formatNumber, money = HasatLogic.formatMoney;
  const refuse = (message, field) => ({ ok: false, message, field: field || '' });
  const done = message => ({ ok: true, message: message || '' });
  function change(state, work) {
    const book = structuredClone(state), result = work(book);
    return result.ok ? { ...result, state: book } : result;
  }
  const positive = value => Math.max(0, Number(value) || 0);
  const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const recordStamp = () => Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const isRecordedCost = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
  const addPackages = (book, name, count) => { book.pkgStock[name] = (Number(book.pkgStock[name]) || 0) + count; };

/* HasatDefter domain logic shared by the app and regression tests. */
(function attachHasatLogic(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HasatLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createHasatLogic() {
  'use strict';

  // Single source of truth for the default oil density used across the app (kg per litre).
  const DEFAULT_OIL_KG_PER_LITRE = 0.910;

  const OIL_PACKAGE_CAPACITIES = Object.freeze({
    '750 ml Cam Şişe': 0.75,
    '1L Cam Şişe': 1,
    '1L PET Şişe': 1,
    '3L PET Şişe': 3,
    '3L Teneke': 3,
    '5L PET Şişe': 5,
    '5L Teneke': 5,
    '80L İade Bidon': 80,
    'Ambalajsız': 1
  });
  const FIG_PACKAGE_CAPACITIES = Object.freeze({
    '500g Sızdırmaz Kap': 0.5,
    '1 kg Sızdırmaz Kap': 1,
    '2 kg Sızdırmaz Kap': 2,
    'Poşet': 5
  });

  /* Ürün tanımında hacmi bulunmayan eski kayıtlar için bilinen ambalaj hacmi. Bilinmeyen, ambalajsız ve
     geri dönüşlü kaplar 0 döner; miktar o zaman elle istenir. */
  function knownPackageCapacity(label) {
    if (label === 'Ambalajsız' || isReturnableContainer(label)) return 0;
    return [OIL_PACKAGE_CAPACITIES, FIG_PACKAGE_CAPACITIES].map(table => Object.prototype.hasOwnProperty.call(table, label) ? table[label] : 0).find(Boolean) || 0;
  }

  function positiveNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : fallback;
  }

  function getOilPkgCapacity(label) {
    return OIL_PACKAGE_CAPACITIES[label] || 1;
  }

  function getFigPkgCapacity(label) {
    return FIG_PACKAGE_CAPACITIES[label] || 1;
  }

  function getStockCategory(product) {
    // Product grades are separate inventory pools. Premium and A3 must never
    // consume one another's stock unless an explicit conversion is recorded.
    return String(product || '');
  }

  function oilLitresToKg(litres, kgPerLitre = DEFAULT_OIL_KG_PER_LITRE) {
    const qty = Math.max(0, Number(litres) || 0);
    const factor = positiveNumber(kgPerLitre, DEFAULT_OIL_KG_PER_LITRE);
    return Number((qty * factor).toFixed(3));
  }

  function oilKgToLitres(kilograms, kgPerLitre = DEFAULT_OIL_KG_PER_LITRE) {
    const qty = Math.max(0, Number(kilograms) || 0);
    const factor = positiveNumber(kgPerLitre, DEFAULT_OIL_KG_PER_LITRE);
    return Number((qty / factor).toFixed(3));
  }

  function getWalnutBagCount(kilograms) {
    const qty = Math.max(0, Number(kilograms) || 0);
    if (qty <= 0) return 0;
    if (qty <= 5) return 1;
    if (qty <= 10) return 2;
    return Math.ceil(qty / 5);
  }

  // Kapasitesi programda tanımlı ambalaj mı? Bilinmeyen ambalajda adet denetlenemez.
  function hasKnownPackageCapacity(product, packageLabel) {
    const name = String(product || ''), label = String(packageLabel || '').trim();
    if (name === 'Zeytinyağı') return Object.prototype.hasOwnProperty.call(OIL_PACKAGE_CAPACITIES, label);
    return name.startsWith('Kuru İncir') && Object.prototype.hasOwnProperty.call(FIG_PACKAGE_CAPACITIES, label);
  }

  function getPackageCount(product, qty, packageLabel) {
    const quantity = Math.max(0, Number(qty) || 0);
    if (quantity <= 0) return 0;
    // Walnut sales and explicitly unpackaged oil deliveries have no package units.
    if (product === 'Ceviz' || (product === 'Zeytinyağı' && String(packageLabel || '').trim() === 'Ambalajsız')) return 0;
    const capacity = product === 'Zeytinyağı'
      ? getOilPkgCapacity(packageLabel)
      : (String(product || '').startsWith('Kuru İncir') ? getFigPkgCapacity(packageLabel) : 1);
    return Math.ceil((quantity / capacity) - 0.0000001);
  }

  function orderLinePhysicalQty(line) {
    const qty = Math.max(0, Number(line && line.qty) || 0);
    if (line && line.product === 'Zeytinyağı') {
      if (line.qtyUnit === 'L') return qty;
      return Math.max(0, Number(line.effectiveQty) || (qty * getOilPkgCapacity(line.pkg)));
    }
    return qty;
  }

  function orderLineStockQty(line, kgPerLitre = DEFAULT_OIL_KG_PER_LITRE) {
    const qty = Math.max(0, Number(line && line.qty) || 0);
    const snapshot = line && line.saleToStockFactorSnapshot;
    if (snapshot !== null && snapshot !== undefined && snapshot !== '' &&
        Number.isFinite(Number(snapshot)) && Number(snapshot) > 0) {
      return Number((qty * Number(snapshot)).toFixed(6));
    }
    const physicalQty = orderLinePhysicalQty(line || {});
    return line && line.product === 'Zeytinyağı'
      ? oilLitresToKg(physicalQty, kgPerLitre)
      : Number(physicalQty.toFixed(3));
  }

  // Recover legacy non-sales stock exits using their recorded unit when stockQty/FIFO detail is absent.
  // In particular, 1 kg of oil must not be mistaken for 1 litre (0.91 kg) during an edit.
  function getWasteStockQty(item, kgPerLitre = DEFAULT_OIL_KG_PER_LITRE) {
    if (!item || (item.type === 'Hediye' && item.product === 'Boş 750 ml Cam Şişe')) return 0;
    const recorded = item.stockQty;
    if (recorded !== null && recorded !== undefined && recorded !== '' &&
        Number.isFinite(Number(recorded)) && Number(recorded) >= 0) return Number(recorded);
    const qty = Math.max(0, Number(item.qty) || 0);
    const isOil = item.productId === 'prd_oil' || item.product === 'Zeytinyağı';
    // Legacy waste exits could be entered directly in kg. That unit is already
    // the stock unit and must not receive the oil litre-to-kg factor.
    if (isOil && item.qtyUnit === 'kg') return Number(qty.toFixed(3));
    const factor = Number(item.saleToStockFactorSnapshot);
    if (Number.isFinite(factor) && factor > 0) return Number((qty * factor).toFixed(6));
    if (isOil) return oilLitresToKg(qty, kgPerLitre);
    return Number(qty.toFixed(3));
  }

  function getOrderListUnitPrice(product, packageLabel, quantity, listPrices = {}) {
    if (product === 'Zeytinyağı') {
      const litres = Number(quantity) > 0 ? Number(quantity) : getOilPkgCapacity(packageLabel);
      return litres >= 3
        ? (Number(listPrices['ZeytinyağıBulk']) || 400)
        : (Number(listPrices['Zeytinyağı']) || 425);
    }
    return Number(listPrices[product]) || 0;
  }

  function migrateOilOrderLine(inputLine, order, sourceSchemaVersion, listPrices = {}) {
    const line = { ...(inputLine || {}) };
    if (line.product !== 'Zeytinyağı') return line;
    const capacity = getOilPkgCapacity(line.pkg);
    if (Number(sourceSchemaVersion) < 4 && line.qtyUnit !== 'L') {
      const oldPackageCount = Math.max(0, Number(line.pkgCount) || Number(line.qty) || 0);
      const litres = Number(line.effectiveQty) > 0
        ? Number(line.effectiveQty)
        : (Number(line.qty) || 0) * capacity;
      const oldUnitPrice = Number(line.unitPrice) || (oldPackageCount > 0 ? (Number(order && order.saleTotal) || 0) / oldPackageCount : 0);
      line.qty = Number(litres.toFixed(3));
      line.qtyUnit = 'L';
      line.pkgCount = oldPackageCount || Math.ceil(litres / capacity);
      line.effectiveQty = line.qty;
      line.unitPrice = Number((oldUnitPrice / capacity).toFixed(4));
      line.listUnitPriceSnapshot = capacity >= 3
        ? (Number(listPrices['ZeytinyağıBulk']) || 400)
        : (Number(listPrices['Zeytinyağı']) || 425);
    } else {
      line.qty = Math.max(0, Number(line.qty) || 0);
      line.qtyUnit = 'L';
      line.effectiveQty = line.qty;
      line.pkgCount = Math.max(0, Number(line.pkgCount) || Math.ceil(line.qty / capacity));
      if (!(Number(line.listUnitPriceSnapshot) > 0)) {
        line.listUnitPriceSnapshot = line.qty >= 3
          ? (Number(listPrices['ZeytinyağıBulk']) || 400)
          : (Number(listPrices['Zeytinyağı']) || 425);
      }
    }
    return line;
  }


  function formatNumber(value, maxDigits = 2, minDigits = 0) {
    return (Number(value) || 0).toLocaleString('tr-TR', { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits });
  }

  function formatMoney(value) {
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);
  }

  // Kayıtlarda ISO saklanan tarihleri (2026-12-10) metin içinde 10.12.2026 olarak gösterir.
  function formatDate(value) {
    return String(value ?? '').replace(/(^|[^\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g, '$1$4.$3.$2');
  }

  // Türkçe klavyede yazılan "2,5" ile "2.5" aynı sayıdır.
  function parseDecimal(value) {
    const text = String(value ?? '').trim();
    return text === '' ? NaN : Number(text.replace(',', '.'));
  }

  function toLocalDateKey(input = new Date()) {
    if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) return input;
    const date = input instanceof Date ? input : new Date(input);
    if (!Number.isFinite(date.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function getIstanbulDateTime(input = new Date()) {
    const date = input instanceof Date ? input : new Date(input);
    if (!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'medium', hour12: false
    }).format(date);
  }

  function getISOWeekKey(input = new Date()) {
    const key = toLocalDateKey(input);
    if (!key) return '';
    const [year, month, day] = key.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    const weekday = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - weekday + 3);
    const isoYear = date.getUTCFullYear();
    const jan4 = new Date(Date.UTC(isoYear, 0, 4));
    const jan4Weekday = (jan4.getUTCDay() + 6) % 7;
    const firstThursday = new Date(Date.UTC(isoYear, 0, 4 - jan4Weekday + 3));
    const week = 1 + Math.round((date.getTime() - firstThursday.getTime()) / 604800000);
    return `${isoYear}-W${String(week).padStart(2, '0')}`;
  }

  function addISOWeeks(weekKey, count = 1) {
    const match = String(weekKey || '').match(/^(\d{4})-W(\d{2})$/);
    if (!match) return getISOWeekKey(new Date());
    const year = Number(match[1]);
    const week = Number(match[2]);
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const mondayOffset = (jan4.getUTCDay() + 6) % 7;
    const monday = new Date(Date.UTC(year, 0, 4 - mondayOffset + ((week - 1 + Number(count || 0)) * 7)));
    const dateKey = `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, '0')}-${String(monday.getUTCDate()).padStart(2, '0')}`;
    return getISOWeekKey(dateKey);
  }

  function getOrderCollected(order) {
    const total = Math.max(0, Number(order && order.saleTotal) || 0);
    if (order && order.payment === 'Ödendi') return total;
    if (order && order.payment === 'Kısmen Ödendi') {
      return Math.min(total, Math.max(0, Number(order.collectedAmount) || 0));
    }
    // Backward compatibility for older records that stored partial receipts
    // in a separate legacy field while their visible status was unpaid.
    return Math.min(total, Math.max(0, Number(order && order.legacyPartialCollectedAmount) || 0));
  }

  function normalizePayment(payment, saleTotal, collectedAmount) {
    const total = Math.max(0, Number(saleTotal) || 0);
    if (payment === 'Ödendi') return 'Ödendi';
    const collected = Math.min(total, Math.max(0, Number(collectedAmount) || 0));
    if (payment === 'Kısmen Ödendi') {
      if (total > 0 && collected + 0.005 >= total) return 'Ödendi';
      return collected > 0 ? 'Kısmen Ödendi' : 'Ödenmedi';
    }
    return 'Ödenmedi';
  }

  const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const roundQty = value => Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;

  // Payment history. getOrderCollected stays the single source of truth for totals; the
  // ledger only explains it. Any amount the ledger cannot explain (records older than
  // 4.6, or an edit made by an older app version) is shown as an undated receipt.
  function getOrderPayments(order) {
    const rows = (Array.isArray(order && order.payments) ? order.payments : [])
      .filter(item => item && Number.isFinite(Number(item.amount)) && Number(item.amount) !== 0)
      .map(item => ({ ...item, amount: roundMoney(item.amount) }));
    const gap = roundMoney(getOrderCollected(order) - rows.reduce((sum, item) => sum + item.amount, 0));
    if (gap > 0.004) rows.unshift({ id: 'pay_opening_' + String(order && order.id || ''), date: '', amount: gap, note: 'Önceki tahsilat' });
    else if (gap < -0.004) rows.push({ id: 'pay_adjust_' + String(order && order.id || ''), date: '', amount: gap, note: 'Tahsilat düzeltmesi' });
    return rows;
  }

  // Satışın günü (YYYY-MM-DD): teslim günü; sipariş gününden önce yazılmışsa sipariş günü. Haftalık rapor, Analiz Merkezi
  // ve grafikler aynı günü kullanır. Teslim edilmeyen siparişte sipariş günüdür.
  function saleDateKey(order) {
    const source = order || {}, day = value => (/^\d{4}-\d{2}-\d{2}/.test(String(value || '')) ? String(value).slice(0, 10) : '');
    const ordered = day(source.orderDate) || day(source.date), delivered = source.delivery === 'Teslim Edildi' ? day(source.deliveryDate) : '';
    if (ordered || delivered) return delivered > ordered ? delivered : ordered;
    return day(source.createdAt) ? toLocalDateKey(new Date(source.createdAt)) : '';
  }

  // Alınan paraların toplamı; tarihi olmayan eski ödemede sipariş tarihi esas alınır.
  function sumReceipts(orders, matchesDay) {
    let cents = 0;
    for (const order of Array.isArray(orders) ? orders : []) {
      if (!order) continue;
      const fallback = String(order.orderDate || order.deliveryDate || order.date || order.createdAt || '').slice(0, 10);
      for (const row of getOrderPayments(order)) {
        const day = String(row.date || '').slice(0, 10) || fallback;
        if (day && matchesDay(day)) cents += Math.round(row.amount * 100);
      }
    }
    return cents / 100;
  }

  function customerKey(name) {
    return String(name || '').trim().toLocaleLowerCase('tr-TR');
  }

  // Uluslararası biçim (yalnız rakam) döner; tanınmayan numarada boş metin.
  function normalizePhone(value) {
    const text = String(value || '').trim();
    let digits = text.replace(/\D/g, '');
    if (text.startsWith('00')) digits = digits.slice(2);
    else if (!text.startsWith('+')) {
      if (digits.length === 11 && digits[0] === '0') digits = '90' + digits.slice(1);
      else if (digits.length === 10 && digits[0] !== '0') digits = '90' + digits;
    }
    if (/^900\d{10}$/.test(digits)) digits = '90' + digits.slice(3);
    if (digits.startsWith('90')) return /^90[1-9]\d{9}$/.test(digits) ? digits : '';
    return /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
  }

  // Bir müşterinin hesap özeti. Borç yalnız satışa dönüşmüş siparişlerden doğar; bekleyen
  // teslimat ve onun ön ödemesi bakiyeye karışmaz, ayrı döner. Tutarlar kuruş olarak toplanır.
  function buildCustomerStatement(orders = [], today = toLocalDateKey(new Date())) {
    const cents = value => Math.round((Number(value) || 0) * 100);
    const dayNumber = key => Date.parse(String(key).slice(0, 10) + 'T00:00:00Z') / 86400000;
    const events = [], openOrders = [];
    let sales = 0, collected = 0, pendingTotal = 0, advance = 0, overdue = 0, oldestDays = 0, lastDate = '';
    for (const order of orders) {
      if (!order) continue;
      const total = Math.max(0, cents(order.saleTotal)), paid = cents(getOrderCollected(order));
      const date = String(order.orderDate || order.date || order.deliveryDate || order.createdAt || '').slice(0, 10);
      if (date > lastDate) lastDate = date;
      if (order.delivery !== 'Teslim Edildi') {
        pendingTotal += total; advance += paid;
        continue;
      }
      sales += total; collected += paid;
      events.push({ type: 'sale', date, sortDate: date, amount: total, order });
      for (const payment of getOrderPayments(order)) {
        events.push({ type: 'payment', date: payment.date || '', sortDate: payment.date || date, amount: cents(payment.amount), note: payment.note || '', order });
      }
      const remaining = total - paid;
      if (remaining <= 0) continue;
      const dueDate = order.paymentTerm === 'Vadeli' ? String(order.dueDate || '') : '';
      const age = dayNumber(today) - dayNumber(order.deliveryDate || date);
      const days = Number.isFinite(age) ? Math.max(0, Math.round(age)) : 0;
      const isOverdue = !!dueDate && dueDate < today;
      if (isOverdue) overdue += remaining;
      oldestDays = Math.max(oldestDays, days);
      openOrders.push({ order, date, dueDate, days, overdue: isOverdue, total: total / 100, collected: paid / 100, remaining: remaining / 100 });
    }
    let balance = 0;
    const entries = events
      .map((event, index) => ({ event, index }))
      .sort((a, b) => a.event.sortDate.localeCompare(b.event.sortDate) || (a.event.type === b.event.type ? 0 : a.event.type === 'sale' ? -1 : 1) || a.index - b.index)
      .map(({ event }) => {
        balance += event.type === 'sale' ? event.amount : -event.amount;
        return { type: event.type, date: event.date, amount: event.amount / 100, balance: balance / 100, note: event.note || '', order: event.order };
      });
    openOrders.sort((a, b) => b.days - a.days);
    return { entries, openOrders, orderCount: orders.length, sales: sales / 100, collected: collected / 100, balance: (sales - collected) / 100,
      pendingTotal: pendingTotal / 100, advance: advance / 100, overdue: overdue / 100, oldestDays, lastDate };
  }

  // Changes the collected total of `target` and appends the difference to its ledger.
  // `previous` is the record the money was collected on so far (defaults to the target itself).
  function setOrderCollected(target, amount, meta = {}, previous = target) {
    const rows = previous ? getOrderPayments(previous) : [];
    const before = previous ? getOrderCollected(previous) : 0;
    const total = Math.max(0, Number(target.saleTotal) || 0);
    const next = roundMoney(Math.min(total, Math.max(0, Number(amount) || 0)));
    const delta = roundMoney(next - before);
    if (Math.abs(delta) > 0.004) {
      rows.push({
        id: meta.id || ('pay_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)),
        date: meta.date || toLocalDateKey(new Date()),
        amount: delta,
        note: String(meta.note || (delta < 0 ? 'Tahsilat düzeltmesi' : '')).slice(0, 100)
      });
    }
    if (rows.length) target.payments = rows; else delete target.payments;
    target.collectedAmount = next;
    target.payment = next + 0.005 >= total ? 'Ödendi' : (next > 0 ? 'Kısmen Ödendi' : 'Ödenmedi');
    delete target.legacyPartialCollectedAmount;
    return target;
  }

  // Assigns receipts, oldest first, to the delivered part until `firstAmount` is covered.
  function splitPayments(payments, firstAmount) {
    const rows = [];
    for (const item of payments) {
      if (item.amount >= 0) { rows.push({ ...item }); continue; }
      let refund = -item.amount;
      for (let i = rows.length - 1; i >= 0 && refund > 0.004; i -= 1) {
        const used = Math.min(rows[i].amount, refund);
        rows[i].amount = roundMoney(rows[i].amount - used);
        refund = roundMoney(refund - used);
      }
    }
    const first = [], second = [];
    let need = roundMoney(firstAmount);
    for (const item of rows) {
      const taken = roundMoney(Math.min(item.amount, need));
      const left = roundMoney(item.amount - taken);
      need = roundMoney(need - taken);
      if (taken > 0) first.push({ ...item, amount: taken });
      if (left > 0) second.push({ ...item, id: taken > 0 ? item.id + '_k' : item.id, amount: left });
    }
    return { first, second };
  }

  /*
   * Partial delivery. The order is split into two linked, ordinary records:
   * the part handed over now ("Teslim Edildi") and the rest ("Teslim Edilmedi").
   * Revenue, FIFO and profit code therefore keeps seeing only the two known states.
   * The caller deducts stock for `delivered`; quantities, totals and receipts always add up.
   */
  // Müşteri iadesi: teslim edilmiş siparişten iade edilen kısmı ayırır. Tutar, FIFO maliyeti, ambalaj ve
  // tahsilat birlikte azalır; kalan sipariş her zaman kendi stok hareketleriyle uyuşur. Tam iadede kept null döner.
  function splitOrderForReturn(order, quantities, options = {}) {
    const source = order || {}, lines = Array.isArray(source.lines) ? source.lines : [];
    const stockQtyOf = options.stockQtyOf || (line => orderLineStockQty(line));
    const packageCountOf = options.packageCountOf || (() => 0);
    const keyOf = row => String((row && (row.productId || row.product)) || '');
    const back = lines.map((line, index) => {
      const qty = roundQty(quantities && quantities[index]);
      if (!Number.isFinite(qty) || qty < 0 || qty > roundQty(line.qty)) throw new Error('İade miktarı sıfır ile teslim edilen miktar arasında olmalıdır.');
      return qty;
    });
    if (!back.some(qty => qty > 0)) throw new Error('En az bir ürün için iade miktarını girin.');
    const rest = lines.map((line, index) => roundQty(roundQty(line.qty) - back[index]));
    const full = !rest.some(qty => qty > 0);

    const hasCount = line => line.pkgCount !== null && line.pkgCount !== undefined && line.pkgCount !== '' && Number(line.pkgCount) >= 0;
    const counts = lines.map((line, index) => {
      const total = hasCount(line) ? Number(line.pkgCount) : packageCountOf(line, Number(line.qty) || 0);
      const kept = rest[index] > 0 ? Math.min(total, packageCountOf(line, rest[index])) : 0;
      return { total, kept, back: total - kept };
    });
    const packageCost = roundMoney(Math.max(0, Number(source.pkgCost) || 0));
    const snapshots = lines.every(line => line.pkgCostSnapshot !== null && line.pkgCostSnapshot !== undefined && line.pkgCostSnapshot !== '' && Number(line.pkgCostSnapshot) >= 0);
    const countSum = counts.reduce((sum, item) => sum + item.total, 0);
    const lineCosts = lines.map((line, index) => snapshots ? Number(line.pkgCostSnapshot) : (countSum > 0 ? packageCost * counts[index].total / countSum : 0));
    const backCosts = lineCosts.map((cost, index) => !(back[index] > 0) ? 0 : (!(rest[index] > 0) ? roundMoney(cost)
      : (counts[index].total > 0 ? roundMoney(cost * counts[index].back / counts[index].total) : 0)));

    const movements = Array.isArray(source.stockMovements) ? source.stockMovements : [];
    const products = [...new Set(lines.map(keyOf))];
    const productOf = movement => products.length === 1 ? products[0]
      : products.find(key => key && key === String(movement.productId || '')) ||
        keyOf(lines.find(line => [movement.product, movement.category, movement.name].includes(line.product)));
    const takenByLine = lines.map(() => []), keptMovements = [];
    const mismatch = 'Siparişin stok hareketleri ürün miktarlarıyla uyuşmuyor. Stok güvenliği için iade kaydedilmedi.';
    if (movements.some(movement => !products.includes(productOf(movement)))) throw new Error(mismatch);
    for (const key of products) {
      const own = lines.map((line, index) => index).filter(index => keyOf(lines[index]) === key);
      const rows = movements.filter(movement => productOf(movement) === key);
      const moved = rows.reduce((sum, row) => sum + (Number(row.qty) || 0), 0);
      const missing = roundQty(own.reduce((sum, index) => sum + stockQtyOf(lines[index]), 0) - moved);
      if (missing < -0.002) throw new Error(mismatch);
      const returned = own.filter(index => back[index] > 0);
      if (!returned.length) { keptMovements.push(...rows); continue; }
      // Kalan miktar esas alınır: peş peşe iadelerde yuvarlama farkı birikmez.
      const keptQty = roundQty(own.reduce((sum, index) => sum + (rest[index] > 0 ? stockQtyOf({ ...lines[index], qty: rest[index] }) : 0), 0));
      // Eski kayıtta izi olmayan miktar için parti uydurulmaz; çağıran, kullanıcının seçtiği partiyi verir.
      const untraced = missing > 0.002 ? roundQty(Math.min(missing, moved + missing - keptQty)) : 0;
      const manual = untraced > 0 && options.untracedMovement ? options.untracedMovement(lines[returned[0]], untraced) : null;
      if (untraced > 0 && !manual) throw new Error(mismatch);
      const split = splitStockMovements(rows, roundQty(missing > 0.002 ? moved + missing - keptQty - untraced : moved - keptQty), true);
      if (!split) throw new Error(mismatch);
      if (manual) split.taken.push(manual);
      keptMovements.push(...split.remaining);
      let pool = split.taken;
      returned.forEach((index, order) => {
        if (order === returned.length - 1) { takenByLine[index] = pool; return; }
        const part = splitStockMovements(pool, roundQty(stockQtyOf({ ...lines[index], qty: back[index] })));
        if (!part) throw new Error(mismatch);
        takenByLine[index] = part.taken; pool = part.remaining;
      });
    }

    const valueOf = parts => lines.reduce((sum, line, index) => sum + parts[index] * Math.max(0, Number(line.unitPrice) || 0), 0);
    const amountOf = parts => parts.reduce((sum, qty) => sum + qty, 0);
    const read = valueOf(back) + valueOf(rest) > 0 ? valueOf : amountOf;
    const total = roundMoney(Math.max(0, Number(source.saleTotal) || 0));
    const amount = full ? total : roundMoney(total * read(back) / (read(back) + read(rest)));
    const collected = roundMoney(getOrderCollected(source));
    const returnedLines = lines.map((line, index) => ({ line, qty: back[index], packageCount: counts[index].back,
      packageCost: backCosts[index], stockMovements: takenByLine[index] })).filter(item => item.qty > 0);
    if (full) return { kept: null, returnedLines, amount, refund: collected };

    const keptLines = lines.map((line, index) => {
      if (!(rest[index] > 0)) return null;
      if (!(back[index] > 0)) return { ...line };
      const next = { ...line, qty: rest[index] };
      if (Number(line.effectiveQty) > 0) next.effectiveQty = roundQty(line.effectiveQty * rest[index] / line.qty);
      if (hasCount(line)) next.pkgCount = counts[index].kept;
      if (snapshots) next.pkgCostSnapshot = roundMoney(lineCosts[index] - backCosts[index]);
      return next;
    }).filter(Boolean);
    const kept = { ...source, lines: keptLines, stockMovements: keptMovements, saleTotal: roundMoney(total - amount) };
    if (source.pkgCost !== null && source.pkgCost !== undefined && source.pkgCost !== '') {
      kept.pkgCost = roundMoney(Math.max(0, packageCost - backCosts.reduce((sum, cost) => sum + cost, 0)));
    }
    applyOrderHeaderSummary(kept);
    const nextCollected = Math.min(collected, kept.saleTotal);
    setOrderCollected(kept, nextCollected, { date: options.date, note: 'Ürün iadesi: para geri ödendi' }, source);
    return { kept, returnedLines, amount, refund: roundMoney(collected - nextCollected) };
  }

  /* ---------- Konsinye: bayinin sattığını bildirdiği ürün satıştır ----------
     Bayideki kayıt siparişe çevrilmez; bildirilen her satış, hesaplarda kullanılmak üzere sipariş
     biçiminde türetilir ve hiçbir yere yazılmaz. Satılmamış ürün ciroya ve alacağa girmez. */
  const dayOf = value => (String(value || '').match(/^\d{4}-\d{2}-\d{2}/) || [''])[0];
  const consignmentPrice = c => Number(c.unitPrice) > 0 ? Number(c.unitPrice)
    : (Number(c.sentQty) > 0 ? Math.max(0, Number(c.total) || 0) / Number(c.sentQty) : 0);

  // Geçmişten kurtarılan kayıt sipariş olarak da girilmiş olabilir; kullanıcı seçmeden ciroya katılmaz.
  function countsAsSale(c) {
    return c.countInSales === undefined ? c.historicalRecovered !== true : c.countInSales === true;
  }

  // Satış bildirimleri tarih sırasıyla. Toplam her zaman soldQty alanıdır; tarihi bilinmeyen eski
  // bölüm teslim tarihine yazılır, fazla görünen bölüm en son bildirimden düşülür.
  function consignmentSaleRows(c) {
    const start = dayOf(c.date), rows = (Array.isArray(c.sales) ? c.sales : [])
      .filter(row => row && Number(row.qty) > 0)
      .map(row => ({ date: dayOf(row.date) > start ? dayOf(row.date) : start, qty: roundQty(row.qty) }))
      .sort((a, b) => a.date.localeCompare(b.date));
    let gap = roundQty(Math.max(0, Number(c.soldQty) || 0) - rows.reduce((sum, row) => sum + row.qty, 0));
    if (gap > 0.0005) {
      if (rows.length && rows[0].date === start) rows[0].qty = roundQty(rows[0].qty + gap);
      else rows.unshift({ date: start, qty: gap });
    }
    while (gap < -0.0005 && rows.length) {
      const last = rows[rows.length - 1], cut = Math.min(last.qty, -gap);
      last.qty = roundQty(last.qty - cut); gap = roundQty(gap + cut);
      if (last.qty <= 0.0005) rows.pop();
    }
    return rows;
  }

  // Satılan bölümün bedeli, alınan para ve kalan borç. Eski kayıtta yalnız "Ödendi" yazar: ödeme günü
  // varsa o güne kadar satılanın, yoksa teslimde tamamının bedeli alınmış sayılır.
  function consignmentMoney(c) {
    const price = consignmentPrice(c), sold = Math.max(0, Number(c.soldQty) || 0);
    const soldValue = roundMoney(sold * price);
    const total = roundMoney(Math.max(0, (Number(c.sentQty) || 0) - (Number(c.returnedQty) || 0)) * price);
    let payments = [];
    if (Array.isArray(c.payments)) {
      payments = c.payments.filter(row => row && Number(row.amount) > 0)
        .map(row => ({ ...row, date: dayOf(row.date), amount: roundMoney(row.amount) }))
        .sort((a, b) => a.date.localeCompare(b.date));
    } else if (c.payment === 'Ödendi') {
      const amount = dayOf(c.paidAt) && sold > 0 ? soldValue : total;
      if (amount > 0) payments = [{ id: 'pay_opening_' + String(c.id || ''), date: dayOf(c.paidAt) || dayOf(c.date), amount }];
    }
    const paid = roundMoney(payments.reduce((sum, row) => sum + row.amount, 0));
    const target = sold > 0 ? soldValue : total;
    return { price, soldValue, total, payments, paid, due: roundMoney(Math.max(0, soldValue - paid)), ahead: roundMoney(Math.max(0, paid - soldValue)),
      status: paid <= 0 ? 'Ödenmedi' : (paid + 0.005 >= target ? 'Ödendi' : 'Kısmen Ödendi') };
  }

  // Satılan miktarı değiştirir; artış verilen güne yeni bildirim olur, azalış son bildirimden düşer.
  // Miktar değişmeden önce eski kayıttaki ödeme tutara çevrilir, yoksa yeni satış ödenmiş görünürdü.
  function setConsignmentSold(c, qty, date) {
    const next = roundQty(Math.max(0, Number(qty) || 0)), rows = consignmentSaleRows(c);
    const added = roundQty(next - Math.max(0, Number(c.soldQty) || 0));
    c.payments = consignmentMoney(c).payments;
    if (added > 0) rows.push({ date: dayOf(date) || toLocalDateKey(new Date()), qty: added });
    c.sales = rows;
    c.soldQty = next;
    c.sales = consignmentSaleRows(c);
    c.payment = consignmentMoney(c).status;
    return c;
  }

  // Bayiden alınan toplam parayı değiştirir; artış yeni ödeme satırıdır, azalış son ödemeden düşer.
  function setConsignmentPaid(c, amount, date) {
    const money = consignmentMoney(c), day = dayOf(date) || toLocalDateKey(new Date());
    let delta = roundMoney(Math.max(0, Number(amount) || 0) - money.paid);
    const rows = money.payments;
    if (delta > 0.004) rows.push({ id: 'pay_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), date: day, amount: delta });
    while (delta < -0.004 && rows.length) {
      const last = rows[rows.length - 1], cut = Math.min(last.amount, -delta);
      last.amount = roundMoney(last.amount - cut); delta = roundMoney(delta + cut);
      if (last.amount <= 0.004) rows.pop();
    }
    c.payments = rows;
    c.payment = consignmentMoney(c).status;
    if (rows.length) c.paidAt = rows[rows.length - 1].date; else delete c.paidAt;
    return c;
  }

  // Parti bağlantısı olmayan eski çıkışın maliyeti: teslim tarihine kadarki alımların ortalaması.
  function averagePurchaseCost(state, c, matches) {
    const average = rows => {
      const known = rows.filter(row => row.qty > 0 && row.total > 0), qty = known.reduce((sum, row) => sum + row.qty, 0);
      return qty > 0 ? known.reduce((sum, row) => sum + row.total, 0) / qty : 0;
    };
    const bought = (Array.isArray(state.procurements) ? state.procurements : []).filter(row => row && matches(row.productId, row.product)).map(row => ({
      day: dayOf(row.procurementDate || row.date), qty: Number(row.stockQtyAdded) || Number(row.qty) || 0,
      total: (Number(row.goodsCost) || 0) + (Number(row.shipCost) || 0) + (Number(row.pkgCost) || 0) }));
    return average(bought.filter(row => row.day && row.day <= dayOf(c.date))) || average(bought) ||
      average((Array.isArray(state.stock) ? state.stock : []).filter(row => row && matches(row.productId, row.category || row.name))
        .map(row => ({ qty: Number(row.qty) || 0, total: (Number(row.qty) || 0) * (Number(row.cost) || 0) })));
  }

  // Bir konsinye kaydının satış satırları ile henüz satılmamış ürün için peşin alınan para.
  function consignmentRecords(c, state = {}) {
    if (!c || !countsAsSale(c)) return { sales: [], advance: null };
    const catalog = Array.isArray(state.productCatalog) ? state.productCatalog : [];
    const lower = value => String(value || '').trim().toLocaleLowerCase('tr-TR');
    const definition = catalog.find(item => item && c.productId && item.id === c.productId) ||
      catalog.find(item => item && [item.name, ...(Array.isArray(item.aliases) ? item.aliases : [])].some(name => lower(name) && lower(name) === lower(c.product))) || null;
    const product = String(c.product || (definition && definition.name) || '').trim(), productId = c.productId || (definition && definition.id) || undefined;
    const isOil = productId === 'prd_oil' || product === 'Zeytinyağı';
    const unit = String(c.saleUnitSnapshot || c.qtyUnit || (definition && definition.saleUnit) || (isOil ? 'L' : 'kg'));
    const sent = Math.max(0, Number(c.sentQty) || 0), positive = value => Number(value) > 0 ? Number(value) : 0;
    const factor = isOil && c.qtyUnit === 'kg' ? 1 : positive(c.saleToStockFactorSnapshot) || (sent > 0 && positive(c.stockQty) / sent) ||
      (isOil ? positive(state.oilKgPerLiter) || DEFAULT_OIL_KG_PER_LITRE : positive(definition && definition.saleToStockFactor) || 1);

    const pkgName = String(c.package || '').trim(), pkgDefinition = ((definition && definition.packages) || []).find(item => item && item.name === pkgName);
    const pkgCount = !pkgName || pkgName === 'Ambalajsız' || isReturnableContainer(pkgName) || (pkgDefinition && (pkgDefinition.isPackaging === false || pkgDefinition.returnable))
      ? 0 : Math.max(0, Number(c.packageCount) || 0);
    const pkgCost = positive(c.packageUnitCostSnapshot) || positive((state.pkgCosts || {})[pkgName]);

    const money = consignmentMoney(c), pool = money.payments.map(row => ({ ...row }));
    const take = amount => {
      const taken = [];
      while (amount > 0.004 && pool.length) {
        const part = roundMoney(Math.min(pool[0].amount, amount));
        taken.push({ ...pool[0], amount: part });
        amount = roundMoney(amount - part); pool[0].amount = roundMoney(pool[0].amount - part);
        if (pool[0].amount <= 0.004) pool.shift();
      }
      return taken;
    };
    let ledger = Array.isArray(c.stockMovements) && c.stockMovements.length ? c.stockMovements : null, average = null;
    let sold = 0, soldStock = 0, usedPackages = 0;
    const sales = consignmentSaleRows(c).map((row, index) => {
      const value = roundMoney(roundMoney((sold + row.qty) * money.price) - roundMoney(sold * money.price));
      sold = roundQty(sold + row.qty);
      const stockQty = roundQty(roundQty(sold * factor) - soldStock);
      soldStock = roundQty(soldStock + stockQty);
      const split = ledger && splitStockMovements(ledger, stockQty);
      ledger = split ? split.remaining : null;
      if (!split && average === null) average = averagePurchaseCost(state, c, (id, name) => (productId && id === productId) || lower(name) === lower(product));
      const movements = split ? split.taken.map(item => ({ ...item, product }))
        : (average > 0 && stockQty > 0 ? [{ stockId: '', product, productId, qty: stockQty, cost: average, estimated: true }] : []);
      const used = pkgCount > 0 && sent > 0 ? Math.min(pkgCount, Math.ceil(sold * pkgCount / sent - 0.0000001)) : 0;
      const count = used - usedPackages, packageCost = count > 0 ? (pkgCost > 0 ? roundMoney(roundMoney(used * pkgCost) - roundMoney(usedPackages * pkgCost)) : null) : 0;
      usedPackages = used;
      const payments = take(value), collected = roundMoney(payments.reduce((sum, item) => sum + item.amount, 0));
      return {
        id: String(c.id || '') + '#' + (index + 1), consignmentSale: true, consignmentId: c.id, costEstimated: !split && movements.length > 0,
        customer: String(c.partner || '').trim(), dealerSale: true, dealerName: String(c.partner || '').trim(), note: 'Konsinye satışı',
        product, productId, orderDate: row.date, deliveryDate: row.date, delivery: 'Teslim Edildi', stockDeducted: true,
        lines: [{ product, productId, qty: row.qty, qtyUnit: unit, saleUnitSnapshot: unit, stockUnitSnapshot: c.stockUnitSnapshot,
          saleToStockFactorSnapshot: row.qty > 0 && stockQty > 0 ? stockQty / row.qty : factor, unitPrice: money.price, listUnitPriceSnapshot: money.price, discountPct: 0,
          pkg: pkgCount > 0 ? pkgName : '', pkgCount: count, pkgCostSnapshot: packageCost, packageIsPackagingSnapshot: count > 0, packageReturnableSnapshot: false }],
        stockMovements: movements, saleTotal: value, pkgCount: count, pkgCost: packageCost, shippingCost: 0,
        payment: collected + 0.004 >= value ? 'Ödendi' : (collected > 0 ? 'Kısmen Ödendi' : 'Ödenmedi'), collectedAmount: collected, payments,
        paymentTerm: c.paymentTerm === 'Vadeli' ? 'Vadeli' : 'Peşin', dueDate: c.paymentTerm === 'Vadeli' ? dayOf(c.dueDate) : ''
      };
    });
    const ahead = roundMoney(pool.reduce((sum, row) => sum + row.amount, 0));
    return { sales, advance: ahead > 0.004 ? { id: String(c.id || '') + '#on', consignmentAdvance: true, consignmentId: c.id, customer: String(c.partner || '').trim(),
      product, orderDate: dayOf(c.date), delivery: 'Bayide', saleTotal: ahead, payment: 'Ödendi', collectedAmount: ahead, payments: pool } : null };
  }

  const consignmentRows = state => (Array.isArray(state && state.consignments) ? state.consignments : []).filter(Boolean).map(c => consignmentRecords(c, state));
  const ordersOf = state => (Array.isArray(state && state.orders) ? state.orders : []).filter(Boolean);
  // Ciro, kâr ve alacak bu listeden; kasaya giren para, satılmamış ürünün peşin ödemesini de içeren ikinci listeden hesaplanır.
  function salesRecords(state) { return ordersOf(state).concat(consignmentRows(state).flatMap(row => row.sales)); }
  function cashRecords(state) { return ordersOf(state).concat(consignmentRows(state).flatMap(row => row.advance ? [...row.sales, row.advance] : row.sales)); }

  // Bugüne kadar alınmış, stokta bulunmuş veya bir çıkışta kullanılmış ambalajların adları.
  function usedPackageNames(state) {
    const source = state || {}, names = new Set(), rows = key => (Array.isArray(source[key]) ? source[key] : []).filter(Boolean);
    const add = name => { if (String(name || '').trim()) names.add(String(name).trim()); };
    rows('orders').forEach(o => (Array.isArray(o.lines) && o.lines.length ? o.lines : [o]).forEach(line => add(line && line.pkg)));
    rows('consignments').forEach(c => add(c.package));
    rows('wasteLogs').forEach(w => add(w.package));
    rows('packagingPurchases').forEach(p => add(p.name));
    Object.entries(source.pkgStock || {}).forEach(([name, qty]) => { if (Number(qty) !== 0) add(name); });
    return names;
  }

  // Azalan stok uyarısının tek kaynağı. Ürün, partilerin toplamına göre uyarılır (biten tek parti uyarı değildir);
  // arşivdeki ürün ile hiç kullanılmamış ambalaj uyarı üretmez.
  function stockAlerts(state) {
    const source = state || {}, catalog = Array.isArray(source.productCatalog) ? source.productCatalog : [], groups = new Map();
    for (const batch of (Array.isArray(source.stock) ? source.stock : []).filter(Boolean)) {
      const name = String(batch.category || batch.product || batch.name || 'Ürün');
      const definition = catalog.find(item => item && (batch.productId ? item.id === batch.productId : item.name === name));
      if (definition && definition.active === false) continue;
      const key = String((definition && definition.id) || batch.productId || name);
      const row = groups.get(key) || { key, name: (definition && definition.name) || name, unit: batch.unit || 'kg', qty: 0 };
      row.qty += Number(batch.qty) || 0;
      groups.set(key, row);
    }
    const used = usedPackageNames(source);
    return {
      products: [...groups.values()].map(row => ({ ...row, qty: roundQty(row.qty) })).filter(row => row.qty <= (Number(source.minStockThreshold) || 0)),
      packages: Object.entries(source.pkgStock || {}).map(([name, qty]) => ({ name, qty: Number(qty) || 0 }))
        .filter(row => used.has(row.name) && row.qty <= (Number(source.pkgAlertThreshold) || 0))
    };
  }

  // Bir stok partisinin nereye gittiği: teslim edilen siparişler, konsinye (iadeler düşülmüş) ve satış dışı çıkışlar.
  function traceBatch(records, batchId) {
    const id = String(batchId || ''), rows = [];
    const qtyOf = movements => (Array.isArray(movements) ? movements : []).reduce((sum, row) =>
      sum + (row && String(row.stockId || '') === id ? Math.max(0, Number(row.qty) || 0) : 0), 0);
    const add = (type, record, date, name, qty) => {
      if (id && qty > 0.0005) rows.push({ type, id: record.id, date: String(date || '').slice(0, 10), name: String(name || '').trim(), qty: roundQty(qty) });
    };
    for (const o of (records && records.orders) || []) if (o) add('Satış', o, o.deliveryDate || o.orderDate || o.createdAt, o.customer, qtyOf(o.stockMovements));
    for (const c of (records && records.consignments) || []) if (c) add('Konsinye', c, c.date, c.partner || c.location, qtyOf(c.stockMovements) - qtyOf(c.returnedStockMovements));
    for (const w of (records && records.wasteLogs) || []) if (w) add(w.type || 'Çıkış', w, w.date, w.personName, qtyOf(w.stockMovements));
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }

  // Söz verilen teslim günü (promisedDate) isteğe bağlıdır; eski siparişlerde yoktur.
  function promisedDay(order) {
    const value = String((order && order.promisedDate) || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
  }

  function daysBetween(from, to) {
    return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
  }

  // Günlük teslimat listesi. Bugünün listesi gecikenleri de içerir; yüklenecekler, listedeki tarihli teslimatların toplamıdır.
  function deliveryList(orders, day, today) {
    const rows = (Array.isArray(orders) ? orders : []).filter(o => o && o.delivery !== 'Teslim Edildi').map(order => {
      const date = promisedDay(order);
      return { order, date, late: date && date < today ? daysBetween(date, today) : 0, collect: roundMoney(Math.max(0, (Number(order.saleTotal) || 0) - getOrderCollected(order))) };
    }).sort((a, b) => a.date.localeCompare(b.date) || String(a.order.customer || '').localeCompare(String(b.order.customer || ''), 'tr'));
    const overdue = rows.filter(row => row.late > 0), due = rows.filter(row => row.date && row.date === day), undated = rows.filter(row => !row.date);
    const planned = day === today ? overdue.concat(due) : due, load = new Map(), days = new Map();
    for (const { order } of planned) for (const line of Array.isArray(order.lines) && order.lines.length ? order.lines : [order]) {
      const product = line.product || order.product || 'Ürün', pkg = line.pkg || '', unit = line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg');
      const key = [product, pkg, unit].join('|'), row = load.get(key) || { product, pkg, unit, qty: 0, count: 0 };
      row.qty = roundQty(row.qty + (Number(line.qty) || 0)); row.count += Number(line.pkgCount) || 0;
      load.set(key, row);
    }
    rows.forEach(row => { if (row.date >= today) days.set(row.date, (days.get(row.date) || 0) + 1); });
    return { overdue, due, undated, planned, load: [...load.values()], collect: roundMoney(planned.reduce((sum, row) => sum + row.collect, 0)), days: [...days].map(([date, count]) => ({ date, count })) };
  }

  function splitOrderForDelivery(order, quantities, options = {}) {
    const source = order || {};
    const lines = Array.isArray(source.lines) && source.lines.length ? source.lines : [source];
    const now = lines.map((line, index) => {
      const total = roundQty(line.qty), qty = roundQty(quantities && quantities[index]);
      if (!Number.isFinite(qty) || qty < 0 || qty > total) {
        throw new Error('Teslim edilen miktar sıfır ile kalan miktar arasında olmalıdır.');
      }
      return qty;
    });
    if (!now.some(qty => qty > 0)) throw new Error('En az bir ürün için teslim edilen miktarı girin.');
    const rest = lines.map((line, index) => roundQty(roundQty(line.qty) - now[index]));
    const take = parts => lines.map((line, index) => {
      const qty = parts[index];
      if (!(qty > 0)) return null;
      const next = lines[index] === source
        ? { product: source.product, productId: source.productId, qtyUnit: source.qtyUnit, pkg: source.pkg, unitPrice: source.unitPrice }
        : { ...line };
      const full = Math.abs(qty - roundQty(line.qty)) < 0.0005;
      if (Number(line.effectiveQty) > 0) next.effectiveQty = full ? line.effectiveQty : roundQty(line.effectiveQty * qty / line.qty);
      next.qty = qty;
      const pack = typeof options.packageFor === 'function' ? options.packageFor(next, qty) : null;
      if (pack) { next.pkgCount = pack.count; next.pkgCostSnapshot = roundMoney(pack.cost); }
      return next;
    }).filter(Boolean);
    const packageCost = rows => roundMoney(rows.reduce((sum, line) => sum + Math.max(0, Number(line.pkgCostSnapshot) || 0), 0));
    const deliveredLines = take(now);
    const delivered = {
      ...source, lines: deliveredLines, delivery: 'Teslim Edildi',
      deliveryDate: options.deliveryDate || toLocalDateKey(new Date()),
      stockDeducted: false, pkgCost: packageCost(deliveredLines)
    };
    delete delivered.stockMovements;
    delete delivered.awaitingDelivery;
    applyOrderHeaderSummary(delivered);
    if (!rest.some(qty => qty > 0)) return { delivered, remaining: null };
    if (!options.remainingId) throw new Error('Kalan teslimat için kayıt kimliği üretilemedi.');

    const valueOf = parts => lines.reduce((sum, line, index) => sum + parts[index] * Math.max(0, Number(line.unitPrice) || 0), 0);
    const amountOf = parts => parts.reduce((sum, qty) => sum + qty, 0);
    const read = valueOf(lines.map(line => roundQty(line.qty))) > 0 ? valueOf : amountOf;
    const total = roundMoney(Math.max(0, Number(source.saleTotal) || 0));
    delivered.saleTotal = roundMoney(total * read(now) / (read(now) + read(rest)));
    const remainingLines = take(rest);
    const remaining = {
      ...source, id: options.remainingId, lines: remainingLines, delivery: 'Teslim Edilmedi', deliveryDate: '', awaitingDelivery: true,
      stockDeducted: false, saleTotal: roundMoney(total - delivered.saleTotal),
      // The recorded freight belongs to the shipment that has actually left.
      shippingCost: 0, pkgCost: packageCost(remainingLines)
    };
    for (const key of ['stockMovements', 'mergedOrderIds', 'mergedOrderRecords', 'costExceptions']) delete remaining[key];
    applyOrderHeaderSummary(remaining);
    delivered.orderGroupId = remaining.orderGroupId = source.orderGroupId || source.id;
    const receipts = splitPayments(getOrderPayments(source), Math.min(getOrderCollected(source), delivered.saleTotal));
    for (const [part, rows] of [[delivered, receipts.first], [remaining, receipts.second]]) {
      delete part.payments; delete part.legacyPartialCollectedAmount;
      const collected = roundMoney(rows.reduce((sum, item) => sum + item.amount, 0));
      if (rows.length) part.payments = rows;
      part.collectedAmount = collected;
      part.payment = normalizePayment(collected > 0 ? 'Kısmen Ödendi' : 'Ödenmedi', part.saleTotal, collected);
    }
    return { delivered, remaining };
  }

  // Delivery and payment progress of the linked parts of one customer order.
  function summarizeOrderParts(parts = []) {
    const products = new Map();
    let total = 0, collected = 0, pending = 0;
    for (const order of parts) {
      const done = order.delivery === 'Teslim Edildi';
      total += Math.max(0, Number(order.saleTotal) || 0);
      collected += getOrderCollected(order);
      if (!done) pending += 1;
      for (const line of (Array.isArray(order.lines) && order.lines.length ? order.lines : [order])) {
        const name = line.product || order.product || '-';
        const unit = line.qtyUnit || (name === 'Zeytinyağı' ? 'L' : 'kg');
        const key = (line.productId || name) + '|' + unit;
        const row = products.get(key) || { product: name, unit, total: 0, delivered: 0 };
        const qty = Math.max(0, Number(line.qty) || 0);
        row.total = roundQty(row.total + qty);
        if (done) row.delivered = roundQty(row.delivered + qty);
        products.set(key, row);
      }
    }
    return {
      products: [...products.values()], pendingParts: pending, total: roundMoney(total),
      collected: roundMoney(collected), receivable: roundMoney(Math.max(0, total - collected))
    };
  }

  function stockMatches(stock, product) {
    const descriptor = product && typeof product === 'object' ? product : null;
    const productId = String(descriptor && (descriptor.id || descriptor.productId) || '').trim();
    const names = [descriptor && descriptor.name, ...(Array.isArray(descriptor && descriptor.aliases) ? descriptor.aliases : []),
      ...(Array.isArray(descriptor && descriptor.legacyNames) ? descriptor.legacyNames : []), descriptor ? '' : product]
      .map(value => String(value || '').trim().toLocaleLowerCase('tr-TR')).filter(Boolean);
    const normalized = names[0] || String(product || '').trim().toLocaleLowerCase('tr-TR');
    return (Array.isArray(stock) ? stock : []).filter(item => {
      const itemCategory = String(item.category || '').trim().toLocaleLowerCase('tr-TR');
      const itemName = String(item.name || '').trim().toLocaleLowerCase('tr-TR');
      // Stable product identity takes precedence over labels, which may change over time.
      if (productId && item.productId) return String(item.productId) === productId;
      if (names.some(name => name === itemCategory || itemName === name || itemName.startsWith(name + ' '))) return true;
      if (productId && item.productId && String(item.productId) !== productId) return false;
      if (normalized === 'kuru incir duble premium') {
        // Legacy generic/Duble batches are accepted as Premium only; A3 is excluded.
        return itemCategory === normalized || itemCategory === 'kuru incir' ||
          itemCategory === 'kuru incir duble' || itemName.startsWith(normalized + ' ') ||
          itemName.startsWith('kuru incir duble ') ||
          (itemName.startsWith('kuru incir ') && !itemName.includes(' a3'));
      }
      // A3 can draw only from explicitly identified A3 stock.
      return itemCategory === normalized || itemName.startsWith(normalized + ' ') || itemName === normalized;
    });
  }

  function isReturnableContainer(label) {
    const value = String(label || '').trim().toLocaleLowerCase('tr-TR');
    return value === '80l iade bidon' || value === 'iade bidon' || value === 'geri dönüşlü bidon';
  }

  function hasRecordedPackageCost(order) {
    const lines = Array.isArray(order && order.lines) && order.lines.length ? order.lines : [order || {}];
    const disposablePackagingUsed = lines.some(line => {
      const qty = Math.max(0, Number(line.qty) || 0);
      if (qty <= 0) return false;
      const isPackaging = line.packageIsPackagingSnapshot === undefined
        ? Boolean(line.pkg) && line.pkg !== 'Ambalajsız'
        : line.packageIsPackagingSnapshot === true;
      const isReturnable = line.packageReturnableSnapshot === undefined
        ? isReturnableContainer(line.pkg)
        : line.packageReturnableSnapshot === true;
      return isPackaging && !isReturnable;
    });
    const snapshotsComplete = lines.length > 0 && lines.every(line =>
      line && line.pkgCostSnapshot !== null && line.pkgCostSnapshot !== '' &&
      Number.isFinite(Number(line.pkgCostSnapshot)) && Number(line.pkgCostSnapshot) >= 0);
    const snapshotTotal = snapshotsComplete
      ? lines.reduce((sum, line) => sum + Number(line.pkgCostSnapshot), 0) : null;
    const cost = order && order.pkgCost;
    const hasOrderCost = cost !== null && cost !== '' && Number.isFinite(Number(cost)) && Number(cost) >= 0;
    const recordedCost = snapshotsComplete ? snapshotTotal : (hasOrderCost ? Number(cost) : null);
    // Prefer immutable line-level sale-time snapshots when every line has one.
    // Legacy orders continue to use their order-level package-cost total.
    // Returnable bulk drums are not a packaging expense; zero cost is valid.
    return recordedCost !== null && (!disposablePackagingUsed || recordedCost > 0);
  }

  function getValidCostMovements(order) {
    const movements = Array.isArray(order && order.stockMovements) ? order.stockMovements : [];
    return movements.filter(m => m && !m.missingCost && m.cost !== null && m.cost !== '' &&
      Number.isFinite(Number(m.cost)) && Number(m.cost) > 0 &&
      Number.isFinite(Number(m.qty)) && Number(m.qty) > 0);
  }

  function hasCompleteProductCost(order) {
    const movements = Array.isArray(order && order.stockMovements) ? order.stockMovements : [];
    const exceptions = Array.isArray(order && order.costExceptions) ? order.costExceptions : [];
    const lines = Array.isArray(order && order.lines) && order.lines.length
      ? order.lines : [order || {}];
    const productLabels = lines.map(line =>
      String(line && (line.product || (order && order.product)) || '').trim());
    const hasAnyProductIdentity = productLabels.some(Boolean);
    const hasCompleteProductIdentity = productLabels.every(Boolean);
    // Older records may contain only aggregate FIFO quantities and no product
    // label at all. Preserve their historical order-wide reconciliation; a
    // partially labelled record is ambiguous and must not be treated as complete.
    if (!hasAnyProductIdentity) {
      const expected = lines.reduce((sum, line) => sum + orderLineStockQty(line || {}), 0);
      const moved = movements.reduce((sum, movement) =>
        sum + Math.max(0, Number(movement && movement.qty) || 0), 0);
      return order && order.stockDeducted === true && movements.length > 0 &&
        exceptions.length === 0 && getValidCostMovements(order).length === movements.length &&
        (expected <= 0 || Math.abs(moved - expected) < 0.001);
    }
    if (!hasCompleteProductIdentity) return false;
    const expectedByProduct = new Map();
    for (let index = 0; index < lines.length; index += 1) {
      const product = productLabels[index];
      const qty = orderLineStockQty(lines[index] || {});
      if (qty < 0) return false;
      expectedByProduct.set(product, (expectedByProduct.get(product) || 0) + qty);
    }
    const movedByProduct = new Map();
    for (const movement of movements) {
      const explicit = String(movement && movement.product || '').trim();
      const category = String(movement && movement.category || '').trim();
      const name = String(movement && movement.name || '').trim();
      // A stock-card/lot label in `product` is not necessarily the sales product.
      // Prefer any exact identity that belongs to this order; do not let a stale
      // non-matching label mask a valid canonical category or lot-name prefix.
      const candidates = [explicit, category, name]
        .filter(Boolean)
        .map(value => expectedByProduct.has(value) ? value : '');
      let product = candidates.find(Boolean) || '';
      if (!product && ['Kuru İncir', 'Kuru İncir Duble'].includes(category) &&
          expectedByProduct.has('Kuru İncir Duble Premium')) {
        product = 'Kuru İncir Duble Premium';
      }
      if (!product) {
        product = [...expectedByProduct.keys()].sort((a, b) => b.length - a.length)
          .find(candidate => name === candidate || name.startsWith(candidate + ' ') ||
            explicit === candidate || explicit.startsWith(candidate + ' ') ||
            category === candidate || category.startsWith(candidate + ' ')) || '';
      }
      if (!product) return false;
      movedByProduct.set(product, (movedByProduct.get(product) || 0) +
        Math.max(0, Number(movement && movement.qty) || 0));
    }
    const quantityReconciles = [...expectedByProduct.entries()].every(([product, expected]) =>
      Math.abs((movedByProduct.get(product) || 0) - expected) < 0.001) &&
      [...movedByProduct.keys()].every(product => expectedByProduct.has(product));
    return order && order.stockDeducted === true && movements.length > 0 &&
      exceptions.length === 0 && getValidCostMovements(order).length === movements.length &&
      quantityReconciles;
  }

  function calculateSalesFinancials(orders = [], operatingExpenses = [], wasteLogs = []) {
    const rows = Array.isArray(orders) ? orders : [];
    const delivered = rows.filter(order => order && order.delivery === 'Teslim Edildi');
    const pending = rows.filter(order => !order || order.delivery !== 'Teslim Edildi');
    let revenue = 0;
    let productCost = 0;
    let packageCost = 0;
    let shippingCost = 0;
    let collected = 0;
    let incompleteCostOrders = 0;

    for (const order of delivered) {
      const saleTotal = Math.max(0, Number(order.saleTotal) || 0);
      revenue += saleTotal;
      collected += getOrderCollected(order);
      const movements = Array.isArray(order.stockMovements) ? order.stockMovements : [];
      const validMovements = getValidCostMovements(order);
      const hasFifoCost = hasCompleteProductCost(order);
      const hasPackageCost = hasRecordedPackageCost(order);
      if (!hasFifoCost || !hasPackageCost) incompleteCostOrders += 1;
      // Keep verified FIFO costs from unaffected product lines even when another
      // line in the same multi-product order has a cost exception (for example A3).
      productCost += validMovements.reduce((sum, movement) =>
        sum + Number(movement.qty) * Number(movement.cost), 0);
      if (hasPackageCost) packageCost += Math.max(0, Number(order.pkgCost) || 0);
      shippingCost += Math.max(0, Number(order.shippingCost) || 0);
    }

    const operatingExpenseTotal = (Array.isArray(operatingExpenses) ? operatingExpenses : [])
      .reduce((sum, item) => sum + Math.max(0, Number(item && item.amount) || 0), 0);
    const wasteCost = (Array.isArray(wasteLogs) ? wasteLogs : [])
      .reduce((sum, item) => sum + Math.max(0, Number(item && item.costImpact) || 0), 0);
    const salesCost = productCost + packageCost + shippingCost;
    const salesProfit = revenue - salesCost;
    const totalCost = salesCost + operatingExpenseTotal + wasteCost;
    const costDataComplete = incompleteCostOrders === 0;
    const netProfit = costDataComplete ? revenue - totalCost : null;
    const undeliveredValue = pending.reduce((sum, order) =>
      sum + Math.max(0, Number(order && order.saleTotal) || 0), 0);
    // Money received before the goods left: not revenue, and not yet a collection on revenue.
    const advanceCollected = pending.reduce((sum, order) => sum + getOrderCollected(order), 0);
    const receivable = Math.max(0, revenue - collected);

    const dealerSales = delivered.filter(order => order.consignmentSale === true);

    return {
      deliveredOrderCount: delivered.length - dealerSales.length,
      consignmentSaleCount: dealerSales.length,
      consignmentRevenue: roundMoney(dealerSales.reduce((sum, order) => sum + Math.max(0, Number(order.saleTotal) || 0), 0)),
      estimatedCostSales: dealerSales.filter(order => order.costEstimated === true).length,
      undeliveredOrderCount: pending.length,
      revenue,
      productCost,
      packageCost,
      shippingCost,
      salesCost,
      salesProfit: costDataComplete ? salesProfit : null,
      operatingExpenseTotal,
      wasteCost,
      totalCost: costDataComplete ? totalCost : null,
      netProfit,
      costRevenuePct: costDataComplete && revenue > 0 ? totalCost / revenue * 100 : null,
      profitMarginPct: costDataComplete && revenue > 0 ? netProfit / revenue * 100 : null,
      collected,
      receivable,
      undeliveredValue,
      advanceCollected,
      incompleteCostOrders,
      costDataComplete
    };
  }


  function aggregateProductProfitability(orders = [], operatingExpenses = [], wasteLogs = [], packageCosts = {}, productCatalog = []) {
    const rows = {};
    const catalog = Array.isArray(productCatalog) ? productCatalog : [];
    const delivered = (Array.isArray(orders) ? orders : []).filter(o => o && o.delivery === 'Teslim Edildi');
    const keyFor = value => {
      const original = String(value || '').trim();
      const name = original.toLocaleLowerCase('tr-TR');
      if (name === 'zeytinyağı' || name === 'zeytinyağı (natürel sızma)') return 'Zeytinyağı';
      if (name === 'ceviz') return 'Ceviz';
      if (name === 'a3' || name === 'kuru incir a3') return 'Kuru İncir A3';
      if (name === 'kuru incir' || name === 'kuru incir duble' || name === 'kuru incir duble premium' || name === 'duble premium') return 'Kuru İncir Duble Premium';
      return original || 'Diğer';
    };
    const findCatalogProduct = value => {
      const raw = String(value || '').trim();
      if (!raw) return null;
      const lower = raw.toLocaleLowerCase('tr-TR');
      return catalog.find(item => item && item.id === raw) || catalog.find(item => item &&
        [item.name, ...(Array.isArray(item.aliases) ? item.aliases : [])]
          .some(name => String(name || '').trim().toLocaleLowerCase('tr-TR') === lower)) || null;
    };
    const identifyLine = (line, order) => {
      const rawName = String(line && line.product || (order && order.product) || '').trim();
      const rawId = String(line && line.productId || (order && order.productId) || '').trim();
      const definition = findCatalogProduct(rawId) || findCatalogProduct(rawName);
      if (definition) return {
        key: definition.id, name: String(definition.name || rawName || definition.id),
        id: definition.id, saleUnit: String(definition.saleUnit || (line && line.qtyUnit) || 'kg'),
        aliases: [rawName, ...(Array.isArray(definition.aliases) ? definition.aliases : [])].filter(Boolean)
      };
      const name = keyFor(rawName);
      return {
        key: name, name, id: null,
        saleUnit: String(line && (line.saleUnitSnapshot || line.qtyUnit) || (name === 'Zeytinyağı' ? 'L' : 'kg')),
        aliases: [rawName, name].filter(Boolean)
      };
    };
    const getRow = (key, name, id, saleUnit) => rows[key] || (rows[key] = {
      product: name, productId: id || null, saleUnit: saleUnit || 'kg',
      quantity: 0, revenue: 0, productCost: 0, packageCost: 0,
      shippingCost: 0, operatingCost: 0, wasteCost: 0, incompleteOrders: 0
    });
    let revenueTotal = 0;
    for (const order of delivered) {
      const lines = Array.isArray(order.lines) && order.lines.length ? order.lines : [order];
      const lineData = lines.map(line => {
        const identity = identifyLine(line, order);
        const product = identity.key;
        const qty = Math.max(0, Number(line.qty) || 0);
        const unitPrice = Number(line.unitPrice);
        const revenue = line.unitPrice !== null && line.unitPrice !== '' && Number.isFinite(unitPrice)
          ? qty * Math.max(0, unitPrice) : (lines.length === 1 ? Math.max(0, Number(order.saleTotal) || 0) : 0);
        const hasPackageSnapshot = line.pkgCostSnapshot !== null && line.pkgCostSnapshot !== '' &&
          Number.isFinite(Number(line.pkgCostSnapshot)) && Number(line.pkgCostSnapshot) >= 0;
        const packageCount = Math.max(0, Number(line.pkgCount) || 0);
        const packageUnitCost = Math.max(0, Number(packageCosts && packageCosts[line.pkg]) || 0);
        const isPackaging = line.packageIsPackagingSnapshot === undefined
          ? Boolean(line.pkg) && line.pkg !== 'Ambalajsız'
          : line.packageIsPackagingSnapshot === true;
        const isReturnable = line.packageReturnableSnapshot === undefined
          ? isReturnableContainer(line.pkg)
          : line.packageReturnableSnapshot === true;
        const usesPackage = qty > 0 && isPackaging && !isReturnable;
        return {
          line, product, productName: identity.name, productId: identity.id,
          saleUnit: identity.saleUnit, aliases: identity.aliases, qty, revenue, usesPackage,
          hasPackageSnapshot,
          hasResolvablePackageCost: !usesPackage || (packageCount > 0 && packageUnitCost > 0),
          // Legacy line snapshots are absent. Use package count × current catalog
          // unit cost as the relative weight, then reconcile shares to the exact
          // historical order-level package total. This preserves the ledger total.
          packageAllocationWeight: hasPackageSnapshot
            ? Math.max(0, Number(line.pkgCostSnapshot))
            : (usesPackage ? packageCount * packageUnitCost : 0)
        };
      });
      const lineRevenueSum = lineData.reduce((s, x) => s + x.revenue, 0);
      const orderRevenue = Math.max(0, Number(order.saleTotal) || 0);
      const revenueScale = lineRevenueSum > 0 ? orderRevenue / lineRevenueSum : 0;
      const packagedProducts = new Set(lineData.filter(x => x.usesPackage).map(x => x.product));
      const legacyPackageLines = lineData.filter(x => !x.hasPackageSnapshot);
      const hasLegacyPackageAllocation = legacyPackageLines.some(x => x.usesPackage);
      const allMovements = Array.isArray(order.stockMovements) ? order.stockMovements : [];
      const movements = getValidCostMovements(order);
      const movementCosts = {};
      const movementQuantities = {};
      const expectedStockQuantities = {};
      const lineProducts = new Set(lineData.map(item => item.product));
      const unresolvedProducts = new Set();
      const movementProductByIndex = new Map();
      for (const item of lineData) {
        const stockQty = orderLineStockQty(item.line);
        expectedStockQuantities[item.product] = (expectedStockQuantities[item.product] || 0) + stockQty;
      }
      const resolveMovementProduct = movement => {
        const directId = String(movement && movement.productId || '').trim();
        if (directId && lineProducts.has(directId)) return directId;
        const candidates = [movement && movement.product, movement && movement.category, movement && movement.name]
          .filter(Boolean);
        for (const candidate of candidates) {
          const definition = findCatalogProduct(candidate);
          if (definition && lineProducts.has(definition.id)) return definition.id;
          const canonical = keyFor(candidate);
          if (lineProducts.has(canonical)) return canonical;
          const lower = String(candidate).trim().toLocaleLowerCase('tr-TR');
          const match = [...lineData].sort((a, b) => b.aliases.length - a.aliases.length).find(item =>
            item.aliases.some(alias => {
              const key = String(alias).trim().toLocaleLowerCase('tr-TR');
              return key && (lower === key || lower.startsWith(key + ' '));
            }));
          if (match) return match.product;
        }
        return '';
      };
      // Attribute each ledger row independently so a shortage/cost exception on
      // one product does not suppress verified profitability for other products.
      allMovements.forEach((movement, index) => {
        const product = resolveMovementProduct(movement || {});
        if (!product) {
          for (const lineProduct of lineProducts) unresolvedProducts.add(lineProduct);
          return;
        }
        movementProductByIndex.set(index, product);
        if (!movement || movement.missingCost || movement.cost === null || movement.cost === '' ||
            !Number.isFinite(Number(movement.cost)) || Number(movement.cost) <= 0 ||
            !Number.isFinite(Number(movement.qty)) || Number(movement.qty) <= 0) {
          unresolvedProducts.add(product);
          return;
        }
        movementCosts[product] = (movementCosts[product] || 0) + Number(movement.qty) * Number(movement.cost);
        movementQuantities[product] = (movementQuantities[product] || 0) + Number(movement.qty);
      });
      for (const product of lineProducts) {
        const expected = expectedStockQuantities[product] || 0;
        const moved = movementQuantities[product] || 0;
        if (expected > 0 && Math.abs(moved - expected) >= 0.001) unresolvedProducts.add(product);
      }
      // Historical costExceptions are advisory once the current FIFO ledger fully
      // covers the product quantity with valid, priced movements. A real remaining
      // shortage is already detected by the per-product quantity reconciliation.
      for (const exception of (Array.isArray(order.costExceptions) ? order.costExceptions : [])) {
        const definition = findCatalogProduct(exception && (exception.productId || exception.product));
        const product = definition ? definition.id : keyFor(exception && exception.product);
        if (lineProducts.has(product) &&
            (movementQuantities[product] || 0) + 0.001 < (expectedStockQuantities[product] || 0)) {
          unresolvedProducts.add(product);
        }
      }
      const snapshotPackageTotal = lineData.reduce((sum, item) =>
        sum + (item.hasPackageSnapshot ? Math.max(0, Number(item.line.pkgCostSnapshot) || 0) : 0), 0);
      const recordedPackageTotal = Math.max(0, Number(order.pkgCost) || 0);
      // In mixed legacy/new orders, pkgCost includes the legacy aggregate plus
      // the immutable snapshots of newly added lines. Subtract snapshots first
      // so the legacy residual is allocated only across legacy lines.
      const packageTotal = Math.max(recordedPackageTotal, snapshotPackageTotal);
      const legacyPackageResidual = legacyPackageLines.length
        ? Math.max(0, packageTotal - snapshotPackageTotal) : 0;
      const legacyWeightTotal = legacyPackageLines.reduce((sum, item) =>
        sum + Math.max(0, Number(item.packageAllocationWeight) || 0), 0);
      const usesDisposablePackaging = lineData.some(item => item.usesPackage);
      // New lines always use their immutable sale-time cost. Only legacy lines
      // without snapshots share the residual historical order-level package cost.
      const legacyPackageAllocationResolvable = legacyPackageLines.every(item =>
        item.hasResolvablePackageCost);
      const packageAllocationIncomplete = legacyPackageResidual > 0 && usesDisposablePackaging &&
        packagedProducts.size > 1 && hasLegacyPackageAllocation &&
        !legacyPackageAllocationResolvable;
      const packageCostComplete = hasRecordedPackageCost(order);
      for (const item of lineData) {
        if (item.hasPackageSnapshot) {
          item.packageCostAllocated = Math.max(0, Number(item.line.pkgCostSnapshot) || 0);
        } else {
          const weight = Math.max(0, Number(item.packageAllocationWeight) || 0);
          const fallbackShare = legacyPackageLines.length
            ? 1 / legacyPackageLines.length : 0;
          item.packageCostAllocated = legacyPackageResidual *
            (legacyWeightTotal > 0 ? weight / legacyWeightTotal : fallbackShare);
        }
      }
      const movementCostApplied = new Set();
      for (const item of lineData) {
        const row = getRow(item.product, item.productName, item.productId, item.saleUnit);
        const share = lineRevenueSum > 0 ? item.revenue / lineRevenueSum : 1 / lineData.length;
        row.quantity += item.qty;
        row.revenue += item.revenue * revenueScale;
        if (!movementCostApplied.has(item.product)) {
          row.productCost += movementCosts[item.product] || 0;
          movementCostApplied.add(item.product);
        }
        row.packageCost += Math.max(0, Number(item.packageCostAllocated) || 0);
        row.shippingCost += Math.max(0, Number(order.shippingCost) || 0) * share;
        const productPackageIncomplete = item.usesPackage && !packageCostComplete;
        const productAllocationIncomplete = packageAllocationIncomplete && packagedProducts.has(item.product);
        if (unresolvedProducts.has(item.product) || productPackageIncomplete || productAllocationIncomplete) {
          row.incompleteOrders += 1;
        }
      }
      revenueTotal += orderRevenue;
    }
    const expenseTotal = (Array.isArray(operatingExpenses) ? operatingExpenses : [])
      .reduce((s, item) => s + Math.max(0, Number(item && item.amount) || 0), 0);
    const allocatableRevenue = Object.values(rows).reduce((s, row) => s + row.revenue, 0);
    for (const row of Object.values(rows)) {
      const share = allocatableRevenue > 0 ? row.revenue / allocatableRevenue : 0;
      row.operatingCost = expenseTotal * share;
    }
    for (const waste of (Array.isArray(wasteLogs) ? wasteLogs : [])) {
      const definition = findCatalogProduct(waste && (waste.productId || waste.product));
      const product = definition ? definition.id : keyFor(waste && waste.product);
      const row = getRow(product, definition ? definition.name : keyFor(waste && waste.product),
        definition ? definition.id : null, definition ? definition.saleUnit : undefined);
      row.wasteCost += Math.max(0, Number(waste && waste.costImpact) || 0);
    }
    return Object.values(rows).map(row => {
      const totalCost = row.productCost + row.packageCost + row.shippingCost +
        row.operatingCost + row.wasteCost;
      const complete = row.incompleteOrders === 0;
      const profit = complete ? row.revenue - totalCost : null;
      return {
        ...row, totalCost: complete ? totalCost : null, profit,
        unitProfit: complete && row.quantity > 0 ? profit / row.quantity : null,
        profitOnCostPct: complete && totalCost > 0 ? profit / totalCost * 100 : null,
        marginPct: complete && row.revenue > 0 ? profit / row.revenue * 100 : null,
        revenueSharePct: revenueTotal > 0 ? row.revenue / revenueTotal * 100 : 0
      };
    }).sort((a, b) => b.revenue - a.revenue);
  }

  function aggregateDailySales(orders = []) {
    const byDate = new Map();
    for (const order of (Array.isArray(orders) ? orders : [])) {
      if (!order || order.delivery !== 'Teslim Edildi') continue;
      const date = saleDateKey(order);
      if (!date) continue;
      if (!byDate.has(date)) byDate.set(date, { date, revenue: 0, productCost: 0, packageCost: 0, shippingCost: 0, salesCost: 0, salesProfit: 0, orderCount: 0, collected: 0, receivable: 0, incompleteCostOrders: 0 });
      const row = byDate.get(date), revenue = Math.max(0, Number(order.saleTotal) || 0);
      const validMovements = getValidCostMovements(order);
      const hasFifo = hasCompleteProductCost(order);
      const hasPackage = hasRecordedPackageCost(order);
      // Daily analytics must retain valid line-level costs even if another
      // product in this order has an unresolved cost exception.
      const productCost = validMovements.reduce((sum, m) =>
        sum + Number(m.qty) * Number(m.cost), 0);
      const packageCost = hasPackage ? Math.max(0, Number(order.pkgCost) || 0) : 0;
      const shippingCost = Math.max(0, Number(order.shippingCost) || 0);
      const collected = getOrderCollected(order);
      row.revenue += revenue; row.orderCount += 1; row.productCost += productCost; row.packageCost += packageCost;
      row.shippingCost += shippingCost; row.salesCost += productCost + packageCost + shippingCost;
      row.collected += collected; row.receivable += Math.max(0, revenue - collected);
      if (!hasFifo || !hasPackage) row.incompleteCostOrders += 1;
    }
    return [...byDate.values()].sort((a,b) => a.date.localeCompare(b.date)).map(row => ({
      ...row, salesProfit: row.incompleteCostOrders ? null : row.revenue - row.salesCost
    }));
  }

  function aggregateSalesByProduct(orders = [], productCatalog = []) {
    const result = {};
    const catalog = Array.isArray(productCatalog) ? productCatalog : [];
    const findProduct = value => {
      const raw = String(value || '').trim();
      if (!raw) return null;
      const lower = raw.toLocaleLowerCase('tr-TR');
      return catalog.find(item => item && item.id === raw) || catalog.find(item => item &&
        [item.name, ...(Array.isArray(item.aliases) ? item.aliases : [])]
          .some(name => String(name || '').trim().toLocaleLowerCase('tr-TR') === lower)) || null;
    };
    for (const order of (Array.isArray(orders) ? orders : [])) {
      if (!order || typeof order !== 'object') continue;
      const lines = Array.isArray(order.lines) && order.lines.length ? order.lines : [order];
      for (const line of lines) {
        const rawName = String(line.product || order.product || 'Belirtilmemiş');
        const definition = findProduct(line.productId || order.productId) || findProduct(rawName);
        const name = definition ? String(definition.name || rawName) : rawName;
        const key = definition ? String(definition.id) : name;
        const row = result[key] || (result[key] = {
          product: name, productId: definition ? definition.id : null,
          orderLines: 0, quantity: 0, revenue: 0
        });
        row.product = name;
        const qty = Math.max(0, Number(line.qty) || 0);
        // unitPrice is already the realized, discounted price.
        const hasRealizedUnitPrice = line.unitPrice !== null && line.unitPrice !== '' &&
          Number.isFinite(Number(line.unitPrice));
        const lineRevenue = hasRealizedUnitPrice
          ? qty * Math.max(0, Number(line.unitPrice) || 0)
          : (lines.length === 1 ? Math.max(0, Number(order.saleTotal) || 0) : 0);
        row.orderLines += 1;
        row.quantity += qty;
        row.revenue += lineRevenue;
      }
    }
    return result;
  }

  function applyOrderHeaderSummary(order) {
    if (!order || typeof order !== 'object') return order;
    const lines = Array.isArray(order.lines) ? order.lines.filter(Boolean) : [];
    if (!lines.length) return order;
    const products = [...new Set(lines.map(line => String(line.product || order.product || '').trim()).filter(Boolean))];
    const packages = [...new Set(lines.map(line => String(line.pkg || '').trim()).filter(Boolean))];
    order.pkgCount = lines.reduce((sum, line) => sum + Math.max(0, Number(line.pkgCount) || 0), 0);
    if (products.length > 1) {
      order.product = 'Çok kalemli sipariş';
      order.qty = null;
      order.qtyUnit = 'karma';
      order.pkg = 'Çoklu ambalaj';
    } else {
      const product = products[0] || order.product || '';
      order.product = product;
      order.qty = Number(lines.reduce((sum, line) => sum + Math.max(0, Number(line.qty) || 0), 0).toFixed(3));
      order.qtyUnit = lines.every(line => (line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg')) === 'L')
        ? 'L' : (lines.every(line => (line.qtyUnit || 'kg') === 'kg') ? 'kg' : 'karma');
      order.pkg = packages.length > 1 ? 'Çoklu ambalaj' : (packages[0] || (product === 'Ceviz' ? 'Ambalajsız' : ''));
    }
    return order;
  }

  function mergeHistoricalOrders(orders = [], maxDays = 3) {
    const source = Array.isArray(orders) ? orders.filter(Boolean) : [];
    const dayOf = order => String(order.orderDate || order.date || (order.createdAt || '').slice(0, 10)).slice(0, 10);
    const ordinal = key => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return NaN;
      const [y, m, d] = key.split('-').map(Number);
      return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
    };
    const snapshot = order => ({
      ...order,
      id: order.id || null,
      orderDate: dayOf(order),
      collected: getOrderCollected(order),
      lines: (Array.isArray(order.lines) && order.lines.length ? order.lines : [order])
        .map(line => ({ ...line })),
      stockMovements: (Array.isArray(order.stockMovements) ? order.stockMovements : [])
        .map(m => ({ ...m }))
    });
    const entries = source.map((order, index) => ({ order: { ...order }, index, day: ordinal(dayOf(order)) }))
      .sort((a, b) => (Number.isFinite(a.day) ? a.day : Number.MAX_SAFE_INTEGER) -
        (Number.isFinite(b.day) ? b.day : Number.MAX_SAFE_INTEGER) || a.index - b.index);
    const groups = [];
    for (const entry of entries) {
      const order = entry.order;
      const customer = String(order.customer || '').trim().toLocaleLowerCase('tr-TR');
      const delivery = order.delivery || 'Teslim Edilmedi';
      const deducted = order.stockDeducted === true;
      const dealerSale = order.dealerSale === true;
      const dealerName = String(order.dealerName || '').trim().toLocaleLowerCase('tr-TR');
      const group = customer && Number.isFinite(entry.day) ? groups.find(g =>
        g.customer === customer && g.delivery === delivery && g.stockDeducted === deducted &&
        g.dealerSale === dealerSale && (!dealerSale || g.dealerName === dealerName) &&
        Math.max(g.endDay, entry.day) - Math.min(g.startDay, entry.day) <= Math.max(0, Number(maxDays) || 0)
      ) : null;
      if (!group) {
        const firstLines = Array.isArray(order.lines) && order.lines.length
          ? order.lines.map(line => ({ ...line })) : [snapshot(order).lines[0]];
        const initial = { ...order, lines: firstLines };
        groups.push({
          order: initial, customer, delivery, stockDeducted: deducted, dealerSale, dealerName,
          startDay: entry.day, endDay: entry.day,
          originals: Array.isArray(order.mergedOrderRecords)
            ? order.mergedOrderRecords.map(item => ({ ...item })) : [snapshot(order)]
        });
        continue;
      }
      const target = group.order;
      const incomingLines = Array.isArray(order.lines) && order.lines.length
        ? order.lines : [snapshot(order).lines[0]];
      const total = (Number(target.saleTotal) || 0) + (Number(order.saleTotal) || 0);
      const collected = getOrderCollected(target) + getOrderCollected(order);
      target.lines.push(...incomingLines.map(line => ({ ...line })));
      target.saleTotal = Number(total.toFixed(2));
      target.pkgCost = (Number(target.pkgCost) || 0) + (Number(order.pkgCost) || 0);
      target.shippingCost = (Number(target.shippingCost) || 0) + (Number(order.shippingCost) || 0);
      target.pkgCount = (Number(target.pkgCount) || 0) + (Number(order.pkgCount) || 0);
      target.stockMovements = [...(Array.isArray(target.stockMovements) ? target.stockMovements : []), ...(Array.isArray(order.stockMovements) ? order.stockMovements : [])].map(m => ({ ...m }));
      target.payment = collected + 0.005 >= total ? 'Ödendi' : (collected > 0 ? 'Kısmen Ödendi' : 'Ödenmedi');
      target.collectedAmount = target.payment === 'Ödendi' ? target.saleTotal : Number(collected.toFixed(2));
      delete target.legacyPartialCollectedAmount;
      target.note = [target.note, order.note].filter(Boolean).join(' | ').slice(0, 500);
      target.deliveryDate = [target.deliveryDate, order.deliveryDate].filter(Boolean).sort().slice(-1)[0] || '';
      if (entry.day < group.startDay) target.orderDate = dayOf(order);
      group.startDay = Math.min(group.startDay, entry.day);
      group.endDay = Math.max(group.endDay, entry.day);
      target.mergeWindowStart = dayOf({ orderDate: new Date(group.startDay * 86400000).toISOString().slice(0, 10) });
      target.mergeWindowEnd = dayOf({ orderDate: new Date(group.endDay * 86400000).toISOString().slice(0, 10) });
      group.originals.push(...(Array.isArray(order.mergedOrderRecords)
        ? order.mergedOrderRecords.map(item => ({ ...item })) : [snapshot(order)]));
      target.mergedOrderIds = group.originals.map(item => item.id).filter(Boolean);
      target.mergedOrderRecords = group.originals;
      const first = target.lines[0];
      target.product = first.product || target.product;
      target.qty = Number(first.qty) || 0;
      target.qtyUnit = first.qtyUnit || target.qtyUnit;
      target.pkg = first.pkg || target.pkg;
      target.stockDeducted = deducted;
    }
    return groups.sort((a, b) => (a.startDay || 0) - (b.startDay || 0) || a.order.id?.localeCompare(b.order.id || '') || 0)
      .map(group => {
        if (group.originals.length > 1) {
          group.order.mergedOrderIds = group.originals.map(item => item.id).filter(Boolean);
          group.order.mergedOrderRecords = group.originals;
          group.order.mergeWindowStart = group.order.mergeWindowStart || dayOf(group.order);
          group.order.mergeWindowEnd = group.order.mergeWindowEnd || dayOf(group.order);
        }
        return applyOrderHeaderSummary(group.order);
      });
  }

  /* Tedarik partilerini birleştirme. Yalnız kayıtların hangi partide durduğu değişir; miktar, tutar, tarih ve stok aynı kalır.
     Taşınan kayıt geldiği partiyi `shipmentOrigins` içinde tutar; son satırı bugünkü partisini göstermiyorsa eskimiştir, kullanılmaz. */
  const partyKeyOf = record => record.shipmentId || 'single:' + record.id;
  function partyTrail(record) {
    const trail = Array.isArray(record.shipmentOrigins) ? record.shipmentOrigins : [];
    return trail.length && trail[trail.length - 1].into === record.shipmentId ? trail : [];
  }
  function movePartyRecords(procurements, ids, targetKey, name, newId) {
    const moving = new Set(ids), target = procurements.filter(record => partyKeyOf(record) === targetKey);
    if (!moving.size || !target.length || target.some(record => moving.has(record.id))) return null;
    const into = target[0].shipmentId || newId, mergedName = String(name || '').trim().slice(0, 80);
    const intoAuto = !target.some(record => record.shipmentFreightManual), intoName = target.map(record => record.shipmentName).find(Boolean) || '';
    return procurements.map(record => {
      if (partyKeyOf(record) === targetKey) return { ...record, shipmentId: into, shipmentName: mergedName, shipmentFreightManual: true };
      if (!moving.has(record.id)) return record;
      const origin = { from: record.shipmentId || '', name: record.shipmentName || '', manual: record.shipmentFreightManual === true, into, intoName, intoAuto, mergedName };
      return { ...record, shipmentId: into, shipmentName: mergedName, shipmentFreightManual: true, shipmentOrigins: [...partyTrail(record), origin] };
    });
  }
  // Partiye sonradan katılan gruplar; hepsi aynı yerden geldiyse çözülecek bir birleştirme yoktur.
  function partyMergedGroups(procurements, key) {
    const records = procurements.filter(record => partyKeyOf(record) === key), groups = new Map();
    for (const record of records) {
      const origin = partyTrail(record).at(-1);
      if (!origin) continue;
      const id = origin.from || 'single:' + record.id;
      if (!groups.has(id)) groups.set(id, { id, name: origin.name, records: [] });
      groups.get(id).records.push(record);
    }
    return [...groups.values()].filter(group => group.records.length < records.length);
  }
  function splitPartyGroup(procurements, key, groupId) {
    const group = partyMergedGroups(procurements, key).find(item => item.id === groupId);
    if (!group) return null;
    const leaving = new Set(group.records.map(record => record.id)), last = partyTrail(group.records[0]).at(-1);
    const staying = procurements.filter(record => partyKeyOf(record) === key && !leaving.has(record.id));
    const restoreName = staying.every(record => (record.shipmentName || '') === last.mergedName);
    const restoreAuto = last.intoAuto && !staying.some(record => partyTrail(record).length);
    return procurements.map(record => {
      if (partyKeyOf(record) !== key) return record;
      const updated = { ...record };
      if (leaving.has(record.id)) {
        const trail = partyTrail(record), origin = trail.at(-1);
        if (origin.from) updated.shipmentId = origin.from; else delete updated.shipmentId;
        updated.shipmentName = origin.name;
        if (!origin.manual) delete updated.shipmentFreightManual;
        if (trail.length > 1) updated.shipmentOrigins = trail.slice(0, -1); else delete updated.shipmentOrigins;
      } else {
        if (restoreName) updated.shipmentName = last.intoName;
        if (restoreAuto) delete updated.shipmentFreightManual;
      }
      return updated;
    });
  }

  function getProcurementBatchCode(procurements = [], product) {
    const familyPrefix = value => {
      const name = String(value || '').trim();
      if (name === 'Zeytinyağı') return 'ZY';
      if (name === 'Kuru İncir Duble Premium' || name === 'Kuru İncir A3') return 'İNC';
      if (name === 'Ceviz') return 'CVZ';
      return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '').toUpperCase().slice(0, 8) || 'URUN';
    };
    const prefix = familyPrefix(product);
    const familyRecords = (Array.isArray(procurements) ? procurements : [])
      .filter(item => item && familyPrefix(item.product) === prefix);
    const isCurrentCode = code => {
      const value = String(code || '');
      return value.startsWith(prefix) && /^\d+$/.test(value.slice(prefix.length));
    };
    const maxExisting = familyRecords.reduce((max, item) => {
      const code = String(item.batchCode || '');
      return isCurrentCode(code) ? Math.max(max, Number(code.slice(prefix.length)) || 0) : max;
    }, 0);
    const oldCodeCount = familyRecords.filter(item => !isCurrentCode(item.batchCode)).length;
    const next = maxExisting + oldCodeCount + 1;
    return prefix + String(next).padStart(2, '0');
  }

  function splitStockMovements(movements = [], quantity = 0, fromEnd = false) {
    const rows = Array.isArray(movements) ? movements : [];
    const requested = Number(quantity);
    if (!Number.isFinite(requested) || requested < 0 ||
        rows.some(row => !row || !String(row.stockId || '').trim() ||
          !Number.isFinite(Number(row.qty)) || Number(row.qty) <= 0)) return null;
    const total = rows.reduce((sum, row) => sum + Number(row.qty), 0);
    const target = Number(requested.toFixed(3));
    if (target > total + 0.000001) return null;
    if (target === 0) return { taken: [], remaining: rows.map(row => ({ ...row })) };
    let left = target;
    const takenByIndex = new Map();
    const indices = rows.map((_, index) => index);
    if (fromEnd) indices.reverse();
    for (const index of indices) {
      if (left <= 0) break;
      const available = Number(rows[index].qty);
      const take = Number(Math.min(available, left).toFixed(3));
      if (take > 0) {
        takenByIndex.set(index, take);
        left = Number((left - take).toFixed(3));
      }
    }
    if (left > 0.001) return null;
    const taken = [];
    const remaining = [];
    rows.forEach((row, index) => {
      const take = takenByIndex.get(index) || 0;
      const rest = Number((Number(row.qty) - take).toFixed(3));
      if (take > 0) taken.push({ ...row, qty: take });
      if (rest > 0.001) remaining.push({ ...row, qty: rest });
    });
    const takenTotal = taken.reduce((sum, row) => sum + row.qty, 0);
    if (Math.abs(takenTotal - target) > 0.001) return null;
    return { taken, remaining };
  }

  function subtractStockMovements(movements = [], removals = []) {
    const rows = Array.isArray(movements) ? movements : [];
    const removed = Array.isArray(removals) ? removals : [];
    if (rows.some(row => !row || !String(row.stockId || '').trim() ||
          !Number.isFinite(Number(row.qty)) || Number(row.qty) <= 0) ||
        removed.some(row => !row || !String(row.stockId || '').trim() ||
          !Number.isFinite(Number(row.qty)) || Number(row.qty) <= 0)) return null;
    const pending = new Map();
    for (const row of removed) {
      pending.set(row.stockId, Number(((pending.get(row.stockId) || 0) + Number(row.qty)).toFixed(3)));
    }
    const result = [];
    for (const row of rows) {
      let available = Number(row.qty);
      const need = pending.get(row.stockId) || 0;
      const take = Number(Math.min(available, need).toFixed(3));
      available = Number((available - take).toFixed(3));
      if (take > 0) pending.set(row.stockId, Number((need - take).toFixed(3)));
      if (available > 0.001) result.push({ ...row, qty: available });
    }
    if ([...pending.values()].some(value => value > 0.001)) return null;
    return result;
  }

  function applyFifoStockDelta(stock, product, quantity, sign, movementLog) {
    const productRef = product && typeof product === 'object' ? product : null;
    let remaining = Math.max(0, Number(quantity) || 0);
    // FIFO is chronological, never dependent on array insertion/display order.
    // Undated legacy stock is treated as older than newly dated batches; its relative order is preserved.
    const matches = stockMatches(stock, product).map((item, index) => ({ item, index }))
      .sort((a, b) => {
        const dateA = String(a.item.procurementDate || a.item.receivedAt || a.item.createdAt || '');
        const dateB = String(b.item.procurementDate || b.item.receivedAt || b.item.createdAt || '');
        if (dateA && dateB && dateA !== dateB) return dateA.localeCompare(dateB);
        if (dateA && !dateB) return 1;
        if (!dateA && dateB) return -1;
        return a.index - b.index;
      }).map(entry => entry.item);
    const available = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
    if (sign < 0 && available + 0.000001 < remaining) return false;
    if (!matches.length) return sign > 0 ? false : remaining === 0;
    if (sign < 0) {
      for (const item of matches) {
        if (remaining <= 0) break;
        const take = Math.min(Math.max(0, Number(item.qty) || 0), remaining);
        if (take > 0 && Array.isArray(movementLog)) {
          movementLog.push({
            stockId: item.id,
            productId: item.productId || (productRef && productRef.id) || null,
            name: item.name,
            category: item.category,
            cost: Number(item.cost) || 0,
            qty: Number(take.toFixed(3)),
            procurementId: item.procurementId || null,
            batchCode: item.batchCode || null,
            batchName: item.batchName || item.name || null,
            procurementDate: item.procurementDate || item.receivedAt || item.createdAt || null,
            supplier: item.supplier || null
          });
        }
        item.qty = Number((Number(item.qty) - take).toFixed(3));
        remaining = Number((remaining - take).toFixed(3));
      }
    } else {
      matches[0].qty = Number((Number(matches[0].qty || 0) + remaining).toFixed(3));
    }
    return true;
  }

  // Kaydedilmemiş siparişin tahmini kârı. Ürün maliyeti, kayıtta düşecek partilerle aynı FIFO sırasından okunur;
  // stok yetmezse eksik kısım son partinin maliyetiyle sayılır (short). Maliyeti bilinmeyen kalem varsa kâr söylenmez.
  // returned: düzenlenen siparişin stoktan düşmüş hareketleri; kayıtta önce geri konduğu için burada da geri konur.
  function estimateOrderProfit({ stock, lines, shipping, returned }) {
    const batches = (Array.isArray(stock) ? stock : []).map(item => ({ ...item })), missing = new Set();
    for (const movement of Array.isArray(returned) ? returned : []) {
      const batch = batches.find(item => item.id === movement.stockId);
      if (batch) batch.qty = Number(((Number(batch.qty) || 0) + (Number(movement.qty) || 0)).toFixed(3));
    }
    const dated = item => String(item.procurementDate || item.receivedAt || item.createdAt || '');
    let short = false;
    const rows = (Array.isArray(lines) ? lines : []).map(line => {
      const need = Math.max(0, Number(line.stockQty) || 0), matches = stockMatches(batches, line.product);
      const available = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0), take = Math.min(need, available), log = [];
      if (take > 0) applyFifoStockDelta(batches, line.product, take, -1, log);
      const rest = Number((need - take).toFixed(6)), latest = matches.filter(item => Number(item.cost) > 0).sort((a, b) => dated(b).localeCompare(dated(a)))[0];
      if (rest > 0.0005) short = true;
      const productKnown = log.every(item => item.cost > 0) && (rest <= 0.0005 || !!latest), packageKnown = line.packageCost !== null && Number.isFinite(line.packageCost);
      if (!productKnown) missing.add(line.label + ' stok maliyeti');
      if (!packageKnown) missing.add(line.packageLabel + ' birim maliyeti');
      const revenue = roundMoney(line.revenue), known = productKnown && packageKnown;
      const cost = known ? roundMoney(log.reduce((sum, item) => sum + item.qty * item.cost, 0) + (rest > 0.0005 ? rest * Number(latest.cost) : 0) + line.packageCost) : null;
      return { known, revenue, cost, profit: known ? roundMoney(revenue - cost) : null, floor: known && Number(line.qty) > 0 ? Math.ceil(cost / Number(line.qty) * 100 - 0.000001) / 100 : null };
    });
    const revenue = roundMoney(rows.reduce((sum, row) => sum + row.revenue, 0)), known = rows.length > 0 && !missing.size;
    const cost = known ? roundMoney(rows.reduce((sum, row) => sum + row.cost, 0) + Math.max(0, Number(shipping) || 0)) : null;
    return { lines: rows, known, short, missing: [...missing], revenue, cost, profit: known ? roundMoney(revenue - cost) : null };
  }

  // Alışılmış aralığı geçtiği hâlde yeniden sipariş vermeyen müşteriler. Aralık, sipariş günleri arasındaki ortanca
  // süredir (en az üç ayrı alışveriş). Bekleyen siparişi olan, çok uzun süredir almayan ve yeni aranmış müşteri çıkmaz.
  function customersToCall(state, todayKey) {
    const source = state || {}, number = key => Math.round(Date.parse(key + 'T00:00:00Z') / 86400000), valid = key => /^\d{4}-\d{2}-\d{2}$/.test(key);
    const today = number(todayKey), rows = new Map();
    for (const order of Array.isArray(source.orders) ? source.orders : []) {
      const key = customerKey(order && order.customer), day = String(order && (order.orderDate || order.deliveryDate || order.createdAt) || '').slice(0, 10);
      if (!key || order.dealerSale || !valid(day)) continue;
      if (!rows.has(key)) rows.set(key, { key, name: String(order.customer).trim(), total: 0, days: [], lastOrder: null, waiting: false });
      const row = rows.get(key);
      if (order.delivery !== 'Teslim Edildi') row.waiting = true;
      row.total = roundMoney(row.total + (Number(order.saleTotal) || 0));
      row.days.push(day);
      if (!row.lastOrder || day > row.lastDay) { row.lastOrder = order; row.lastDay = day; }
    }
    const result = [];
    for (const row of rows.values()) {
      // Üç gün içindeki siparişler tek alışveriş sayılır; ek sipariş aralığı kısaltmasın.
      const visits = [...new Set(row.days)].sort().map(number).filter((day, i, all) => !i || day - all[i - 1] > 3);
      const gaps = visits.slice(1).map((day, i) => day - visits[i]).slice(-6).sort((a, b) => a - b), middle = gaps.length / 2;
      const idle = today - number(row.lastDay);
      if (row.waiting || gaps.length < 2 || idle < 0) continue;
      const usual = Math.max(7, Math.round(gaps.length % 2 ? gaps[Math.floor(middle)] : (gaps[middle - 1] + gaps[middle]) / 2));
      if (idle < usual + Math.max(3, usual * 0.25) || idle > Math.max(120, usual * 3)) continue;
      const contact = (Array.isArray(source.customers) ? source.customers : []).find(item => customerKey(item && item.name) === row.key), called = String(contact && contact.lastContactAt || '').slice(0, 10);
      const quiet = callQuietDays(usual);
      if (valid(called) && called >= row.lastDay && today - number(called) < quiet) continue;
      result.push({ key: row.key, name: row.name, total: row.total, usual, idle, quiet, lastDay: row.lastDay, lastOrder: row.lastOrder });
    }
    return result.sort((a, b) => b.total - a.total || b.idle - a.idle);
  }
  const callQuietDays = usual => Math.min(30, Math.max(7, Math.round(usual / 2)));

  // Ortak gideri ağırlığa göre kuruşuna kadar böler; yuvarlama artığı en büyük kesirli paylara gider.
  function allocateByWeight(total, weights) {
    const list = (Array.isArray(weights) ? weights : []).map(value => Math.max(0, Number(value) || 0));
    const sum = list.reduce((a, b) => a + b, 0);
    const cents = Math.round(Math.max(0, Number(total) || 0) * 100);
    if (!(sum > 0) || !cents) return list.map(() => 0);
    const exact = list.map(value => cents * value / sum);
    const shares = exact.map(Math.floor);
    const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) }))
      .filter(item => list[item.index] > 0).sort((a, b) => b.rest - a.rest || a.index - b.index);
    const missing = cents - shares.reduce((a, b) => a + b, 0);
    for (let i = 0; i < missing; i += 1) shares[order[i % order.length].index] += 1;
    return shares.map(value => value / 100);
  }

  function averagePackageCost(stockQty, stockCost, qty, unitPrice) {
    const total = stockQty + qty;
    return total > 0 ? Number(((stockQty * stockCost + qty * unitPrice) / total).toFixed(4)) : stockCost;
  }

  // Ambalaj alımının nakliyesi (`shipCost`, alımın toplamı) adetlere eşit paylaştırılır ve birim maliyete girer.
  function packagePurchaseTotal(purchase) {
    return roundMoney((Number(purchase.qty) || 0) * (Number(purchase.unitPrice) || 0) + Math.max(0, Number(purchase.shipCost) || 0));
  }
  function packagePurchaseUnitCost(purchase) {
    const qty = Number(purchase.qty) || 0;
    return (Number(purchase.unitPrice) || 0) + (qty > 0 ? Math.max(0, Number(purchase.shipCost) || 0) / qty : 0);
  }

  // Birlikte alınan ambalajlar: toplam nakliye satırlara alış tutarlarına göre kuruşu kuruşuna dağıtılır.
  function packageBatchRows(lines, freight) {
    const shares = allocateByWeight(freight, lines.map(line => (Number(line.qty) || 0) * (Number(line.unitPrice) || 0)));
    return lines.map((line, i) => { const row = { ...line, shipCost: shares[i] }; return { ...row, total: packagePurchaseTotal(row) }; });
  }

  // Ambalaj alımı düzeltilince ortalama birim maliyet, o alımdan bugüne aynı sırayla yeniden yürütülür.
  // next null ise alım silinir. Alım öncesi durumu kayıtlı olmayan eski alımlarda durum, bugünkü stok ve
  // maliyetten geriye doğru bulunur (movedSince: alımdan sonra stoktan net çıkan adet). Arada elle
  // yazılmış bir maliyet varsa o korunur ve kept true döner.
  function packagePurchaseSteps(rows, stock, cost, movedSince) {
    const number = value => Number(value) || 0, steps = [];
    let current = number(cost), later = 0;
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i], qty = number(row.qty), price = packagePurchaseUnitCost(row);
      if (Number.isFinite(row.beforeQty) && Number.isFinite(row.beforeCost)) {
        steps[i] = { known: true, beforeQty: row.beforeQty, beforeCost: row.beforeCost, after: averagePackageCost(row.beforeQty, row.beforeCost, qty, price) };
      } else {
        const beforeQty = Math.max(0, number(stock) + number(movedSince && movedSince(row)) - later - qty);
        const beforeCost = beforeQty > 0 ? (current * (beforeQty + qty) - qty * price) / beforeQty : 0;
        steps[i] = { known: beforeQty > 0 ? beforeCost >= -0.0002 : Math.abs(current - price) <= 0.0002, beforeQty, beforeCost: Math.max(0, beforeCost), after: current };
      }
      current = steps[i].beforeCost; later += qty;
    }
    return steps;
  }

  // Adedi stokta zaten sayılı olan eski alım (`stockPool`: alım günündeki toplam adet). Stoğa eklenmez; o adetlerin
  // maliyetini düzeltir. Kayıt önce o günkü maliyetle, hiçbir şeyi değiştirmeden tarih sırasındaki yerine konur;
  // gerçek fiyat ve nakliye ardından revisePackagePurchase ile işlenir.
  function pastPackageBeforeQty(pool, qty, cost) { return cost > 0 ? Math.max(0, pool - qty) : 0; }
  function pastPackagePurchase({ purchases, row, stock, cost, used, movedSince }) {
    const rows = Array.isArray(purchases) ? purchases : [], day = item => String(item.date || '').slice(0, 10), qty = Number(row.qty) || 0;
    const at = rows.findIndex(item => day(item) > day(row)), index = at < 0 ? rows.length : at;
    const before = index < rows.length ? packagePurchaseSteps(rows, stock, cost, movedSince)[index].beforeCost : Number(cost) || 0;
    const later = rows.slice(index).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    const stockPool = Math.max(0, (Number(stock) || 0) + (Number(used) || 0) - later), neutral = { ...row, unitPrice: before, shipCost: 0 };
    return { nextId: index < rows.length ? rows[index].id : '', record: { ...neutral, total: packagePurchaseTotal(neutral), stockPool, beforeQty: pastPackageBeforeQty(stockPool, qty, before), beforeCost: before } };
  }

  function revisePackagePurchase({ purchases, id, next, stock, cost, movedSince }) {
    const rows = (Array.isArray(purchases) ? purchases : []), index = rows.findIndex(row => row.id === id);
    if (index < 0) throw new Error('Ambalaj alımı bulunamadı.');
    const number = value => Number(value) || 0, same = (a, b) => Math.abs(a - b) <= 0.0002;
    const steps = packagePurchaseSteps(rows, stock, cost, movedSince);
    const target = rows[index], step = steps[index], past = Number.isFinite(target.stockPool);
    const qtyChange = past ? 0 : (next ? number(next.qty) : 0) - number(target.qty);
    const beforeQty = past && next ? pastPackageBeforeQty(target.stockPool, number(next.qty), step.beforeCost) : step.beforeQty;
    const result = { stock: number(stock) + qtyChange, cost: number(cost), kept: true, changes: [], snapshots: [] };
    if (!step.known) return result;
    let oldCost = step.after;
    let newCost = next ? averagePackageCost(beforeQty, step.beforeCost, number(next.qty), packagePurchaseUnitCost(next)) : step.beforeCost;
    if (!(newCost > 0)) return result; // Tek alım silinince dayanak kalmaz; eldeki maliyet durur.
    if (next) result.snapshots.push({ id, beforeQty, beforeCost: step.beforeCost });
    result.changes.push({ date: String(target.date || '').slice(0, 10), from: oldCost, to: newCost });
    for (let i = index + 1; i < rows.length; i++) {
      if (!steps[i].known || !same(steps[i].beforeCost, oldCost)) return result;
      const row = rows[i], beforeQty = Math.max(0, steps[i].beforeQty + qtyChange), beforeCost = newCost;
      oldCost = steps[i].after;
      newCost = averagePackageCost(beforeQty, beforeCost, number(row.qty), packagePurchaseUnitCost(row));
      result.snapshots.push({ id: row.id, beforeQty, beforeCost });
      result.changes.push({ date: String(row.date || '').slice(0, 10), from: oldCost, to: newCost });
    }
    if (same(number(cost), oldCost)) { result.cost = Number(newCost.toFixed(4)); result.kept = false; }
    return result;
  }

  // Ambalajın birim maliyeti düzeltilince kayıtlı kullanımlara işler. unitOf(tarih, eski tutar, adet) yeni
  // birim maliyeti, değişmeyecekse null verir. Satır tutarı ile sipariş toplamı birlikte değişir.
  function repricePackageUse(records, name, unitOf, countOf) {
    const result = { orders: 0, waste: 0, consignments: 0, skipped: 0, difference: 0 };
    const recorded = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
    const fix = order => {
      const lines = Array.isArray(order.lines) ? order.lines : [];
      let difference = 0, skipped = false;
      for (const line of lines) {
        if (line.pkg !== name || line.packageReturnableSnapshot === true || line.packageIsPackagingSnapshot === false || isReturnableContainer(name)) continue;
        const count = recorded(line.pkgCount) ? Number(line.pkgCount) : (countOf ? countOf(line) : 0);
        const old = recorded(line.pkgCostSnapshot) ? Number(line.pkgCostSnapshot) : (lines.length === 1 && recorded(order.pkgCost) ? Number(order.pkgCost) : null);
        if (!(count > 0)) continue;
        if (old === null) { skipped = true; continue; }
        const unit = unitOf(String(order.orderDate || order.deliveryDate || order.createdAt || '').slice(0, 10), old, count);
        if (unit === null || unit === undefined) continue;
        const value = roundMoney(count * unit);
        if (Math.abs(value - old) < 0.005) continue;
        line.pkgCostSnapshot = value;
        difference += value - old;
      }
      if (Math.abs(difference) >= 0.005) order.pkgCost = roundMoney(Math.max(0, (Number(order.pkgCost) || 0) + difference));
      return { difference, skipped };
    };
    for (const order of (records && records.orders) || []) {
      const done = fix(order);
      if (Math.abs(done.difference) >= 0.005) { result.orders += 1; result.difference += done.difference; }
      if (done.skipped) result.skipped += 1;
    }
    for (const item of (records && records.customerReturns) || []) if (item.undo && item.undo.order) fix(item.undo.order);
    for (const log of (records && records.wasteLogs) || []) {
      const count = Number(log.packageCount) || 0;
      if (log.package !== name || !(count > 0) || log.packageReturnableSnapshot === true || !recorded(log.packageCostImpact)) continue;
      const old = Number(log.packageCostImpact), unit = unitOf(String(log.date || '').slice(0, 10), old, count);
      if (unit === null || unit === undefined) continue;
      const value = roundMoney(count * unit);
      if (Math.abs(value - old) < 0.005) continue;
      log.packageCostImpact = value;
      log.costImpact = roundMoney(Math.max(0, (Number(log.costImpact) || 0) + value - old));
      result.waste += 1; result.difference += value - old;
    }
    // Bayideki ürünün ambalajı yalnız satılan bölüm kadar gider yazılır.
    for (const c of (records && records.consignments) || []) {
      const count = Number(c && c.packageCount) || 0, old = Number(c && c.packageUnitCostSnapshot) || 0;
      if (!c || c.package !== name || !(count > 0) || !(old > 0)) continue;
      const unit = unitOf(String(c.date || '').slice(0, 10), roundMoney(count * old), count);
      if (!(unit > 0) || Math.abs(unit - old) * count < 0.005) continue;
      c.packageUnitCostSnapshot = unit;
      const used = Number(c.sentQty) > 0 ? Math.min(count, Math.ceil((Number(c.soldQty) || 0) * count / Number(c.sentQty) - 0.0000001)) : 0;
      result.consignments += 1; result.difference += used * (unit - old);
    }
    result.difference = roundMoney(result.difference);
    return result;
  }

  return Object.freeze({
    averagePackageCost,
    estimateOrderProfit,
    customersToCall,
    packagePurchaseTotal,
    packagePurchaseUnitCost,
    packageBatchRows,
    pastPackagePurchase,
    revisePackagePurchase,
    repricePackageUse,
    DEFAULT_OIL_KG_PER_LITRE,
    OIL_PACKAGE_CAPACITIES,
    FIG_PACKAGE_CAPACITIES,
    knownPackageCapacity,
    getOilPkgCapacity,
    getFigPkgCapacity,
    getStockCategory,
    oilLitresToKg,
    oilKgToLitres,
    getWalnutBagCount,
    getPackageCount,
    hasKnownPackageCapacity,
    usedPackageNames,
    stockAlerts,
    saleDateKey,
    promisedDay,
    deliveryList,
    orderLinePhysicalQty,
    orderLineStockQty,
    getWasteStockQty,
    getOrderListUnitPrice,
    migrateOilOrderLine,
    normalizePayment,
    stockMatches,
    formatNumber,
    formatMoney,
    formatDate,
    parseDecimal,
    toLocalDateKey,
    getISOWeekKey,
    getIstanbulDateTime,
    addISOWeeks,
    getOrderCollected,
    getOrderPayments,
    sumReceipts,
    setOrderCollected,
    customerKey,
    normalizePhone,
    buildCustomerStatement,
    splitOrderForDelivery,
    splitOrderForReturn,
    traceBatch,
    consignmentMoney,
    consignmentSaleRows,
    setConsignmentSold,
    setConsignmentPaid,
    consignmentRecords,
    countsAsSale,
    salesRecords,
    cashRecords,
    summarizeOrderParts,
    calculateSalesFinancials,
    aggregateProductProfitability,
    isReturnableContainer,
    hasRecordedPackageCost,
    aggregateDailySales,
    aggregateSalesByProduct,
    mergeHistoricalOrders,
    applyOrderHeaderSummary,
    applyFifoStockDelta,
    splitStockMovements,
    subtractStockMovements,
    getProcurementBatchCode,
    movePartyRecords,
    partyMergedGroups,
    splitPartyGroup,
    allocateByWeight
  });
});

  // Tedarik kaydının tutarları: nakliye ve hamaliye payı, ağırlık, üretici ödemesi, avans, borç ve stok partisi.

  const cents = value => Number(value.toFixed(2));
  const procurementList = state => state.procurements || [];
  const findProcurement = (state, id) => procurementList(state).find(record => record.id === id);
  const procurementProduct = (state, record) => productCatalogEntry(state, record.productId || record.product, { includeArchived: true });
  const procurementLabel = record => (record.batchCode ? record.batchCode + ' · ' : '') + record.product;

  function procurementTotal(record) {
    return (Number(record.goodsCost) || 0) + (Number(record.shipCost) || 0) + (Number(record.pkgCost) || 0);
  }

  // Hamaliye payı shipCost'un içindedir, handlingCost yalnız bu payın ne kadar olduğunu söyler. Böylece maliyet
  // toplamları ve eski sürümlü cihazlar aynı sonucu verir; nakliyenin kendisi shipCost - handlingCost'tur.
  function handlingOf(record) {
    return Math.min(positive(record && record.handlingCost), positive(record && record.shipCost));
  }

  function freightOf(record) {
    const handling = handlingOf(record), ship = Number(record && record.shipCost) || 0;
    return handling > 0 ? cents(ship - handling) : ship;
  }

  function withFreight(record, freight, handling) {
    const updated = { ...record, shipCost: handling > 0 ? cents(freight + handling) : freight };
    if (handling > 0) updated.handlingCost = handling; else delete updated.handlingCost;
    return updated;
  }

  // ---- Ağırlık ve birim ----

  const isMassUnit = unit => unit === 'kg' || unit === 'g';

  function procurementUnit(state, record) {
    return record.purchaseUnitSnapshot || procurementProduct(state, record)?.purchaseUnit || 'kg';
  }

  // Ağırlık alış ya da stok biriminden bulunur; adetle alınan ürünlerde kullanıcı kg yazar.
  function purchaseWeightKg(definition, qty, manualKg) {
    if (!definition || !(qty > 0)) return 0;
    if (isMassUnit(definition.purchaseUnit)) return HasatProductCatalog.convertQuantityUnit(qty, definition.purchaseUnit, 'kg');
    if (isMassUnit(definition.stockUnit)) return HasatProductCatalog.convertQuantityUnit(HasatProductCatalog.toStockQuantity(definition, qty, 'purchase'), definition.stockUnit, 'kg');
    return positive(manualKg);
  }

  function needsManualWeight(definition) {
    return !!definition && ![definition.purchaseUnit, definition.stockUnit].some(isMassUnit);
  }

  function procurementWeightKg(state, record) {
    return purchaseWeightKg(procurementProduct(state, record), Number(record.qty) || 0, record.shipmentWeightKg);
  }

  // ---- Üretici ödemesi ve avans: avans yalnız sonraki borcu azaltır, stok maliyetine karışmaz ----

  const hasSupplierPayment = record => Object.prototype.hasOwnProperty.call(record, 'supplierPaidAmount');
  const advanceApplicationsOf = record => Array.isArray(record && record.supplierAdvanceApplications) ? record.supplierAdvanceApplications : [];
  const appliedTotal = applications => applications.reduce((sum, app) => sum + positive(app && app.amount), 0);

  function supplierNameKey(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');
  }

  function getSupplierAdvanceApplied(record) {
    return appliedTotal(advanceApplicationsOf(record));
  }

  function getSupplierAdvanceUsed(state, record) {
    const sourceId = String(record && record.id || '');
    if (!sourceId) return 0;
    return procurementList(state).reduce((sum, target) =>
      sum + appliedTotal(advanceApplicationsOf(target).filter(app => String(app && app.sourceProcurementId || '') === sourceId)), 0);
  }

  function getSupplierAdvance(state, record) {
    return Math.max(0, cents((Number(record && record.supplierAdvanceAmount) || 0) - getSupplierAdvanceUsed(state, record)));
  }

  function getSupplierPayable(record) {
    if (!record || !hasSupplierPayment(record)) return 0;
    return Math.max(0, cents((Number(record.goodsCost) || 0) - (Number(record.supplierPaidAmount) || 0) - getSupplierAdvanceApplied(record)));
  }

  // Avans olmayan fazla ödeme: borca, sonraki alımlara, maliyete ve kâra karışmaz; kararı kullanıcı verir.
  function getSupplierExtra(record) {
    return positive(record && record.supplierExtraAmount);
  }

  function getLegacyUnallocatedBalance(record) {
    if (!record || hasSupplierPayment(record)) return 0;
    return Math.max(0, procurementTotal(record) - (Number(record.paidAmount) || 0));
  }

  const advanceSources = (state, supplier) => {
    const key = supplierNameKey(supplier);
    return !key ? [] : procurementList(state).filter(source =>
      source && source.supplierAdvanceConfirmed === true && supplierNameKey(source.supplierAdvanceRecipient || source.supplier) === key);
  };

  function getAvailableSupplierAdvance(state, supplier, excludeProcurementId) {
    return cents(advanceSources(state, supplier).filter(source => String(source.id || '') !== String(excludeProcurementId || ''))
      .reduce((sum, source) => sum + getSupplierAdvance(state, source), 0));
  }

  // Eski avanslar eskiden yeniye, üreticiye kalan borç kadar mahsup edilir.
  function buildSupplierAdvanceApplications(state, supplier, maximumAmount, now) {
    const applications = [], day = source => String(source.procurementDate || source.date || '');
    let remaining = positive(maximumAmount);
    for (const source of advanceSources(state, supplier).sort((a, b) => day(a).localeCompare(day(b)) || String(a.id || '').localeCompare(String(b.id || '')))) {
      if (remaining <= 0.005) break;
      const available = getSupplierAdvance(state, source), amount = cents(Math.min(available, remaining));
      if (available <= 0.005 || amount <= 0) continue;
      applications.push({ sourceProcurementId: String(source.id), sourceBatchCode: source.batchCode || '', supplier: String(supplier || '').trim(), amount, appliedAt: now.toISOString() });
      remaining = cents(remaining - amount);
    }
    return applications;
  }

  // Tek ürün formundaki avans kutusu: kayıtlı alımda eski mahsup korunur, yeni alımda kalan borca göre bulunur.
  function supplierAdvancePreview(state, { supplier, goodsCost, paid, editingId }) {
    const current = editingId ? findProcurement(state, editingId) : null, available = getAvailableSupplierAdvance(state, supplier, editingId);
    const applied = current ? getSupplierAdvanceApplied(current) : Math.min(available, Math.max(0, goodsCost - paid));
    return { existing: !!current, available, applied, remaining: current ? available : Math.max(0, available - applied) };
  }

  // ---- Tedarikin stok partisi ----

  // Kayıt ile parti birbirini doğrulamıyorsa eşleştirme yapılmaz.
  function findProcurementStockBatch(state, record) {
    if (!record || !record.id) return null;
    const stock = state.stock || [], owned = stock.filter(item => item && String(item.procurementId || '') === String(record.id));
    const explicit = record.stockBatchId ? stock.find(item => item && String(item.id) === String(record.stockBatchId)) : null;
    if (owned.length > 1 || (owned.length === 1 && explicit && owned[0].id !== explicit.id) ||
        (owned.length === 0 && explicit && explicit.procurementId && String(explicit.procurementId) !== String(record.id))) return null;
    return owned[0] || explicit || null;
  }

  const stockQtyOf = record => Number(record.stockQtyAdded) || Number(record.qty) || 0;

  // Partisi bulunamayan veya bir kısmı çıkmış alım: maliyeti artık satışlara da işlemiştir.
  function isProcurementUsed(state, record) {
    const batch = findProcurementStockBatch(state, record);
    return !batch || stockQtyOf(record) - (Number(batch.qty) || 0) > 0.000001;
  }

  function batchMovementQty(records, batchId, field) {
    return (Array.isArray(records) ? records : []).reduce((total, record) => total + (Array.isArray(record && record[field]) ? record[field] : [])
      .reduce((sum, movement) => String(movement && movement.stockId || '') === String(batchId) ? sum + positive(movement && movement.qty) : sum, 0), 0);
  }

  // Partiden çıkan miktarın kayıtlarla mutabakatı.
  function procurementOutflow(state, record) {
    const batch = findProcurementStockBatch(state, record), moved = (list, field = 'stockMovements') => batch ? batchMovementQty(list, batch.id, field) : 0;
    const remaining = batch ? positive(batch.qty) : 0, added = positive(stockQtyOf(record)), consumed = Math.max(0, added - remaining);
    const orders = moved(state.orders), waste = moved(state.wasteLogs);
    const consignments = Math.max(0, moved(state.consignments) - moved(state.consignments, 'returnedStockMovements')), recorded = orders + waste + consignments;
    return { batch, added, remaining, consumed, orders, waste, consignments, recorded, gap: Number((consumed - recorded).toFixed(3)) };
  }

    // Durum, veri göçü, kayıt, geri alma ve güvenlik kopyaları.

    const STORAGE_KEY = 'hasatdefter_bulut_v1';
    const DEFAULT_OIL_KG_PER_LITRE = HasatLogic.DEFAULT_OIL_KG_PER_LITRE;
    const DEFAULT_STATE = {
      productCatalog: [],
      stock: [],
      stockAuditIssues: [],
      legacyPackagingBalances: [],
      calc: { raw: 1550, pack: 145, label: 18, shipping: 135, price: 2350 },
      tasks: [],
      taskFilter: 'all',
      pkgCosts: {
        '750 ml Cam Şişe': 48,
        '1L Cam Şişe': 0,
        '1L PET Şişe': 26,
        '3L PET Şişe': 55,
        '3L Teneke': 110,
        '5L PET Şişe': 75,
        '5L Teneke': 145,
        '500g Sızdırmaz Kap': 22,
        '1 kg Sızdırmaz Kap': 34,
        '2 kg Sızdırmaz Kap': 52,
        'Poşet': 8
      },
      pkgStock: {
        '750 ml Cam Şişe': 0,
        '1L Cam Şişe': 0,
        '1L PET Şişe': 0,
        '3L PET Şişe': 0,
        '3L Teneke': 0,
        '5L PET Şişe': 0,
        '5L Teneke': 0,
        '500g Sızdırmaz Kap': 0,
        '1 kg Sızdırmaz Kap': 0,
        '2 kg Sızdırmaz Kap': 0,
        'Poşet': 0
      },
      oilKgPerLiter: DEFAULT_OIL_KG_PER_LITRE,
      listPrices: {
        'Zeytinyağı': 425,
        'ZeytinyağıBulk': 400,
        'Kuru İncir Duble Premium': 890,
        'Kuru İncir A3': 620,
        'Ceviz': 690
      },
      customers: [],
      minStockThreshold: 25,
      pkgAlertThreshold: 25,
      activeWeek: HasatLogic.getISOWeekKey(new Date()),
      weekReceiptPrinted: false,
      weeklyClosings: [],
      consignments: [],
      procurements: [],
      packagingPurchases: [],
      packageStockAdjustments: [],
      operatingExpenses: [],
      wasteLogs: [],
      customerGroups: [],
      reminders: [],
      orderPeriod: 'all',
      orders: [],
      returnableContainerAssets: []
    };

    const PRESETS = {
      oil5: { raw: 1550, pack: 145, label: 18, shipping: 135, price: 2350 },
      oil3: { raw: 930, pack: 95, label: 15, shipping: 115, price: 1490 },
      fig1: { raw: 460, pack: 55, label: 12, shipping: 95, price: 790 },
      walnut1: { raw: 390, pack: 45, label: 12, shipping: 95, price: 690 }
    };

    function normalizeState(parsed) {
      const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      const sourceSchemaVersion = Number(source.schemaVersion) || 0;
      if (sourceSchemaVersion > 12) {
        throw new Error(`Bu yedek ${sourceSchemaVersion}. veri şemasını kullanıyor; bu uygulama yalnızca 12. şemayı destekliyor. Veri geriye dönük dönüştürülmedi.`);
      }
      const base = structuredClone(DEFAULT_STATE);
      const merged = { ...base, ...source };
      for (const key of ['calc', 'pkgCosts', 'pkgStock', 'listPrices']) {
        merged[key] = { ...(base[key] || {}), ...(source[key] && typeof source[key] === 'object' ? source[key] : {}) };
      }
      const arrayKeys = ['stock', 'stockAuditIssues', 'legacyPackagingBalances', 'tasks', 'customers', 'orders', 'weeklyClosings', 'consignments', 'procurements', 'packagingPurchases', 'packageStockAdjustments', 'operatingExpenses', 'wasteLogs', 'customerGroups', 'reminders', 'returnableContainerAssets'];
      for (const key of arrayKeys) {
        merged[key] = Array.isArray(source[key])
          ? source[key].filter(item => item && typeof item === 'object' && !Array.isArray(item))
          : structuredClone(base[key] || []);
      }
      const factor = Number(merged.oilKgPerLiter);
      merged.oilKgPerLiter = Number.isFinite(factor) && factor >= 0.5 && factor <= 1.0 ? factor : DEFAULT_OIL_KG_PER_LITRE;
      merged.productCatalog = HasatProductCatalog.seedCatalog(source.productCatalog, {
        oilKgPerLiter: merged.oilKgPerLiter,
        listPrices: merged.listPrices
      });
      // 4.6: a custom oil package list receives the 1L glass bottle once; removing it later is respected.
      if (source.glassLitrePackageAdded !== true) {
        merged.productCatalog = HasatProductCatalog.ensurePackage(merged.productCatalog, 'prd_oil',
          { id: 'pkg_oil_glass_1l', name: '1L Cam Şişe', capacity: 1, unit: 'L', cost: 0 });
        merged.glassLitrePackageAdded = true;
      }
      // 5.4.2: kendi ambalaj listesi olan incirlere poşet bir kez eklenir; sonradan kaldırılırsa geri gelmez.
      if (source.figBagPackageAdded !== true) {
        for (const id of ['prd_fig_duble', 'prd_fig_a3']) merged.productCatalog = HasatProductCatalog.ensurePackage(merged.productCatalog, id,
          { id: 'pkg_fig_bag', name: 'Poşet', capacity: 5, unit: 'kg', cost: Math.max(0, Number(merged.pkgCosts.Poşet) || 0) });
        merged.figBagPackageAdded = true;
      }
      // Capture stable IDs from the original header and each line before legacy
      // single-line summary normalization can rewrite the historical header label.
      HasatProductCatalog.attachProductIds(merged, merged.productCatalog);
      merged.minStockThreshold = Math.max(0, Number(merged.minStockThreshold) || 0);
      merged.pkgAlertThreshold = Math.max(0, Number(merged.pkgAlertThreshold) || 0);
      // Version 4 standardizes oil quantities as litres in orders, while inventory remains kg.
      merged.orders = merged.orders.map(order => {
        const o = { ...order };
        let lines = Array.isArray(o.lines) && o.lines.length ? o.lines.map(line => ({ ...line })) : [{
          product: o.product, qty: o.qty, qtyUnit: o.qtyUnit, pkg: o.pkg, effectiveQty: o.effectiveQty,
          unitPrice: o.unitPrice, pkgCount: o.pkgCount, listUnitPriceSnapshot: o.listUnitPriceSnapshot,
          discountPct: o.discountPct
        }];
        lines = lines.map(line => {
          const product = line.product || o.product;
          if (product === 'Zeytinyağı') {
            const migratedOilLine = HasatLogic.migrateOilOrderLine(line, o, sourceSchemaVersion, merged.listPrices);
            Object.assign(line, migratedOilLine);
          } else {
            // Adetle satılan özel ürünün birimi her açılışta kg'a çevrilmesin.
            line.qtyUnit = line.saleUnitSnapshot || 'kg';
            line.qty = Math.max(0, Number(line.qty) || 0);
            if (!(Number(line.listUnitPriceSnapshot) > 0)) {
              line.listUnitPriceSnapshot = Number(merged.listPrices[product]) || Number(line.unitPrice) || 0;
            }
          }
          return line;
        });
        o.lines = lines;
        if (lines.length === 1) {
          o.product = lines[0].product || o.product;
          o.qty = lines[0].qty;
          o.qtyUnit = lines[0].qtyUnit || (o.product === 'Zeytinyağı' ? 'L' : 'kg');
          if (lines[0].pkg !== undefined) o.pkg = lines[0].pkg;
          if (lines[0].pkgCount !== undefined) o.pkgCount = lines[0].pkgCount;
        }
        const total = Math.max(0, Number(o.saleTotal) || 0);
        // Schema 9: make historical partial receipts first-class payment data.
        // Old versions stored these amounts in legacyPartialCollectedAmount while
        // displaying the order as unpaid. Move them without changing the collected total.
        const rawCollected = Math.max(0, Number(o.collectedAmount) || 0);
        const legacyCollected = Math.max(0, Number(o.legacyPartialCollectedAmount) || 0);
        if (o.payment === 'Ödendi') {
          o.payment = 'Ödendi';
          o.collectedAmount = total;
        } else {
          const partialCandidate = Math.min(total,
            o.payment === 'Kısmen Ödendi' ? (rawCollected || legacyCollected) : (legacyCollected || rawCollected));
          o.payment = HasatLogic.normalizePayment(
            partialCandidate > 0 ? 'Kısmen Ödendi' : 'Ödenmedi', total, partialCandidate
          );
          o.collectedAmount = o.payment === 'Ödendi' ? total :
            (o.payment === 'Kısmen Ödendi' ? Number(partialCandidate.toFixed(2)) : 0);
        }
        delete o.legacyPartialCollectedAmount;
        if (!['Teslim Edildi', 'Teslim Edilmedi'].includes(o.delivery)) {
          o.delivery = o.delivery === 'Kısmen Teslim' && Number(o.deliveredQty) >= Number(o.qty) ? 'Teslim Edildi' : 'Teslim Edilmedi';
        }
        return o;
      });
      // Schema 5: reconcile package stock for historical consignments once.
      let consignmentPackagingMigration = false;
      for (const consignment of merged.consignments) {
        if (consignment.packageStockDeducted === true) continue;
        const label = String(consignment.package || '');
        const count = Math.max(0, Math.floor(Number(consignment.packageCount) || 0));
        if (label && count > 0) {
          const available = Math.max(0, Number(merged.pkgStock[label]) || 0);
          if (available < count) {
            consignment.packageStockMigrationPending = true;
            continue;
          }
          merged.pkgStock[label] = available - count;
        }
        consignment.packageStockDeducted = true;
        delete consignment.packageStockMigrationPending;
        consignmentPackagingMigration = true;
      }
      let historicalOrderGroupingMigration = false;
      if (sourceSchemaVersion < 6) {
        const beforeCount = merged.orders.length;
        merged.orders = HasatLogic.mergeHistoricalOrders(merged.orders, 3);
        historicalOrderGroupingMigration = merged.orders.length < beforeCount;
      }
      merged.schemaVersion = 6;
      merged.consignmentPackagingMigration = consignmentPackagingMigration;
      merged.historicalOrderGroupingMigration = historicalOrderGroupingMigration;
      // Repair historical procurement-to-FIFO links only when the relationship is unique.
      // A source procurementId is authoritative; contradictory links are left untouched.
      let procurementStockLinkMigration = false;
      for (const record of merged.procurements) {
        if (!record || !record.id) continue;
        const ownerMatches = merged.stock.filter(item =>
          item && String(item.procurementId || '') === String(record.id));
        const explicitMatch = record.stockBatchId
          ? merged.stock.find(item => item && String(item.id) === String(record.stockBatchId))
          : null;
        const conflict = ownerMatches.length > 1 ||
          (ownerMatches.length === 1 && explicitMatch && ownerMatches[0].id !== explicitMatch.id) ||
          (ownerMatches.length === 0 && explicitMatch && explicitMatch.procurementId &&
            String(explicitMatch.procurementId) !== String(record.id));
        if (conflict) continue;
        const batch = ownerMatches[0] || explicitMatch;
        if (!batch) continue;
        if (!record.stockBatchId) {
          record.stockBatchId = batch.id;
          procurementStockLinkMigration = true;
        }
        if (record.stockQtyAdded === undefined || record.stockQtyAdded === null || record.stockQtyAdded === '') {
          record.stockQtyAdded = Math.max(0, Number(record.qty) || 0);
          procurementStockLinkMigration = true;
        }
        if (!batch.procurementId) {
          batch.procurementId = record.id;
          procurementStockLinkMigration = true;
        }
        if (record.product && batch.category !== record.product) batch.category = record.product;
      }
      // A legacy stock aggregate can be linked to a purchase batch only when the
      // relationship is unambiguous (one purchase and one stock row in that group).
      const procurementGroups = new Map();
      for (const record of merged.procurements) {
        const key = getStockCategory(record.product);
        procurementGroups.set(key, (procurementGroups.get(key) || 0) + 1);
      }
      for (const record of merged.procurements) {
        if (record.stockBatchId) continue;
        const key = getStockCategory(record.product);
        if (procurementGroups.get(key) !== 1) continue;
        const rows = merged.stock.filter(item => item.category === key);
        if (rows.length === 1 && rows[0].id) {
          record.stockBatchId = rows[0].id;
          record.stockQtyAdded = Number(record.qty) || 0;
          rows[0].procurementId = record.id;
        }
      }

      // Schema 7: separate fig grades, reverse incorrect A3-to-Premium deductions,
      // remove automatic walnut bags, and preserve unresolved stock/cost exceptions.
      let inventoryClassificationMigration = false;
      if (sourceSchemaVersion < 7) {
        let a3SoldQty = 0;
        const a3OrderIds = [];
        for (const order of merged.orders) {
          const lines = Array.isArray(order.lines) ? order.lines : [];
          const a3Qty = lines.filter(line => line.product === 'Kuru İncir A3')
            .reduce((sum, line) => sum + Math.max(0, Number(line.qty) || 0), 0);
          if (a3Qty > 0) {
            a3SoldQty += a3Qty;
            if (order.id) a3OrderIds.push(order.id);
            let remaining = a3Qty;
            const kept = [];
            for (const movement of (Array.isArray(order.stockMovements) ? order.stockMovements : [])) {
              const isLegacyFigMovement = String(movement.category || '').startsWith('Kuru İncir') &&
                movement.product !== 'Kuru İncir Duble Premium' && movement.product !== 'Kuru İncir A3';
              if (isLegacyFigMovement && remaining > 0) {
                const movedQty = Math.max(0, Number(movement.qty) || 0);
                const restoreQty = Math.min(movedQty, remaining);
                if (restoreQty > 0) {
                  const batch = merged.stock.find(item => item.id === movement.stockId);
                  if (batch) batch.qty = Number(((Number(batch.qty) || 0) + restoreQty).toFixed(3));
                  movement.qty = Number((movedQty - restoreQty).toFixed(3));
                  remaining = Number((remaining - restoreQty).toFixed(3));
                }
              }
              if (Number(movement.qty) > 0.000001) kept.push(movement);
            }
            order.stockMovements = kept;
            order.costExceptions = [...(Array.isArray(order.costExceptions) ? order.costExceptions : []),
              { product: 'Kuru İncir A3', qty: a3Qty,
                reason: 'A3 satışı geçmişte Premium stoktan düşülmüş; A3 için tedarik partisi ve maliyet kaydı bulunmuyor.' }];
          }

          // Walnuts have no packaging choice. Remove legacy automatic bag charges;
          // restore bags to stock only when the order had actually deducted them.
          let removedWalnutPackageCost = 0;
          let restoredWalnutBags = 0;
          for (const line of lines) {
            if (line.product !== 'Ceviz') continue;
            const qty = Math.max(0, Number(line.qty) || 0);
            const bags = HasatLogic.getWalnutBagCount(qty);
            removedWalnutPackageCost += bags * Math.max(0, Number(merged.pkgCosts.Poşet) || 0);
            restoredWalnutBags += bags;
            line.pkg = '';
            line.pkgCount = 0;
          }
          if (removedWalnutPackageCost > 0) {
            order.pkgCost = Math.max(0, Number(((Number(order.pkgCost) || 0) - removedWalnutPackageCost).toFixed(2)));
          }
          if (restoredWalnutBags > 0 && order.delivery === 'Teslim Edildi' && order.stockDeducted === true) {
            merged.pkgStock.Poşet = (Number(merged.pkgStock.Poşet) || 0) + restoredWalnutBags;
          }
          HasatLogic.applyOrderHeaderSummary(order);
        }

        if (a3SoldQty > 0 && !merged.procurements.some(record => record.product === 'Kuru İncir A3') &&
            !merged.stock.some(item => item.category === 'Kuru İncir A3' && Number(item.qty) > 0)) {
          merged.stockAuditIssues.push({
            id: 'audit_a3_stock_shortage_schema7',
            product: 'Kuru İncir A3',
            shortageQty: Number(a3SoldQty.toFixed(3)),
            unit: 'kg',
            orderIds: a3OrderIds,
            reason: 'A3 satışı kaydedilmiş ancak A3 tedariki/stok partisi bulunmuyor. Premium stoktan yapılan eski düşümler geri alındı; A3 maliyeti doğrulanana kadar kâr hesabı kesinleştirilmez.'
          });
        }
        for (const waste of merged.wasteLogs) {
          if (!waste.qtyUnit) waste.qtyUnit = 'kg';
        }
        if (Object.prototype.hasOwnProperty.call(merged.pkgStock, 'Ambalajsız Zeytinyağı') ||
            Object.prototype.hasOwnProperty.call(merged.pkgCosts, 'Ambalajsız Zeytinyağı')) {
          const legacyQty = Number(merged.pkgStock['Ambalajsız Zeytinyağı']) || 0;
          const legacyCost = Number(merged.pkgCosts['Ambalajsız Zeytinyağı']) || 0;
          merged.legacyPackagingBalances.push({ name: 'Ambalajsız Zeytinyağı', quantity: legacyQty,
            unitCost: legacyCost, note: 'Fiziksel ambalaj olmayan eski sanal stok kalemi; kullanılabilir ambalaj stoğundan çıkarıldı.' });
          delete merged.pkgStock['Ambalajsız Zeytinyağı'];
          delete merged.pkgCosts['Ambalajsız Zeytinyağı'];
        }
        inventoryClassificationMigration = true;
      }
      merged.schemaVersion = 7;
      merged.inventoryClassificationMigration = inventoryClassificationMigration;

      // Schema 8: physical returnable containers are tracked as business-owned
      // assets, never as disposable packaging stock or a per-sale packaging cost.
      let returnableContainerMigration = false;
      const hasAssetLedger = Array.isArray(source.returnableContainerAssets) &&
        source.returnableContainerAssets.length > 0;
      if (sourceSchemaVersion < 8 && !hasAssetLedger) {
        const reconstructedAssets = [];
        let assetSequence = 0;
        for (const order of merged.orders) {
          if (order.delivery !== 'Teslim Edildi' || order.stockDeducted !== true) continue;
          for (const line of orderLinesOf(order)) {
            const product = line.product || order.product;
            const packageLabel = String(line.pkg || '');
            if (product !== 'Zeytinyağı' || !HasatLogic.isReturnableContainer(packageLabel)) continue;
            const count = HasatLogic.getPackageCount(product, Number(line.qty) || 0, packageLabel);
            for (let index = 0; index < count; index++) {
              assetSequence += 1;
              const issuedAt = order.deliveryDate || order.orderDate || null;
              const acquiredNote = 'İlk nakliye sırasında işletme adına edinilen tekrar kullanılabilir taşıma bidonu. İlk tedarik/nakliye gideriyle ilişkisi ayrıca doğrulanmalı; bu geçişte ikinci kez maliyet kaydedilmedi.';
              reconstructedAssets.push({
                id: `rc_80l_migrated_${String(assetSequence).padStart(3, '0')}`,
                package: packageLabel,
                capacityL: HasatLogic.getOilPkgCapacity(packageLabel),
                status: 'with_customer',
                acquisitionDate: null,
                acquisitionCost: null,
                acquisitionNote: acquiredNote,
                currentCustomer: order.customer || '',
                currentOrderId: order.id || null,
                issuedAt,
                lastCustomer: order.customer || '',
                lastOrderId: order.id || null,
                returnedAt: null,
                movements: [
                  { type: 'acquired', date: null, note: acquiredNote },
                  { type: 'issued', date: issuedAt, customer: order.customer || '', orderId: order.id || null,
                    note: 'Mevcut teslim edilmiş siparişten geçmiş hareket olarak aktarıldı.' }
                ]
              });
            }
          }
        }
        merged.returnableContainerAssets = reconstructedAssets;
        returnableContainerMigration = true;
      }
      merged.schemaVersion = 9;
      merged.returnableContainerMigration = returnableContainerMigration;

      // Schema 10: assign permanent, compact product-family procurement codes.
      // Both fig grades share one sequence; linked stock rows and order movements
      // receive the same code without changing stock quantities or financial data.
      let procurementBatchCodeMigration = false;
      if (sourceSchemaVersion < 10) {
        const procurementPrefix = product => {
          if (product === 'Zeytinyağı') return 'ZY';
          if (product === 'Kuru İncir Duble Premium' || product === 'Kuru İncir A3') return 'İNC';
          if (product === 'Ceviz') return 'CVZ';
          return String(product || 'URUN').normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '')
            .toUpperCase().slice(0, 8) || 'URUN';
        };
        const counters = Object.create(null);
        const orderedProcurements = [...merged.procurements].sort((a, b) => {
          const aDate = String(a.procurementDate || a.date || '0000-00-00');
          const bDate = String(b.procurementDate || b.date || '0000-00-00');
          return aDate.localeCompare(bDate) || String(a.id || '').localeCompare(String(b.id || ''), 'en');
        });
        const batchCodeByStockId = new Map();
        for (const record of orderedProcurements) {
          const prefix = procurementPrefix(record.product);
          counters[prefix] = (counters[prefix] || 0) + 1;
          const code = prefix + String(counters[prefix]).padStart(2, '0');
          record.batchCode = code;
          const batch = merged.stock.find(item =>
            (record.stockBatchId && item.id === record.stockBatchId) ||
            (record.id && item.procurementId === record.id)
          );
          if (batch) {
            batch.batchCode = code;
            batch.batchName = record.batchName || batch.batchName || record.supplier || 'Üretici';
            batch.name = code + ' · ' + batch.batchName;
            batchCodeByStockId.set(batch.id, code);
          }
        }
        for (const order of merged.orders) {
          for (const movement of (Array.isArray(order.stockMovements) ? order.stockMovements : [])) {
            const code = batchCodeByStockId.get(movement.stockId);
            if (code) movement.batchCode = code;
          }
        }
        procurementBatchCodeMigration = orderedProcurements.length > 0;
      }
      // Schema 12: stable product IDs are linked to historical records without
      // changing their stored names, quantities, unit costs, or financial totals.
      HasatProductCatalog.attachProductIds(merged, merged.productCatalog);
      merged.schemaVersion = 12;
      merged.procurementBatchCodeMigration = procurementBatchCodeMigration;
      merged.procurementStockLinkMigration = procurementStockLinkMigration;
      return merged;
    }

    function loadState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return normalizeState(DEFAULT_STATE);
        const parsed = JSON.parse(raw);
        // Keep a raw snapshot before the schema 12 product-ID migration.
        if (parsed && Number(parsed.schemaVersion || 0) < 12) {
          try {
            const backupKey = `${STORAGE_KEY}_migration_v12`;
            if (!localStorage.getItem(backupKey)) localStorage.setItem(backupKey, raw);
          } catch (backupError) {
            console.warn('Geçiş yedeği oluşturulamadı; mevcut kayıt yine de yükleniyor.', backupError);
          }
        }
        const normalized = normalizeState(parsed);
        if (Number(parsed && parsed.schemaVersion) < 12 || normalized.procurementStockLinkMigration === true) {
          try {
            const backupKey = `${STORAGE_KEY}_migration_v12`;
            if (!localStorage.getItem(backupKey)) localStorage.setItem(backupKey, raw);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
          } catch (migrationSaveError) {
            console.warn('Geçiş verisi kaydedilemedi; ham geçiş yedeği korunuyor.', migrationSaveError);
          }
        }
        return normalized;
      } catch (err) {
        // Keep the damaged payload available for manual recovery rather than overwriting it.
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) writeSafetyBackup('_recovery_', raw);
        } catch (_) {}
        window.__hasatStateRecoveryNeeded = stateUnreadable = true;
        return normalizeState(DEFAULT_STATE);
      }
    }

    // Yerel kayıt okunamadıysa ekrandaki boş durum gerçek kayıt değildir: yedeklenmez, buluta gönderilmez.
    let stateUnreadable = false;
    let committedStateSnapshot = null;
    // Bu sekmenin bildiği son yerel kayıt. Depodaki metin farklıysa başka sekme yazmıştır; üzerine yazılmaz.
    let storedStateText = null;
    // Son kayıttan önceki durum; bildirimdeki "Geri al" yalnız bildirim ekrandayken bunu geri yükler.
    let undoPoint = null;
    let saveTurnOpen = false, saveTurnToast = '', saveFailure = '';

    // Süzgeç gibi görünüm tercihleri iş kaydı değildir: buluta yazım başlatmaz, geri alınmaz.
    function setViewPreference(key, value) {
      adoptStoredState();
      state[key] = value;
      for (const snapshot of [committedStateSnapshot, undoPoint && undoPoint.before]) if (snapshot) snapshot[key] = value;
      persistCommittedLocally();
    }
    function persistCommittedLocally() {
      if (window.__hasatStateRecoveryNeeded || !committedStateSnapshot || storedElsewhere()) return;
      try { writeStoredState(JSON.stringify(committedStateSnapshot)); } catch (error) { console.warn('Yerel kayıt yenilenemedi:', error); }
    }
    function storedElsewhere() {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw !== null && storedStateText !== null && raw !== storedStateText;
    }
    function writeStoredState(text) {
      storeWithRoom(STORAGE_KEY, text);
      storedStateText = text;
    }
    // Aynı tarayıcıda açık ikinci sekmenin kaydını bu sekmeye alır; eski ekran yeni kaydı ezemez.
    function adoptStoredState() {
      if (window.__hasatStateRecoveryNeeded || !storedElsewhere()) return false;
      const raw = localStorage.getItem(STORAGE_KEY);
      try { state = normalizeState(JSON.parse(raw)); } catch (error) { console.error('Diğer sekmenin kaydı okunamadı:', error); return false; }
      storedStateText = raw;
      committedStateSnapshot = structuredClone(state);
      dropUndo();
      renderAfterCloudLoad();
      return true;
    }

    // Güvenlik kopyaları sınırsız birikirse tarayıcı alanı dolar ve bulut eşitlemesi kilitlenir.
    // Her türden yalnızca en yeni birkaç kopya tutulur; yer yoksa en eskiler silinip yeniden denenir.
    const BACKUP_KINDS = { _before_cloud_: 3, _cloud_payload_before_v12_: 2, _before_import_: 3, _recovery_: 3, _conflict_: 3 };
    const BACKUP_LABELS = { _before_cloud_: 'Bulut kaydı alınmadan önce', _cloud_payload_before_v12_: 'Eski biçimli bulut kaydı', _before_import_: 'Yedek yüklenmeden önce', _recovery_: 'Okunamayan kayıt', _conflict_: 'Çakışmada seçilmeyen bulut kaydı' };
    function backupKeys(kind) {
      const prefix = STORAGE_KEY + kind, keys = [];
      for (let i = 0; i < (localStorage.length || 0); i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(prefix)) keys.push(key);
      }
      return keys.sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)));
    }
    function storeWithRoom(key, text) {
      try {
        localStorage.setItem(key, text);
      } catch (error) {
        for (const other of Object.keys(BACKUP_KINDS)) backupKeys(other).slice(0, -1).forEach(item => localStorage.removeItem(item));
        localStorage.setItem(key, text);
      }
    }
    function writeSafetyBackup(kind, text) {
      const existing = backupKeys(kind);
      if (existing.length && localStorage.getItem(existing[existing.length - 1]) === text) return;
      storeWithRoom(`${STORAGE_KEY}${kind}${Date.now()}`, text);
      backupKeys(kind).slice(0, -BACKUP_KINDS[kind]).forEach(item => localStorage.removeItem(item));
    }

    function saveState() {
      if (window.__hasatStateRecoveryNeeded) {
        showToast('Kayıt güvenlik kilidinde. Önce bozuk veriyi kurtarma kopyasından veya geçerli bir yedek dosyasından geri yükleyin; mevcut kayıt üzerine yazılmadı.');
        return false;
      }
      if (storedElsewhere()) return failSave('Bu kayıt az önce başka bir sekmede değişti; işleminiz kaydedilmedi. Ekran yenilendi, işlemi yeniden yapın.', adoptStoredState);
      const before = committedStateSnapshot;
      try {
        writeStoredState(JSON.stringify(state));
      } catch (error) {
        console.error('HasatDefter kayıt hatası:', error);
        const full = /quota/i.test(String(error && error.name) + String(error && error.message)) || (error && error.code === 22);
        return failSave(full ? 'Bu cihazın kayıt alanı doldu; değişiklik kaydedilmedi. Bulut ve Yedek penceresinden yedek indirin, sonra eski güvenlik kopyalarını silin.'
          : 'Değişiklik bu cihaza yazılamadı ve kaydedilmedi. Önceki kayıt korunuyor.', restoreCommittedState);
      }
      committedStateSnapshot = structuredClone(state);
      if (window.hasatCloudSync) window.hasatCloudSync.scheduleSave();
      if (!saveTurnOpen) {
        // Tek işlem birden çok kez kaydedebilir; geri alma hep işlemin başına döner.
        saveTurnOpen = true; saveTurnToast = '';
        undoPoint = { before };
        setTimeout(closeSaveTurn, 0);
      }
      return true;
    }
    // Defterin (HasatLedger) yanıtını uygular: reddin gerekçesini gösterir veya yeni kaydı yazıp ekranı tazeler.
    // Kayıt yazılamazsa önceki kayda döner. saved, yalnız kayıt yazıldıysa ekran tazelenmeden önce çalışır.
    function commitResult(result, saved) {
      if (!result.ok) { if (result.message) showToast(result.message); return false; }
      const previousState = state;
      state = result.state;
      if (!saveState()) { state = previousState; renderRecords(); return false; }
      if (saved) saved();
      renderRecords();
      if (result.message) showToast(result.message);
      return true;
    }
    function closeSaveTurn() {
      saveTurnOpen = false;
      if (undoPoint && !saveTurnToast) showToast('Kaydedildi.', true);
    }
    function failSave(message, recover) {
      showToast(message);
      saveFailure = message;
      setTimeout(() => { recover(); saveFailure = ''; }, 0);
      return false;
    }
    function restoreCommittedState() {
      state = structuredClone(committedStateSnapshot);
      renderAfterCloudLoad();
    }
    function dropUndo() {
      undoPoint = null;
      document.getElementById('undoSaveBtn')?.classList.add('hidden');
    }
    function undoLastSave() {
      const point = undoPoint;
      if (!point || adoptStoredState()) return;
      state = structuredClone(point.before);
      const saved = saveState();
      saveTurnToast = 'geri alındı';
      dropUndo();
      if (!saved) return;
      renderAfterCloudLoad();
      showToast('Son işlem geri alındı.');
    }

    let state = loadState();
    committedStateSnapshot = structuredClone(state);
    storedStateText = localStorage.getItem(STORAGE_KEY);
    let dailyAnalyticsChart = null;

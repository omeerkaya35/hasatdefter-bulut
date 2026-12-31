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
    let dealerDirectSaleMeta = null;
    let dealerSaleNewBuyerId = null, orderMergeOpen = false;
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
    // Analiz Merkezi: bölümler, raporlar, sorular ve denetim açıklamaları.

    /* ---------- Analiz Merkezi ---------- */
    // Renkler renk körlüğü denetiminden geçti: zeytin = satış, altın = kâr/maliyet, kiremit = gecikme.
    const CHART_COLORS={olive:'#55802f',gold:'#cf8f2a',blue:'#2f7fb0',plum:'#8767b5',brick:'#b5533c'};
    let analyticsTrendChart=null,analysisView='ozet',analysisGroup=0;
    const analysisPeriod=()=>document.getElementById('analysisPeriod')?.value||'all';
    const inAnalysisPeriod=orders=>window.HasatAnalytics?window.HasatAnalytics.filterPeriod(orders,analysisPeriod()):orders;
    const compactMoney=value=>{const n=Math.abs(value),short=v=>v.toLocaleString('tr-TR',{maximumFractionDigits:1});return n>=1e6?'₺'+short(value/1e6)+' mn':n>=1000?'₺'+short(value/1000)+' bin':'₺'+short(value);};
    function applyChartTheme(){
      if(typeof Chart==='undefined')return false;
      const d=Chart.defaults;
      Object.assign(d.font,{family:"'Inter', system-ui, sans-serif",size:12});
      d.color='#5b6750';d.borderColor='rgba(75,92,68,.10)';d.animation.duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:450;
      Object.assign(d.plugins.legend.labels,{usePointStyle:true,pointStyle:'rectRounded',boxWidth:9,boxHeight:9,padding:16,color:'#3c4a32'});
      Object.assign(d.plugins.tooltip,{backgroundColor:'#24361a',titleColor:'#fff',bodyColor:'#edf3e9',padding:12,cornerRadius:10,usePointStyle:true,boxPadding:5});
      return true;
    }
    const chartScales=money=>({
      x:{grid:{display:false},border:{color:'#d5dcc8'},ticks:{maxRotation:0,autoSkip:true,autoSkipPadding:14}},
      y:{beginAtZero:true,border:{display:false},grid:{color:'rgba(75,92,68,.09)',drawTicks:false},ticks:{padding:8,maxTicksLimit:6,precision:0,callback:v=>money?compactMoney(v):v}}
    });
    const simpleTable=(heads,rows)=>'<table class="w-full text-sm"><thead><tr>'+heads.map((h,i)=>'<th class="py-2 '+(i?'text-right':'text-left')+'">'+escapeHtml(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((c,i)=>'<td class="py-2 '+(i?'text-right':'')+'">'+escapeHtml(String(c))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
    // Sıralı çubuk: ad ve tutar her zaman yazıyla da okunur, etiket kesilmez.
    function rankedBars(rows,empty){
      if(!rows.length)return '<p class="an-none">'+escapeHtml(empty)+'</p>';
      const max=Math.max(...rows.map(r=>r.value),0.01);
      return '<ul class="an-bars">'+rows.map(r=>{
        const tag=r.attr?'button type="button" '+r.attr:'div';
        return '<li><'+tag+' class="an-bar-row"><span class="an-bar-name">'+escapeHtml(r.name)+'</span><span class="an-bar-value">'+escapeHtml(r.text)+'</span><span class="an-track"><i style="width:'+Math.max(r.value>0?1.5:0,r.value/max*100).toFixed(1)+'%"></i></span><span class="an-bar-note">'+escapeHtml(r.note||'')+'</span></'+(r.attr?'button':'div')+'></li>';
      }).join('')+'</ul>';
    }
    const factLines=text=>String(text||'').split('\n').filter(line=>line.trim()).map(line=>{const i=line.indexOf(': ');return i>0&&i<70?'<div class="an-line"><span>'+escapeHtml(line.slice(0,i))+'</span><strong>'+escapeHtml(line.slice(i+2))+'</strong></div>':'<p>'+escapeHtml(line)+'</p>';}).join('');

    function setAnalysisView(view){
      analysisView=view;
      document.querySelectorAll('[data-analysis-view]').forEach(node=>node.classList.toggle('av-off',node.dataset.analysisView!==view));
      document.querySelectorAll('.an-tabs [data-analysis-tab]').forEach(node=>node.setAttribute('aria-pressed',String(node.dataset.analysisTab===view)));
      document.querySelector('.an-tabs [aria-pressed="true"]')?.scrollIntoView?.({block:'nearest',inline:'center'});
      renderAnalyticsCenter();
    }
    // Yalnızca açık bölüm çizilir; kapalı bölümler sayfayı yavaşlatmaz.
    function renderAnalyticsCenter(){
      if(!document.getElementById('analyticsKpis')||!window.HasatAnalytics)return;
      const d=window.HasatAnalytics.compute(state,{period:analysisPeriod()});
      const views={ozet:renderAnalysisOverview,satis:renderAnalysisSales,urun:renderAnalysisProducts,musteri:renderCustomerAnalytics,soru:renderAnalysisQuestions,rapor:renderAnalysisReport};
      (views[analysisView]||renderAnalysisOverview)(d);
    }
    function deltaHtml(now,before,label,neutral){
      if(before===null||before===undefined||now===null||!label)return '';
      if(!(before>0))return '<span class="an-delta">'+(before===0?'Önceki dönemde kayıt yok':'Önceki dönem: '+fmtTRY(before))+'</span>';
      const pct=(now-before)/before*100,flat=Math.abs(pct)<0.05,up=pct>0;
      return '<span class="an-delta '+(flat||neutral?'':up?'is-up':'is-down')+'"><b>'+(flat?'→ değişmedi':(up?'▲ ':'▼ ')+fmtPct(Math.abs(pct),1))+'</b> '+escapeHtml(label)+'</span>';
    }
    function renderAnalysisOverview(d){
      const period=analysisPeriod(),cmp=window.HasatAnalytics.comparison(state,{period}),openCount=d.selected.filter(o=>(Number(o.saleTotal)||0)-getOrderCollected(o)>0.01).length;
      const collected=period==='all'?d.collected:cmp.cash.total;
      const main=[
        ['revenue','Ciro',fmtTRY(d.revenue),deltaHtml(d.revenue,cmp.revenue,cmp.label)||d.selected.length+' teslimat'],
        ['grossProfit','Brüt kâr',d.grossProfit===null?'Maliyet eksik':fmtTRY(d.grossProfit),d.grossProfit===null?d.incomplete+' siparişin maliyeti tamamlanmalı':deltaHtml(d.grossProfit,cmp.grossProfit,cmp.label)||(d.grossMargin!==null?fmtPct(d.grossMargin,1)+' marj':'')],
        ['collected','Tahsilat',fmtTRY(collected),deltaHtml(collected,cmp.collected,cmp.label)||(d.revenue>0?'Cironun '+fmtPct(d.collectionRate,1)+' kadarı':'')],
        ['receivable','Açık alacak',fmtTRY(d.receivable),openCount?openCount+' siparişte ödeme bekleniyor':'Bekleyen ödeme yok']
      ];
      const side=[['stockValue','Ürün stoku',d.stockValue],['packageValue','Ambalaj stoku',d.packageValue],['supplierDebt','Tedarikçi borcu',d.supplierDebt],['expenseTotal','İşletme gideri',d.expenseTotal]];
      document.getElementById('analyticsKpis').innerHTML=main.map(x=>'<button type="button" data-analytics-kpi="'+x[0]+'" class="card an-kpi"><span class="an-kpi-label">'+x[1]+'</span><strong'+(x[2]==='Maliyet eksik'?' class="is-missing"':'')+'>'+x[2]+'</strong><span class="an-kpi-note">'+x[3]+'</span></button>').join('')+
        '<div class="card an-kpi-strip">'+side.map(x=>'<button type="button" data-analytics-kpi="'+x[0]+'"><span class="an-kpi-label">'+x[1]+'</span><strong>'+fmtTRY(x[2])+'</strong></button>').join('')+'</div>';
      const jobs=window.HasatAnalytics.priorities(state,{targetMargin:targetMargin()});
      document.getElementById('analyticsPriorities').innerHTML=jobs.slice(0,5).map(x=>'<li><button type="button" data-analysis-goto="'+escapeHtml(x.tab)+'"><span><strong>'+escapeHtml(x.title)+'</strong><small>'+escapeHtml(x.detail)+'</small></span><span class="an-go" aria-hidden="true">›</span></button></li>').join('')||'<li class="an-none">Şu anda acil görünen bir konu yok.</li>';
      const products=Object.values(d.productMap).sort((a,b)=>b.revenue-a.revenue),share=v=>d.revenue>0?fmtPct(v/d.revenue*100,1):'';
      document.getElementById('analyticsProductRows').innerHTML=rankedBars(products.slice(0,6).map(x=>({name:x.product,value:x.revenue,text:fmtTRY(x.revenue),note:share(x.revenue)+' · '+(x.unitMismatch?'farklı birimler':fmtNum(x.quantity)+' '+x.unit)})),'Bu dönemde teslim edilmiş satış yok.');
      const customers=Object.values(d.customers).sort((a,b)=>b.revenue-a.revenue);
      document.getElementById('analyticsCustomerRows').innerHTML=rankedBars(customers.slice(0,6).map(x=>({name:x.customer,value:x.revenue,text:fmtTRY(x.revenue),note:share(x.revenue)+' · '+x.orders+' teslimat'+(x.receivable>0?' · '+fmtTRY(x.receivable)+' açık':''),attr:'data-analytics-customer="'+escapeHtml(x.customer)+'"'})),'Bu dönemde teslim edilmiş satış yok.');
      renderAnalysisTrend(d,period);
    }
    function renderAnalysisTrend(d,period){
      const step=document.getElementById('analyticsTrendGranularity')?.value||'month',today=HasatLogic.toLocalDateKey(new Date()),range=window.HasatAnalytics.periodRange(period);
      const rows=window.HasatAnalytics.aggregateTrend(d.selected,step,{limit:step==='day'?31:step==='week'?14:12,fill:true,until:today,from:range?range.start:undefined}).map(bucket=>{
        const nets=bucket.orders.map(o=>computeOrderNetProfit(o).net);
        return {...bucket,profit:nets.includes(null)?null:nets.reduce((s,v)=>s+v,0)};
      });
      const missing=rows.filter(r=>r.profit===null).length,cell=v=>v===null?'Maliyet eksik':fmtTRY(v);
      document.getElementById('analyticsTrendNote').textContent=missing?missing+' dönemde maliyet eksik olduğu için kâr çubuğu yok.':'Ayrıntı için çubuğa dokunun';
      document.getElementById('analyticsTrendTable').innerHTML=simpleTable(['Dönem','Satış','Ciro','Satış kârı'],rows.map(r=>[r.label,r.orderCount,fmtTRY(r.revenue),cell(r.profit)]));
      document.getElementById('analyticsTrendEmpty').classList.toggle('hidden',rows.length>0);
      const canvas=document.getElementById('analyticsTrendChart');
      if(analyticsTrendChart){analyticsTrendChart.destroy();analyticsTrendChart=null;}
      if(!canvas||!rows.length||!applyChartTheme())return;
      const bar=(label,data,color)=>({label,data,backgroundColor:color,hoverBackgroundColor:color,borderRadius:4,borderSkipped:'start',maxBarThickness:26,categoryPercentage:.66,barPercentage:.88});
      analyticsTrendChart=new Chart(canvas,{type:'bar',data:{labels:rows.map(r=>r.label),datasets:[bar('Ciro',rows.map(r=>r.revenue),CHART_COLORS.olive),bar('Sipariş kârı',rows.map(r=>r.profit),CHART_COLORS.gold)]},
        options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},scales:chartScales(true),
          plugins:{legend:{position:'top',align:'start'},tooltip:{callbacks:{label:c=>' '+c.dataset.label+': '+cell(c.raw)}}},
          onClick:(event,elements)=>{
            const row=elements.length&&rows[elements[0].index];if(!row)return;
            openDashboardDetail(row.label,['Satış: '+saleCountText(row.orders),'Ciro: '+fmtTRY(row.revenue),'Sipariş kârı: '+cell(row.profit),...row.orders.map(o=>(HasatLogic.saleDateKey(o)||'Tarih yok')+' · '+(o.customer||'Müşteri belirtilmemiş')+' · '+fmtTRY(o.saleTotal))]);
          }}});
    }
    function renderAnalysisSales(d){
      const costs=[['Ürün maliyeti',d.productCost],['Ambalaj',d.packagingCost],['Satış kargosu',d.shippingCost]],late=[['İşletme giderleri',d.expenseTotal],['Fire, hediye, numune',d.wasteCost]];
      let left=d.revenue;const width=v=>d.revenue>0?Math.min(100,Math.max(0,v/d.revenue*100)):0;
      const total=(name,value,missing)=>'<div class="an-step is-total"><span>'+name+'</span><strong class="'+(value<0?'is-negative':'')+'">'+(value===null?missing:fmtTRY(value))+'</strong><span class="an-track"><i style="width:'+width(value||0).toFixed(1)+'%"></i></span></div>';
      const cost=([name,value])=>{left-=value;return '<div class="an-step"><span>'+name+'</span><strong>'+(value>0?'−'+fmtTRY(value):fmtTRY(0))+'</strong><span class="an-track"><i class="is-cost" style="margin-left:'+width(left).toFixed(1)+'%;width:'+Math.min(width(value),100-width(left)).toFixed(1)+'%"></i></span></div>';};
      document.getElementById('analyticsStatement').innerHTML=total('Ciro',d.revenue)+costs.map(cost).join('')+total('Brüt kâr',d.grossProfit,'Maliyet eksik')+late.map(cost).join('')+total('Net kâr',d.netProfit,d.periodWasteIncomplete?'Tarihsiz fire kaydı var':'Maliyet eksik')+
        (d.netMargin!==null?'<p class="an-note">Net marj '+fmtPct(d.netMargin,1)+'. Her 100 liralık satıştan '+fmtTRY(d.netMargin)+' kalıyor.</p>':d.incomplete?'<p class="an-note">'+d.incomplete+' siparişte ürün veya ambalaj maliyeti eksik; tamamlanınca kâr gösterilir.</p>':'');
      const today=HasatLogic.toLocalDateKey(new Date()),open=d.selected.map(o=>({o,left:Math.max(0,(Number(o.saleTotal)||0)-getOrderCollected(o))})).filter(x=>x.left>0.01),isLate=x=>/^\d{4}-\d{2}-\d{2}$/.test(x.o.dueDate||'')&&x.o.dueDate<today,sum=rows=>rows.reduce((s,x)=>s+x.left,0);
      const parts=[['Tahsil edildi',d.collected,'is-paid',''],['Bekliyor',sum(open.filter(x=>!isLate(x))),'is-open',open.filter(x=>!isLate(x)).length+' sipariş'],['Vadesi geçti',sum(open.filter(isLate)),'is-late',open.filter(isLate).length+' sipariş']];
      document.getElementById('analyticsPaymentStatus').innerHTML=d.revenue>0?'<p class="an-hero">'+fmtPct(d.collectionRate,1)+'<small>tahsil edildi</small></p><div class="an-split">'+parts.filter(p=>p[1]>0).map(p=>'<i class="'+p[2]+'" style="flex-grow:'+(p[1]/d.revenue*100).toFixed(2)+'"></i>').join('')+'</div><div class="an-lines">'+parts.map(p=>'<div class="an-line"><span><i class="an-key '+p[2]+'"></i>'+p[0]+(p[3]&&p[1]>0?' <small>'+p[3]+'</small>':'')+'</span><strong>'+fmtTRY(p[1])+'</strong></div>').join('')+'</div>'+(d.advanceCollected>0?'<p class="an-note">Teslim bekleyen siparişler için ayrıca '+fmtTRY(d.advanceCollected)+' ön ödeme alındı.</p>':''):'<p class="an-none">Bu dönemde teslim edilmiş satış yok.</p>';
      renderDailySalesAnalytics();
    }
    // Satış olmayan günler de çizilir; ödeme, sipariş gününe değil alındığı güne yazılır.
    function dailyAnalyticsRows(){
      const range=window.HasatAnalytics?.periodRange(analysisPeriod())||null,today=HasatLogic.toLocalDateKey(new Date()),inside=k=>!range||(k>=range.start&&k<=range.end);
      const days=new Map(HasatLogic.aggregateDailySales(salesOrders()).filter(r=>inside(r.date)).map(r=>[r.date,{...r,collected:0}]));
      const blank=date=>({date,revenue:0,salesCost:0,salesProfit:0,orderCount:0,collected:0,receivable:0,incompleteCostOrders:0});
      const orderDay=o=>String(o.orderDate||o.deliveryDate||o.date||o.createdAt||'').slice(0,10);
      for(const order of HasatLogic.cashRecords(state))for(const pay of HasatLogic.getOrderPayments(order)){
        const key=/^\d{4}-\d{2}-\d{2}/.test(pay.date||'')?pay.date.slice(0,10):orderDay(order);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(key)||!inside(key))continue;
        if(!days.has(key))days.set(key,blank(key));
        days.get(key).collected+=Number(pay.amount)||0;
      }
      const keys=[...days.keys()].sort();if(!keys.length)return [];
      const out=[],end=keys.at(-1)>today?keys.at(-1):today,cursor=new Date((range?range.start:keys[0])+'T12:00:00');
      for(let key=HasatLogic.toLocalDateKey(cursor);key<=end;cursor.setDate(cursor.getDate()+1),key=HasatLogic.toLocalDateKey(cursor))out.push(days.get(key)||blank(key));
      return out;
    }
    function renderDailySalesAnalytics(){
      const canvas=document.getElementById('dailySalesChart');if(!canvas||analysisView!=='satis')return;
      const metric=document.getElementById('dailyMetricSelect')?.value||'revenue',type=document.getElementById('dailyChartType')?.value||'bar';
      const configs={revenue:['Ciro','revenue',true,CHART_COLORS.olive],profit:['Satış kârı','salesProfit',true,CHART_COLORS.gold],cost:['Satış maliyeti','salesCost',true,CHART_COLORS.plum],orders:['Sipariş sayısı','orderCount',false,CHART_COLORS.olive],collected:['Alınan ödeme','collected',true,CHART_COLORS.blue],receivable:['Oluşan alacak','receivable',true,CHART_COLORS.brick]};
      const [label,key,isMoney,color]=configs[metric]||configs.revenue,rows=dailyAnalyticsRows(),show=v=>v===null?'Maliyet eksik':isMoney?fmtTRY(v):String(v);
      const active=rows.filter(r=>r[key]===null||r[key]!==0),missing=rows.filter(r=>r.salesProfit===null).length;
      document.getElementById('dailyAnalyticsNote').textContent=metric==='profit'&&missing?missing+' günde maliyet eksik olduğu için kâr çizilmedi.':active.length+' günde hareket var. Ayrıntı için grafiğe dokunun.';
      document.getElementById('dailySalesTable').innerHTML=simpleTable(['Tarih',label],active.slice().reverse().map(r=>[fmtDate(r.date),show(r[key])]));
      document.getElementById('dailySalesEmpty').classList.toggle('hidden',active.length>0);
      if(dailyAnalyticsChart){dailyAnalyticsChart.destroy();dailyAnalyticsChart=null;}
      if(!active.length||!applyChartTheme())return;
      dailyAnalyticsChart=new Chart(canvas,{type,data:{labels:rows.map(r=>r.date.slice(8,10)+'.'+r.date.slice(5,7)),datasets:[{label,data:rows.map(r=>r[key]),backgroundColor:type==='line'?color+'1f':color,borderColor:color,borderWidth:type==='line'?2:0,borderRadius:type==='bar'?4:0,maxBarThickness:22,fill:type==='line',tension:0,pointRadius:rows.length>45?0:3,pointHoverRadius:6,spanGaps:false}]},
        options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},scales:chartScales(isMoney),plugins:{legend:{display:false},tooltip:{callbacks:{title:items=>fmtDate(rows[items[0].dataIndex].date),label:c=>' '+label+': '+show(c.raw)}}},
          onClick:(event,elements)=>{
            const row=elements.length&&rows[elements[0].index];if(!row)return;
            const orders=salesOrders().filter(o=>HasatLogic.saleDateKey(o)===row.date);
            openDashboardDetail(row.date+' · '+label,[label+': '+show(row[key]),'Satış: '+saleCountText(orders),...orders.map(o=>(o.customer||'Müşteri belirtilmemiş')+' · '+fmtTRY(o.saleTotal))]);
          }}});
    }
    function renderAnalysisProducts(){
      renderAnalyticsSummary();
      document.getElementById('analyticsStockRows').innerHTML=rankedBars(window.HasatAnalytics.stockByProduct(state).map(x=>({name:x.product,value:x.value,text:fmtTRY(x.value),note:fmtNum(x.qty)+' '+x.unit+' · '+x.batches+' parti'+(x.days===null?'':' · yaklaşık '+x.days+' gün yeter')})),'Stokta ürün yok.');
      renderAiAdvisor();
    }
    const targetMargin=()=>Math.max(5,Math.min(70,parseFloat(document.getElementById('aiTargetMargin')?.value)||25));
    function renderAiAdvisor(){
      const box=document.getElementById('aiPricingBox');if(!box||!window.HasatAnalytics)return;
      const rows=window.HasatAnalytics.pricing(state,{targetMargin:targetMargin()});
      box.innerHTML=rows.length?'<div class="overflow-x-auto">'+simpleTable(['Ürün','Maliyet','Bugünkü fiyat','Marj','Hedef fiyat'],rows.map(x=>[x.product+' ('+x.unit+')',fmtTRY(x.cost)+(x.packageKnown?'':'*'),x.price>0?fmtTRY(x.price):'—',x.margin===null?'—':fmtPct(x.margin,1),fmtTRY(x.target)]))+'</div><p class="an-note">İşletme giderleri maliyete dahil değildir.'+(rows.some(x=>!x.packageKnown)?' * Henüz satışı olmadığı için ambalaj ve kargo eklenemedi.':'')+'</p>':'<p class="an-none">Stokta maliyeti bilinen ürün yok.</p>';
    }
    function renderAnalysisReport(d){
      const a=d.audit,health={risk:'Önemli kayıt tutarsızlıkları var',attention:'Bakılması gereken kayıtlar var',good:'Kayıtlarda sorun görünmüyor'};
      document.getElementById('analyticsHealthBanner').className='an-health is-'+a.health;
      document.getElementById('analyticsHealthTitle').textContent=health[a.health]||health.good;
      document.getElementById('analyticsHealthText').textContent=a.checkedOrders+' sipariş, '+d.procurements.length+' tedarik ve '+d.stock.length+' stok kaydı kontrol edildi.';
      document.getElementById('analyticsHealthCounts').innerHTML=[['high','kritik'],['medium','uyarı']].filter(x=>a.counts[x[0]]).map(x=>'<button type="button" data-analytics-audit-severity="'+x[0]+'">'+a.counts[x[0]]+' '+x[1]+'</button>').join('');
      document.getElementById('analyticsAuditBadge').textContent=a.issues.length+' bulgu';
      document.getElementById('analyticsAuditRows').innerHTML=(a.issues.length?'<ul class="an-todo">'+a.issues.slice(0,6).map((x,i)=>'<li><button type="button" data-analytics-audit-index="'+i+'"><span><small class="'+(x.severity==='high'?'is-high':'is-medium')+'">'+(x.severity==='high'?'Kritik':'Uyarı')+'</small><strong>'+escapeHtml(plainAuditText(x.message))+'</strong></span><span class="an-go" aria-hidden="true">›</span></button></li>').join('')+'</ul>':'')+(a.issues.length>6?'<button type="button" class="an-link" data-analytics-audit-all>Tüm '+a.issues.length+' bulguyu gör</button>':'');
      renderReport();renderAiSourceReport();
    }
    // Raporlar: satırlar HasatAnalytics.report'tan gelir; ekran, PDF ve Excel aynı veriyi gösterir.
    const REPORT_SCREEN_ROWS=40;
    const reportCell=(value,kind)=>value===null||value===undefined||value===''?(kind==='text'?'':'—'):kind==='money'?fmtTRY(value):kind==='qty'?fmtNum(value,3):kind==='int'?fmtNum(value,0):kind==='date'?fmtDate(value):String(value);
    const reportNumeric=kind=>['money','qty','int'].includes(kind);
    function currentReport(){
      const value=id=>document.getElementById(id)?.value||'',from=value('reportFrom'),to=value('reportTo');
      if(!window.HasatAnalytics||(from&&to&&from>to))return null;
      return window.HasatAnalytics.report(state,{type:value('reportType')||'ozet',from,to});
    }
    function reportTables(report,limit){
      const row=(cells,columns,tag)=>'<tr>'+cells.map((c,i)=>'<'+tag+(reportNumeric(columns[i].kind)?' class="is-num"':'')+'>'+escapeHtml(reportCell(c,columns[i].kind))+'</'+tag+'>').join('')+'</tr>';
      return report.sections.map(s=>'<section class="rp-section"><h4>'+escapeHtml(s.heading)+'</h4>'+(!s.rows.length?'<p class="an-none">Kayıt yok.</p>':
        '<div class="overflow-x-auto"><table class="rp-table"><thead><tr>'+s.columns.map(c=>'<th'+(reportNumeric(c.kind)?' class="is-num"':'')+'>'+escapeHtml(c.label)+'</th>').join('')+'</tr></thead><tbody>'+s.rows.slice(0,limit).map(r=>row(r,s.columns,'td')).join('')+
        (s.total?row(s.total.map((c,i)=>c===null?'':c),s.columns.map((c,i)=>!s.total[i]&&s.total[i]!==0&&i<s.total.length-1?{kind:'text'}:c),'td').replace('<tr>','<tr class="rp-total">'):'')+'</tbody></table></div>'+
        (s.rows.length>limit?'<p class="an-note">İlk '+limit+' satır gösteriliyor. '+fmtNum(s.rows.length,0)+' satırın tamamı PDF ve Excel’de yer alır.</p>':''))+'</section>').join('');
    }
    const reportTotals=report=>report.totals.map(([label,value,kind])=>[label,value===null?'Hesaplanamadı':reportCell(value,kind)]);
    // Muhasebeciye aylık dosya: son 12 ay listelenir, geçen ay seçili gelir.
    const monthRange=key=>{const [y,m]=key.split('-').map(Number);return {start:key+'-01',end:HasatLogic.toLocalDateKey(new Date(y,m,0))};};
    function fillAccountantMonths(){
      const select=document.getElementById('accountantMonth'),current=HasatLogic.toLocalDateKey(new Date()).slice(0,7);
      if(select.dataset.current===current)return;
      const [y,m]=current.split('-').map(Number),months=Array.from({length:12},(_,i)=>HasatLogic.toLocalDateKey(new Date(y,m-1-i,1)).slice(0,7));
      const name=key=>new Date(Number(key.slice(0,4)),Number(key.slice(5))-1,1).toLocaleDateString('tr-TR',{month:'long',year:'numeric'});
      select.innerHTML=months.map((key,i)=>'<option value="'+key+'">'+name(key)+(i?'':' (sürüyor)')+'</option>').join('');
      select.value=months[1];select.dataset.current=current;
    }
    function downloadReportWorkbook(report,name){
      if(!report.sections.some(s=>s.rows.length)){showToast('Bu dönemde kayıt yok, dosya indirilmedi.');return;}
      downloadBlob('hasatdefter-muhasebe-'+name+'.xlsx',new Blob([window.HasatAnalytics.reportWorkbook(report)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      showToast('Muhasebe dosyası indirildi.');
    }
    function renderReport(){
      const host=document.getElementById('reportBody');if(!host||analysisView!=='rapor')return;
      fillAccountantMonths();
      const report=currentReport();
      document.getElementById('reportPeriod').textContent=report?report.period:'';
      if(!report){host.innerHTML='<p class="an-note is-warn">Başlangıç tarihi bitişten sonra olamaz.</p>';return;}
      host.innerHTML='<div class="rp-totals">'+reportTotals(report).map(([label,value])=>'<div><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join('')+'</div>'+
        report.notes.map(n=>'<p class="an-note is-warn">'+escapeHtml(n)+'</p>').join('')+report.info.map(n=>'<p class="an-note">'+escapeHtml(n)+'</p>').join('')+reportTables(report,REPORT_SCREEN_ROWS);
    }
    function reportForOutput(){
      const report=currentReport();if(!report)showToast('Başlangıç tarihi bitişten sonra olamaz.');
      return report;
    }
    function setReportRange(range){
      document.getElementById('reportFrom').value=range?range.start:'';document.getElementById('reportTo').value=range?range.end:'';
      renderReport();
    }
    function bindReportControls(){
      ['reportType','reportFrom','reportTo'].forEach(id=>document.getElementById(id).addEventListener('change',renderReport));
      document.getElementById('reportLastMonth').addEventListener('click',()=>{const now=new Date(),key=HasatLogic.toLocalDateKey;setReportRange({start:key(new Date(now.getFullYear(),now.getMonth()-1,1)),end:key(new Date(now.getFullYear(),now.getMonth(),0))});});
      document.getElementById('accountantExcelBtn').addEventListener('click',()=>{const key=document.getElementById('accountantMonth').value,range=monthRange(key);downloadReportWorkbook(window.HasatAnalytics.report(state,{type:'muhasebe',from:range.start,to:range.end}),key);});
      document.getElementById('accountantViewBtn').addEventListener('click',()=>{document.getElementById('reportType').value='muhasebe';setReportRange(monthRange(document.getElementById('accountantMonth').value));document.getElementById('reportBody').closest('.card')?.scrollIntoView({behavior:'smooth',block:'start'});});
      document.getElementById('reportPrintBtn').addEventListener('click',()=>{const report=reportForOutput();if(report)printDocument(report.title,'',()=>'<div class="print-report">'+printTotals(reportTotals(report))+[...report.notes,...report.info].map(n=>'<p>'+escapeHtml(n)+'</p>').join('')+reportTables(report,Infinity)+'</div>',[],'Dönem: '+report.period);});
      document.getElementById('reportCsvBtn').addEventListener('click',()=>{
        const report=reportForOutput();if(!report)return;
        if(report.type==='muhasebe'){downloadReportWorkbook(report,[document.getElementById('reportFrom').value,document.getElementById('reportTo').value].filter(Boolean).join('_')||'tum-kayitlar');return;}
        const decimal=(v,digits)=>String(Number((Number(v)||0).toFixed(digits))).replace('.',','),cell=(v,kind)=>v===null||v===undefined||v===''?'':reportNumeric(kind)?decimal(v,kind==='money'?2:3):kind==='date'?fmtDate(v):v;
        const rows=[['HasatDefter · '+report.title],['Dönem',report.period],...report.totals.map(([label,v,kind])=>[label,v===null?'Hesaplanamadı':cell(v,kind)]),...report.notes.map(n=>['Not',n])];
        report.sections.forEach(s=>rows.push([],[s.heading],s.columns.map(c=>c.label),...[...s.rows,...(s.total?[s.total]:[])].map(r=>r.map((v,i)=>cell(v,s.columns[i].kind)))));
        downloadCsv('hasatdefter-'+report.type+'-raporu-'+HasatLogic.toLocalDateKey(new Date())+'.csv',rows);
        showToast('Rapor Excel dosyası olarak indirildi.');
      });
      document.getElementById('reportCopyBtn').addEventListener('click',()=>{const report=reportForOutput();if(report)copyText(['HasatDefter · '+report.title,'Dönem: '+report.period,...reportTotals(report).map(x=>x.join(': ')),...report.notes,...report.info].join('\n'),'Rapor özeti kopyalandı.');});
    }

    const ANALYTICS_FAVORITES=['Şu anda işletmemde en acil çözmem gereken üç konu nedir?','Geçen aya göre satış cirom ne kadar değişti?','Ürün bazında brüt kârım ne kadar?','Hangi müşterilerin ödenmemiş borcu var?','Stoklarım mevcut satış hızımla kaç gün yeter?'];
    const questionButton=(q,cls)=>'<button type="button" data-analysis-question="'+escapeHtml(q)+'" class="'+cls+'" aria-expanded="false">'+escapeHtml(q)+'</button>';
    function renderAnalysisQuestions(){
      const host=document.getElementById('analysisQuestionGroups');if(!host)return;
      // Liste hesap motorundan gelir: hesabı olmayan soru ekrana çıkmaz.
      const groups=window.HasatAnalytics?.questionGroups?.()||[],term=(document.getElementById('analysisQuestionSearch')?.value||'').trim().toLocaleLowerCase('tr');
      const found=term?groups.map(g=>({...g,questions:g.questions.filter(q=>q.toLocaleLowerCase('tr').includes(term))})).filter(g=>g.questions.length):groups.slice(analysisGroup,analysisGroup+1);
      document.getElementById('analysisQuestionCount').textContent=term?found.reduce((s,g)=>s+g.questions.length,0)+' soru bulundu':groups.reduce((s,g)=>s+g.questions.length,0)+' soru, '+groups.length+' konu';
      document.getElementById('analysisQuestionTabs').innerHTML=groups.map((g,i)=>'<button type="button" data-analysis-group="'+i+'" aria-pressed="'+(!term&&i===analysisGroup)+'">'+escapeHtml(g.name)+'</button>').join('');
      host.innerHTML=found.map(g=>(term?'<h4>'+escapeHtml(g.name)+'</h4>':'')+'<div class="an-questions">'+g.questions.map(q=>questionButton(q,'an-question')).join('')+'</div>').join('')||'<p class="an-none">Bu aramaya uyan soru yok. Sorunuzu yukarıdaki kutuya yazabilirsiniz.</p>';
      document.getElementById('analysisQuick').innerHTML=ANALYTICS_FAVORITES.map(q=>questionButton(q,'')).join('');
    }
    function analysisAnswerHtml(question){
      if(!window.HasatAnalytics)return '<p>Analiz bileşeni yüklenemedi. Sayfayı yenileyin.</p>';
      let r;
      try{r=window.HasatAnalytics.answer(question,state,{period:analysisPeriod(),targetMargin:targetMargin()});}
      catch(error){console.error('Analiz hatası:',error);return '<p>Bu soru hesaplanamadı. Kayıtlarınız değişmedi.</p>';}
      if(r.status==='unsupported')return '<p class="an-answer-title">Bu soruyu henüz yanıtlayamıyorum</p><p>Yanlış bir rakam göstermemek için tahmin yürütülmedi.'+(r.suggestions.length?' Şunlardan biri işinizi görebilir:':'')+'</p><div class="an-chips">'+r.suggestions.map(q=>questionButton(q,'')).join('')+'</div>';
      const value=String(r.value||'—'),status={partial:'Kısmi sonuç',incomplete:'Veri eksik',error:'Hata'}[r.status];
      return '<div class="an-answer-top"><p class="an-answer-title">'+escapeHtml(r.title||question)+'</p><span class="an-badge">'+escapeHtml(r.periodLabel||'')+'</span>'+(status?'<span class="an-badge is-warn">'+status+'</span>':'')+'</div>'+
        (value.includes('\n')||(value.includes(': ')&&value.length>44)?'<div class="an-lines">'+factLines(value)+'</div>':'<p class="an-answer-value'+(value.length>32?' is-text':'')+'">'+escapeHtml(value)+'</p>')+
        (r.detail?'<div class="an-lines is-soft">'+factLines(r.detail)+'</div>':'')+
        (r.formula?'<p class="an-note">Hesap: '+escapeHtml(r.formula)+'</p>':'')+
        (r.dataQuality?.critical?'<p class="an-note is-warn">'+r.dataQuality.critical+' kritik kayıt tutarsızlığı var; Rapor bölümünden inceleyin.</p>':'');
    }
    function showAnalyticsAnswer(question,anchor){
      const box=document.getElementById('analysisAnswer'),inline=!!anchor&&typeof anchor.insertAdjacentElement==='function'&&!!anchor.closest?.('.an-questions'),wasOpen=inline&&anchor.getAttribute('aria-expanded')==='true';
      document.querySelectorAll('[data-analysis-answer-inline]').forEach(node=>node.remove());
      document.querySelectorAll('[data-analysis-question][aria-expanded="true"]').forEach(node=>node.setAttribute('aria-expanded','false'));
      box.classList.add('hidden');
      if(wasOpen)return;
      if(!inline){box.classList.remove('hidden');box.innerHTML=analysisAnswerHtml(question);return;}
      const card=document.createElement('div');
      card.dataset.analysisAnswerInline='true';card.className='an-answer';card.setAttribute('aria-live','polite');card.innerHTML=analysisAnswerHtml(question);
      anchor.insertAdjacentElement('afterend',card);anchor.setAttribute('aria-expanded','true');
      card.scrollIntoView?.({block:'nearest'});
    }
    document.addEventListener('click',event=>{
      const customer=event.target.closest('[data-analytics-customer]');
      if(customer){
        const name=customer.dataset.analyticsCustomer,key=HasatLogic.customerKey(name),orders=window.HasatAnalytics.compute(state,{period:analysisPeriod(),skipAudit:true}).selected.filter(o=>HasatLogic.customerKey(String(o.customer||'').trim()||'Belirtilmemiş')===key),sum=fn=>orders.reduce((s,o)=>s+fn(o),0);
        openDashboardDetail(name,['Satış: '+saleCountText(orders),'Ciro: '+fmtTRY(sum(o=>Number(o.saleTotal)||0)),'Tahsilat: '+fmtTRY(sum(getOrderCollected)),'Açık bakiye: '+fmtTRY(sum(o=>Math.max(0,(Number(o.saleTotal)||0)-getOrderCollected(o)))),...orders.map(o=>{const net=computeOrderNetProfit(o).net;return (HasatLogic.saleDateKey(o)||'Tarih yok')+' · '+fmtTRY(o.saleTotal)+' · '+(net===null?'maliyet eksik':'kâr '+fmtTRY(net));})]);
        return;
      }
      const tab=event.target.closest('[data-analysis-tab]');
      if(tab){setAnalysisView(tab.dataset.analysisTab);if(!tab.closest('.an-tabs'))window.scrollTo({top:0});return;}
      const go=event.target.closest('[data-analysis-goto]');
      if(go){if(go.dataset.analysisGoto==='audit')setAnalysisView('rapor');else switchTab(go.dataset.analysisGoto);window.scrollTo({top:0});}
    });
    function customerAnalyticsRows(){const sold=inAnalysisPeriod(salesOrders());return(state.customers||[]).filter(c=>String(c.note||'').trim()!=='Bayi').map(c=>{const key=HasatLogic.customerKey(c.name),os=sold.filter(o=>HasatLogic.customerKey(o.customer)===key&&!o.dealerSale),revenue=os.reduce((s,o)=>s+(Number(o.saleTotal)||0),0),collected=os.reduce((s,o)=>s+getOrderCollected(o),0),discount=os.length?os.reduce((s,o)=>s+computeOrderNetProfit(o).discountPct,0)/os.length:0,groups=(state.customerGroups||[]).filter(g=>(g.members||[]).includes(c.name)).map(g=>g.name);return{name:c.name,note:String(c.note||c.region||'').trim(),groups,orders:os.length,revenue,collected,receivable:Math.max(0,revenue-collected),discount};});}
    function bindCustomerAnalyticsControls(){const ids={customerAnalyticsSearch:'search',customerAnalyticsFilter:'filter',customerAnalyticsGroupFilter:'group',customerAnalyticsSort:'sort',customerAnalyticsDirection:'direction'};Object.entries(ids).forEach(([id,k])=>{const e=document.getElementById(id);if(!e||e.dataset.sortBound)return;e.dataset.sortBound='1';['input','change'].forEach(t=>e.addEventListener(t,()=>{customerViewState[k]=e.value;renderCustomerAnalytics();}));});}
    function renderCustomerAnalytics() {
      const cBody=document.getElementById('customerAnalyticsBody');
      if(cBody){bindCustomerAnalyticsControls();const rows=customerAnalyticsRows();const groupSelect=document.getElementById('customerAnalyticsGroupFilter');if(groupSelect){const selected=customerViewState.group||'all';const groups=[...new Set((state.customerGroups||[]).map(g=>String(g.name||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'tr'));groupSelect.innerHTML='<option value="all">Tüm özel gruplar</option>'+groups.map(g=>`<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');groupSelect.value=groups.includes(selected)?selected:'all';customerViewState.group=groupSelect.value;}const q=(customerViewState.search||'').trim().toLocaleLowerCase('tr');let cs=rows.filter(c=>{const f=customerViewState.filter,g=customerViewState.group||'all',searchable=[c.name,c.note,...c.groups].join(' ').toLocaleLowerCase('tr');return(!q||searchable.includes(q))&&(g==='all'||c.groups.includes(g))&&(f==='all'||(f==='orders'&&c.orders>0)||(f==='receivable'&&c.receivable>0)||(f==='noorders'&&c.orders===0));});const k=customerViewState.sort,d=customerViewState.direction==='asc'?1:-1;cs.sort((x,y)=>k==='name'?x.name.localeCompare(y.name,'tr')*d:((x[k]||0)-(y[k]||0))*d);const count=document.getElementById('customerAnalyticsCount');if(count)count.textContent=cs.length+' müşteri gösteriliyor. Not / Bölge alanı müşteri kartındaki kayıtla, gruplar ise Müşteri Grupları tanımlarıyla eşleştirilir.';cBody.innerHTML=cs.map(c=>`<tr><td class="py-2 pr-3 font-medium">${escapeHtml(c.name)}</td><td class="py-2 px-2">${escapeHtml(c.note||'—')}</td><td class="py-2 px-2">${c.groups.length?c.groups.map(g=>`<span class="inline-block mr-1 mb-1 rounded-full bg-[#edf1ec] px-2 py-0.5">${escapeHtml(g)}</span>`).join(''):'—'}</td><td class="py-2 px-2 text-right">${c.orders}</td><td class="py-2 px-2 text-right">${fmtTRY(c.revenue)}</td><td class="py-2 px-2 text-right">${fmtPct(c.discount)}</td><td class="py-2 px-2 text-right">${fmtTRY(c.collected)}</td><td class="py-2 pl-2 text-right font-semibold ${c.receivable>0?'text-amberwarm-700':'text-olive-800'}">${fmtTRY(c.receivable)}</td></tr>`).join('')||'<tr><td colspan="8" class="py-3 text-xs text-[#60675e]">Filtreye uygun müşteri yok.</td></tr>';}
    }
    // Denetim iletileri motorda sabittir; ekranda teknik kısaltma gösterilmez.
    function plainAuditText(message){const text=String(message||'').replace(/FIFO /g,'');return text.charAt(0).toLocaleUpperCase('tr-TR')+text.slice(1);}
    function analyticsAuditExplanation(issue){
      const message=String(issue?.message||'Denetim bulgusu ayrıntısı bulunamadı.');
      const q=message.toLocaleLowerCase('tr-TR');
      const rules=[
        [/aynı sipariş kimliği/,'Tekil sipariş kimliği tekrarlanmış','Aynı kimlikle birden fazla sipariş bulunması; kayıt düzenleme, silme, sipariş eşleştirme ve toplamların yanlış kayda uygulanmasına yol açabilir.','İlgili siparişleri açın; doğru siparişin kimliğini koruyup yinelenen kaydı, sipariş geçmişi ve stok hareketleriyle karşılaştırarak düzeltin.'],
        [/tarihi eksik sipariş/,'Sipariş tarihi eksik','Tarihsiz sipariş günlük, haftalık ve aylık raporlarda doğru döneme yerleştirilemez; dönem karşılaştırmaları eksik kalabilir.','Siparişin gerçek sipariş veya teslim tarihini kaynak kayıttan doğrulayın. Tahmini tarih girmeyin.'],
        [/negatif satış tutarı/,'Satış tutarı negatif','Negatif satış tutarı ciro, tahsilat, kâr ve alacak toplamlarını bozabilir.','Sipariş satırları, miktar ve birim fiyatı kontrol edin. İade/iptal olarak tasarlanmamış negatif kayıtları düzeltmeden raporları esas almayın.'],
        [/tahsilat tutarı sipariş toplamını aşıyor/,'Tahsilat sipariş tutarını aşmış','Bir sipariş için kaydedilen tahsilat, o siparişin satış tutarından yüksek. Bu durum açık alacak ve tahsilat oranını hatalı gösterir.','Ödeme/tahsilat alanını ve sipariş toplamını makbuz veya banka kaydıyla karşılaştırın.'],
        [/stok düşümü işaretli değil/,'Teslim edilmiş siparişte stok hareketi doğrulanmamış','Teslim durumu verilmiş olmasına rağmen sipariş stok düşümü tamamlandı olarak işaretlenmemiş. Stokun eksik veya iki kez düşülmesi riski vardır.','Siparişin stok hareketlerini ve mevcut stok miktarını karşılaştırın. Otomatik olarak ikinci kez stok düşürmeyin.'],
        [/fifo maliyet bağlantısı eksik/,'Maliyet bağlantısı eksik','Siparişin tükettiği stok partisi veya maliyet hareketi eksik/geçersiz. Bu sipariş için kesin maliyet ve kâr hesabı güvenilir değildir.','Siparişin stok hareketlerini ilgili tedarik partileriyle eşleştirin. Maliyet doğrulanmadan kârı sıfır kabul etmeyin.'],
        [/ambalaj maliyeti doğrulanamıyor/,'Ambalaj maliyeti doğrulanamıyor','Satış anındaki ambalaj maliyeti kaydı bulunmadığı için siparişin toplam maliyeti eksik kalabilir.','Sipariş satırlarının ambalaj türü, adedi ve satış anında geçerli maliyet kaydını kontrol edin.'],
        [/sipariş toplamı ile ürün satırları cirosu farklı/,'Sipariş başlığı ile ürün satırları uyuşmuyor','Sipariş toplamı, ürün satırlarının miktar × gerçekleşen fiyat toplamıyla eşleşmiyor. Bu fark ciroyu ve ürün bazlı dağılımları etkiler.','İndirim, satır fiyatı, miktar ve sipariş toplamını birlikte doğrulayın; farkı açıklanmadan geçerli saymayın.'],
        [/negatif stok/,'Stok miktarı negatif','Kayıtlı stok miktarı sıfırın altına düşmüş. Bu, stok çıkışlarının girişleri aşması veya hareketlerin iki kez uygulanması ihtimalini gösterir.','İlgili ürünün tedarik girişlerini, sipariş çıkışlarını, düzeltme kayıtlarını ve parti bakiyelerini karşılaştırın.'],
        [/negatif birim maliyet/,'Birim maliyet negatif','Negatif birim maliyet stok değerini ve kârlılık hesaplarını geçersiz kılabilir.','Ürün maliyetini ve bu maliyeti üreten tedarik/parti kaydını kontrol edin.'],
        [/negatif ambalaj stoğu/,'Ambalaj stoku negatif','Ambalaj çıkışları kayıtlı giriş miktarını aşmış görünüyor. Ambalaj maliyetleri ve sipariş maliyeti etkilenebilir.','Ambalaj alım geçmişini ve siparişlerdeki ambalaj adetlerini karşılaştırın.'],
        [/konsinye miktarları verilen miktarla uyuşmuyor/,'Konsinye miktar mutabakatı bozuk','Satılan ve iade edilen miktarların toplamı, bayiye gönderilen miktarı aşıyor veya miktarlardan biri negatif.','Gönderim, satış bildirimi ve iade kayıtlarını bayi bazında doğrulayın; kalan miktarı bu mutabakat yapılmadan esas almayın.'],
        [/geçersiz tedarik miktarı/,'Tedarik miktarı geçersiz','Tedarik miktarı sıfır veya negatif. Birim maliyet ve stok girişi doğru hesaplanamaz.','Tedarik fişindeki gerçek miktarı ve birimini kontrol edin.'],
        [/negatif tedarik tutarı/,'Tedarik toplamı negatif','Mal bedeli, nakliye veya diğer doğrudan gider bileşenlerinden oluşan toplam negatif görünüyor.','Tedarik maliyet alanlarını kaynak belgeyle karşılaştırın.'],
        [/aynı tedarik kaydı kimliği/,'Tedarik parti kimliği tekrarlanmış','Aynı tedarik kimliğinin birden çok kayıtta kullanılması parti takibi ve maliyet eşleştirmesini bozabilir.','Parti/tedarik kayıtlarını tek tek karşılaştırın; kimliklerin benzersizliğini doğrulayın.'],
        [/negatif tedarikçi ödeme tutarı/,'Tedarikçi ödemesi negatif','Negatif ödeme tutarı borç bakiyesini ve tedarikçi mutabakatını bozar.','Tedarikçi ödeme kaydını kaynak ödeme belgesiyle doğrulayın.'],
        [/tedarikçi ödemesi kayıtlı tedarik toplamını aşıyor/,'Tedarikçi ödemesi tedarik toplamını aşmış','Bir partiye kaydedilen ödeme, o partinin toplam maliyetinden yüksek. Bu kayıt tedarikçi borcunu eksik veya negatif gösterebilir.','Ödeme tutarını, ödeme eşleştirmesini ve partinin mal/nakliye/diğer gider toplamını karşılaştırın.'],
        [/negatif sipariş ambalaj maliyeti/,'Sipariş ambalaj maliyeti negatif','Negatif ambalaj maliyeti sipariş kârını yapay olarak artırabilir.','Siparişin ambalaj maliyeti kaydını ve satır maliyetlerini kontrol edin.'],
        [/sipariş toplam ambalaj maliyeti ile ürün satırı maliyetleri uyuşmuyor/,'Ambalaj maliyetleri satır toplamıyla uyuşmuyor','Sipariş başlığında kayıtlı toplam ambalaj maliyeti, ürün satırlarına sabitlenen maliyetlerin toplamıyla farklı.','Sipariş başlığı ve tüm ürün satırı ambalaj maliyeti anlık görüntülerini karşılaştırın.'],
        [/sipariş ambalaj adedi ürün miktarıyla uyuşmuyor/,'Ambalaj adedi ürün miktarıyla uyuşmuyor','Ürün miktarı ve seçilen ambalaj türü için beklenen paket adedi ile kaydedilmiş paket adedi farklı.','Ürün miktarını, ambalaj kapasitesini ve paket adedini kontrol edin.'],
        [/ciro, tahsilat ve açık alacak arasında mutabakat farkı/,'Ciro–tahsilat–alacak mutabakatı bozuk','Ciro eksi tahsilat, açık alacak tutarına eşit değil. Finansal özetler arasında fark oluşmuş.','Seçilen dönemdeki sipariş toplamlarını ve tahsilat kayıtlarını tek tek karşılaştırın; farkın kaynağını bulmadan net bakiyeyi kabul etmeyin.']
      ];
      const match=rules.find(([pattern])=>pattern.test(q));
      return match?{title:match[1],reason:match[2],next:match[3]}:{title:'Denetim kontrolü gerekli',reason:'Denetim motoru bu kaydı tanımlı bir veri tutarlılığı kuralına göre işaretledi. Bulgu mesajı ilgili kontrolün neye takıldığını gösterir.',next:'İlgili sipariş, stok, tedarik veya ödeme kaydını kaynak belgeyle karşılaştırın. Düzeltme yapmadan önce mevcut kaydın yedeğini koruyun.'};
    }
    function analyticsKpiDetail(key,d){
      const money=fmtTRY,orderDate=o=>String(o.orderDate||o.deliveryDate||o.date||'Tarih yok').slice(0,10);
      const saleDate=o=>HasatLogic.saleDateKey(o)||'Tarih yok',orderRows=rows=>rows.map(o=>saleDate(o)+' · '+(o.customer||'Müşteri belirtilmemiş')+' · '+money(o.saleTotal));
      if(key==='revenue')return ['Satış: '+saleCountText(d.selected),'Toplam ciro: '+money(d.revenue),...(d.consignmentRevenue>0?['Bayi konsinye satışı: '+money(d.consignmentRevenue)+' (ciroya dahil)']:[]),'Satış dökümü:',...orderRows(d.selected)];
      if(key==='grossProfit')return ['Ciro: '+money(d.revenue),'Ürün maliyeti: '+money(d.productCost),'Ambalaj maliyeti: '+money(d.packagingCost),'Satış nakliyesi: '+money(d.shippingCost),'Brüt kâr: '+(d.grossProfit===null?'Eksik maliyet nedeniyle hesaplanamıyor':money(d.grossProfit)),'Eksik maliyetli sipariş: '+d.incomplete,...d.selected.filter(o=>computeOrderNetProfit(o).net===null).map(o=>(o.customer||'Müşteri')+' · '+saleDate(o)+' · maliyet bağlantısı eksik')];
      if(key==='collected'&&analysisPeriod()!=='all'){const range=window.HasatAnalytics.periodRange(analysisPeriod()),rows=HasatLogic.cashRecords(state).flatMap(o=>HasatLogic.getOrderPayments(o).map(p=>({o,p,day:String(p.date||'').slice(0,10)||orderDate(o)}))).filter(x=>x.day>=range.start&&x.day<=range.end).sort((a,b)=>b.day.localeCompare(a.day));return ['Dönemde alınan ödemeler: '+money(rows.reduce((s,x)=>s+x.p.amount,0)),'Ödemeler alındıkları güne göre sayılır.',...rows.map(x=>x.day+' · '+(x.o.customer||'Müşteri belirtilmemiş')+' · '+money(x.p.amount)+(x.p.date?'':' (ödeme tarihi yok, sipariş tarihi)')+(x.o.delivery==='Teslim Edildi'?(x.o.consignmentSale?' · bayi satışı':''):' · ön ödeme'))];}
      if(key==='collected')return ['Tahsil edilen toplam: '+money(d.collected),'Dönem cirosu: '+money(d.revenue),'Tahsilat oranı: '+(d.revenue>0?fmtPct(d.collected/d.revenue*100,2):'—'),'Tahsilat kayıtları:',...orderRows(d.selected.filter(o=>getOrderCollected(o)>0))];
      if(key==='receivable'){const map={};d.selected.forEach(o=>{const name=String(o.customer||'Belirtilmemiş');map[name]=(map[name]||0)+Math.max(0,(Number(o.saleTotal)||0)-getOrderCollected(o));});return ['Toplam açık alacak: '+money(d.receivable),'Müşteri bazında bakiye:',...Object.entries(map).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).map(([n,v])=>n+' · '+money(v))];}
      if(key==='stockValue')return ['Ürün stokları:',...d.stock.map(x=>x.name+' · '+Number(x.qty).toLocaleString('tr-TR',{maximumFractionDigits:2})+' '+(x.unit||'kg')+' × '+money(x.cost)+' = '+money(x.value)),'Toplam ürün stok değeri: '+money(d.stockValue)];
      if(key==='supplierDebt')return ['Tedarikçi borçları:',...d.procurements.filter(p=>getSupplierPayable(p)>0).map(p=>(p.supplier||'Tedarikçi belirtilmemiş')+' · '+(p.product||'Ürün')+' · kalan '+money(getSupplierPayable(p))),'Toplam tedarikçi borcu: '+money(d.supplierDebt),...(d.legacyUnallocatedBalance>0?['Eski kayıtlarda ödeme dağılımı teyit edilmemiş bakiye: '+money(d.legacyUnallocatedBalance)+' (borca dahil değil)']:[])];
      if(key==='packageValue')return ['Ambalaj stokları:',...Object.entries(d.pkgStock).map(([name,qty])=>name+' · '+Number(qty).toLocaleString('tr-TR',{maximumFractionDigits:2})+' adet × '+money(d.pkgCosts[name])+' = '+money(Number(qty)*Number(d.pkgCosts[name]))),'Toplam ambalaj stok değeri: '+money(d.packageValue)];
      if(key==='expenseTotal')return ['Seçilen dönem giderleri:',...d.expenses.map(x=>(x.date||'Tarih yok')+' · '+(x.name||'Gider')+' · '+money(x.amount)),'Toplam sabit işletme gideri: '+money(d.expenseTotal)];
      return ['Bu gösterge için ayrıntı bulunamadı.'];
    }
    // Bulut durumu, çakışma seçimi ve güvenlik kopyaları ekranı.

    let editingProcId = null;
    let editingProductId = null;
    let editingOrderId = null;

    let cloudSyncStatus = { state: 'local', message: 'Bu cihazda kayıt; bulut hesabına giriş yapılmadı.' };
    let cloudSyncUser = null;

    function updateCloudUI(status, user) {
      if (status) cloudSyncStatus = status;
      if (user !== undefined) cloudSyncUser = user;
      const signedIn = !!cloudSyncUser;
      const badge = document.getElementById('syncBadge');
      const statusText = document.getElementById('cloudSyncStatusText');
      const authMessage = document.getElementById('cloudAuthMessage');
      const signedOutPanel = document.getElementById('cloudSignedOutPanel');
      const signedInPanel = document.getElementById('cloudSignedInPanel');
      const userLabel = document.getElementById('cloudUserLabel');
      const state = cloudSyncStatus.state || 'local';
      const sync = window.hasatCloudSync?.getSyncState?.() || {};
      const syncButton = document.getElementById('cloudSyncNowBtn');
      let label = 'Bu cihazda kayıt';
      if (state === 'loading') label = 'Bulut yükleniyor';
      else if (state === 'syncing') label = 'Eşitleniyor';
      else if (state === 'connected') label = 'Buluta bağlı';
      else if (state === 'warning') label = 'Bağlantı uyarısı';
      else if (state === 'conflict') label = 'Seçiminiz bekleniyor';
      else if (state === 'error') label = 'Bulut hatası';
      if (syncButton) {
        syncButton.classList.toggle('hidden', !!sync.conflict);
        syncButton.textContent = sync.localDirty ? 'Bekleyen kaydı şimdi gönder' : 'Şimdi eşitle';
      }
      document.getElementById('cloudConflictPanel').classList.toggle('hidden', !sync.conflict);
      if (!sync.conflict) conflictView = null;
      else if (!conflictView && openModal() === 'cloudModal') loadConflictView();
      renderStorageNotice();
      if (badge) {
        badge.textContent = signedIn ? label : 'Bu cihazda kayıt';
        badge.title = signedIn ? (cloudSyncStatus.message || 'HasatDefter bulut hesabı bağlı.') : 'Bu cihazda yerel kayıt. Bulut için hesabınıza giriş yapın.';
        badge.classList.toggle('bg-olive-100', state === 'connected' && signedIn);
        badge.classList.toggle('text-olive-800', state === 'connected' && signedIn);
        badge.classList.toggle('bg-amberwarm-100', signedIn && ['warning', 'error', 'conflict'].includes(state));
        badge.classList.toggle('text-amberwarm-700', signedIn && ['warning', 'error', 'conflict'].includes(state));
      }
      if (statusText) statusText.textContent = signedIn ? label : 'Giriş yapılmadı · Bu cihazda kayıt';
      if (authMessage && cloudSyncStatus.message) authMessage.textContent = cloudSyncStatus.message;
      if (signedOutPanel) signedOutPanel.classList.toggle('hidden', signedIn);
      if (signedInPanel) signedInPanel.classList.toggle('hidden', !signedIn);
      if (userLabel) userLabel.textContent = signedIn ? `Bağlı hesap: ${cloudSyncUser.email || 'HasatDefter hesabı'}` : '';
    }

    // Kullanıcının karar vermesi gereken iki durum telefonda da görünür; rozet dar ekranda gizlidir.
    function renderStorageNotice() {
      const conflict = !!window.hasatCloudSync?.getSyncState?.().conflict, locked = !!window.__hasatStateRecoveryNeeded;
      document.getElementById('storageNotice').classList.toggle('hidden', !conflict && !locked);
      document.getElementById('storageNoticeText').textContent = locked
        ? (stateUnreadable ? 'Bu cihazdaki kayıt okunamadı; bozuk hâli saklandı. Buluttaki kaydı veya bir yedeği yükleyene kadar yeni kayıt yapılamaz.'
          : 'Buluttaki kayıt bu sürümle açılamıyor. Uygulamayı kapatıp yeniden açın; o zamana kadar bu cihazda kayıt yapılamaz.')
        : 'Bu cihazda ve başka bir cihazda farklı kayıt var. Hangisinin geçerli olacağını seçene kadar bulut eşitlemesi durur.';
    }

    // İki cihaz çakışınca fark, bulut sürümü üzerinden bir kez okunur; seçim o sürüme bağlıdır.
    let conflictView = null;
    async function loadConflictView() {
      const view = conflictView = { revision: null }, info = document.getElementById('cloudConflictInfo'), list = document.getElementById('cloudConflictList');
      const buttons = ['useDeviceBtn', 'useCloudBtn'].map(id => document.getElementById(id));
      buttons.forEach(button => { button.disabled = true; });
      list.innerHTML = ''; info.textContent = 'Farklar okunuyor…';
      try {
        const row = await window.hasatCloudSync.readCloudRow();
        if (conflictView !== view) return;
        const rows = stateDiffLines(normalizeState(structuredClone(row.payload)), state);
        list.innerHTML = rows.slice(0, 40).map(line => '<li>' + escapeHtml(line) + '</li>').join('');
        info.textContent = (row.updated_at ? 'Buluttaki son kayıt: ' + new Date(row.updated_at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }) + '. ' : '')
          + (rows.length ? rows.length + ' fark var' + (rows.length > 40 ? '; ilk 40 tanesi gösteriliyor.' : '.') + ' Okun solunda buluttaki, sağında bu cihazdaki değer yazar.' : 'Kayıtlar arasında görünür bir fark yok; ikisini de seçebilirsiniz.');
        view.revision = Number(row.revision) || 0;
        buttons.forEach(button => { button.disabled = false; });
      } catch (error) {
        if (conflictView !== view) return;
        conflictView = null;
        info.textContent = 'Farklar okunamadı: ' + (error.message || 'Bağlantı hatası') + ' Pencereyi kapatıp yeniden açın.';
      }
    }
    async function resolveCloudConflict(choice) {
      if (!conflictView || conflictView.revision === null) return;
      const buttons = ['useDeviceBtn', 'useCloudBtn'].map(id => document.getElementById(id));
      buttons.forEach(button => { button.disabled = true; });
      try {
        await window.hasatCloudSync.resolveConflict(choice, conflictView.revision);
        renderSafetyCopies();
        showToast(choice === 'cloud' ? 'Buluttaki kayıt alındı. Bu cihazdaki eski hâli güvenlik kopyalarında.' : 'Bu cihazdaki kayıt buluta gönderildi. Buluttaki eski hâli güvenlik kopyalarında.');
      } catch (error) {
        showToast(error.message || 'Seçim uygulanamadı.');
        conflictView = null;
        if (window.hasatCloudSync.getSyncState().conflict) loadConflictView();
      }
      updateCloudUI();
    }
    document.getElementById('useDeviceBtn').addEventListener('click', () => resolveCloudConflict('device'));
    document.getElementById('useCloudBtn').addEventListener('click', () => resolveCloudConflict('cloud'));
    document.getElementById('storageNoticeBtn').addEventListener('click', openCloudWindow);
    function openCloudWindow() {
      renderSafetyCopies();
      document.getElementById('safetyCopies').open = !!window.__hasatStateRecoveryNeeded;
      setModalOpen('cloudModal', true);
      updateCloudUI();
    }

    // Cihazdaki güvenlik kopyaları: listelenir, geri yüklenir, dosyaya indirilir veya silinir.
    function renderSafetyCopies() {
      const copies = Object.keys(BACKUP_KINDS).flatMap(kind => backupKeys(kind).map(key => ({ key, kind, at: Number(key.slice((STORAGE_KEY + kind).length)) }))).sort((a, b) => b.at - a.at);
      const button = (action, key, label) => '<button type="button" data-copy-' + action + '="' + escapeHtml(key) + '">' + label + '</button>';
      document.getElementById('safetyCopyList').innerHTML = copies.length ? copies.map(copy => '<div class="safety-copy"><p><strong>' + escapeHtml(new Date(copy.at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })) + '</strong>' + escapeHtml(BACKUP_LABELS[copy.kind]) + '</p><div>'
        + button('restore', copy.key, 'Geri yükle') + button('save', copy.key, 'İndir') + button('delete', copy.key, 'Sil') + '</div></div>').join('') : '<p>Henüz güvenlik kopyası yok.</p>';
    }
    document.getElementById('safetyCopyList').addEventListener('click', event => {
      const { copyRestore, copySave, copyDelete } = event.target.closest('button')?.dataset || {}, key = copyRestore || copySave || copyDelete;
      const text = key && localStorage.getItem(key);
      if (!text) return;
      if (copySave) { downloadText(text, 'hasatdefter-guvenlik-kopyasi-' + key.split('_').pop() + '.json'); return; }
      if (copyDelete) {
        if (!confirm('Bu güvenlik kopyası silinsin mi? Güncel kayıtlarınız etkilenmez.')) return;
        localStorage.removeItem(key);
      } else {
        if (!confirm('Güncel kayıtların yerine bu kopya geçsin mi? Güncel hâli de güvenlik kopyası olarak saklanır.')) return;
        restoreBackup(text);
      }
      renderSafetyCopies();
    });

    function renderAfterCloudLoad() {
      // Açık düzeltme penceresi eski kayda bağlıdır; yenilenen kayıtta sessizce boşa çalışmasın.
      if (openModal() === 'formDialog') { setModalOpen('formDialog', false); showToast('Kayıtlar yenilendi; açık pencere kapatıldı. İşlemi yeniden açın.'); }
      renderAll();
      renderProductCatalog();
      renderProductSelectors();
      renderCustomerSelect();
      syncListPriceInputs();
      renderProcurements();
      renderPackagingCosts();
      renderCostManagement();
      renderWasteLog();
      renderCustomerAnalytics();
      renderRemindersUI();
      renderWeeklyClosing();
      renderReport();
      renderAiAdvisor();
      renderAiSourceReport();
      renderConsignments();
      syncOrderPackagingUI();
      renderOrders();
    }
    // Ürün ve ambalaj tanımları, ürün formu.

    function productCatalogEntry(value, options) {
      return HasatProductCatalog.findProduct(state.productCatalog || [], value, options);
    }

    function activeProductDefinitions() {
      return HasatProductCatalog.validateCatalog(state.productCatalog || []).filter(product => product.active);
    }

    function productStockReference(value) {
      const product = productCatalogEntry(value, { includeArchived: true });
      return product ? { id: product.id, name: product.name, aliases: product.aliases || [] } : value;
    }

    function productSaleUnit(value) {
      const product = productCatalogEntry(value, { includeArchived: true });
      return product ? product.saleUnit : (value === 'Zeytinyağı' ? 'L' : 'kg');
    }

    function productQuantityStep(value) {
      const product = productCatalogEntry(value, { includeArchived: true });
      return product ? Number(product.quantityStep) || 1 : (String(value || '').startsWith('Kuru İncir') ? 0.5 : 1);
    }

    function productPackageDefinitions(value) {
      const product = productCatalogEntry(value, { includeArchived: true });
      if (product && Array.isArray(product.packages) && product.packages.length) {
        return product.packages.filter(item => item.active !== false).map(item => ({
          id: item.id, name: item.name, capacity: Number(item.capacity), unit: item.unit,
          saleUnit: product.saleUnit, cost: Number(item.cost) || 0,
          isPackaging: item.isPackaging !== false, returnable: item.returnable === true
        }));
      }
      const name = product ? product.name : String(value || '');
      const legacyNames = product ? [product.name, ...(product.aliases || [])] : [name];
      const legacyKey = legacyNames.find(key => Object.prototype.hasOwnProperty.call(PKG_OPTIONS, key));
      const options = legacyKey ? PKG_OPTIONS[legacyKey] : [];
      const legacyPackageFamily = product
        ? (product.id === 'prd_oil' ? 'oil' :
          (product.id === 'prd_fig_duble' || product.id === 'prd_fig_a3' ? 'fig' : product.family))
        : (legacyKey === 'Zeytinyağı' ? 'oil' : (legacyKey && legacyKey.startsWith('Kuru İncir') ? 'fig' : 'general'));
      return options.map(label => ({
        name: label,
        capacity: legacyPackageFamily === 'oil' ? getOilPkgCapacity(label) :
          (legacyPackageFamily === 'fig' ? getFigPkgCapacity(label) : 1),
        unit: productSaleUnit(value),
        saleUnit: productSaleUnit(value),
        cost: Number((state.pkgCosts || {})[label]) || 0,
        isPackaging: label !== 'Ambalajsız',
        returnable: HasatLogic.isReturnableContainer(label)
      }));
    }

    function productPackageDefinition(value, label, options) {
      const product = productCatalogEntry(value, { includeArchived: true });
      if (options && options.includeInactive === true && product) {
        const historical = (product.packages || []).find(item => item && item.name === String(label || ''));
        if (historical) return { ...historical, saleUnit: product.saleUnit };
      }
      return productPackageDefinitions(value).find(item => item.name === String(label || '')) || null;
    }

    // Ceviz ve incirde poşet sayısı elle girilmez, miktardan hesaplanır: 5 kg'a kadar bir poşet.
    function isAutoBag(definition, label) {
      return label === 'Poşet' && !!definition && ['prd_walnut', 'prd_fig_duble', 'prd_fig_a3'].includes(definition.id);
    }
    function autoBagCount(definition, qty) {
      const own = definition.id === 'prd_walnut' ? null : productPackageDefinition(definition.id, 'Poşet', { includeInactive: true });
      return own ? HasatProductCatalog.packageCount(own, qty) : HasatLogic.getWalnutBagCount(qty);
    }

    function productPackageNames(value) {
      const definitions = productPackageDefinitions(value);
      if (definitions.length) return definitions.map(item => item.name);
      const product = productCatalogEntry(value, { includeArchived: true });
      return product && product.id === 'prd_walnut' ? [] : ['Ambalajsız'];
    }

    function productPackageCapacity(value, label) {
      const definition = productPackageDefinitions(value).find(item => item.name === label);
      if (definition && definition.capacity > 0) {
        return HasatProductCatalog.convertQuantityUnit(
          definition.capacity, definition.unit || definition.saleUnit, definition.saleUnit || definition.unit
        );
      }
      if (value === 'Zeytinyağı') return getOilPkgCapacity(label);
      if (String(value || '').startsWith('Kuru İncir')) return getFigPkgCapacity(label);
      return 1;
    }

    function productOptionsMarkup(selectedValue, includeHistoricalAlias = false, unitField = 'saleUnit') {
      const selected = String(selectedValue || '');
      const products = activeProductDefinitions();
      const options = products.map(product =>
        '<option value="' + escapeHtml(product.name) + '"' + (selected === product.name ? ' selected' : '') + '>' +
        escapeHtml(product.name + ' · ' + product[unitField]) + '</option>'
      );
      if (includeHistoricalAlias && selected && !products.some(product => product.name === selected) &&
          productCatalogEntry(selected, { includeArchived: true })) {
        options.unshift('<option value="' + escapeHtml(selected) + '" selected>' + escapeHtml(selected + ' · eski ürün adı') + '</option>');
      }
      return options.join('');
    }

    let shipmentDraft = [];
    let packageDraft = { ids: [], stamp: '', shipmentId: '', deleted: [], lines: [] }, packageNamesKey = null, packagePick = null;
    function renderProductSelectors() {
      const specs = [
        ['procProduct', false], ['consProduct', false], ['wasteProduct', true], ['remProduct', false]
      ];
      for (const [id, includeSpecial] of specs) {
        const el = document.getElementById(id);
        if (!el) continue;
        const current = el.value;
        const products = productOptionsMarkup(current, true, id === 'procProduct' ? 'purchaseUnit' : 'saleUnit');
        const special = includeSpecial
          ? '<option value="Boş 750 ml Cam Şişe"' + (current === 'Boş 750 ml Cam Şişe' ? ' selected' : '') + '>Boş 750 ml Cam Şişe</option>'
          : '';
        el.innerHTML = products + special;
        if (current && (productCatalogEntry(current, { includeArchived: true }) || (includeSpecial && current === 'Boş 750 ml Cam Şişe'))) el.value = current;
        else if (el.options && el.options.length) el.value = el.options[0].value;
      }
      const filter = document.getElementById('orderProductFilter');
      if (filter) {
        const current = filter.value || 'all';
        filter.innerHTML = '<option value="all">Tüm Ürünler</option>' + productOptionsMarkup(current, true);
        filter.value = current;
      }
      if (shipmentDraft.length) renderShipmentForm();
    }

    // Hazır grupların kayıtlı adı İngilizcedir ve değişmez; ekranda Türkçesi görünür.
    const FAMILY_LABELS = { general: 'genel', oil: 'yağ', fig: 'incir' };
    const familyLabel = key => FAMILY_LABELS[key] || key;
    const familyKey = label => Object.keys(FAMILY_LABELS).find(key => FAMILY_LABELS[key] === String(label).toLocaleLowerCase('tr-TR')) || label;
    function resetProductForm() {
      const form = document.getElementById('productForm');
      if (form) form.reset();
      editingProductId = null;
      document.getElementById('productId').value = '';
      document.getElementById('productFamily').value = familyLabel('general');
      document.getElementById('productBatchPrefix').value = 'PRD';
      document.getElementById('productPurchaseUnit').value = 'kg';
      document.getElementById('productSaleUnit').value = 'kg';
      document.getElementById('productStockUnit').value = 'kg';
      document.getElementById('productQuantityStep').value = '1';
      document.getElementById('productPurchaseFactor').value = '1';
      document.getElementById('productSaleFactor').value = '1';
      document.getElementById('productPrice').value = '0';
      document.getElementById('productBulkPrice').value = '0';
      document.getElementById('productBulkPriceThreshold').value = '0';
      setProductPackages([]);
      const submit = form?.querySelector?.('button[type="submit"]');
      if (submit) submit.textContent = 'Ürünü Kaydet';
      document.getElementById('productFormTitle').textContent = 'Yeni ürün ekle';
      document.getElementById('productAdvanced').open = false;
      document.getElementById('productFormFold').open = false;
    }

    function renderProductCatalog() {
      const rows = document.getElementById('productCatalogRows');
      const count = document.getElementById('productCatalogCount');
      if (!rows) return;
      const catalog = HasatProductCatalog.validateCatalog(state.productCatalog || []);
      const active = catalog.filter(p => p.active);
      if (count) count.textContent = active.length + ' aktif · ' + (catalog.length - active.length) + ' arşiv';
      const sorted = [...catalog].sort((a,b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'tr'));
      rows.innerHTML = sorted.map(p => {
        const unitText = 'Alış ' + p.purchaseUnit + ' → Stok ' + p.stockUnit + ' · Satış ' + p.saleUnit;
        const action = p.active
          ? '<button type="button" data-product-edit="' + escapeHtml(p.id) + '" class="row-cta">Düzenle</button><button type="button" data-product-archive="' + escapeHtml(p.id) + '" class="row-cta is-quiet">Arşivle</button>'
          : '<button type="button" data-product-restore="' + escapeHtml(p.id) + '" class="row-cta">Yeniden etkinleştir</button>';
        return '<tr><td class="py-3 pr-3"><div class="font-semibold">' + escapeHtml(p.name) + '</div><div class="text-xs font-normal text-[#778278]">' + (p.aliases.length ? 'Eski ad: ' + escapeHtml(p.aliases.join(', ')) : '') + '</div></td><td class="py-3 px-2 text-xs"><div>' + escapeHtml(unitText) + '</div><div class="text-xs text-[#778278]">Alış × ' + fmtNum(p.purchaseToStockFactor, 6) + ' · Satış × ' + fmtNum(p.saleToStockFactor, 6) + ' · Adım ' + fmtNum(p.quantityStep, 3) + '</div></td><td class="py-3 px-2 text-right whitespace-nowrap">' + fmtTRY(p.price) + '</td><td class="py-3 px-2' + (p.active ? ' phone-hide' : '') + '"><span class="status-badge ' + (p.active ? 'is-done' : 'is-partial') + '">' + (p.active ? 'Aktif' : 'Arşiv') + '</span></td><td class="py-3 pl-2 text-right"><div class="catalog-actions">' + action + '</div></td></tr>';
      }).join('') || '<tr><td colspan="5" class="py-4 text-xs text-[#60675e]">Henüz ürün tanımı yok.</td></tr>';
    }

    // Birimler farklıysa katsayı stoğu belirler; gizli kalmasın diye bölüm kendiliğinden açılır.
    function openProductFactors() {
      const units = ['productPurchaseUnit', 'productSaleUnit', 'productStockUnit'].map(id => document.getElementById(id).value);
      if (new Set(units).size > 1) document.getElementById('productAdvanced').open = true;
    }
    ['productPurchaseUnit', 'productSaleUnit', 'productStockUnit'].forEach(id => document.getElementById(id).addEventListener('change', openProductFactors));
    function editProductDefinition(product) {
      if (!product) return;
      editingProductId = product.id;
      document.getElementById('productId').value = product.id;
      document.getElementById('productName').value = product.name;
      document.getElementById('productFamily').value = familyLabel(product.family);
      document.getElementById('productBatchPrefix').value = product.batchPrefix;
      document.getElementById('productPurchaseUnit').value = product.purchaseUnit;
      document.getElementById('productSaleUnit').value = product.saleUnit;
      document.getElementById('productStockUnit').value = product.stockUnit;
      document.getElementById('productQuantityStep').value = product.quantityStep;
      document.getElementById('productPurchaseFactor').value = product.purchaseToStockFactor;
      document.getElementById('productSaleFactor').value = product.saleToStockFactor;
      document.getElementById('productPrice').value = product.price;
      document.getElementById('productBulkPrice').value = product.bulkPrice;
      document.getElementById('productBulkPriceThreshold').value = product.bulkPriceThreshold || 0;
      setProductPackages(product.packages || []);
      const submit = document.querySelector('#productForm button[type="submit"]');
      if (submit) submit.textContent = 'Ürün Tanımını Güncelle';
      document.getElementById('productFormTitle').textContent = 'Ürünü düzenle: ' + product.name;
      const fold = document.getElementById('productFormFold');
      fold.open = true;
      openProductFactors();
      fold.scrollIntoView?.({ block: 'start' });
      document.getElementById('productName')?.focus?.({ preventScroll: true });
    }

    // Ambalaj satırları ekranda düzenlenir; gizli alandaki JSON, kaydedilecek asıl tanımdır.
    function setProductPackages(packages) {
      document.getElementById('productPackages').value = JSON.stringify(packages);
      renderProductPackageRows();
    }
    function readProductPackages() {
      try { const list = JSON.parse(document.getElementById('productPackages').value || '[]'); return Array.isArray(list) ? list : []; } catch (error) { return []; }
    }
    function renderProductPackageRows() {
      const units = ['kg', 'g', 'L', 'ml', 'adet', 'koli', 'paket'], css = 'mt-1 w-full px-2 py-1.5 text-sm';
      document.getElementById('productPackageRows').innerHTML = readProductPackages().map((item, i) =>
        '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border p-3" data-package-row="' + i + '">' +
        '<label class="col-span-2 text-xs text-[#60675e]">Ambalaj adı<input data-package-field="name" type="text" required maxlength="60" value="' + escapeHtml(item.name || '') + '" class="' + css + '" /></label>' +
        '<label class="text-xs text-[#60675e]">Kapasite<input data-package-field="capacity" type="number" required min="0.001" step="0.001" value="' + escapeHtml(item.capacity ?? '') + '" class="' + css + '" /></label>' +
        '<label class="text-xs text-[#60675e]">Birim<select data-package-field="unit" class="' + css + '">' + units.map(unit => '<option' + (unit === item.unit ? ' selected' : '') + '>' + unit + '</option>').join('') + '</select></label>' +
        '<label class="text-xs text-[#60675e]">Maliyet (₺)<input data-package-field="cost" type="number" required min="0" step="0.01" value="' + escapeHtml(item.cost ?? 0) + '" class="' + css + '" /></label>' +
        '<label class="flex items-center gap-2 text-xs text-[#60675e]"><input data-package-field="returnable" type="checkbox"' + (item.returnable ? ' checked' : '') + ' />İade edilir</label>' +
        '<label class="flex items-center gap-2 text-xs text-[#60675e]"><input data-package-field="active" type="checkbox"' + (item.active !== false ? ' checked' : '') + ' />Kullanımda</label>' +
        '<button type="button" data-package-remove class="justify-self-end px-2 py-1 text-xs text-red-700" aria-label="' + escapeHtml((item.name || 'Ambalaj') + ' satırını kaldır') + '">Kaldır</button></div>'
      ).join('');
    }
    document.getElementById('addProductPackage')?.addEventListener('click', () => {
      setProductPackages([...readProductPackages(), { id: 'pkg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: '', capacity: 1, unit: document.getElementById('productSaleUnit').value || 'kg', cost: 0, active: true, returnable: false }]);
      document.querySelector('#productPackageRows [data-package-row]:last-child input')?.focus?.();
    });
    document.getElementById('productPackageRows')?.addEventListener('input', event => {
      const field = event.target.dataset.packageField, row = event.target.closest('[data-package-row]');
      if (!field || !row) return;
      const list = readProductPackages(), item = list[Number(row.dataset.packageRow)];
      if (!item) return;
      item[field] = event.target.type === 'checkbox' ? event.target.checked : event.target.type === 'number' ? Number(event.target.value) : event.target.value;
      document.getElementById('productPackages').value = JSON.stringify(list);
    });
    document.getElementById('productPackageRows')?.addEventListener('click', event => {
      const row = event.target.closest('[data-package-remove]') && event.target.closest('[data-package-row]');
      if (row) setProductPackages(readProductPackages().filter((item, i) => i !== Number(row.dataset.packageRow)));
    });

    const productForm = document.getElementById('productForm');
    if (productForm && !productForm.dataset.bound) {
      productForm.dataset.bound = '1';
      productForm.addEventListener('submit', event => {
        event.preventDefault();
        const id = document.getElementById('productId').value.trim();
        const saleFactor = Number(document.getElementById('productSaleFactor').value);
        if (id === 'prd_oil' && !(saleFactor >= 0.5 && saleFactor <= 1)) {
          showToast('Zeytinyağında "Satış → Stok" katsayısı 1 litrenin kaç kg olduğunu gösterir; 0,500 ile 1,000 arasında yazın. Ürün kaydedilmedi.');
          return;
        }
        const previous = structuredClone(state);
        const fields = {
          name: document.getElementById('productName').value.trim(),
          family: familyKey(document.getElementById('productFamily').value.trim()) || 'general',
          batchPrefix: document.getElementById('productBatchPrefix').value.trim(),
          purchaseUnit: document.getElementById('productPurchaseUnit').value,
          saleUnit: document.getElementById('productSaleUnit').value,
          stockUnit: document.getElementById('productStockUnit').value,
          quantityStep: Number(document.getElementById('productQuantityStep').value),
          purchaseToStockFactor: Number(document.getElementById('productPurchaseFactor').value),
          saleToStockFactor: Number(document.getElementById('productSaleFactor').value),
          price: Number(document.getElementById('productPrice').value),
          bulkPrice: Number(document.getElementById('productBulkPrice').value),
          bulkPriceThreshold: Number(document.getElementById('productBulkPriceThreshold').value),
          packages: (() => {
            const raw = document.getElementById('productPackages').value.trim() || '[]';
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) throw new Error('Ambalaj listesi okunamadı.');
            return parsed;
          })()
        };
        try {
          if (id && fields.name !== productCatalogEntry(id, { includeArchived: true })?.name) {
            // Retain historical list-price keys while giving the renamed product
            // a current price entry under its new display name.
            state.listPrices[fields.name] = fields.price;
          }
          state.productCatalog = id
            ? HasatProductCatalog.updateProduct(state.productCatalog || [], id, fields)
            : HasatProductCatalog.createProduct(state.productCatalog || [], fields);
          const product = productCatalogEntry(id || fields.name);
          if (product) state.listPrices[product.name] = product.price;
          if (product && product.id === 'prd_oil') state.oilKgPerLiter = product.saleToStockFactor;
          if (!saveState()) { state = previous; return; }
          resetProductForm();
          renderProductCatalog();
          renderProductSelectors();
          renderDraftOrderLines();
          renderAll();
          showToast(id ? 'Ürün tanımı güncellendi; ürün kimliği korundu.' : 'Yeni ürün tanımı oluşturuldu.');
        } catch (error) {
          state = previous;
          showToast(error.message || 'Ürün tanımı kaydedilemedi.');
        }
      });
    }

    document.getElementById('resetProductForm')?.addEventListener('click', resetProductForm);
    const productCatalogRows = document.getElementById('productCatalogRows');
    if (productCatalogRows && !productCatalogRows.dataset.bound) {
      productCatalogRows.dataset.bound = '1';
      productCatalogRows.addEventListener('click', event => {
        const edit = event.target.closest('[data-product-edit]');
        const archive = event.target.closest('[data-product-archive]');
        const restore = event.target.closest('[data-product-restore]');
        if (edit) {
          editProductDefinition(productCatalogEntry(edit.dataset.productEdit));
          return;
        }
        if (archive) {
          const product = productCatalogEntry(archive.dataset.productArchive);
          if (!product || !confirm(product.name + ' arşivlenecek. Geçmiş kayıtlar korunacak; yeni işlemlerde seçilemeyecek. Devam edilsin mi?')) return;
          const previous = structuredClone(state);
          state.productCatalog = HasatProductCatalog.archiveProduct(state.productCatalog, product.id);
          if (!saveState()) { state = previous; return; }
          renderProductCatalog();
          renderProductSelectors();
          renderDraftOrderLines();
          showToast('Ürün arşivlendi; geçmiş kayıtları korunuyor.');
          return;
        }
        if (restore) {
          const product = productCatalogEntry(restore.dataset.productRestore, { includeArchived: true });
          if (!product) return;
          const previous = structuredClone(state);
          try {
            state.productCatalog = HasatProductCatalog.updateProduct(state.productCatalog, product.id, { active: true, archivedAt: null });
            if (!saveState()) { state = previous; return; }
            renderProductCatalog();
            renderProductSelectors();
            renderDraftOrderLines();
            showToast('Ürün yeniden etkinleştirildi.');
          } catch (error) { state = previous; showToast(error.message || 'Ürün etkinleştirilemedi.'); }
        }
      });
    }
    // Bildirim, pencereler, ayrıntı penceresi, sekmeler ve ekranı yenileme (renderAll).

    function showToast(msg, undoable = saveTurnOpen) {
      if (saveFailure) return; // Kaydı reddeden işlem ardından "kaydedildi" diyemez.
      const el = document.getElementById('toast'), undo = undoable && !!undoPoint, text = String(msg || '');
      if (saveTurnOpen) saveTurnToast = text;
      el.textContent = msg;
      el.classList.remove('hidden');
      document.getElementById('undoSaveBtn').classList.toggle('hidden', !undo);
      if (!undo) undoPoint = null;
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => { el.classList.add('hidden'); dropUndo(); }, Math.min(12000, (undo ? 6000 : 2600) + text.length * 35));
    }
    document.getElementById('undoSaveBtn').addEventListener('click', undoLastSave);
    window.addEventListener('storage', event => { if (event.key === STORAGE_KEY || event.key === null) adoptStoredState(); });

    const DIFF_COLLECTIONS=[{key:'productCatalog',label:'Ürün tanımı',name:x=>x.name||x.id||'Ürün'},{key:'orders',label:'Sipariş',name:x=>x.customer||x.product||x.id||'Sipariş'},{key:'procurements',label:'Tedarik',name:x=>(x.batchCode?x.batchCode+' · ':'')+(x.product||'Alım')+' · '+(x.supplier||'Tedarikçi')},{key:'stock',label:'Stok partisi',name:x=>x.batchCode||x.name||x.id||'Stok'},{key:'stockAuditIssues',label:'Stok denetim bulgusu',name:x=>x.title||x.message||x.id||'Stok bulgusu'},{key:'legacyPackagingBalances',label:'Eski ambalaj bakiyesi',name:x=>x.name||x.package||x.id||'Ambalaj bakiyesi'},{key:'customers',label:'Müşteri',name:x=>x.name||x.id||'Müşteri'},{key:'customerGroups',label:'Müşteri grubu',name:x=>x.name||x.id||'Grup'},{key:'consignments',label:'Bayi / konsinye',name:x=>(x.partner||x.location||'Bayi')+' · '+(x.product||'Ürün')},{key:'customerReturns',label:'Ürün iadesi',name:x=>(x.customer||'Müşteri')+' · '+x.summary+' · satıştan düşen '+fmtTRY(x.amount)+(x.refund>0?' · müşteriye geri ödenen '+fmtTRY(x.refund):'')},{key:'wasteLogs',label:'Satış dışı çıkış',name:x=>(x.type||'Çıkış')+' · '+(x.product||x.personName||'Ürün')},{key:'operatingExpenses',label:'İşletme gideri',name:x=>x.name||x.id||'Gider'},{key:'packagingPurchases',label:'Ambalaj alımı',name:x=>x.name||x.id||'Ambalaj'},{key:'packageStockAdjustments',label:'Ambalaj stok hareketi',name:x=>x.name||x.package||x.id||'Ambalaj'},{key:'weeklyClosings',label:'Haftalık kapanış',name:x=>x.week||x.id||'Haftalık kapanış'},{key:'reminders',label:'Hatırlatma',name:x=>x.product||x.groupName||x.id||'Hatırlatma'},{key:'tasks',label:'Görev',name:x=>x.text||x.id||'Görev'},{key:'returnableContainerAssets',label:'İade edilebilir kap',name:x=>x.name||x.id||'Kap'}];
    const DIFF_FIELD_LABELS={lastContactAt:'Son görüşme',stockPool:'Alım günündeki ambalaj adedi',beforeQty:'Alım öncesi stok',beforeCost:'Alım öncesi birim maliyet',harvestYear:'Hasat yılı',acidity:'Asit (%)',fillingDate:'Dolum tarihi',bestBefore:'Son tüketim tarihi',phone:'Telefon',address:'Adres',shipmentId:'Parti kimliği',shipmentName:'Parti alımı',shipmentWeightKg:'Ağırlık (kg)',shipmentFreightManual:'Nakliye payı elle girildi',shipmentOrigins:'Birleştirme geçmişi',customer:'Müşteri',supplier:'Tedarikçi',supplierAdvanceRecipient:'Fazla ödemenin alıcısı',supplierAdvanceConfirmed:'Fazla ödeme teyidi',product:'Ürün',qty:'Miktar',qtyUnit:'Birim',saleTotal:'Sipariş toplamı',goodsCost:'Ham ürün bedeli',shipCost:'Nakliye gideri (hamaliye dahil)',handlingCost:'Nakliye hamaliyesi',pkgCost:'Ambalaj gideri',supplierPaidAmount:'Üreticiye ödenen',supplierAdvanceAmount:'Bilinçli fazla ödeme / avans',supplierAdvanceNote:'Fazla ödeme açıklaması',supplierExtraAmount:'Ek ödeme',supplierExtraStatus:'Ek ödeme kararı',supplierExtraNote:'Ek ödeme açıklaması',paidAmount:'Toplam ödeme',payment:'Ödeme durumu',delivery:'Teslim durumu',date:'Tarih',orderDate:'Sipariş tarihi',procurementDate:'Tedarik tarihi',promisedDate:'Söz verilen teslim tarihi',dueDate:'Vade tarihi',unitPrice:'Birim fiyat',cost:'Birim maliyet',collectedAmount:'Tahsilat',payments:'Tahsilat geçmişi',orderGroupId:'Parçalı teslimat bağlantısı',awaitingDelivery:'Teslim bekliyor',note:'Not',batchName:'Parti adı',batchCode:'Parti kodu',stockQtyAdded:'Parti başlangıç miktarı',stockBatchId:'Stok parti bağlantısı',name:'Ad',amount:'Tutar',partner:'Bayi',sentQty:'Verilen miktar',soldQty:'Satılan miktar',returnedQty:'İade miktarı',paymentTerm:'Vade türü',paidAt:'Ödeme tarihi',discountPct:'İndirim oranı',pkg:'Ambalaj',pkgCount:'Ambalaj adedi',members:'Grup üyeleri',status:'Durum',region:'Bölge',minStockThreshold:'Asgari ürün stoğu',pkgAlertThreshold:'Asgari ambalaj stoğu',lines:'Sipariş kalemleri',stockMovements:'Stok hareketleri',returnedStockMovements:'İade edilen stok hareketleri',movements:'Hareket geçmişi',pkgStock:'Ambalaj stoğu',pkgCosts:'Ambalaj birim maliyeti',listPrices:'Liste fiyatı',calc:'Maliyet hesabı',raw:'Ham ürün',pack:'Ambalaj',label:'Etiket',shipping:'Kargo',price:'Fiyat',ZeytinyağıBulk:'Zeytinyağı (toplu)',shippingCost:'Kargo gideri',deliveryDate:'Teslim tarihi',stockDeducted:'Stoktan düşüldü',saleUnitSnapshot:'Satış birimi',saleToStockFactorSnapshot:'Satış → stok katsayısı',stockUnitSnapshot:'Stok birimi',productId:'Ürün kimliği',customerId:'Müşteri kimliği',procurementId:'Tedarik kimliği',mergeWindowStart:'Birleştirme başlangıcı',mergeWindowEnd:'Birleştirme bitişi',createdAt:'Kayıt zamanı',updatedAt:'Güncelleme zamanı',archivedAt:'Arşivlenme zamanı',active:'Etkin',packages:'Ambalaj tanımları',purchaseUnit:'Alış birimi',saleUnit:'Satış birimi',stockUnit:'Stok birimi',purchaseToStockFactor:'Alış → stok katsayısı',saleToStockFactor:'Satış → stok katsayısı',quantityStep:'Miktar adımı',bulkPrice:'Toplu satış fiyatı',bulkPriceThreshold:'Toplu fiyat eşiği',batchPrefix:'Parti öneki',family:'Ürün ailesi',aliases:'Eski adlar',unit:'Birim',category:'Kategori',supplierAdvanceApplications:'Avans mahsupları',supplierAdvanceAppliedAmount:'Mahsup edilen avans',done:'Tamamlandı',text:'Görev',groupName:'Grup',periodDays:'Tekrar (gün)',nextDate:'Sonraki tarih',type:'Tür',personName:'Kişi',package:'Ambalaj',packageCount:'Ambalaj adedi',stockQty:'Stok karşılığı',total:'Toplam',costImpact:'Maliyet etkisi',productCostImpact:'Ürün maliyeti etkisi',packageCostImpact:'Ambalaj maliyeti etkisi',returnedPackageCount:'İade ambalaj adedi',packageStockDeducted:'Ambalaj stoktan düşüldü',legacyPartialCollectedAmount:'Eski kısmi tahsilat',oilKgPerLiter:'Zeytinyağı katsayısı (kg/L)',currentCustomer:'Müşterideki kişi',returnedAt:'İade tarihi',issuedAt:'Teslim tarihi',activeWeek:'Etkin hafta',dealerName:'Bayi adı',dealerSale:'Bayi satışı'};
    const DIFF_MONEY_FIELDS=/cost|price|amount|total|advance|paid|debt|revenue|profit|balance/i;
    function diffNestedText(key,value){const rows=Array.isArray(value)?value:[];if(!rows.length)return 'boş';if(key==='lines')return rows.map((x,i)=>'Kalem '+(i+1)+': '+String(x.product||'Ürün')+' · '+diffValueText('qty',x.qty)+' '+String(x.qtyUnit||(x.product==='Zeytinyağı'?'L':'kg'))+' · '+diffValueText('unitPrice',x.unitPrice)+' / birim · '+String(x.pkg||'Ambalajsız')+(Number(x.pkgCostSnapshot)>0?' ('+diffValueText('unitPrice',x.pkgCostSnapshot)+')':'')+' · indirim %'+diffValueText('discountPct',x.discountPct)).join(' | ');if(key==='stockMovements'||key==='returnedStockMovements')return rows.map((x,i)=>'Parti '+(i+1)+': '+String(x.batchCode||x.name||x.stockId||x.category||'Stok')+' · '+diffValueText('qty',x.qty)+' · '+diffValueText('cost',x.cost)+' / birim'+(x.procurementDate?' · tedarik '+fmtDate(x.procurementDate):'')).join(' | ');if(key==='payments')return rows.map(x=>(x.date?fmtDate(x.date):'Tarihsiz')+' '+fmtTRY(x.amount)+(x.note?' ('+x.note+')':'')).join(' | ');if(key==='members')return rows.map(String).join(', ');return rows.slice(0,8).map((x,i)=>typeof x==='object'?(String(x.name||x.title||x.message||x.type||x.id||('Kayıt '+(i+1)))+' · '+Object.entries(x).filter(([k])=>k!=='id').slice(0,4).map(([k,v])=>(DIFF_FIELD_LABELS[k]||k)+': '+(v&&typeof v==='object'?'detay değişti':String(v))).join(', ')):String(x)).join(' | ')+(rows.length>8?' · +'+(rows.length-8)+' kayıt':'');}
    function diffValueText(key,value){if(value===null||value===undefined||value==='')return '—';if(typeof value==='boolean')return value?'Evet':'Hayır';if(Array.isArray(value))return diffNestedText(key,value);if(value&&typeof value==='object')return Object.entries(value).map(([k,v])=>(DIFF_FIELD_LABELS[k]||k)+': '+(v&&typeof v==='object'?'detay değişti':String(v))).join(', ');if(typeof value==='number'&&DIFF_MONEY_FIELDS.test(key))return fmtTRY(value);if(typeof value==='number')return value.toLocaleString('tr-TR',{maximumFractionDigits:3});const text=fmtDate(value);return text.length>120?text.slice(0,117)+'…':text;}
    // Bulut (önce) ile bu cihaz (sonra) arasındaki farklar; ok işaretinin solu bulut, sağı bu cihazdır.
    function stateDiffLines(before,after){const rows=[];for(const cfg of DIFF_COLLECTIONS){const oldRows=Array.isArray(before[cfg.key])?before[cfg.key]:[],newRows=Array.isArray(after[cfg.key])?after[cfg.key]:[],keyOf=(item,index)=>String(item&&item.id||'#'+index),oldMap=new Map(oldRows.map((x,i)=>[keyOf(x,i),x])),newMap=new Map(newRows.map((x,i)=>[keyOf(x,i),x]));for(const [id,oldItem] of oldMap){if(!newMap.has(id)){rows.push('Yalnız bulutta: '+cfg.label+' · '+cfg.name(oldItem));continue;}const next=newMap.get(id),fields=[...new Set([...Object.keys(oldItem||{}),...Object.keys(next||{})])].filter(key=>key!=='id'&&JSON.stringify(oldItem?.[key])!==JSON.stringify(next?.[key]));if(!fields.length)continue;const details=fields.map(key=>{const label=DIFF_FIELD_LABELS[key]||key,oldVal=oldItem?.[key],newVal=next?.[key];return label+': '+diffValueText(key,oldVal)+' → '+diffValueText(key,newVal);});rows.push('Farklı: '+cfg.label+' · '+cfg.name(next)+' · '+details.join(' · '));}for(const [id,newItem] of newMap)if(!oldMap.has(id))rows.push('Yalnız bu cihazda: '+cfg.label+' · '+cfg.name(newItem));}const mapKeys=['pkgStock','pkgCosts','listPrices','calc'];for(const key of mapKeys){const oldMap=before[key]&&typeof before[key]==='object'?before[key]:{},newMap=after[key]&&typeof after[key]==='object'?after[key]:{};for(const name of new Set([...Object.keys(oldMap),...Object.keys(newMap)])){if(JSON.stringify(oldMap[name])===JSON.stringify(newMap[name]))continue;rows.push('Farklı: '+(DIFF_FIELD_LABELS[key]||key)+' · '+(DIFF_FIELD_LABELS[name]||name)+': '+diffValueText(key==='pkgStock'?'qty':'cost',oldMap[name])+' → '+diffValueText(key==='pkgStock'?'qty':'cost',newMap[name]));}}const handled=new Set([...DIFF_COLLECTIONS.map(x=>x.key),...mapKeys]);for(const key of new Set([...Object.keys(before),...Object.keys(after)])){if(handled.has(key)||!DIFF_FIELD_LABELS[key])continue;const oldVal=before[key],newVal=after[key];if(JSON.stringify(oldVal)===JSON.stringify(newVal))continue;if((oldVal&&typeof oldVal==='object')||(newVal&&typeof newVal==='object'))continue;rows.push('Farklı: '+DIFF_FIELD_LABELS[key]+': '+diffValueText(key,oldVal)+' → '+diffValueText(key,newVal));}return rows;}
    // Bildirim, alt menünün gerçek yüksekliğine göre yerleşir (menü açılınca veya yazı büyüyünce de).
    function bindBottomDock(){
      const nav=document.querySelector('header.sticky > div:nth-child(2)');
      if(typeof ResizeObserver==='undefined'||!nav)return;
      const measure=()=>document.documentElement.style.setProperty('--dock-h',nav.offsetHeight+'px');
      new ResizeObserver(measure).observe(nav,{box:'border-box'});measure();
    }
    bindBottomDock();
    // Pencereler: Escape en üsttekini kapatır, Sekme tuşu pencerenin içinde kalır, kapanınca odak geri döner.
    const DISMISSIBLE_MODALS=['dashboardDetailModal','formDialog','customerModal','cloudModal'];
    let modalReturnFocus=null;
    function setModalOpen(id,open){
      const box=document.getElementById(id);if(!box)return;
      if(open&&box.classList.contains('hidden')&&!DISMISSIBLE_MODALS.some(other=>other!==id&&openModal()===other))modalReturnFocus=document.activeElement;
      box.classList.toggle('hidden',!open);box.classList.toggle('flex',open);
      if(open)(box.querySelector?.('[data-autofocus]')||box.querySelector?.('input:not([type=hidden]):not(.hidden),select,button'))?.focus?.();
      else{modalReturnFocus?.focus?.();modalReturnFocus=null;if(id==='formDialog'&&formDialogSpec?.onClose){const closed=formDialogSpec.onClose;formDialogSpec.onClose=null;closed();}}
    }
    function openModal(){return DISMISSIBLE_MODALS.find(id=>{const box=document.getElementById(id);return box&&!box.classList.contains('hidden');});}
    document.addEventListener('keydown',event=>{
      const id=openModal();if(!id)return;
      if(event.key==='Escape'){event.preventDefault();setModalOpen(id,false);return;}
      if(event.key!=='Tab')return;
      const box=document.getElementById(id),items=[...box.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex="0"]')].filter(node=>!node.disabled&&node.offsetParent!==null);
      if(!items.length)return;
      const first=items[0],last=items[items.length-1],inside=box.contains(document.activeElement);
      if(event.shiftKey&&(!inside||document.activeElement===first)){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&(!inside||document.activeElement===last)){event.preventDefault();first.focus();}
    });
    ['customerModal','cloudModal','formDialog'].forEach(id=>document.getElementById(id)?.addEventListener('mousedown',event=>{if(event.target===event.currentTarget)setModalOpen(id,false);}));

    /* Kayıt düzeltme penceresi. Alanlar tek ekranda toplanır; hesaplama ve doğrulama, yanıtları
       ask(etiket, varsayılan, anahtar) ile isteyen mevcut düzeltme akışında kalır. */
    let formDialogSpec=null;
    function formDialogValues(){
      const values={};
      formDialogSpec.fields.forEach(field=>{const input=document.getElementById('formDialogField_'+field.key);values[field.key]=input?input.value:String(field.value??'');});
      return values;
    }
    function renderFormDialogFields(values){
      const host=document.getElementById('formDialogFields');
      host.innerHTML=formDialogSpec.fields.map(field=>{
        if(field.visible&&!field.visible(values))return '';
        const id='formDialogField_'+field.key,css='mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white';
        if(field.type==='note')return '<div class="sm:col-span-2 rounded-xl border bg-white p-4 text-sm">'+field.lines(values).map(text=>'<p>'+escapeHtml(text)+'</p>').join('')+'</div>';
        let control;
        if(field.type==='select'){
          const options=field.options(values);
          if(!options.some(option=>String(option.value)===String(values[field.key])))values[field.key]=options.length?String(options[0].value):'';
          control='<select '+'id="'.concat(id)+'" class="'+css+'">'+options.map(option=>'<option value="'+escapeHtml(option.value)+'"'+(String(option.value)===String(values[field.key])?' selected':'')+'>'+escapeHtml(option.label)+'</option>').join('')+'</select>';
        }else control='<input '+'id="'.concat(id)+'" type="'+(field.type||'text')+'"'+(field.type==='number'?' inputmode="decimal" min="'+(field.min??0)+'" step="'+(field.step?field.step(values):'any')+'"':'')+(field.required===false?'':' required')+' value="'+escapeHtml(values[field.key]??'')+'" class="'+css+'" />';
        const label=typeof field.label==='function'?field.label(values):field.label;
        return (field.section?'<p class="sm:col-span-2 pt-2 border-t text-sm font-semibold">'+escapeHtml(field.section)+'</p>':'')+'<label class="text-xs text-[#60675e]'+(field.wide?' sm:col-span-2':'')+'">'+escapeHtml(label)+control+'</label>';
      }).join('');
    }
    function openFormDialog(spec){
      formDialogSpec=spec;
      document.getElementById('formDialogTitle').textContent=spec.title;
      document.getElementById('formDialogIntro').textContent=spec.intro||'';
      document.getElementById('formDialogSubmit').textContent=spec.submitLabel||'Kaydet';
      const alternate=document.getElementById('formDialogAlternate');
      alternate.classList.toggle('hidden',!spec.alternate);alternate.textContent=spec.alternate?spec.alternate.label:'';
      renderFormDialogFields(Object.fromEntries(spec.fields.map(field=>[field.key,String(field.value??'')])));
      setModalOpen('formDialog',true);
    }
    // Gerçek sayfa dışında (testlerde) aynı akış tarayıcı soru kutularıyla çalışır.
    function editWithDialog(spec,apply){
      if(typeof HTMLElement==='undefined'){apply((label,fallback)=>prompt(label,fallback));return;}
      openFormDialog({...spec,onSubmit:values=>apply((label,fallback,key)=>key in values?String(values[key]):fallback)});
    }
    document.getElementById('formDialogFields')?.addEventListener('change',event=>{
      if(!formDialogSpec||event.target.tagName!=='SELECT')return;
      const id=event.target.id;
      const values=formDialogValues();
      formDialogSpec.onChange?.(id.replace('formDialogField_',''),values);
      renderFormDialogFields(values);
      document.getElementById(id)?.focus?.();
    });
    document.getElementById('formDialogForm')?.addEventListener('submit',event=>{
      event.preventDefault();
      if(formDialogSpec&&formDialogSpec.onSubmit(formDialogValues())===true)setModalOpen('formDialog',false);
    });
    document.getElementById('formDialogAlternate')?.addEventListener('click',()=>formDialogSpec?.alternate?.run());
    document.getElementById('formDialogClose')?.addEventListener('click',()=>setModalOpen('formDialog',false));
    document.getElementById('formDialogCancel')?.addEventListener('click',()=>setModalOpen('formDialog',false));
    function switchTab(tabName) {
      const validTabs = Array.from(document.querySelectorAll('[role="tab"]')).map(btn => btn.dataset.tab);
      if (!validTabs.includes(tabName)) tabName = 'overview';
      try { localStorage.setItem('hasatdefter_active_tab', tabName); } catch (_) {}
      document.querySelectorAll('[role="tab"]').forEach(btn => {
        btn.setAttribute('aria-selected', String(btn.dataset.tab === tabName));
      });
      const activeTab = document.querySelector('[role="tab"][aria-selected="true"]');
      document.getElementById('pageTitle').textContent = activeTab?.querySelector?.('.nav-long')?.textContent || 'HasatDefter';
      document.getElementById('pageDate').textContent = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
      document.getElementById('navMoreBtn').classList.toggle('is-current', !!activeTab && !activeTab.hasAttribute?.('data-primary'));
      const panelGroups = {
        overview: ['today', 'overview'],
        orders: ['orders'],
        customers: ['customers'],
        products: ['products'],
        stock: ['stock', 'non-sales'],
        procurement: ['procurement'],
        packaging: ['packaging'],
        'cost-management': ['calculator', 'cost-management'],
        tasks: ['tasks', 'reminders'],
        reports: ['smart-analysis']
      };
      const visiblePanels = new Set(panelGroups[tabName] || [tabName]);
      ['today', 'overview', 'stock', 'procurement', 'orders', 'customers', 'products', 'packaging', 'calculator', 'tasks', 'reminders', 'non-sales', 'cost-management', 'smart-analysis'].forEach(name => {
        document.getElementById('panel-' + name).classList.toggle('hidden', !visiblePanels.has(name));
      });
      document.querySelector('[role="tab"][aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
      if (tabName === 'customers') renderCustomers();
      if (tabName === 'products') renderProductCatalog();
      if (tabName === 'packaging' || tabName === 'cost-management') renderCostManagement();
      if (tabName === 'reports') renderAnalyticsCenter();
    }


    // Her bölüm kendi dosyasında çizilir; burada yalnız sıra durur.
    function renderAll() {
      const alerts = HasatLogic.stockAlerts(state);
      renderPackageAlertLimit();
      syncOilFactorInput();
      renderWeeklyPreview();
      renderToday();
      if (!document.getElementById('panel-customers')?.classList.contains('hidden')) renderCustomers();
      updateCloudUI();
      if (!document.getElementById('panel-smart-analysis')?.classList.contains('hidden')) renderAnalyticsCenter();
      renderOverviewCards(alerts);
      renderStockPanel(alerts);
      renderCalculator();
      renderTasks();
      renderSalesFinancialSummary();
    }


    // Dashboard detail drill-down: read-only presentation, no business data mutation.
    function openDashboardDetail(title, rows, heroPattern) {
      const modal = document.getElementById('dashboardDetailModal');
      if (!modal) return;
      if (!modal.dataset.closeBound) {
        modal.addEventListener('click', event => { if (event.target === modal || event.target.closest('[data-close-dashboard-detail]')) closeDashboardDetail(); });
        modal.dataset.closeBound = '1';
      }
      document.getElementById('dashboardDetailTitle').textContent = fmtDate(title);
      const items = (rows && rows.length ? rows : ['Gösterilecek ayrıntı bulunamadı.']).map(detailRow);
      const lead = heroPattern ? items.findIndex(item => heroPattern.test(item.label || '')) : -1;
      if (lead >= 0) { const [first] = items.splice(lead, 1); items.unshift({ hero: first.value, label: first.label }); }
      document.getElementById('dashboardDetailRows').replaceChildren(...items.map(detailNode));
      setModalOpen('dashboardDetailModal', true);
    }
    // Düz metin satırlarını ("Etiket: değer", "ad · bilgi · tutar") tek görünüm biçimine çevirir; nesneler olduğu gibi geçer.
    function detailRow(row) {
      if (row && typeof row === 'object') return row;
      const text = fmtDate(row).trim(), parts = text.replace(/^• /, '').split(' · ');
      if (/^\d+\. \[/.test(text)) return { text };
      if (/^[^·:]{1,60}:$/.test(text)) return { section: text.slice(0, -1) };
      const pair = parts[0].match(/^([^:]{1,60}): (.+)$/);
      if (pair && pair[1] !== 'Not') return { label: pair[1], value: [pair[2], ...parts.slice(1)].join(' · ') };
      if (parts.length < 2) return { note: text.replace(/^Not: /, '') };
      const total = parts.findIndex(part => part.includes(' = '));
      if (total > 0) { const [sum, value] = parts[total].split(' = '); parts.splice(total, 1, sum); return { label: parts[0], sub: parts.slice(1).join(' · '), value }; }
      let at = parts.findIndex(part => part.includes('₺'));
      if (at < 0) at = parts.findIndex(part => /^-?[\d.,]+ (kg|L|adet)$/.test(part));
      const value = at > 0 ? parts.splice(at, 1)[0] : '';
      const name = Math.max(0, parts.findIndex(part => !/^(\d\d\.\d\d\.\d{4}|Tarihsiz|Tarih yok)$/.test(part) && !/^(kâr |maliyet eksik)/.test(part)));
      return { label: parts.splice(name, 1)[0], sub: parts.join(' · '), value };
    }
    function detailNode(row) {
      const make = (tag, className, text) => { const node = document.createElement(tag); node.className = className; if (text !== undefined && text !== '') node.textContent = fmtDate(text); return node; };
      if (row.hero !== undefined) {
        const box = make('div', 'dd-hero');
        box.append(make('p', 'dd-hero-label', row.label), make('p', 'dd-hero-value' + (String(row.hero).length > 18 ? ' is-long' : ''), row.hero));
        if (row.sub) box.append(make('p', 'dd-hero-sub', row.sub));
        if (Number.isFinite(row.share)) box.append(detailShare(row.share));
        return box;
      }
      if (row.section) { const head = make('h3', 'dd-section', row.section); if (row.value) head.append(make('span', '', row.value)); return head; }
      if (row.note || row.text) return make('p', row.text ? 'dd-text' : 'dd-note' + (row.tone ? ' is-' + row.tone : ''), row.note || row.text);
      const value = String(row.value ?? ''), line = make(row.items ? 'summary' : 'div', 'dd-row' + (row.tone ? ' is-' + row.tone : '') + (value.length > 34 ? ' is-stacked' : ''));
      const name = make('span', 'dd-name', row.label);
      if (row.sub) name.append(make('small', '', row.sub));
      line.append(name, make('span', 'dd-value', value));
      if (Number.isFinite(row.share)) line.append(detailShare(row.share));
      if (!row.items) return line;
      const group = make('details', 'dd-group'), list = make('div', 'dd-items');
      list.append(...row.items.map(detailNode));
      group.append(line, list);
      return group;
    }
    function detailShare(share) {
      const bar = document.createElement('i'), fill = document.createElement('b');
      bar.className = 'dd-share'; fill.style.width = Math.min(100, Math.max(0, share)).toFixed(1) + '%'; bar.append(fill);
      return bar;
    }
    function closeDashboardDetail() {
      setModalOpen('dashboardDetailModal', false);
    }
    // Event bindings
    function setNavOpen(open) {
      document.getElementById('mainNav').classList.toggle('is-open', open);
      document.getElementById('navMoreBtn').setAttribute('aria-expanded', String(open));
    }
    // Bugün ve Genel Bakış: kartlar, aranacak müşteriler, ürün kârlılığı.

    function renderKpiTrendSparklines() {
      const delivered = salesOrders();
      const monday = date => { const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); const day = (d.getDay()+6)%7; d.setDate(d.getDate()-day); d.setHours(0,0,0,0); return d; };
      const currentWeek = monday(new Date());
      const buckets = Array.from({length:6},(_,i)=>({start:new Date(currentWeek.getTime()-(5-i)*7*86400000),revenue:0,profit:0,complete:true}));
      delivered.forEach(order=>{
        const date=new Date(HasatLogic.saleDateKey(order)+'T12:00:00');
        if(!Number.isFinite(date.getTime())) return;
        const week=monday(date), index=buckets.findIndex(b=>b.start.getTime()===week.getTime());
        if(index<0)return;
        buckets[index].revenue+=Number(order.saleTotal)||0;
        const profit=computeOrderNetProfit(order);
        if(profit.net===null){buckets[index].complete=false;} else buckets[index].profit+=Number(profit.net)||0;
      });
      const draw=(id,values,color)=>{
        const svg=document.getElementById(id);if(!svg)return;
        if(!values.length||values.every(v=>v===0)){svg.innerHTML='<path d="M2 20 L118 20" stroke="#cbd5c8" stroke-width="1.5" fill="none"/>';return;}
        const min=Math.min(0,...values),max=Math.max(1,...values),range=max-min||1;
        const points=values.map((v,i)=>(4+i*112/(values.length-1||1))+','+(20-((v-min)/range)*16)).join(' ');
        svg.innerHTML='<polyline points="'+points+'" fill="none" stroke="'+color+'" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>';
      };
      draw('kpiRevenueSpark',buckets.map(b=>b.revenue),'#5f7f3e');
      draw('kpiProfitSpark',buckets.map(b=>b.profit),'#c09a61');
      draw('kpiMarginSpark',buckets.map(b=>b.revenue>0&&b.complete?b.profit/b.revenue*100:0),'#86a9bd');
      const trend=(id,values,complete=true,points=false)=>{
        const el=document.getElementById(id);if(!el)return;
        // Süren hafta henüz tamamlanmadığı için son iki tamamlanmış hafta karşılaştırılır.
        const a=values[values.length-3]||0,b=values[values.length-2]||0;
        el.title='Son tamamlanan hafta, bir önceki haftayla karşılaştırılır.';
        if(!complete){el.textContent='Eksik maliyet';return;}
        if(a===0&&(b===0||!points)){el.textContent='Son 6 hafta';return;}
        const pct=points?b-a:(b-a)/Math.abs(a)*100;
        el.textContent=(pct>0?'↑ ':pct<0?'↓ ':'→ ')+(points?fmtNum(Math.abs(pct),1)+' puan':fmtPct(Math.abs(pct)));
        el.className='whitespace-nowrap text-xs '+(pct>0?'text-olive-700':pct<0?'text-amber-700':'text-[#69766d]');
      };
      trend('kpiRevenueTrend',buckets.map(b=>b.revenue));
      trend('kpiProfitTrend',buckets.map(b=>b.profit),buckets.slice(-3,-1).every(b=>b.complete));
      trend('kpiMarginTrend',buckets.map(b=>b.revenue>0&&b.complete?b.profit/b.revenue*100:0),buckets.slice(-3,-1).every(b=>b.complete),true);
    }
    function dashboardDetailRows(key) {
      const money = value => fmtTRY(Number(value) || 0);
      const metrics = HasatLogic.calculateSalesFinancials(HasatLogic.salesRecords(state), state.operatingExpenses || [], state.wasteLogs || []);
      const { products: lowProducts, packages: lowPackages } = HasatLogic.stockAlerts(state);
      if (key === 'lowStock' || key === 'tasks') {
        const productMin = Number(state.minStockThreshold) || 0, packageMin = Number(state.pkgAlertThreshold) || 0, openTasks = (state.tasks || []).filter(task => !task.done);
        const low = [
          { section: 'Azalan ürünler' },
          ...(lowProducts.length ? lowProducts.map(item => ({ label: item.name, value: item.qty > 0 ? fmtNum(item.qty) + ' ' + item.unit : 'Bitti', tone: 'warn' })) : [{ note: 'Kritik seviyede ürün stoğu yok.' }]),
          { section: 'Azalan ambalajlar' },
          ...(lowPackages.length ? lowPackages.map(item => ({ label: item.name, value: fmtNum(item.qty) + ' adet', tone: 'warn' })) : [{ note: 'Kritik seviyede ambalaj stoğu yok.' }]),
          { note: 'Uyarı sınırı: ürünlerde ' + fmtNum(productMin) + ', ambalajlarda ' + fmtNum(packageMin) + ' adet ve altı. Ürünün bütün partileri birlikte sayılır; hiç kullanılmamış ambalajlar listelenmez.' }
        ];
        const lowCount = lowProducts.length + lowPackages.length;
        if (key === 'lowStock') return [{ hero: String(lowCount), label: 'Kritik stok uyarısı', sub: lowProducts.length + ' ürün, ' + lowPackages.length + ' ambalaj' }, ...low];
        return [{ hero: String(openTasks.length), label: 'Açık görev', sub: lowCount + ' kritik stok uyarısı' }, { section: 'Görevler' },
          ...(openTasks.length ? openTasks.map(task => ({ text: task.text })) : [{ note: 'Açık görev bulunmuyor.' }]), ...low];
      }
      if (key === 'stockValue') {
        const groups = new Map(), batches = (state.stock || []).filter(item => Number(item.qty)), worth = item => (Number(item.qty) || 0) * (Number(item.cost) || 0);
        batches.forEach(item => { const name = String(item.category || item.name || 'Belirtilmemiş'); groups.set(name, [...(groups.get(name) || []), item]); });
        const packages = Object.entries(state.pkgStock || {}).filter(([, qty]) => Number(qty)).map(([name, qty]) => ({ name, qty: Number(qty), cost: Number((state.pkgCosts || {})[name]) || 0 })).sort((a, b) => b.qty * b.cost - a.qty * a.cost);
        const productTotal = batches.reduce((sum, item) => sum + worth(item), 0), packageTotal = packages.reduce((sum, item) => sum + item.qty * item.cost, 0), total = productTotal + packageTotal;
        const share = value => total > 0 ? value / total * 100 : 0, amount = item => fmtNum(item.qty) + ' ' + (item.unit || 'kg') + ' × ' + money(item.cost);
        const empty = (state.stock || []).length - batches.length;
        return [
          { hero: money(total), label: 'Bugünkü toplam', sub: 'Ürün ' + money(productTotal) + ' · Ambalaj ' + money(packageTotal) },
          { section: 'Ürünler' },
          ...[...groups].map(([name, items]) => ({ name, items, value: items.reduce((sum, item) => sum + worth(item), 0) })).sort((a, b) => b.value - a.value).map(group => ({
            label: group.name, value: money(group.value), share: share(group.value),
            sub: group.items.length > 1 ? group.items.length + ' parti · ' + fmtNum(group.items.reduce((sum, item) => sum + Number(item.qty), 0)) + ' ' + (group.items[0].unit || 'kg') : amount(group.items[0]),
            ...(group.items.length > 1 ? { items: group.items.map(item => ({ label: item.name, sub: amount(item), value: money(worth(item)) })) } : {})
          })),
          ...(batches.length ? [] : [{ note: 'Stokta ürün yok.' }]),
          { section: 'Ambalaj' },
          packages.length ? { label: 'Ambalaj stoğu', sub: packages.length + ' çeşit', value: money(packageTotal), share: share(packageTotal), items: packages.map(item => ({ label: item.name, sub: fmtNum(item.qty) + ' adet' + (item.cost ? ' × ' + money(item.cost) : ' · birim maliyeti girilmemiş'), value: money(item.qty * item.cost) })) } : { note: 'Stokta ambalaj yok.' },
          { note: 'Değerler kayıtlı birim maliyetlerle hesaplanır.' + (empty > 0 ? ' Stoğu biten ' + empty + ' parti gösterilmez.' : '') }
        ];
      }
      if (key === 'netProfit' || key === 'margin') {
        const less = value => value ? '− ' + money(value) : money(0), net = metrics.netProfit === null ? 'Eksik maliyet' : money(metrics.netProfit);
        const pct = metrics.profitMarginPct === null ? '—' : fmtPct(metrics.profitMarginPct, 2);
        return [
          key === 'margin' ? { hero: pct, label: 'Net kâr marjı', sub: metrics.profitMarginPct === null ? '' : 'Her 100 TL satıştan kalan: ' + money(metrics.profitMarginPct) }
            : { hero: net, label: 'Net kâr', sub: 'Net kâr marjı ' + pct },
          ...(metrics.incompleteCostOrders ? [{ note: metrics.incompleteCostOrders + ' satışın maliyeti eksik olduğu için net kâr kesinleşmedi.', tone: 'warn' }] : []),
          { section: 'Hesabın dökümü' },
          { label: 'Satış cirosu', sub: metrics.deliveredOrderCount + ' teslim edilmiş sipariş' + (metrics.consignmentSaleCount ? ' ve bayi konsinye satışı (' + money(metrics.consignmentRevenue) + ')' : ''), value: money(metrics.revenue) },
          { label: 'Ürün maliyeti', value: less(metrics.productCost) },
          { label: 'Ambalaj', value: less(metrics.packageCost) },
          { label: 'Satış nakliyesi', value: less(metrics.shippingCost) },
          { label: 'Satış kârı', value: metrics.salesProfit === null ? 'Hesaplanamıyor' : money(metrics.salesProfit), tone: 'sum' },
          { label: 'İşletme giderleri', value: less(metrics.operatingExpenseTotal) },
          { label: 'Fire, hediye, numune', value: less(metrics.wasteCost) },
          { label: 'Net kâr', value: net, tone: 'total' },
          ...(metrics.estimatedCostSales ? [{ note: metrics.estimatedCostSales + ' bayi satışında stok partisi kayıtlı değil; ürün maliyeti alış ortalamasıyla hesaplandı.' }] : [])
        ];
      }
      if (key === 'revenue') return [
        { hero: money(metrics.revenue), label: 'Teslim edilen satışlar', sub: metrics.deliveredOrderCount + ' sipariş' + (metrics.consignmentSaleCount ? ', ' + metrics.consignmentSaleCount + ' bayi satışı' : '') + (metrics.revenue > 0 ? ' · ' + fmtPct(metrics.collected / metrics.revenue * 100) + ' tahsil edildi' : ''), share: metrics.revenue > 0 ? metrics.collected / metrics.revenue * 100 : 0 },
        ...(metrics.consignmentSaleCount ? [{ label: 'Bayi konsinye satışı', sub: 'Yukarıdaki tutara dahil', value: money(metrics.consignmentRevenue) }] : []),
        { label: 'Tahsil edilen', value: money(metrics.collected) },
        { label: 'Kalan alacak', value: money(metrics.receivable), tone: 'total' },
        { section: 'Henüz teslim edilmeyenler' },
        { label: 'Sipariş tutarı', value: money(metrics.undeliveredValue) },
        { label: 'Önceden alınan ödeme', value: money(metrics.advanceCollected) },
        { note: 'Teslim edilmeyen siparişler ciroya ve alacağa katılmaz.' }
      ];
      return [];
    }

    document.addEventListener('click',event=>{
      const orderButton=event.target.closest('[data-order-detail]');
      if(orderButton){event.preventDefault();showOrderDashboardDetail(orderButton.dataset.orderDetail);return;}
      const batchRow=event.target.closest('[data-stock-batch]');
      if(batchRow){showStockBatchDetail(batchRow.dataset.stockBatch);}
    });
    document.addEventListener('keydown',event=>{
      if((event.key==='Enter'||event.key===' ')&&event.target.matches('[data-stock-batch]')){event.preventDefault();event.target.click();}
    });
    function showProductDashboardDetail(productName) {
      const rows = HasatLogic.aggregateProductProfitability(
        salesOrders(), state.operatingExpenses || [], state.wasteLogs || [], state.pkgCosts || {}, state.productCatalog || []
      );
      const row = rows.find(item => item.productId === productName || item.product === productName);
      if (!row) return openDashboardDetail(productName, ['Bu ürün için kârlılık kaydı bulunamadı.']);
      const orders = salesOrders().filter(order =>
        (Array.isArray(order.lines) ? order.lines : [order]).some(line => {
          const product = productCatalogEntry(line.productId || line.product, { includeArchived: true });
          return row.productId ? (line.productId === row.productId || product?.id === row.productId) :
            String(line.product || order.product || '') === row.product;
        }));
      const totalCost = Number(row.totalCost);
      const complete = row.profit !== null && Number.isFinite(Number(row.profit));
      openDashboardDetail(row.product + ' · genel kârlılık parametreleri', [
        'Satılan miktar: ' + Number(row.quantity || 0).toLocaleString('tr-TR',{maximumFractionDigits:2}),
        'Satış: ' + saleCountText(orders),
        'Toplam ciro: ' + fmtTRY(row.revenue),
        'Ürün maliyeti: ' + fmtTRY(row.productCost),
        'Ambalaj gideri: ' + fmtTRY(row.packageCost),
        'Satış nakliyesi: ' + fmtTRY(row.shippingCost),
        'İşletme gideri payı: ' + fmtTRY(row.operatingCost),
        'Fire / hediye / numune maliyeti: ' + fmtTRY(row.wasteCost),
        'Toplam maliyet: ' + (complete ? fmtTRY(totalCost) : 'Eksik maliyet nedeniyle kesinleştirilemiyor'),
        'Toplam kâr: ' + (complete ? fmtTRY(row.profit) : 'Eksik maliyet nedeniyle hesaplanamıyor'),
        'Birim kâr: ' + (row.unitProfit === null ? '—' : fmtTRY(row.unitProfit)),
        'Kâr / maliyet: ' + (row.profitOnCostPct === null ? '—' : fmtPct(row.profitOnCostPct, 2)),
        'Net kâr marjı: ' + (row.marginPct === null ? '—' : fmtPct(row.marginPct, 2)),
        'Ciro içindeki payı: ' + fmtPct(row.revenueSharePct, 2),
        'Maliyet veri durumu: ' + (complete ? 'Tam' : 'Eksik maliyet / doğrulama gerekli'),
        'Not: Bu pencere yalnızca toplulaştırılmış parametreleri gösterir; sipariş bazında kayıt listesi içermez.'
      ], /^Toplam kâr$/);
    }

    document.addEventListener('click', event => {
      const detail = event.target.closest('[data-dashboard-detail]');
      if (detail) {
        event.preventDefault();
        const key = detail.dataset.dashboardDetail;
        const titles = {stockValue:'Toplam stok değeri',netProfit:'Gerçekleşen net kâr',margin:'Gerçekleşen net kâr marjı',tasks:'Açık görevler ve kritik stoklar',lowStock:'Kritik stok uyarıları',revenue:'Satış cirosu, tahsilat ve alacak'};
        openDashboardDetail(titles[key] || 'Gösterge ayrıntısı', dashboardDetailRows(key));
        return;
      }
      const productRow = event.target.closest('[data-product-detail]');
      if (productRow) { showProductDashboardDetail(productRow.dataset.productDetail); return; }
    });
    document.addEventListener('keydown', event => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-dashboard-detail], [data-product-detail]')) {
        event.preventDefault();
        event.target.click();
      }
    });

    function renderOverviewCards(alerts) {
      const openTasks = state.tasks.filter(t => !t.done), { products: rawStockVal, packages: pkgCatalogVal } = stockWorth();
      const totalStockVal = rawStockVal + pkgCatalogVal;
      document.getElementById('kpiStockValue').textContent = fmtTRY(totalStockVal);
      const supplierDebt = (state.procurements || []).reduce((a, p) => {
        return a + getSupplierPayable(p);
      }, 0);
      const legacyProcurementBalance = (state.procurements || []).reduce((sum, p) => sum + getLegacyUnallocatedBalance(p), 0);
      const supplierAdvanceTotal = (state.procurements || []).reduce((sum, p) => sum + getSupplierAdvance(p), 0);
      document.getElementById('kpiStockMeta').textContent = [state.stock.filter(item => Number(item.qty) > 0.0005).length + ' parti stokta',
        ...[['Üretici borcu', supplierDebt], ['Tedarikçi avansı', supplierAdvanceTotal], ['Eski kayıt bakiyesi', legacyProcurementBalance]].filter(([, value]) => Math.abs(value) >= 0.005).map(([label, value]) => label + ': ' + fmtTRY(value))].join(' · ');
      const actualMetrics = HasatLogic.calculateSalesFinancials(
        HasatLogic.salesRecords(state), state.operatingExpenses || [], state.wasteLogs || []
      );
      document.getElementById('kpiProfitMeta').textContent = actualMetrics.costDataComplete
        ? `Kayıtlı gider + fire: ${fmtTRY(actualMetrics.operatingExpenseTotal + actualMetrics.wasteCost)}`
        : `${actualMetrics.incompleteCostOrders} satışta maliyet eksiği`;
      document.getElementById('kpiNetProfit').textContent = actualMetrics.netProfit === null
        ? 'Hesaplanamıyor' : fmtTRY(actualMetrics.netProfit);
      document.getElementById('kpiMargin').textContent = actualMetrics.profitMarginPct === null
        ? '—' : fmtPct(actualMetrics.profitMarginPct);
      document.getElementById('kpiBreakEven').textContent = actualMetrics.costDataComplete
        ? `Satış kârı: ${fmtTRY(actualMetrics.salesProfit)}`
        : 'Maliyet kayıtlarını tamamlayın';
      document.getElementById('kpiOpenTasks').textContent = String(openTasks.length);
      const totalRevenue = actualMetrics.revenue, collected = actualMetrics.collected;
      const remainingReceivable = Math.max(0, totalRevenue - collected);
      document.getElementById('kpiRevenue').textContent = fmtTRY(totalRevenue);
      document.getElementById('kpiCollected').textContent = `Tahsilat: ${fmtTRY(collected)} · Kalan: ${fmtTRY(remainingReceivable)}`;
      document.getElementById('kpiLowStock').textContent = `${alerts.products.length + alerts.packages.length} kritik stok uyarısı`;
      const stockComposition=document.getElementById('kpiStockComposition');
      if(stockComposition){const raw=Math.max(0,rawStockVal),total=raw+Math.max(0,pkgCatalogVal),pct=total>0?raw/total*100:100;stockComposition.innerHTML='<div class="h-full bg-[#5f7f3e] rounded-full" style="width:'+pct.toFixed(1)+'%"></div>';stockComposition.title='Ürün stok değeri '+fmtTRY(raw)+' · Ambalaj stok değeri '+fmtTRY(pkgCatalogVal);}
      renderKpiTrendSparklines();

      document.getElementById('overviewStockList').innerHTML = state.stock.filter(item => Number(item.qty) > 0.0005).slice(0, 4).map(item => `
        <div class="py-2.5 flex items-center justify-between text-sm">
          <div>
            <p class="font-medium">${escapeHtml(fmtDate(item.name))}</p>
            <p class="text-xs text-[#60675e]">${escapeHtml(item.category)} · ${fmtNum(item.qty)} ${escapeHtml(item.unit || 'kg')}</p>
          </div>
          <span class="font-semibold">${fmtTRY(item.qty * item.cost)}</span>
        </div>
      `).join('');

      document.getElementById('overviewTaskList').innerHTML = openTasks.slice(0, 4).map(t => `
        <div class="py-2.5 flex items-center gap-2.5 text-sm">
          <span class="w-2 h-2 rounded-full bg-amberwarm-600 shrink-0"></span>
          <span class="truncate">${escapeHtml(t.text)}</span>
        </div>
      `).join('') || '<p class="py-3 text-sm text-[#60675e]">Tüm görevler tamamlandı.</p>';
    }

    function renderSalesFinancialSummary() {
      const productRows = HasatLogic.aggregateProductProfitability(
        salesOrders(), state.operatingExpenses || [], state.wasteLogs || [], state.pkgCosts || {}, state.productCatalog || []
      );
      const productBody = document.getElementById('productProfitabilityBody');
      if (productBody) {
        productBody.innerHTML = productRows.map(row => {
          const unit = row.saleUnit || (row.product === 'Zeytinyağı' ? 'L' : 'kg');
          const qty = `${Number(row.quantity).toLocaleString('tr-TR',{minimumFractionDigits:0,maximumFractionDigits:2})} ${unit}`;
          const profit = row.profit === null ? 'Maliyet eksik' : fmtTRY(row.profit);
          const unitProfit = row.unitProfit === null ? '—' : `${fmtTRY(row.unitProfit)} / ${unit}`;
          const profitOnCost = row.profitOnCostPct === null ? '—' : fmtPct(row.profitOnCostPct, 1);
          const margin = row.marginPct === null ? '—' : fmtPct(row.marginPct, 1);
          return `<tr data-product-detail="${escapeHtml(row.productId || row.product)}" tabindex="0" role="button" class="cursor-pointer hover:bg-[#f7f8f4]"><td class="font-semibold whitespace-nowrap">${escapeHtml(row.product)}</td><td class="text-right whitespace-nowrap">${qty}</td><td class="text-right whitespace-nowrap">${fmtTRY(row.revenue)}</td><td class="text-right whitespace-nowrap">${unitProfit}</td><td class="text-right font-semibold whitespace-nowrap">${profit}</td><td class="text-right whitespace-nowrap">${profitOnCost}</td><td class="text-right whitespace-nowrap">${margin}</td></tr>`;
        }).join('') || '<tr><td colspan="7" class="py-4 text-center text-[#69766d]">Henüz teslim edilmiş satış bulunmuyor.</td></tr>';
      }
      const productNote = document.getElementById('productProfitabilityNote');
      if (productNote) {
        const incompleteProducts = productRows.filter(row => row.incompleteOrders > 0).length;
        document.getElementById('productProfitabilityWarn').textContent = incompleteProducts ? incompleteProducts + ' ürün grubunda maliyeti eksik sipariş var; bu grupların kârı gösterilmez.' : '';
        const hasLegacyPackageAllocation = (state.orders || []).some(order => Array.isArray(order.lines) && order.lines.some(line => line.pkgCostSnapshot === null || line.pkgCostSnapshot === undefined || line.pkgCostSnapshot === ''));
        productNote.textContent = `Ürün maliyeti, satışın düştüğü partilerin alış maliyetidir (önce giren önce çıkar). Yeni siparişlerde ambalaj maliyeti satış anında her ürün satırına sabitlenir; sonraki ambalaj fiyatı değişiklikleri, siz ambalaj düzenlerken istemedikçe geçmiş satışları değiştirmez. Eski satır bazlı maliyet kaydı bulunmayan siparişlerde kayıtlı sipariş toplamı, ambalaj adedi ve saklanan maliyet ağırlıklarıyla tahsis edilir. Nakliye ciro payına göre dağıtılır. ${hasLegacyPackageAllocation ? 'Geçmiş siparişlerin bir kısmında ambalaj dağıtımı tahsisidir; yeni siparişlerde kesin satış anı kaydı kullanılır. ' : ''}${incompleteProducts ? incompleteProducts + ' ürün grubunda eksik maliyet bulunan sipariş var; bu grupların kârı gösterilmez.' : 'Ürün maliyet kayıtları tamam.'} ${(state.operatingExpenses || []).length ? 'Kayıtlı işletme giderleri ciro payına göre dağıtıldı.' : 'İşletme gideri kaydı yok; bu nedenle gerçek net kâr, kaydedilmiş giderler üzerinden hesaplanır ve kayıt dışı giderleri içermez.'}`;
      }
    }

    // Yedek tarihi cihaza özgüdür (dosya o cihaza iner); iş kaydına ve buluta yazılmaz.
    const BACKUP_DATE_KEY = 'hasatdefter_last_backup';
    function renderToday() {
      const fill = (id, items, empty) => {
        const extra = items.length - 4;
        document.getElementById(id).innerHTML = items.slice(0, 4).map(item => '<li><div><strong>' + escapeHtml(item.title) + '</strong><small>' + escapeHtml(item.note) + '</small></div>' +
          '<button type="button" class="row-cta" data-today="' + item.action + '" data-today-id="' + escapeHtml(item.id) + '" aria-label="' + escapeHtml(item.title + ': ' + item.label) + '">' + item.label + '</button></li>').join('') +
          (extra > 0 ? '<li class="is-more">ve ' + extra + ' kayıt daha</li>' : '') || '<li class="is-empty">' + empty + '</li>';
      };
      const waiting = (state.orders || []).filter(o => o && o.delivery !== 'Teslim Edildi')
        .sort((a, b) => (HasatLogic.promisedDay(a) || '9999').localeCompare(HasatLogic.promisedDay(b) || '9999') || String(a.orderDate || '').localeCompare(String(b.orderDate || '')));
      document.getElementById('todayDeliveryCount').textContent = String(waiting.length);
      fill('todayDeliveries', waiting.map(o => ({ id: o.id, action: 'deliver', label: 'Teslim et', title: o.customer || 'Müşteri belirtilmemiş', note: [promiseText(o), orderProductsText(o)].filter(Boolean).join(' · ') })), 'Bekleyen teslimat yok.');
      renderDeliveryList();

      const debtors = customerRows().filter(row => row.statement.balance > 0).sort((a, b) => b.statement.overdue - a.statement.overdue || b.statement.balance - a.statement.balance);
      document.getElementById('todayReceivable').textContent = fmtTRY(debtors.reduce((sum, row) => sum + Math.round(row.statement.balance * 100), 0) / 100);
      fill('todayReceivables', debtors.map(row => ({ id: row.key, action: 'customer', label: 'Aç', title: row.name, note: fmtTRY(row.statement.balance) + ' · ' + (row.statement.overdue > 0 ? 'vadesi geçti' : row.statement.oldestDays + ' gün') })), 'Açık alacak yok.');

      const limit = new Date(); limit.setDate(limit.getDate() + 30);
      const todayKey = HasatLogic.toLocalDateKey(new Date()), limitKey = HasatLogic.toLocalDateKey(limit);
      const expiring = (state.procurements || []).map(p => ({ p, batch: p && p.bestBefore && p.bestBefore <= limitKey ? findProcurementStockBatch(p) : null }))
        .filter(x => x.batch && Number(x.batch.qty) > 0).sort((a, b) => a.p.bestBefore.localeCompare(b.p.bestBefore));
      const alerts = HasatLogic.stockAlerts(state);
      const low = [
        ...expiring.map(({ p, batch }) => ({ title: p.batchCode || p.product, note: (p.bestBefore < todayKey ? 'Son tüketim tarihi geçti: ' : 'Son tüketim: ') + fmtDate(p.bestBefore) + ' · ' + fmtNum(batch.qty, 3) + ' ' + (batch.unit || 'kg') })),
        ...alerts.products.map(item => ({ title: item.name, note: item.qty > 0 ? 'Toplam ' + fmtNum(item.qty, 3) + ' ' + item.unit + ' kaldı' : 'Stokta kalmadı' })),
        ...alerts.packages.map(item => ({ title: item.name, action: 'packaging', label: 'Ambalaj', note: item.qty > 0 ? fmtNum(item.qty, 0) + ' adet kaldı' : 'Stokta kalmadı' }))
      ];
      document.getElementById('todayStockCount').textContent = String(low.length);
      fill('todayStock', low.map(item => ({ id: '', action: 'stock', label: 'Stok', ...item })), 'Stoklar yeterli.');

      renderCallList();

      let last = '';
      try { last = localStorage.getItem(BACKUP_DATE_KEY) || ''; } catch (_) {}
      const days = last ? Math.round((Date.parse(HasatLogic.toLocalDateKey(new Date())) - Date.parse(last)) / 86400000) : NaN;
      document.getElementById('todayBackup').classList.toggle('hidden', !(state.orders || []).length || days < 30);
      document.getElementById('todayBackupText').textContent = Number.isFinite(days) ? 'Bu cihazdaki son yedek ' + days + ' gün önce alındı.' : 'Bu cihazda henüz yedek alınmamış görünüyor.';
    }

    let callListOpen = false;
    function renderCallList() {
      const rows = HasatLogic.customersToCall(state, HasatLogic.toLocalDateKey(new Date())), shown = callListOpen ? rows : rows.slice(0, 4);
      document.getElementById('todayCalls').classList.toggle('hidden', !rows.length);
      document.getElementById('todayCallCount').textContent = String(rows.length);
      document.getElementById('todayCallList').innerHTML = shown.map(row => {
        const contact = customerRecordOf(row.name), dial = HasatLogic.normalizePhone(contact?.phone), id = ' data-today-id="' + escapeHtml(row.key) + '"';
        return '<li><div><strong>' + escapeHtml(row.name) + '</strong><small>Yaklaşık ' + row.usual + ' günde bir alır · ' + row.idle + ' gündür almadı</small><small>Son: ' + escapeHtml(fmtDate(row.lastDay) + ' · ' + orderProductsText(row.lastOrder)) + '</small></div><div class="call-actions">' +
          (dial ? '<a class="row-cta is-primary" href="tel:+' + escapeHtml(dial) + '">Ara</a><button type="button" class="row-cta" data-today="message"' + id + '>Mesaj yaz</button>' : '<button type="button" class="row-cta" data-today="customer"' + id + '>Müşteriyi aç</button>') +
          (contact ? '<button type="button" class="row-cta" data-today="called"' + id + '>Görüştüm</button>' : '') + '</div></li>';
      }).join('') + (rows.length > 4 ? '<li><button type="button" class="an-link" data-today="calls">' + (callListOpen ? 'Listeyi kısalt' : 'Hepsini göster (' + rows.length + ')') + '</button></li>' : '');
    }
    const callRow = key => HasatLogic.customersToCall(state, HasatLogic.toLocalDateKey(new Date())).find(row => row.key === key);
    function messageCustomer(key) {
      const row = callRow(key);
      if (row) openWhatsApp(row.name, 'Merhaba ' + row.name + ',\n' + fmtDate(row.lastDay) + ' tarihinde ' + orderProductsText(row.lastOrder) + ' almıştınız. Yeniden sipariş vermek isterseniz bu mesaja yanıt verebilirsiniz.');
    }
    // Görüşme günü müşteri kaydında durur; müşteri sipariş vermezse bir süre sonra yeniden listeye girer.
    function markCustomerCalled(key) {
      const row = callRow(key), contact = row && customerRecordOf(row.name);
      if (!contact) return;
      const previousState = structuredClone(state);
      contact.lastContactAt = HasatLogic.toLocalDateKey(new Date());
      if (!saveState()) { state = previousState; renderAll(); return; }
      renderAll();
      showToast(row.name + ' listeden çıktı. Sipariş vermezse ' + row.quiet + ' gün sonra yeniden görünür.');
    }

    document.getElementById('panel-today').addEventListener('click', event => {
      const data = event.target.closest('button')?.dataset;
      if (data?.today === 'deliver') openDeliveryDialog(data.todayId);
      else if (data?.today === 'list') { deliveryListDay = ''; renderDeliveryList(); switchTab('orders'); const list = document.getElementById('deliveryList'); list.open = true; list.scrollIntoView({ block: 'start' }); }
      else if (data?.today === 'stock' || data?.today === 'packaging') { switchTab(data.today); window.scrollTo?.(0, 0); }
      else if (data?.today === 'message') messageCustomer(data.todayId);
      else if (data?.today === 'called') markCustomerCalled(data.todayId);
      else if (data?.today === 'calls') { callListOpen = !callListOpen; renderCallList(); }
      else if (data?.today === 'customer') { customerView.selected = data.todayId; switchTab('customers'); window.scrollTo?.(0, 0); }
    });
    function renderAnalyticsSummary() {
      const oilKg = state.stock.filter(s => s.category === 'Zeytinyağı').reduce((a, s) => a + (Number(s.qty) || 0), 0);
      const factor = Number(state.oilKgPerLiter) || DEFAULT_OIL_KG_PER_LITRE;
      const oilLitres = factor > 0 ? oilKg / factor : oilKg;
      const banner = document.getElementById('oilConversionBanner');
      if (banner) {
        banner.textContent = `Zeytinyağı kalan stok: ${fmtNum(oilKg, 1)} kg ≈ ${fmtNum(oilLitres, 1)} L (çevrim: ${fmtNum(factor, 3)} kg/L)`;
      }

      const tbody = document.getElementById('analyticsTableBody');
      if (!tbody) return;
      // Katalogdaki etkin ürünler ile geçmişte satılmış (arşivlenmiş) ürünler birlikte listelenir.
      const prods = [...new Set([
        ...activeProductDefinitions().map(product => product.name),
        ...state.orders.flatMap(order => orderLinesOf(order).map(line => line.product || order.product))
      ].filter(Boolean))];
      tbody.innerHTML = prods.map(p => {
        const listP = Number((state.listPrices || {})[p]) || 0;
        const pOrders = inAnalysisPeriod(salesOrders()).filter(o => orderLinesOf(o).some(line => line.product === p));
        const metrics = pOrders.map(o => getOrderProductMetrics(o, p));
        const rev = metrics.reduce((sum, item) => sum + item.revenue, 0);
        const avgDisc = metrics.length
          ? metrics.reduce((sum, item) => sum + item.discountPct, 0) / metrics.length
          : 0;
        const incompleteProfit = metrics.some(item => item.net === null);
        const netSum = metrics.reduce((sum, item) => sum + (item.net === null ? 0 : item.net), 0);
        return `
          <tr>
            <td class="py-2 pr-2 font-medium">${escapeHtml(p)}</td>
            <td class="py-2 px-2 text-right">${fmtTRY(listP)}</td>
            <td class="py-2 px-2 text-right">${fmtTRY(rev)}</td>
            <td class="py-2 px-2 text-right">${metrics.length ? fmtPct(avgDisc) : '—'}</td>
            <td class="py-2 pl-2 text-right font-semibold ${incompleteProfit ? 'text-amber-700' : (netSum >= 0 ? 'text-olive-800' : 'text-red-700')}">${!metrics.length ? '—' : incompleteProfit ? 'Eksik maliyet' : fmtTRY(netSum)}</td>
          </tr>
        `;
      }).join('');
    }
    // Yedek alma ve yükleme, menü düğmeleri, görevler, maliyet hesaplayıcı, bulut penceresi.

    function computeCalc() {
      const c = state.calc;
      const direct = (Number(c.raw) || 0) + (Number(c.pack) || 0) + (Number(c.label) || 0) + (Number(c.shipping) || 0);
      const price = Number(c.price) || 0;
      const deductions = 0;
      const netProfit = price - direct;
      const marginPct = price > 0 ? (netProfit / price) * 100 : 0;
      const breakEven = direct;
      return { direct, deductions, netProfit, marginPct, breakEven };
    }

    function renderCalculator() {
      const c = state.calc, calcRes = computeCalc();
      document.getElementById('calcRaw').value = c.raw;
      document.getElementById('calcPack').value = c.pack;
      document.getElementById('calcLabel').value = c.label;
      document.getElementById('calcShipping').value = c.shipping;
      document.getElementById('calcPrice').value = c.price;

      document.getElementById('outDirectCost').textContent = fmtTRY(calcRes.direct);
      document.getElementById('outBreakEven').textContent = fmtTRY(calcRes.breakEven);
      document.getElementById('outNetProfit').textContent = fmtTRY(calcRes.netProfit);
      document.getElementById('outMarginPct').textContent = fmtPct(calcRes.marginPct);
    }

    function renderTasks() {
      const filteredTasks = state.tasks.filter(t => {
        if (state.taskFilter === 'open') return !t.done;
        if (state.taskFilter === 'done') return t.done;
        return true;
      });
      document.getElementById('taskList').innerHTML = filteredTasks.map(t => `
        <li class="py-3 flex items-center justify-between gap-3">
          <label class="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
            <input type="checkbox" data-toggle-task="${escapeHtml(t.id)}" ${t.done ? 'checked' : ''} class="w-4 h-4 accent-olive-800 rounded" />
            <span class="text-sm truncate ${t.done ? 'line-through text-[#8a9188]' : ''}">${escapeHtml(t.text)}</span>
          </label>
          <button type="button" data-del-task="${escapeHtml(t.id)}" class="text-xs text-[#60675e] hover:text-red-700">Kaldır</button>
        </li>
      `).join('') || '<li class="py-4 text-sm text-[#60675e]">Bu filtrede görev yok.</li>';

      document.querySelectorAll('.task-filter').forEach(btn => {
        const active = btn.dataset.filter === state.taskFilter;
        btn.className = `task-filter px-3 py-1 rounded-lg text-xs font-medium ${active ? 'bg-olive-800 text-white' : 'bg-[#efede7] text-[#4b5249]'}`;
      });
    }

    function exportJSON() {
      const backup = {
        format: 'HasatDefterBackup',
        appVersion: '5.16.3',
        exportedAt: new Date().toISOString(),
        schemaVersion: Number(state.schemaVersion) || 12,
        state: JSON.parse(JSON.stringify(state))
      };
      downloadText(JSON.stringify(backup, null, 2), `hasatdefter-yedek-${HasatLogic.toLocalDateKey(new Date())}.json`);
      try { localStorage.setItem(BACKUP_DATE_KEY, HasatLogic.toLocalDateKey(new Date())); } catch (_) {}
      renderToday();
      showToast('HasatDefter yedeği indirildi. Dosyayı güvenli bir yerde saklayın.');
    }

    function exportCSV() {
      const header = ['Ürün', 'Kategori', 'Miktar', 'Birim', 'Birim Maliyet (₺)', 'Toplam Değer (₺)'];
      const decimal = value => String(Number((Number(value) || 0).toFixed(4))).replace('.', ',');
      const rows = state.stock.map(s => [s.name, s.category, decimal(s.qty), s.unit || 'kg', decimal(s.cost), decimal((s.qty * s.cost).toFixed(2))]);
      downloadCsv(`hasatdefter-stok-${HasatLogic.toLocalDateKey(new Date())}.csv`, [header, ...rows]);
      showToast('Stok listesi indirildi; Excel ile açabilirsiniz.');
    }
    document.querySelectorAll('[role="tab"]').forEach(btn => {
      btn.addEventListener('click', () => { switchTab(btn.dataset.tab); setNavOpen(false); window.scrollTo?.(0, 0); });
    });
    document.getElementById('navMoreBtn').addEventListener('click', () => {
      setNavOpen(document.getElementById('navMoreBtn').getAttribute('aria-expanded') !== 'true');
    });
    document.getElementById('todayBackupBtn').addEventListener('click', exportJSON);
    document.getElementById('newOrderBtn').addEventListener('click', () => {
      switchTab('orders');
      setNavOpen(false);
      setOrderFormOpen(true);
      window.scrollTo?.(0, 0);
      document.getElementById('orderCustomer').focus?.({ preventScroll: true });
    });
    // Kapalı bir bölümdeki geçersiz alan görünür olsun; yoksa tarayıcı kaydı sessizce engeller.
    ['orderForm', 'productForm'].forEach(id => document.getElementById(id).addEventListener('invalid', event => {
      const fold = event.target.closest('details');
      if (fold) fold.open = true;
    }, true));
    document.querySelectorAll('[data-goto]').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.goto));
    });

    

    document.getElementById('presetSelect').addEventListener('change', e => {
      const p = PRESETS[e.target.value];
      if (!p) return;
      state.calc = { ...p };
      saveState();
      renderAll();
    });

    

    document.getElementById('saveCalcTaskBtn').addEventListener('click', () => {
      const res = computeCalc();
      state.tasks.unshift({
        id: 't_' + Date.now(),
        text: `Fiyat kontrolü: Hedef ${fmtTRY(state.calc.price)} · Net kâr ${fmtTRY(res.netProfit)}`,
        done: false
      });
      saveState();
      renderAll();
      showToast('Fiyat kontrol görevi eklendi.');
    });

    document.getElementById('taskForm').addEventListener('submit', e => {
      e.preventDefault();
      const inp = document.getElementById('taskInput');
      const text = inp.value.trim();
      if (!text) return;
      state.tasks.unshift({ id: 't_' + Date.now(), text, done: false });
      inp.value = '';
      saveState();
      renderAll();
      showToast('Görev eklendi.');
    });

    document.getElementById('taskList').addEventListener('change', e => {
      const id = e.target.dataset.toggleTask;
      if (!id) return;
      const item = state.tasks.find(t => t.id === id);
      if (item) item.done = e.target.checked;
      saveState();
      renderAll();
    });

    document.getElementById('taskList').addEventListener('click', e => {
      const id = e.target.dataset.delTask;
      if (!id) return;
      state.tasks = state.tasks.filter(t => t.id !== id);
      saveState();
      renderAll();
    });

    document.querySelectorAll('.task-filter').forEach(btn => {
      btn.addEventListener('click', () => {
        setViewPreference('taskFilter', btn.dataset.filter);
        renderAll();
      });
    });

    document.getElementById('openCloudBtn').addEventListener('click', openCloudWindow);
    document.getElementById('closeCloudBtn').addEventListener('click', () => {
      setModalOpen('cloudModal', false);
    });
    document.getElementById('cloudLoginForm').addEventListener('submit', async event => {
      event.preventDefault();
      const email = document.getElementById('cloudEmailInput').value;
      const password = document.getElementById('cloudPasswordInput').value;
      const button = document.getElementById('cloudSignInBtn');
      button.disabled = true;
      button.textContent = 'Giriş yapılıyor…';
      try {
        if (!window.hasatCloudSync) throw new Error('Bulut bileşeni yüklenemedi. Sayfayı yenileyin.');
        await window.hasatCloudSync.signIn(email, password);
        document.getElementById('cloudPasswordInput').value = '';
        showToast('HasatDefter bulut hesabına giriş yapıldı.');
      } catch (error) {
        updateCloudUI({ state: 'error', message: error.message || 'Giriş başarısız.' });
      } finally {
        button.disabled = false;
        button.textContent = 'Bulut hesabına giriş yap';
      }
    });
    document.getElementById('cloudResetPasswordBtn').addEventListener('click', async () => {
      try {
        if (!window.hasatCloudSync) throw new Error('Bulut bileşeni yüklenemedi.');
        await window.hasatCloudSync.resetPassword(document.getElementById('cloudEmailInput').value);
        updateCloudUI({ state: 'local', message: 'Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.' });
      } catch (error) {
        updateCloudUI({ state: 'error', message: error.message || 'Şifre sıfırlama isteği başarısız.' });
      }
    });
    document.getElementById('cloudSignOutBtn').addEventListener('click', async () => {
      try { await window.hasatCloudSync.signOut(); showToast('Bulut oturumu kapatıldı.'); }
      catch (error) { updateCloudUI({ state: 'error', message: error.message || 'Oturum kapatılamadı.' }); }
    });
    document.getElementById('cloudSyncNowBtn').addEventListener('click', async () => {
      try {
        if (!window.hasatCloudSync) throw new Error('Bulut bileşeni yüklenemedi. Sayfayı yenileyin.');
        await window.hasatCloudSync.syncNow();
        showToast('Bu cihaz bulutla eşit.');
      } catch (error) {
        updateCloudUI(window.hasatCloudSync?.getSyncState().conflict ? null : { state: 'error', message: error.message || 'Eşitleme başarısız.' });
      }
    });
    document.getElementById('exportJsonBtn').addEventListener('click', exportJSON);
    document.getElementById('modalExportJson').addEventListener('click', exportJSON);
    document.getElementById('exportCsvBtn').addEventListener('click', exportCSV);

    // Seçilen dosya ve cihazdaki güvenlik kopyası aynı denetimden geçer.
    function restoreBackup(text) {
      try {
        const parsed = JSON.parse(String(text || ''));
        const isWrappedBackup = parsed && Object.prototype.hasOwnProperty.call(parsed, 'state');
        if (isWrappedBackup && (parsed.format !== 'HasatDefterBackup' || !parsed.state || typeof parsed.state !== 'object' || Array.isArray(parsed.state))) {
          throw new Error('Yedek biçimi geçersiz');
        }
        const candidate = isWrappedBackup ? parsed.state : parsed;
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error('Yedek biçimi geçersiz');
        if (isWrappedBackup && parsed.schemaVersion !== undefined &&
            candidate.schemaVersion !== undefined &&
            Number(parsed.schemaVersion) !== Number(candidate.schemaVersion)) {
          throw new Error('Yedek şema bilgileri birbiriyle uyuşmuyor');
        }
        if (Number(candidate.schemaVersion) > 12 ||
            (isWrappedBackup && Number(parsed.schemaVersion) > 12)) {
          throw new Error('Yedek daha yeni bir uygulama veri şeması kullanıyor; bu sürümde güvenli biçimde geri yüklenemez');
        }
        const collectionKeys = ['stock', 'orders', 'procurements', 'customers', 'consignments'];
        const hasRecognizedCollection = collectionKeys.some(key => Array.isArray(candidate[key]));
        const hasMalformedCollection = collectionKeys.some(key => Object.prototype.hasOwnProperty.call(candidate, key) && !Array.isArray(candidate[key]));
        if (!hasRecognizedCollection || hasMalformedCollection) throw new Error('Yedek içeriği eksik veya bozuk');
        const previousState = structuredClone(state), wasLocked = !!window.__hasatStateRecoveryNeeded, wasUnreadable = stateUnreadable;
        const normalizedCandidate = normalizeState(candidate);
        if (!wasUnreadable) writeSafetyBackup('_before_import_', JSON.stringify(state));
        state = normalizedCandidate;
        window.__hasatStateRecoveryNeeded = false;
        if (!saveState()) {
          state = previousState;
          window.__hasatStateRecoveryNeeded = wasLocked;
          return;
        }
        stateUnreadable = false;
        if (wasUnreadable) {
          // Kilitliyken ekranda gerçek kayıt yoktu: ona geri dönülmez ve bulutun üzerine sorulmadan yazılmaz.
          dropUndo();
          window.hasatCloudSync?.forgetBase?.();
        }
        renderAfterCloudLoad();
        renderStorageNotice();
        showToast(wasUnreadable ? 'Yedek geri yüklendi; kayıt yapabilirsiniz.' : 'Yedek geri yüklendi. Önceki kayıtlar güvenlik kopyalarında.');
      } catch (err) {
        console.warn('Yedek geri yüklenemedi:', err);
        showToast('Yedek açılamadı: dosyanın HasatDefter yedeği olduğunu kontrol edin.');
      }
    }
    document.getElementById('importJsonInput').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { restoreBackup(reader.result); renderSafetyCopies(); e.target.value = ''; };
      reader.readAsText(file);
    });
    // FIFO stok hareketleri ve parti ayrıntısı.

    // Hasat, asit, dolum ve son tüketim bilgisi yalnız tedarik kaydında tutulur; hepsi isteğe bağlıdır.
    function batchInfoRows(p) {
      if (!p) return [];
      return [p.harvestYear && 'Hasat yılı: ' + p.harvestYear, p.acidity !== undefined && p.acidity !== '' && p.acidity !== null && 'Asit: %' + fmtNum(p.acidity, 2),
        p.fillingDate && 'Dolum tarihi: ' + fmtDate(p.fillingDate), p.bestBefore && 'Son tüketim tarihi: ' + fmtDate(p.bestBefore)].filter(Boolean);
    }
    function batchTraceRows(batchId) {
      const rows = HasatLogic.traceBatch(state, batchId);
      if (!rows.length) return ['Bu parti kimlere gitti: henüz kayıtlı çıkış yok.'];
      const people = new Set(rows.filter(row => row.type === 'Satış').map(row => HasatLogic.customerKey(row.name)));
      return ['Bu parti kimlere gitti: ' + people.size + ' müşteri, ' + rows.length + ' çıkış, toplam ' + fmtNum(rows.reduce((sum, row) => sum + row.qty, 0), 3) + ' kg',
        ...rows.map(row => '• ' + (row.date ? fmtDate(row.date) : 'Tarihsiz') + ' · ' + row.type + ' · ' + (row.name || 'İsim yok') + ' · ' + fmtNum(row.qty, 3) + ' kg')];
    }
    function showStockBatchDetail(batchId, traceFirst = false) {
      const batch=(state.stock||[]).find(item=>String(item.id)===String(batchId));if(!batch)return;
      const procurement=(state.procurements||[]).find(item=>String(item.id)===String(batch.procurementId)||String(item.stockBatchId)===String(batch.id));
      const initial=procurement?Number(procurement.stockQtyAdded||procurement.qty||0):Number(batch.qty)||0;
      const remaining=Number(batch.qty)||0,consumed=Math.max(0,initial-remaining);
      openDashboardDetail((batch.batchCode||batch.name||'Stok partisi')+' · parti ayrıntısı',[
        ...(traceFirst?batchTraceRows(batch.id):[]),
        'Ürün: '+(batch.category||batch.name||'—'),'Parti adı: '+(batch.batchName||'—'),
        'Parti kodu: '+(batch.batchCode||'Tarihsel kayıt'),
        'Tedarikçi: '+(batch.supplier||(procurement&&procurement.supplier)||'—'),
        'Tedarik tarihi: '+(batch.procurementDate||(procurement&&procurement.procurementDate)||'—'),
        ...batchInfoRows(procurement),
        'Başlangıç miktarı: '+initial.toLocaleString('tr-TR',{maximumFractionDigits:2})+' kg',
        'Tüketilen miktar: '+consumed.toLocaleString('tr-TR',{maximumFractionDigits:2})+' kg',
        'Kalan miktar: '+remaining.toLocaleString('tr-TR',{maximumFractionDigits:2})+' kg',
        'Birim maliyet: '+fmtTRY(batch.cost),
        'Kalan stok değeri: '+fmtTRY(remaining*(Number(batch.cost)||0)),
        'Tedarik toplamı: '+(procurement?fmtTRY(procurementTotal(procurement)):'Tedarik bağlantısı yok'),
        'Tedarikçi borcu: '+(procurement?fmtTRY(getSupplierPayable(procurement)):'—'),
        ...(traceFirst?[]:batchTraceRows(batch.id)),
        'Parti geçmişi salt okunur gösterilir; satışta önce giren parti önce çıkar.'
      ],/^Kalan stok değeri$/);
    }
    function stockWorth() {
      return {
        products: state.stock.reduce((acc, item) => acc + item.qty * item.cost, 0),
        packages: Object.keys(state.pkgCosts || {}).reduce((a, k) => a + (Number(state.pkgCosts[k]) || 0) * (Number((state.pkgStock || {})[k]) || 0), 0)
      };
    }
    function renderStockPanel(alerts) {
      const lowProducts = new Set(alerts.products.map(row => row.key)), rawStockVal = stockWorth().products;
      const alertProdEl = document.getElementById('alertProductMin');
      if (alertProdEl) alertProdEl.value = String(Number(state.minStockThreshold) || 0);
      const stockSummary=document.getElementById('stockSummaryGrid');
      if(stockSummary){const lotCount=(state.stock||[]).filter(item=>Number(item.qty)>0.0005).length,stockQty=(state.stock||[]).reduce((sum,item)=>sum+(Number(item.qty)||0),0);stockSummary.innerHTML=[['Stoktaki parti',String(lotCount)],['Toplam stok',stockQty.toLocaleString('tr-TR',{maximumFractionDigits:2})+' kg'],['Ürün stok değeri',fmtTRY(rawStockVal)]].map(([label,value])=>'<div class="rounded-xl border border-[#e7e9e1] bg-[#fbfcf9] p-3"><p class="text-xs text-[#758071]">'+label+'</p><p class="mt-1 text-base font-semibold text-[#26382b]">'+value+'</p></div>').join('');}
      const productStockSummary=document.getElementById('productStockSummaryGrid');
      if(productStockSummary){
        const groups=new Map();
        (state.stock||[]).forEach(batch=>{
          const product=String(batch.category||batch.name||'Belirtilmemiş');
          const row=groups.get(product)||{qty:0,value:0,lots:0};
          const qty=Number(batch.qty)||0,cost=Number(batch.cost)||0;
          row.qty+=qty;row.value+=qty*cost;row.lots+=1;groups.set(product,row);
        });
        const rows=[...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0],'tr'));
        productStockSummary.innerHTML=rows.length
          ? '<div class="overflow-x-auto rounded-xl border border-[#e7e9e1] bg-white"><div class="px-3.5 py-2.5 border-b border-[#edf0ea] text-xs font-semibold text-[#4b5b4d]">Ürün bazında toplam stok</div><table class="w-full text-sm"><thead class="bg-[#f8faf7] text-xs text-[#69766d]"><tr><th class="px-3 py-2 text-left">Ürün</th><th class="px-3 py-2 text-right">Parti</th><th class="px-3 py-2 text-right">Toplam stok</th><th class="px-3 py-2 text-right">Ort. maliyet / kg</th><th class="px-3 py-2 text-right">Stok değeri</th></tr></thead><tbody class="stock-products divide-y divide-[#edf0ea]">'+rows.map(([product,row])=>'<tr><td class="px-3 py-2.5 font-medium">'+escapeHtml(product)+'</td><td class="px-3 py-2.5 text-right">'+row.lots+'</td><td class="px-3 py-2.5 text-right font-semibold">'+row.qty.toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+' kg</td><td class="px-3 py-2.5 text-right">'+fmtTRY(row.qty>0?row.value/row.qty:0)+'</td><td class="px-3 py-2.5 text-right">'+fmtTRY(row.value)+'</td></tr>').join('')+'</tbody></table></div>'
          : '<div class="rounded-xl border border-dashed border-[#dfe5dc] p-3 text-xs text-[#758071]">Henüz ürün stoğu bulunmuyor.</div>';
      }

      const tbody = document.getElementById('stockTableBody');
      const inStock = state.stock.filter(item => Number(item.qty) > 0.0005), finished = state.stock.filter(item => !(Number(item.qty) > 0.0005));
      document.getElementById('stockFinished').classList.toggle('hidden', !finished.length);
      document.getElementById('stockFinishedCount').textContent = finished.length + ' parti';
      document.getElementById('stockFinishedList').innerHTML = finished.map(item => `<li data-stock-batch="${escapeHtml(item.id)}" tabindex="0" role="button"><span>${escapeHtml(fmtDate(item.name))}<small>${escapeHtml(item.category)}</small></span><span>${fmtTRY(item.cost)} / ${escapeHtml(item.unit || 'kg')}</span></li>`).join('');
      tbody.innerHTML = inStock.map(item => {
        const isLow = lowProducts.has(String(item.productId || item.category));
        return `
          <tr data-stock-batch="${escapeHtml(item.id)}" tabindex="0" role="button" class="cursor-pointer hover:bg-[#f7f8f4]">
            <td class="py-3 pr-4 font-medium">${escapeHtml(fmtDate(item.name))}</td>
            <td class="py-3 px-3 text-[#60675e]">${escapeHtml(item.category)}</td>
            <td class="py-3 px-3 text-right ${isLow ? 'text-amberwarm-700 font-semibold' : ''}">${fmtNum(item.qty)} ${escapeHtml(item.unit || 'kg')}</td>
            <td class="py-3 px-3 text-right">${fmtTRY(item.cost)}</td>
            <td class="py-3 pl-3 text-right font-medium">${fmtTRY(item.qty * item.cost)}</td>
          </tr>
        `;
      }).join('') || '<tr><td colspan="5" class="py-4 text-xs text-[#60675e]">Stokta ürün yok.</td></tr>';
    }

    const PKG_OPTIONS = {
      'Zeytinyağı': ['750 ml Cam Şişe', '1L Cam Şişe', '1L PET Şişe', '3L PET Şişe', '3L Teneke', '5L PET Şişe', '5L Teneke', '80L İade Bidon', 'Ambalajsız'],
      'Kuru İncir Duble Premium': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet'],
      'Kuru İncir A3': ['500g Sızdırmaz Kap', '1 kg Sızdırmaz Kap', '2 kg Sızdırmaz Kap', 'Poşet']
    };

    function getOilPkgCapacity(pkgLabel) { return HasatLogic.getOilPkgCapacity(pkgLabel); }

    function getFigPkgCapacity(pkgLabel) { return HasatLogic.getFigPkgCapacity(pkgLabel); }

    function getStockCategory(product) { return HasatLogic.getStockCategory(product); }

    function getStockMatches(product) {
      return HasatLogic.stockMatches(state.stock, productStockReference(product));
    }

    function calcOrderPkgCost(product, qty, pkgLabel) {
      const costs = state.pkgCosts || DEFAULT_STATE.pkgCosts;
      const n = Math.max(0, Number(qty) || 0);
      const packages = productPackageDefinitions(product);
      const package = packages.find(item => item.name === pkgLabel);
      const packageKey = package && package.isPackaging !== false ? package.name : null;
      const count = packageKey ? HasatProductCatalog.packageCount(package, n) : 0;
      const configuredCost = packageKey && Object.prototype.hasOwnProperty.call(costs, packageKey)
        ? Number(costs[packageKey]) : Number(package && package.cost) || 0;
      const unitCost = Number.isFinite(configuredCost) && configuredCost >= 0 ? configuredCost : 0;
      const totalPkg = packageKey && !(package.returnable || HasatLogic.isReturnableContainer(package.name))
        ? Number((count * unitCost).toFixed(2)) : 0;
      return { bags: count, totalPkg, packageKey, count, returnable: !!(package && (package.returnable || HasatLogic.isReturnableContainer(package.name))) };
    }

    function orderLinePhysicalQty(line) { return HasatLogic.orderLinePhysicalQty(line); }

    // Oil orders are entered in litres, while inventory and procurement are kept in kg.
    function orderLineStockQty(line) {
      const product = productCatalogEntry(line && (line.productId || line.product), { includeArchived: true });
      if (!product) return HasatLogic.orderLineStockQty(line, state.oilKgPerLiter);
      const quantity = Math.max(0, Number(line && line.qty) || 0);
      const unit = String(line && line.qtyUnit || product.saleUnit);
      if (product.id === 'prd_oil' && unit !== 'L' && !line.saleToStockFactorSnapshot) {
        return HasatLogic.orderLineStockQty(line, state.oilKgPerLiter);
      }
      const factor = Number(line && line.saleToStockFactorSnapshot) ||
        (product.id === 'prd_oil' ? Number(state.oilKgPerLiter) : Number(product.saleToStockFactor)) || 1;
      return Number((quantity * factor).toFixed(6));
    }

    function applyFifoStockDelta(product, qty, sign, movementLog) {
      return HasatLogic.applyFifoStockDelta(state.stock, productStockReference(product), qty, sign, movementLog);
    }

    function restoreOrderStockMovements(movements) {
      const rows = Array.isArray(movements) ? movements : [];
      // Validate the complete ledger before changing any batch. Never invent a new
      // identity for a movement that cannot be traced to its original stock row.
      if (!rows.length || rows.some(movement =>
        !movement || !String(movement.stockId || '').trim() ||
        !(Number(movement.qty) > 0) || !Number.isFinite(Number(movement.qty)) ||
        !String(movement.category || '').trim()
      )) return false;
      for (const movement of rows) {
        const batch = state.stock.find(item => item.id === movement.stockId);
        if (!batch) continue;
        const batchCategory = String(batch.category || '').trim();
        const movementProduct = String(movement.product || movement.category || '').trim();
        const stableIdMatches = movement.productId && batch.productId
          ? String(movement.productId) === String(batch.productId) : false;
        if (movement.productId && batch.productId && !stableIdMatches) return false;
        const categoryMatches = stableIdMatches || (batchCategory && movementProduct && (
          batchCategory === movementProduct ||
          HasatLogic.stockMatches([batch], productStockReference(movement.productId || movementProduct)).length > 0 ||
          HasatLogic.stockMatches([{
            productId: movement.productId || null,
            category: movementProduct,
            name: movement.batchName || movement.name || movementProduct
          }], productStockReference(batch.productId || batchCategory)).length > 0
        ));
        if (!categoryMatches) return false;
        // A movement with a recorded procurement identity must still point to
        // that exact source batch owner. Missing/changed ownership is not inferred.
        if (movement.procurementId &&
            String(batch.procurementId || '') !== String(movement.procurementId)) return false;
      }
      for (const movement of rows) {
        let batch = state.stock.find(item => item.id === movement.stockId);
        if (!batch) {
          batch = {
            id: movement.stockId,
            productId: movement.productId || null,
            name: movement.batchName || movement.name || movement.category,
            category: movement.product || movement.category,
            qty: 0,
            cost: Number(movement.cost) || 0,
            procurementId: movement.procurementId || null,
            batchCode: movement.batchCode || null,
            batchName: movement.batchName || movement.name || null,
            procurementDate: movement.procurementDate || null,
            supplier: movement.supplier || null
          };
          state.stock.push(batch);
        }
        batch.qty = Number(((Number(batch.qty) || 0) + Number(movement.qty)).toFixed(3));
      }
      return true;
    }

    function applyOrderStockDelta(order, sign) {
      if (!order || (sign !== 1 && sign !== -1)) return false;
      // Make repeated delivery/edit/delete callbacks idempotent.
      if (sign > 0 && order.stockDeducted !== true) return true;
      if (sign < 0 && order.stockDeducted === true) return true;

      const previousStock = structuredClone(state.stock || []);
      const previousPkgStock = structuredClone(state.pkgStock || {});
      const previousReturnableAssets = structuredClone(state.returnableContainerAssets || []);
      const previousMovements = Array.isArray(order.stockMovements)
        ? structuredClone(order.stockMovements) : null;
      const previousDeducted = order.stockDeducted;
      const rollback = () => {
        state.stock = previousStock;
        state.pkgStock = previousPkgStock;
        state.returnableContainerAssets = previousReturnableAssets;
        order.stockDeducted = previousDeducted;
        if (previousMovements) order.stockMovements = previousMovements;
        else delete order.stockMovements;
      };

      try {
        if (sign > 0 && hasOutstandingReturnableContainersForOrder(order)) {
          showToast('Bu siparişin iade bidonu hâlâ müşteride. Önce fiziksel bidon iadesini kaydedin; ardından sipariş düzenlenebilir veya geri alınabilir.');
          rollback();
          return false;
        }
        const lines = orderLinesOf(order);
        const stockNeeds = new Map();
        const stockLabels = new Map();
        const packageNeeds = new Map();
        for (const line of lines) {
          const product = line.product || order.product;
          const definition = productCatalogEntry(line.productId || product, { includeArchived: true });
          const productKey = definition ? definition.id : getStockCategory(product);
          const stockQty = orderLineStockQty(line);
          stockNeeds.set(productKey, (stockNeeds.get(productKey) || 0) + stockQty);
          stockLabels.set(productKey, definition ? definition.name : product);
          const packageLabel = String(line.pkg || '');
          const pkg = calcOrderPkgCost(product, line.qty, packageLabel);
          const packageDefinition = productPackageDefinition(
            line.productId || product, packageLabel, { includeInactive: true }
          );
          const isReturnable = line.packageReturnableSnapshot === true ||
            !!(packageDefinition && packageDefinition.returnable) ||
            HasatLogic.isReturnableContainer(packageLabel);
          const isPackaging = line.packageIsPackagingSnapshot === undefined
            ? !!packageLabel && packageLabel !== 'Ambalajsız' &&
              !(packageDefinition && packageDefinition.isPackaging === false)
            : line.packageIsPackagingSnapshot === true;
          const hasPackageCountSnapshot = line.pkgCount !== null && line.pkgCount !== undefined &&
            line.pkgCount !== '' && Number.isFinite(Number(line.pkgCount)) && Number(line.pkgCount) >= 0;
          const packageCount = hasPackageCountSnapshot
            ? Number(line.pkgCount)
            : (pkg.count || (packageDefinition
              ? HasatProductCatalog.packageCount(
                packageDefinition, Number(line.qty) || 0,
                line.saleUnitSnapshot || line.qtyUnit || packageDefinition.saleUnit
              ) : 0));
          if (packageLabel && packageCount > 0 && isPackaging && !isReturnable) {
            packageNeeds.set(packageLabel, (packageNeeds.get(packageLabel) || 0) + packageCount);
          }
        }

        if (sign > 0 && Array.isArray(order.stockMovements) && order.stockMovements.length) {
          const restoredByProduct = new Map();
          for (const movement of order.stockMovements) {
            const movementQty = Number(movement && movement.qty);
            if (!Number.isFinite(movementQty) || movementQty <= 0) {
              showToast('Siparişin stok hareketi miktarı geçersiz. Stok güvenliği için geri alma durduruldu.');
              rollback();
              return false;
            }
            const batch = state.stock.find(item => item.id === movement.stockId);
            const source = batch || {
              productId: movement.productId || null,
              category: movement.category || movement.product,
              name: movement.batchName || movement.name || movement.category || movement.product
            };
            const movementProductId = String(movement.productId || source.productId || '').trim();
            const explicitProduct = String(movement.product || movement.category || '').trim();
            const candidates = [...stockNeeds.keys()].filter(productKey => {
              if (movementProductId && movementProductId !== productKey) return false;
              if (!movementProductId && explicitProduct) {
                const explicitDefinition = productCatalogEntry(explicitProduct, { includeArchived: true });
                if (explicitDefinition ? explicitDefinition.id !== productKey : explicitProduct !== productKey) return false;
              }
              return HasatLogic.stockMatches([source], productStockReference(productKey)).length > 0;
            });
            if (candidates.length !== 1) {
              showToast('Siparişin stok hareketi ürün kalemleriyle kesin eşleşmiyor. Stok güvenliği için geri alma durduruldu.');
              rollback();
              return false;
            }
            const product = candidates[0];
            restoredByProduct.set(product, (restoredByProduct.get(product) || 0) + movementQty);
          }
          const quantityMatches = [...stockNeeds.entries()].every(([product, required]) =>
            Math.abs((restoredByProduct.get(product) || 0) - required) <= 0.001) &&
            [...restoredByProduct.keys()].every(product => stockNeeds.has(product));
          if (!quantityMatches) {
            showToast('Siparişin stok hareketi miktarları sipariş kalemleriyle uyuşmuyor. Stok güvenliği için geri alma durduruldu.');
            rollback();
            return false;
          }
        }

        if (sign < 0) {
          for (const [productKey, required] of stockNeeds) {
            const available = getStockMatches(productKey).reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
            if (available + 0.000001 < required) {
              const category = stockLabels.get(productKey) || productKey;
              showToast(category + ' stoğu yetersiz (' + fmtNum(available) + ' stok birimi / ' + fmtNum(required) + ' stok birimi). Teslim kaydedilmedi.');
              rollback();
              return false;
            }
          }
          for (const [key, required] of packageNeeds) {
            const available = Number((state.pkgStock || {})[key]) || 0;
            if (available < required) {
              showToast(`${key} ambalaj stoğu yetersiz (${available} / ${required}). Teslim kaydedilmedi.`);
              rollback();
              return false;
            }
          }
        }

        if (sign > 0 && Array.isArray(order.stockMovements) && order.stockMovements.length) {
          if (!restoreOrderStockMovements(order.stockMovements)) {
            showToast('Siparişin parti bilgileri doğrulanamadı. Stok güvenliği için işlem durduruldu.');
            rollback();
            return false;
          }
        } else {
          const movements = [];
          for (const line of lines) {
            const product = line.product || order.product;
            const definition = productCatalogEntry(line.productId || product, { includeArchived: true });
            const productKey = definition ? definition.id : product;
            const stockQty = orderLineStockQty(line);
            if (stockQty > 0 && !applyFifoStockDelta(productKey, stockQty, sign, sign < 0 ? movements : undefined)) {
              showToast((definition ? definition.name : product) + ' stok hareketi uygulanamadı.');
              rollback();
              return false;
            }
          }
          if (sign < 0) order.stockMovements = movements;
        }

        for (const [key, required] of packageNeeds) {
          state.pkgStock = state.pkgStock || structuredClone(DEFAULT_STATE.pkgStock);
          state.pkgStock[key] = Math.max(0, (Number(state.pkgStock[key]) || 0) + sign * required);
        }
        if (sign < 0 && !assignReturnableContainersForOrder(order)) {
          rollback();
          return false;
        }
        order.stockDeducted = sign < 0;
        if (sign > 0) delete order.stockMovements;
        return true;
      } catch (error) {
        rollback();
        console.error('Sipariş stok hareketi geri alındı:', error);
        return false;
      }
    }

    document.getElementById('alertProductMin').addEventListener('change', e => {
      state.minStockThreshold = Math.max(0, parseFloat(e.target.value) || 0);
      saveState();
      renderAll();
    });
    function findProcurementStockBatch(record) {
      if (!record || !record.id) return null;
      const ownerMatches = (state.stock || []).filter(item =>
        item && String(item.procurementId || '') === String(record.id));
      const explicitMatch = record.stockBatchId
        ? (state.stock || []).find(item => item && String(item.id) === String(record.stockBatchId))
        : null;
      if (ownerMatches.length > 1 ||
          (ownerMatches.length === 1 && explicitMatch && ownerMatches[0].id !== explicitMatch.id) ||
          (ownerMatches.length === 0 && explicitMatch && explicitMatch.procurementId &&
            String(explicitMatch.procurementId) !== String(record.id))) return null;
      return ownerMatches[0] || explicitMatch || null;
    }

    function getBatchMovementQuantity(records, batchId, field = 'stockMovements') {
      if (!batchId) return 0;
      return (Array.isArray(records) ? records : []).reduce((total, record) => {
        const movements = Array.isArray(record && record[field]) ? record[field] : [];
        return total + movements.reduce((sum, movement) =>
          String(movement && movement.stockId || '') === String(batchId)
            ? sum + Math.max(0, Number(movement && movement.qty) || 0) : sum, 0);
      }, 0);
    }
    // Ambalaj: stok, alım, parti, sayım ve geri dönüşlü bidonlar.

    function returnableContainerRequirements(order) {
      const requirements = {};
      if (!order) return requirements;
      for (const line of orderLinesOf(order)) {
        const product = line.product || order.product;
        const productId = String(line.productId || order.productId || '').trim();
        const packageLabel = String(line.pkg || '');
        const packageDefinition = productPackageDefinition(
          productId || product, packageLabel, { includeInactive: true }
        );
        const isReturnable = line.packageReturnableSnapshot === true ||
          !!(packageDefinition && packageDefinition.returnable) ||
          HasatLogic.isReturnableContainer(packageLabel);
        if (!isReturnable) continue;
        if (!packageDefinition && line.packageReturnableSnapshot === true) return null;
        const resolvedProduct = productCatalogEntry(productId || product, { includeArchived: true });
        const stableProductId = String(productId || (resolvedProduct && resolvedProduct.id) || '').trim();
        if (!stableProductId) return null;
        const packageId = packageDefinition && packageDefinition.id
          ? String(packageDefinition.id) : null;
        // Legacy 80L oil assets predate product/package IDs; keep their exact
        // label mapping while all catalog-defined reusable packages use both IDs.
        if (!packageId && !(stableProductId === 'prd_oil' && HasatLogic.isReturnableContainer(packageLabel))) return null;
        const hasPackageCountSnapshot = line.pkgCount !== null && line.pkgCount !== undefined &&
          line.pkgCount !== '' && Number.isFinite(Number(line.pkgCount)) && Number(line.pkgCount) >= 0;
        const count = hasPackageCountSnapshot
          ? Number(line.pkgCount)
          : (packageDefinition
            ? HasatProductCatalog.packageCount(
              packageDefinition, Number(line.qty) || 0,
              line.saleUnitSnapshot || line.qtyUnit || packageDefinition.saleUnit
            )
            : HasatLogic.getPackageCount(product, Number(line.qty) || 0, packageLabel));
        if (count <= 0) return null;
        const key = stableProductId + '::' + (packageId || ('legacy:' + packageLabel));
        const entry = requirements[key] || (requirements[key] = {
          productId: stableProductId, packageId, package: packageLabel, count: 0
        });
        entry.count += count;
      }
      return Object.values(requirements);
    }

    function returnableAssetsForOrder(order) {
      if (!order || !order.id) return [];
      return (state.returnableContainerAssets || []).filter(asset =>
        asset && asset.status === 'with_customer' && asset.currentOrderId === order.id);
    }

    function hasOutstandingReturnableContainersForOrder(order) {
      return returnableAssetsForOrder(order).length > 0;
    }

    function returnableAssetMatchesRequirement(asset, requirement) {
      if (!asset || !requirement || asset.package !== requirement.package) return false;
      if (asset.productId || asset.packageId) {
        return String(asset.productId || '') === requirement.productId &&
          String(asset.packageId || '') === String(requirement.packageId || '');
      }
      // Legacy asset rows are intentionally matched by label only for the
      // historical 80L oil returnable-container type.
      return requirement.productId === 'prd_oil' && !requirement.packageId &&
        HasatLogic.isReturnableContainer(requirement.package);
    }

    function assignReturnableContainersForOrder(order) {
      const requirements = returnableContainerRequirements(order);
      if (!requirements) {
        showToast('İade edilebilir ambalajın ürün tanımı veya kapasitesi çözümlenemedi. Sipariş varlık hareketi güvenlik nedeniyle durduruldu.');
        return false;
      }
      const assets = state.returnableContainerAssets || (state.returnableContainerAssets = []);
      for (const requirement of requirements) {
        const { package: packageLabel, count: required } = requirement;
        const assigned = assets.filter(asset =>
          returnableAssetMatchesRequirement(asset, requirement) &&
          asset.status === 'with_customer' && asset.currentOrderId === order.id).length;
        const missing = Math.max(0, required - assigned);
        const available = assets.filter(asset =>
          returnableAssetMatchesRequirement(asset, requirement) && asset.status === 'available');
        if (available.length < missing) {
          showToast(`${packageLabel} (${requirement.productId}) mevcut işletme varlığında yetersiz. Kullanılabilir: ${available.length}, gerekli: ${missing}. Önce aynı ürün ve ambalaja ait varlığı kaydedin veya iadesini alın.`);
          return false;
        }
        for (const asset of available.slice(0, missing)) {
          const issuedAt = order.deliveryDate || order.orderDate || HasatLogic.toLocalDateKey(new Date());
          asset.status = 'with_customer';
          asset.currentCustomer = order.customer || '';
          asset.currentOrderId = order.id || null;
          asset.issuedAt = issuedAt;
          asset.returnedAt = null;
          asset.lastCustomer = order.customer || '';
          asset.lastOrderId = order.id || null;
          asset.movements = Array.isArray(asset.movements) ? asset.movements : [];
          asset.movements.push({ type: 'issued', date: issuedAt, customer: order.customer || '',
            orderId: order.id || null, note: 'Sipariş tesliminde işletme malı geri dönüşlü ambalaj müşteriye verildi.' });
        }
      }
      return true;
    }

    function markReturnableContainersReturned(orderId) {
      const order = (state.orders || []).find(item => item.id === orderId);
      if (!order) return false;
      const assets = returnableAssetsForOrder(order);
      if (!assets.length) return false;
      const returnedAt = HasatLogic.toLocalDateKey(new Date());
      for (const asset of assets) {
        asset.status = 'available';
        asset.returnedAt = returnedAt;
        asset.lastCustomer = asset.currentCustomer || order.customer || '';
        asset.lastOrderId = order.id;
        asset.currentCustomer = null;
        asset.currentOrderId = null;
        asset.issuedAt = null;
        asset.movements = Array.isArray(asset.movements) ? asset.movements : [];
        asset.movements.push({ type: 'returned', date: returnedAt, customer: order.customer || '',
          orderId: order.id, note: 'Müşteriden fiziksel iade alındı.' });
      }
      return true;
    }

    function renderReturnableContainerPanel() {
      const panel = document.getElementById('returnableContainerPanel');
      if (!panel) return;
      const assets = state.returnableContainerAssets || [];
      const available = assets.filter(asset => asset.status === 'available').length;
      const withCustomers = assets.filter(asset => asset.status === 'with_customer').length;
      const cards = [
        ['Toplam işletme bidonu', assets.length, 'İşletme mülkiyetinde'],
        ['Depoda kullanılabilir', available, 'Yeni teslimata hazır'],
        ['Müşterilerde', withCustomers, 'İadesi bekleniyor']
      ];
      panel.innerHTML = !assets.length ? '<p class="sm:col-span-3 text-xs text-[#60675e]">Henüz iade bidonu kaydedilmedi.</p>' : cards.map(([label, value, note]) => `
        <div class="rounded-lg border border-[#e7e5de] bg-[#f8f7f4] p-3">
          <div class="text-xs text-[#60675e]">${label}</div>
          <div class="text-xl font-semibold text-[#30372f] tabular-nums">${value} adet</div>
          <div class="text-xs text-[#737a70]">${note}</div>
        </div>`).join('') + `
        <div class="sm:col-span-3 space-y-1.5 pt-1">${assets.map(asset => `
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e7e5de] px-3 py-2 text-xs">
            <span class="font-medium">${escapeHtml(asset.product || (asset.productId === 'prd_oil' ? 'Zeytinyağı' : 'Ürün'))} · ${escapeHtml(asset.package || '80L İade Bidon')} · ${escapeHtml(asset.id)}</span>
            <span class="${asset.status === 'with_customer' ? 'text-amber-700' : 'text-olive-800'}">${asset.status === 'with_customer' ? 'Müşteride' : 'Depoda'}</span>
            <span class="text-[#60675e]">${asset.status === 'with_customer' ? escapeHtml(asset.currentCustomer || 'Müşteri belirtilmemiş') : (asset.returnedAt ? 'Son iade: ' + escapeHtml(fmtDate(asset.returnedAt)) : 'Henüz kullanılmadı')}</span>
          </div>`).join('')}</div>`;
    }

    function addReturnableContainerAsset() {
      state.returnableContainerAssets = Array.isArray(state.returnableContainerAssets) ? state.returnableContainerAssets : [];
      const eligible = activeProductDefinitions().flatMap(product =>
        (product.packages || []).filter(item => item && item.active !== false &&
          item.returnable === true && item.isPackaging !== false).map(item => ({
            productId: product.id, product: product.name,
            packageId: item.id, package: item.name,
            capacity: Number(item.capacity), capacityUnit: item.unit || product.saleUnit
          }))
      );
      const options = eligible.slice();
      if (!options.some(item => item.package === '80L İade Bidon' && item.productId === 'prd_oil')) {
        options.push({
          productId: 'prd_oil', product: productCatalogEntry('prd_oil', { includeArchived: true })?.name || 'Zeytinyağı',
          packageId: null, package: '80L İade Bidon', capacity: 80, capacityUnit: 'L', legacy: true
        });
      }
      const defaultOption = String(Math.max(0, options.findIndex(item => item.package === '80L İade Bidon' && item.productId === 'prd_oil')) + 1);
      editWithDialog({
        title: 'Geri dönüşlü varlık kaydet', intro: 'İşletmeye ait bidon, kasa veya kaplar. Bu kayıt gider ya da stok maliyeti oluşturmaz.',
        fields: [
          { key: 'package', label: 'Ambalaj', type: 'select', value: defaultOption, options: () => options.map((item, i) => ({ value: i + 1, label: item.product + ' · ' + item.package })) },
          { key: 'count', label: 'Adet', type: 'number', min: 1, step: () => 1, value: 1 }
        ]
      }, ask => {
      const selectedInput = ask('Kaydedilecek geri dönüşlü ambalajı seçin:\n' +
        options.map((item, index) => (index + 1) + ' = ' + item.product + ' · ' + item.package).join('\n'),
        defaultOption, 'package');
      if (selectedInput === null) return;
      const selectedIndex = Number(selectedInput) - 1;
      if (!Number.isInteger(selectedIndex) || !options[selectedIndex]) {
        showToast('Geçersiz geri dönüşlü ambalaj seçimi.'); return;
      }
      const selected = options[selectedIndex];
      const countInput = ask('Eklenecek fiziksel varlık adedi:', '1', 'count');
      if (countInput === null) return;
      const count = parseDecimal(countInput);
      if (!Number.isInteger(count) || count < 1 || count > 500) {
        showToast('Varlık adedi 1 ile 500 arasında tam sayı olmalıdır.'); return;
      }
      const existing = (state.returnableContainerAssets || []).filter(asset =>
        returnableAssetMatchesRequirement(asset, selected)
      ).length;
      const date = HasatLogic.toLocalDateKey(new Date());
      for (let index = 0; index < count; index++) {
        const sequence = existing + index + 1;
        const id = 'rc_' + String(selected.productId).replace(/[^A-Za-z0-9_-]/g, '') + '_' +
          String(selected.packageId || 'legacy').replace(/[^A-Za-z0-9_-]/g, '') + '_' +
          Date.now().toString(36) + '_' + sequence;
        state.returnableContainerAssets.push({
          id, productId: selected.productId, packageId: selected.packageId || null,
          product: selected.product, package: selected.package,
          capacity: selected.capacity, capacityUnit: selected.capacityUnit,
          ...(selected.package === '80L İade Bidon' ? { capacityL: 80 } : {}),
          status: 'available', acquisitionDate: date, acquisitionCost: null,
          acquisitionNote: 'İşletmeye ait geri dönüşlü ambalaj fiziksel varlığı. Kayıt tek başına yeni gider veya stok maliyeti oluşturmaz.',
          currentCustomer: null, currentOrderId: null, issuedAt: null, returnedAt: null,
          movements: [{ type: 'acquired', date, note: 'İşletme varlığı olarak kaydedildi; ayrıca maliyet yazılmadı.' }]
        });
      }
      if (!saveState()) return;
      renderReturnableContainerPanel();
      showToast(count + ' adet ' + selected.package + ' işletme varlığı olarak kaydedildi.');
        return true;
      });
    }

    // 1L cam şişe 0 TL ile tanımlandı. Gerçek maliyet girilince yalnızca maliyeti 0 kalmış
    // 1L cam şişe satırları tamamlanır; başka ambalajın veya dolu bir maliyetin kaydı değişmez.
    function fillMissingGlassLitreCost() {
      const name = '1L Cam Şişe', unitCost = Number((state.pkgCosts || {})[name]) || 0;
      if (!(unitCost > 0)) return;
      for (const order of state.orders) {
        let added = 0;
        for (const line of (Array.isArray(order.lines) ? order.lines : [])) {
          if (line.pkg !== name || line.pkgCostSnapshot !== 0 || !(Number(line.pkgCount) > 0)) continue;
          line.pkgCostSnapshot = Number((Number(line.pkgCount) * unitCost).toFixed(2));
          added += line.pkgCostSnapshot;
        }
        if (added > 0) order.pkgCost = Number(((Number(order.pkgCost) || 0) + added).toFixed(2));
      }
    }

    // Ambalaj düzeltmeleri: alım, birim maliyet, stok ve ad tek yerden değişir; istenirse siparişlere de işlenir.
    function packageUsedSince(name, purchase) {
      const day = String(purchase.date || '').slice(0, 10);
      const since = value => String(value || '').slice(0, 10) >= day, count = value => Math.max(0, Number(value) || 0);
      let moved = 0;
      for (const order of state.orders || []) if (order.stockDeducted === true && since(order.deliveryDate || order.orderDate)) {
        for (const line of orderLinesOf(order)) if (line.pkg === name) moved += count(line.pkgCount);
      }
      for (const log of state.wasteLogs || []) if (log.package === name && since(log.date)) moved += count(log.packageCount);
      for (const c of state.consignments || []) if (c.package === name && since(c.date)) moved += Math.max(0, consignmentPackageStockCount(c) - count(c.returnedPackageCount));
      return moved;
    }
    function packageMovedSince(name, purchase) {
      const stamp = Number((/^pkg_(\d{13})/.exec(purchase.id) || [])[1]) || Date.parse(String(purchase.date || '').slice(0, 10)) || 0;
      return (state.packageStockAdjustments || []).reduce((moved, row) => row.name === name && Date.parse(row.date) > stamp ? moved - (Number(row.delta) || 0) : moved, packageUsedSince(name, purchase));
    }
    function repricePackage(name, unitOf) {
      return HasatLogic.repricePackageUse(state, name, unitOf, line => calcOrderPkgCost(line.productId || line.product, line.qty, name).count);
    }
    function packageEffectText(effect) {
      const parts = [effect.orders && effect.orders + ' sipariş', effect.waste && effect.waste + ' fire/hediye kaydı', effect.consignments && effect.consignments + ' konsinye kaydı'].filter(Boolean);
      return (parts.length ? ' ' + parts.join(' ve ') + ' güncellendi (ambalaj maliyeti ' + (effect.difference > 0 ? '+' : '') + fmtTRY(effect.difference) + ').' : '') +
        (effect.skipped ? ' Satır maliyeti kayıtlı olmayan ' + effect.skipped + ' eski sipariş değişmedi.' : '');
    }
    function commitPackageChange(previousState, message) {
      fillMissingGlassLitreCost();
      const saved = commitOrderChange(previousState, message);
      renderWasteLog(); renderCostManagement();
      return saved;
    }
    // Alımın eski ortalamasıyla yazılmış kullanımları bulur; başka fiyatla yazılmış kayda dokunmaz.
    function purchaseUnitOf(changes) {
      return (date, old, count) => {
        const match = changes.filter(change => date >= change.date && Math.abs(old - count * change.from) <= 0.011).pop();
        return match ? match.to : null;
      };
    }
    const PACKAGE_REFLECT_CHOICES = ['Evet, bu alımla yazılanlar', 'Hayır, yalnız yeni siparişler'];
    const packageChoiceField = (key, label, labels, current, extra) => ({ key, label, type: 'select', value: Math.max(0, labels.indexOf(current)) + 1, options: () => labels.map((text, i) => ({ value: i + 1, label: text })), ...extra });
    function editPackagePurchase(id) {
      const record = (state.packagingPurchases || []).find(item => item.id === id);
      if (!record) return;
      const names = [...new Set([...Object.keys(state.pkgCosts || {}), record.name])];
      editWithDialog({
        title: 'Ambalaj alımını düzelt',
        intro: 'Stok ve ortalama birim maliyet bu alımdan başlayarak yeniden hesaplanır. Kapanmış haftalar değişmez.',
        submitLabel: 'Düzeltmeyi uygula',
        fields: [
          packageChoiceField('name', 'Ambalaj', names, record.name),
          { key: 'date', label: 'Alış tarihi', type: 'date', value: String(record.date || '').slice(0, 10) },
          { key: 'qty', label: 'Adet', type: 'number', min: 1, step: () => 1, value: Number(record.qty) || 0 },
          { key: 'price', label: 'Birim alış fiyatı (₺)', type: 'number', value: Number(record.unitPrice) || 0 },
          { key: 'ship', label: 'Toplam nakliye (₺)', type: 'number', value: Number(record.shipCost) || 0 },
          packageChoiceField('reflect', 'Eski siparişlere yansısın mı?', PACKAGE_REFLECT_CHOICES, '', { wide: true })
        ]
      }, ask => {
        const picked = ask('Ambalaj:\n' + names.map((name, i) => (i + 1) + ' = ' + name).join('\n'), String(names.indexOf(record.name) + 1), 'name');
        const date = picked === null ? null : ask('Alış tarihi (YYYY-AA-GG):', record.date || '', 'date');
        const qtyText = date === null ? null : ask('Adet:', String(record.qty), 'qty');
        const priceText = qtyText === null ? null : ask('Birim alış fiyatı (₺):', String(record.unitPrice), 'price');
        const shipText = priceText === null ? null : ask('Toplam nakliye (₺):', String(Number(record.shipCost) || 0), 'ship');
        const reflect = shipText === null ? null : ask('Eski siparişlere yansısın mı? 1 = Evet, 2 = Hayır', '1', 'reflect');
        if (reflect === null) return;
        const name = names[Number(picked) - 1], qty = parseDecimal(qtyText), unitPrice = parseDecimal(priceText), shipCost = String(shipText).trim() === '' ? 0 : parseDecimal(shipText);
        if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(qty) || qty < 1 || !Number.isFinite(unitPrice) || unitPrice <= 0 || !Number.isFinite(shipCost) || shipCost < 0) { showToast('Ambalaj, tarih, adet (tam sayı), alış fiyatı ve nakliyeyi kontrol edin.'); return; }
        return revisePackageRecords([{ id, next: { name, date, qty, unitPrice, shipCost } }], String(reflect) === '1', 'Ambalaj alımı düzeltildi.');
      });
    }
    function deletePackagePurchase(id) {
      const record = (state.packagingPurchases || []).find(item => item.id === id);
      if (!record) return;
      editWithDialog({
        title: 'Ambalaj alımını sil',
        intro: fmtDate(record.date) + ' · ' + record.name + ' · ' + fmtNum(record.qty) + ' adet × ' + fmtTRY(record.unitPrice) + (Number(record.shipCost) > 0 ? ' + ' + fmtTRY(record.shipCost) + ' nakliye' : '') + (Number.isFinite(record.stockPool) ? '. Stok sayısı değişmez, ortalama' : '. Adet stoktan düşer, ortalama') + ' birim maliyet bu alım hiç olmamış gibi hesaplanır.',
        submitLabel: 'Alımı sil',
        fields: [packageChoiceField('reflect', 'Eski siparişlere yansısın mı?', PACKAGE_REFLECT_CHOICES, '', { wide: true })]
      }, ask => {
        const reflect = ask('Alım silinecek. Eski siparişlere yansısın mı? 1 = Evet, 2 = Hayır', '1', 'reflect');
        return reflect === null ? undefined : revisePackageRecords([{ id, next: null }], String(reflect) === '1', 'Ambalaj alımı silindi.');
      });
    }
    function addPackagePurchase(row) {
      const { name } = row, beforeQty = Number(state.pkgStock[name]) || 0, beforeCost = Number(state.pkgCosts[name]) || 0;
      state.packagingPurchases = state.packagingPurchases || [];
      state.packagingPurchases.push({ ...row, total: HasatLogic.packagePurchaseTotal(row), beforeQty, beforeCost });
      state.pkgStock[name] = beforeQty + row.qty;
      state.pkgCosts[name] = HasatLogic.averagePackageCost(beforeQty, beforeCost, row.qty, HasatLogic.packagePurchaseUnitCost(row));
    }
    // Adedi stokta zaten sayılı olan eski alımı tarih sırasındaki yerine koyar; stok ve maliyet henüz değişmez.
    function placePastPackagePurchase(row) {
      const { name } = row, list = state.packagingPurchases = state.packagingPurchases || [];
      const { record, nextId } = HasatLogic.pastPackagePurchase({ purchases: list.filter(item => item.name === name), row, stock: Number(state.pkgStock[name]) || 0, cost: Number(state.pkgCosts[name]) || 0,
        used: packageUsedSince(name, row), movedSince: purchase => packageMovedSince(name, purchase) });
      const index = nextId ? list.findIndex(item => item.id === nextId && item.name === name) : list.length;
      list.splice(index, 0, record);
    }
    // Alım değişikliklerini kaydetmeden işler. next null ise alım silinir; ambalaj türü değiştiyse yeni türe eklenir,
    // eski türden çıkar. Stok ara adımda eksiye inmesin diye artanlar önce, azalanlar sonra uygulanır.
    function applyPackageChanges(changes, reflect) {
      const find = (id, name) => state.packagingPurchases.find(item => item.id === id && item.name === name), kept = new Set(), skipped = new Map(), others = new Set();
      let difference = 0;
      const steps = changes.flatMap(({ id, next }) => {
        const record = state.packagingPurchases.find(item => item.id === id), name = record.name;
        if (next && next.name !== name) {
          const past = Number.isFinite(record.stockPool), leave = { id, name, next: null, delta: past ? 0 : -record.qty };
          if (!past) { addPackagePurchase({ ...record, ...next }); return leave; }
          placePastPackagePurchase({ ...record, ...next });
          return [leave, { id, name: next.name, next, delta: 0 }];
        }
        const same = next && next.date === record.date && ['qty', 'unitPrice', 'shipCost'].every(key => (Number(next[key]) || 0) === (Number(record[key]) || 0));
        return same ? [] : { id, name, next, delta: Number.isFinite(record.stockPool) ? 0 : (next ? next.qty : 0) - record.qty };
      }).sort((a, b) => b.delta - a.delta);
      for (const { id, name, next } of steps) {
        const record = find(id, name);
        const result = HasatLogic.revisePackagePurchase({ purchases: state.packagingPurchases.filter(item => item.name === name), id, next,
          stock: Number(state.pkgStock[name]) || 0, cost: Number(state.pkgCosts[name]) || 0, movedSince: purchase => packageMovedSince(name, purchase) });
        state.pkgStock[name] = result.stock;
        state.pkgCosts[name] = result.cost;
        for (const snapshot of result.snapshots) Object.assign(find(snapshot.id, name), { beforeQty: snapshot.beforeQty, beforeCost: snapshot.beforeCost });
        if (result.kept) kept.add(name);
        if (reflect) { const effect = repricePackage(name, purchaseUnitOf(result.changes)); difference += effect.difference; skipped.set(name, effect.skipped); }
        // Eski alım girilirken başka birim maliyetle yazılmış siparişler değişmez; sayısı kullanıcıya söylenir.
        if (reflect && next && Number.isFinite(record.stockPool) && result.changes.length) for (const order of state.orders) {
          if (String(order.orderDate || order.deliveryDate || '').slice(0, 10) >= next.date && (order.lines || []).some(line => line.pkg === name && Number(line.pkgCount) > 0 && Number.isFinite(line.pkgCostSnapshot) &&
            !result.changes.some(change => Math.abs(line.pkgCostSnapshot - line.pkgCount * change.to) <= 0.011))) others.add(order.id);
        }
        if (next) Object.assign(record, next, { total: HasatLogic.packagePurchaseTotal(next) });
        else state.packagingPurchases = state.packagingPurchases.filter(item => item !== record);
      }
      return { kept, difference, others: others.size, skipped: [...skipped.values()].reduce((sum, count) => sum + count, 0), names: [...new Set(steps.map(step => step.name))] };
    }
    function packageShortageText(names) {
      const name = names.find(item => state.pkgStock[item] < 0);
      return name ? name + ': bu alımın bir kısmı kullanılmış, değişiklik stoğu ' + fmtNum(-state.pkgStock[name]) + ' adet eksiye düşürüyor. Adedi artırın veya önce ambalajın yanındaki Düzenle ile stoğu düzeltin.' : '';
    }
    function packageChangeText(previousState, done) {
      const cost = (source, name) => Number((source.pkgCosts || {})[name]) || 0, differs = (list, old, key) => (list || []).filter((row, i) => row[key] !== (old || [])[i]?.[key]).length;
      const moved = Object.keys(state.pkgCosts).filter(name => Math.abs(cost(state, name) - cost(previousState, name)) >= 0.005), kept = [...done.kept].filter(name => !moved.includes(name));
      return (moved.length > 3 ? ' ' + moved.length + ' ambalajın birim maliyeti yeniden hesaplandı.' : moved.map(name => ' ' + name + ' birim maliyeti ' + (cost(previousState, name) > 0 ? fmtTRY(cost(previousState, name)) + ' → ' : '') + fmtTRY(cost(state, name)) + '.').join('')) +
        (kept.length ? ' ' + kept.map(name => name + ' (' + fmtTRY(cost(state, name)) + ')').join(', ') + ' birim maliyeti olduğu gibi kaldı; ambalajın yanındaki Düzenle ile değiştirebilirsiniz.' : '') +
        packageEffectText({ orders: differs(state.orders, previousState.orders, 'pkgCost'), waste: differs(state.wasteLogs, previousState.wasteLogs, 'packageCostImpact'),
          consignments: differs(state.consignments, previousState.consignments, 'packageUnitCostSnapshot'), difference: done.difference, skipped: done.skipped }) +
        (done.others ? ' ' + done.others + ' sipariş başka bir birim maliyetle yazıldığı için değişmedi; ambalajın yanındaki Düzenle ile seçtiğiniz tarihten sonrasına işleyebilirsiniz.' : '');
    }
    function revisePackageRecords(changes, reflect, message) {
      const previousState = structuredClone(state), done = applyPackageChanges(changes, reflect), shortage = packageShortageText(done.names);
      if (shortage) { state = previousState; showToast(shortage); return; }
      return commitPackageChange(previousState, message + packageChangeText(previousState, done));
    }
    function editPackage(name) {
      if (!Object.prototype.hasOwnProperty.call(state.pkgCosts || {}, name)) return;
      // Hazır ambalajların litre/kg kapasitesi ada bağlıdır; ad yalnız sonradan eklenenlerde değişir.
      const fixedName = Object.prototype.hasOwnProperty.call(DEFAULT_STATE.pkgCosts, name);
      const cost = Number(state.pkgCosts[name]) || 0, stock = Number(state.pkgStock[name]) || 0, today = HasatLogic.toLocalDateKey(new Date());
      const reflectChoices = ['Hayır, yalnız yeni siparişler', 'Evet, seçtiğim tarihten sonrası', 'Evet, tüm siparişler'];
      editWithDialog({
        title: name + ' · düzenle',
        intro: (fixedName ? 'Hazır ambalaj olduğu için adı değişmez. ' : 'Ad değişirse sipariş, alım ve ürün tanımlarında da değişir. ') + 'Yeni aldığınız ambalajı buraya değil, “Alım gir”e yazın. Kapanmış haftalar değişmez.',
        submitLabel: 'Kaydet',
        fields: [
          ...(fixedName ? [] : [{ key: 'name', label: 'Ambalaj adı', value: name }]),
          { key: 'cost', label: 'Birim maliyet (₺)', type: 'number', min: 0, value: cost },
          { key: 'stock', label: 'Stok (adet)', type: 'number', min: 0, step: () => 1, value: stock },
          packageChoiceField('reflect', 'Bu maliyet eski siparişlere yansısın mı?', reflectChoices, '', { wide: true }),
          { key: 'from', label: 'Hangi tarihten itibaren', type: 'date', value: today, visible: values => values.reflect === '2' }
        ]
      }, ask => {
        const nextName = fixedName ? name : ask('Ambalaj adı:', name, 'name');
        const costText = nextName === null ? null : ask('Birim maliyet (₺):', String(cost), 'cost');
        const stockText = costText === null ? null : ask('Stok (adet):', String(stock), 'stock');
        const reflect = stockText === null ? null : ask('Eski siparişlere yansısın mı? 1 = Hayır, 2 = Tarihten sonrakiler, 3 = Tümü', '1', 'reflect');
        const from = reflect === '2' ? ask('Hangi tarihten itibaren (YYYY-AA-GG):', today, 'from') : '';
        if (reflect === null || from === null) return;
        const target = nextName.trim(), newCost = parseDecimal(costText), newStock = parseDecimal(stockText);
        if (!target || !Number.isFinite(newCost) || newCost < 0 || !Number.isInteger(newStock) || newStock < 0 || (reflect === '2' && !/^\d{4}-\d{2}-\d{2}$/.test(from))) { showToast('Ad, birim maliyet, stok adedi ve tarihi kontrol edin.'); return; }
        const key = text => text.toLocaleLowerCase('tr-TR');
        if (target !== name && (target === 'Ambalajsız' || Object.keys(state.pkgCosts).some(other => other !== name && key(other) === key(target)))) { showToast('Bu adla başka bir ambalaj var.'); return; }
        if (reflect !== '1' && !(newCost > 0)) { showToast('Eski siparişlere yansıtmak için birim maliyet sıfırdan büyük olmalı.'); return; }
        const previousState = structuredClone(state);
        state.pkgCosts[name] = Number(newCost.toFixed(4));
        if (newStock !== stock) {
          state.pkgStock[name] = newStock;
          state.packageStockAdjustments = [...(Array.isArray(state.packageStockAdjustments) ? state.packageStockAdjustments : []), {
            id: 'pkg_adj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), date: new Date().toISOString(), name,
            previousQty: stock, newQty: newStock, delta: newStock - stock, source: 'manual_stock_adjustment' }];
        }
        const effect = reflect === '1' ? { orders: 0, waste: 0, skipped: 0, difference: 0 } : repricePackage(name, date => reflect === '3' || date >= from ? newCost : null);
        if (target !== name) renamePackage(name, target);
        return commitPackageChange(previousState, target + ' güncellendi.' + packageEffectText(effect));
      });
    }
    // Siparişler ambalaja adıyla bağlıdır; ad değişince bağlı kayıtların hepsi birlikte değişir.
    function renamePackage(from, to) {
      const swap = (row, field) => { if (row && row[field] === from) row[field] = to; };
      const marked = (state.customerReturns || []).filter(item => item.undo && item.undo.kept).map(item => ({ undo: item.undo, order: state.orders.find(order => order.id === item.orderId) }))
        .filter(item => item.order && orderMark(item.order) === item.undo.kept.mark);
      const fixOrder = order => { swap(order, 'pkg'); swap(order, 'package'); (order.lines || []).forEach(line => swap(line, 'pkg')); };
      for (const map of [state.pkgCosts, state.pkgStock]) if (Object.prototype.hasOwnProperty.call(map, from)) { map[to] = map[from]; delete map[from]; }
      (state.orders || []).forEach(fixOrder);
      for (const item of state.customerReturns || []) if (item.undo) {
        if (item.undo.order) fixOrder(item.undo.order);
        (item.undo.packages || []).forEach(pair => { if (pair[0] === from) pair[0] = to; });
      }
      for (const item of marked) item.undo.kept.mark = orderMark(item.order);
      for (const row of [...(state.consignments || []), ...(state.wasteLogs || []), ...(state.returnableContainerAssets || [])]) swap(row, 'package');
      for (const row of [...(state.packagingPurchases || []), ...(state.packageStockAdjustments || [])]) swap(row, 'name');
      for (const product of state.productCatalog || []) (product.packages || []).forEach(item => swap(item, 'name'));
      draftOrderLines.forEach(line => swap(line, 'pkg'));
      packageDraft.lines.forEach(line => swap(line, 'name'));
      if (packageCountDraft.has(from)) { packageCountDraft.set(to, packageCountDraft.get(from)); packageCountDraft.delete(from); }
    }
    // Partideki alımlar ortak `shipmentId` taşır; her satır ayrı kayıttır ve nakliye payını kendi üstünde tutar.
    function packagePurchaseGroups() {
      const groups = new Map();
      for (const record of state.packagingPurchases || []) {
        const key = record.shipmentId || record.id;
        if (!groups.has(key)) groups.set(key, { key, party: !!record.shipmentId, records: [] });
        groups.get(key).records.push(record);
      }
      return [...groups.values()];
    }
    const packageGroup = key => packagePurchaseGroups().find(group => group.key === key);
    function packageGroupText(group) {
      const sum = of => group.records.reduce((total, record) => total + of(record), 0), ship = sum(record => Number(record.shipCost) || 0), total = sum(HasatLogic.packagePurchaseTotal);
      const days = [...new Set(group.records.map(record => String(record.date || '').slice(0, 10)))].sort(), name = group.records.find(record => record.shipmentName)?.shipmentName;
      return { title: name || 'Ambalaj partisi', detail: fmtDate(days[0]) + (days.length > 1 ? ' – ' + fmtDate(days.at(-1)) : '') + ' · ' + group.records.length + ' ambalaj · ' + fmtTRY(total - ship) + (ship > 0 ? ' + ' + fmtTRY(ship) + ' nakliye' : '') + ' = ' + fmtTRY(total) };
    }
    function dissolvePackageParty(key) {
      const group = packageGroup(key);
      if (!group) return;
      const previousState = structuredClone(state);
      group.records.forEach(record => { delete record.shipmentId; delete record.shipmentName; });
      commitPackageChange(previousState, 'Parti dağıtıldı. Alımlar ve nakliye payları aynen kaldı.');
    }
    function deletePackageParty(key) {
      const group = packageGroup(key);
      if (!group) return;
      const text = packageGroupText(group), ids = group.records.map(record => record.id);
      editWithDialog({
        title: 'Ambalaj partisini sil',
        intro: text.title + ' · ' + text.detail + (group.records.every(record => Number.isFinite(record.stockPool)) ? '. Stok sayısı değişmez' : group.records.some(record => Number.isFinite(record.stockPool)) ? '. Stoğa eklenmiş adetler düşer, eski alımların adedi değişmez' : '. Partideki bütün adetler stoktan düşer') + ', birim maliyetler bu alımlar hiç olmamış gibi hesaplanır.',
        submitLabel: 'Partiyi sil',
        fields: [packageChoiceField('reflect', 'Eski siparişlere yansısın mı?', PACKAGE_REFLECT_CHOICES, '', { wide: true })]
      }, ask => {
        const reflect = ask('Parti silinecek. Eski siparişlere yansısın mı? 1 = Evet, 2 = Hayır', '1', 'reflect');
        return reflect === null ? undefined : revisePackageRecords(ids.map(id => ({ id, next: null })), String(reflect) === '1', 'Ambalaj partisi silindi.');
      });
    }
    // Stoğu eskiden elle yazılmış ambalajlar: kullanılıyor ya da stokta duruyor ama hiç alım kaydı yok.
    const UNRECORDED = 'kayitsiz:';
    function unrecordedPackages() {
      const recorded = new Set((state.packagingPurchases || []).map(record => record.name)), used = HasatLogic.usedPackageNames(state);
      return Object.keys(state.pkgCosts || {}).filter(name => used.has(name) && !recorded.has(name));
    }
    function renderPackageHistory() {
      const groups = packagePurchaseGroups().reverse(), picking = packagePick !== null, missing = unrecordedPackages();
      if (picking) packagePick = new Set([...packagePick].filter(key => groups.some(group => group.key === key) || missing.some(name => UNRECORDED + name === key)));
      const tick = (key, body) => '<label class="flex items-start gap-3 border-b py-3 cursor-pointer"><input type="checkbox" data-pick-package="' + escapeHtml(key) + '"' + (packagePick.has(key) ? ' checked' : '') + ' class="mt-1 w-5 h-5 flex-none" />' + body + '</label>';
      const button = (attribute, key, label, danger) => '<button type="button" ' + attribute + '="' + escapeHtml(key) + '" class="min-h-[36px] px-3 rounded-lg ' + (danger ? 'text-xs font-semibold text-red-700 hover:bg-red-50' : 'border border-[#dce5dc] text-xs font-semibold text-olive-800 bg-white hover:bg-olive-50') + '">' + label + '</button>';
      const cost = record => fmtNum(record.qty) + ' adet × ' + fmtTRY(record.unitPrice) + (Number(record.shipCost) > 0 ? ' + ' + fmtTRY(record.shipCost) + ' nakliye' : '') + ' = ' + fmtTRY(HasatLogic.packagePurchaseTotal(record)) + (Number(record.shipCost) > 0 ? ' · adedi ' + fmtTRY(HasatLogic.packagePurchaseUnitCost(record)) : '') + (Number.isFinite(record.stockPool) ? ' · eski alım, stoğa eklenmedi' : '');
      const rows = groups.map(group => {
        const { key, party, records } = group, text = party ? packageGroupText(group) : { title: records[0].name, detail: fmtDate(records[0].date) + ' · ' + cost(records[0]) };
        const body = '<div class="min-w-0 flex-1 basis-64"><p class="text-sm font-semibold">' + escapeHtml(text.title) + '</p><p class="text-[#60675e]">' + escapeHtml(text.detail) + '</p>' +
          (party ? '<ul class="mt-1 space-y-1 border-l-2 pl-3">' + records.map(record => '<li><span class="font-medium">' + escapeHtml(record.name) + '</span> · ' + cost(record) + '</li>').join('') + '</ul>' : '') + '</div>';
        if (picking) return tick(key, body);
        return '<div class="flex flex-wrap items-start justify-between gap-2 border-b py-2">' + body + '<div class="flex flex-wrap gap-2">' +
          (party ? button('data-edit-package-party', key, 'Düzelt') + button('data-split-package-party', key, 'Partiyi dağıt') + button('data-del-package-party', key, 'Sil', true)
            : button('data-edit-package-buy', key, 'Düzelt') + button('data-del-package-buy', key, 'Sil', true)) + '</div></div>';
      });
      const plain = 'px-4 py-2 text-sm font-medium rounded-xl border';
      const top = picking ? '<div class="flex flex-wrap items-center justify-between gap-2"><p class="text-sm">Birlikte aldığınız ambalajları işaretleyin.</p><button type="button" data-pick-cancel="1" class="' + plain + '">Vazgeç</button></div>'
        : '<button type="button" data-pick-start="1" class="' + plain + '">Eski alımları partide topla</button>';
      const unrecorded = !picking ? [] : missing.map(name => tick(UNRECORDED + name, '<div class="min-w-0 flex-1"><p class="text-sm font-semibold">' + escapeHtml(name) + '</p><p class="text-[#60675e]">Stokta ' + fmtNum(Number(state.pkgStock[name]) || 0) + ' adet · birim maliyet ' + fmtTRY(Number(state.pkgCosts[name]) || 0) + '</p></div>'));
      document.getElementById('costPackageHistory').innerHTML = !rows.length && !missing.length ? '<p>Henüz ambalaj alımı kaydı yok.</p>' : top + (picking
        ? (unrecorded.length ? '<div class="pt-2"><p class="text-sm font-semibold">Alım kaydı olmayan ambalajlar</p><p class="text-[#60675e]">Adedini ve fiyatını şimdi yazarsınız; stok sayınız değişmez, birim maliyet düzelir.</p></div>' + unrecorded.join('') + (rows.length ? '<p class="pt-3 text-sm font-semibold">Kayıtlı alımlar</p>' : '') : '') + rows.join('') + '<button type="button" data-pick-go="1" class="px-5 py-2.5 text-sm font-semibold rounded-xl bg-olive-800 text-white disabled:opacity-50"' + (packagePick.size ? '' : ' disabled') + '>' + packagePickLabel() + '</button>'
        : rows.slice(0, 8).join('') + (rows.length > 8 ? '<details class="fold"><summary>Daha eski alımlar <span>' + (rows.length - 8) + ' kayıt</span></summary><div class="fold-body">' + rows.slice(8).join('') + '</div></details>' : ''));
    }
    const packagePickLabel = () => 'Seçilenleri partide topla (' + packagePick.size + ')';
    document.getElementById('costPackageHistory').addEventListener('change', event => {
      const key = event.target.dataset.pickPackage;
      if (!key || !packagePick) return;
      packagePick[event.target.checked ? 'add' : 'delete'](key);
      const go = document.querySelector('[data-pick-go]');
      if (go) { go.textContent = packagePickLabel(); go.disabled = !packagePick.size; }
    });
    document.getElementById('costPackageHistory').addEventListener('click', event => {
      const data = event.target.closest('button')?.dataset;
      if (!data) return;
      if (data.editPackageBuy) editPackagePurchase(data.editPackageBuy);
      else if (data.delPackageBuy) deletePackagePurchase(data.delPackageBuy);
      else if (data.editPackageParty) editPackageGroups([data.editPackageParty]);
      else if (data.splitPackageParty) dissolvePackageParty(data.splitPackageParty);
      else if (data.delPackageParty) deletePackageParty(data.delPackageParty);
      else if (data.pickStart || data.pickCancel) { packagePick = data.pickStart ? new Set() : null; renderPackageHistory(); }
      else if (data.pickGo && packagePick?.size) editPackageGroups([...packagePick]);
    });
    document.getElementById('pkgCostGrid').addEventListener('click', event => {
      const button = event.target.closest('[data-edit-package],[data-buy-package]');
      if (!button) return;
      if (button.dataset.buyPackage) openPackageBuy(button.dataset.buyPackage);
      else editPackage(button.dataset.editPackage);
    });
    // Ambalaj alımı formu: yeni alım da, kayıtlı alımların düzeltilip tek partide toplanması da aynı satırları kullanır.
    // past: adedi stokta zaten sayılı eski alım. picked: listeden seçildiği için boş bırakılırsa sessizce atlanmaz.
    const newPackageLine = (name = '', past = false, picked = false) => ({ id: '', name, qty: '', unitPrice: '', amount: '', by: 'unitPrice', past, picked });
    const packageLineIsEmpty = line => !line.id && !line.picked && ['qty', 'unitPrice', 'amount'].every(key => String(line[key]).trim() === '');
    const packageStamp = records => JSON.stringify(records.map(record => [record.id, record.name, record.date, record.qty, record.unitPrice, record.shipCost, record.shipmentId, record.shipmentName]));
    // Son yazılan alan esastır: tutar yazıldıysa birim fiyat ondan bulunur.
    function packageLineUnit(line) {
      if (line.by !== 'amount') return Number(line.unitPrice) || 0;
      return Number(line.qty) > 0 ? Number(((Number(line.amount) || 0) / Number(line.qty)).toFixed(8)) : 0;
    }
    function packageDraftRows() {
      return HasatLogic.packageBatchRows(packageDraft.lines.filter(line => !packageLineIsEmpty(line)).map(line => ({ line, id: line.id, past: !line.id && line.past, name: line.name, qty: Number(line.qty) || 0, unitPrice: packageLineUnit(line) })),
        Number(document.getElementById('costPackageShip').value) || 0);
    }
    function showPackageForm(index) {
      const fold = document.getElementById('pkgBuyFold');
      fold.open = true;
      fold.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      document.querySelector('[data-pkg-line="' + index + '"][data-pkg-field="qty"]')?.focus({ preventScroll: true });
    }
    function openPackageBuy(name) {
      if (packageDraft.ids.length || packageDraft.collecting) { showPackageForm(0); showToast('Önce açık olan düzeltmeyi kaydedin veya Vazgeç’e basın.'); return; }
      let index = packageDraft.lines.findIndex(packageLineIsEmpty);
      if (index < 0) index = packageDraft.lines.push(newPackageLine()) - 1;
      packageDraft.lines[index].name = name;
      renderPackageLines();
      showPackageForm(index);
    }
    function editPackageGroups(keys) {
      const records = packagePurchaseGroups().filter(group => keys.includes(group.key)).flatMap(group => group.records).sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const missing = unrecordedPackages().filter(name => keys.includes(UNRECORDED + name));
      if (!records.length && !missing.length) return;
      const days = [...new Set(records.map(record => String(record.date || '').slice(0, 10)))], collecting = keys.length > 1 || !records[0]?.shipmentId;
      const ship = Number(records.reduce((sum, record) => sum + (Number(record.shipCost) || 0), 0).toFixed(2));
      packageDraft = { ids: records.map(record => record.id), stamp: packageStamp(records), shipmentId: records.find(record => record.shipmentId)?.shipmentId || '', deleted: [], collecting,
        lines: missing.map(name => newPackageLine(name, true, true)).concat(records.map(record => ({ id: record.id, name: record.name, qty: String(record.qty), unitPrice: String(record.unitPrice), amount: ((Number(record.qty) || 0) * (Number(record.unitPrice) || 0)).toFixed(2), by: 'unitPrice' }))) };
      document.getElementById('costPackageTitle').value = records.find(record => record.shipmentName)?.shipmentName || '';
      document.getElementById('costPackageDate').value = days.length === 1 ? days[0] : '';
      document.getElementById('costPackageShip').value = ship || '';
      showPackageMode((!records.length ? 'Eski alımınızı yazın: alış tarihi, adet, fiyat ve toplam nakliye.' : collecting ? 'Seçtiğiniz alımlar bir partide toplanıyor.' : 'Parti düzeltiliyor.') + (days.length > 1 && !missing.length ? ' Alış tarihini boş bırakırsanız her alım kendi tarihinde kalır.' : ''));
      packagePick = null;
      renderPackageHistory(); renderPackageLines(); showPackageForm(0);
    }
    function showPackageMode(text) {
      const editing = !!text;
      document.getElementById('costPackageMode').textContent = text;
      document.getElementById('costPackageReflect').value = 'yes';
      document.getElementById('costPackageSubmit').textContent = editing ? 'Partiyi kaydet' : 'Alımı kaydet';
      for (const id of ['costPackageMode', 'costPackageCancel']) document.getElementById(id).classList.toggle('hidden', !editing);
    }
    function resetPackageForm() {
      packageDraft = { ids: [], stamp: '', shipmentId: '', deleted: [], lines: [newPackageLine()] };
      document.getElementById('costPackageTitle').value = '';
      document.getElementById('costPackageShip').value = '';
      document.getElementById('costPackageDate').value = HasatLogic.toLocalDateKey(new Date());
      showPackageMode('');
      renderPackageLines();
    }
    function renderPackageLines() {
      const names = Object.keys(state.pkgCosts || {});
      document.getElementById('costPackageLines').innerHTML = packageDraft.lines.map((line, i) => {
        const field = (key, label, step) => '<label class="text-xs text-[#60675e]">' + label + '<input type="number" inputmode="' + (step === '1' ? 'numeric' : 'decimal') + '" min="0" step="' + step + '" data-pkg-line="' + i + '" data-pkg-field="' + key + '" value="' + escapeHtml(line[key]) + '" class="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white" /></label>';
        const options = [...new Set([...names, line.name])].filter(Boolean).map(name => '<option value="' + escapeHtml(name) + '"' + (name === line.name ? ' selected' : '') + '>' + escapeHtml(name) + '</option>').join('');
        const remove = (mode, label, title) => '<button type="button" data-pkg-remove="' + i + '" data-pkg-mode="' + mode + '" class="px-3 py-2 text-xs font-semibold ' + (mode === 'detach' ? 'text-olive-800' : 'text-red-700') + '" aria-label="' + escapeHtml((line.name || 'Boş') + ' satırı: ' + title) + '">' + label + '</button>';
        return '<div class="grid grid-cols-2 lg:grid-cols-5 gap-3 rounded-xl border bg-white p-4">' +
          '<label class="col-span-2 lg:col-span-1 text-xs text-[#60675e]">Ambalaj<select data-pkg-line="' + i + '" data-pkg-field="name" class="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white"><option value="">Ambalaj seçin</option>' + options + '</select></label>' +
          field('qty', 'Adet', '1') + field('unitPrice', 'Birim fiyat (₺)', 'any') + field('amount', 'Tutar (₺)', 'any') +
          '<div class="flex flex-wrap items-end justify-end">' + (line.id ? remove('detach', 'Ayır', 'partiden ayır') + remove('delete', 'Sil', 'alımı sil') : packageDraft.lines.length > 1 ? remove('drop', 'Kaldır', 'kaldır') : '') + '</div>' +
          (line.id ? '' : '<label class="col-span-2 lg:col-span-5 flex items-center gap-2 text-xs text-[#4b5249] cursor-pointer"><input type="checkbox" data-pkg-line="' + i + '" data-pkg-field="past"' + (line.past ? ' checked' : '') + ' class="w-5 h-5 flex-none" />Eski alım: adedi stokta zaten sayılı, yeniden ekleme</label>') +
          '<p data-pkg-line-cost class="col-span-2 lg:col-span-5 text-xs text-[#60675e]"></p></div>';
      }).join('');
      renderPackageBuyPreview();
    }
    function renderPackageBuyPreview() {
      const rows = packageDraftRows(), ready = rows.filter(row => row.qty > 0 && row.unitPrice > 0);
      document.querySelectorAll('[data-pkg-line-cost]').forEach((node, i) => {
        const row = ready.find(item => item.line === packageDraft.lines[i]);
        node.textContent = row ? (row.shipCost > 0 ? 'Nakliye payı ' + fmtTRY(row.shipCost) + ' · nakliye dahil ' : 'Nakliyesiz ') + 'adedi ' + fmtTRY(HasatLogic.packagePurchaseUnitCost(row)) + ' · toplam ' + fmtTRY(row.total) + (row.past ? ' · stok sayısı değişmez' : '') : '';
      });
      document.getElementById('costPackageReflectRow').classList.toggle('hidden', !packageDraft.ids.length && !packageDraft.lines.some(line => line.past));
      const ship = ready.reduce((sum, row) => sum + row.shipCost, 0), total = ready.reduce((sum, row) => sum + row.total, 0);
      document.getElementById('costPackagePreview').textContent = !ready.length ? '' : ship > 0 ? 'Ambalaj ' + fmtTRY(total - ship) + ' + nakliye ' + fmtTRY(ship) + ' = ' + fmtTRY(total) : 'Toplam ' + fmtTRY(total);
    }
    function setPackageField(target) {
      const line = packageDraft.lines[Number(target.dataset.pkgLine)], key = target.dataset.pkgField;
      if (!line || !key) return;
      line[key] = key === 'past' ? target.checked : target.value;
      if (key === 'unitPrice' || key === 'amount') line.by = key;
      if (key !== 'name' && key !== 'past') {
        const other = line.by === 'amount' ? 'unitPrice' : 'amount', qty = Number(line.qty);
        line[other] = line[line.by] === '' || !(qty > 0) ? '' : (other === 'amount' ? Number(line.unitPrice) * qty : Number(line.amount) / qty).toFixed(2);
        const input = document.querySelector('[data-pkg-line="' + target.dataset.pkgLine + '"][data-pkg-field="' + other + '"]');
        if (input) input.value = line[other];
      }
      renderPackageBuyPreview();
    }
    document.getElementById('costPackageLines').addEventListener('input', event => setPackageField(event.target));
    document.getElementById('costPackageLines').addEventListener('click', event => {
      const { pkgRemove, pkgMode } = event.target.dataset;
      if (pkgRemove === undefined) return;
      const [line] = packageDraft.lines.splice(Number(pkgRemove), 1);
      if (pkgMode === 'delete') packageDraft.deleted.push(line.id);
      renderPackageLines();
      if (line.id) showToast(pkgMode === 'delete' ? line.name + ' alımı, partiyi kaydettiğinizde silinecek.' : line.name + ' alımı, partiyi kaydettiğinizde nakliyesiz tek alım olarak ayrılacak.');
    });
    document.getElementById('addPackageLine').addEventListener('click', () => { packageDraft.lines.push(newPackageLine('', !!packageDraft.collecting)); renderPackageLines(); });
    document.getElementById('costPackageShip').addEventListener('input', renderPackageBuyPreview);
    document.getElementById('costPackageCancel').addEventListener('click', () => { resetPackageForm(); document.getElementById('pkgBuyFold').open = false; });
    document.getElementById('costPackageForm').addEventListener('submit', event => {
      event.preventDefault();
      const title = document.getElementById('costPackageTitle').value.trim(), date = document.getElementById('costPackageDate').value, shipText = String(document.getElementById('costPackageShip').value).trim(), ship = Number(shipText);
      const { ids, deleted } = packageDraft, rows = packageDraftRows(), records = ids.map(id => (state.packagingPurchases || []).find(record => record.id === id));
      if (ids.length && (records.some(record => !record) || packageStamp(records) !== packageDraft.stamp)) { resetPackageForm(); showToast('Bu alımlar siz düzeltirken değişmiş. Listeden yeniden açın.'); return; }
      if (!rows.length) { showToast(ids.length ? 'Partide en az bir ambalaj kalmalı. Tümünü silmek için listedeki Sil’i kullanın.' : 'En az bir ambalaj, adet ve fiyat yazın.'); return; }
      if (rows.some(row => !row.name || !Number.isInteger(row.qty) || row.qty < 1 || !(row.unitPrice > 0) || !Number.isFinite(row.unitPrice))) { showToast('Her satırda ambalajı seçin; adedi (tam sayı) ve fiyatı yazın.'); return; }
      if (!Number.isFinite(ship) || ship < 0) { showToast('Toplam nakliyeyi kontrol edin.'); return; }
      if (date ? !/^\d{4}-\d{2}-\d{2}$/.test(date) : !ids.length || rows.some(row => !row.id)) { showToast('Alış tarihini seçin.'); return; }
      const previousState = structuredClone(state), now = Date.now(), fresh = rows.filter(row => !row.id), byId = new Map(rows.map(row => [row.id, row]));
      const values = row => ({ name: row.name, qty: row.qty, unitPrice: row.unitPrice, shipCost: row.shipCost });
      fresh.forEach((row, i) => { row.id = 'pkg_' + now + (i ? '_' + i : ''); if (!row.past) addPackagePurchase({ id: row.id, date, ...values(row) }); });
      const past = fresh.filter(row => row.past);
      past.forEach(row => { row.id = 'pkgs_' + row.id.slice(4); placePastPackagePurchase({ id: row.id, date, ...values(row) }); });
      const done = applyPackageChanges(past.map(row => ({ id: row.id, next: { ...values(row), date } })).concat(records.map(record => ({ id: record.id, next: byId.has(record.id) ? { ...values(byId.get(record.id)), date: date || record.date }
        : deleted.includes(record.id) ? null : { name: record.name, date: record.date, qty: record.qty, unitPrice: record.unitPrice, shipCost: 0 } }))), document.getElementById('costPackageReflect').value !== 'no');
      const shortage = packageShortageText(done.names);
      if (shortage) { state = previousState; showToast(shortage); return; }
      const party = rows.length > 1 || title ? packageDraft.shipmentId || 'pkgp_' + now : '', members = new Set(rows.map(row => row.id));
      for (const record of state.packagingPurchases) {
        if (!members.has(record.id) && !ids.includes(record.id)) continue;
        delete record.shipmentId; delete record.shipmentName;
        if (party && members.has(record.id)) Object.assign(record, { shipmentId: party }, title ? { shipmentName: title } : {});
      }
      const total = rows.reduce((sum, row) => sum + row.total, 0), first = rows[0];
      const message = ids.length ? 'Ambalaj partisi düzeltildi.' : past.length === rows.length ? 'Eski ambalaj alımı kaydedildi: toplam ' + fmtTRY(total) + '. Stok sayısı değişmedi.' : rows.length > 1 ? 'Ambalaj partisi kaydedildi: ' + rows.length + ' ambalaj, toplam ' + fmtTRY(total) + '.' : first.name + ' alımı kaydedildi: stok ' + fmtNum(state.pkgStock[first.name]) + ' adet.';
      if (!commitPackageChange(previousState, message + packageChangeText(previousState, done))) return;
      resetPackageForm();
      document.getElementById('pkgBuyFold').open = false;
    });

    // Yazılanlar taslakta durur; satırlar yalnız ambalaj listesi değişince yeniden çizilir.
    function renderPackageChoices() {
      const key = JSON.stringify(Object.keys(state.pkgCosts || {}));
      if (key === packageNamesKey) return;
      packageNamesKey = key;
      renderPackageLines();
    }
    // Ambalaj sayımı: yazılanlar kaydedilene kadar taslakta durur, boş satır sayılmamış demektir.
    let packageCountDraft = new Map(), packageCountKey = null;
    const countValue = text => String(text ?? '').trim() === '' ? null : Number(text);
    function packageCountRows() {
      return [...packageCountDraft].filter(([name, text]) => Object.prototype.hasOwnProperty.call(state.pkgCosts || {}, name) && countValue(text) !== null)
        .map(([name, text]) => ({ name, counted: countValue(text), stock: Number(state.pkgStock[name]) || 0, cost: Number(state.pkgCosts[name]) || 0 }));
    }
    const countDifference = value => (value > 0 ? '+' : '−') + fmtNum(Math.abs(value));
    function renderPackageCount() {
      const names = Object.keys(state.pkgCosts || {}), key = JSON.stringify(names.map(name => [name, Number(state.pkgStock[name]) || 0]));
      if (key === packageCountKey) return;
      packageCountKey = key;
      const used = HasatLogic.usedPackageNames(state);
      const row = name => '<label class="count-row"><span><strong>' + escapeHtml(name) + '</strong><small>Programda ' + fmtNum(Number(state.pkgStock[name]) || 0) + ' adet</small></span><em data-count-diff="' + escapeHtml(name) + '"></em>' +
        '<input type="number" inputmode="numeric" min="0" step="1" data-count-name="' + escapeHtml(name) + '" value="' + escapeHtml(packageCountDraft.get(name) ?? '') + '" placeholder="Sayılan" aria-label="' + escapeHtml(name) + ', sayılan adet" class="px-3 py-2 text-sm rounded-lg border bg-white" /></label>';
      const idle = names.filter(name => !used.has(name));
      document.getElementById('packageCountRows').innerHTML = names.filter(name => used.has(name)).map(row).join('') + (idle.length ? '<details class="fold mt-3"><summary>Kullanılmayan ambalajlar <span>' + idle.length + ' tür</span></summary><div class="fold-body">' + idle.map(row).join('') + '</div></details>' : '');
      renderPackageCountSummary();
    }
    function renderPackageCountSummary() {
      const rows = packageCountRows(), different = rows.filter(row => row.counted !== row.stock);
      document.querySelectorAll('[data-count-diff]').forEach(node => {
        const item = rows.find(entry => entry.name === node.dataset.countDiff);
        node.textContent = !item ? '' : item.counted === item.stock ? 'Tutuyor' : countDifference(item.counted - item.stock);
        node.classList.toggle('is-off', !!item && item.counted !== item.stock);
      });
      document.getElementById('packageCountSummary').textContent = !rows.length ? '' : rows.length + ' ambalaj sayıldı' + (different.length ? ', ' + different.length + ' tanesinde fark var (değeri ' + fmtTRY(different.reduce((sum, row) => sum + (row.counted - row.stock) * row.cost, 0)) + ').' : ', hepsi tutuyor.');
    }
    document.getElementById('packageCountRows').addEventListener('input', event => {
      const name = event.target.dataset.countName;
      if (!name) return;
      packageCountDraft.set(name, event.target.value);
      renderPackageCountSummary();
    });
    // Telefon klavyesindeki "Git" yarım sayımı kaydetmesin; sıradaki kutuya geçer.
    document.getElementById('packageCountRows').addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const boxes = [...document.querySelectorAll('[data-count-name]')].filter(box => box.offsetParent);
      (boxes[boxes.indexOf(event.target) + 1] || event.target).focus();
    });
    document.getElementById('packageCountForm').addEventListener('submit', event => {
      event.preventDefault();
      const rows = packageCountRows(), different = rows.filter(row => row.counted !== row.stock);
      if (!rows.length) { showToast('Saydığınız en az bir ambalajın adedini yazın.'); return; }
      const wrong = rows.find(row => !Number.isInteger(row.counted) || row.counted < 0);
      if (wrong) { showToast(wrong.name + ': adet sıfır veya daha büyük bir tam sayı olmalı.'); return; }
      const done = () => { packageCountDraft = new Map(); packageCountKey = null; renderPackageCount(); document.getElementById('pkgCountFold').open = false; };
      if (!different.length) { done(); showToast(rows.length + ' ambalaj sayıldı, hepsi tutuyor. Stok değişmedi.'); return; }
      const previousState = structuredClone(state), now = Date.now(), date = new Date(now).toISOString();
      state.packageStockAdjustments = [...(Array.isArray(state.packageStockAdjustments) ? state.packageStockAdjustments : []), ...different.map((row, i) => ({
        id: 'pkg_adj_' + now + '_' + i, date, name: row.name, previousQty: row.stock, newQty: row.counted, delta: row.counted - row.stock, source: 'stock_count' }))];
      for (const row of different) state.pkgStock[row.name] = row.counted;
      const text = different.slice(0, 3).map(row => row.name + ' ' + countDifference(row.counted - row.stock)).join(', ') + (different.length > 3 ? ' ve ' + (different.length - 3) + ' ambalaj daha' : '');
      if (commitPackageChange(previousState, 'Sayım kaydedildi: ' + rows.length + ' ambalaj sayıldı, ' + different.length + ' fark düzeltildi (' + text + ').')) done();
    });

    const packageStockLabel = count => `<span data-pkg-left class="text-xs font-medium ${count <= (Number(state.pkgAlertThreshold) || 0) ? 'text-amberwarm-700' : 'text-olive-800'}">${fmtNum(count, 0)} adet</span>`;
    function renderPackageAlertLimit() {
      const alertPkgEl = document.getElementById('alertPkgMin');
      if (alertPkgEl) alertPkgEl.value = String(Number(state.pkgAlertThreshold) || 0);
    }

    function renderPackagingCosts() {
      renderPackageChoices();
      renderPackageCount();
      const grid = document.getElementById('pkgCostGrid');
      if (!grid) return;
      const entries = Object.entries(state.pkgCosts || DEFAULT_STATE.pkgCosts);
      const stockMap = state.pkgStock || DEFAULT_STATE.pkgStock;
      const used = HasatLogic.usedPackageNames(state), unusedOpen = !!grid.querySelector?.('.pkg-unused')?.open;
      const card = ([name, val]) => {
        const st = Number(stockMap[name]) || 0;
        return `
        <div data-pkg-card="${escapeHtml(name)}" class="p-4 rounded-xl border border-[#e7e5de] bg-[#f8f7f4] space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="block text-sm font-semibold text-[#30372f]">${escapeHtml(name)}</span>
            ${packageStockLabel(st)}
          </div>
          <div class="pkg-row">
            <p class="text-xs text-[#60675e]">${Number(val) > 0 ? 'Birim maliyet <strong>' + fmtTRY(Number(val)) + '</strong>' + (st > 0 ? ' · Değeri ' + fmtTRY(st * Number(val)) : '') : HasatLogic.isReturnableContainer(name) ? 'Geri dönüşlü' : '<span class="text-amberwarm-700">Maliyet girilmemiş</span>'}</p>
            <button type="button" data-buy-package="${escapeHtml(name)}" aria-label="${escapeHtml(name)} alımı gir" class="row-cta">Alım gir</button>
            <button type="button" data-edit-package="${escapeHtml(name)}" aria-label="${escapeHtml(name)} düzenle" class="row-cta">Düzenle</button>
          </div>
        </div>
      `;
      };
      const idle = entries.filter(([name]) => !used.has(name));
      const figures = [['Stoktaki ambalaj türü', String(Object.values(stockMap).filter(count => Number(count) > 0).length)],
        ['Ambalaj stok değeri', fmtTRY(Object.keys(stockMap).reduce((sum, name) => sum + (Number(stockMap[name]) || 0) * (Number((state.pkgCosts || {})[name]) || 0), 0))],
        ['Azalan ambalaj', String(HasatLogic.stockAlerts(state).packages.length)]];
      document.getElementById('pkgSummaryGrid').innerHTML = figures.map(([label, value]) => '<div class="rounded-xl border p-3"><p class="text-xs text-[#60675e]">' + label + '</p><p class="mt-1 font-semibold">' + value + '</p></div>').join('');
      grid.innerHTML = entries.filter(([name]) => used.has(name)).map(card).join('') + (idle.length
        ? '<details class="fold pkg-unused"' + (unusedOpen ? ' open' : '') + '><summary>Kullanılmayan ambalajlar <span>' + idle.length + ' tür · stokta yok</span></summary><div class="fold-body grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">' + idle.map(card).join('') + '</div></details>' : '');
      renderReturnableContainerPanel();
    }

    const addReturnableContainerBtn = document.getElementById('addReturnableContainerBtn');
    if (addReturnableContainerBtn) addReturnableContainerBtn.addEventListener('click', addReturnableContainerAsset);

    document.getElementById('alertPkgMin').addEventListener('change', e => {
      state.pkgAlertThreshold = Math.max(0, parseFloat(e.target.value) || 0);
      saveState();
      renderAll();
      renderPackagingCosts();
    });


    document.getElementById('pkgAddForm').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('pkgNewName').value.trim();
      const cost = Math.max(0, parseFloat(document.getElementById('pkgNewCost').value) || 0);
      const qty = Math.max(0, parseInt(document.getElementById('pkgNewQty').value, 10) || 0);
      if (!name) return;
      state.pkgCosts[name] = cost;
      fillMissingGlassLitreCost();
      const previousQty = Number(state.pkgStock[name]) || 0;
      state.pkgStock[name] = previousQty + qty;
      if (qty > 0) {
        state.packageStockAdjustments = Array.isArray(state.packageStockAdjustments) ? state.packageStockAdjustments : [];
        state.packageStockAdjustments.push({
          id: 'pkg_adj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          date: new Date().toISOString(),
          name,
          previousQty,
          newQty: state.pkgStock[name],
          delta: qty,
          source: 'package_type_opening_or_addition'
        });
      }
      saveState();
      renderAll();
      renderPackagingCosts();
      const idleFold = document.querySelector('.pkg-unused');
      if (idleFold && !(state.pkgStock[name] > 0)) idleFold.open = true;
      e.target.reset();
      document.getElementById('pkgAddFold').open = false;
      showToast('Ambalaj kalemi eklendi/güncellendi.');
    });
    // Maliyet ekranı ve işletme giderleri.

    // Gider kaydı düzeltme ve silme: toplam gider, net kâr, analiz ve raporlar kayıttan okunduğu için birlikte değişir.
    function editOperatingExpense(id) {
      const record = (state.operatingExpenses || []).find(item => item.id === id);
      if (!record) return;
      editWithDialog({
        title: 'Gideri düzelt', intro: 'Net kâr, analiz ve raporlar yeni tutarla hesaplanır. Kapanmış haftalar değişmez.', submitLabel: 'Düzeltmeyi uygula',
        fields: [
          { key: 'name', label: 'Gider adı', value: record.name || '' },
          { key: 'date', label: 'Tarih', type: 'date', value: String(record.date || '').slice(0, 10) },
          { key: 'amount', label: 'Tutar (₺)', type: 'number', value: Number(record.amount) || 0 },
          { key: 'note', label: 'Not (isteğe bağlı)', value: record.note || '', required: false }
        ]
      }, ask => {
        const name = ask('Gider adı:', record.name || '', 'name');
        const date = name === null ? null : ask('Tarih (YYYY-AA-GG):', record.date || '', 'date');
        const amountText = date === null ? null : ask('Tutar (₺):', String(record.amount), 'amount');
        const note = amountText === null ? null : ask('Not:', record.note || '', 'note');
        if (note === null) return;
        const amount = parseDecimal(amountText);
        if (!name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(amount) || amount <= 0) { showToast('Gider adı, tarih ve tutarı kontrol edin.'); return; }
        const previousState = structuredClone(state);
        Object.assign(state.operatingExpenses.find(item => item.id === id), { name: name.trim(), date, amount: Number(amount.toFixed(2)), note: note.trim() });
        const saved = commitOrderChange(previousState, 'Gider düzeltildi.');
        renderCostManagement();
        return saved;
      });
    }
    function deleteOperatingExpense(id) {
      const record = (state.operatingExpenses || []).find(item => item.id === id);
      if (!record || !confirm(fmtDate(record.date) + ' · ' + record.name + ' · ' + fmtTRY(record.amount) + ' gideri silinecek. Net kâr bu gider olmadan hesaplanır. Devam edilsin mi?')) return;
      const previousState = structuredClone(state);
      state.operatingExpenses = state.operatingExpenses.filter(item => item.id !== id);
      commitOrderChange(previousState, 'Gider silindi.');
      renderCostManagement();
    }
    document.getElementById('operatingExpenseHistory').addEventListener('click', event => {
      const button = event.target.closest('[data-edit-expense],[data-del-expense]');
      if (!button) return;
      if (button.dataset.editExpense) editOperatingExpense(button.dataset.editExpense);
      else deleteOperatingExpense(button.dataset.delExpense);
    });
    function renderCostManagement(){
      const el=document.getElementById('costKpis');if(!el)return;const lots=state.procurements||[],stock=state.stock||[],v=stock.reduce((a,x)=>a+(Number(x.qty)||0)*(Number(x.cost)||0),0),p=Object.keys(state.pkgStock||{}).reduce((a,k)=>a+(Number(state.pkgStock[k])||0)*(Number(state.pkgCosts[k])||0),0),expenses=(state.operatingExpenses||[]).reduce((a,x)=>a+(Number(x.amount)||0),0);
      el.innerHTML=[['Tedarik toplamı',lots.reduce((a,x)=>a+procurementTotal(x),0)],['Mevcut ürün stok değeri',v],['Ambalaj stok değeri',p],['Sabit gider kaydı',expenses]].map(x=>'<div class="rounded-xl border p-3"><p class="text-xs text-[#69766d]">'+x[0]+'</p><p class="text-lg font-bold">'+fmtTRY(x[1])+'</p></div>').join('');
      document.getElementById('costLotTable').innerHTML=lots.length?'<table class="w-full text-xs"><thead><tr><th>Tarih</th><th>Ürün / tedarikçi</th><th>Miktar</th><th>Toplam</th><th>Birim</th></tr></thead><tbody>'+lots.map(x=>{const q=Number(x.qty)||0;return '<tr><td>'+escapeHtml(fmtDate(x.procurementDate||x.date||'—'))+'</td><td>'+escapeHtml((x.product||'')+' / '+(x.supplier||''))+'</td><td>'+fmtNum(q)+' '+escapeHtml(x.purchaseUnitSnapshot||'kg')+'</td><td>'+fmtTRY(procurementTotal(x))+'</td><td>'+fmtTRY(q?procurementTotal(x)/q:0)+'</td></tr>';}).join('')+'</tbody></table>':'<p>Tedarik kaydı yok.</p>';
      document.getElementById('costStockTable').innerHTML=stock.map(x=>'<div class="flex justify-between border-b py-2"><span>'+escapeHtml(fmtDate(x.name))+' · '+fmtNum(x.qty)+' '+escapeHtml(x.unit||'kg')+' × '+fmtTRY(Number(x.cost)||0)+'</span><strong>'+fmtTRY((Number(x.qty)||0)*(Number(x.cost)||0))+'</strong></div>').join('')||'<p>Stok kaydı yok.</p>';
      renderPackageHistory();
      document.getElementById('operatingExpenseHistory').innerHTML=(state.operatingExpenses||[]).slice().reverse().map(x=>'<div class="flex flex-wrap items-center justify-between gap-2 border-b py-2"><div class="min-w-0"><p class="text-sm font-semibold">'+escapeHtml(x.name)+' · '+fmtTRY(x.amount)+'</p><p class="text-[#60675e]">'+escapeHtml(fmtDate(x.date))+(x.note?' · '+escapeHtml(x.note):'')+'</p></div><div class="flex gap-2"><button type="button" data-edit-expense="'+escapeHtml(x.id)+'" class="min-h-[36px] px-3 rounded-lg border border-[#dce5dc] text-xs font-semibold text-olive-800 bg-white hover:bg-olive-50">Düzenle</button><button type="button" data-del-expense="'+escapeHtml(x.id)+'" class="min-h-[36px] px-3 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50">Sil</button></div></div>').join('')||'<p>Henüz gider kaydı yok.</p>';
    }
    function bindCostManagement(){
      const e=document.getElementById('operatingExpenseDate');if(e&&!e.value)e.value=HasatLogic.toLocalDateKey(new Date());
      const ef=document.getElementById('operatingExpenseForm');if(ef&&!ef.dataset.bound){ef.dataset.bound='1';ef.addEventListener('submit',e=>{e.preventDefault();const date=document.getElementById('operatingExpenseDate').value,name=document.getElementById('operatingExpenseName').value.trim(),amount=Number(document.getElementById('operatingExpenseAmount').value),note=document.getElementById('operatingExpenseNote').value.trim();if(!date||!name||amount<=0)return showToast('Gider bilgilerini kontrol edin.');const prev=structuredClone(state);state.operatingExpenses=state.operatingExpenses||[];state.operatingExpenses.push({id:'expense_'+Date.now(),date,name,amount,note});if(!saveState()){state=prev;return;}ef.reset();document.getElementById('operatingExpenseDate').value=today;renderAll();renderCostManagement();showToast('Gider kaydedildi.');});}
    }
    // Sipariş listesi: teslimat, tahsilat, iade, teslimat listesi ve satır işlemleri.

    function showOrderDashboardDetail(orderId) {
      const order=(state.orders||[]).find(item=>String(item.id)===String(orderId));if(!order)return;
      const info=computeOrderNetProfit(order),lines=orderLinesOf(order);
      openDashboardDetail('Sipariş ayrıntısı · '+(order.customer||'Müşteri'),[
        'Müşteri: '+(order.customer||'—'),'Sipariş tarihi: '+(order.orderDate||order.date||'—'),
        'Teslim tarihi: '+(order.deliveryDate||'—'),'Teslim durumu: '+(order.delivery||'—'),
        'Ödeme durumu: '+(order.payment||'—'),'Sipariş cirosu: '+fmtTRY(order.saleTotal),
        'Tahsilat: '+fmtTRY(getOrderCollected(order)),
        ...HasatLogic.getOrderPayments(order).map(p=>'• '+(p.date?fmtDate(p.date):'Tarihsiz')+' · '+fmtTRY(p.amount)+(p.note?' · '+p.note:'')),
        'Kalan alacak: '+fmtTRY(Math.max(0,(Number(order.saleTotal)||0)-getOrderCollected(order))),
        'Ürünler:',...lines.map(line=>(line.product||order.product||'Ürün')+' · '+Number(line.qty||0).toLocaleString('tr-TR',{maximumFractionDigits:2})+' '+(line.qtyUnit||(line.product==='Zeytinyağı'?'L':'kg'))+' · '+fmtTRY((Number(line.qty)||0)*(Number(line.unitPrice)||0))),
        'Maliyet ve kâr:','Ürün maliyeti: '+(Array.isArray(order.stockMovements)&&order.stockMovements.length?fmtTRY(order.stockMovements.reduce((sum,movement)=>sum+(Number(movement.qty)||0)*(Number(movement.cost)||0),0)):'Eksik / stok hareketi yok'),
        'Ambalaj gideri: '+fmtTRY(info.pkgCost),'Satış nakliyesi: '+fmtTRY(info.ship),
        'Net kâr: '+(info.net===null?'Eksik maliyet':fmtTRY(info.net)),
        'Kullanılan parti hareketi: '+(Array.isArray(order.stockMovements)?order.stockMovements.length:0),
        ...(state.customerReturns||[]).filter(item=>item.orderId===order.id).map(item=>'İade: '+returnText(item)),
        'Bu görünüm salt okunurdur; sipariş kaydını değiştirmez.'
      ],/^Sipariş cirosu$/);
    }
    // Satış, ürün teslim edilince (konsinyede bayi satışı bildirince) doğar; bütün ekranlar ciro ve alacakta bu tek kuralı kullanır.
    // Konsinye satırları kayıttan türetilir: state içinde yoktur, kimlikleriyle sipariş aranmaz.
    function salesOrders() {
      return HasatLogic.salesRecords(state).filter(order => order.delivery === 'Teslim Edildi');
    }
    function saleCountText(rows) {
      const dealer = rows.filter(order => order.consignmentSale).length, orders = rows.length - dealer;
      return [orders || !dealer ? orders + ' sipariş' : '', dealer ? dealer + ' bayi satışı' : ''].filter(Boolean).join(', ');
    }

    function orderLinesOf(order) {
      if (Array.isArray(order.lines) && order.lines.length) return order.lines;
      return [{ product: order.product, qty: order.qty, pkg: order.pkg, effectiveQty: order.effectiveQty }];
    }

    function getOrderListUnitPrice(product, pkgLabel, quantity) {
      const prices = state.listPrices || {};
      const definition = productCatalogEntry(product, { includeArchived: true });
      const name = definition ? definition.name : String(product || '');
      const known = Object.prototype.hasOwnProperty.call(prices, name) ? Number(prices[name]) :
        (Object.prototype.hasOwnProperty.call(prices, product) ? Number(prices[product]) : NaN);
      if (definition) {
        const regularPrice = Number.isFinite(known) ? Math.max(0, known) : Math.max(0, Number(definition.price) || 0);
        const bulkPrice = Math.max(0, Number(definition.bulkPrice) || 0);
        const threshold = Number(definition.bulkPriceThreshold) || 0;
        const requested = Number(quantity);
        return bulkPrice > 0 && threshold > 0 && Number.isFinite(requested) && requested >= threshold
          ? bulkPrice : regularPrice;
      }
      if (product === 'Zeytinyağı') return HasatLogic.getOrderListUnitPrice(product, pkgLabel, quantity, prices);
      return Number.isFinite(known) ? Math.max(0, known) : HasatLogic.getOrderListUnitPrice(product, pkgLabel, quantity, prices);
    }

    function computeOrderNetProfit(order) {
      const lines = orderLinesOf(order);
      let productCost = 0;
      let calculatedPkgCost = 0;
      let listTotal = 0;
      const hasFifoCostRecord = order.stockDeducted && Array.isArray(order.stockMovements) && order.stockMovements.length > 0;
      // Delivered orders must use their own reconciled FIFO movements. Never
      // substitute today's remaining-stock average for a historical sale.
      if (order.delivery === 'Teslim Edildi' &&
          (!HasatLogic.calculateSalesFinancials([order]).costDataComplete)) {
        const saleTotal = Number(order.saleTotal) || 0;
        const linesTotal = lines.reduce((sum, line) => sum +
          Math.max(0, Number(line.qty) || 0) * Math.max(0, Number(line.listUnitPriceSnapshot) || Number(line.unitPrice) || 0), 0);
        const discountPct = linesTotal > 0 ? Math.max(0, ((linesTotal - saleTotal) / linesTotal) * 100) : 0;
        return { net: null, pkgCost: Number(order.pkgCost) || 0,
          ship: Number(order.shippingCost) || 0, discountPct };
      }
      if (hasFifoCostRecord) {
        productCost = order.stockMovements.reduce((sum, movement) => sum + (Number(movement.qty) || 0) * (Number(movement.cost) || 0), 0);
      }
      for (const line of lines) {
        const product = line.product || order.product;
        const qty = Math.max(0, Number(line.qty) || 0);
        if (!hasFifoCostRecord) {
          const matches = getStockMatches(product);
          const stockQty = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
          const stockValue = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.cost) || 0), 0);
          const stockCost = stockQty > 0 ? stockValue / stockQty : 0;
          const physicalQty = orderLinePhysicalQty(line);
          const kgFactor = product === 'Zeytinyağı' ? (Number(state.oilKgPerLiter) || DEFAULT_OIL_KG_PER_LITRE) : 1;
          productCost += physicalQty * stockCost * kgFactor;
        }
        calculatedPkgCost += calcOrderPkgCost(product, qty, line.pkg).totalPkg;
        const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(product, line.pkg, qty) || Number(line.unitPrice) || 0;
        listTotal += qty * listUnit;
      }
      const pkgCost = typeof order.pkgCost === 'number' ? order.pkgCost : calculatedPkgCost;
      const saleTotal = Number(order.saleTotal) || 0;
      const discountPct = listTotal > 0 ? Math.max(0, ((listTotal - saleTotal) / listTotal) * 100) : 0;
      const ship = Number(order.shippingCost) || 0;
      const net = saleTotal - productCost - pkgCost - ship;
      return { net, pkgCost, ship, discountPct };
    }

    function getOrderCollected(order) { return HasatLogic.getOrderCollected(order); }

    function getOrderProductMetrics(order, productName) {
      const lines = orderLinesOf(order).filter(line => (line.product || order.product) === productName);
      if (!lines.length) return { revenue: 0, net: 0, discountPct: 0 };
      const allLines = orderLinesOf(order);
      const grossOf = line => Math.max(0, Number(line.qty) || 0) * Math.max(0, Number(line.unitPrice) || 0);
      const allGross = allLines.reduce((sum, line) => sum + grossOf(line), 0);
      const selectedGross = lines.reduce((sum, line) => sum + grossOf(line), 0);
      const orderRevenue = Math.max(0, Number(order.saleTotal) || 0);
      const revenue = allLines.length === 1 ? orderRevenue : (allGross > 0 ? orderRevenue * selectedGross / allGross : 0);
      const selectedQty = lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
      const factor = Number(state.oilKgPerLiter) || DEFAULT_OIL_KG_PER_LITRE;
      const expectedStockQty = lines.reduce((sum, line) => sum + orderLineStockQty(line), 0);
      const movements = Array.isArray(order.stockMovements) ? order.stockMovements : [];
      const matchingMovements = movements.filter(m => {
        const batch = state.stock.find(item => item.id === m.stockId);
        const labels = [m.product, m.name, m.category, batch && batch.name, batch && batch.category]
          .filter(Boolean).map(value => String(value).trim());
        return labels.some(value => value === productName || value.startsWith(productName + ' ('));
      });
      const movedQty = matchingMovements.reduce((sum, m) => sum + Math.max(0, Number(m.qty) || 0), 0);
      const hasProductCostException = (Array.isArray(order.costExceptions) ? order.costExceptions : [])
        .some(issue => !issue.product || issue.product === productName);
      const fifoQtyReconciles = Math.abs(movedQty - expectedStockQty) < 0.001;
      const fifoCostComplete = order.stockDeducted === true && expectedStockQty > 0 &&
        matchingMovements.length > 0 && !hasProductCostException &&
        (order.delivery !== 'Teslim Edildi' || fifoQtyReconciles) &&
        matchingMovements.every(m => !m.missingCost && Number.isFinite(Number(m.cost)) && Number(m.cost) > 0);
      let productCost = 0;
      let productCostComplete = fifoCostComplete;
      if (fifoCostComplete) {
        productCost = matchingMovements.reduce((sum, m) =>
          sum + Math.max(0, Number(m.qty) || 0) * Math.max(0, Number(m.cost) || 0), 0);
      } else if (order.delivery !== 'Teslim Edildi') {
        const matches = getStockMatches(productName);
        const stockQty = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0), 0);
        const stockValue = matches.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.cost) || 0), 0);
        const unitCost = stockQty > 0 ? stockValue / stockQty : 0;
        productCost = lines.reduce((sum, line) => {
          const physical = orderLinePhysicalQty(line);
          const lineFactor = productName === 'Zeytinyağı' ? factor : 1;
          return sum + physical * unitCost * lineFactor;
        }, 0);
        productCostComplete = unitCost > 0;
      }
      const packageCost = lines.reduce((sum, line) => sum + calcOrderPkgCost(productName, Number(line.qty) || 0, line.pkg).totalPkg, 0);
      const shippingShare = orderRevenue > 0 ? (Number(order.shippingCost) || 0) * revenue / orderRevenue : 0;
      const listTotal = lines.reduce((sum, line) => sum + (Number(line.listUnitPriceSnapshot) || Number(line.unitPrice) || 0) * (Number(line.qty) || 0), 0);
      const discountPct = listTotal > 0 ? Math.max(0, (listTotal - revenue) / listTotal * 100) : 0;
      return { revenue, net: productCostComplete ? revenue - productCost - packageCost - shippingShare : null, discountPct, selectedQty, productCostComplete };
    }


    function filterOrdersByPeriod(orders) {
      const p = state.orderPeriod || 'all';
      if (p === 'all') return orders;
      const days = p === '7d' ? 7 : 30;
      const cutoff = Date.now() - days * 86400000;
      return orders.filter(o => {
        const date = o.orderDate
          ? new Date(`${o.orderDate}T12:00:00`)
          : new Date(o.createdAt || 0);
        return Number.isFinite(date.getTime()) && date.getTime() >= cutoff;
      });
    }

    let orderViewState={search:'',product:'',delivery:'',payment:'',minQuantity:'',maxQuantity:'',sort:'date',direction:'desc'},customerViewState={search:'',filter:'all',group:'all',sort:'revenue',direction:'desc'};
    function orderDateValue(o){return String(o.orderDate||o.date||(o.createdAt||'').slice(0,10)||'');}
    function orderQuantityValue(o,product=''){return orderLinesOf(o).filter(l=>!product||(l.product||o.product)===product).reduce((s,l)=>s+(Number(l.qty)||0),0);}
    function getVisibleOrders(){const q=orderViewState.search.trim().toLocaleLowerCase('tr');const rows=filterOrdersByPeriod(state.orders).filter(o=>{if(o.dealerSale)return false;const lines=orderLinesOf(o),s=[o.customer,o.note,...lines.map(l=>l.product)].join(' ').toLocaleLowerCase('tr');return(!q||s.includes(q))&&(!orderViewState.product||lines.some(l=>(l.product||o.product)===orderViewState.product))&&(!orderViewState.delivery||o.delivery===orderViewState.delivery)&&(!orderViewState.payment||o.payment===orderViewState.payment)&&(!orderViewState.product||((orderViewState.minQuantity===''||orderQuantityValue(o,orderViewState.product)>=Number(orderViewState.minQuantity))&&(orderViewState.maxQuantity===''||orderQuantityValue(o,orderViewState.product)<=Number(orderViewState.maxQuantity))));});const k=orderViewState.sort,d=orderViewState.direction==='asc'?1:-1;rows.sort((a,b)=>{let x,y;if(k==='customer'){x=String(a.customer||'');y=String(b.customer||'');}else if(k==='amount'){x=Number(a.saleTotal)||0;y=Number(b.saleTotal)||0;}else if(k==='product'){x=orderLinesOf(a).map(l=>l.product||a.product||'').sort((u,v)=>u.localeCompare(v,'tr'))[0]||'';y=orderLinesOf(b).map(l=>l.product||b.product||'').sort((u,v)=>u.localeCompare(v,'tr'))[0]||'';}else if(k==='quantity'){x=orderQuantityValue(a,orderViewState.product);y=orderQuantityValue(b,orderViewState.product);}else if(k==='profit'){x=computeOrderNetProfit(a).net;y=computeOrderNetProfit(b).net;}else{x=orderDateValue(a);y=orderDateValue(b);}return(typeof x==='string'?x.localeCompare(y,'tr'):x-y)*d;});return rows;}
    function bindOrderViewControls(){const ids={orderSearchFilter:'search',orderProductFilter:'product',orderDeliveryFilter:'delivery',orderPaymentFilter:'payment',orderSortField:'sort',orderSortDirection:'direction',orderMinQuantityFilter:'minQuantity',orderMaxQuantityFilter:'maxQuantity'};Object.entries(ids).forEach(([id,k])=>{const e=document.getElementById(id);if(!e||e.dataset.sortBound)return;e.dataset.sortBound='1';['input','change'].forEach(t=>e.addEventListener(t,()=>{orderViewState[k]=e.value;renderOrders();}));});const reset=document.getElementById('resetOrderView');if(reset&&!reset.dataset.sortBound){reset.dataset.sortBound='1';reset.addEventListener('click',()=>{orderViewState={search:'',product:'',delivery:'',payment:'',minQuantity:'',maxQuantity:'',sort:'date',direction:'desc'};Object.entries(ids).forEach(([id,k])=>{const e=document.getElementById(id);if(e)e.value=orderViewState[k];});renderOrders();});}}
    function orderParts(order) {
      return order.orderGroupId ? state.orders.filter(item => item.orderGroupId === order.orderGroupId) : [order];
    }
    // Parçalı teslimatın kayıtları, sıralama ne olursa olsun tek sipariş başlığı altında durur.
    function groupOrderParts(orders) {
      const sections = [], byGroup = new Map();
      for (const order of orders) {
        const parts = orderParts(order);
        if (!order.orderGroupId) { sections.push({ parts: null, rows: [order] }); continue; }
        let section = byGroup.get(order.orderGroupId);
        if (!section) { section = { parts, rows: [] }; byGroup.set(order.orderGroupId, section); sections.push(section); }
        section.rows.push(order);
      }
      const rank = order => order.delivery === 'Teslim Edildi' ? '0' + (order.deliveryDate || '') : '1';
      byGroup.forEach(section => section.rows.sort((a, b) => rank(a).localeCompare(rank(b))));
      return sections;
    }
    function orderGroupRow(section) {
      const first = section.parts[0], sum = HasatLogic.summarizeOrderParts(section.parts);
      const cell = html => '<td class="py-3 px-3">' + html + '</td>';
      const progress = sum.products.map(row => {
        const pct = row.total > 0 ? Math.min(100, row.delivered / row.total * 100) : 0;
        return '<div>' + (sum.products.length > 1 ? escapeHtml(row.product) + ': ' : '') + '<strong>' + fmtNum(row.delivered, 3) + ' / ' + fmtNum(row.total, 3) + ' ' + escapeHtml(row.unit) + '</strong> teslim edildi</div>' +
          '<div class="progress-track" role="progressbar" aria-label="Teslimat" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '"><span style="width:' + pct.toFixed(1) + '%"></span></div>';
      }).join('');
      return '<tr class="party-row order-group-row"><td class="py-3 pr-4 font-medium">' + escapeHtml(first.customer || '') + '<div class="text-xs font-normal text-[#60675e]">Parçalı teslimat · ' + section.parts.length + ' kayıt</div></td>' +
        cell(escapeHtml(sum.products.map(row => row.product).join(' · '))) + cell(progress) + cell('—') +
        cell('<span class="status-badge ' + (sum.pendingParts ? 'is-partial">Kısmen teslim' : 'is-done">Tamamı teslim edildi') + '</span>') +
        cell('<div class="font-semibold">' + fmtTRY(sum.total) + '</div><div class="text-xs text-[#60675e]">Tahsil: ' + fmtTRY(sum.collected) + '</div><div class="text-xs text-[#60675e]">Kalan: ' + fmtTRY(sum.receivable) + '</div>') + cell('—') +
        '<td class="py-3 pl-3 text-right">' + (sum.receivable > 0.004 ? '<button type="button" data-add-payment="' + escapeHtml(first.id) + '" class="row-cta">Tahsilat ekle</button>' : '') + '</td></tr>';
    }
    function deliveryQuantityProblem(lines, quantities) {
      let any = false, all = true;
      for (let i = 0; i < lines.length; i += 1) {
        const total = Number(lines[i].qty) || 0, qty = Number(quantities[i]);
        const step = productQuantityStep(lines[i].productId || lines[i].product);
        if (!Number.isFinite(qty) || qty < 0 || qty > total + 0.000001) return (lines[i].product || 'Ürün') + ' için teslim edilen miktar 0 ile ' + fmtNum(total, 3) + ' arasında olmalıdır.';
        const full = Math.abs(qty - total) < 0.000001;
        if (!full && Math.abs(qty / step - Math.round(qty / step)) > 0.000001) return (lines[i].product || 'Ürün') + ' miktarı ' + fmtNum(step, 3) + ' ve katları olmalıdır.';
        if (qty > 0) any = true;
        if (!full) all = false;
      }
      return !any ? 'En az bir ürün için teslim edilen miktarı girin.' : (all && lines === draftOrderLines ? 'Tüm miktar teslim edildiyse Teslimat alanında “Tamamı teslim edildi” seçin.' : '');
    }
    // Ambalaj gideri, ambalaj stoktan çıktığı andaki güncel birim maliyetle sabitlenir.
    function splitForDelivery(order, quantities, deliveryDate) {
      return HasatLogic.splitOrderForDelivery(order, quantities, {
        deliveryDate, remainingId: 'o_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        packageFor: (line, qty) => {
          const pkg = calcOrderPkgCost(line.product || order.product, qty, line.pkg);
          return { count: pkg.count, cost: pkg.totalPkg };
        }
      });
    }
    function commitOrderChange(previousState, message) {
      if (!saveState()) { state = previousState; renderAll(); renderOrders(); return false; }
      renderAll(); renderOrders(); renderPackagingCosts();
      showToast(message);
      return true;
    }
    function openDeliveryDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || order.delivery === 'Teslim Edildi' || order.stockDeducted) return;
      const lines = orderLinesOf(order), today = HasatLogic.toLocalDateKey(new Date()), promised = HasatLogic.promisedDay(order);
      const labelOf = line => (line.product || order.product) + (line.pkg ? ' · ' + line.pkg : '') + ' — teslim edilen (' + (line.qtyUnit || productSaleUnit(line.product || order.product)) + ')';
      editWithDialog({
        title: 'Teslimat kaydet', intro: (order.customer || 'Müşteri') + ' · Tamamı teslim edilmediyse miktarı azaltın; kalan kısım beklemeye devam eder.', submitLabel: 'Teslim et',
        fields: [...lines.map((line, i) => ({ key: 'qty' + i, type: 'number', wide: true, label: labelOf(line), value: Number(line.qty) || 0 })),
          { key: 'date', type: 'date', label: 'Teslim tarihi', value: today },
          { key: 'next', type: 'date', required: false, label: 'Kalan olursa söz verilen gün', value: promised > today ? promised : '' }]
      }, ask => {
        const quantities = lines.map((line, i) => { const value = ask(labelOf(line), String(line.qty), 'qty' + i); return value === null || value === '' ? NaN : Number(value); });
        const date = ask('Teslim tarihi', today, 'date');
        if (date === null) return false;
        const problem = deliveryQuantityProblem(lines, quantities);
        if (problem) { showToast(problem); return false; }
        const index = state.orders.findIndex(item => item.id === orderId);
        if (index < 0 || state.orders[index].stockDeducted) return false;
        const previousState = structuredClone(state);
        const parts = splitForDelivery(state.orders[index], quantities, date || today);
        const next = parts.remaining ? ask('Kalan için söz verilen gün', promised > today ? promised : '', 'next') : null;
        if (parts.remaining) { if (next) parts.remaining.promisedDate = next; else delete parts.remaining.promisedDate; }
        if (!applyOrderStockDelta(parts.delivered, -1)) { state = previousState; return false; }
        state.orders.splice(index, 1, ...[parts.delivered, parts.remaining].filter(Boolean));
        return commitOrderChange(previousState, parts.remaining ? 'Kısmi teslimat kaydedildi; kalan kısım bekliyor.' : 'Teslimat kaydedildi; stok güncellendi.');
      });
    }
    // Söz verilen gün geçtiyse gecikme, yoksa tarih yazılır; tarihi olmayan siparişte boş metin.
    function promiseText(order) {
      const day = HasatLogic.promisedDay(order), today = HasatLogic.toLocalDateKey(new Date());
      if (!day) return '';
      return day < today ? Math.round((Date.parse(today) - Date.parse(day)) / 86400000) + ' gün gecikti' : day === today ? 'Bugün teslim' : 'Söz: ' + fmtDate(day);
    }
    function openPromiseDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || order.delivery === 'Teslim Edildi') return;
      editWithDialog({ title: 'Söz verilen teslim tarihi', intro: (order.customer || 'Müşteri') + ' · ' + orderProductsText(order),
        fields: [{ key: 'date', type: 'date', required: false, wide: true, label: 'Teslim tarihi (silmek için boş bırakın)', value: HasatLogic.promisedDay(order) }] }, ask => {
        const day = ask('Söz verilen teslim tarihi', HasatLogic.promisedDay(order), 'date'), target = state.orders.find(item => item.id === orderId);
        if (day === null || !target) return false;
        if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) { showToast('Geçerli bir tarih seçin.'); return false; }
        if (day && day < String(target.orderDate || '')) { showToast('Söz verilen teslim tarihi sipariş tarihinden önce olamaz.'); return false; }
        const previousState = structuredClone(state);
        if (day) target.promisedDate = day; else delete target.promisedDate;
        return commitOrderChange(previousState, day ? 'Söz verilen teslim tarihi: ' + fmtDate(day) + '.' : 'Söz verilen teslim tarihi kaldırıldı.');
      });
    }

    /* Günlük teslimat listesi: satırlar HasatLogic.deliveryList'ten gelir. Adres ve telefon müşteri kaydından okunur, siparişe yazılmaz. */
    let deliveryListDay = '';
    const currentDeliveryList = () => {
      const today = HasatLogic.toLocalDateKey(new Date()), day = deliveryListDay || today;
      return { today, day, list: HasatLogic.deliveryList(state.orders, day, today) };
    };
    const deliveryLoadText = row => row.product + (row.pkg && row.count > 0 ? ' · ' + row.pkg + ' × ' + fmtNum(row.count, 0) : '') + ' — ' + fmtNum(row.qty, 3) + ' ' + row.unit;
    function renderDeliveryList() {
      const { today, day, list } = currentDeliveryList(), isToday = day === today;
      const todayDue = isToday ? list.due.length : HasatLogic.deliveryList(state.orders, today, today).due.length;
      document.getElementById('deliveryListSummary').textContent = [todayDue ? 'bugün ' + todayDue : 'bugün yok', list.overdue.length ? list.overdue.length + ' gecikmiş' : '', list.undated.length ? list.undated.length + ' tarihsiz' : ''].filter(Boolean).join(' · ');
      const input = document.getElementById('deliveryListDate');
      if (document.activeElement !== input) input.value = day;
      document.getElementById('deliveryListDays').innerHTML = [...new Set([today, ...list.days.map(row => row.date)])].slice(0, 5).map(date =>
        '<button type="button" class="row-cta" data-delivery-day="' + escapeHtml(date) + '" aria-pressed="' + (date === day) + '">' + (date === today ? 'Bugün' : escapeHtml(fmtDate(date).slice(0, 5))) + ' (' + (list.days.find(row => row.date === date)?.count || 0) + ')</button>').join('');
      const row = item => {
        const o = item.order, contact = customerRecordOf(o.customer) || {}, phone = String(contact.phone || '').trim(), dial = HasatLogic.normalizePhone(phone);
        return '<li><div><strong>' + escapeHtml(o.customer || 'Müşteri belirtilmemiş') + '</strong>' + (item.late ? ' <span class="status-badge is-due">' + item.late + ' gün gecikti</span>' : '') +
          '<small>' + escapeHtml(orderProductsText(o)) + '</small>' + (o.note ? '<small>Not: ' + escapeHtml(o.note) + '</small>' : '') +
          (contact.address ? '<small>' + escapeHtml(contact.address) + '</small>' : '') + (phone ? '<small>' + (dial ? '<a href="tel:+' + escapeHtml(dial) + '">' + escapeHtml(phone) + '</a>' : escapeHtml(phone)) + '</small>' : '') +
          (item.collect > 0 ? '<small>Tahsil edilecek: <b>' + fmtTRY(item.collect) + '</b></small>' : '') + '</div><div class="delivery-actions">' +
          '<button type="button" class="row-cta" data-promise-order="' + escapeHtml(o.id) + '">' + (item.date ? 'Tarihi değiştir' : 'Tarih ver') + '</button><button type="button" class="row-cta is-primary" data-deliver-order="' + escapeHtml(o.id) + '">Teslim et</button></div></li>';
      };
      const section = (title, rows) => rows.length ? '<h3>' + escapeHtml(title) + ' <span>' + rows.length + '</span></h3><ul>' + rows.map(row).join('') + '</ul>' : '';
      document.getElementById('deliveryListPrint').disabled = !list.planned.length;
      document.getElementById('deliveryListBody').innerHTML = (isToday ? section('Gecikenler', list.overdue) : '') +
        (section(isToday ? 'Bugün teslim edilecekler' : fmtDate(day) + ' teslimatları', list.due) || '<p class="is-empty">' + (isToday ? 'Bugün için söz verilmiş teslimat yok.' : 'Bu gün için söz verilmiş teslimat yok.') + '</p>') +
        (list.load.length ? '<h3>Yüklenecekler</h3><ul class="delivery-load">' + list.load.map(item => '<li>' + escapeHtml(deliveryLoadText(item)) + '</li>').join('') + (list.collect > 0 ? '<li><b>Toplam tahsil edilecek: ' + fmtTRY(list.collect) + '</b></li>' : '') + '</ul>' : '') +
        (isToday ? section('Tarihi belli olmayanlar', list.undated) : '');
    }
    document.getElementById('deliveryListDate').addEventListener('change', event => { deliveryListDay = event.target.value; renderDeliveryList(); });
    document.getElementById('deliveryListPrint').addEventListener('click', printDeliveryList);
    document.getElementById('deliveryList').addEventListener('click', event => {
      const data = event.target.closest('button')?.dataset;
      if (data?.deliveryDay) { deliveryListDay = data.deliveryDay; renderDeliveryList(); }
      else if (data?.promiseOrder) openPromiseDialog(data.promiseOrder);
      else if (data?.deliverOrder) openDeliveryDialog(data.deliverOrder);
    });
    function undoDelivery(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || !order.stockDeducted) return;
      const previousState = structuredClone(state);
      if (!applyOrderStockDelta(order, 1)) { state = previousState; return; }
      order.delivery = 'Teslim Edilmedi';
      order.awaitingDelivery = true;
      order.deliveryDate = '';
      commitOrderChange(previousState, 'Teslimat geri alındı; ürün ve ambalaj stoğa döndü.');
    }
    const returnText = item => fmtDate(item.date) + ' · ' + item.summary + ' · ' + fmtTRY(item.amount) + (item.refund > 0 ? ' (geri ödenen ' + fmtTRY(item.refund) + ')' : '') + (item.stockChanged === false ? ' · stok değişmedi' : item.resellable ? ' · stoğa döndü' : ' · fireye yazıldı') + (item.reason ? ' · ' + item.reason : '');
    // Müşteri iadesi: satılabilir ürün aynı partiye ve ambalaj stoğuna döner, satılamayan ürün fire kaydı olur.
    function openReturnDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order || order.delivery !== 'Teslim Edildi') return;
      if (hasOutstandingReturnableContainersForOrder(order)) { showToast('Bu siparişin iade bidonu müşteride görünüyor. Önce “Bidon iade alındı” kaydını yapın.'); return; }
      const lines = orderLinesOf(order), untraced = [];
      // Deneme hesabı: hangi ürünlerin parti izi yoksa partisi kullanıcıya sorulur.
      try {
        HasatLogic.splitOrderForReturn(order, lines.map(line => line.qty), { stockQtyOf: orderLineStockQty, untracedMovement: (line, qty) => { untraced.push(line); return { stockId: 'deneme', qty }; } });
      } catch (error) { showToast(error.message); return; }
      const askBatch = order.stockDeducted === true ? untraced : [];
      const batchesOf = line => getStockMatches(line.productId || line.product || order.product);
      const noBatch = askBatch.find(line => !batchesOf(line).length);
      if (noBatch) { showToast((noBatch.product || order.product) + ' için iadenin bağlanacağı stok partisi yok. Önce bu ürünün tedarik kaydını ekleyin.'); return; }
      const today = HasatLogic.toLocalDateKey(new Date());
      const labelOf = line => (line.product || order.product) + (line.pkg ? ' · ' + line.pkg : '') + ' — iade edilen (' + (line.qtyUnit || productSaleUnit(line.product || order.product)) + ', en çok ' + fmtNum(line.qty, 3) + ')';
      editWithDialog({
        title: 'Müşteriden iade al', intro: (order.customer || 'Müşteri') + ' · İade tutarı önce bu siparişin borcundan düşer. Fazla ödenen kısım müşteriye geri verilmiş olarak kaydedilir.' + (askBatch.length ? ' Bu eski siparişte parti kaydı yok; ürünün hangi partiden olduğunu seçin.' : '') + (order.stockDeducted === true ? '' : ' Bu eski sipariş stoktan hiç düşülmemiş; iadede de stok değişmez.'), submitLabel: 'İadeyi hazırla',
        fields: [...lines.map((line, i) => ({ key: 'qty' + i, type: 'number', wide: true, label: labelOf(line), value: 0 })),
          { key: 'target', type: 'select', wide: true, label: 'Ürünün durumu', value: 'stock', options: () => [{ value: 'stock', label: 'Satılabilir, stoğa geri koy' }, { value: 'waste', label: 'Satılamaz, fireye yaz' }] },
          ...askBatch.map((line, i) => ({ key: 'batch' + i, type: 'select', wide: true, label: (line.product || order.product) + ' hangi partiden?', value: '', options: () => batchesOf(line).map(batch => ({ value: batch.id, label: (batch.batchCode || batch.name || 'Parti') + ' · kalan ' + fmtNum(batch.qty, 3) + ' ' + (batch.unit || 'kg') })) })),
          { key: 'date', type: 'date', label: 'İade tarihi', value: today }, { key: 'reason', required: false, label: 'Neden (isteğe bağlı)', value: '' }]
      }, ask => {
        const quantities = lines.map((line, i) => { const value = ask(labelOf(line), '0', 'qty' + i); return value === null || value === '' ? NaN : Number(value); });
        const target = ask('Ürünün durumu (stock / waste)', 'stock', 'target'), date = ask('İade tarihi', today, 'date'), reason = ask('Neden', '', 'reason');
        if (target === null || date === null || reason === null) return false;
        const batches = new Map();
        for (const [i, line] of askBatch.entries()) {
          const options = batchesOf(line), id = ask('Parti', options[0].id, 'batch' + i), batch = options.find(item => item.id === id);
          if (!batch) { showToast('Ürünün stok partisini seçin.'); return false; }
          batches.set(line.productId || line.product, batch.id);
        }
        return returnOrderItems(orderId, quantities, { resellable: target !== 'waste', date: date || today, reason: reason.trim().slice(0, 100), batches });
      });
    }

    function returnOrderItems(orderId, quantities, { resellable, date, reason, batches = new Map() }) {
      const index = state.orders.findIndex(item => item.id === orderId), order = state.orders[index];
      if (!order || order.delivery !== 'Teslim Edildi') return false;
      const tracked = order.stockDeducted === true;
      const lines = orderLinesOf(order), countOf = (line, qty) => calcOrderPkgCost(line.product || order.product, qty, line.pkg).count;
      const problem = deliveryQuantityProblem(lines, quantities).replace(/teslim edilen miktar/g, 'iade miktarı');
      if (problem) { showToast(problem); return false; }
      const broken = lines.find((line, i) => quantities[i] > 0 && line.productId !== 'prd_walnut' && line.product !== 'Ceviz' &&
        countOf(line, quantities[i]) + countOf(line, Number(line.qty) - quantities[i]) !== countOf(line, line.qty));
      if (broken) { showToast((broken.product || 'Ürün') + ' için iade miktarı tam ambalaj olmalıdır (' + broken.pkg + ').'); return false; }
      let parts;
      const untracedMovement = (line, qty) => {
        if (!tracked) return { stockId: 'stok-dışı', qty, cost: 0 };
        const batch = state.stock.find(item => item.id === batches.get(line.productId || line.product));
        return batch ? { stockId: batch.id, productId: batch.productId || line.productId || null, name: batch.name, category: batch.category, cost: Number(batch.cost) || 0, qty,
          procurementId: batch.procurementId || null, batchCode: batch.batchCode || null, batchName: batch.batchName || batch.name || null, procurementDate: batch.procurementDate || null, supplier: batch.supplier || null } : null;
      };
      try { parts = HasatLogic.splitOrderForReturn(order, quantities, { date, stockQtyOf: orderLineStockQty, packageCountOf: countOf, untracedMovement }); }
      catch (error) { showToast(error.message); return false; }

      const previousState = structuredClone(state), stamp = Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const fail = message => { state = previousState; showToast(message); return false; };
      const restored = tracked && resellable ? parts.returnedLines.flatMap(item => item.stockMovements) : [];
      const undo = { order: structuredClone(order), index, restored: structuredClone(restored), packages: [], wasteLogs: [], expenseId: '', kept: null };
      if (restored.length && !restoreOrderStockMovements(restored)) return fail('İade edilen ürünün stok partisi doğrulanamadı; hiçbir kayıt değişmedi.');
      const summary = [];
      parts.returnedLines.forEach((item, i) => {
        const { line, qty } = item, product = line.product || order.product, unit = line.qtyUnit || productSaleUnit(product);
        const definition = productCatalogEntry(line.productId || product, { includeArchived: true });
        const pack = productPackageDefinition(line.productId || product, line.pkg || '', { includeInactive: true });
        const returnable = line.packageReturnableSnapshot === true || !!(pack && pack.returnable) || HasatLogic.isReturnableContainer(line.pkg || '');
        const isPackaging = !!line.pkg && line.pkg !== 'Ambalajsız' && (line.packageIsPackagingSnapshot === undefined ? !(pack && pack.isPackaging === false) : line.packageIsPackagingSnapshot === true);
        const count = isPackaging && !returnable ? item.packageCount : 0;
        summary.push(product + ' ' + fmtNum(qty, 3) + ' ' + unit + (line.pkg ? ' (' + line.pkg + ')' : ''));
        if (!tracked) return;
        if (resellable) {
          if (count > 0) { state.pkgStock[line.pkg] = (Number(state.pkgStock[line.pkg]) || 0) + count; undo.packages.push([line.pkg, count]); }
          return;
        }
        // Stok zaten satışta düşmüştü; çıkış hareketi siparişten fire kaydına taşınır, stok ikinci kez düşmez.
        const productCost = item.stockMovements.reduce((sum, row) => sum + Number(row.qty) * (Number(row.cost) || 0), 0);
        const factor = Number(line.saleToStockFactorSnapshot) || (definition && definition.id === 'prd_oil' ? Number(state.oilKgPerLiter) : Number(definition && definition.saleToStockFactor)) || 1;
        state.wasteLogs = state.wasteLogs || [];
        state.wasteLogs.unshift({
          id: 'w_' + stamp + '_' + i, date, type: 'Fire', personName: (order.customer || 'Müşteri') + ' (iade)', product, productId: definition ? definition.id : null,
          saleUnitSnapshot: unit, saleToStockFactorSnapshot: factor, stockUnitSnapshot: definition ? definition.stockUnit : 'kg',
          package: count > 0 ? line.pkg : 'Ambalajsız', packageCount: count, qty, qtyUnit: unit,
          stockQty: Number(item.stockMovements.reduce((sum, row) => sum + Number(row.qty), 0).toFixed(3)),
          costImpact: Number((productCost + item.packageCost).toFixed(2)), productCostImpact: Number(productCost.toFixed(2)), packageCostImpact: item.packageCost,
          stockMovements: item.stockMovements.map(row => ({ ...row }))
        });
        undo.wasteLogs.push({ id: state.wasteLogs[0].id, mark: wasteMark(state.wasteLogs[0]) });
      });
      const shipping = Number(order.shippingCost) || 0;
      // Tüm sipariş iade edilirse satış kalkar, ama ödenmiş kargo gerçek bir giderdir ve kaybolmaz.
      if (!parts.kept && shipping > 0) {
        state.operatingExpenses = state.operatingExpenses || [];
        undo.expenseId = 'expense_' + stamp;
        state.operatingExpenses.push({ id: undo.expenseId, date, name: 'İade edilen siparişin kargosu', amount: shipping, note: order.customer || '' });
      }
      if (parts.kept) undo.kept = { mark: orderMark(parts.kept), paymentIds: (parts.kept.payments || []).map(row => row.id) };
      state.customerReturns = Array.isArray(state.customerReturns) ? state.customerReturns : [];
      state.customerReturns.unshift({ id: 'ret_' + stamp, orderId, orderDate: order.orderDate || '', date, customer: order.customer || '', summary: summary.join(' + '), amount: parts.amount, refund: parts.refund, resellable, stockChanged: tracked, full: !parts.kept, reason, undo });
      state.orders.splice(index, 1, ...(parts.kept ? [parts.kept] : []));
      return commitOrderChange(previousState, 'İade: ' + fmtTRY(parts.amount) + ' satıştan düştü' + (parts.refund > 0 ? '; müşteriye geri ödenen ' + fmtTRY(parts.refund) : '') + (!tracked ? '. Stok değişmedi.' : resellable ? '. Ürün stoğa döndü.' : '. Ürün fireye yazıldı.'));
    }

    // İadeyi geri alma: iade edilen miktar, tutar, ambalaj ve fire kaydı birebir eski hâline döner.
    // İadeden sonra ilgili kayıt değiştiyse tahmin yürütülmez, işlem durur.
    const movementMark = rows => (rows || []).reduce((map, row) => ({ ...map, [row.stockId]: Number(((map[row.stockId] || 0) + Number(row.qty)).toFixed(3)) }), {});
    const orderMark = o => JSON.stringify([o.delivery, Number(o.saleTotal), orderLinesOf(o).map(line => [line.product, line.pkg || '', Number(line.qty)]), Object.entries(movementMark(o.stockMovements)).sort()]);
    const wasteMark = w => JSON.stringify([w.product, Number(w.qty), Number(w.packageCount), Object.entries(movementMark(w.stockMovements)).sort()]);
    function undoReturn(returnId) {
      const record = (state.customerReturns || []).find(item => item.id === returnId), undo = record && record.undo;
      if (!undo) return false;
      const stop = message => { showToast('İade geri alınamadı: ' + message + ' Hiçbir kayıt değişmedi.'); return false; };
      const index = state.orders.findIndex(item => item.id === record.orderId), current = state.orders[index];
      if (undo.kept ? !current || orderMark(current) !== undo.kept.mark : current) return stop('sipariş iadeden sonra değişmiş. Aynı siparişte daha yeni bir iade varsa önce onu geri alın.');
      const needs = Object.entries(movementMark(undo.restored));
      if (needs.some(([id, qty]) => !(Number((state.stock.find(item => item.id === id) || {}).qty) + 0.0005 >= qty))) return stop('stoğa dönen ürün yeniden satılmış veya partisi değişmiş.');
      const packs = undo.packages.reduce((map, [name, count]) => ({ ...map, [name]: (map[name] || 0) + count }), {});
      if (Object.entries(packs).some(([name, count]) => !(Number(state.pkgStock[name]) >= count))) return stop('stoğa dönen ambalaj yeniden kullanılmış.');
      const logs = undo.wasteLogs.map(item => ({ ...item, log: (state.wasteLogs || []).find(log => log.id === item.id) }));
      if (logs.some(item => !item.log || wasteMark(item.log) !== item.mark)) return stop('iadenin fire kaydı sonradan düzenlenmiş.');

      const previousState = structuredClone(state), restored = structuredClone(undo.order);
      for (const [id, qty] of needs) { const batch = state.stock.find(item => item.id === id); batch.qty = Math.max(0, Number((Number(batch.qty) - qty).toFixed(3))); }
      for (const [name, count] of Object.entries(packs)) state.pkgStock[name] -= count;
      state.wasteLogs = (state.wasteLogs || []).filter(log => !undo.wasteLogs.some(item => item.id === log.id));
      if (undo.expenseId) state.operatingExpenses = (state.operatingExpenses || []).filter(item => item.id !== undo.expenseId);
      if (current) {
        // İadeden sonra yazılan not, tarih ve tahsilatlar korunur.
        for (const key of ['customer', 'note', 'shippingCost', 'orderDate', 'deliveryDate', 'paymentTerm', 'dueDate']) if (key in current) restored[key] = current[key];
        for (const row of HasatLogic.getOrderPayments(current).filter(row => !undo.kept.paymentIds.includes(row.id))) {
          HasatLogic.setOrderCollected(restored, getOrderCollected(restored) + Number(row.amount), row);
        }
        state.orders[index] = restored;
      } else state.orders.splice(Math.min(undo.index, state.orders.length), 0, restored);
      state.customerReturns = state.customerReturns.filter(item => item.id !== returnId);
      return commitOrderChange(previousState, 'İade geri alındı; sipariş, tahsilat ve stok iade öncesine döndü.');
    }
    function renderOrderReturns() {
      const rows = state.customerReturns || [];
      document.getElementById('orderReturns').classList.toggle('hidden', !rows.length);
      document.getElementById('orderReturnsCount').textContent = rows.length + ' kayıt';
      document.getElementById('orderReturnsList').innerHTML = rows.map(item => '<li><div><strong>' + escapeHtml(item.customer || 'Müşteri belirtilmemiş') + '</strong><small>' + escapeHtml((item.full ? 'Siparişin tamamı · ' : '') + returnText(item)) + '</small></div>' +
        (item.undo ? '<button type="button" class="row-cta" data-undo-return="' + escapeHtml(item.id) + '">Geri al</button>' : '') + '</li>').join('');
    }
    document.getElementById('orderReturnsList').addEventListener('click', e => { if (e.target.dataset.undoReturn) undoReturn(e.target.dataset.undoReturn); });

    function openPaymentDialog(orderId) {
      const order = state.orders.find(item => item.id === orderId);
      if (!order) return;
      const receivable = HasatLogic.summarizeOrderParts(orderParts(order)).receivable, today = HasatLogic.toLocalDateKey(new Date());
      editWithDialog({
        title: 'Tahsilat ekle', intro: (order.customer || 'Müşteri') + ' · Kalan: ' + fmtTRY(receivable), submitLabel: 'Tahsilatı ekle',
        fields: [{ key: 'amount', type: 'number', min: 0.01, label: 'Alınan tutar (₺)', value: receivable.toFixed(2) },
          { key: 'date', type: 'date', label: 'Tahsilat tarihi', value: today },
          { key: 'note', wide: true, required: false, label: 'Not (isteğe bağlı)', value: '' }]
      }, ask => {
        const raw = ask('Alınan tutar (₺)', receivable.toFixed(2), 'amount');
        const amount = Math.round(Number(raw) * 100) / 100;
        if (raw === null || !Number.isFinite(amount) || amount <= 0 || amount > receivable + 0.004) {
          if (raw !== null) showToast('Tutar sıfırdan büyük olmalı ve kalan ' + fmtTRY(receivable) + ' tutarını aşmamalıdır.');
          return false;
        }
        const date = ask('Tahsilat tarihi', today, 'date'), note = ask('Not', '', 'note');
        if (date === null) return false;
        const previousState = structuredClone(state);
        // Önce teslim edilmiş kısmın alacağı kapanır; artan tutar bekleyen kısma ön ödeme olur.
        const parts = orderParts(state.orders.find(item => item.id === orderId))
          .sort((a, b) => (a.delivery === 'Teslim Edildi' ? 0 : 1) - (b.delivery === 'Teslim Edildi' ? 0 : 1));
        let left = amount;
        for (const part of parts) {
          const share = Math.min(left, Math.max(0, (Number(part.saleTotal) || 0) - getOrderCollected(part)));
          if (share < 0.005) continue;
          HasatLogic.setOrderCollected(part, getOrderCollected(part) + share, { date: date || today, note: String(note || '').trim() });
          left -= share;
        }
        return commitOrderChange(previousState, 'Tahsilat kaydedildi: ' + fmtTRY(amount));
      });
    }
    // Yalnız ekrana çizilen satır sınırlanır; arama, sıralama ve toplamlar tüm kayıtları kullanır.
    const ORDER_PAGE_SIZE = 50;
    let orderPage = { view: '', limit: ORDER_PAGE_SIZE };
    function renderOrders() {
      const tbody = document.getElementById('orderTableBody');
      if (!tbody) return;
      const periodSel = document.getElementById('orderPeriodFilter');
      if (periodSel) periodSel.value = state.orderPeriod || 'all';
      bindOrderViewControls();
      const visibleOrders=getVisibleOrders();const count=document.getElementById('orderViewCount');const orderSections=groupOrderParts(visibleOrders);
      const view = JSON.stringify([state.orderPeriod || 'all', orderViewState]);
      if (orderPage.view !== view) orderPage = { view, limit: ORDER_PAGE_SIZE };
      const shownSections = orderSections.slice(0, orderPage.limit), hiddenCount = orderSections.length - shownSections.length;
      if (count) count.textContent = hiddenCount ? orderSections.length + ' siparişin ilk ' + shownSections.length + ' tanesi gösteriliyor.' : orderSections.length + ' sipariş gösteriliyor.';
      document.getElementById('orderMore').classList.toggle('hidden', !hiddenCount);
      document.getElementById('orderMoreText').textContent = orderSections.length + ' siparişin ilk ' + shownSections.length + ' tanesi gösteriliyor.';
      document.getElementById('orderMoreBtn').textContent = Math.min(ORDER_PAGE_SIZE, hiddenCount) + ' sipariş daha göster';
      const orderRow = o => {
        const customerRecord = (state.customers || []).find(c => String(c.name || '').trim().toLocaleLowerCase('tr-TR') === String(o.customer || '').trim().toLocaleLowerCase('tr-TR'));
        const customerNote = String(customerRecord && customerRecord.note || '').trim();
        const info = computeOrderNetProfit(o);
        const s = Number(o.saleTotal) || 0;
        const lines = orderLinesOf(o);
        // Present order lines grouped by product, while preserving every package/price line
        // as an independent underlying record for totals, stock and cost calculations.
        const productGroups = new Map();
        for (const line of lines) {
          const product = line.product || o.product || '-';
          if (!productGroups.has(product)) productGroups.set(product, { product, qty: 0, unit: line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg'), packages: new Map() });
          const group = productGroups.get(product);
          group.qty += Number(line.qty) || 0;
          const packageName = product === 'Ceviz' ? 'Ambalajsız' : (line.pkg || 'Ambalajsız');
          const packageCount = product === 'Ceviz' ? 0 : calcOrderPkgCost(product, line.qty, line.pkg).count;
          const packageKey = packageName;
          const current = group.packages.get(packageKey) || { name: packageName, count: 0, qty: 0, unit: group.unit };
          current.count += packageCount;
          current.qty += Number(line.qty) || 0;
          group.packages.set(packageKey, current);
        }
        const groupedProducts = [...productGroups.values()];
        const productLabel = groupedProducts.map(group => group.product).join(' · ');
        const qtyLabel = groupedProducts.map(group => groupedProducts.length > 1 ? `${group.product}: ${fmtNum(group.qty)} ${group.unit}` : `${fmtNum(group.qty)} ${group.unit}`).join(' · ');
        const pkgLabel = groupedProducts.map(group => {
          const details = [...group.packages.values()].map(pkg => pkg.name === 'Ambalajsız'
            ? 'Ambalajsız'
            : `${pkg.name} × ${pkg.count}`).join(', ');
          return groupedProducts.length > 1 ? `${group.product}: ${details}` : details;
        }).join(' · ');
        const returnableRequired = (returnableContainerRequirements(o) || []).reduce((sum, item) => sum + item.count, 0);
        const returnableOutstanding = returnableAssetsForOrder(o).length;
        const returnableReturned = (state.returnableContainerAssets || []).filter(asset =>
          asset.status === 'available' && asset.lastOrderId === o.id && asset.returnedAt).length;
        const returnableStatus = returnableRequired > 0
          ? (returnableOutstanding > 0 ? `<div class="text-xs text-amber-700 mt-1">İade bidonu müşteride: ${returnableOutstanding} adet</div>`
            : (returnableReturned >= returnableRequired ? '<div class="text-xs text-olive-700 mt-1">İade bidonu geri alındı</div>'
              : '<div class="text-xs text-amber-700 mt-1">İade bidonu kaydı kontrol edilmeli</div>'))
          : '';
        const canEdit = true;
        const isDelivered = o.delivery === 'Teslim Edildi';
        const collectedTotal = getOrderCollected(o);
        const payments = HasatLogic.getOrderPayments(o);
        return `
          <tr class="${o.orderGroupId && orderParts(o).length > 1 ? 'order-part' : ''}">
            <td class="py-3 pr-4 font-medium">${escapeHtml(o.customer || '')}${customerNote ? ` <span class="text-xs text-[#60675e] font-normal">(${escapeHtml(customerNote)})</span>` : ''}${o.note ? `<div class="text-xs text-[#60675e] font-normal">${escapeHtml(o.note)}</div>` : ''}</td>
            <td class="py-3 px-3 text-[#60675e]">${escapeHtml(productLabel)} ${info.discountPct >= 0.05 ? `<span class="text-xs text-amberwarm-700 whitespace-nowrap">(${fmtPct(info.discountPct)} indirim)</span>` : ''}</td>
            <td class="py-3 px-3 text-right">${escapeHtml(qtyLabel)}</td>
            <td class="py-3 px-3">${escapeHtml(pkgLabel)} <span class="text-xs text-[#60675e]">(${fmtTRY(info.pkgCost)} · Kargo ${fmtTRY(info.ship)})</span>${returnableStatus}</td>
            <td class="py-3 px-3 space-y-1 text-xs">
              <div class="text-[#60675e]">Sipariş: ${escapeHtml(fmtDate(o.orderDate || (o.createdAt || '').slice(0, 10) || '—'))}</div>
              ${isDelivered ? `<span class="status-badge is-done">Teslim edildi</span><input type="date" aria-label="Teslim tarihi" data-order-delivery-date="${escapeHtml(o.id)}" value="${escapeHtml(o.deliveryDate || '')}" class="px-1.5 py-0.5 text-xs rounded border border-[#dcd9cf] bg-white" />` : `<span class="status-badge ${promiseText(o).includes('gecikti') ? 'is-due' : 'is-waiting'}">Teslim bekliyor</span>${promiseText(o) ? `<div class="promise-text">${escapeHtml(promiseText(o))}</div>` : ''}<button type="button" data-promise-order="${escapeHtml(o.id)}" class="text-xs text-olive-700 hover:underline">${HasatLogic.promisedDay(o) ? 'Tarihi değiştir' : 'Teslim tarihi ver'}</button>`}
            </td>
            <td class="py-3 px-3">
              <div class="font-semibold whitespace-nowrap">${fmtTRY(s)}</div>
              <span class="status-badge ${{ 'Ödendi': 'is-done', 'Kısmen Ödendi': 'is-partial' }[o.payment] || 'is-due'}">${escapeHtml(o.payment || 'Ödenmedi')}</span>
              ${s - collectedTotal > 0.004 ? `<div class="text-xs text-[#60675e] mt-1">Kalan: ${fmtTRY(s - collectedTotal)}</div>` : ''}
              <details class="row-details"><summary>Ödeme${payments.length ? ' (' + payments.length + ')' : ''}</summary>
              <select aria-label="Ödeme durumu" data-order-payment="${escapeHtml(o.id)}" class="px-2 py-1 text-xs rounded-lg border border-[#dcd9cf] bg-white">
                <option value="Ödenmedi" ${o.payment === 'Ödenmedi' ? 'selected' : ''}>Ödenmedi</option>
                <option value="Kısmen Ödendi" ${o.payment === 'Kısmen Ödendi' ? 'selected' : ''}>Kısmen Ödendi</option>
                <option value="Ödendi" ${o.payment === 'Ödendi' ? 'selected' : ''}>Ödendi</option>
              </select>
              <div class="text-xs text-[#60675e] mt-1">Tahsil edilen (₺)</div>
              <input type="number" min="0" max="${Number(o.saleTotal) || 0}" step="0.01" inputmode="decimal"
                data-order-collected="${escapeHtml(o.id)}" aria-label="Tahsil edilen tutar"
                value="${getOrderCollected(o).toFixed(2)}"
                class="mt-1 w-full max-w-[125px] px-2 py-1 text-xs rounded-lg border border-[#dcd9cf] bg-white" />
              ${payments.length ? `<div class="text-xs text-[#60675e] mt-2"><strong>Tahsilat geçmişi</strong>${payments.map(p => `<div>${escapeHtml(p.date ? fmtDate(p.date) : 'Tarihsiz')} · <strong>${fmtTRY(p.amount)}</strong>${p.note ? ' · ' + escapeHtml(p.note) : ''}</div>`).join('')}</div>` : ''}
              </details>
            </td>
            <td class="py-3 px-3 text-right font-semibold ${info.net === null ? 'text-amber-700' : (info.net >= 0 ? 'text-olive-800' : 'text-red-700')}">${info.net === null ? 'Maliyet eksik' : fmtTRY(info.net)}${isDelivered ? '' : '<div class="text-xs font-normal text-[#60675e]">tahmini</div>'}</td>
            <td class="row-actions py-3 pl-3 text-right">
              <div class="row-acts"><div class="row-main">
              ${returnableOutstanding > 0 ? `<button type="button" data-returnable-container-order="${escapeHtml(o.id)}" class="row-cta">Bidon iade alındı</button>` : ''}
              ${isDelivered ? '' : `<button type="button" data-deliver-order="${escapeHtml(o.id)}" class="row-cta is-primary">Teslim et</button>`}
              ${!o.orderGroupId && s - collectedTotal > 0.004 ? `<button type="button" data-add-payment="${escapeHtml(o.id)}" class="row-cta">Tahsilat ekle</button>` : ''}
              </div>
              <button type="button" class="row-menu-btn" popovertarget="orderMenu-${escapeHtml(o.id)}" aria-label="${escapeHtml(o.customer || 'Müşteri')} siparişi, diğer işlemler" title="Diğer işlemler"><span aria-hidden="true">⋯</span></button>
              <div id="orderMenu-${escapeHtml(o.id)}" class="row-menu" popover>
                <p>${escapeHtml(o.customer || 'Müşteri belirtilmemiş')} · ${fmtTRY(s)}</p>
                <button type="button" data-order-detail="${escapeHtml(o.id)}">Detay</button>
                ${canEdit ? `<button type="button" data-edit-order="${escapeHtml(o.id)}">Düzenle</button>` : ''}
                ${isDelivered ? `<button type="button" data-return-order="${escapeHtml(o.id)}">İade al</button>` : ''}
                ${isDelivered && o.orderGroupId ? `<button type="button" data-undo-delivery="${escapeHtml(o.id)}">Teslimi geri al</button>` : ''}
                <button type="button" data-copy-order="${escapeHtml(o.id)}">Fişi kopyala</button>
                <button type="button" data-print-order="${escapeHtml(o.id)}">Yazdır / PDF</button>
                <button type="button" data-del-order="${escapeHtml(o.id)}" class="is-danger">Sil</button>
              </div></div>
            </td>
          </tr>
        `;
      };
      tbody.innerHTML = shownSections.map(section => (section.parts ? orderGroupRow(section) : '') + section.rows.map(orderRow).join('')).join('') || '<tr><td colspan="9" class="py-4 text-sm text-[#60675e]">Bu dönemde sipariş yok.</td></tr>';
      renderOrderReturns();
      renderAnalyticsSummary();
    }

    document.getElementById('orderMoreBtn').addEventListener('click', () => { orderPage.limit += ORDER_PAGE_SIZE; renderOrders(); });

    const orderPeriodEl = document.getElementById('orderPeriodFilter');
    if (orderPeriodEl) {
      orderPeriodEl.addEventListener('change', e => {
        setViewPreference('orderPeriod', e.target.value);
        renderOrders();
      });
    }

    document.getElementById('orderTableBody').addEventListener('change', e => {
      const previousOrderState = structuredClone(state);
      const dId = e.target.dataset.orderDelivery;
      const ddId = e.target.dataset.orderDeliveryDate;
      const pId = e.target.dataset.orderPayment;
      const collectedId = e.target.dataset.orderCollected;
      if (dId) {
        const item = state.orders.find(o => o.id === dId);
        if (item) {
          const nextStatus = e.target.value;
          if (nextStatus === 'Teslim Edildi' && !item.stockDeducted) {
            if (!applyOrderStockDelta(item, -1)) { renderOrders(); return; }
            item.delivery = 'Teslim Edildi';
          } else if (nextStatus === 'Teslim Edilmedi' && item.stockDeducted) {
            if (!applyOrderStockDelta(item, 1)) { renderOrders(); return; }
            item.delivery = 'Teslim Edilmedi';
          } else item.delivery = nextStatus;
          if (item.delivery === 'Teslim Edildi' && !item.deliveryDate) item.deliveryDate = HasatLogic.toLocalDateKey(new Date());
        }
      } else if (ddId) {
        const item = state.orders.find(o => o.id === ddId);
        if (item) item.deliveryDate = e.target.value;
      } else if (pId) {
        const item = state.orders.find(o => o.id === pId);
        if (item) {
          const requestedStatus = e.target.value;
          const currentCollected = getOrderCollected(item);
          if (requestedStatus === 'Kısmen Ödendi' &&
              (currentCollected <= 0 || currentCollected + 0.005 >= (Number(item.saleTotal) || 0))) {
            showToast('Kısmen ödendi durumunu seçmek için önce Tahsil Edilen alanına geçerli bir tutar girin.');
            renderOrders();
            return;
          }
          HasatLogic.setOrderCollected(item, requestedStatus === 'Ödendi'
            ? (Number(item.saleTotal) || 0)
            : (requestedStatus === 'Kısmen Ödendi' ? currentCollected : 0));
          item.payment = requestedStatus;
        }
      } else if (collectedId) {
        const item = state.orders.find(o => o.id === collectedId);
        if (!item) return;
        const amount = Number(e.target.value);
        const total = Math.max(0, Number(item.saleTotal) || 0);
        if (!Number.isFinite(amount) || amount < 0 || amount > total + 0.005) {
          showToast('Tahsilat tutarı sıfır ile sipariş toplamı arasında olmalıdır.');
          renderOrders();
          return;
        }
        HasatLogic.setOrderCollected(item, amount);
      } else return;
      if (!saveState()) {
        // Revert the in-memory edit if it could not be persisted.
        state = previousOrderState;
        renderAll(); renderOrders();
        return;
      }
      renderAll();
      renderOrders();
    });

    // Satırdaki "⋯" menüsü geniş ekranda düğmenin yanında açılır, kaydırınca kapanır; telefonda alttan gelir (design-system.css).
    ['orderTableBody', 'procTableBody'].forEach(id => document.getElementById(id).addEventListener('beforetoggle', e => {
      const menu = e.target, button = menu.previousElementSibling;
      if (e.newState !== 'open' || !button) return;
      const at = button.getBoundingClientRect(), up = at.bottom > window.innerHeight * .6;
      menu.style.right = Math.max(8, document.documentElement.clientWidth - at.right) + 'px';
      menu.style.top = up ? 'auto' : at.bottom + 6 + 'px';
      menu.style.bottom = up ? window.innerHeight - at.top + 6 + 'px' : 'auto';
      window.addEventListener('scroll', () => menu.hidePopover?.(), { once: true, passive: true });
    }, true));
    document.getElementById('orderTableBody').addEventListener('click', e => {
      const action = e.target.closest('button');
      if (!action) return;
      action.closest?.('[popover]')?.hidePopover?.();
      if (action.dataset.deliverOrder) { openDeliveryDialog(action.dataset.deliverOrder); return; }
      if (action.dataset.promiseOrder) { openPromiseDialog(action.dataset.promiseOrder); return; }
      if (action.dataset.returnOrder) { openReturnDialog(action.dataset.returnOrder); return; }
      if (action.dataset.printOrder) { printOrder(state.orders.find(x => x.id === action.dataset.printOrder)); return; }
      if (action.dataset.undoDelivery) { undoDelivery(action.dataset.undoDelivery); return; }
      if (action.dataset.addPayment) { openPaymentDialog(action.dataset.addPayment); return; }
      const copyId = action.dataset.copyOrder;
      const editId = action.dataset.editOrder;
      const delId = action.dataset.delOrder;
      const returnContainerOrderId = action.dataset.returnableContainerOrder;
      if (returnContainerOrderId) {
        const previousState = structuredClone(state);
        if (!markReturnableContainersReturned(returnContainerOrderId)) {
          showToast('Bu siparişe bağlı, müşteride görünen iade bidonu bulunamadı.');
          return;
        }
        if (!saveState()) {
          state = previousState;
          renderAll(); renderOrders(); renderPackagingCosts();
          return;
        }
        renderAll(); renderOrders(); renderPackagingCosts();
        showToast('İade bidonu depoya geri alındı olarak kaydedildi.');
        return;
      }
      if (copyId) {
        const o = state.orders.find(x => x.id === copyId);
        if (!o) return;
        const detail = orderLinesOf(o).map(line => `${line.product || o.product} (${line.qty} ${line.qtyUnit || ((line.product || o.product) === 'Zeytinyağı' ? 'L' : 'kg')}, ${line.pkg || 'ambalajsız'})`).join(' + ');
        const text = `HasatDefter Fişi — ${o.customer} | ${detail} | Tutar: ${fmtTRY(o.saleTotal)} | Teslim: ${o.delivery} | Ödeme: ${o.payment} | Tahsil: ${fmtTRY(getOrderCollected(o))} | Kalan: ${fmtTRY(Math.max(0, (Number(o.saleTotal) || 0) - getOrderCollected(o)))}`;
        copyText(text, 'Sipariş fişi panoya kopyalandı.', 'Fiş kopyalanamadı.');
        return;
      }
      if (editId) {
        const o = state.orders.find(x => x.id === editId);
        if (!o || !loadOrderIntoForm(o)) return;
        switchTab('orders');
        setOrderFormOpen(true);
        document.getElementById('orderForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (delId) deleteOrder(delId);
    });

    function deleteOrder(delId) {
        const previousDeleteState = structuredClone(state);
        const item = state.orders.find(x => x.id === delId);
        if (item && hasOutstandingReturnableContainersForOrder(item)) {
          showToast('Sipariş silinemez: 80L iade bidonu hâlâ müşteride. Önce fiziksel iade kaydını yapın.');
          return;
        }
        if (!item || !confirm((item.customer || 'Müşterisiz') + ' · ' + fmtTRY(item.saleTotal) + ' tutarındaki ' + (item.dealerSale ? 'bayi satışı' : 'sipariş') + ' silinsin mi?' + (item.stockDeducted ? ' Ürün ve ambalaj stoğa döner.' : ''))) return;
        if (item.stockDeducted && !applyOrderStockDelta(item, 1)) {
          showToast('Sipariş silinmedi; stok geri yükleme işlemi başarısız.');
          return;
        }
        state.orders = state.orders.filter(x => x.id !== delId);
        if (!saveState()) { state = previousDeleteState; renderAll(); renderOrders(); return; }
        renderAll();
        renderOrders();
        showToast(item.dealerSale ? 'Bayi satışı silindi; ürün ve ambalaj stoğa geri alındı.' : 'Sipariş silindi.');
    }
    // Sipariş formu: satırlar, tahmini kâr, birleştirme sorusu ve kayıt.

    function syncOrderPackagingUI() { renderDraftOrderLines(); }

    function renderCustomerSelect(selectedName) {
      const sel = document.getElementById('orderCustomer');
      if (!sel) return;
      const list = Array.isArray(state.customers) ? state.customers : [];
      sel.innerHTML = '<option value="">Müşteri seçin…</option>' + (list.length
        ? list.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}${c.note ? ' (' + escapeHtml(c.note) + ')' : ''}</option>`).join('')
        : '<option value="" disabled>Henüz müşteri yok — önce “+ Yeni” ile ekleyin</option>');
      sel.value = selectedName && list.some(c => c.name === selectedName) ? selectedName : '';
      renderOrderRepeat();
    }

    // Seçili müşterinin son siparişi. Parçalı teslimat tek sipariş sayılır, aynı kalemler birleşir.
    function lastOrderLines(customer) {
      const key = HasatLogic.customerKey(customer), dateOf = o => String(o.orderDate || o.createdAt || '').slice(0, 10);
      const last = key ? (state.orders || []).filter(o => o && HasatLogic.customerKey(o.customer) === key).reduce((best, o) => !best || dateOf(o) > dateOf(best) ? o : best, null) : null;
      if (!last) return null;
      const lines = new Map();
      orderParts(last).forEach(part => orderLinesOf(part).forEach(line => {
        const product = line.product || part.product, id = [line.productId || product, line.pkg || '', line.unitPrice].join('|');
        const row = lines.get(id) || { product, productId: line.productId, pkg: line.pkg || '', unitPrice: Number(line.unitPrice), qty: 0 };
        row.qty = Number((row.qty + (Number(line.qty) || 0)).toFixed(3));
        lines.set(id, row);
      }));
      return { date: dateOf(last), lines: [...lines.values()].filter(line => line.qty > 0) };
    }
    function renderOrderRepeat() {
      const last = editingOrderId ? null : lastOrderLines(document.getElementById('orderCustomer').value);
      document.getElementById('orderRepeat').classList.toggle('hidden', !last || !last.lines.length);
      if (last) document.getElementById('orderRepeatText').textContent = 'Son sipariş ' + fmtDate(last.date) + ': ' + last.lines.map(line => line.product + ' ' + fmtNum(line.qty, 3) + ' ' + productSaleUnit(line.product) + (line.pkg ? ' (' + line.pkg + ')' : '')).join(' + ');
    }
    function repeatLastOrder() {
      const last = lastOrderLines(document.getElementById('orderCustomer').value);
      if (!last || editingOrderId) return;
      const next = [];
      let changed = false;
      for (const line of last.lines) {
        const definition = productCatalogEntry(line.productId || line.product);
        if (!definition || definition.active === false) { changed = true; continue; }
        const names = productPackageNames(definition.name), pkg = names.includes(line.pkg) ? line.pkg : (names[0] || '');
        if (pkg !== line.pkg) changed = true;
        const listUnit = getOrderListUnitPrice(definition.name, pkg, line.qty), unitPrice = pkg === line.pkg && Number.isFinite(line.unitPrice) ? line.unitPrice : listUnit;
        next.push({ product: definition.name, productId: definition.id, qty: line.qty, qtyUnit: definition.saleUnit, pkg, unitPrice, listUnitPriceSnapshot: listUnit,
          discountPct: listUnit > 0 ? Math.max(0, Math.min(100, (listUnit - unitPrice) / listUnit * 100)) : 0, pkgCostSnapshot: calcOrderPkgCost(definition.name, line.qty, pkg).totalPkg });
      }
      if (!next.length) { showToast('Son siparişteki ürünler artık katalogda yok.'); return; }
      draftOrderLines = next;
      renderDraftOrderLines();
      updateDraftOrderTotals();
      showToast(changed ? 'Son sipariş dolduruldu; değişen ürün veya ambalajı kontrol edin.' : 'Son sipariş, o günkü fiyatlarla dolduruldu. Fiyatı kontrol edin.');
    }
    function renderOrderExtras() {
      const value = id => document.getElementById(id).value, shipping = Number(value('orderShipping')) || 0;
      document.getElementById('orderExtrasSummary').textContent = ['Sipariş ' + fmtDate(value('orderDate') || HasatLogic.toLocalDateKey(new Date())),
        value('orderDeliveryDate') ? 'teslim ' + fmtDate(value('orderDeliveryDate')) : '', shipping > 0 ? 'kargo ' + fmtTRY(shipping) : '', value('orderNote') ? 'not var' : ''].filter(Boolean).join(' · ');
    }

    let draftOrderLines = [
      { product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', unitPrice: 400, listUnitPriceSnapshot: 400, discountPct: 0 }
    ];

    function syncListPriceInputs() {
      const lp = state.listPrices || {};
      const values = {
        lpOil: lp['Zeytinyağı'] ?? 425,
        lpOilBulk: lp['ZeytinyağıBulk'] ?? 400,
        lpFigDuble: lp['Kuru İncir Duble Premium'] ?? 890,
        lpFigA3: lp['Kuru İncir A3'] ?? 620,
        lpWalnut: lp['Ceviz'] ?? 690
      };
      for (const [id, value] of Object.entries(values)) {
        const input = document.getElementById(id);
        if (input) input.value = String(value);
      }
    }

    function orderDeliveryMode() {
      if (dealerDirectSaleMeta) return 'full';
      const mode = document.getElementById('orderDeliveryMode').value;
      return ['partial', 'none'].includes(mode) ? mode : 'full';
    }
    function draftLineRestText(line, unit) {
      return 'Kalan: ' + fmtNum(Math.max(0, (Number(line.qty) || 0) - (Number(line.deliverNow) || 0)), 3) + ' ' + escapeHtml(unit);
    }
    function syncOrderDeliveryForm() {
      const mode = orderDeliveryMode();
      document.getElementById('orderDeliveryDate').disabled = mode === 'none';
      document.getElementById('orderPromisedWrap').classList.toggle('hidden', mode === 'full');
      document.getElementById('orderDeliveryHint').textContent = mode === 'partial'
        ? 'Teslim edilen miktarı ürün satırında girin; kalan kısım bekleyen teslimat olur.'
        : (mode === 'none' ? 'Stok düşülmez, ciroya girmez; teslim edince listeden işaretleyin.' : '');
      renderDraftOrderLines();
    }
    function renderDraftOrderLines() {
      const wrap = document.getElementById('orderLinesContainer');
      if (!wrap) return;
      let sum = 0;
      wrap.innerHTML = draftOrderLines.map((line, idx) => {
        const definition = productCatalogEntry(line.productId || line.product, { includeArchived: true });
        if (definition) line.productId = definition.id;
        const saleUnit = definition ? definition.saleUnit : (line.qtyUnit || productSaleUnit(line.product));
        line.qtyUnit = line.qtyUnit || saleUnit;
        const step = productQuantityStep(line.product);
        const pkgChoices = productPackageNames(line.product);
        const pkgOpts = pkgChoices.map(name => '<option value="' + escapeHtml(name) + '"' + (line.pkg === name ? ' selected' : '') + '>' + escapeHtml(name) + '</option>').join('');
        const noPackage = !pkgChoices.length || (definition && definition.id === 'prd_walnut');
        const pkgControl = noPackage
          ? '<div class="px-2.5 py-2 text-xs text-[#60675e] rounded-lg border border-dashed border-[#dcd9cf] bg-[#f8f7f4]">Ambalaj uygulanmaz</div>'
          : '<select data-line-idx="' + idx + '" data-line-field="pkg" aria-label="Ambalaj" class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white">' + pkgOpts + '</select>';
        const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, line.qty);
        if (!(Number(line.listUnitPriceSnapshot) > 0)) line.listUnitPriceSnapshot = listUnit;
        if (!(Number(line.unitPrice) >= 0) || line.unitPrice === null) line.unitPrice = listUnit;
        const lineTotal = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0);
        sum += lineTotal;
        return '<div class="grid grid-cols-1 sm:grid-cols-6 gap-2 p-2.5 rounded-lg bg-[#f8f7f4] border border-[#e7e5de] items-end">' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">Ürün</label>' +
          '<select data-line-idx="' + idx + '" data-line-field="product" aria-label="Ürün" class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white">' + productOptionsMarkup(line.product, true) + '</select></div>' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">Miktar (' + escapeHtml(saleUnit) + ')</label>' +
          '<input type="number" step="' + step + '" min="' + step + '" data-line-idx="' + idx + '" data-line-field="qty" data-line-unit="' + escapeHtml(saleUnit) + '" value="' + escapeHtml(line.qty) + '" aria-label="Miktar ' + escapeHtml(saleUnit) + '" title="' + escapeHtml(saleUnit) + ' miktarı stok birimine ürün dönüşüm katsayısıyla çevrilir." class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white" /></div>' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">Ambalaj</label>' + pkgControl + '</div>' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">Birim fiyat (₺/' + escapeHtml(saleUnit) + ')</label>' +
          '<input type="number" step="0.01" min="0" data-line-idx="' + idx + '" data-line-field="unitPrice" value="' + escapeHtml(line.unitPrice) + '" aria-label="Birim satış fiyatı" class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white" /></div>' +
          '<div><label class="block text-xs font-medium text-[#60675e] mb-1">İndirim (%)</label>' +
          '<input type="number" step="0.1" min="0" max="100" data-line-idx="' + idx + '" data-line-field="discountPct" value="' + Number(line.discountPct || 0).toFixed(1) + '" aria-label="İndirim yüzdesi" class="w-full px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white" /></div>' +
          '<div class="flex flex-col justify-end text-xs"><span class="block text-xs font-medium text-[#60675e] mb-1">Satır toplamı</span>' +
          '<div class="flex items-center justify-between gap-2"><span class="font-semibold" data-line-total="' + idx + '">' + fmtTRY(lineTotal) + '</span>' +
          (draftOrderLines.length > 1 ? '<button type="button" data-remove-order-line="' + idx + '" class="text-xs text-red-700 hover:underline">Kaldır</button>' : '') +
          '</div></div>' + (orderDeliveryMode() === 'partial'
            ? '<label class="sm:col-span-6 flex flex-wrap items-center gap-2 text-xs font-semibold text-olive-800">Şimdi teslim edilen (' + escapeHtml(saleUnit) + ')' +
              '<input type="number" step="' + step + '" min="0" max="' + escapeHtml(line.qty) + '" inputmode="decimal" data-line-idx="' + idx + '" data-line-field="deliverNow" value="' + escapeHtml(line.deliverNow ?? '') + '" class="w-28 px-2.5 py-2 text-xs rounded-lg border border-[#dcd9cf] bg-white" />' +
              '<span class="font-normal text-[#60675e]" data-line-rest="' + idx + '">' + draftLineRestText(line, saleUnit) + '</span></label>' : '') + '<p class="line-loss sm:col-span-6" data-line-loss="' + idx + '"></p></div>';
      }).join('');
      const totEl = document.getElementById('orderLinesTotal');
      if (totEl) totEl.textContent = fmtTRY(sum);
      renderOrderProfit();
    }
    // Formdaki siparişin tahmini kârı; kayıtta kullanılacak miktar çevrimi, FIFO sırası ve ambalaj hesabıyla aynıdır.
    function draftOrderEstimate() {
      const editing = editingOrderId ? state.orders.find(order => order.id === editingOrderId) : null;
      return HasatLogic.estimateOrderProfit({
        stock: state.stock, shipping: Number(document.getElementById('orderShipping').value) || 0, returned: editing && editing.stockDeducted ? editing.stockMovements : [],
        lines: draftOrderLines.map(line => {
          const reference = line.productId || line.product, pack = calcOrderPkgCost(line.product, line.qty, line.pkg), saved = editing && Number.isFinite(line.pkgCostSnapshot);
          const packageCost = saved ? line.pkgCostSnapshot : pack.totalPkg, spent = pack.packageKey && !pack.returnable && pack.count > 0;
          return { product: productStockReference(reference), label: productCatalogEntry(reference, { includeArchived: true })?.name || line.product, qty: Number(line.qty) || 0, stockQty: orderLineStockQty(line),
            revenue: (Number(line.qty) || 0) * (Number(line.unitPrice) || 0), packageLabel: line.pkg, packageCost: spent && !(packageCost > 0) ? null : packageCost };
        })
      });
    }
    function renderOrderProfit() {
      const box = document.getElementById('orderProfit'), ready = draftOrderLines.length > 0 && draftOrderLines.every(line => Number(line.qty) > 0 && Number.isFinite(Number(line.unitPrice)) && line.unitPrice !== '');
      const estimate = ready ? draftOrderEstimate() : null, loss = !!estimate && estimate.known && estimate.profit < -0.005;
      box.classList.toggle('is-loss', loss);
      box.textContent = !estimate ? '' : !estimate.known ? 'Tahmini kâr gösterilemiyor: ' + estimate.missing.join(', ') + ' girilmemiş.'
        : (loss ? 'Zararına satış: maliyet ' + fmtTRY(estimate.cost) + ', satış ' + fmtTRY(estimate.revenue) + '. Zarar ' + fmtTRY(-estimate.profit) + '.'
          : 'Tahmini kâr ' + fmtTRY(estimate.profit) + (estimate.revenue > 0 ? ' (%' + fmtNum(estimate.profit / estimate.revenue * 100, 1) + ')' : '') + ' · maliyet ' + fmtTRY(estimate.cost)) +
          (estimate.short ? ' Stok yetmediği için kalan kısım son alım maliyetiyle hesaplandı.' : '');
      document.querySelectorAll('[data-line-loss]').forEach((node, i) => {
        const row = estimate && estimate.lines[i], line = draftOrderLines[i];
        node.textContent = row && row.known && row.profit < -0.005 ? 'Maliyetin altında. Zarar etmemek için en az ' + fmtTRY(row.floor) + ' / ' + (line.qtyUnit || productSaleUnit(line.product)) + ' olmalı.' : '';
      });
    }
    const draftLineInput = (idx, field) => document.querySelector(`[data-line-idx="${idx}"][data-line-field="${field}"]`);
    // Satır yeniden çizilirse kullanıcının o anda geçtiği alan silinir ve yazdığı kaybolur; değerler yerinde yazılır.
    function syncDraftOrderLine(idx) {
      const line = draftOrderLines[idx], values = { qty: line.qty, unitPrice: line.unitPrice, discountPct: Number(line.discountPct || 0).toFixed(1) };
      for (const [field, value] of Object.entries(values)) {
        const input = draftLineInput(idx, field);
        if (input) input.value = String(value);
      }
      const deliverNow = draftLineInput(idx, 'deliverNow'), rest = document.querySelector(`[data-line-rest="${idx}"]`);
      if (deliverNow) deliverNow.max = String(line.qty);
      if (rest) rest.textContent = draftLineRestText(line, line.qtyUnit || productSaleUnit(line.product));
      updateDraftOrderTotals();
    }
    function updateDraftOrderTotals() {
      let sum = 0;
      draftOrderLines.forEach((line, idx) => {
        const lineTotal = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0);
        sum += lineTotal;
        const rowTotal = document.querySelector(`[data-line-total="${idx}"]`);
        if (rowTotal) rowTotal.textContent = fmtTRY(lineTotal);
      });
      const totalEl = document.getElementById('orderLinesTotal');
      if (totalEl) totalEl.textContent = fmtTRY(sum);
      renderOrderProfit();
    }

    document.getElementById('orderShipping').addEventListener('input', renderOrderProfit);
    document.getElementById('orderDeliveryMode').addEventListener('change', syncOrderDeliveryForm);
    document.getElementById('addOrderLineBtn').addEventListener('click', () => {
      const product = activeProductDefinitions().find(item => item.id === 'prd_oil') || activeProductDefinitions()[0];
      if (!product) { showToast('Önce ürün kataloğunda aktif bir ürün tanımlayın.'); return; }
      const pkg = productPackageNames(product.name)[0] || '';
      const qty = Math.max(product.quantityStep, product.id === 'prd_oil' ? 5 : product.quantityStep);
      const listUnitPriceSnapshot = getOrderListUnitPrice(product.name, pkg, qty);
      draftOrderLines.push({ product: product.name, productId: product.id, qty, qtyUnit: product.saleUnit, pkg, unitPrice: listUnitPriceSnapshot, listUnitPriceSnapshot, discountPct: 0 });
      renderDraftOrderLines();
    });
    document.getElementById('orderLinesContainer').addEventListener('click', e => {
      const button = e.target.closest('[data-remove-order-line]');
      if (!button) return;
      const idx = Number(button.dataset.removeOrderLine);
      if (!Number.isInteger(idx) || !draftOrderLines[idx] || draftOrderLines.length <= 1) return;
      draftOrderLines.splice(idx, 1);
      renderDraftOrderLines();
    });

    document.getElementById('orderLinesContainer').addEventListener('input', e => {
      const idx = parseInt(e.target.dataset.lineIdx, 10);
      const field = e.target.dataset.lineField;
      if (Number.isNaN(idx) || !field || !draftOrderLines[idx]) return;
      const line = draftOrderLines[idx];
      if (field === 'deliverNow') {
        line.deliverNow = e.target.value === '' ? '' : Number(e.target.value);
        const rest = document.querySelector(`[data-line-rest="${idx}"]`);
        if (rest) rest.textContent = draftLineRestText(line, line.qtyUnit || productSaleUnit(line.product));
        return;
      }
      if (field === 'qty') {
        const rawQty = parseFloat(e.target.value);
        line.qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 0;
        line.pkgCostSnapshot = calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg;
        line.qtyUnit = productSaleUnit(line.product);
        const definition = productCatalogEntry(line.product, { includeArchived: true });
        if (definition) line.productId = definition.id;
        line.listUnitPriceSnapshot = getOrderListUnitPrice(line.product, line.pkg, line.qty);
        line.unitPrice = Number((line.listUnitPriceSnapshot * (1 - (Number(line.discountPct) || 0) / 100)).toFixed(2));
        const priceInput = document.querySelector(`[data-line-idx="${idx}"][data-line-field="unitPrice"]`);
        if (priceInput) priceInput.value = String(line.unitPrice);
      } else if (field === 'unitPrice') {
        line.unitPrice = e.target.value === '' ? NaN : Number(e.target.value);
        const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, line.qty) || 1;
        line.discountPct = Number.isFinite(line.unitPrice) && line.unitPrice >= 0 && listUnit > 0
          ? Math.max(0, Math.min(100, ((listUnit - line.unitPrice) / listUnit) * 100)) : 0;
        const discountInput = document.querySelector(`[data-line-idx="${idx}"][data-line-field="discountPct"]`);
        if (discountInput) discountInput.value = line.discountPct.toFixed(1);
      } else if (field === 'discountPct') {
        line.discountPct = Math.max(0, Math.min(100, parseFloat(e.target.value) || 0));
        const listUnit = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, line.qty);
        if (listUnit > 0) {
          line.unitPrice = Number((listUnit * (1 - line.discountPct / 100)).toFixed(2));
          const priceInput = document.querySelector(`[data-line-idx="${idx}"][data-line-field="unitPrice"]`);
          if (priceInput) priceInput.value = String(line.unitPrice);
        }
      }
      updateDraftOrderTotals();
    });

    document.getElementById('orderLinesContainer').addEventListener('change', e => {
      const idx = parseInt(e.target.dataset.lineIdx, 10);
      const field = e.target.dataset.lineField;
      if (Number.isNaN(idx) || !field || !draftOrderLines[idx]) return;
      const line = draftOrderLines[idx];
      if (field === 'qty') {
        const parsed = Math.max(0, parseFloat(e.target.value) || 0);
        const step = productQuantityStep(line.product);
        line.qty = parsed > 0 ? Number((Math.round(parsed / step) * step).toFixed(3)) : 0;
        line.pkgCostSnapshot = calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg;
      } else if (field === 'product') {
        line.product = e.target.value;
        const definition = productCatalogEntry(line.product, { includeArchived: true });
        line.productId = definition ? definition.id : null;
        line.qtyUnit = definition ? definition.saleUnit : productSaleUnit(line.product);
        line.qty = definition && definition.id === 'prd_oil' ? 5 : (definition ? definition.quantityStep : 1);
        line.discountPct = 0;
        line.pkg = productPackageNames(line.product)[0] || '';
        line.listUnitPriceSnapshot = getOrderListUnitPrice(line.product, line.pkg, line.qty);
        line.unitPrice = line.listUnitPriceSnapshot || 0;
        line.pkgCostSnapshot = calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg;
      } else if (field === 'pkg') {
        line.pkg = e.target.value;
        line.listUnitPriceSnapshot = getOrderListUnitPrice(line.product, line.pkg, line.qty);
        line.unitPrice = Number((line.listUnitPriceSnapshot * (1 - (Number(line.discountPct) || 0) / 100)).toFixed(2));
        line.pkgCostSnapshot = calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg;
      } else if (field === 'unitPrice' && !(line.unitPrice >= 0)) {
        line.unitPrice = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, line.qty);
      }
      if (field !== 'product') { syncDraftOrderLine(idx); return; }
      const keepFocus = document.activeElement === e.target && matchMedia('(pointer: fine)').matches;
      renderDraftOrderLines();
      if (keepFocus) draftLineInput(idx, field)?.focus({ preventScroll: true });
    });

    const oilFactorInput = document.getElementById('oilKgPerLiterInput');
    if (oilFactorInput) {
      oilFactorInput.addEventListener('change', e => {
        const factor = Number(e.target.value);
        if (!Number.isFinite(factor) || factor < 0.5 || factor > 1.0) {
          e.target.value = Number(state.oilKgPerLiter || DEFAULT_OIL_KG_PER_LITRE).toFixed(3);
          showToast('Dönüşüm katsayısı 0,500–1,000 kg/L arasında olmalıdır.');
          return;
        }
        state.oilKgPerLiter = Number(factor.toFixed(3));
        if (saveState()) {
          renderAnalyticsSummary();
          showToast(`Zeytinyağı dönüşüm katsayısı ${state.oilKgPerLiter.toFixed(3)} kg/L olarak kaydedildi.`);
        }
      });
    }

    const listPriceBindings = [
      ['lpOil', 'Zeytinyağı'],
      ['lpOilBulk', 'ZeytinyağıBulk'],
      ['lpFigDuble', 'Kuru İncir Duble Premium'],
      ['lpFigA3', 'Kuru İncir A3'],
      ['lpWalnut', 'Ceviz']
    ];
    listPriceBindings.forEach(([id, product]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', () => {
        state.listPrices[product] = Math.max(0, parseFloat(el.value) || 0);
        draftOrderLines.forEach((line, idx) => {
          if (line.product !== (product === 'ZeytinyağıBulk' ? 'Zeytinyağı' : product)) return;
          line.listUnitPriceSnapshot = getOrderListUnitPrice(line.product, line.pkg, line.qty);
          line.unitPrice = Number((line.listUnitPriceSnapshot * (1 - (Number(line.discountPct) || 0) / 100)).toFixed(2));
          const priceInput = document.querySelector(`[data-line-idx="${idx}"][data-line-field="unitPrice"]`);
          if (priceInput) priceInput.value = String(line.unitPrice);
        });
        saveState();
        updateDraftOrderTotals();
      });
    });

    function syncOilFactorInput() {
      const oilFactorInput = document.getElementById('oilKgPerLiterInput');
      if (oilFactorInput && document.activeElement !== oilFactorInput) oilFactorInput.value = Number(state.oilKgPerLiter || DEFAULT_OIL_KG_PER_LITRE).toFixed(3);
    }

    function syncOrderPaymentForm() {
      const status = document.getElementById('orderPayment').value;
      const wrap = document.getElementById('orderPartialPaymentWrap');
      const label = document.getElementById('orderCollectedLabel');
      const collectedInput = document.getElementById('orderCollectedAmount');
      const isPartial = status === 'Kısmen Ödendi';
      if (wrap) wrap.classList.toggle('hidden', !isPartial);
      // A hidden control still takes part in native form validation. Its default value 0 is below
      // min=0.01, which made browsers silently refuse to save any order that was not partially paid.
      // Disabled controls are exempt, so the field is only validated while it is actually shown.
      if (collectedInput) collectedInput.disabled = !isPartial;
      if (label) label.textContent = editingOrderId
        ? 'Siparişin Toplam Tahsilatı (₺)'
        : 'Bu Kayıtta Tahsil Edilen (₺)';
    }
    document.getElementById('orderPayment').addEventListener('change', syncOrderPaymentForm);
    syncOrderPaymentForm();

    // Form kapalı gelir, sipariş listesi önde durur; "Yeni sipariş" ile açılır (design-system.css).
    function setOrderFormOpen(open) {
      const form = document.getElementById('orderForm'), toggle = document.getElementById('orderFormToggle'), wasOpen = form.classList.contains('is-open');
      form.classList.toggle('is-open', open);
      toggle.textContent = open ? 'Formu kapat' : 'Yeni sipariş';
      toggle.setAttribute('aria-expanded', String(open));
      if (wasOpen && !open) window.scrollTo?.(0, 0);
    }
    document.getElementById('orderFormToggle').addEventListener('click', () => {
      const open = !document.getElementById('orderForm').classList.contains('is-open');
      if (!open && editingOrderId) { document.getElementById('cancelOrderEditBtn').click(); return; }
      setOrderFormOpen(open);
      if (open) document.getElementById('orderCustomer').focus?.({ preventScroll: true });
    });
    function setOrderEditMode(orderId) {
      editingOrderId = orderId || null;
      const save = document.getElementById('saveOrderBtn');
      if (save) save.textContent = editingOrderId ? 'Siparişi Güncelle' : 'Sipariş Ekle';
      document.getElementById('cancelOrderEditBtn')?.classList.toggle('hidden', !editingOrderId);
      document.getElementById('orderExtras').open = !!editingOrderId;
      renderOrderRepeat();
    }
    document.getElementById('orderCustomer').addEventListener('change', renderOrderRepeat);
    document.getElementById('orderRepeatBtn').addEventListener('click', repeatLastOrder);
    window.addEventListener('load', renderOrderExtras);
    document.getElementById('orderExtras').addEventListener('change', renderOrderExtras);
    function resetOrderForm() {
      document.getElementById('orderNote').value = '';
      document.getElementById('orderCustomer').value = '';
      draftOrderLines = [{ product: 'Zeytinyağı', qty: 5, qtyUnit: 'L', pkg: '5L Teneke', unitPrice: getOrderListUnitPrice('Zeytinyağı', '5L Teneke', 5), listUnitPriceSnapshot: getOrderListUnitPrice('Zeytinyağı', '5L Teneke', 5), discountPct: 0 }];
      document.getElementById('orderDeliveryMode').value = 'full';
      syncOrderDeliveryForm();
      document.getElementById('orderPayment').value = 'Ödenmedi';
      document.getElementById('orderCollectedAmount').value = '0';
      syncOrderPaymentForm();
      document.getElementById('orderShipping').value = '0';
      document.getElementById('orderDate').value = HasatLogic.toLocalDateKey(new Date());
      document.getElementById('orderDeliveryDate').value = '';
      document.getElementById('orderPromisedDate').value = '';
      renderOrderRepeat();
      renderOrderExtras();
    }
    document.getElementById('cancelOrderEditBtn')?.addEventListener('click', () => {
      setOrderEditMode(null);
      dealerDirectSaleMeta = null;
      resetOrderForm();
      setOrderFormOpen(false);
      showToast('Düzenleme bırakıldı; sipariş değişmedi.');
    });
    // Yakın tarihli sipariş sorusunun yanıtı; yalnız hemen ardından gelen kayıtta bir kez kullanılır.
    let orderMergeAnswer = null;
    // Bayi net satışı sipariş formundan geçer. Kayıt olmadıysa form ve yeni eklenen bayi geri alınır;
    // yoksa bayi bilgisi sonraki normal siparişe geçerdi.
    function settleDealerSale(message) {
      const failed = !!dealerDirectSaleMeta;
      if (failed) {
        dealerDirectSaleMeta = null;
        if (dealerSaleNewBuyerId) { state.customers = (state.customers || []).filter(item => item.id !== dealerSaleNewBuyerId); renderCustomerSelect(''); }
        const reason = [DEALER_SALE_FAILED, DEALER_EDIT_FAILED].includes(message) ? document.getElementById('toast').textContent : '';
        resetOrderForm();
        renderDraftOrderLines();
        showToast(reason ? reason + (message === DEALER_EDIT_FAILED ? ' Düzeltme uygulanmadı.' : ' Bayi satışı kaydedilmedi.') : message);
      }
      dealerSaleNewBuyerId = null;
    }
    const DEALER_SALE_FAILED = 'Net bayi satışı siparişe aktarılamadı; stok ve konsinye kaydı oluşturulmadı.';
    const DEALER_EDIT_FAILED = 'Bayi satışı düzeltilemedi; kayıt ve stok değişmedi.';
    function askOrderMerge(recent, sameDay) {
      const day = fmtDate(recent.orderDate || (recent.createdAt || '').slice(0, 10));
      const answer = merge => {
        orderMergeOpen = false;
        setModalOpen('formDialog', false);
        orderMergeAnswer = { id: recent.id, merge };
        document.getElementById('toast').textContent = '';
        document.getElementById('orderForm').requestSubmit();
        if (!orderMergeOpen) settleDealerSale(DEALER_SALE_FAILED);
        return true;
      };
      const intro = recent.customer + ' için ' + (sameDay ? 'aynı gün' : 'bir gün önce') + ' (' + day + ') ' + fmtTRY(Number(recent.saleTotal) || 0) +
        ' tutarında sipariş var: ' + orderProductsText(recent) + '. Birleştirirseniz yeni ürünler o siparişe eklenir ve satış ' + day + ' tarihinde görünür.';
      if (typeof HTMLElement === 'undefined') { answer(confirm(intro)); return; }
      orderMergeOpen = true;
      const onClose = () => { if (orderMergeOpen) { orderMergeOpen = false; settleDealerSale('Bayi satışı kaydedilmedi; stok değişmedi.'); } };
      openFormDialog({ title: 'Önceki siparişe eklensin mi?', intro, onClose, submitLabel: 'Ayrı kaydet', fields: [], onSubmit: () => answer(false),
        alternate: { label: 'Birleştir', run: () => answer(true) } });
    }

    document.getElementById('orderForm').addEventListener('submit', e => {
      e.preventDefault();
      const mergeAnswer = orderMergeAnswer;
      orderMergeAnswer = null;
      const customer = (document.getElementById('orderCustomer').value || '').trim();
      if (!customer) {
        showToast('Siparişi kaydetmeden önce müşteri seçin.');
        return;
      }
      const note = (document.getElementById('orderNote').value || '').trim().slice(0, 100);
      // Delivered goods leave stock atomically; a partial delivery is split into two linked records below.
      const deliveryMode = orderDeliveryMode();
      const delivery = deliveryMode === 'none' ? 'Teslim Edilmedi' : 'Teslim Edildi';
      const deliverNow = draftOrderLines.map(line => Number(line.deliverNow) || 0);
      if (deliveryMode === 'partial') {
        const problem = deliveryQuantityProblem(draftOrderLines, deliverNow);
        if (problem) { showToast(problem); return; }
      }
      const selectedPayment = document.getElementById('orderPayment').value;
      const payment = ['Ödenmedi', 'Kısmen Ödendi', 'Ödendi'].includes(selectedPayment) ? selectedPayment : 'Ödenmedi';
      const partialCollectedInput = Number(document.getElementById('orderCollectedAmount').value);
      if (!['Ödenmedi', 'Kısmen Ödendi', 'Ödendi'].includes(payment)) {
        showToast('Geçerli bir ödeme durumu seçin.');
        return;
      }
      if (payment === 'Kısmen Ödendi' && (!Number.isFinite(partialCollectedInput) || partialCollectedInput <= 0)) {
        showToast('Kısmi ödeme seçildi. Tahsil edilen tutarı sıfırdan büyük girin.');
        document.getElementById('orderCollectedAmount').focus();
        return;
      }
      const shippingRaw = document.getElementById('orderShipping').value;
      const shippingCost = Number(shippingRaw);
      const typedOrderDate = document.getElementById('orderDate').value;
      const orderDate = typedOrderDate || HasatLogic.toLocalDateKey(new Date());
      const promisedDate = deliveryMode === 'full' ? '' : document.getElementById('orderPromisedDate').value;
      if (promisedDate && promisedDate < orderDate) { showToast('Söz verilen teslim tarihi sipariş tarihinden önce olamaz.'); return; }
      if (!Number.isFinite(shippingCost) || shippingCost < 0) {
        showToast('Nakliye gideri sıfır veya pozitif, geçerli bir sayı olmalıdır.');
        return;
      }
      if (!Array.isArray(draftOrderLines) || !draftOrderLines.length) { showToast('En az bir sipariş kalemi ekleyin.'); return; }

      const editingSourceOrder = editingOrderId ? state.orders.find(item => item.id === editingOrderId) : null;
      const editingSourceLines = editingSourceOrder ? orderLinesOf(editingSourceOrder) : [];
      const editingSourceHasCompleteSnapshots = !!editingSourceOrder && editingSourceLines.length > 0 &&
        editingSourceLines.every(item => item.pkgCostSnapshot !== null && item.pkgCostSnapshot !== undefined &&
          item.pkgCostSnapshot !== '' && Number.isFinite(Number(item.pkgCostSnapshot)) && Number(item.pkgCostSnapshot) >= 0);
      const lineCopies = [];
      for (let lineIndex = 0; lineIndex < draftOrderLines.length; lineIndex += 1) {
        const line = draftOrderLines[lineIndex];
        const originalLine = editingSourceLines[line.sourceIndex] || null;
        const definition = productCatalogEntry(line.productId || line.product, { includeArchived: true });
        const qty = Number(line.qty);
        const unitPrice = Number(line.unitPrice);
        const qtyStep = definition ? Number(definition.quantityStep) || 1 : 1;
        const validQtyStep = Number.isFinite(qty) && Math.abs(qty / qtyStep - Math.round(qty / qtyStep)) < 0.000001;
        if (!line.product || !Number.isFinite(qty) || qty <= 0 || !validQtyStep || !definition) {
          showToast('Ürün, miktar ve ürün tanımındaki miktar adımı birbiriyle uyumlu olmalıdır.');
          return;
        }
        if (line.unitPrice === '' || line.unitPrice === null || !Number.isFinite(unitPrice) || unitPrice < 0) {
          showToast('Birim satış fiyatı sıfır veya pozitif, geçerli bir sayı olmalıdır.');
          return;
        }
        const saleUnit = definition.saleUnit;
        const selectedPackage = productPackageDefinition(definition.id, line.pkg);
        const sameHistoricalPackage = !!(originalLine &&
          String(originalLine.productId || originalLine.product || editingSourceOrder.product) === String(definition.id) &&
          Math.abs((Number(originalLine.qty) || 0) - qty) < 0.000001 &&
          String(originalLine.pkg || '') === String(line.pkg || ''));
        const packageIsPackagingSnapshot = sameHistoricalPackage &&
          originalLine.packageIsPackagingSnapshot !== undefined
          ? originalLine.packageIsPackagingSnapshot === true
          : !!(selectedPackage ? selectedPackage.isPackaging !== false : line.pkg && line.pkg !== 'Ambalajsız');
        const packageReturnableSnapshot = sameHistoricalPackage &&
          originalLine.packageReturnableSnapshot !== undefined
          ? originalLine.packageReturnableSnapshot === true
          : !!(selectedPackage && selectedPackage.returnable || HasatLogic.isReturnableContainer(line.pkg));
        const lineCopy = {
          ...line,
          productId: definition.id,
          qty: Number(qty.toFixed(3)),
          qtyUnit: saleUnit,
          saleUnitSnapshot: saleUnit,
          saleToStockFactorSnapshot: Number(definition.id === 'prd_oil' ? state.oilKgPerLiter : definition.saleToStockFactor) || 1,
          stockUnitSnapshot: definition.stockUnit,
          listUnitPriceSnapshot: Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(line.product, line.pkg, qty),
          pkg: definition.id === 'prd_walnut' ? '' : line.pkg,
          packageIsPackagingSnapshot,
          packageReturnableSnapshot,
          pkgCount: calcOrderPkgCost(line.product, qty, line.pkg).count,
          // New orders always snapshot the sale-time packaging cost. For modern
          // orders, unchanged lines retain their immutable snapshot while edited
          // product/quantity/package lines capture the current cost. Legacy orders
          // without complete snapshots keep their historical aggregate untouched.
          pkgCostSnapshot: !editingOrderId
            ? calcOrderPkgCost(line.product, qty, line.pkg).totalPkg
            : (editingSourceHasCompleteSnapshots
              ? (originalLine &&
                  String(originalLine.product || editingSourceOrder.product) === String(line.product) &&
                  Math.abs((Number(originalLine.qty) || 0) - qty) < 0.000001 &&
                  String(originalLine.pkg || '') === String(line.pkg || '')
                    ? Number(originalLine.pkgCostSnapshot)
                    : calcOrderPkgCost(line.product, qty, line.pkg).totalPkg)
              : (line.pkgCostSnapshot !== undefined && line.pkgCostSnapshot !== null
                ? Number(line.pkgCostSnapshot) : null))
        };
        delete lineCopy.deliverNow;
        delete lineCopy.sourceIndex;
        if (definition.id === 'prd_oil') lineCopy.effectiveQty = lineCopy.qty;
        lineCopies.push(lineCopy);
      }

      const oldIndex = editingOrderId ? state.orders.findIndex(item => item.id === editingOrderId) : -1;
      let oldOrder = oldIndex >= 0 ? state.orders[oldIndex] : null;
      let mergeIndex = -1;
      const normalizedCustomer = customer.trim().toLocaleLowerCase('tr-TR');
      const dateOrdinal = key => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return NaN;
        const [y, m, d] = key.split('-').map(Number);
        return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
      };
      // Bekleyen veya parçalı siparişler birleştirilmez; yoksa teslimat ilerlemesi karışırdı.
      if (!oldOrder && deliveryMode === 'full') {
        // Birleştirme yalnız kullanıcı isterse yapılır; aynı gün, yoksa bir gün önceki sipariş önerilir.
        const newDay = dateOrdinal(orderDate);
        const incomingDealer = !!(dealerDirectSaleMeta && dealerDirectSaleMeta.dealerSale);
        const findRecent = daysAgo => state.orders.findIndex(item => {
          if (incomingDealer ? (!item.dealerSale || String(item.dealerName || '').trim().toLocaleLowerCase('tr-TR') !== normalizedCustomer) : !!item.dealerSale) return false;
          if (String(item.customer || '').trim().toLocaleLowerCase('tr-TR') !== normalizedCustomer) return false;
          if (item.delivery !== delivery || item.orderGroupId) return false;
          if (!!item.stockDeducted !== (delivery === 'Teslim Edildi')) return false;
          return newDay - dateOrdinal(item.orderDate || (item.createdAt || '').slice(0, 10)) === daysAgo;
        });
        const sameDay = findRecent(0), recentIndex = sameDay >= 0 ? sameDay : findRecent(1);
        if (recentIndex >= 0) {
          const recent = state.orders[recentIndex];
          if (!mergeAnswer || mergeAnswer.id !== recent.id) { askOrderMerge(recent, sameDay >= 0); return; }
          if (mergeAnswer.merge) { mergeIndex = recentIndex; oldOrder = recent; }
        }
      }
      const previousState = structuredClone(state), estimate = draftOrderEstimate();
      const lossNote = estimate.known && estimate.profit < -0.005 ? ' Dikkat: bu satış ' + fmtTRY(-estimate.profit) + ' zararına.' : '';
      const incomingSaleTotal = Number(lineCopies.reduce((sum, line) => sum + (Number(line.qty) || 0) * (Number(line.unitPrice) || 0), 0).toFixed(2));
      const allLinesHavePackageSnapshots = lineCopies.every(line =>
        line.pkgCostSnapshot !== null && line.pkgCostSnapshot !== '' &&
        Number.isFinite(Number(line.pkgCostSnapshot)) && Number(line.pkgCostSnapshot) >= 0);
      const incomingPkgCost = lineCopies.reduce((sum, line) => sum +
        (Number.isFinite(Number(line.pkgCostSnapshot)) ? Math.max(0, Number(line.pkgCostSnapshot)) :
          calcOrderPkgCost(line.product, line.qty, line.pkg).totalPkg), 0);
      const combinedLines = editingOrderId ? lineCopies : (oldOrder ? [...orderLinesOf(oldOrder), ...lineCopies] : lineCopies);
      const saleTotal = Number(((oldOrder && !editingOrderId ? Number(oldOrder.saleTotal) || 0 : 0) + incomingSaleTotal).toFixed(2));
      const oldCollected = oldOrder ? getOrderCollected(oldOrder) : 0;
      let collectedAmount = 0;
      if (editingOrderId) {
        collectedAmount = payment === 'Ödendi' ? saleTotal :
          (payment === 'Kısmen Ödendi' ? partialCollectedInput : 0);
      } else {
        const incomingCollected = payment === 'Ödendi' ? incomingSaleTotal :
          (payment === 'Kısmen Ödendi' ? partialCollectedInput : 0);
        collectedAmount = Math.min(saleTotal, oldCollected + incomingCollected);
      }
      if (!Number.isFinite(collectedAmount) || collectedAmount < 0 || collectedAmount > saleTotal + 0.005) {
        showToast('Tahsil edilen tutar sipariş toplamı ile uyumlu olmalıdır.');
        return;
      }
      if (payment === 'Kısmen Ödendi' &&
          (collectedAmount <= 0 || collectedAmount + 0.005 >= saleTotal)) {
        showToast(editingOrderId
          ? 'Kısmi ödeme, sipariş toplamından düşük olmalıdır. Tamamı tahsil edildiyse Ödendi seçin.'
          : 'Kısmi ödeme tutarı, mevcut tahsilatla birlikte sipariş toplamından düşük olmalıdır. Tamamı tahsil edildiyse Ödendi seçin.');
        document.getElementById('orderCollectedAmount').focus();
        return;
      }
      const resolvedPayment = collectedAmount + 0.005 >= saleTotal
        ? 'Ödendi' : (collectedAmount > 0 ? 'Kısmen Ödendi' : 'Ödenmedi');
      // Never rewrite an older order's recorded total merely because it lacks
      // historical line snapshots. New/fully snapshotted orders use exact line costs.
      const pkgCostTotal = editingOrderId && oldOrder && !allLinesHavePackageSnapshots
        ? (Number(oldOrder.pkgCost) || 0)
        : (oldOrder && !editingOrderId ? Number(oldOrder.pkgCost) || 0 : 0) + incomingPkgCost;
      const firstLine = combinedLines[0];
      // Düzenlemede yazılan tarih geçerlidir; birleştirmede önceki siparişin tarihi korunur.
      const savedDate = oldOrder && oldOrder.orderDate || '';
      const nextDate = editingOrderId && typedOrderDate ? typedOrderDate : savedDate || orderDate;
      const windowStart = oldOrder && (oldOrder.mergeWindowStart || savedDate) || orderDate;
      const windowEnd = oldOrder && (oldOrder.mergeWindowEnd || savedDate) || orderDate;
      const windowDate = editingOrderId ? nextDate : orderDate, unmergedEdit = !!editingOrderId && windowStart === windowEnd;
      let newOrder = {
        ...(oldOrder || {}),
        id: oldOrder ? oldOrder.id : ('o_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
        customer,
        note: editingOrderId ? note : [oldOrder && oldOrder.note, note].filter(Boolean).join(' | ').slice(0, 200),
        lines: combinedLines,
        product: firstLine.product,
        productId: firstLine.productId || (productCatalogEntry(firstLine.product, { includeArchived: true }) || {}).id || null,
        qty: Number(firstLine.qty) || 0,
        qtyUnit: firstLine.qtyUnit || productSaleUnit(firstLine.product),
        saleUnitSnapshot: firstLine.saleUnitSnapshot || firstLine.qtyUnit || productSaleUnit(firstLine.product),
        saleToStockFactorSnapshot: Number(firstLine.saleToStockFactorSnapshot) || 1,
        stockUnitSnapshot: firstLine.stockUnitSnapshot || (productCatalogEntry(firstLine.product, { includeArchived: true }) || {}).stockUnit || 'kg',
        pkg: firstLine.product === 'Ceviz' ? 'Ambalaj seçimi yok' : (firstLine.pkg || 'Standart'),
        pkgCount: combinedLines.reduce((sum, line) => sum + (Number(line.pkgCount) || 0), 0),
        pkgCost: pkgCostTotal,
        shippingCost: (oldOrder && !editingOrderId ? Number(oldOrder.shippingCost) || 0 : 0) + shippingCost,
        orderDate: nextDate,
        mergeWindowStart: unmergedEdit ? nextDate : [windowStart, windowDate].sort()[0],
        mergeWindowEnd: unmergedEdit ? nextDate : [windowEnd, windowDate].sort()[1],
        deliveryDate: delivery === 'Teslim Edildi' ? (document.getElementById('orderDeliveryDate').value || (oldOrder && oldOrder.deliveryDate) || orderDate) : '',
        delivery,
        payment: resolvedPayment,
        saleTotal,
        collectedAmount: Number(collectedAmount.toFixed(2)),
        discountPct: 0,
        stockDeducted: oldOrder ? !!oldOrder.stockDeducted : false,
        createdAt: oldOrder && oldOrder.createdAt ? oldOrder.createdAt : new Date().toISOString(),
        ...(dealerDirectSaleMeta || {})
      };
      if (deliveryMode === 'none') newOrder.awaitingDelivery = true; else delete newOrder.awaitingDelivery;
      if (promisedDate) newOrder.promisedDate = promisedDate; else if (deliveryMode !== 'full') delete newOrder.promisedDate;
      HasatLogic.setOrderCollected(newOrder, collectedAmount,
        { date: editingOrderId ? HasatLogic.toLocalDateKey(new Date()) : orderDate }, oldOrder);
      HasatLogic.applyOrderHeaderSummary(newOrder);
      if (oldOrder && oldOrder.stockDeducted) {
        if (!applyOrderStockDelta(oldOrder, 1)) {
          state = previousState;
          showToast('Eski siparişin stok hareketi geri alınamadı; kayıt değiştirilmedi.');
          return;
        }
        // newOrder was copied before the old ledger was restored; clear its old
        // deduction marker so the replacement lines are deducted exactly once.
        newOrder.stockDeducted = false;
        delete newOrder.stockMovements;
      }
      let remainingOrder = null;
      if (deliveryMode === 'partial') {
        const parts = splitForDelivery(newOrder, deliverNow, newOrder.deliveryDate);
        newOrder = parts.delivered;
        remainingOrder = parts.remaining;
      }
      if (delivery === 'Teslim Edildi') {
        if (!applyOrderStockDelta(newOrder, -1)) {
          state = previousState;
          return;
        }
      } else {
        newOrder.stockDeducted = false;
        delete newOrder.stockMovements;
      }
      if (oldOrder) {
        const targetIndex = oldIndex >= 0 ? oldIndex : mergeIndex;
        state.orders[targetIndex] = newOrder;
      } else state.orders.unshift(newOrder);
      if (remainingOrder) state.orders.splice(state.orders.indexOf(newOrder) + 1, 0, remainingOrder);
      // Parçalı teslimatın kayıtları tek siparişe aittir; düzeltilen sipariş tarihi hepsine yazılır.
      if (editingOrderId && nextDate !== savedDate) orderParts(newOrder).forEach(part => { part.orderDate = nextDate; });
      if (!saveState()) {
        state = previousState;
        renderAll(); renderOrders();
        return;
      }
      setOrderEditMode(null);
      renderAll();
      renderOrders();
      renderConsignments();
      resetOrderForm();
      setOrderFormOpen(false);
      const wasDealerSale = !!(dealerDirectSaleMeta && dealerDirectSaleMeta.dealerSale);
      dealerDirectSaleMeta = null;
      showToast((remainingOrder ? 'Teslim edilen kısım stoktan düşüldü; kalan kısım bekleyen teslimat olarak kaydedildi.'
        : deliveryMode === 'none' ? 'Sipariş, teslim bekliyor olarak kaydedildi; stok düşülmedi.'
        : !oldOrder ? (wasDealerSale ? 'Bayi net satışı sipariş olarak kaydedildi.' : 'Sipariş kaydedildi; stok güncellendi.')
        : mergeIndex >= 0 ? (wasDealerSale ? 'Bayi net satışı, bayinin önceki siparişine eklendi.' : 'Kalemler, müşterinin önceki siparişine eklendi.')
        : wasDealerSale ? 'Bayi satışı düzeltildi; stok ve tutar güncellendi.' : 'Sipariş güncellendi.') + lossNote);
    });

    // Sipariş düzenleme ile bayi net satışını düzeltme aynı yüklemeyi kullanır.
    function loadOrderIntoForm(o) {
        if (hasOutstandingReturnableContainersForOrder(o)) {
          showToast('Bu siparişteki 80L iade bidonu henüz müşteride. Önce bidon iadesini kaydedin; sonra siparişi düzenleyebilirsiniz.');
          return false;
        }
        const oldLines = orderLinesOf(o);
        // Fiyatı yazılmamış eski kalem, toplamın açıklanmayan kısmını alır; toplam tamsa 0 TL hediye fiyatıdır.
        const unpricedTotal = (Number(o.saleTotal) || 0) - oldLines.reduce((sum, line) => sum + (Number(line.qty) || Number(o.qty) || 1) * (Number(line.unitPrice) || 0), 0);
        draftOrderLines = oldLines.map((line, sourceIndex) => {
          const product = line.product || o.product;
          const qty = Number(line.qty) || Number(o.qty) || 1;
          const pkg = line.pkg || '';
          const listUnitPriceSnapshot = Number(line.listUnitPriceSnapshot) || getOrderListUnitPrice(product, pkg, qty);
          const unitPrice = Number(line.unitPrice) || (unpricedTotal > 0.01 ? unpricedTotal / Math.max(1, qty) : 0);
          return { ...line, sourceIndex, product, qty, qtyUnit: line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg'), pkg, unitPrice, listUnitPriceSnapshot, discountPct: unitPrice === 0 ? 100 : Number(line.discountPct) || 0 };
        });
        setOrderEditMode(o.id);
        renderCustomerSelect(o.customer);
        document.getElementById('orderCustomer').value = o.customer || '';
        document.getElementById('orderNote').value = o.note || '';
        document.getElementById('orderPayment').value = o.payment || 'Ödenmedi';
        document.getElementById('orderCollectedAmount').value = String(getOrderCollected(o).toFixed(2));
        syncOrderPaymentForm();
        document.getElementById('orderShipping').value = String(o.shippingCost || 0);
        document.getElementById('orderDate').value = o.orderDate || (o.createdAt || '').slice(0, 10);
        document.getElementById('orderDeliveryDate').value = o.deliveryDate || '';
        document.getElementById('orderPromisedDate').value = HasatLogic.promisedDay(o);
        renderOrderExtras();
        document.getElementById('orderDeliveryMode').value = o.delivery === 'Teslim Edildi' ? 'full' : 'none';
        syncOrderDeliveryForm();
        return true;
    }
    // Yazdırma ve müşteriye giden metinler.

    function printDeliveryList() {
      const { day, list } = currentDeliveryList();
      if (!list.planned.length) { showToast('Bu gün için yazdırılacak teslimat yok.'); return; }
      printDocument('Teslimat listesi', '', values => {
        const withContact = values.contactInfo === 'evet';
        return printTable(['Müşteri', 'Ürünler', ...(withContact ? ['Adres ve telefon'] : []), 'Tahsil edilecek', 'Teslim'], list.planned.map(item => {
          const o = item.order, contact = customerRecordOf(o.customer) || {};
          return [(o.customer || 'Müşteri belirtilmemiş') + (item.late ? ' (' + item.late + ' gün gecikti)' : ''), orderProductsText(o) + (o.note ? ' · Not: ' + o.note : ''), ...(withContact ? [[contact.address, contact.phone].filter(Boolean).join(' · ') || '—'] : []), item.collect > 0 ? fmtTRY(item.collect) : 'Yok', '☐'];
        })) + '<h2>Yüklenecekler</h2>' + printTable(['Ürün', 'Ambalaj', 'Miktar'], list.load.map(item => [item.product, item.pkg && item.count > 0 ? item.pkg + ' × ' + fmtNum(item.count, 0) : 'Ambalajsız', fmtNum(item.qty, 3) + ' ' + item.unit])) +
          printTotals([['Toplam tahsil edilecek', fmtTRY(list.collect)]]);
      }, [{ key: 'contactInfo', type: 'select', wide: true, label: 'Müşteri adresi ve telefonu', value: 'hayir', options: () => [{ value: 'hayir', label: 'Yazılmasın' }, { value: 'evet', label: 'Yazılsın (yalnız kendi kullanımınız için)' }] }], fmtDate(day) + ' teslimatları');
    }
    function orderReceiptText(o) {
      const total = Number(o.saleTotal) || 0, collected = getOrderCollected(o);
      return ['Merhaba ' + (o.customer || '') + ',', 'Sipariş bilgileriniz (' + fmtDate(o.orderDate || (o.createdAt || '').slice(0, 10)) + '):', '',
        ...orderLinesOf(o).map(line => {
          const product = line.product || o.product || 'Ürün';
          return '• ' + product + ' – ' + fmtNum(Number(line.qty) || 0, 2) + ' ' + (line.qtyUnit || productSaleUnit(product)) + (line.pkg ? ', ' + line.pkg : '');
        }), '',
        'Toplam: ' + fmtTRY(total), 'Ödenen: ' + fmtTRY(collected), 'Kalan: ' + fmtTRY(Math.max(0, total - collected)),
        'Teslimat: ' + (o.delivery === 'Teslim Edildi' ? 'Teslim edildi' : HasatLogic.promisedDay(o) >= HasatLogic.toLocalDateKey(new Date()) ? fmtDate(HasatLogic.promisedDay(o)) : 'Hazırlanıyor')].join('\n');
    }

    function customerStatementText(row) {
      const s = row.statement, open = s.openOrders.slice(0, 10);
      return ['Merhaba ' + row.name + ',', 'Hesap özetiniz (' + fmtDate(HasatLogic.toLocalDateKey(new Date())) + '):', '',
        ...(open.length ? ['Ödemesi tamamlanmamış siparişler:', ...open.map(x => '• ' + fmtDate(x.date) + ' – ' + orderProductsText(x.order) + ': kalan ' + fmtTRY(x.remaining) + (x.dueDate ? ' (vade ' + fmtDate(x.dueDate) + ')' : ''))] : []),
        ...(s.openOrders.length > open.length ? ['• ve ' + (s.openOrders.length - open.length) + ' sipariş daha'] : []), ...(open.length ? [''] : []),
        'Toplam alışveriş: ' + fmtTRY(s.sales), 'Toplam ödeme: ' + fmtTRY(s.collected), 'Kalan borç: ' + fmtTRY(s.balance),
        ...(s.advance > 0 ? ['Teslim edilecek sipariş için ön ödeme: ' + fmtTRY(s.advance)] : [])].join('\n');
    }

    /* ---------- Yazdırma / PDF: sipariş özeti, fiyat teklifi, hesap özeti ---------- */
    const DOCUMENT_HEADER_KEY = 'hasatdefter_document_header';
    // Belge başlığı cihazda saklanır; iş kaydına karışmaz. Müşterinin telefonu ve adresi belgeye yazılmaz.
    function printDocument(title, customer, build, extraFields = [], subtitle = '') {
      let header = {};
      try { header = JSON.parse(localStorage.getItem(DOCUMENT_HEADER_KEY) || '{}') || {}; } catch (_) {}
      const fields = [{ key: 'name', label: 'İşletme / satıcı adı', value: header.name || '' }, { key: 'contact', required: false, label: 'İletişim bilginiz (isteğe bağlı)', value: header.contact || '' }, ...extraFields];
      editWithDialog({ title: title + ' yazdır', intro: 'Açılan pencerede yazıcı yerine “PDF olarak kaydet” seçebilirsiniz.', submitLabel: 'Devam et', fields }, ask => {
        const values = {};
        for (const field of fields) { const value = ask(field.label, field.value, field.key); if (value === null) return false; values[field.key] = String(value).trim(); }
        if (!values.name) { showToast('Belgede görünecek adı yazın.'); return false; }
        try { localStorage.setItem(DOCUMENT_HEADER_KEY, JSON.stringify({ name: values.name, contact: values.contact })); } catch (_) {}
        const today = fmtDate(HasatLogic.toLocalDateKey(new Date()));
        document.getElementById('printSheet').innerHTML = '<div class="print-head"><div><strong>' + escapeHtml(values.name) + '</strong>' + (values.contact ? '<span>' + escapeHtml(values.contact) + '</span>' : '') + '</div><div><h1>' + escapeHtml(title) + '</h1><span>' + escapeHtml(today) + '</span></div></div>' +
          (subtitle ? '<p>' + escapeHtml(subtitle) + '</p>' : '<p>Sayın <strong>' + escapeHtml(customer || 'müşterimiz') + '</strong></p>') + build(values) + '<p class="print-note">Bu belge bilgilendirme amaçlıdır, fatura yerine geçmez.</p>';
        const pageTitle = document.title;
        document.title = [title, customer, today].filter(Boolean).join(' - ');
        document.body.classList.add('is-printing');
        // Telefonda baskı önizlemesi geç hazırlanır; ekran, kullanıcı uygulamaya dönünce eski hâline alınır.
        window.addEventListener('pointerdown', () => { document.body.classList.remove('is-printing'); document.title = pageTitle; }, { once: true });
        setTimeout(() => window.print(), 80);
        return true;
      });
    }
    const printTable = (heads, rows) => '<table><thead><tr>' + heads.map(head => '<th>' + head + '</th>').join('') + '</tr></thead><tbody>' + rows.map(cells => '<tr>' + cells.map(cell => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    const printTotals = rows => '<dl>' + rows.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + escapeHtml(value) + '</dd></div>').join('') + '</dl>';
    const printLines = (lines, fallback = '') => printTable(['Ürün', 'Ambalaj', 'Miktar', 'Birim fiyat', 'Tutar'], lines.map(line => {
      const product = line.product || fallback, qty = Number(line.qty) || 0, price = Number(line.unitPrice) || 0;
      return [product, line.pkg || 'Ambalajsız', fmtNum(qty, 3) + ' ' + (line.qtyUnit || productSaleUnit(product)), fmtTRY(price), fmtTRY(Math.round(qty * price * 100) / 100)];
    }));
    function printOrder(o) {
      if (!o) return;
      const total = Number(o.saleTotal) || 0, collected = getOrderCollected(o);
      printDocument('Sipariş özeti', o.customer, () => '<p>Sipariş tarihi: ' + escapeHtml(fmtDate(o.orderDate || (o.createdAt || '').slice(0, 10) || '—')) + ' · ' + (o.delivery === 'Teslim Edildi' ? 'Teslim edildi' + (o.deliveryDate ? ': ' + escapeHtml(fmtDate(o.deliveryDate)) : '') : 'Teslim edilecek' + (HasatLogic.promisedDay(o) >= HasatLogic.toLocalDateKey(new Date()) ? ': ' + escapeHtml(fmtDate(HasatLogic.promisedDay(o))) : '')) + '</p>' +
        printLines(orderLinesOf(o), o.product) + printTotals([['Toplam', fmtTRY(total)], ['Ödenen', fmtTRY(collected)], ['Kalan', fmtTRY(Math.max(0, total - collected))]]));
    }
    function printStatement(row) {
      const s = row.statement;
      printDocument('Hesap özeti', row.name, () => printTable(['Tarih', 'Açıklama', 'Satış', 'Ödeme', 'Bakiye'], s.entries.map(x => [x.date ? fmtDate(x.date) : 'Tarihsiz', x.type === 'sale' ? orderProductsText(x.order) : 'Tahsilat' + (x.note ? ' · ' + x.note : ''),
        x.type === 'sale' ? fmtTRY(x.amount) : '', x.type === 'sale' ? '' : fmtTRY(x.amount), fmtTRY(x.balance)])) +
        printTotals([['Toplam alışveriş', fmtTRY(s.sales)], ['Toplam ödeme', fmtTRY(s.collected)], ['Kalan borç', fmtTRY(s.balance)]]));
    }
    // Teklif formdaki satırlardan hazırlanır; sipariş oluşturmaz, stok ve kayıtları değiştirmez.
    function printQuote() {
      const lines = draftOrderLines.filter(line => Number(line.qty) > 0);
      if (!lines.length) { showToast('Teklif için en az bir ürün ve miktar girin.'); return; }
      const until = new Date(); until.setDate(until.getDate() + 7);
      const total = lines.reduce((sum, line) => sum + Math.round((Number(line.qty) || 0) * (Number(line.unitPrice) || 0) * 100), 0) / 100;
      printDocument('Fiyat teklifi', document.getElementById('orderCustomer').value, values => printLines(lines) + printTotals([['Toplam', fmtTRY(total)]]) + (values.until ? '<p>Teklif ' + escapeHtml(fmtDate(values.until)) + ' tarihine kadar geçerlidir.</p>' : ''),
        [{ key: 'until', type: 'date', required: false, label: 'Geçerlilik tarihi', value: HasatLogic.toLocalDateKey(until) }]);
    }
    document.getElementById('printQuoteBtn').addEventListener('click', printQuote);
    // Müşteriler, gruplar ve hatırlatmalar.

    document.getElementById('addCustomerBtn').addEventListener('click', () => { setModalOpen('customerModal', true); });
    document.getElementById('closeCustomerBtn').addEventListener('click', () => { setModalOpen('customerModal', false); });
    document.getElementById('customerForm').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('newCustomerName').value.trim();
      const note = document.getElementById('newCustomerNote').value.trim();
      if (!name) return;
      // Siparişler müşteriye adıyla bağlıdır; aynı adla ikinci kayıt alacakları birbirine karıştırır.
      const sameName = (state.customers || []).find(customer => String(customer.name || '').trim().toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'));
      if (sameName) { showToast('Bu adla kayıtlı bir müşteri var. Listeden seçin veya ayırt edici bir ad yazın.'); return; }
      const phone = document.getElementById('newCustomerPhone').value.trim(), address = document.getElementById('newCustomerAddress').value.trim();
      if (phone && !HasatLogic.normalizePhone(phone)) { showToast('Telefon numarası tanınmadı. Örnek: 0532 123 45 67'); return; }
      state.customers.push({ id: 'c_' + Date.now(), name, note, ...(phone && { phone }), ...(address && { address }) });
      saveState();
      renderCustomerSelect(name);
      renderAll();
      e.target.reset();
      setModalOpen('customerModal', false);
      showToast('Müşteri kaydedildi.');
    });
    
    
    /* ---------- Müşteriler: kart, hesap özeti, alacak listesi, WhatsApp ---------- */
    const customerView = { selected: '', search: '', debtOnly: false };
    const customerRecordOf = name => (state.customers || []).find(c => HasatLogic.customerKey(c.name) === HasatLogic.customerKey(name));

    // Kayıtlı müşteriler ile yalnız siparişte adı geçenler birlikte listelenir; hiçbir alacak gözden kaçmaz.
    function customerRows() {
      const rows = new Map();
      const add = name => {
        const key = HasatLogic.customerKey(name) || '-';
        if (!rows.has(key)) rows.set(key, { key, name: String(name || '').trim() || 'Müşteri belirtilmemiş', unnamed: key === '-', orders: [] });
        return rows.get(key);
      };
      (state.customers || []).forEach(c => { if (HasatLogic.customerKey(c.name)) add(c.name).record = c; });
      HasatLogic.salesRecords(state).forEach(o => add(o.customer).orders.push(o));
      return [...rows.values()].map(row => ({ ...row, statement: HasatLogic.buildCustomerStatement(row.orders) }));
    }

    const orderProductsText = o => orderLinesOf(o).map(line => {
      const product = line.product || o.product || 'Ürün';
      return product + ' ' + fmtNum(Number(line.qty) || 0, 2) + ' ' + (line.qtyUnit || productSaleUnit(product)) + (line.pkg ? ' (' + line.pkg + ')' : '');
    }).join(' + ');

    // Mesajı uygulama göndermez: WhatsApp metin hazır açılır, gönderme kararı kullanıcınındır.
    function openWhatsApp(name, text) {
      const phone = HasatLogic.normalizePhone(customerRecordOf(name)?.phone);
      window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
      if (!phone) showToast('Bu müşterinin telefonu kayıtlı değil. WhatsApp’ta kişiyi siz seçin.');
    }

    function renderCustomers() {
      const body = document.getElementById('customerTableBody'), detail = document.getElementById('customerDetail');
      if (!body || !detail) return;
      const rows = customerRows(), debtors = rows.filter(row => row.statement.balance > 0);
      const sum = pick => debtors.reduce((total, row) => total + Math.round(pick(row.statement) * 100), 0) / 100;
      document.getElementById('customerKpiReceivable').textContent = fmtTRY(sum(s => s.balance));
      document.getElementById('customerKpiDebtors').textContent = String(debtors.length);
      document.getElementById('customerKpiOld').textContent = fmtTRY(sum(s => s.openOrders.reduce((t, x) => t + (x.days > 30 ? x.remaining : 0), 0)));
      document.getElementById('customerKpiOverdue').textContent = fmtTRY(sum(s => s.overdue));
      document.getElementById('customerDebtFilter').setAttribute('aria-pressed', String(customerView.debtOnly));

      const selected = customerView.selected && rows.find(row => row.key === customerView.selected);
      if (!selected) customerView.selected = '';
      for (const id of ['customerSummary', 'customerListCard']) document.getElementById(id).classList.toggle('hidden', !!selected);
      detail.classList.toggle('hidden', !selected);
      detail.innerHTML = selected ? customerDetailHtml(selected) : '';

      const query = customerView.search.trim().toLocaleLowerCase('tr-TR'), digits = query.replace(/\D/g, '');
      const visible = rows
        .filter(row => (!customerView.debtOnly || row.statement.balance > 0) && (!query ||
          [row.name, row.record?.note, row.record?.address].some(value => String(value || '').toLocaleLowerCase('tr-TR').includes(query)) ||
          (digits.length > 2 && String(row.record?.phone || '').replace(/\D/g, '').includes(digits))))
        .sort((a, b) => b.statement.balance - a.statement.balance || a.name.localeCompare(b.name, 'tr'));
      body.innerHTML = visible.map(({ key, name, record, statement: s }) => `
        <tr>
          <td class="py-3 pr-3"><button type="button" class="customer-name" data-customer-open="${escapeHtml(key)}">${escapeHtml(name)}</button>${record?.phone || record?.note ? `<div class="text-xs text-[#60675e]">${escapeHtml([record.phone, record.note].filter(Boolean).join(' · '))}</div>` : ''}</td>
          <td class="py-3 px-3">${s.lastDate ? escapeHtml(fmtDate(s.lastDate)) : '—'}</td>
          <td class="py-3 px-3 text-right">${fmtTRY(s.sales)}</td>
          <td class="py-3 px-3 text-right font-semibold">${s.balance > 0 ? fmtTRY(s.balance) : '<span class="status-badge is-done">Borcu yok</span>'}</td>
          <td class="py-3 px-3">${s.balance > 0 ? `<span class="status-badge ${s.overdue > 0 || s.oldestDays > 30 ? 'is-due' : 'is-partial'}">${s.overdue > 0 ? 'Vadesi geçti · ' : ''}${s.oldestDays} gün</span>` : '—'}</td>
          <td class="py-3 pl-3 text-right customer-actions"><button type="button" class="row-cta" data-customer-open="${escapeHtml(key)}">Aç</button></td>
        </tr>`).join('') || '<tr><td colspan="6" class="py-6 text-sm text-[#60675e]">Bu aramaya uygun müşteri yok.</td></tr>';
    }

    function customerDetailHtml(row) {
      const s = row.statement, record = row.record || {}, phone = HasatLogic.normalizePhone(record.phone);
      const orders = row.orders.slice().sort((a, b) => String(b.orderDate || b.createdAt || '').localeCompare(String(a.orderDate || a.createdAt || '')));
      const consignment = (state.consignments || []).some(x => HasatLogic.customerKey(x.partner) === row.key);
      const returns = (state.customerReturns || []).filter(x => (HasatLogic.customerKey(x.customer) || '-') === row.key);
      const figure = (label, value, accent) => `<div class="customer-figure${accent ? ' is-accent' : ''}"><span>${label}</span><strong>${value}</strong></div>`;
      return `
        <button type="button" class="customer-back" data-customer-back>← Tüm müşteriler</button>
        <div class="customer-head">
          <div class="min-w-0">
            <h2>${escapeHtml(row.name)}</h2>
            <p class="text-sm text-[#60675e]">${phone ? `<a href="tel:+${phone}">${escapeHtml(record.phone)}</a>` : 'Telefon kayıtlı değil'}${record.note ? ' · ' + escapeHtml(record.note) : ''}</p>
            ${record.address ? `<p class="text-sm text-[#60675e]">${escapeHtml(record.address)}</p>` : ''}
          </div>
          <div class="customer-buttons">
            ${!row.unnamed ? `<button type="button" class="row-cta is-primary" data-customer-statement>Hesap özetini WhatsApp’ta aç</button>
            <button type="button" class="row-cta" data-customer-print>Özeti yazdır / PDF</button>
            <button type="button" class="row-cta" data-customer-copy>Özeti kopyala</button>
            <button type="button" class="row-cta" data-customer-order>Yeni sipariş</button>
            <button type="button" class="row-cta" data-customer-edit>Bilgileri düzenle</button>` : ''}
          </div>
        </div>
        <div class="customer-figures">
          ${figure('Kalan borç', fmtTRY(s.balance), true)}${figure('Toplam alışveriş', fmtTRY(s.sales))}${figure('Toplam ödeme', fmtTRY(s.collected))}${figure('En eski borç', s.balance > 0 ? s.oldestDays + ' gün' : '—')}
        </div>
        ${s.pendingTotal > 0 ? `<p class="text-xs text-[#60675e]">Teslim bekleyen sipariş: <strong>${fmtTRY(s.pendingTotal)}</strong>${s.advance > 0 ? ' · alınan ön ödeme: <strong>' + fmtTRY(s.advance) + '</strong>' : ''}. Teslim edilene kadar borca eklenmez.</p>` : ''}
        ${consignment ? '<p class="text-xs text-[#60675e]">Konsinye verilen üründen yalnız sattığı bildirilen bölüm bu hesapta görünür; bayide duran ürün borç sayılmaz.</p>' : ''}
        <h3 class="font-semibold">Siparişler</h3>
        <div class="overflow-x-auto"><table class="w-full text-sm text-left stack-table"><thead><tr class="border-b text-xs"><th class="py-2 pr-3">Tarih</th><th class="py-2 px-3">Ürün</th><th class="py-2 px-3 text-right">Tutar</th><th class="py-2 px-3 text-right">Kalan</th><th class="py-2 px-3">Durum</th><th class="py-2 pl-3 text-right">İşlem</th></tr></thead><tbody>
        ${orders.map(o => {
          const remaining = Math.max(0, Math.round(((Number(o.saleTotal) || 0) - getOrderCollected(o)) * 100) / 100), delivered = o.delivery === 'Teslim Edildi';
          return `<tr class="border-b"><td data-label="Tarih" class="py-3 pr-3 whitespace-nowrap">${escapeHtml(fmtDate(o.orderDate || (o.createdAt || '').slice(0, 10) || '—'))}</td><td data-label="Ürün" class="py-3 px-3">${escapeHtml(orderProductsText(o))}</td><td data-label="Tutar" class="py-3 px-3 text-right">${fmtTRY(o.saleTotal)}</td><td data-label="Kalan" class="py-3 px-3 text-right font-semibold">${remaining > 0 ? fmtTRY(remaining) : '—'}</td><td data-label="Durum" class="py-3 px-3"><span class="status-badge ${delivered ? 'is-done' : 'is-waiting'}">${o.consignmentSale ? 'Bayi satışı' : delivered ? 'Teslim edildi' : 'Teslim bekliyor'}</span></td><td data-label="İşlem" class="py-3 pl-3 text-right customer-actions">${o.consignmentSale ? '<button type="button" class="row-cta" data-customer-dealer>Bayi kaydı</button>' : ''}${remaining > 0 && !o.consignmentSale ? `<button type="button" class="row-cta" data-customer-payment="${escapeHtml(o.id)}">Tahsilat ekle</button>` : ''}${o.consignmentSale ? '' : `<button type="button" class="row-cta" data-customer-receipt="${escapeHtml(o.id)}">WhatsApp fişi</button>`}</td></tr>`;
        }).join('') || '<tr><td colspan="6" class="py-4 text-[#60675e]">Bu müşterinin siparişi yok.</td></tr>'}
        </tbody></table></div>
        ${returns.length ? '<h3 class="font-semibold">Ürün iadeleri</h3><ul class="text-sm space-y-1">' + returns.map(item => '<li>' + escapeHtml(returnText(item)) + '</li>').join('') + '</ul>' : ''}
        <h3 class="font-semibold">Hesap hareketleri</h3>
        <div class="overflow-x-auto"><table class="w-full text-sm text-left stack-table"><thead><tr class="border-b text-xs"><th class="py-2 pr-3">Tarih</th><th class="py-2 px-3">Açıklama</th><th class="py-2 px-3 text-right">Satış</th><th class="py-2 px-3 text-right">Ödeme</th><th class="py-2 pl-3 text-right">Bakiye</th></tr></thead><tbody>
        ${s.entries.slice().reverse().map(x => `<tr class="border-b"><td data-label="Tarih" class="py-2 pr-3 whitespace-nowrap">${x.date ? escapeHtml(fmtDate(x.date)) : 'Tarihsiz'}</td><td data-label="Açıklama" class="py-2 px-3">${escapeHtml(x.type === 'sale' ? orderProductsText(x.order) : 'Tahsilat' + (x.note ? ' · ' + x.note : ''))}</td><td data-label="Satış" class="py-2 px-3 text-right">${x.type === 'sale' ? fmtTRY(x.amount) : '—'}</td><td data-label="Ödeme" class="py-2 px-3 text-right">${x.type === 'payment' ? fmtTRY(x.amount) : '—'}</td><td data-label="Bakiye" class="py-2 pl-3 text-right font-semibold">${fmtTRY(x.balance)}</td></tr>`).join('') || '<tr><td colspan="5" class="py-4 text-[#60675e]">Henüz hareket yok.</td></tr>'}
        </tbody></table></div>`;
    }

    // Siparişler müşteriye adıyla bağlı olduğu için ad burada değiştirilmez.
    function editCustomer(row) {
      const record = row.record || {}, isDealer = String(record.note || '').trim() === 'Bayi';
      editWithDialog({
        title: 'Müşteri bilgileri', intro: row.name + ' · Bilgiler yalnız kendi hesabınızda saklanır.', submitLabel: 'Kaydet',
        fields: [{ key: 'phone', type: 'tel', required: false, label: 'Telefon', value: record.phone || '' },
          ...(isDealer ? [] : [{ key: 'note', required: false, label: 'Not / Bölge', value: record.note || '' }]),
          { key: 'address', wide: true, required: false, label: 'Adres', value: record.address || '' }]
      }, ask => {
        const phone = ask('Telefon', record.phone || '', 'phone');
        const note = isDealer ? record.note : ask('Not / Bölge', record.note || '', 'note');
        const address = ask('Adres', record.address || '', 'address');
        if (phone === null || note === null || address === null) return false;
        if (phone.trim() && !HasatLogic.normalizePhone(phone)) { showToast('Telefon numarası tanınmadı. Örnek: 0532 123 45 67'); return false; }
        let target = customerRecordOf(row.name);
        if (!target) { target = { id: 'c_' + Date.now(), name: row.name }; state.customers.push(target); }
        Object.assign(target, { phone: phone.trim(), note: note.trim(), address: address.trim() });
        if (!saveState()) return false;
        renderCustomerSelect(document.getElementById('orderCustomer').value);
        renderAll();
        return true;
      });
    }

    document.getElementById('customerSearch').addEventListener('input', e => { customerView.search = e.target.value; renderCustomers(); });
    document.getElementById('customerDebtFilter').addEventListener('click', () => { customerView.debtOnly = !customerView.debtOnly; renderCustomers(); });
    document.getElementById('customerAddBtn').addEventListener('click', () => setModalOpen('customerModal', true));
    document.getElementById('panel-customers').addEventListener('click', e => {
      const data = e.target.closest('button')?.dataset;
      if (!data) return;
      if ('customerOpen' in data) { customerView.selected = data.customerOpen; renderCustomers(); window.scrollTo?.(0, 0); return; }
      if ('customerBack' in data) { customerView.selected = ''; renderCustomers(); window.scrollTo?.(0, 0); return; }
      if (data.customerPayment) { openPaymentDialog(data.customerPayment); return; }
      if ('customerDealer' in data) { switchTab('orders'); document.getElementById('consList').scrollIntoView?.({ block: 'start' }); return; }
      if (data.customerReceipt) {
        const order = state.orders.find(o => o.id === data.customerReceipt);
        if (order) openWhatsApp(order.customer, orderReceiptText(order));
        return;
      }
      const row = customerRows().find(item => item.key === customerView.selected);
      if (!row) return;
      if ('customerStatement' in data) openWhatsApp(row.name, customerStatementText(row));
      else if ('customerPrint' in data) printStatement(row);
      else if ('customerCopy' in data) copyText(customerStatementText(row), 'Hesap özeti kopyalandı.', 'Hesap özeti kopyalanamadı.');
      else if ('customerEdit' in data) editCustomer(row);
      else if ('customerOrder' in data) {
        if (editingOrderId) { showToast('Önce düzenlediğiniz siparişi kaydedin veya düzenlemeyi iptal edin.'); return; }
        if (!row.record) { showToast('Önce “Bilgileri düzenle” ile bu kişiyi müşteri olarak kaydedin.'); return; }
        switchTab('orders'); setOrderFormOpen(true); renderCustomerSelect(row.record.name); window.scrollTo?.(0, 0);
      }
    });

    function renderRemindersUI() {
      const groupSel = document.getElementById('remGroupSelect');
      const assignWrap = document.getElementById('groupAssignments');
      const listEl = document.getElementById('reminderList');
      if (!groupSel || !assignWrap || !listEl) return;

      const groups = state.customerGroups || [];
      const customers = state.customers || [];

      groupSel.innerHTML = groups.map(g => `<option value="${escapeHtml(g.name)}">${escapeHtml(g.name)}</option>`).join('');

      assignWrap.innerHTML = groups.map(g => {
        const checks = customers.map(c => {
          const checked = (g.members || []).includes(c.name) ? 'checked' : '';
          return `
            <label class="flex items-center gap-2 text-xs py-0.5 cursor-pointer">
              <input type="checkbox" data-grp-member="${escapeHtml(g.id)}" data-cust-name="${escapeHtml(c.name)}" ${checked} class="accent-olive-800" />
              <span>${escapeHtml(c.name)}</span>
            </label>
          `;
        }).join('') || '<p class="text-xs text-[#8a9188]">Henüz kayıtlı müşteri yok.</p>';
        return `
          <div class="p-3 rounded-xl border border-[#e7e5de] bg-[#f8f7f4] space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-sm font-semibold">${escapeHtml(g.name)}</span>
              <span class="text-xs text-[#60675e]">${(g.members || []).length} kişi</span>
            </div>
            ${checks}
          </div>
        `;
      }).join('');

      const todayKey = HasatLogic.toLocalDateKey(new Date());
      const overdueConsignments = (state.consignments || []).filter(x => HasatLogic.countsAsSale(x) && x.paymentTerm === 'Vadeli' && x.dueDate && x.dueDate < todayKey && consignmentAmountDue(x) > 0);
      const overdueDealerOrders = (state.orders || []).filter(x => x.dealerSale === true && x.payment !== 'Ödendi' && x.paymentTerm === 'Vadeli' && x.dueDate && x.dueDate < todayKey);
      const overdueHtml = overdueConsignments.map(x => {
        const amount = consignmentAmountDue(x);
        return '<li class="py-3 flex flex-wrap items-center justify-between gap-2 bg-amber-50/70 px-3 rounded-lg"><div><p class="text-sm font-semibold text-amber-900">Vadesi geçen bayi ödemesi · ' + escapeHtml(x.partner) + '</p><p class="text-xs text-amber-800">' + escapeHtml(x.product) + ' · Vade: ' + escapeHtml(fmtDate(x.dueDate)) + ' · Tutar: ' + fmtTRY(amount) + '</p></div><button type="button" data-overdue-consignment="' + escapeHtml(x.id) + '" class="px-3 py-1.5 text-xs rounded-lg border border-amber-300 text-amber-900">Ödeme alındı</button></li>';
      }).join('') + overdueDealerOrders.map(x => {
        const amount = Number(x.saleTotal) || 0;
        return '<li class="py-3 flex flex-wrap items-center justify-between gap-2 bg-amber-50/70 px-3 rounded-lg"><div><p class="text-sm font-semibold text-amber-900">Vadesi geçen bayi net satışı · ' + escapeHtml(x.dealerName || x.customer) + '</p><p class="text-xs text-amber-800">' + escapeHtml(x.product || (orderLinesOf(x).map(l => l.product).join(', '))) + ' · Vade: ' + escapeHtml(fmtDate(x.dueDate)) + ' · Tutar: ' + fmtTRY(amount) + '</p></div><button type="button" data-overdue-order="' + escapeHtml(x.id) + '" class="px-3 py-1.5 text-xs rounded-lg border border-amber-300 text-amber-900">Ödeme alındı</button></li>';
      }).join('');
      listEl.innerHTML = overdueHtml + (state.reminders || []).map(r => {
        const grp = groups.find(g => g.name === r.groupName);
        const members = grp && grp.members && grp.members.length ? grp.members.join(', ') : 'Müşteri atanmamış';
        const msg = `Merhaba, HasatDefter ${r.product} siparişinizin ${r.periodDays} günlük tekrar zamanı yaklaştı. Yeni sipariş veya ambalaj tercihiniz için dönüş yapabilirsiniz.`;
        return `
          <li class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="space-y-0.5">
              <p class="text-sm font-semibold">${escapeHtml(r.groupName || r.customer || 'Grup belirtilmemiş')} · ${escapeHtml(r.product)}</p>
              <p class="text-xs text-[#60675e]">Periyot: ${escapeHtml(r.periodDays ? r.periodDays + ' gün' : '—')} · Sonraki tarih: ${escapeHtml(fmtDate(r.nextDate || '—'))} · Kişiler: ${escapeHtml(members)}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              ${(grp?.members || []).map(name => `<button type="button" class="row-cta" data-wa-rem="${escapeHtml(r.id)}" data-wa-name="${escapeHtml(name)}">WhatsApp: ${escapeHtml(name)}</button>`).join('')}
              <button type="button" data-copy-rem="${escapeHtml(r.id)}" data-rem-msg="${escapeHtml(msg)}" class="px-3 py-1.5 text-xs font-medium rounded-lg bg-olive-800 text-white hover:bg-olive-700">Mesaj Kopyala</button>
              <button type="button" data-del-rem="${escapeHtml(r.id)}" class="text-xs text-red-700 hover:underline">Sil</button>
            </div>
          </li>
        `;
      }).join('') || '<li class="py-4 text-sm text-[#60675e]">Henüz hatırlatma girdisi yok.</li>';
    }

    document.getElementById('groupForm').addEventListener('submit', e => {
      e.preventDefault();
      const inp = document.getElementById('groupNameInput');
      const name = inp.value.trim();
      if (!name) return;
      if ((state.customerGroups || []).some(group => String(group.name || '').trim().toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))) { showToast('Bu adla bir müşteri grubu zaten var.'); return; }
      state.customerGroups.push({ id: 'g_' + Date.now(), name, members: [] });
      inp.value = '';
      saveState();
      renderRemindersUI();
      showToast('Grup eklendi.');
    });

    document.getElementById('groupAssignments').addEventListener('change', e => {
      const gId = e.target.dataset.grpMember;
      const cName = e.target.dataset.custName;
      if (!gId || !cName) return;
      const grp = state.customerGroups.find(g => g.id === gId);
      if (!grp) return;
      grp.members = grp.members || [];
      if (e.target.checked) {
        if (!grp.members.includes(cName)) grp.members.push(cName);
      } else {
        grp.members = grp.members.filter(m => m !== cName);
      }
      saveState();
      renderRemindersUI();
    });

    document.getElementById('reminderForm').addEventListener('submit', e => {
      e.preventDefault();
      const groupName = document.getElementById('remGroupSelect').value || 'Genel';
      const product = document.getElementById('remProduct').value;
      const periodDays = parseInt(document.getElementById('remPeriodDays').value, 10) || 30;
      const nextDate = HasatLogic.toLocalDateKey(new Date(Date.now() + periodDays * 86400000));
      state.reminders.unshift({ id: 'r_' + Date.now(), groupName, product, periodDays, nextDate });
      saveState();
      renderRemindersUI();
      showToast('Hatırlatma eklendi.');
    });

    document.getElementById('reminderList').addEventListener('click', e => {
      const wa = e.target.dataset;
      if (wa?.waRem) {
        const reminder = (state.reminders || []).find(r => r.id === wa.waRem);
        if (reminder) openWhatsApp(wa.waName, 'Merhaba ' + wa.waName + ',\n' + reminder.product + ' siparişinizin tekrar zamanı yaklaştı. Yeni sipariş isterseniz bu mesaja yanıt verebilirsiniz.');
        return;
      }
      const overdueOrderId = e.target.dataset.overdueOrder;
      if (overdueOrderId) {
        const item = (state.orders || []).find(x => x.id === overdueOrderId);
        if (!item) return;
        const previousState = structuredClone(state);
        HasatLogic.setOrderCollected(item, Number(item.saleTotal) || 0);
        item.paidAt = HasatLogic.toLocalDateKey(new Date());
        if (!saveState()) { state = previousState; renderAll(); return; }
        renderAll(); renderRemindersUI(); renderOrders();
        showToast('Bayi net satış tahsilatı alındı olarak kaydedildi.');
        return;
      }
      const overdueId = e.target.dataset.overdueConsignment;
      if (overdueId) {
        collectConsignment(overdueId);
        return;
      }
      const msg = e.target.dataset.remMsg;
      const delId = e.target.dataset.delRem;
      if (msg) {
        copyText(msg, 'Hatırlatma mesajı kopyalandı.');
        return;
      }
      if (delId) {
        state.reminders = state.reminders.filter(r => r.id !== delId);
        saveState();
        renderRemindersUI();
        showToast('Hatırlatma silindi.');
      }
    });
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
    // Tedarik listesi, partiler, nakliye, birleştirme ve düzeltmeler.

    /* Tedarik partileri kayıtlardan türetilir: numara tedarik tarihine göre verilir, saklanmaz.
       shipmentId taşımayan kayıt tek başına bir partidir; ürün kodları (ZY01…) hiç değişmez. */
    let procPartyOpen = {};
    function procurementParties(list = state.procurements || []) {
      const groups = new Map();
      list.forEach((record, index) => {
        const key = record.shipmentId || 'single:' + record.id;
        if (!groups.has(key)) groups.set(key, { key, records: [], order: 0, date: '' });
        const party = groups.get(key), date = String(record.procurementDate || record.date || '');
        party.records.push(record);
        party.order = index; // Liste yeniden eskiye dizilidir; büyük sıra daha eski kayıttır.
        if (date && (!party.date || date < party.date)) party.date = date;
      });
      const parties = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || b.order - a.order);
      parties.forEach((party, i) => { party.number = i + 1; });
      return parties.reverse();
    }
    // Ortak nakliye yalnızca birden çok ürünlü ve payları elle girilmemiş partide otomatik bölünür.
    function hasSharedFreight(record) {
      const records = shipmentRecords(record && record.shipmentId);
      return records.length > 1 && !records.some(item => item.shipmentFreightManual);
    }
    /* Hamaliye payı shipCost'un içindedir, handlingCost yalnız bu payın ne kadar olduğunu söyler. Böylece maliyet
       toplamları ve eski sürümlü cihazlar aynı sonucu verir; nakliyenin kendisi shipCost - handlingCost'tur. */
    function handlingOf(record) {
      return Math.min(Math.max(0, Number(record && record.handlingCost) || 0), Math.max(0, Number(record && record.shipCost) || 0));
    }
    function freightOf(record) {
      const handling = handlingOf(record), ship = Number(record && record.shipCost) || 0;
      return handling > 0 ? Number((ship - handling).toFixed(2)) : ship;
    }
    function withFreight(record, freight, handling) {
      const updated = { ...record, shipCost: handling > 0 ? Number((freight + handling).toFixed(2)) : freight };
      if (handling > 0) updated.handlingCost = handling; else delete updated.handlingCost;
      return updated;
    }
    function procurementPartyRow(party, open) {
      const sum = read => party.records.reduce((total, record) => total + (Number(read(record)) || 0), 0);
      const ship = sum(freightOf), handling = sum(handlingOf), pkg = sum(record => record.pkgCost), debt = sum(getSupplierPayable), advance = sum(getSupplierAdvance);
      const weights = party.records.map(record => purchaseWeightKg(productCatalogEntry(record.productId || record.product, { includeArchived: true }), Number(record.qty) || 0, record.shipmentWeightKg));
      const names = [...new Set(party.records.map(record => String(record.shipmentName || '').trim()).filter(Boolean))].join(', ');
      const line = (label, value) => value > 0 ? '<div class="text-xs text-[#60675e]">' + label + ' ' + fmtTRY(value) + '</div>' : '';
      const cell = html => '<td class="text-right">' + html + '</td>';
      return '<tr class="party-row"><td><button type="button" data-party-toggle="' + escapeHtml(party.key) + '" aria-expanded="' + open + '" class="font-semibold text-left">' + (open ? '▾' : '▸') + ' Parti ' + party.number + '</button>' +
        '<div class="text-xs text-[#60675e]">' + escapeHtml(party.date ? fmtDate(party.date) : 'Tarih yok') + (names ? ' · ' + escapeHtml(names) : '') + '</div>' +
        '<div class="text-xs text-[#60675e]">' + (party.records.length > 1 ? party.records.length + ' alım: ' : '') + escapeHtml(party.records.map(record => record.batchCode || record.product || 'Ürün').join(', ')) + '</div></td>' +
        cell(weights.every(weight => weight > 0) ? fmtNum(weights.reduce((a, b) => a + b, 0), 3) + ' kg' : party.records.length + ' ürün') +
        cell('<div class="font-semibold">' + fmtTRY(sum(procurementTotal)) + '</div>' + line('Nakliye', ship) + line('Hamaliye', handling) + line('Nakliye ambalajı', pkg)) +
        cell('<span class="' + (debt > 0 ? 'text-amberwarm-700 font-semibold' : '') + '">' + fmtTRY(debt) + '</span>' + line('Ödenen tutarı girilmemiş alım:', sum(getLegacyUnallocatedBalance))) + '<td class="text-right' + (advance > 0 || sum(getSupplierExtra) > 0 ? '' : ' phone-hide') + '">' + (advance > 0 ? '+' + fmtTRY(advance) : '—') + line('Ek ödeme', sum(getSupplierExtra)) + '</td>' + '<td class="text-right phone-hide">—</td>' +
        '<td class="text-right">' + '<button type="button" data-edit-shipment="' + escapeHtml(party.key) + '" class="text-xs text-olive-700 hover:underline">Partiyi düzelt</button>' +
        '<button type="button" class="row-menu-btn" popovertarget="partyMenu-' + escapeHtml(party.key) + '" aria-label="Parti ' + party.number + ', birleştirme ve ad" title="Diğer işlemler"><span aria-hidden="true">⋯</span></button>' +
        '<div id="partyMenu-' + escapeHtml(party.key) + '" class="row-menu" popover><p>Parti ' + party.number + (names ? ' · ' + escapeHtml(names) : '') + '</p>' +
        ((state.procurements || []).length > party.records.length ? '<button type="button" data-merge-party="' + escapeHtml(party.key) + '">Başka partiye dahil et</button>' : '') +
        (HasatLogic.partyMergedGroups(state.procurements || [], party.key).length ? '<button type="button" data-split-party="' + escapeHtml(party.key) + '">Birleştirmeyi çöz</button>' : '') +
        '<button type="button" data-rename-party="' + escapeHtml(party.key) + '">Parti adını değiştir</button></div></td></tr>';
    }
    // Yalnız duran kayıtlar bağlanabilir; hiç karara bağlanmamış aynı tarihli kayıtlar önerilir.
    function linkableProcurements() {
      const records = procurementParties().filter(party => party.records.length === 1).map(party => party.records[0]);
      const days = {};
      records.forEach(record => { if (!record.shipmentId && record.procurementDate) days[record.procurementDate] = (days[record.procurementDate] || 0) + 1; });
      return { records, suggested: records.filter(record => !record.shipmentId && days[record.procurementDate] > 1) };
    }
    function renderPartyLinkNotice() {
      const { records, suggested } = linkableProcurements(), box = document.getElementById('partyLinkNotice');
      box.classList.toggle('hidden', records.length < 2);
      document.getElementById('partyLinkText').textContent = suggested.length
        ? 'Aynı tarihte alınmış ama partiye bağlanmamış ' + suggested.length + ' tedarik var. Girdiğiniz nakliye, ambalaj ve maliyetler değişmeden bağlanabilir.'
        : 'Tek başına duran ' + records.length + ' tedarik var. Birlikte geldiyse aynı partide toplayabilirsiniz.';
    }
    function newShipmentId(used) {
      const base = 'ship_link_' + Date.now();
      let id = base, i = 0;
      while (used.has(id)) id = base + '_' + (i += 1);
      used.add(id);
      return id;
    }
    function openPartyLinkDialog() {
      const { records, suggested } = linkableProcurements();
      if (records.length < 2) return;
      const days = [...new Set(records.map(record => record.procurementDate).filter(Boolean))].sort();
      const options = [{ value: 'solo', label: 'Ayrı parti olsun' },
        ...days.map(day => ({ value: 'day:' + day, label: fmtDate(day) + ' partisi' })),
        // Tarihi boş veya farklı kayıtlar da birlikte gelmiş olabilir; yeni parti tarihe bağlı değildir.
        ...Array.from({ length: Math.floor(records.length / 2) }, (_, i) => ({ value: 'new:' + (i + 1), label: 'Yeni parti ' + (i + 1) })),
        ...procurementParties().filter(party => party.records.length > 1).map(party => ({ value: 'ship:' + party.key, label: 'Parti ' + party.number + ' · ' + fmtDate(party.date) }))];
      const initial = record => suggested.includes(record) ? 'day:' + record.procurementDate : 'solo';
      editWithDialog({
        title: 'Tedarikleri partilere bağla',
        intro: (suggested.length ? 'Aynı tarihliler birlikte önerildi. ' : '') + 'Birlikte gelen ürünlerin hepsinde aynı seçeneği seçin (örneğin “Yeni parti 1”). Girdiğiniz nakliye, ambalaj, birim maliyet ve stoklar değişmez.',
        submitLabel: 'Partileri oluştur',
        fields: records.map(record => ({ key: 'party_' + record.id, type: 'select', wide: true, value: initial(record), options: () => options,
          label: (record.batchCode ? record.batchCode + ' · ' : '') + record.product + ' · ' + fmtDate(record.procurementDate || 'Tarih yok') + ' · Nakliye ' + fmtTRY(freightOf(record)) + (handlingOf(record) > 0 ? ' · Hamaliye ' + fmtTRY(handlingOf(record)) : '') + ' · Ambalaj ' + fmtTRY(Number(record.pkgCost) || 0) }))
      }, ask => {
        const choices = [];
        for (const record of records) {
          const choice = ask(record.product + ' hangi partiye bağlansın?', initial(record), 'party_' + record.id);
          if (choice === null) return;
          if (!options.some(option => option.value === choice)) { showToast('Geçersiz parti seçimi.'); return; }
          choices.push(choice);
        }
        const lonely = choices.find(choice => choice.startsWith('new:') && choices.filter(other => other === choice).length < 2);
        if (lonely) { showToast('Yeni parti ' + lonely.slice(4) + ' için en az iki ürün seçin.'); return; }
        const previousState = structuredClone(state), used = new Set((state.procurements || []).map(record => record.shipmentId).filter(Boolean)), dayIds = {}, target = new Map();
        records.forEach((record, i) => {
          const choice = choices[i];
          if (choice.startsWith('ship:')) target.set(record.id, choice.slice(5));
          else if (choice.startsWith('day:') || choice.startsWith('new:')) target.set(record.id, dayIds[choice] = dayIds[choice] || newShipmentId(used));
          else target.set(record.id, record.shipmentId || newShipmentId(used));
        });
        const touched = new Set(target.values());
        // Elle girilmiş paylar korunur: bağlama hiçbir tutarı ve stok maliyetini değiştirmez.
        state.procurements = state.procurements.map(record => target.has(record.id) ? { ...record, shipmentId: target.get(record.id), shipmentFreightManual: true }
          : touched.has(record.shipmentId) && !record.shipmentFreightManual ? { ...record, shipmentFreightManual: true } : record);
        if (!saveState()) { state = previousState; renderProcurements(); return; }
        renderAll(); renderProcurements();
        showToast('Partiler oluşturuldu; girdiğiniz nakliye, ambalaj ve maliyetler aynen korundu.');
        return true;
      });
    }
    function detachFromParty(id) {
      const record = (state.procurements || []).find(item => item.id === id);
      if (!record || shipmentRecords(record.shipmentId).length < 2) return;
      const previousState = structuredClone(state), used = new Set(state.procurements.map(item => item.shipmentId).filter(Boolean));
      state.procurements = state.procurements.map(item => item.id === id ? { ...item, shipmentId: newShipmentId(used), shipmentName: '', shipmentFreightManual: true, shipmentOrigins: undefined } : item);
      if (!saveState()) { state = previousState; renderProcurements(); return; }
      renderAll(); renderProcurements();
      showToast('Ürün partiden ayrıldı; nakliye payı ve maliyeti kendisinde kaldı.');
    }

    function partyLabel(party) {
      const name = party.records.map(record => record.shipmentName).find(Boolean);
      return 'Parti ' + party.number + (name ? ' · ' + name : '') + ' · ' + (party.date ? fmtDate(party.date) : 'Tarih yok') + ' · ' + party.records.map(record => record.batchCode || record.product).join(', ');
    }
    function saveParties(next, message, openKey) {
      const previousState = structuredClone(state);
      state.procurements = next;
      if (!saveState()) { state = previousState; renderProcurements(); return false; }
      if (openKey) procPartyOpen[openKey] = true;
      renderAll(); renderProcurements();
      showToast(message);
      return true;
    }
    // Partinin tamamını (recordId yoksa) veya tek ürününü başka partiye taşır; hiçbir tutar ve stok değişmez.
    function openPartyMoveDialog(key, recordId) {
      const parties = procurementParties(), source = parties.find(party => party.key === key);
      const targets = parties.filter(party => party.key !== key);
      if (!source || !targets.length) return;
      const moving = recordId ? source.records.filter(record => record.id === recordId) : source.records;
      if (!moving.length) return;
      const newId = newShipmentId(new Set((state.procurements || []).map(record => record.shipmentId).filter(Boolean)));
      const targetOf = value => targets.find(party => party.key === value);
      const nameOf = value => targetOf(value)?.records.map(record => record.shipmentName).find(Boolean) || (recordId ? '' : source.records.map(record => record.shipmentName).find(Boolean)) || '';
      const plan = (value, name) => HasatLogic.movePartyRecords(state.procurements || [], moving.map(record => record.id), value, name, newId);
      const resultOf = value => { const next = plan(value, ''); return next && procurementParties(next).find(party => party.records.some(record => record.id === moving[0].id)); };
      const preview = values => {
        const result = resultOf(values.target);
        if (!result) return ['Hedef parti bulunamadı.'];
        const weights = result.records.map(record => purchaseWeightKg(productCatalogEntry(record.productId || record.product, { includeArchived: true }), Number(record.qty) || 0, record.shipmentWeightKg));
        return ['Sonuç: Parti ' + result.number + ' · ' + (result.date ? fmtDate(result.date) : 'Tarih yok'),
          'Ürünler: ' + result.records.map(record => (record.batchCode ? record.batchCode + ' ' : '') + record.product).join(', '),
          'Toplam: ' + (weights.every(weight => weight > 0) ? fmtNum(weights.reduce((a, b) => a + b, 0), 3) + ' kg · ' : '') + fmtTRY(result.records.reduce((sum, record) => sum + procurementTotal(record), 0)),
          'Parti numaraları tarihe göre verildiği için değişebilir.'];
      };
      const what = recordId ? (moving[0].batchCode ? moving[0].batchCode + ' · ' : '') + moving[0].product : 'Parti ' + source.number;
      const spec = {
        title: recordId ? 'Ürünü başka partiye taşı' : 'Partiyi başka partiye dahil et',
        intro: what + ' seçtiğiniz partiye geçer. Nakliye payı, maliyet, stok ve satışlar aynı kalır. Sonradan geri ayırabilirsiniz.',
        submitLabel: recordId ? 'Ürünü taşı' : 'Partileri birleştir',
        onChange: (field, values) => { if (field === 'target') values.name = nameOf(values.target); },
        fields: [{ key: 'target', label: 'Hangi partiye?', type: 'select', wide: true, value: targets[0].key, options: () => targets.map(party => ({ value: party.key, label: partyLabel(party) })) },
          { key: 'name', label: 'Birleşen partinin adı (isteğe bağlı)', wide: true, required: false, value: nameOf(targets[0].key) },
          { key: 'preview', type: 'note', value: '', lines: preview }]
      };
      editWithDialog(spec, ask => {
        const target = ask('Hangi partiye?', targets[0].key, 'target');
        if (target === null) return;
        const name = ask('Birleşen partinin adı:', nameOf(target), 'name');
        if (name === null) return;
        const next = targetOf(target) && plan(target, name);
        if (!next) { showToast('Geçersiz parti seçimi.'); return; }
        return saveParties(next, (recordId ? 'Ürün taşındı' : 'Partiler birleşti') + '; yeni numarası: Parti ' + resultOf(target).number + '. Maliyet ve stok değişmedi.', targetOf(target).records[0].shipmentId || newId);
      });
    }
    function splitMergedParty(key) {
      const groups = HasatLogic.partyMergedGroups(state.procurements || [], key);
      if (!groups.length) return;
      const run = id => {
        const next = HasatLogic.splitPartyGroup(state.procurements || [], key, id);
        if (!next) { showToast('Geçersiz parti seçimi.'); return; }
        return saveParties(next, 'Birleştirme çözüldü; ürünler geldikleri partiye döndü. Maliyet ve stok değişmedi.');
      };
      if (groups.length === 1) { run(groups[0].id); return; }
      const label = group => (group.name ? group.name + ' · ' : '') + group.records.map(record => record.batchCode || record.product).join(', ');
      editWithDialog({ title: 'Birleştirmeyi çöz', intro: 'Bu partiye birden çok parti katılmış. Seçtiğiniz grup geldiği partiye döner.', submitLabel: 'Ayır',
        fields: [{ key: 'group', label: 'Hangi grup ayrılsın?', type: 'select', wide: true, value: groups[0].id, options: () => groups.map(group => ({ value: group.id, label: label(group) })) }]
      }, ask => { const id = ask('Hangi grup ayrılsın?', groups[0].id, 'group'); return id === null ? undefined : run(id); });
    }
    function renameParty(key) {
      const party = procurementParties().find(item => item.key === key);
      if (!party) return;
      const current = party.records.map(record => record.shipmentName).find(Boolean) || '';
      editWithDialog({ title: 'Parti adını değiştir', intro: partyLabel(party) + '. Boş bırakırsanız yalnız numarası görünür.', submitLabel: 'Kaydet',
        fields: [{ key: 'name', label: 'Parti adı', wide: true, required: false, value: current }]
      }, ask => {
        const input = ask('Parti adı:', current, 'name');
        if (input === null) return;
        const name = String(input).trim().slice(0, 80), ids = new Set(party.records.map(record => record.id));
        return saveParties(state.procurements.map(record => ids.has(record.id) ? { ...record, shipmentName: name } : record), name ? 'Parti adı kaydedildi.' : 'Parti adı kaldırıldı.');
      });
    }

    function editBatchInfo(procurementId) {
      const record = (state.procurements || []).find(x => x.id === procurementId);
      if (!record) return;
      const isOil = record.productId === 'prd_oil' || record.product === 'Zeytinyağı';
      const fields = [['harvestYear', 'Hasat yılı', 'number'], ...(isOil ? [['acidity', 'Asit (%)', 'number']] : []), ['fillingDate', 'Dolum tarihi', 'date'], ['bestBefore', 'Son tüketim tarihi', 'date']];
      editWithDialog({
        title: 'Parti bilgisi', intro: (record.batchCode || record.product) + ' · Bilmediğiniz alanı boş bırakın. Stok ve maliyet değişmez.', submitLabel: 'Kaydet',
        fields: fields.map(([key, label, type]) => ({ key, label, type, required: false, value: record[key] ?? '' }))
      }, ask => {
        const next = {};
        for (const [key, label, type] of fields) {
          const answer = ask(label, String(record[key] ?? ''), key);
          if (answer === null) return false;
          const text = String(answer).trim().replace(',', '.');
          next[key] = text === '' ? '' : (type === 'number' ? Number(text) : text);
        }
        const nextYear = new Date().getFullYear() + 1;
        if (next.harvestYear !== '' && !(Number.isInteger(next.harvestYear) && next.harvestYear >= 2000 && next.harvestYear <= nextYear)) { showToast('Hasat yılı 2000 ile ' + nextYear + ' arasında olmalıdır.'); return false; }
        if (isOil && next.acidity !== '' && !(next.acidity >= 0 && next.acidity <= 20)) { showToast('Asit oranı 0 ile 20 arasında olmalıdır. Örnek: 0,4'); return false; }
        if (next.fillingDate && next.bestBefore && next.bestBefore <= next.fillingDate) { showToast('Son tüketim tarihi dolum tarihinden sonra olmalıdır.'); return false; }
        const target = state.procurements.find(x => x.id === procurementId), previousState = structuredClone(state);
        if (!target) return false;
        for (const [key] of fields) if (next[key] === '') delete target[key]; else target[key] = next[key];
        if (!saveState()) { state = previousState; renderProcurements(); return false; }
        renderAll(); renderProcurements();
        showToast('Parti bilgisi güncellendi.');
        return true;
      });
    }

    function renderProcurements() {
      const tbody = document.getElementById('procTableBody');
      if (!tbody) return;
      renderPartyLinkNotice();
      const parties = procurementParties();
      const recordRow = (p, open) => {
        const total = (Number(p.goodsCost) || 0) + (Number(p.shipCost) || 0) + (Number(p.pkgCost) || 0);
        // paidAmount means the amount paid directly to the raw-product supplier.
        // Logistics expenses are included in stock cost, but not in supplier debt.
        const supplierDebt = getSupplierPayable(p);
        const supplierAdvance = getSupplierAdvance(p);
        const hasExplicitSupplierPayment = Object.prototype.hasOwnProperty.call(p, 'supplierPaidAmount');
        const unit = p.qty > 0 ? total / p.qty : 0;
        const batch = findProcurementStockBatch(p);
        const remaining = batch ? Math.max(0, Number(batch.qty) || 0) : 0;
        const added = Math.max(0, Number(p.stockQtyAdded) || Number(p.qty) || 0);
        const consumed = Math.max(0, added - remaining);
        const orderOutflow = batch ? getBatchMovementQuantity(state.orders, batch.id) : 0;
        const wasteOutflow = batch ? getBatchMovementQuantity(state.wasteLogs, batch.id) : 0;
        const consignmentOutflow = batch ? Math.max(0,
          getBatchMovementQuantity(state.consignments, batch.id) -
          getBatchMovementQuantity(state.consignments, batch.id, 'returnedStockMovements')) : 0;
        const recordedOutflow = orderOutflow + wasteOutflow + consignmentOutflow;
        const reconciliationGap = Number((consumed - recordedOutflow).toFixed(3));
        const qtyText = value => Number(value || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const reconciliationClass = Math.abs(reconciliationGap) <= 0.005 ? 'text-olive-800' : 'text-amberwarm-700 font-semibold';
        const batchCode = p.batchCode || '—';
        const procurementType = p.product === 'Zeytinyağı' ? 'Zeytinyağı' :
          p.product === 'Kuru İncir Duble Premium' ? 'Kuru incir · Duble Premium' :
          p.product === 'Kuru İncir A3' ? 'Kuru incir · A3' :
          p.product === 'Ceviz' ? 'Ceviz' : (p.product || 'Belirtilmemiş');
        return `
          <tr class="party-item" ${open ? '' : 'hidden'}>
            <td class="py-3 pr-4 font-medium">
              <div class="font-semibold tracking-wide">${escapeHtml(batchCode)}</div>
              <div class="mt-1 text-xs font-semibold text-[#536b58]">Tedarik cinsi: ${escapeHtml(procurementType)}</div>
              <div class="mt-1 text-xs font-normal text-[#69766d]">${escapeHtml(fmtDate(p.batchName || p.supplier || 'Üretici'))} · ${escapeHtml(fmtDate(p.procurementDate || '—'))}</div>
              <details class="mt-1 text-xs font-normal">
                <summary class="cursor-pointer text-olive-700">Parti kayıtlarını görüntüle</summary>
                <div class="mt-2 rounded-lg bg-[#f8f7f4] border border-[#e7e5de] p-2 space-y-1">
                  <div>Parti numarası: <strong>${escapeHtml(batchCode)}</strong></div>
                  <div>Parti adı: ${escapeHtml(p.batchName || 'Belirtilmemiş')}</div>
                  <div>Tedarikçi: ${escapeHtml(p.supplier || 'Üretici')}</div>
                  <div>Tedarik tarihi: ${escapeHtml(fmtDate(p.procurementDate || '—'))}</div>
                  ${batchInfoRows(p).map(text => '<div>' + escapeHtml(text) + '</div>').join('')}
                  <div>Başlangıç miktarı: ${Number(added).toLocaleString('tr-TR', {maximumFractionDigits:3})} kg</div>
                  <div>Tüketilen miktar: ${Number(consumed).toLocaleString('tr-TR', {maximumFractionDigits:3})} kg</div>
                  <div>Kalan parti stoğu: <strong>${Number(remaining).toLocaleString('tr-TR', {maximumFractionDigits:3})} kg</strong></div>
                  <div class="mt-2 border-t border-[#e7e5de] pt-2 font-semibold">Stok çıkış mutabakatı</div>
                  <div>Siparişlerden çıkan: ${qtyText(orderOutflow)} kg</div>
                  <div>Fire / hediye / numune: ${qtyText(wasteOutflow)} kg</div>
                  <div>Konsinye çıkışları (net): ${qtyText(consignmentOutflow)} kg</div>
                  <div>Kayıtlı toplam çıkış: <strong>${qtyText(recordedOutflow)} kg</strong></div>
                  <div class="${reconciliationClass}">Mutabakat farkı: ${qtyText(reconciliationGap)} kg</div>
                  ${batch ? '' : '<div class="text-amberwarm-700 font-semibold">Stok partisi bağlantısı bulunamadı; kayıt otomatik eşleştirilmedi.</div>'}
                  <div>Ham ürün bedeli: <strong>${fmtTRY(p.goodsCost)}</strong></div>
                  <div>Nakliye gideri: ${fmtTRY(freightOf(p))}</div>
                  ${handlingOf(p) > 0 ? '<div>Nakliye hamaliyesi: ' + fmtTRY(handlingOf(p)) + '</div>' : ''}
                  <div>Nakliye ambalajı: ${fmtTRY(p.pkgCost)}</div>
                  <div>Toplam edinim maliyeti: <strong>${fmtTRY(total)}</strong></div>
                  <div>${hasExplicitSupplierPayment ? "Ham ürün için üreticiye ayrılan ödeme" : "Eski kayıtta genel ödeme"}: ${fmtTRY(hasExplicitSupplierPayment ? p.supplierPaidAmount : p.paidAmount)}</div>
                  <div>Önceki avanslardan bu alıma mahsup: <strong>${fmtTRY(getSupplierAdvanceApplied(p))}</strong></div>
                  ${p.paidAmount!==null&&p.paidAmount!==undefined&&Number(p.paidAmount)>0?'<div>Toplam kayıtlı ödeme: <strong>'+fmtTRY(p.paidAmount)+'</strong></div>':''}
                  <div>${hasExplicitSupplierPayment ? 'Üreticiye kalan ham ürün borcu' : 'Eski kayıt bakiyesi (üretici borcu olarak doğrulanmadı)'}: <strong class="text-amberwarm-700">${fmtTRY(hasExplicitSupplierPayment ? supplierDebt : getLegacyUnallocatedBalance(p))}</strong></div>
                  ${supplierAdvance>0?'<div class="rounded-lg border border-[#d8e6d9] bg-[#f0f6f0] p-2 text-[#315d3a]"><div class="font-bold">Teyitli tedarikçi avansı / fazla ödeme: '+fmtTRY(supplierAdvance)+'</div><div>Alıcı: '+escapeHtml(p.supplierAdvanceRecipient||p.supplier||'Tedarikçi')+'</div><div class="text-xs mt-1">'+escapeHtml(p.supplierAdvanceNote||'Kullanıcı tarafından bilinçli fazla ödeme olarak teyit edildi.')+'</div></div>':''}
                  ${hasExplicitSupplierPayment ? "" : '<div class="text-amberwarm-700">Önceki ödeme alanı ham ürün ve lojistik giderlerini birlikte kapsayabiliyordu. Bu tutar üretici borcuna dahil edilmedi; ödeme dağılımı teyit edilmelidir.</div>'}
                  <div>Parti birim maliyeti (lojistik dahil): ${fmtTRY(unit)} / kg</div>
                </div>
              </details>
            </td>
            <td class="py-3 px-3 text-right">${Number(p.qty).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} kg</td>
            <td class="py-3 px-3 text-right"><div class="font-semibold">${fmtTRY(total)}</div><div class="text-xs text-[#60675e]">Ürün ${fmtTRY(p.goodsCost)}</div>${freightOf(p) > 0 ? `<div class="text-xs text-[#60675e]">Nakliye ${fmtTRY(freightOf(p))}</div>` : ''}${handlingOf(p) > 0 ? `<div class="text-xs text-[#60675e]">Hamaliye ${fmtTRY(handlingOf(p))}</div>` : ''}${Number(p.pkgCost) > 0 ? `<div class="text-xs text-[#60675e]">Ambalaj ${fmtTRY(p.pkgCost)}</div>` : ''}</td>
            <td class="py-3 px-3 text-right ${supplierDebt > 0 ? 'text-amberwarm-700 font-semibold' : 'text-olive-800'}">${fmtTRY(hasExplicitSupplierPayment ? supplierDebt : getLegacyUnallocatedBalance(p))}${hasExplicitSupplierPayment ? '' : '<div class="text-xs font-normal">Üreticiye ödenen tutarı “Düzenle” ile girin</div>'}${p.dueDate ? `<div class="text-xs font-normal text-[#60675e]">Vade ${escapeHtml(fmtDate(p.dueDate))}</div>` : ''}</td>
            <td class="py-3 px-3 text-right ${supplierAdvance > 0 ? 'font-bold text-[#356341]' : 'text-[#8a948b]'}">${supplierAdvance > 0 ? '+' + fmtTRY(supplierAdvance) : '—'}${getSupplierExtra(p) > 0 ? '<div class="text-xs font-normal text-[#60675e]">' + escapeHtml(supplierExtraText(p)) + '</div>' : ''}</td>
            <td class="py-3 px-3 text-right font-semibold text-olive-800">${fmtTRY(unit)} / kg</td>
            <td class="py-3 pl-3 text-right">
              ${batch ? `<button type="button" data-trace-proc="${escapeHtml(batch.id)}" class="text-xs text-olive-700 hover:underline mr-2">Kimlere gitti?</button>` : ''}
              <button type="button" data-batch-info="${escapeHtml(p.id)}" class="text-xs text-olive-700 hover:underline mr-2">Parti bilgisi</button>
              ${shipmentRecords(p.shipmentId).length > 1 ? `<button type="button" data-detach-proc="${escapeHtml(p.id)}" class="text-xs text-olive-700 hover:underline mr-2">Ayır</button>` : ''}
              ${shipmentRecords(p.shipmentId).length > 1 && parties.length > 1 ? `<button type="button" data-move-proc="${escapeHtml(p.id)}" class="text-xs text-olive-700 hover:underline mr-2">Taşı</button>` : ''}
              <button type="button" data-edit-proc="${escapeHtml(p.id)}" class="text-xs text-olive-700 hover:underline mr-2">Düzenle</button><button type="button" data-del-proc="${escapeHtml(p.id)}" class="text-xs text-red-700 hover:underline">Sil</button>
            </td>
          </tr>
        `;
      };
      tbody.innerHTML = parties.map(party => {
        const open = procPartyOpen[party.key] === true; // Alımlar yalnız partiye tıklanınca görünür.
        return procurementPartyRow(party, open) + party.records.map(record => recordRow(record, open)).join('');
      }).join('') || '<tr><td colspan="11" class="py-4 text-sm text-[#60675e]">Henüz tedarik kaydı yok.</td></tr>';
    }

    // Ortak nakliye faturası sonradan değişirse toplam bir kez yazılır, paylar yeniden hesaplanır.
    /* Miktar, alış bedeli, nakliye ve ambalaj düzeltmesi geçmişe de işler: partinin stok maliyetiyle birlikte o partiden yapılmış
       satış, konsinye ve fire/hediye çıkışlarının kayıtlı maliyeti de değişir. Satılan miktarlara dokunulmaz; alış miktarındaki fark yalnızca kalan stoğa işlenir. */
    function repriceProcurementCosts(record, costs, effect) {
      const definition = productCatalogEntry(record.productId || record.product, { includeArchived: true });
      const batch = findProcurementStockBatch(record), batchId = String(batch ? batch.id : record.stockBatchId || '');
      const added = Number(record.stockQtyAdded) || (definition ? HasatProductCatalog.toStockQuantity(definition, Number(record.qty) || 0, 'purchase') : 0);
      if (!batchId || !(added > 0)) {
        showToast((record.batchCode || record.product) + ': stok partisi bağlantısı bulunamadığı için tutarlar düzeltilemedi; hiçbir kayıt değişmedi.');
        return null;
      }
      const updated = { ...record, ...costs }, oldQty = Number(record.qty) || 0;
      let newAdded = added, remaining = null;
      if (updated.qty !== oldQty) {
        const name = record.batchCode || record.product;
        if (!batch || !(oldQty > 0) || Number(batch.qty) > added + 0.001) {
          showToast(name + ': kalan stok kesin doğrulanamadığı için miktar düzeltilemedi; hiçbir kayıt değişmedi.');
          return null;
        }
        const consumed = Math.max(0, added - (Number(batch.qty) || 0));
        newAdded = Number((added * updated.qty / oldQty).toFixed(3));
        remaining = Number((newAdded - consumed).toFixed(3));
        if (remaining < 0) {
          showToast(name + ': bu üründen ' + fmtNum(consumed * oldQty / added, 3) + ' ' + procurementUnit(record) + ' satılmış veya çıkmış; yeni miktar bunun altına inemez.');
          return null;
        }
        updated.stockQtyAdded = newAdded;
        if (Number(record.shipmentWeightKg) > 0) updated.shipmentWeightKg = Number((record.shipmentWeightKg * updated.qty / oldQty).toFixed(3));
      }
      const before = Number((procurementTotal(record) / added).toFixed(4)), after = Number((procurementTotal(updated) / newAdded).toFixed(4));
      const known = [before, batch ? Number(batch.cost) : before], change = procurementTotal(updated) / newAdded - procurementTotal(record) / added;
      // Partinin maliyetiyle kaydedilmiş hareket yeni maliyeti alır; farklı maliyetli eski harekete yalnızca aradaki fark işlenir.
      // Bedeli girilmeden satılmış ürünün maliyetsiz hareketi, bedel girilince gerçek maliyetini alır.
      const reprice = movements => (Array.isArray(movements) ? movements : []).reduce((delta, movement) => {
        if (!movement || String(movement.stockId || '') !== batchId) return delta;
        const old = Number(movement.cost) || 0, unpriced = movement.missingCost || !(old > 0);
        if (unpriced && !(Number(updated.goodsCost) > 0)) return delta;
        delete movement.missingCost;
        movement.cost = unpriced || known.some(value => Math.abs(value - old) < 0.0051) ? after : Number(Math.max(0, old + change).toFixed(4));
        return delta + (movement.cost - old) * (Number(movement.qty) || 0);
      }, 0);
      for (const item of state.customerReturns || []) if (item.undo) reprice(item.undo.order.stockMovements);
      const touches = item => (item.stockMovements || []).some(movement => movement && String(movement.stockId || '') === batchId);
      for (const order of state.orders || []) if (touches(order)) { effect.records.add(order.id); effect.cost += reprice(order.stockMovements); }
      for (const item of state.consignments || []) if (touches(item)) {
        const soldCost = () => HasatLogic.consignmentRecords(item, state).sales.reduce((sum, sale) => sum + sale.stockMovements.reduce((total, movement) => total + movement.qty * (Number(movement.cost) || 0), 0), 0), old = soldCost();
        effect.records.add(item.id); reprice(item.stockMovements); reprice(item.returnedStockMovements);
        effect.cost += soldCost() - old;
      }
      for (const item of state.wasteLogs || []) if (touches(item)) {
        effect.records.add(item.id);
        const delta = reprice(item.stockMovements);
        effect.cost += delta;
        if (Number.isFinite(Number(item.productCostImpact))) item.productCostImpact = Number((Number(item.productCostImpact) + delta).toFixed(2));
        item.costImpact = Number(Math.max(0, (Number(item.costImpact) || 0) + delta).toFixed(2));
      }
      if (batch) batch.cost = after;
      if (batch && remaining !== null) batch.qty = remaining;
      return updated;
    }
    /* Tarih düzeltmesi stok partisine ve o partiden yapılmış çıkışların parti bilgisine işler. Geçmiş
       çıkışların hangi partiden yapıldığı, miktarlar ve maliyetler değişmez; yeni sıra sonraki satışlarda geçerlidir. */
    function redateProcurement(record, date, effect) {
      const batch = findProcurementStockBatch(record), batchId = String(batch ? batch.id : record.stockBatchId || '');
      const oldDate = String(record.procurementDate || ''), updated = { ...record, procurementDate: date };
      // Parti adı elle verilmediyse tarihi içinde taşır.
      const rename = value => oldDate && String(value || '').endsWith(' · ' + oldDate) ? String(value).slice(0, -oldDate.length) + date : value;
      if (record.batchName) updated.batchName = rename(record.batchName);
      if (batch) {
        batch.procurementDate = date;
        batch.createdAt = date;
        ['name', 'batchName'].forEach(key => { if (batch[key]) batch[key] = rename(batch[key]); });
      }
      const apply = (item, movements, itemDate) => {
        let touched = false;
        for (const movement of Array.isArray(movements) ? movements : []) {
          if (!movement || !(batchId && String(movement.stockId || '') === batchId || String(movement.procurementId || '') === String(record.id))) continue;
          movement.procurementDate = date;
          ['name', 'batchName'].forEach(key => { if (movement[key]) movement[key] = rename(movement[key]); });
          touched = true;
        }
        if (touched && itemDate && String(itemDate).slice(0, 10) < date) effect.early.add(item.id);
      };
      for (const item of state.customerReturns || []) if (item.undo) apply(item, item.undo.order.stockMovements);
      for (const order of state.orders || []) apply(order, order.stockMovements, order.orderDate);
      for (const item of state.consignments || []) { apply(item, item.stockMovements, item.date); apply(item, item.returnedStockMovements); }
      for (const item of state.wasteLogs || []) apply(item, item.stockMovements, item.date);
      return updated;
    }
    function procurementUnit(record) {
      return record.purchaseUnitSnapshot || productCatalogEntry(record.productId || record.product, { includeArchived: true })?.purchaseUnit || 'kg';
    }
    function partyRecords(key) {
      return String(key).startsWith('single:') ? (state.procurements || []).filter(record => 'single:' + record.id === key) : shipmentRecords(key);
    }
    function editShipmentFreight(key) {
      const records = partyRecords(key);
      if (!records.length) return;
      const totalOf = read => Number(records.reduce((sum, record) => sum + read(record), 0).toFixed(2));
      const current = totalOf(freightOf), currentHandling = totalOf(handlingOf), several = records.length > 1;
      const sold = records.filter(record => { const batch = findProcurementStockBatch(record); return !batch || (Number(record.stockQtyAdded) || Number(record.qty) || 0) - (Number(batch.qty) || 0) > 0.000001; });
      const modes = [{ value: 'weight', label: 'Tek toplam gireyim, kiloya göre paylaştırılsın' }, { value: 'each', label: 'Ürün ürün kendim gireyim' }];
      const initialMode = !several || hasSharedFreight(records[0]) ? 'weight' : 'each';
      const byWeight = values => (values.mode || initialMode) === 'weight';
      const label = record => (record.batchCode ? record.batchCode + ' · ' : '') + record.product;
      const dateOf = record => String(record.procurementDate || ''), oneDate = records.every(record => dateOf(record) === dateOf(records[0]));
      editWithDialog({
        title: 'Partiyi düzelt',
        intro: sold.length ? 'Bu partiden satış veya çıkış yapılmış: ' + sold.map(label).join(', ') + '. Yeni değerlerle o satışların maliyeti ve geçmiş kârınız da yeniden hesaplanır.' : 'Yeni değerlerle ürünlerin birim maliyeti yeniden hesaplanır.',
        submitLabel: 'Düzeltmeyi uygula',
        fields: [
          ...(oneDate ? [{ key: 'date', label: 'Tedarik tarihi', type: 'date', wide: true, required: false, value: dateOf(records[0]) }] : []),
          ...(several ? [{ key: 'mode', label: 'Nakliye nasıl dağıtılsın?', type: 'select', wide: true, value: initialMode, options: () => modes },
            { key: 'ship', label: 'Toplam nakliye (₺)', type: 'number', value: current, wide: true, visible: byWeight }] : []),
          { key: 'handling', label: several ? 'Toplam nakliye hamaliyesi (₺) · kiloya göre paylaştırılır' : 'Nakliye hamaliyesi (₺)', type: 'number', value: currentHandling, wide: true },
          ...records.flatMap(record => [
            ...(oneDate ? [] : [{ key: 'date_' + record.id, section: label(record), label: 'Tedarik tarihi', type: 'date', wide: true, required: false, value: dateOf(record) }]),
            { key: 'qty_' + record.id, section: oneDate ? label(record) : '', label: 'Miktar (' + procurementUnit(record) + ')', type: 'number', value: Number(record.qty) || 0 },
            { key: 'goods_' + record.id, label: 'Toplam alış bedeli (₺)', type: 'number', value: Number(record.goodsCost) || 0 },
            { key: several ? 'ship_' + record.id : 'ship', label: 'Nakliye (₺)', type: 'number', value: freightOf(record), visible: several ? values => !byWeight(values) : undefined },
            { key: 'pkg_' + record.id, label: 'Nakliye ambalajı (₺)', type: 'number', value: Number(record.pkgCost) || 0 }
          ])
        ]
      }, ask => {
        const mode = several ? ask('Dağıtım: weight = kiloya göre, each = ürün ürün', initialMode, 'mode') : 'weight';
        if (mode === null) return;
        const amounts = [];
        for (const item of mode === 'each' ? records : [null]) {
          const input = item ? ask(label(item) + ' nakliyesi (₺):', String(freightOf(item)), 'ship_' + item.id) : ask('Toplam nakliye (₺):', String(current), 'ship');
          if (input === null) return;
          const amount = parseDecimal(input);
          if (!Number.isFinite(amount) || amount < 0) { showToast('Nakliye sıfır veya pozitif bir tutar olmalıdır.'); return; }
          amounts.push(Number(amount.toFixed(2)));
        }
        const packaging = [];
        for (const record of records) {
          const input = ask(label(record) + ' ambalajı (₺):', String(Number(record.pkgCost) || 0), 'pkg_' + record.id);
          if (input === null) return;
          const amount = parseDecimal(input);
          if (!Number.isFinite(amount) || amount < 0) { showToast('Ambalaj sıfır veya pozitif bir tutar olmalıdır.'); return; }
          packaging.push(Number(amount.toFixed(2)));
        }
        const goods = [];
        for (const record of records) {
          const old = Number(record.goodsCost) || 0;
          const input = ask(label(record) + ' toplam alış bedeli (₺):', String(old), 'goods_' + record.id);
          if (input === null) return;
          const amount = Number(parseDecimal(input).toFixed(2));
          if (amount !== old) {
            if (!Number.isFinite(amount) || amount <= 0) { showToast(label(record) + ': alış bedeli sıfırdan büyük olmalıdır.'); return; }
            // Fazla ödeme sessizce kaybolmasın: yeni bedel, ödenen ve mahsup edilen tutarın altına inemez.
            const explicit = Object.prototype.hasOwnProperty.call(record, 'supplierPaidAmount');
            const settled = explicit ? (Number(record.supplierPaidAmount) || 0) + getSupplierAdvanceApplied(record) : Number(record.paidAmount) || 0;
            const payable = explicit ? amount : amount + (Number(record.shipCost) || 0) + (Number(record.pkgCost) || 0);
            if (settled > payable + 0.005) {
              showToast(label(record) + ': bu alım için ' + fmtTRY(settled) + ' ödeme kayıtlı; yeni bedel bunun altında kalıyor. Önce “Düzenle” ile ödenen tutarı düzeltin, fazla ödediyseniz farkı avans olarak girin.');
              return;
            }
          }
          goods.push(amount);
        }
        const quantities = [];
        for (const record of records) {
          const old = Number(record.qty) || 0;
          const input = ask(label(record) + ' miktarı (' + procurementUnit(record) + '):', String(old), 'qty_' + record.id);
          if (input === null) return;
          const amount = parseDecimal(input), step = Number(productCatalogEntry(record.productId || record.product, { includeArchived: true })?.quantityStep) || 1;
          if (amount !== old && (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount / step - Math.round(amount / step)) > 0.000001)) {
            showToast(label(record) + ': miktar sıfırdan büyük ve ' + fmtNum(step, 3) + ' ' + procurementUnit(record) + ' adımına uygun olmalıdır.');
            return;
          }
          quantities.push(amount);
        }
        const dates = [];
        for (const record of oneDate ? [records[0]] : records) {
          const old = dateOf(record), input = ask((oneDate ? 'Tedarik tarihi' : label(record) + ' tedarik tarihi') + ' (YYYY-AA-GG):', old, oneDate ? 'date' : 'date_' + record.id);
          if (input === null) return;
          const date = String(input).trim(), parsed = new Date(date + 'T00:00:00Z');
          if (date !== old && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)) { showToast('Geçerli bir tedarik tarihi seçin.'); return; }
          if (date !== old && date > HasatLogic.toLocalDateKey(new Date())) { showToast('Tedarik tarihi bugünden ileri olamaz.'); return; }
          dates.push(date);
        }
        const handlingInput = ask('Toplam nakliye hamaliyesi (₺):', String(currentHandling), 'handling');
        if (handlingInput === null) return;
        const handling = Number(parseDecimal(handlingInput).toFixed(2));
        if (!Number.isFinite(handling) || handling < 0) { showToast('Nakliye hamaliyesi sıfır veya pozitif bir tutar olmalıdır.'); return; }
        const newDate = i => dates[oneDate ? 0 : i], dateChanged = records.some((record, i) => dateOf(record) !== newDate(i));
        const qtyChanged = records.some((record, i) => (Number(record.qty) || 0) !== quantities[i]);
        const weightsOf = () => records.map((record, i) => purchaseWeightKg(productCatalogEntry(record.productId || record.product, { includeArchived: true }), quantities[i], (Number(record.shipmentWeightKg) || 0) * quantities[i] / (Number(record.qty) || quantities[i])));
        let shares = amounts, handlingShares = [handling];
        if (several && !qtyChanged && handling === currentHandling) handlingShares = records.map(handlingOf);
        else if (several) {
          const weights = weightsOf();
          if (handling > 0 && weights.some(weight => !(weight > 0))) { showToast('Partideki bir ürünün ağırlığı bilinmiyor; hamaliye paylaştırılamadı.'); return; }
          handlingShares = HasatLogic.allocateByWeight(handling, weights);
        }
        // Yalnız alış bedeli veya ambalaj değiştiyse mevcut nakliye payları olduğu gibi kalır.
        if (several && mode !== 'each' && initialMode === 'weight' && !qtyChanged && amounts[0] === current) shares = records.map(freightOf);
        else if (mode !== 'each' && several) {
          const weights = weightsOf();
          if (amounts[0] > 0 && weights.some(weight => !(weight > 0))) { showToast('Partideki bir ürünün ağırlığı bilinmiyor; nakliyeyi ürün ürün girin.'); return; }
          shares = HasatLogic.allocateByWeight(amounts[0], weights);
        }
        const previousState = structuredClone(state), effect = { records: new Set(), cost: 0, early: new Set() };
        const debtOf = () => partyRecords(key).reduce((sum, record) => sum + getSupplierPayable(record), 0), oldDebt = debtOf();
        let costChanged = false;
        for (let i = 0; i < records.length; i++) {
          const costs = { qty: quantities[i], goodsCost: goods[i], shipCost: withFreight({}, shares[i], handlingShares[i]).shipCost, pkgCost: packaging[i] };
          let updated = Object.keys(costs).every(key => (Number(records[i][key]) || 0) === costs[key]) ? { ...records[i] } : repriceProcurementCosts(records[i], costs, effect);
          if (!updated) { state = previousState; return; }
          updated = withFreight(updated, shares[i], handlingShares[i]);
          costChanged = costChanged || handlingOf(records[i]) !== handlingShares[i] || Object.keys(costs).some(key => (Number(records[i][key]) || 0) !== costs[key]);
          if (dateOf(updated) !== newDate(i)) updated = redateProcurement(updated, newDate(i), effect);
          if (several) { if (mode === 'each') updated.shipmentFreightManual = true; else delete updated.shipmentFreightManual; }
          state.procurements[state.procurements.findIndex(record => record.id === updated.id)] = updated;
        }
        if (!saveState()) { state = previousState; renderAll(); renderProcurements(); return; }
        renderAll(); renderProcurements(); renderOrders(); renderConsignments(); renderWasteLog();
        const cost = Number(effect.cost.toFixed(2)), debt = Number((debtOf() - oldDebt).toFixed(2));
        showToast((dateChanged && !costChanged ? 'Tedarik tarihi düzeltildi; partiler tarihe göre yeniden sıralandı.' : qtyChanged ? 'Düzeltme kaydedildi; kalan stok ve birim maliyetler güncellendi.' : 'Tutarlar kaydedildi; birim maliyetler güncellendi.') + (effect.records.size ? ' ' + effect.records.size + ' satış/çıkış kaydı yeniden maliyetlendi' + (cost ? '; geçmiş net kâr ' + fmtTRY(Math.abs(cost)) + (cost > 0 ? ' azaldı.' : ' arttı.') : '.') : '') + (debt ? ' Üretici borcu ' + fmtTRY(Math.abs(debt)) + (debt > 0 ? ' arttı.' : ' azaldı.') : '') + (effect.early.size ? ' Dikkat: ' + effect.early.size + ' satış/çıkış kaydı yeni tedarik tarihinden önce görünüyor.' : ''));
        return true;
      });
    }
    document.getElementById('linkPartiesBtn').addEventListener('click', openPartyLinkDialog);
    document.getElementById('procTableBody').addEventListener('click', e => {
      e.target.closest?.('[popover]')?.hidePopover?.();
      if (e.target.dataset.partyToggle) {
        procPartyOpen[e.target.dataset.partyToggle] = e.target.getAttribute('aria-expanded') !== 'true';
        renderProcurements();
        document.querySelector('[data-party-toggle="' + CSS.escape(e.target.dataset.partyToggle) + '"]')?.focus();
        return;
      }
      if (e.target.dataset.traceProc) { showStockBatchDetail(e.target.dataset.traceProc, true); return; }
      if (e.target.dataset.batchInfo) { editBatchInfo(e.target.dataset.batchInfo); return; }
      if (e.target.dataset.detachProc) { detachFromParty(e.target.dataset.detachProc); return; }
      if (e.target.dataset.moveProc) { const record = (state.procurements || []).find(item => item.id === e.target.dataset.moveProc); if (record) openPartyMoveDialog(record.shipmentId, record.id); return; }
      if (e.target.dataset.mergeParty) { openPartyMoveDialog(e.target.dataset.mergeParty); return; }
      if (e.target.dataset.splitParty) { splitMergedParty(e.target.dataset.splitParty); return; }
      if (e.target.dataset.renameParty) { renameParty(e.target.dataset.renameParty); return; }
      if (e.target.dataset.editShipment) { editShipmentFreight(e.target.dataset.editShipment); return; }
      const editId = e.target.dataset.editProc;
      if (editId) {
        const p = (state.procurements || []).find(x => x.id === editId);
        if (!p) return;
        setProcEditMode(editId);
        showProcMode('single');
        document.getElementById('procProduct').value = p.product;
        document.getElementById('procQty').value = String(p.qty);
        document.getElementById('procGoodsCost').value = String(p.goodsCost);
        document.getElementById('procUnitGoodsCost').value = p.qty > 0 ? (Number(p.goodsCost) / Number(p.qty)).toFixed(2) : '0';
        document.getElementById('procShipCost').value = String(freightOf(p));
        document.getElementById('procPkgCost').value = String(p.pkgCost || 0);
        document.getElementById('procSupplier').value = p.supplier || '';
        document.getElementById('procPaid').value = Object.prototype.hasOwnProperty.call(p, 'supplierPaidAmount') ? String(p.supplierPaidAmount) : '';
        document.getElementById('procAdvance').value = String(getSupplierExtra(p) || Number(p.supplierAdvanceAmount) || 0);
        document.getElementById('procExtraChoice').value = getSupplierExtra(p) > 0 ? p.supplierExtraStatus : 'advance';
        document.getElementById('procAdvanceNote').value = p.supplierExtraNote || p.supplierAdvanceNote || '';
        document.getElementById('procDueDate').value = p.dueDate || '';
        document.getElementById('procDate').value = p.procurementDate || '';
        document.getElementById('procBatchName').value = p.batchName || '';
        syncProcProductUI();
        updateProcAdvancePreview();
        document.getElementById('procForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
        showToast('Tedarik kaydı düzenleme için forma yüklendi.');
        return;
      }
      const id = e.target.dataset.delProc;
      if (!id) return;
      const target = (state.procurements || []).find(p => p.id === id);
      if (!target) return;
      if (getSupplierAdvanceUsed(target) > 0.005 || getSupplierAdvance(target) > 0.005) { showToast('Bu tedarik kaydında kullanılmamış veya sonraki alımlara mahsup edilmiş avans bulunuyor. Finansal alacak kaybolmaması için kaynak kayıt silinemez.'); return; }
      if (!confirm((target.batchCode ? target.batchCode + ' · ' : '') + target.product + ' tedarik kaydı silinsin mi? Partinin kalan stoğu da kaldırılır.')) return;
      const previousState = structuredClone(state);
      const shared = hasSharedFreight(target), freightTotal = shipmentFreightTotal(target.shipmentId);
      if (!applyProcurementStockChange(target, null)) return;
      state.procurements = (state.procurements || []).filter(p => p.id !== id);
      const siblings = shared ? shipmentRecords(target.shipmentId) : [];
      // Kalan ürünlerin hepsinden satış yapıldıysa silinen pay kimseye yüklenemez; silme yine de yapılır.
      const rebalanced = siblings.length > 0 && freightTotal.freight + freightTotal.handling > 0 && rebalanceShipmentFreight(freightTotal, siblings);
      if (!saveState()) {
        state = previousState;
        renderAll(); renderProcurements(); renderOrders();
        return;
      }
      renderAll();
      renderProcurements();
      renderOrders();
      showToast(rebalanced ? 'Tedarik kaydı silindi; ortak nakliye partide kalan ürünlere yeniden paylaştırıldı.'
        : siblings.length && Number(target.shipCost) > 0 ? 'Tedarik kaydı silindi. Kalan ürünlerden satış yapıldığı için ' + fmtTRY(target.shipCost) + ' nakliye ve hamaliye payı dağıtılamadı.'
        : 'Tedarik kaydı silindi; yalnızca partinin kalan stoğu kaldırıldı.');
    });
    // Tedarik formu: parti alımı, tek ürün, avans ve stoğa işleme.

    function syncProcFromUnit() {
      const qty = Math.max(0.5, parseFloat(document.getElementById('procQty').value) || 0);
      const unit = Math.max(0, parseFloat(document.getElementById('procUnitGoodsCost').value) || 0);
      document.getElementById('procGoodsCost').value = (unit * qty).toFixed(2);
    }
    function syncProcFromTotal() {
      const qty = Math.max(0.5, parseFloat(document.getElementById('procQty').value) || 0);
      const total = Math.max(0, parseFloat(document.getElementById('procGoodsCost').value) || 0);
      document.getElementById('procUnitGoodsCost').value = (total / qty).toFixed(2);
    }
    // Miktar değişince son yazılan alan esas alınır: bedel yazıldıysa birim fiyat, birim fiyat yazıldıysa bedel yenilenir.
    let procTotalTyped = false;
    document.getElementById('procUnitGoodsCost').addEventListener('input', () => { procTotalTyped = false; syncProcFromUnit(); });
    document.getElementById('procGoodsCost').addEventListener('input', () => { procTotalTyped = true; syncProcFromTotal(); });
    document.getElementById('procQty').addEventListener('input', () => procTotalTyped ? syncProcFromTotal() : syncProcFromUnit());

    function procurementTotal(record) {
      return (Number(record.goodsCost) || 0) + (Number(record.shipCost) || 0) + (Number(record.pkgCost) || 0);
    }

    // Supplier advances reduce a later payable only; they never reduce FIFO stock cost.
    function supplierNameKey(value) { return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR'); }
    function getSupplierAdvanceApplied(record) { return (Array.isArray(record && record.supplierAdvanceApplications) ? record.supplierAdvanceApplications : []).reduce((sum, app) => sum + Math.max(0, Number(app && app.amount) || 0), 0); }
    function getSupplierAdvanceUsed(record) {
      const sourceId = String(record && record.id || ''); if (!sourceId) return 0;
      return (state.procurements || []).reduce((sum, target) => sum + (Array.isArray(target && target.supplierAdvanceApplications) ? target.supplierAdvanceApplications : []).reduce((part, app) => part + (String(app && app.sourceProcurementId || '') === sourceId ? Math.max(0, Number(app.amount) || 0) : 0), 0), 0);
    }
    function getSupplierAdvance(record) { return Math.max(0, Number(((Number(record && record.supplierAdvanceAmount) || 0) - getSupplierAdvanceUsed(record)).toFixed(2))); }
    function getSupplierPayable(record) { if (!record || !Object.prototype.hasOwnProperty.call(record, 'supplierPaidAmount')) return 0; return Math.max(0, Number(((Number(record.goodsCost) || 0) - (Number(record.supplierPaidAmount) || 0) - getSupplierAdvanceApplied(record)).toFixed(2))); }
    // Avans olmayan fazla ödeme: borca, sonraki alımlara, maliyete ve kâra karışmaz; kararı kullanıcı verir.
    function getSupplierExtra(record) { return Math.max(0, Number(record && record.supplierExtraAmount) || 0); }
    function supplierExtraText(record) { return 'Ek ödeme ' + fmtTRY(getSupplierExtra(record)) + ' · ' + (record.supplierExtraStatus === 'Geri istenmeyecek' ? 'geri istenmeyecek' : 'karar bekliyor'); }
    function getLegacyUnallocatedBalance(record) { if (!record || Object.prototype.hasOwnProperty.call(record, 'supplierPaidAmount')) return 0; return Math.max(0, procurementTotal(record) - (Number(record.paidAmount) || 0)); }
    function getAvailableSupplierAdvance(supplier, excludeProcurementId = null) {
      const key = supplierNameKey(supplier); if (!key) return 0;
      return Number((state.procurements || []).reduce((sum, source) => { if (!source || String(source.id || '') === String(excludeProcurementId || '') || source.supplierAdvanceConfirmed !== true) return sum; return supplierNameKey(source.supplierAdvanceRecipient || source.supplier) === key ? sum + getSupplierAdvance(source) : sum; }, 0).toFixed(2));
    }
    function buildSupplierAdvanceApplications(supplier, maximumAmount, excludeProcurementId = null) {
      let remaining = Math.max(0, Number(maximumAmount) || 0); const key = supplierNameKey(supplier); if (!key || remaining <= 0) return [];
      const sources = (state.procurements || []).filter(source => source && String(source.id || '') !== String(excludeProcurementId || '') && source.supplierAdvanceConfirmed === true && supplierNameKey(source.supplierAdvanceRecipient || source.supplier) === key).slice().sort((a,b) => String(a.procurementDate || a.date || '').localeCompare(String(b.procurementDate || b.date || '')) || String(a.id || '').localeCompare(String(b.id || '')));
      const applications = [];
      for (const source of sources) { if (remaining <= .005) break; const available = getSupplierAdvance(source); if (available <= .005) continue; const amount = Number(Math.min(available,remaining).toFixed(2)); if (amount <= 0) continue; applications.push({sourceProcurementId:String(source.id),sourceBatchCode:source.batchCode||'',supplier:String(supplier||'').trim(),amount,appliedAt:new Date().toISOString()}); remaining = Number((remaining-amount).toFixed(2)); }
      return applications;
    }
    function productProcurementBatchCode(product, productId, date) {
      const definition = productCatalogEntry(productId || product, { includeArchived: true });
      if (!definition || definition.legacy) return HasatLogic.getProcurementBatchCode(state.procurements, product, date);
      const prefix = definition.batchPrefix || 'PRD';
      const rows = (state.procurements || []).filter(item =>
        item && (item.productId === definition.id ||
          (!item.productId && productCatalogEntry(item.product, { includeArchived: true })?.id === definition.id)));
      const max = rows.reduce((value, item) => {
        const code = String(item.batchCode || '');
        const digits = code.startsWith(prefix) ? Number(code.slice(prefix.length)) : 0;
        return Number.isFinite(digits) ? Math.max(value, digits) : value;
      }, 0);
      return prefix + String(max + 1).padStart(2, '0');
    }

    function applyProcurementStockChange(oldRecord, newRecord) {
      // Each procurement creates exactly one immutable FIFO batch. Procurement
      // quantities and costs are converted to the product's stock unit once.
      if (!oldRecord && newRecord) {
        const batchId = 'stock_' + newRecord.id;
        if ((state.stock || []).some(item => item.id === batchId)) {
          showToast('Bu tedarik kaydının stok parti kimliği zaten mevcut. Olası çift kayıt nedeniyle işlem durduruldu.');
          return false;
        }
        const definition = productCatalogEntry(newRecord.productId || newRecord.product, { includeArchived: true });
        if (!definition) { showToast('Tedarik ürününün katalog tanımı bulunamadı.'); return false; }
        const qty = Math.max(0, Number(newRecord.qty) || 0);
        if (qty <= 0) { showToast('Tedarik miktarı sıfırdan büyük olmalıdır.'); return false; }
        const factor = Number(definition.purchaseToStockFactor) || 1;
        const stockQty = HasatProductCatalog.toStockQuantity(definition, qty, 'purchase');
        if (stockQty <= 0) { showToast('Tedarik miktarı stok birimine çevrilemedi.'); return false; }
        newRecord.productId = definition.id;
        newRecord.purchaseUnitSnapshot = definition.purchaseUnit;
        newRecord.purchaseToStockFactorSnapshot = factor;
        newRecord.stockUnitSnapshot = definition.stockUnit;
        newRecord.stockQtyAdded = stockQty;
        newRecord.procurementDate = newRecord.procurementDate || HasatLogic.toLocalDateKey(new Date());
        newRecord.batchCode = newRecord.batchCode || productProcurementBatchCode(newRecord.product, definition.id, newRecord.procurementDate);
        newRecord.batchName = String(newRecord.batchName || '').trim() || (newRecord.supplier || 'Üretici') + ' · ' + newRecord.procurementDate;
        state.stock.push({
          id: batchId,
          productId: definition.id,
          name: newRecord.batchCode + ' · ' + newRecord.batchName,
          category: newRecord.product,
          unit: definition.stockUnit,
          qty: stockQty,
          cost: Number((procurementTotal(newRecord) / stockQty).toFixed(4)),
          procurementId: newRecord.id,
          batchCode: newRecord.batchCode,
          batchName: newRecord.batchName,
          supplier: newRecord.supplier || 'Üretici',
          procurementDate: newRecord.procurementDate,
          createdAt: newRecord.procurementDate
        });
        newRecord.stockBatchId = batchId;
        return true;
      }

      if (oldRecord && !newRecord) {
        const batch = findProcurementStockBatch(oldRecord);
        if (!batch || (batch.procurementId && batch.procurementId !== oldRecord.id)) {
          showToast('Bu tedarik kaydının stok partisi kimliği doğrulanamadı. Stok güvenliği için silme engellendi; mevcut kayıt korundu.');
          return false;
        }
        const addedQty = Math.max(0, Number(oldRecord.stockQtyAdded) || Number(oldRecord.qty) || 0);
        const remainingQty = Math.max(0, Number(batch.qty) || 0);
        const consumedQty = Math.max(0, addedQty - remainingQty);
        if (consumedQty > 0.000001) {
          showToast('Bu tedarik partisinden ' + fmtNum(consumedQty) + ' stok birimi tüketilmiş. Geçmiş satışların stok izi korunacağı için tedarik kaydı silinemez.');
          return false;
        }
        state.stock = state.stock.filter(item => item.id !== batch.id);
        return true;
      }

      if (oldRecord && newRecord) {
        const batch = findProcurementStockBatch(oldRecord);
        const oldDefinition = productCatalogEntry(oldRecord.productId || oldRecord.product, { includeArchived: true });
        const newDefinition = productCatalogEntry(newRecord.productId || newRecord.product, { includeArchived: true });
        if (!oldDefinition || !newDefinition || oldDefinition.id !== newDefinition.id) {
          showToast('Mevcut tedarik kaydının ürün kimliği değiştirilemez. Başka ürün için yeni tedarik kaydı açın.');
          return false;
        }
        if (!batch) {
          const materialChanged = Number(oldRecord.qty) !== Number(newRecord.qty) ||
            Number(oldRecord.goodsCost) !== Number(newRecord.goodsCost) ||
            Number(oldRecord.shipCost || 0) !== Number(newRecord.shipCost || 0) ||
            Number(oldRecord.pkgCost || 0) !== Number(newRecord.pkgCost || 0);
          if (materialChanged) {
            showToast('Bu eski tedarik kaydının stok partisi kesin olarak belirlenemiyor. Miktar veya maliyet değişikliği engellendi; stok ve kayıt korunuyor.');
            return false;
          }
          return true;
        }
        if (batch.procurementId && batch.procurementId !== oldRecord.id) {
          showToast('Tedarik kaydı ile stok partisi farklı kimliklere bağlı. Değişiklik güvenlik nedeniyle engellendi.');
          return false;
        }
        const oldFactor = Number(oldRecord.purchaseToStockFactorSnapshot) ||
          Number(oldDefinition.purchaseToStockFactor) || 1;
        const newFactor = Number(newDefinition.purchaseToStockFactor) || 1;
        const addedQty = Math.max(0, Number(oldRecord.stockQtyAdded) ||
          HasatProductCatalog.toStockQuantity(oldDefinition, Number(oldRecord.qty) || 0, 'purchase'));
        const remainingQty = Math.max(0, Number(batch.qty) || 0);
        if (remainingQty > addedQty + 0.001) {
          showToast('Stok partisi kalan miktarı başlangıç miktarını aşıyor. Önce stok mutabakatı yapılmalı; tedarik düzenlemesi durduruldu.');
          return false;
        }
        const alreadyConsumed = Math.max(0, addedQty - remainingQty);
        const materialBasisChanged =
          Number(oldRecord.qty) !== Number(newRecord.qty) ||
          Number(oldRecord.goodsCost) !== Number(newRecord.goodsCost) ||
          Number(oldRecord.shipCost || 0) !== Number(newRecord.shipCost || 0) ||
          Number(oldRecord.pkgCost || 0) !== Number(newRecord.pkgCost || 0) ||
          Math.abs(oldFactor - newFactor) > 0.0000001 ||
          String(oldRecord.purchaseUnitSnapshot || oldDefinition.purchaseUnit) !== String(newDefinition.purchaseUnit) ||
          String(oldRecord.procurementDate || '') !== String(newRecord.procurementDate || '');
        if (alreadyConsumed > 0.000001 && materialBasisChanged) {
          showToast('Bu tedarik partisinden satış veya çıkış yapılmış. Geçmiş satış maliyetlerini değiştirmemek için miktar, maliyet, birim dönüşümü ve tedarik tarihi kilitlendi; yalnızca açıklama ve ödeme bilgileri düzenlenebilir. Miktar, tarih, alış bedeli, nakliye ve ambalajı, partinin satırındaki “Partiyi düzelt” düğmesinden düzeltebilirsiniz.');
          return false;
        }
        const purchaseQty = Math.max(0, Number(newRecord.qty) || 0);
        const revisedStockQty = HasatProductCatalog.toStockQuantity(newDefinition, purchaseQty, 'purchase');
        if (revisedStockQty <= 0 || revisedStockQty + 0.000001 < alreadyConsumed) {
          showToast('Yeni tedarik miktarı, bu partiden daha önce tüketilmiş stok miktarından düşük olamaz.');
          return false;
        }
        batch.qty = Number((revisedStockQty - alreadyConsumed).toFixed(3));
        batch.cost = Number((procurementTotal(newRecord) / revisedStockQty).toFixed(4));
        // A renamed product keeps the original batch label; the immutable ID
        // carries the association to the current catalog entry.
        batch.productId = newDefinition.id;
        batch.unit = newDefinition.stockUnit;
        newRecord.productId = newDefinition.id;
        newRecord.purchaseUnitSnapshot = newDefinition.purchaseUnit;
        newRecord.purchaseToStockFactorSnapshot = newFactor;
        newRecord.stockUnitSnapshot = newDefinition.stockUnit;
        newRecord.procurementDate = newRecord.procurementDate || oldRecord.procurementDate || '';
        newRecord.batchCode = oldRecord.batchCode || productProcurementBatchCode(newRecord.product, newDefinition.id, newRecord.procurementDate);
        newRecord.batchName = String(newRecord.batchName || oldRecord.batchName || '').trim() ||
          (newRecord.supplier || 'Üretici') + (newRecord.procurementDate ? ' · ' + newRecord.procurementDate : '');
        batch.name = oldRecord.product === newRecord.product
          ? newRecord.batchCode + ' · ' + newRecord.batchName
          : batch.name;
        batch.batchCode = newRecord.batchCode;
        batch.batchName = newRecord.batchName;
        batch.supplier = newRecord.supplier || 'Üretici';
        batch.procurementDate = newRecord.procurementDate;
        batch.createdAt = newRecord.procurementDate;
        newRecord.stockBatchId = batch.id;
        newRecord.stockQtyAdded = revisedStockQty;
        return true;
      }
      return false;
    }
    if (document.getElementById('procDate') && !document.getElementById('procDate').value) {
      document.getElementById('procDate').value = HasatLogic.toLocalDateKey(new Date());
    }

    function createProcurementRecordId() {
      const base = 'p_' + Date.now();
      const used = new Set((state.procurements || []).map(record => String(record && record.id || '')));
      let candidate = base, suffix = 0;
      while (used.has(candidate) || (state.stock || []).some(batch => String(batch && batch.procurementId || '') === candidate || String(batch && batch.id || '') === 'stock_' + candidate)) {
        suffix += 1;
        candidate = base + '_' + suffix;
      }
      return candidate;
    }
    function updateProcAdvancePreview() {
      const supplier = (document.getElementById('procSupplier')?.value || '').trim() || 'Üretici';
      const goodsCost = Math.max(0, Number(document.getElementById('procGoodsCost')?.value) || 0);
      const supplierPaid = Math.max(0, Number(document.getElementById('procPaid')?.value) || 0);
      const current = editingProcId ? (state.procurements || []).find(item => item.id === editingProcId) : null;
      const available = getAvailableSupplierAdvance(supplier, editingProcId);
      const applied = current ? getSupplierAdvanceApplied(current) : Math.min(available, Math.max(0, goodsCost - supplierPaid));
      const remaining = current ? available : Math.max(0, available - applied);
      const a = document.getElementById('procAdvanceAvailablePreview'), b = document.getElementById('procAdvanceAppliedPreview'), c = document.getElementById('procAdvanceRemainingPreview'), noteEl = document.getElementById('procAdvancePreviewNote');
      if (a) a.textContent = fmtTRY(available); if (b) b.textContent = fmtTRY(applied); if (c) c.textContent = fmtTRY(remaining);
      if (noteEl) noteEl.textContent = current ? 'Bu kayıtta daha önce mahsup edilen avans korunur; düzenleme sırasında ikinci kez mahsup yapılmaz.' : 'Aynı tedarikçideki teyitli eski avans, üreticiye nakit ödemeden sonra kalan ham ürün bedeline otomatik mahsup edilir. Nakliye, ambalaj ve stok maliyeti değişmez.';
    }
    function syncProcProductUI() {
      const select = document.getElementById('procProduct');
      const product = productCatalogEntry(select && select.value, { includeArchived: true });
      if (!product) return;
      const qty = document.getElementById('procQty');
      const label = document.getElementById('procQtyLabel');
      if (label) label.textContent = 'Miktar (' + product.purchaseUnit + ')';
      if (qty) {
        qty.step = String(product.quantityStep);
        qty.min = String(product.quantityStep);
        if (!Number(qty.value) || Number(qty.value) < product.quantityStep) qty.value = String(product.quantityStep);
      }
      const unitCostLabel = document.getElementById('procUnitGoodsCost')?.previousElementSibling;
      if (unitCostLabel) unitCostLabel.textContent = 'Birim Temin (₺/' + product.purchaseUnit + ')';
      const unitCost = document.getElementById('procUnitGoodsCost');
      if (unitCost && qty && document.activeElement !== unitCost) {
        unitCost.value = (Number(document.getElementById('procGoodsCost').value) / Math.max(0.000001, Number(qty.value) || 1)).toFixed(2);
      }
    }
    document.getElementById('procProduct')?.addEventListener('change', syncProcProductUI);
    ['procSupplier','procGoodsCost','procPaid','procQty','procUnitGoodsCost'].forEach(id => { document.getElementById(id)?.addEventListener('input', updateProcAdvancePreview); document.getElementById(id)?.addEventListener('change', updateProcAdvancePreview); });
    syncProcProductUI();
    updateProcAdvancePreview();
    function setProcEditMode(procId) {
      editingProcId = procId || null;
      procTotalTyped = false;
      const save = document.getElementById('saveProcBtn');
      if (save) save.textContent = editingProcId ? 'Alımı Güncelle' : 'Alımı Kaydet';
      document.getElementById('cancelProcEditBtn')?.classList.toggle('hidden', !editingProcId);
      const shared = hasSharedFreight((state.procurements || []).find(record => record.id === editingProcId));
      document.getElementById('procShipCost').readOnly = shared;
      document.getElementById('procShipNote').classList.toggle('hidden', !shared);
    }
    function resetProcForm() {
      procTotalTyped = false;
      document.getElementById('procForm').reset();
      document.getElementById('procDate').value = HasatLogic.toLocalDateKey(new Date());
      document.getElementById('procBatchName').value = '';
      document.getElementById('procQty').value = String(productCatalogEntry(document.getElementById('procProduct').value)?.quantityStep || 1);
      syncProcProductUI();
      document.getElementById('procUnitGoodsCost').value = '300';
      document.getElementById('procGoodsCost').value = '300.00';
      document.getElementById('procAdvance').value = '0';
      document.getElementById('procExtraChoice').value = 'advance';
      document.getElementById('procAdvanceNote').value = '';
      updateProcAdvancePreview();
    }
    /* Parti alımı: birden çok ürün tek nakliyeyle gelir. Her ürün kendi tedarik kaydını ve FIFO stok
       partisini alır; ortak nakliye ağırlığa göre paylaştırılıp kaydın shipCost alanına yazılır. */
    function showProcMode(mode) {
      const shipment = mode === 'shipment';
      document.getElementById('shipmentForm').classList.toggle('hidden', !shipment);
      document.getElementById('procForm').classList.toggle('hidden', shipment);
      document.getElementById('showShipmentBtn').setAttribute('aria-pressed', String(shipment));
      document.getElementById('showSingleProcBtn').setAttribute('aria-pressed', String(!shipment));
    }
    // Ağırlık alış ya da stok biriminden bulunur; adetle alınan ürünlerde kullanıcı kg yazar.
    function purchaseWeightKg(definition, qty, manualKg) {
      if (!definition || !(qty > 0)) return 0;
      const isMass = unit => unit === 'kg' || unit === 'g';
      if (isMass(definition.purchaseUnit)) return HasatProductCatalog.convertQuantityUnit(qty, definition.purchaseUnit, 'kg');
      if (isMass(definition.stockUnit)) return HasatProductCatalog.convertQuantityUnit(HasatProductCatalog.toStockQuantity(definition, qty, 'purchase'), definition.stockUnit, 'kg');
      return Math.max(0, Number(manualKg) || 0);
    }
    function needsManualWeight(definition) {
      return !!definition && ![definition.purchaseUnit, definition.stockUnit].some(unit => unit === 'kg' || unit === 'g');
    }
    function newShipmentLine(product, supplier = '') {
      return { product, qty: '', unitPrice: '', goodsCost: '', pkgCost: '', supplier, paid: '', weightKg: '' };
    }
    // Son partide alınan ürünler; form ilkiyle başlar, "Ürün ekle" sıradakini getirir.
    function usualShipmentProducts() {
      const active = activeProductDefinitions();
      const last = (state.procurements || []).find(record => record.shipmentId);
      const ids = last ? (state.procurements || []).filter(record => record.shipmentId === last.shipmentId).map(record => record.productId).reverse() : ['prd_oil', 'prd_fig_duble', 'prd_walnut'];
      return [...new Set([...[...new Set(ids)].map(id => active.find(product => product.id === id)).filter(Boolean), ...active])];
    }
    function defaultShipmentLines() {
      return usualShipmentProducts().slice(0, 1).map(product => newShipmentLine(product.name));
    }
    function shipmentLineIsEmpty(line) {
      return ['qty', 'goodsCost', 'unitPrice', 'pkgCost', 'paid', 'weightKg'].every(key => String(line[key]).trim() === '');
    }
    function calculateShipment() {
      const lines = shipmentDraft.filter(line => !shipmentLineIsEmpty(line)).map(line => {
        const definition = productCatalogEntry(line.product), qty = Number(line.qty) || 0;
        return { line, definition, qty, goodsCost: Number(line.goodsCost) || 0, pkgCost: Number(line.pkgCost) || 0, weightKg: purchaseWeightKg(definition, qty, line.weightKg) };
      });
      const split = id => HasatLogic.allocateByWeight(Number(document.getElementById(id).value) || 0, lines.map(item => item.weightKg));
      const freight = split('shipmentShipCost'), handling = split('shipmentHandlingCost');
      return lines.map((item, i) => {
        const shares = withFreight({}, freight[i], handling[i]);
        const total = Number((item.goodsCost + item.pkgCost + shares.shipCost).toFixed(2));
        const stockQty = item.definition && item.qty > 0 ? HasatProductCatalog.toStockQuantity(item.definition, item.qty, 'purchase') : 0;
        return { ...item, ...shares, total, stockQty, unitCost: stockQty > 0 ? total / stockQty : 0 };
      });
    }
    function unitCostText(definition, unitCost) {
      const perStock = fmtTRY(unitCost) + ' / ' + definition.stockUnit;
      return definition.saleUnit === definition.stockUnit ? [perStock] : [perStock, fmtTRY(unitCost * (Number(definition.saleToStockFactor) || 1)) + ' / ' + definition.saleUnit];
    }
    function renderShipmentPreview() {
      const items = calculateShipment();
      const sum = key => items.reduce((total, item) => total + item[key], 0);
      const cell = value => '<td class="text-right whitespace-nowrap">' + value + '</td>';
      document.getElementById('shipmentPreview').innerHTML = items.length ? items.map(item =>
        '<tr><td class="font-medium">' + escapeHtml(item.line.product) + '</td>' + cell(fmtNum(item.weightKg, 3) + ' kg') + cell(fmtTRY(item.goodsCost)) + cell(fmtTRY(item.pkgCost)) + cell(fmtTRY(item.shipCost)) + cell(fmtTRY(item.total)) +
        cell(item.stockQty > 0 ? unitCostText(item.definition, item.unitCost).map((text, i) => '<div class="' + (i ? 'text-xs text-[#60675e]' : 'font-semibold') + '">' + escapeHtml(text) + '</div>').join('') : '—') + '</tr>'
      ).join('') + '<tr class="font-semibold"><td>Toplam</td>' + cell(fmtNum(sum('weightKg'), 3) + ' kg') + cell(fmtTRY(sum('goodsCost'))) + cell(fmtTRY(sum('pkgCost'))) + cell(fmtTRY(sum('shipCost'))) + cell(fmtTRY(sum('total'))) + cell('—') + '</tr>'
        : '<tr><td colspan="7" class="text-xs text-[#60675e]">Miktar ve bedelleri yazdıkça birim maliyetler burada hesaplanır.</td></tr>';
    }
    function renderShipmentForm() {
      // Ürün yeniden adlandırılmış ya da arşivlenmiş olabilir; taslak güncel katalogla eşlenir.
      shipmentDraft = shipmentDraft.filter(line => { const definition = productCatalogEntry(line.product); if (definition && definition.active) line.product = definition.name; return !!definition && definition.active; });
      const names = [...new Set((state.procurements || []).map(record => String(record.supplier || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
      document.getElementById('supplierNames').innerHTML = names.map(name => '<option value="' + escapeHtml(name) + '"></option>').join('');
      document.getElementById('shipmentLines').innerHTML = shipmentDraft.map((line, i) => {
        const definition = productCatalogEntry(line.product), unit = definition ? definition.purchaseUnit : 'kg';
        const attrs = key => 'data-ship-line="' + i + '" data-ship-field="' + key + '" value="' + escapeHtml(line[key]) + '" class="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white"';
        const field = (key, label) => '<label class="text-xs text-[#60675e]">' + escapeHtml(label) + '<input type="number" inputmode="decimal" min="0" step="any" ' + attrs(key) + ' /></label>';
        return '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl border bg-white p-4">' +
          '<label class="text-xs text-[#60675e]">Ürün<select data-ship-line="' + i + '" data-ship-field="product" class="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white">' + productOptionsMarkup(line.product, false, 'purchaseUnit') + '</select></label>' +
          field('qty', 'Miktar (' + unit + ')') + field('unitPrice', 'Alış fiyatı (₺/' + unit + ')') + field('goodsCost', 'Ürün bedeli (₺)') +
          field('pkgCost', 'Nakliye ambalajı (₺)') + (needsManualWeight(definition) ? field('weightKg', 'Toplam ağırlık (kg)') : '') +
          '<label class="text-xs text-[#60675e]">Üretici<input type="text" maxlength="80" list="supplierNames" ' + attrs('supplier') + ' /></label>' + field('paid', 'Üreticiye ödenen (₺)') +
          '<div class="flex items-end justify-end"><button type="button" data-ship-remove="' + i + '" class="px-3 py-2 text-xs text-red-700" aria-label="' + escapeHtml(line.product + ' satırını kaldır') + '">Kaldır</button></div></div>';
      }).join('');
      renderShipmentPreview();
    }
    function resetShipmentForm() {
      ['shipmentName', 'shipmentShipCost', 'shipmentHandlingCost', 'shipmentDueDate'].forEach(id => { document.getElementById(id).value = ''; });
      document.getElementById('shipmentDate').value = HasatLogic.toLocalDateKey(new Date());
      shipmentDraft = defaultShipmentLines();
      renderShipmentForm();
    }
    function shipmentRecords(shipmentId) {
      return shipmentId ? (state.procurements || []).filter(record => record.shipmentId === shipmentId) : [];
    }
    function setShipmentField(target) {
      const line = shipmentDraft[Number(target.dataset.shipLine)], key = target.dataset.shipField;
      if (!line || !key) return;
      line[key] = target.value;
      if (key === 'product') { renderShipmentForm(); return; }
      // Alış fiyatı ile ürün bedeli birbirini tamamlar: son yazılan esas alınır.
      if (key === 'unitPrice' || key === 'goodsCost') line.by = key;
      const qty = Number(line.qty), paired = { unitPrice: 'goodsCost', goodsCost: 'unitPrice', qty: line.by === 'goodsCost' ? 'unitPrice' : 'goodsCost' }[key];
      if (paired && qty > 0) {
        const source = paired === 'goodsCost' ? line.unitPrice : line.goodsCost;
        line[paired] = source === '' ? '' : (paired === 'goodsCost' ? Number(source) * qty : Number(source) / qty).toFixed(2);
        const other = document.querySelector('[data-ship-line="' + target.dataset.shipLine + '"][data-ship-field="' + paired + '"]');
        if (other) other.value = line[paired];
      }
      renderShipmentPreview();
    }
    document.getElementById('shipmentLines').addEventListener('input', event => setShipmentField(event.target));
    document.getElementById('shipmentLines').addEventListener('click', event => {
      const index = event.target.dataset.shipRemove;
      if (index === undefined) return;
      shipmentDraft.splice(Number(index), 1);
      renderShipmentForm();
    });
    ['shipmentShipCost', 'shipmentHandlingCost'].forEach(id => document.getElementById(id).addEventListener('input', renderShipmentPreview));
    document.getElementById('addShipmentLine').addEventListener('click', () => {
      const used = shipmentDraft.map(line => line.product), active = usualShipmentProducts();
      const next = active.find(product => !used.includes(product.name)) || active[0];
      if (!next) { showToast('Önce Ürün Yönetimi bölümünden etkin bir ürün tanımlayın.'); return; }
      shipmentDraft.push(newShipmentLine(next.name, shipmentDraft.length ? shipmentDraft[shipmentDraft.length - 1].supplier : ''));
      renderShipmentForm();
    });
    document.getElementById('showShipmentBtn').addEventListener('click', () => {
      if (editingProcId) { setProcEditMode(null); resetProcForm(); }
      showProcMode('shipment');
    });
    document.getElementById('showSingleProcBtn').addEventListener('click', () => showProcMode('single'));
    document.getElementById('shipmentForm').addEventListener('submit', event => {
      event.preventDefault();
      const shipRaw = String(document.getElementById('shipmentShipCost').value).trim(), shipTotal = shipRaw ? Number(shipRaw) : 0;
      const handlingRaw = String(document.getElementById('shipmentHandlingCost').value).trim(), handlingTotal = handlingRaw ? Number(handlingRaw) : 0;
      const items = calculateShipment();
      if (!items.length) { showToast('En az bir ürünün miktarını ve bedelini girin.'); return; }
      if (!Number.isFinite(shipTotal) || shipTotal < 0) { showToast('Toplam nakliye sıfır veya pozitif bir tutar olmalıdır.'); return; }
      if (!Number.isFinite(handlingTotal) || handlingTotal < 0) { showToast('Nakliye hamaliyesi sıfır veya pozitif bir tutar olmalıdır.'); return; }
      for (const item of items) {
        const name = item.line.product, step = item.definition ? Number(item.definition.quantityStep) || 1 : 1;
        if (!item.definition || !item.definition.active) { showToast(name + ': etkin bir ürün seçin.'); return; }
        if (!(item.qty > 0) || Math.abs(item.qty / step - Math.round(item.qty / step)) > 0.000001) { showToast(name + ': miktar ' + fmtNum(step, 3) + ' ' + item.definition.purchaseUnit + ' adımlarına uygun ve sıfırdan büyük olmalıdır.'); return; }
        if (String(item.line.goodsCost).trim() === '') { showToast(name + ': ürün bedelini veya alış fiyatını girin.'); return; }
        if (['goodsCost', 'pkgCost', 'paid'].some(key => { const value = Number(item.line[key]); return !Number.isFinite(value) || value < 0; })) { showToast(name + ': tutarlar sıfır veya pozitif olmalıdır.'); return; }
        if (Number(item.line.paid) > item.goodsCost + 0.005) { showToast(name + ': üreticiye ödenen, ürün bedelini aşamaz. Fazla ödeme (avans) için “Tek ürün” formunu kullanın.'); return; }
        if (shipTotal + handlingTotal > 0 && !(item.weightKg > 0)) { showToast(name + ': nakliye ve hamaliyenin paylaştırılması için toplam ağırlığı kg olarak girin.'); return; }
      }
      const previousState = structuredClone(state);
      const procurementDate = document.getElementById('shipmentDate').value || HasatLogic.toLocalDateKey(new Date());
      const shipmentName = document.getElementById('shipmentName').value.trim();
      const shipmentId = 'ship_' + createProcurementRecordId();
      state.procurements = Array.isArray(state.procurements) ? state.procurements : [];
      for (const item of items) {
        const supplier = item.line.supplier.trim() || 'Üretici', supplierPaidAmount = Number(item.line.paid) || 0;
        // Her kayıt sıradakinden önce eklenir; böylece eski avans iki ürüne birden mahsup edilmez.
        const applications = buildSupplierAdvanceApplications(supplier, Math.max(0, item.goodsCost - supplierPaidAmount));
        const record = {
          id: createProcurementRecordId(), supplier, product: item.definition.name, productId: item.definition.id,
          qty: item.qty, goodsCost: item.goodsCost, shipCost: item.shipCost, pkgCost: item.pkgCost,
          dueDate: document.getElementById('shipmentDueDate').value || '', procurementDate, batchName: shipmentName,
          shipmentId, shipmentName, supplierPaidAmount,
          supplierAdvanceAmount: 0, supplierAdvanceRecipient: '', supplierAdvanceNote: '', supplierAdvanceConfirmed: false,
          supplierAdvanceApplications: applications,
          supplierAdvanceAppliedAmount: Number(applications.reduce((sum, app) => sum + Math.max(0, Number(app && app.amount) || 0), 0).toFixed(2))
        };
        if (item.handlingCost > 0) record.handlingCost = item.handlingCost;
        if (needsManualWeight(item.definition)) record.shipmentWeightKg = item.weightKg;
        if (!applyProcurementStockChange(null, record)) { state = previousState; return; }
        state.procurements.unshift(record);
      }
      if (!saveState()) { state = previousState; renderAll(); renderProcurements(); return; }
      resetShipmentForm();
      renderAll(); renderProcurements(); renderOrders();
      showToast('Parti kaydedildi: ' + items.length + ' ürün, nakliye payları dahil birim maliyetleriyle stoğa girdi.');
    });
    // Miktar değişince veya partiden ürün silinince toplam nakliye korunur, paylar yeniden dağıtılır.
    // Satışı yapılmış partilerin payı kilitlidir; kalan nakliye diğer ürünlere ağırlıkla bölünür.
    function rebalanceShipmentFreight(total, records) {
      const isLocked = record => {
        const batch = findProcurementStockBatch(record);
        return !batch || (Number(record.stockQtyAdded) || Number(record.qty) || 0) - (Number(batch.qty) || 0) > 0.000001;
      };
      const open = records.filter(record => !isLocked(record));
      const left = (amount, read) => Number((amount - records.filter(record => !open.includes(record)).reduce((sum, record) => sum + read(record), 0)).toFixed(2));
      const weights = open.map(record => purchaseWeightKg(productCatalogEntry(record.productId || record.product, { includeArchived: true }), Number(record.qty) || 0, record.shipmentWeightKg));
      const freight = left(total.freight, freightOf), handling = left(total.handling, handlingOf);
      if (!open.length || weights.some(weight => !(weight > 0))) return freight + handling <= 0.005;
      const freightShares = HasatLogic.allocateByWeight(freight, weights), handlingShares = HasatLogic.allocateByWeight(handling, weights);
      for (let i = 0; i < open.length; i++) {
        const updated = withFreight(open[i], freightShares[i], handlingShares[i]);
        if (Number(open[i].shipCost) === updated.shipCost && handlingOf(open[i]) === handlingOf(updated)) continue;
        if (!applyProcurementStockChange(open[i], updated)) return false;
        state.procurements[state.procurements.findIndex(record => record.id === updated.id)] = updated;
      }
      return true;
    }
    function shipmentFreightTotal(shipmentId) {
      const sum = read => Number(shipmentRecords(shipmentId).reduce((total, record) => total + read(record), 0).toFixed(2));
      return { freight: sum(freightOf), handling: sum(handlingOf) };
    }
    resetShipmentForm();
    resetPackageForm();
    showProcMode('shipment');

    document.getElementById('cancelProcEditBtn')?.addEventListener('click', () => {
      setProcEditMode(null);
      resetProcForm();
      showToast('Düzenleme bırakıldı; tedarik kaydı değişmedi.');
    });
    document.getElementById('procForm').addEventListener('submit', e => {
      e.preventDefault();
      const product = document.getElementById('procProduct').value;
      const selectedDefinition = productCatalogEntry(product, { includeArchived: true });
      if (!selectedDefinition || (!selectedDefinition.active && !editingProcId)) { showToast('Yeni tedarik için aktif ürün seçilmelidir.'); return; }
      const qtyRaw = String(document.getElementById('procQty').value || '').trim();
      const goodsCostRaw = String(document.getElementById('procGoodsCost').value || '').trim();
      const shipCostRaw = String(document.getElementById('procShipCost').value || '').trim();
      const pkgCostRaw = String(document.getElementById('procPkgCost').value || '').trim();
      const supplierPaidRaw = String(document.getElementById('procPaid').value || '').trim();
      const supplierAdvanceRaw = String(document.getElementById('procAdvance').value || '').trim();
      const supplierAdvanceNote = String(document.getElementById('procAdvanceNote').value || '').trim();
      const qty = Number(qtyRaw);
      const goodsCost = Number(goodsCostRaw);
      // Formda yalnız nakliye görünür; kaydın hamaliye payı korunur.
      const heldHandling = handlingOf((state.procurements || []).find(record => record.id === editingProcId));
      const shipCost = withFreight({}, shipCostRaw ? Number(shipCostRaw) : 0, heldHandling).shipCost;
      const pkgCost = pkgCostRaw ? Number(pkgCostRaw) : 0;
      const supplier = document.getElementById('procSupplier').value.trim() || 'Üretici';
      const supplierPaidAmount = supplierPaidRaw ? Number(supplierPaidRaw) : 0;
      const overpaid = supplierAdvanceRaw ? Number(supplierAdvanceRaw) : 0;
      const extraStatus = ['Karar bekliyor', 'Geri istenmeyecek'].find(value => value === document.getElementById('procExtraChoice').value) || '';
      const supplierAdvanceAmount = extraStatus && overpaid >= 0 ? 0 : overpaid; // Geçersiz tutar aşağıdaki denetimde yakalanır.
      const selectedProductForQty = productCatalogEntry(product, { includeArchived: true });
      const purchaseStep = selectedProductForQty ? Number(selectedProductForQty.quantityStep) || 1 : 1;
      if (!qtyRaw || !Number.isFinite(qty) || qty <= 0 ||
          Math.abs(qty / purchaseStep - Math.round(qty / purchaseStep)) > 0.000001) {
        showToast('Tedarik miktarı ürün tanımındaki alış miktar adımına uygun olmalıdır.');
        document.getElementById('procQty').focus?.();
        return;
      }
      if (!goodsCostRaw || !Number.isFinite(goodsCost) || goodsCost < 0) {
        showToast('Ham ürün bedeli sıfır veya pozitif, geçerli bir tutar olmalıdır.');
        document.getElementById('procGoodsCost').focus?.();
        return;
      }
      if (!Number.isFinite(shipCost) || shipCost < heldHandling ||
          !Number.isFinite(pkgCost) || pkgCost < 0 ||
          !Number.isFinite(supplierPaidAmount) || supplierPaidAmount < 0 ||
          !Number.isFinite(supplierAdvanceAmount) || supplierAdvanceAmount < 0) {
        showToast('Nakliye, ambalaj, üretici ödemesi ve avans alanları sıfır veya pozitif, geçerli tutarlar olmalıdır.'); return;
      }
      if (supplierAdvanceAmount > 0 && !supplierAdvanceNote) { showToast('Fazla ödeme / avans kaydı için açıklama girilmelidir.'); document.getElementById('procAdvanceNote').focus?.(); return; }
      if (supplierPaidAmount > goodsCost + 0.005) {
        showToast('Üreticiye yapılan ödeme ham ürün bedelini aşamaz. Nakliye ve ambalaj giderleri ayrı izlenir.');
        return;
      }
      const dueDate = document.getElementById('procDueDate').value || '';
      const idx = editingProcId ? state.procurements.findIndex(x => x.id === editingProcId) : -1;
      const oldRecord = idx >= 0 ? state.procurements[idx] : null;
      const procurementDate = document.getElementById('procDate').value || (oldRecord && oldRecord.procurementDate) || (oldRecord ? '' : HasatLogic.toLocalDateKey(new Date()));
      const batchName = document.getElementById('procBatchName').value.trim();
      const previousState = structuredClone(state);
      const oldApplications = oldRecord && Array.isArray(oldRecord.supplierAdvanceApplications) ? structuredClone(oldRecord.supplierAdvanceApplications) : [];
      const alreadyAppliedToThisPurchase = oldApplications.reduce((sum, app) => sum + Math.max(0, Number(app && app.amount) || 0), 0);
      const advanceAlreadyUsedFromThisSource = oldRecord ? getSupplierAdvanceUsed(oldRecord) : 0;
      if (oldRecord && (getSupplierAdvance(oldRecord) > 0.005 || advanceAlreadyUsedFromThisSource > 0.005) && supplierNameKey(oldRecord.supplierAdvanceRecipient || oldRecord.supplier) !== supplierNameKey(supplier)) { showToast('Bu tedarikçinin avansından sonraki alımlarda mahsup yapılmış. Avans kaynağının tedarikçisi değiştirilemez.'); return; }
      if (oldRecord && supplierAdvanceAmount + 0.005 < advanceAlreadyUsedFromThisSource) { showToast('Bu avansın bir kısmı sonraki alımlarda kullanılmış. Avans tutarı kullanılan toplamın altına indirilemez.'); return; }
      if (supplierPaidAmount + alreadyAppliedToThisPurchase > goodsCost + 0.005) { showToast('Üreticiye nakit ödeme ile mahsup edilen eski avansın toplamı ham ürün bedelini aşamaz.'); return; }
      const advanceApplications = oldRecord ? oldApplications : buildSupplierAdvanceApplications(supplier, Math.max(0, goodsCost - supplierPaidAmount));
      const advanceAppliedAmount = Number(advanceApplications.reduce((sum, app) => sum + Math.max(0, Number(app && app.amount) || 0), 0).toFixed(2));
      if (supplierPaidAmount + advanceAppliedAmount > goodsCost + 0.005) { showToast('Nakit ödeme ve mahsup edilen avans toplamı ham ürün bedelini aşıyor. İşlem durduruldu.'); return; }
      if (oldRecord && alreadyAppliedToThisPurchase > 0.005 && supplierNameKey(oldRecord.supplier) !== supplierNameKey(supplier)) { showToast('Bu alımda daha önce mahsup edilmiş avans var. Tedarikçi değiştirilemez.'); return; }
      const selectedProduct = productCatalogEntry(product, { includeArchived: true });
      if (!selectedProduct) { showToast('Seçilen ürün katalogda bulunamadı.'); return; }
      const newRecord = { ...(oldRecord || {}), id: oldRecord ? oldRecord.id : createProcurementRecordId(), supplier, product, productId: selectedProduct.id, qty, goodsCost, shipCost, pkgCost, dueDate, procurementDate, batchName: batchName || (oldRecord && oldRecord.batchName) || '' };
      // Never reinterpret a legacy generic payment as a supplier payment.
      // Eski kayıtta alan boş gelir; yazılan her tutar (0 dahil) kullanıcının yanıtıdır.
      if (!oldRecord || Object.prototype.hasOwnProperty.call(oldRecord, 'supplierPaidAmount') || supplierPaidRaw !== '') newRecord.supplierPaidAmount = supplierPaidAmount;
      newRecord.supplierAdvanceAmount = Number(supplierAdvanceAmount.toFixed(2));
      newRecord.supplierAdvanceRecipient = supplierAdvanceAmount > 0 ? supplier : '';
      newRecord.supplierAdvanceNote = supplierAdvanceAmount > 0 ? supplierAdvanceNote : '';
      newRecord.supplierAdvanceConfirmed = supplierAdvanceAmount > 0;
      ['supplierExtraAmount', 'supplierExtraStatus', 'supplierExtraNote'].forEach(key => { delete newRecord[key]; });
      if (extraStatus && overpaid > 0) Object.assign(newRecord, { supplierExtraAmount: Number(overpaid.toFixed(2)), supplierExtraStatus: extraStatus, supplierExtraNote: supplierAdvanceNote });
      newRecord.supplierAdvanceApplications = advanceApplications;
      newRecord.supplierAdvanceAppliedAmount = advanceAppliedAmount;
      const sharedFreight = !!oldRecord && hasSharedFreight(oldRecord);
      const redistribute = sharedFreight && Number(oldRecord.qty) !== qty;
      const freightTotal = sharedFreight ? shipmentFreightTotal(oldRecord.shipmentId) : null;
      if (sharedFreight) newRecord.shipCost = Number(oldRecord.shipCost) || 0;
      if (redistribute && Number(oldRecord.shipmentWeightKg) > 0) newRecord.shipmentWeightKg = Number((oldRecord.shipmentWeightKg * qty / Number(oldRecord.qty)).toFixed(3));
      if (!applyProcurementStockChange(oldRecord, newRecord)) return;
      if (oldRecord) state.procurements[idx] = newRecord;
      else {
        state.procurements = Array.isArray(state.procurements) ? state.procurements : [];
        state.procurements.unshift(newRecord);
      }
      if (redistribute && !rebalanceShipmentFreight(freightTotal, shipmentRecords(newRecord.shipmentId))) {
        state = previousState;
        showToast('Ortak nakliye yeniden paylaştırılamadı; kayıt değiştirilmedi.');
        return;
      }
      if (!saveState()) {
        state = previousState;
        renderAll(); renderProcurements(); renderOrders();
        return;
      }
      setProcEditMode(null);
      resetProcForm();
      renderAll();
      renderProcurements();
      renderOrders();
      showToast(redistribute ? 'Tedarik kaydı güncellendi; partinin nakliye payları yeniden hesaplandı.' : oldRecord ? 'Tedarik kaydı güncellendi; stok partisi düzeltildi.' : 'Tedarik kaydedildi; ayrı bir stok partisi oluşturuldu.');
    });
    // Satış dışı çıkışlar: fire, numune, hediye.

    // Poşetin içi değişir; fire ve hediye çıkışında poşetli miktar elle yazılır.
    function wastePackageCapacity(name) { return name === 'Poşet' ? 0 : HasatLogic.knownPackageCapacity(name); }
    function syncWasteForm() {
      const type = document.getElementById('wasteType');
      const productSelect = document.getElementById('wasteProduct');
      const pkg = document.getElementById('wastePackage');
      const count = document.getElementById('wastePackageCount');
      const qty = document.getElementById('wasteQty');
      const unit = document.getElementById('wasteQtyUnit');
      if (!productSelect || !pkg || !count || !qty) return;
      const isGift = type && type.value === 'Hediye';
      const isEmptyBottle = isGift && productSelect.value === 'Boş 750 ml Cam Şişe';
      if (isGift && !productSelect.value) productSelect.value = 'Zeytinyağı';
      if (!isGift && productSelect.value === 'Boş 750 ml Cam Şişe') productSelect.value = 'Zeytinyağı';
      const value = productSelect.value;
      const definition = productCatalogEntry(value, { includeArchived: true });
      const previous = pkg.value;
      productSelect.disabled = false;
      const isWalnut = definition ? definition.id === 'prd_walnut' : value === 'Ceviz';
      const options = isEmptyBottle ? ['750 ml Cam Şişe'] :
        (isWalnut ? ['Poşet', 'Ambalajsız'] : (productPackageNames(value).length ? productPackageNames(value) : ['Ambalajsız']));
      pkg.innerHTML = options.map(name => '<option value="' + escapeHtml(name) + '">' + escapeHtml(name) + '</option>').join('');
      pkg.value = isGift && definition && definition.id === 'prd_oil' && options.includes('750 ml Cam Şişe')
        ? '750 ml Cam Şişe' : (options.includes(previous) ? previous : options[0]);
      if (isEmptyBottle) pkg.value = '750 ml Cam Şişe';
      pkg.disabled = false;
      const unpackaged = pkg.value === 'Ambalajsız';
      const autoBag = isAutoBag(definition, pkg.value);
      count.disabled = unpackaged || autoBag || isEmptyBottle;
      qty.readOnly = !unpackaged && !autoBag;
      const saleUnit = isEmptyBottle ? 'adet' : (definition ? definition.saleUnit : productSaleUnit(value));
      const step = isEmptyBottle ? 1 : productQuantityStep(value);
      qty.step = String(step);
      qty.min = String(step);
      const unitLabel = saleUnit === 'L' ? 'litre' : saleUnit;
      unit.textContent = isEmptyBottle ? 'Boş şişe adedi' :
        (autoBag ? 'Toplam ' + unitLabel + ' · poşet adedi otomatik hesaplanır' : 'Toplam ' + unitLabel);
      if (autoBag) {
        count.value = String(autoBagCount(definition, Math.max(0, Number(qty.value) || 0)));
      } else if (!unpackaged) {
        const capacity = isEmptyBottle ? 1 : productPackageCapacity(value, pkg.value) || wastePackageCapacity(pkg.value) || 0;
        const packageCount = Math.max(1, Number(count.value) || 1);
        qty.value = Number((packageCount * capacity).toFixed(3)).toString();
      } else {
        count.value = '0';
        if (!(Number(qty.value) > 0)) qty.value = String(step);
      }
    }
    function renderWasteLog() {
      const wList = document.getElementById('wasteList');
      if (wList) {
        const logs = state.wasteLogs || [];
        wList.innerHTML = logs.map(w => `
          <li class="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div class="min-w-0">
              <p><strong>${escapeHtml(w.type)}</strong> · ${escapeHtml(w.personName || w.name || 'İsim belirtilmemiş')} · ${escapeHtml(w.product)} · ${escapeHtml(w.package || 'Ambalajsız')} ${Number(w.packageCount) > 0 ? '× ' + Number(w.packageCount) : ''} · ${fmtNum(w.qty)} ${escapeHtml(w.qtyUnit || 'kg')}</p>
              <p class="text-xs text-amberwarm-700 font-medium mt-1">Stok maliyeti: ${fmtTRY(w.costImpact)}</p>
            </div>
            <button type="button" data-edit-waste="${escapeHtml(w.id)}" class="self-start sm:self-center px-3 py-1.5 text-xs rounded-lg border border-[#dce5dc] text-olive-800 hover:bg-olive-50">Düzelt</button>
          </li>
        `).join('') || '<li class="py-2 text-xs text-[#60675e]">Fire, hediye veya numune çıkışı yok.</li>';
      }
    }


    document.getElementById('wasteType').addEventListener('change', () => {
      if (document.getElementById('wasteType').value === 'Hediye' && document.getElementById('wasteProduct').value === 'Zeytinyağı') document.getElementById('wastePackage').value = '750 ml Cam Şişe';
      syncWasteForm();
    });
    document.getElementById('wasteProduct').addEventListener('change', syncWasteForm);
    document.getElementById('wastePackage').addEventListener('change', syncWasteForm);
    document.getElementById('wastePackageCount').addEventListener('input', syncWasteForm);
    document.getElementById('wasteQty').addEventListener('input', () => {
      if (document.getElementById('wastePackage').value === 'Poşet') syncWasteForm();
    });
    syncWasteForm();
    document.getElementById('wasteForm').addEventListener('submit', e => {
      e.preventDefault();
      const type = document.getElementById('wasteType').value;
      const personName = document.getElementById('wasteName').value.trim();
      const product = document.getElementById('wasteProduct').value;
      const pkg = document.getElementById('wastePackage').value || 'Ambalajsız';
      const qty = Number(document.getElementById('wasteQty').value);
      const definition = productCatalogEntry(product, { includeArchived: true });
      const isEmptyBottle = type === 'Hediye' && product === 'Boş 750 ml Cam Şişe';
      const autoBag = isAutoBag(definition, pkg);
      const packageCount = pkg === 'Ambalajsız' ? 0 : (autoBag ? autoBagCount(definition, qty) : Math.max(1, Math.floor(Number(document.getElementById('wastePackageCount').value) || 0)));
      const qtyUnit = isEmptyBottle ? 'adet' : (definition ? definition.saleUnit : productSaleUnit(product));
      const step = definition ? Number(definition.quantityStep) || 1 : 1;
      const fixedPackageQuantity = packageCount > 0 && pkg !== 'Ambalajsız';
      const validStep = Number.isFinite(qty) && (fixedPackageQuantity ||
        Math.abs(qty / step - Math.round(qty / step)) < 0.000001);
      if (!personName || !Number.isFinite(qty) || qty <= 0 || !validStep || (!isEmptyBottle && !definition)) {
        showToast('İlgili kişi, ürün ve ürün tanımındaki miktar adımını kontrol edin.');
        return;
      }
      const packageKey = packageCount > 0 ? pkg : null;
      const packageStock = Number((state.pkgStock || {})[pkg]) || 0;
      if (packageKey && packageStock < packageCount) {
        showToast(pkg + ' ambalaj stoğu yetersiz (' + packageStock + ' / ' + packageCount + '). Çıkış kaydedilmedi.');
        return;
      }
      const stockQty = isEmptyBottle ? 0 : HasatProductCatalog.toStockQuantity(definition, qty, 'sale');
      const previousState = structuredClone(state);
      const fifoMovements = [];
      if (!isEmptyBottle && !applyFifoStockDelta(definition.id, stockQty, -1, fifoMovements)) {
        showToast('Yetersiz ürün stoğu. Fire/hediye/numune kaydı oluşturulmadı.');
        return;
      }
      if (packageKey) {
        state.pkgStock = state.pkgStock || structuredClone(DEFAULT_STATE.pkgStock);
        state.pkgStock[pkg] = Math.max(0, (Number(state.pkgStock[pkg]) || 0) - packageCount);
      }
      const productCost = fifoMovements.reduce((sum, movement) =>
        sum + (Number(movement.qty) || 0) * (Number(movement.cost) || 0), 0);
      const packageCost = packageCount * (Number((state.pkgCosts || {})[pkg]) || 0);
      const costImpact = Number((productCost + packageCost).toFixed(2));
      state.wasteLogs = state.wasteLogs || [];
      state.wasteLogs.unshift({
        id: 'w_' + Date.now(), date: HasatLogic.toLocalDateKey(new Date()), type, personName, product,
        productId: definition ? definition.id : null, saleUnitSnapshot: qtyUnit,
        saleToStockFactorSnapshot: definition ? Number(definition.id === 'prd_oil' ? state.oilKgPerLiter : definition.saleToStockFactor) || 1 : 1,
        stockUnitSnapshot: definition ? definition.stockUnit : 'adet', package: pkg,
        packageCount, qty, qtyUnit, stockQty, costImpact,
        productCostImpact: Number(productCost.toFixed(2)),
        packageCostImpact: Number(packageCost.toFixed(2)),
        stockMovements: fifoMovements.map(m => ({ ...m }))
      });
      if (!saveState()) { state = previousState; renderAll(); renderWasteLog(); return; }
      renderAll();
      renderWasteLog();
      showToast(`${type} çıkışı ürün ve ambalaj stoğundan düşüldü.`);
    });

    // Satış dışı çıkış düzeltmeleri stok, FIFO maliyeti ve tüm raporları birlikte günceller.
    document.getElementById('wasteList').addEventListener('click', e => {
      const editButton = e.target.closest('[data-edit-waste]');
      if (!editButton) return;
      const item = (state.wasteLogs || []).find(x => x.id === editButton.dataset.editWaste);
      if (!item) return;
      const products = wasteEditProducts(item);
      const productOf = values => products[Number(values.product) - 1] || products[0];
      const packagesOf = values => wasteEditPackages(item, productOf(values));
      const isLoose = values => {
        const choice = productOf(values), name = packagesOf(values)[Number(values.package) - 1] || '';
        const definition = productCatalogEntry(choice.id, { includeArchived: true });
        const pkg = definition && (definition.packages || []).find(entry => entry.name === name);
        const capacity = choice.id === '__empty_bottle__' ? 1 : (pkg && Number(pkg.capacity)) || wastePackageCapacity(name) || 0;
        return { count: name !== 'Ambalajsız' && name !== 'Poşet' && !(pkg && pkg.isPackaging === false), qty: name === 'Ambalajsız' || name === 'Poşet' || (pkg && pkg.isPackaging === false) || !capacity };
      };
      const currentProduct = Math.max(0, products.findIndex(choice => choice.id === item.productId || choice.name === item.product));
      const start = { product: String(currentProduct + 1) };
      editWithDialog({
        title: 'Çıkış kaydını düzelt',
        intro: 'Eski çıkış stoğa geri alınır, düzeltilmiş çıkış yeniden düşülür. Ambalajlı ürünlerde miktar, ambalaj adedinden hesaplanır.',
        submitLabel: 'Düzeltmeyi uygula',
        fields: [
          { key: 'type', label: 'Çıkış türü', type: 'select', value: Math.max(0, ['Fire', 'Hediye', 'Numune'].indexOf(item.type)) + 1, options: () => ['Fire', 'Hediye', 'Numune'].map((label, i) => ({ value: i + 1, label })) },
          { key: 'person', label: 'İlgili kişi / alıcı', value: item.personName || item.name || '' },
          { key: 'product', label: 'Ürün', type: 'select', value: start.product, options: () => products.map((choice, i) => ({ value: i + 1, label: choice.name })) },
          { key: 'package', label: 'Ambalaj', type: 'select', value: Math.max(0, packagesOf(start).indexOf(item.package || 'Ambalajsız')) + 1, options: values => packagesOf(values).map((label, i) => ({ value: i + 1, label })) },
          { key: 'count', label: 'Ambalaj adedi', type: 'number', min: 1, step: () => 1, value: Math.max(1, Number(item.packageCount) || 1), visible: values => isLoose(values).count },
          { key: 'qty', label: values => 'Miktar (' + productOf(values).unit + ')', type: 'number', value: Number(item.qty) || 1, visible: values => isLoose(values).qty }
        ],
        onChange: (key, values) => { if (key === 'product') values.package = '1'; }
      }, ask => applyWasteEdit(item, ask));
    });
    function wasteEditProducts(item) {
      const current = productCatalogEntry(item.productId || item.product, { includeArchived: true });
      const products = activeProductDefinitions().slice();
      if (current && !products.some(product => product.id === current.id)) products.unshift(current);
      return [...products.map(product => ({ id: product.id, name: product.name, unit: product.saleUnit })),
        { id: '__empty_bottle__', name: 'Boş 750 ml Cam Şişe', unit: 'adet' }];
    }
    function wasteEditPackages(item, choice) {
      if (choice.id === '__empty_bottle__') return ['750 ml Cam Şişe', 'Ambalajsız'];
      const names = productPackageDefinitions(choice.id).map(pkg => pkg.name);
      if (choice.id === 'prd_walnut' && !names.includes('Poşet')) names.push('Poşet');
      if (!names.includes('Ambalajsız')) names.push('Ambalajsız');
      if (item.productId === choice.id && item.package && !names.includes(item.package)) names.unshift(item.package);
      return names;
    }
    // Yalnızca düzeltme tamamlandığında true döner; aksi halde pencere açık kalır.
    function applyWasteEdit(source, ask) {
      const item = (state.wasteLogs || []).find(row => row.id === source.id); // Reddedilen deneme durumu yeniler; güncel kayda yazılır.
      if (!item) { showToast('Bu kayıt artık yok; değişiklik uygulanmadı.'); return; }
      const typeChoices = ['Fire', 'Hediye', 'Numune'];
      const nextTypeInput = ask('Çıkış türü: 1 = Fire, 2 = Hediye, 3 = Numune', String(Math.max(0, typeChoices.indexOf(item.type)) + 1), 'type');
      if (nextTypeInput === null) return;
      const nextTypeIndex = Number(nextTypeInput) - 1;
      if (!Number.isInteger(nextTypeIndex) || !typeChoices[nextTypeIndex]) { showToast('Geçersiz çıkış türü.'); return; }
      const nextType = typeChoices[nextTypeIndex];

      const currentDefinition = productCatalogEntry(item.productId || item.product, { includeArchived: true });
      const productChoices = wasteEditProducts(item);
      const currentProductKey = currentDefinition ? currentDefinition.id :
        (item.product === 'Boş 750 ml Cam Şişe' ? '__empty_bottle__' : item.product);
      const currentProductIndex = Math.max(0, productChoices.findIndex(choice =>
        choice.id === currentProductKey || choice.name === item.product));
      const nextProductInput = ask('Ürün seçin:\n' + productChoices.map((p, i) =>
        (i + 1) + ' = ' + p.name + ' · ' + p.unit).join('\n'), String(currentProductIndex + 1), 'product');
      if (nextProductInput === null) return;
      const nextProductIndex = Number(nextProductInput) - 1;
      if (!Number.isInteger(nextProductIndex) || !productChoices[nextProductIndex]) { showToast('Geçersiz ürün seçimi.'); return; }
      const selectedProduct = productChoices[nextProductIndex];
      const isEmptyBottleProduct = selectedProduct.id === '__empty_bottle__';
      const nextDefinition = isEmptyBottleProduct ? null : productCatalogEntry(selectedProduct.id, { includeArchived: true });
      if (!isEmptyBottleProduct && !nextDefinition) { showToast('Ürün tanımı bulunamadı; düzeltme yapılmadı.'); return; }
      const nextProduct = isEmptyBottleProduct ? 'Boş 750 ml Cam Şişe' : nextDefinition.name;
      if (nextType !== 'Hediye' && isEmptyBottleProduct) { showToast('Boş şişe yalnızca hediye çıkışı olarak kaydedilebilir.'); return; }

      const nextPerson = ask('İlgili kişi / alıcı adı:', item.personName || item.name || '', 'person');
      if (nextPerson === null) return;
      if (!nextPerson.trim()) { showToast('İlgili kişi / alıcı adı boş bırakılamaz.'); return; }

      const isEmptyBottle = nextType === 'Hediye' && isEmptyBottleProduct;
      const packageDefinitions = isEmptyBottle ? [] : productPackageDefinitions(nextDefinition.id);
      const historicalPackageDefinition = !isEmptyBottle && currentDefinition && currentDefinition.id === nextDefinition.id
        ? (nextDefinition.packages || []).find(pkg => pkg && pkg.name === item.package) || null : null;
      const packageChoices = wasteEditPackages(item, selectedProduct);
      const currentPackageIndex = Math.max(0, packageChoices.indexOf(item.package || 'Ambalajsız'));
      const packageInput = ask('Ambalaj seçin:\n' + packageChoices.map((p, i) =>
        (i + 1) + ' = ' + p).join('\n'), String(currentPackageIndex + 1), 'package');
      if (packageInput === null) return;
      const packageIndex = Number(packageInput) - 1;
      if (!Number.isInteger(packageIndex) || !packageChoices[packageIndex]) { showToast('Geçersiz ambalaj seçimi.'); return; }
      const nextPackage = packageChoices[packageIndex];
      const activePackageDefinition = packageDefinitions.find(pkg => pkg.name === nextPackage) || null;
      const packageDefinition = activePackageDefinition ||
        (historicalPackageDefinition && historicalPackageDefinition.name === nextPackage ? historicalPackageDefinition : null);
      const isUnpackaged = nextPackage === 'Ambalajsız' || (packageDefinition && packageDefinition.isPackaging === false);
      const autoBag = isAutoBag(nextDefinition, nextPackage);
      const nextPackageCountInput = (isUnpackaged || autoBag) ? '0' :
        ask('Ambalaj adedi:', String(Math.max(1, Number(item.packageCount) || 1)), 'count');
      if (nextPackageCountInput === null) return;
      const nextPackageCount = isUnpackaged || autoBag ? 0 : parseDecimal(nextPackageCountInput);
      if (!Number.isInteger(nextPackageCount) || (!isUnpackaged && !autoBag && nextPackageCount < 1)) { showToast('Ambalaj adedi geçersiz.'); return; }
      const unit = isEmptyBottle ? 'adet' : nextDefinition.saleUnit;
      const declaredCapacity = packageDefinition && Number(packageDefinition.capacity) > 0
        ? HasatProductCatalog.convertQuantityUnit(
          Number(packageDefinition.capacity), packageDefinition.unit || unit, unit
        ) : 0;
      const capacity = isEmptyBottle ? 1 : (declaredCapacity || wastePackageCapacity(nextPackage) || 0);
      const defaultQty = capacity > 0 ? Number((capacity * Math.max(1, nextPackageCount)).toFixed(3)) : Number(item.qty) || 1;
      const qtyInput = (isUnpackaged || autoBag || capacity <= 0)
        ? ask('Çıkış miktarı (' + unit + '):', String(Number(item.qty) || defaultQty), 'qty')
        : (isEmptyBottle ? String(nextPackageCount) : String(defaultQty));
      if (qtyInput === null) return;
      const nextQty = parseDecimal(qtyInput);
      const quantityStep = isEmptyBottle ? 1 : Number(nextDefinition.quantityStep) || 1;
      if (!Number.isFinite(nextQty) || nextQty <= 0 ||
          (!isEmptyBottle && Math.abs(nextQty / quantityStep - Math.round(nextQty / quantityStep)) > 0.000001 &&
            !(capacity > 0 && !isUnpackaged && !autoBag))) {
        showToast('Çıkış miktarı geçersiz; ürünün miktar adımını kontrol edin.'); return;
      }
      if (!isUnpackaged && !isEmptyBottle && !autoBag && capacity > 0 &&
          Math.abs(nextQty - capacity * nextPackageCount) > 0.001) {
        showToast('Miktar, ambalaj kapasitesi ile ambalaj adedine eşit olmalıdır.'); return;
      }
      if (isEmptyBottle && nextQty !== nextPackageCount) { showToast('Boş şişe adedi ile çıkış miktarı aynı olmalıdır.'); return; }
      const resolvedPackageCount = autoBag ? autoBagCount(nextDefinition, nextQty) :
        (isUnpackaged ? 0 : nextPackageCount);
      const isReturnablePackage = !!(packageDefinition && packageDefinition.returnable) ||
        HasatLogic.isReturnableContainer(nextPackage);
      if (isReturnablePackage && nextType === 'Hediye') {
        showToast('İade edilebilir ambalajlı hediye, müşteri iade takibi olan sipariş üzerinden kaydedilmelidir.');
        return;
      }

      const previousState = structuredClone(state);
      const oldIsEmptyBottle = item.type === 'Hediye' && item.product === 'Boş 750 ml Cam Şişe';
      const oldStockQty = HasatLogic.getWasteStockQty(item, state.oilKgPerLiter);
      const oldPackageCount = Math.max(0, Number(item.packageCount) || 0);
      const oldPackage = item.package || 'Ambalajsız';

      // Önce eski hareketi geri al; ardından düzeltilmiş hareketi aynı FIFO kurallarıyla uygula.
      if (!oldIsEmptyBottle && oldStockQty > 0) {
        const oldMovements = Array.isArray(item.stockMovements) ? item.stockMovements : [];
        if (oldMovements.length) {
          const movedQty = oldMovements.reduce((sum, movement) =>
            sum + Math.max(0, Number(movement && movement.qty) || 0), 0);
          if (oldMovements.some(movement =>
            !movement || !String(movement.stockId || '').trim() ||
            !state.stock.some(batch => batch.id === movement.stockId)) ||
            Math.abs(movedQty - oldStockQty) > 0.002 ||
            !restoreOrderStockMovements(oldMovements)) {
            state = previousState;
            showToast('Eski stok hareketi doğrulanamadı; düzeltme uygulanmadı.');
            return;
          }
        } else if (!applyFifoStockDelta(item.productId || (currentDefinition && currentDefinition.id) || item.product, oldStockQty, 1)) {
          state = previousState; showToast('Eski ürün stoğu güvenle geri yüklenemedi; düzeltme uygulanmadı.'); return;
        }
      }
      if (oldPackageCount > 0 && oldPackage !== 'Ambalajsız' && !item.packageReturnableSnapshot &&
          !HasatLogic.isReturnableContainer(oldPackage)) {
        state.pkgStock = state.pkgStock || structuredClone(DEFAULT_STATE.pkgStock);
        state.pkgStock[oldPackage] = (Number(state.pkgStock[oldPackage]) || 0) + oldPackageCount;
      }

      const packageStockRequired = !isUnpackaged && !isReturnablePackage ? resolvedPackageCount : 0;
      const nextPackageStock = Number((state.pkgStock || {})[nextPackage]) || 0;
      if (packageStockRequired > 0 && nextPackageStock < packageStockRequired) {
        state = previousState; showToast(nextPackage + ' ambalaj stoğu yetersiz. Düzeltme uygulanmadı.'); return;
      }
      const nextStockQty = isEmptyBottle ? 0 : HasatProductCatalog.toStockQuantity(nextDefinition, nextQty, 'sale');
      const nextMovements = [];
      if (!isEmptyBottle && nextStockQty > 0 && !applyFifoStockDelta(nextDefinition.id, nextStockQty, -1, nextMovements)) {
        state = previousState; showToast('Düzeltilen ürün için yeterli stok yok. Düzeltme uygulanmadı.'); return;
      }
      if (packageStockRequired > 0) {
        state.pkgStock[nextPackage] = Math.max(0, (Number(state.pkgStock[nextPackage]) || 0) - packageStockRequired);
      }

      const productCost = nextMovements.reduce((sum, movement) => sum + (Number(movement.qty) || 0) * (Number(movement.cost) || 0), 0);
      const packageUnitCost = Object.prototype.hasOwnProperty.call(state.pkgCosts || {}, nextPackage)
        ? Number(state.pkgCosts[nextPackage]) : Number(packageDefinition && packageDefinition.cost) || 0;
      const packageCost = packageStockRequired > 0
        ? Number((resolvedPackageCount * Math.max(0, Number(packageUnitCost) || 0)).toFixed(2))
        : 0;
      Object.assign(item, {
        type: nextType, personName: nextPerson.trim(), product: nextProduct,
        productId: isEmptyBottle ? null : nextDefinition.id,
        saleUnitSnapshot: unit,
        saleToStockFactorSnapshot: isEmptyBottle ? 1 :
          Number(nextDefinition.id === 'prd_oil' ? state.oilKgPerLiter : nextDefinition.saleToStockFactor) || 1,
        stockUnitSnapshot: isEmptyBottle ? 'adet' : nextDefinition.stockUnit,
        package: nextPackage, packageCount: resolvedPackageCount, qty: nextQty,
        qtyUnit: unit, stockQty: nextStockQty,
        packageIsPackagingSnapshot: isUnpackaged ? false : !isReturnablePackage,
        packageReturnableSnapshot: isReturnablePackage,
        productCostImpact: Number(productCost.toFixed(2)),
        packageCostImpact: Number(packageCost.toFixed(2)),
        costImpact: Number((productCost + packageCost).toFixed(2)),
        stockMovements: nextMovements
      });
      if (!saveState()) {
        state = previousState; renderAll(); renderWasteLog(); return;
      }
      renderAll();
      renderWasteLog();
      renderOrders();
      renderProcurements();
      renderConsignments();
      renderReport();
      renderAiAdvisor();
      renderAiSourceReport();
      showToast('Satış dışı çıkış düzeltildi; stok, maliyet ve analizler güncellendi.');
      return true;
    }
    // Yapay zekâ kaynak dosyası ve Analiz Merkezi düğmeleri.

    function buildAiSourceReport() {
      const orders = Array.isArray(state.orders) ? state.orders : [];
      const procurements = Array.isArray(state.procurements) ? state.procurements : [];
      const stock = Array.isArray(state.stock) ? state.stock : [];
      const customers = Array.isArray(state.customers) ? state.customers : [];
      const consignments = Array.isArray(state.consignments) ? state.consignments : [];
      const wasteLogs = Array.isArray(state.wasteLogs) ? state.wasteLogs : [];
      const soldOrders = salesOrders();
      const revenue = soldOrders.reduce((sum, o) => sum + (Number(o.saleTotal) || 0), 0);
      const collected = soldOrders.reduce((sum, o) => sum + getOrderCollected(o), 0);
      const receivable = Math.max(0, revenue - collected);
      const procurementTotal = procurements.reduce((sum, p) => sum + (Number(p.goodsCost)||0) + (Number(p.shipCost)||0) + (Number(p.pkgCost)||0), 0);
      const supplierDebt = procurements.reduce((sum, p) => {
        return sum + getSupplierPayable(p);
      }, 0);
      const supplierAdvanceTotal = procurements.reduce((sum, p) => sum + getSupplierAdvance(p), 0);
      const legacyUnallocatedBalance = procurements.reduce((sum, p) => sum + getLegacyUnallocatedBalance(p), 0);
      const wasteCost = wasteLogs.reduce((sum, w) => sum + (Number(w.costImpact)||0), 0);
      const operatingExpenses = Array.isArray(state.operatingExpenses) ? state.operatingExpenses : [];
      const salesFinancials = HasatLogic.calculateSalesFinancials(HasatLogic.salesRecords(state), operatingExpenses, wasteLogs);
      const stockValue = stock.reduce((sum, x) => sum + (Number(x.qty)||0) * (Number(x.cost)||0), 0);
      const packageValue = Object.entries(state.pkgStock || {}).reduce((sum, [name, qty]) => sum + (Number(qty)||0) * (Number((state.pkgCosts||{})[name])||0), 0);
      const paidOrders = orders.filter(o => o.payment === 'Ödendi').length;
      const deliveredOrderRows = orders.filter(o => o.delivery === 'Teslim Edildi');
      const deliveredOrders = deliveredOrderRows.length;
      const byProduct = HasatLogic.aggregateSalesByProduct(soldOrders, state.productCatalog || []);
      const productRevenueTotal = Object.values(byProduct).reduce((sum, row) => sum + (Number(row.revenue) || 0), 0);
      // İki taraf da yalnızca gerçekleşmiş satışları kapsar; bekleyen siparişler fark sayılmaz.
      const productRevenueVariance = Number((revenue - productRevenueTotal).toFixed(2));
      const byCustomer = {};
      soldOrders.forEach(o => {
        const name = o.customer || 'Müşteri belirtilmemiş';
        const row = byCustomer[name] || (byCustomer[name] = { orders: 0, revenue: 0, collected: 0 });
        row.orders += 1; row.revenue += Number(o.saleTotal)||0; row.collected += getOrderCollected(o);
      });
      const monthly = {};
      soldOrders.forEach(o => {
        const key = (HasatLogic.saleDateKey(o) || 'Tarih yok').slice(0,7);
        const row = monthly[key] || (monthly[key] = { orders: 0, revenue: 0, collected: 0 });
        row.orders += 1; row.revenue += Number(o.saleTotal)||0; row.collected += getOrderCollected(o);
      });
      const { products: lowStock, packages: lowPackages } = HasatLogic.stockAlerts(state);
      const missingCostPackaging = Object.entries(state.pkgStock||{})
        .filter(([name,qty]) => (Number(qty)||0) > 0 && !(Number((state.pkgCosts||{})[name]) > 0))
        .map(([name,qty]) => ({ name, quantity: Number(qty)||0, unitCost: Number((state.pkgCosts||{})[name])||0 }));
      const missingCostStock = stock.filter(item => (Number(item.qty)||0) > 0 && !(Number(item.cost) > 0));
      const customerRevenueTotal = Object.values(byCustomer).reduce((sum, row) => sum + (Number(row.revenue) || 0), 0);
      const customerCollectedTotal = Object.values(byCustomer).reduce((sum, row) => sum + (Number(row.collected) || 0), 0);
      const deliveredPackageCost = orders.filter(o => o.delivery === 'Teslim Edildi' && o.stockDeducted === true)
        .reduce((sum, o) => sum + Math.max(0, Number(o.pkgCost) || 0), 0);
      const undeliveredPlannedPackageCost = orders.filter(o => o.delivery !== 'Teslim Edildi')
        .reduce((sum, o) => sum + Math.max(0, Number(o.pkgCost) || 0), 0);
      const plannedPackageCost = orders.reduce((sum, o) => sum + Math.max(0, Number(o.pkgCost) || 0), 0);
      const dataIntegrityChecks = {
        reportedOrderCount: orders.length,
        jsonOrderCount: orders.length,
        orderCountMatches: true,
        orderRevenueFromSaleTotal: Number(revenue.toFixed(2)),
        customerRevenueTotal: Number(customerRevenueTotal.toFixed(2)),
        productRevenueTotal: Number(productRevenueTotal.toFixed(2)),
        productRevenueVariance,
        orderCollectedTotal: Number(collected.toFixed(2)),
        customerCollectedTotal: Number(customerCollectedTotal.toFixed(2)),
        revenueMatchesCustomerTotals: Math.abs(revenue - customerRevenueTotal) < 0.01,
        collectionMatchesCustomerTotals: Math.abs(collected - customerCollectedTotal) < 0.01
      };
      const kpis = { totalRevenue: revenue, totalCollected: collected, openReceivables: receivable, orderCount: orders.length,
        paidOrderCount: paidOrders, deliveredOrderCount: deliveredOrders,
        consignmentSaleCount: salesFinancials.consignmentSaleCount, consignmentRevenue: salesFinancials.consignmentRevenue, procurementTotal, supplierDebt,
        supplierAdvanceTotal, legacyUnallocatedBalance,
        currentStockValue: stockValue, packagingStockValue: packageValue, wasteGiftSampleCost: wasteCost,
        productRevenueTotal, productRevenueVariance,
        deliveredRevenue: salesFinancials.revenue, salesCost: salesFinancials.salesCost,
        salesProfit: salesFinancials.salesProfit, operatingExpenseTotal: salesFinancials.operatingExpenseTotal,
        wasteCost: salesFinancials.wasteCost, totalCost: salesFinancials.totalCost,
        netProfit: salesFinancials.netProfit, profitMarginPct: salesFinancials.profitMarginPct,
        incompleteCostOrders: salesFinancials.incompleteCostOrders, costDataComplete: salesFinancials.costDataComplete,
        revenueMinusProcurementNotProfit: revenue-procurementTotal, oilKgPerLiter: Number(state.oilKgPerLiter)||DEFAULT_OIL_KG_PER_LITRE };
      return {
        reportTitle: 'HasatDefter İşletme Analiz Kaynak Raporu',
        generatedAt: new Date().toISOString(),
        currency: 'TRY',
        period: 'Uygulamadaki mevcut tüm kayıtlar; tarih aralığı kayıtlardan belirlenir.',
        calculationNotes: [
          'Ciro, teslim edilmiş siparişlerin saleTotal toplamı ile bayinin sattığını bildirdiği konsinye ürünün (soldQty × unitPrice) toplamıdır; konsinye bölümü consignmentRevenue alanındadır.',
          'Bayide duran, satılmamış konsinye ürün ciroya ve alacağa katılmaz. historicalRecovered kayıtları yalnız countInSales true ise ciroya katılır.',
          'Tahsilat, Ödendi durumundaki siparişlerin toplamı ve geçmiş kısmi tahsilat kayıtlarından hesaplanır.',
          'Açık alacak = ciro - tahsilat; üretici borcu tedarik maliyetleri eksi kaydedilmiş ödemelerdir.',
          'Stok değeri, mevcut miktar × kayıtlı birim maliyet yaklaşımıyla hesaplanır.',
          'Ürün bazlı ciro, sipariş kalemlerindeki gerçekleşen birim fiyat × miktar ile hesaplanır; birim fiyat indirimi zaten içerdiği için indirim yüzdesi ikinci kez uygulanmaz.',
          'Ürün bazlı ciro toplamı ile sipariş cirosu arasındaki fark productRevenueVariance alanında gösterilir; sıfır olmayan fark ayrıca incelenmelidir.',
          'Sipariş adedi JSON orders dizisinden, ciro ve tahsilat orders ile consignmentSales dizilerinden üretilir; dataIntegrityChecks aynı toplamları çapraz doğrular.',
          'Sipariş satırlarında ürün bazında miktar ve ambalaj detayı esastır. Çok kalemli siparişlerin üst başlığı artık tek bir ürünü temsil ediyormuş gibi gösterilmez.',
          'Fire/hediye/numune miktarları stok birimi olan kilogram cinsinden tutulur; zeytinyağı fire kaydında litre-kilogram dönüşümü uygulanmaz. Satış miktarları ise litre girilir ve stokta kg karşılığına çevrilir.',
          'Siparişteki pkgCost teslim öncesinde planlanan ambalaj maliyetidir. Ambalaj tüketimi ve gerçekleşmiş maliyet yalnızca teslim edilip stok hareketi işlenen siparişlerde sayılır.',
          'Ceviz satışlarında otomatik poşet/ambalaj maliyeti ve ambalaj stoğu düşümü yapılmaz.',
          'A3 ve Duble Premium ayrı stok havuzlarıdır; birbirlerinin stoklarından düşülmez. A3 için tedarik veya maliyet kaydı yoksa açık stok ve maliyet istisnası raporlanır.',
          'Stok partisi kayıtlı olmayan eski konsinye satışında ürün maliyeti alış ortalamasıdır (costEstimated: true).',
          'Brüt satış kârı ve net kâr yalnızca teslim edilmiş siparişlerin ve bildirilen konsinye satışlarının FIFO ürün maliyeti, ambalaj maliyeti, kargo, işletme gideri ve fire kayıtları üzerinden hesaplanır.',
          'Maliyet kaydı eksik teslim edilmiş sipariş varsa salesProfit ve netProfit boş bırakılır; eksik maliyet sıfır kabul edilmez.',
          'Stokta miktarı bulunan ambalajın birim maliyeti sıfırsa maliyet eksik sayılır ve kâr kesinleştirilmez.',
          'Ciro eksi toplam tedarik, satılmamış stok içerdiği için kâr değildir; revenueMinusProcurementNotProfit yalnızca mutabakat amaçlıdır.',
          'Dönem ve ay toplamlarında satış, sipariş gününe değil teslim edildiği güne yazılır.',
          'Eksik tarih, maliyet veya miktar alanları tahmin edilmez; kaynak kayıttaki haliyle korunur.'
        ],
        kpis,
        salesByProduct: byProduct,
        salesByCustomer: byCustomer,
        salesByMonth: monthly,
        dataIntegrityChecks,
        packagingCostSummary: {
          plannedOrderPackagingCost: Number(plannedPackageCost.toFixed(2)),
          deliveredAndDeductedPackagingCost: Number(deliveredPackageCost.toFixed(2)),
          undeliveredPlannedPackagingCost: Number(undeliveredPlannedPackageCost.toFixed(2))
        },
        inventoryAudit: { stockIssues: state.stockAuditIssues || [], legacyPackagingBalances: state.legacyPackagingBalances || [] },
        currentStock: stock,
        packaging: { quantities: state.pkgStock||{}, unitCosts: state.pkgCosts||{}, alertThreshold: state.pkgAlertThreshold },
        // Eski kayıtta ödenen tutar nakliye ve ambalajı da kapsar; dosyayı okuyan ikisini karıştırmasın.
        procurements: procurements.map(p => ({ ...p,
          paymentBasis: Object.prototype.hasOwnProperty.call(p, 'supplierPaidAmount') ? 'raw-product-only' : 'legacy-all-in-unverified' })),
        packagingPurchases: Array.isArray(state.packagingPurchases) ? state.packagingPurchases : [],
        operatingExpenses,
        salesFinancials,
        orders: orders.map(order => {
          const lines = Array.isArray(order.lines) && order.lines.length ? order.lines : [order];
          const productSummary = {};
          for (const line of lines) {
            const product = line.product || order.product || 'Belirtilmemiş';
            const row = productSummary[product] || (productSummary[product] = { quantity: 0, unit: line.qtyUnit || (product === 'Zeytinyağı' ? 'L' : 'kg') });
            row.quantity += Number(line.qty) || 0;
          }
          return { ...order, reportSummary: {
            products: productSummary,
            packageCount: Number(order.pkgCount) || 0,
            packagingCost: Number(order.pkgCost) || 0,
            packagingCostStatus: order.delivery === 'Teslim Edildi' && order.stockDeducted === true ? 'Gerçekleşmiş tüketim' : 'Planlanan; henüz stoktan düşülmedi'
          }};
        }),
        // Bu dosya dış yapay zekâ araçlarına verilebilir: telefon ve adres asla eklenmez.
        customers: customers.map(({ phone, address, ...rest }) => rest),
        consignments,
        consignmentSales: soldOrders.filter(order => order.consignmentSale),
        wasteGiftSampleRecords: wasteLogs,
        customerReturns: (state.customerReturns || []).map(({ undo, ...rest }) => rest),
        tasks: state.tasks||[],
        reminders: state.reminders||[],
        weeklyClosings: state.weeklyClosings||[],
        priceLists: state.listPrices||{},
        configuration: { oilKgPerLiter: state.oilKgPerLiter, minStockThreshold: state.minStockThreshold, pkgAlertThreshold: state.pkgAlertThreshold },
        missingCostPackaging,
        missingCostStock,
        riskFlags: { lowStock, lowPackages, missingCostPackaging, missingCostStock,
          stockAuditIssues: state.stockAuditIssues || [],
          unpaidOrderCount: orders.length-paidOrders, openSupplierDebt: supplierDebt, supplierAdvanceTotal, legacyUnallocatedBalance }
      };
    }

    function renderAiSourceReport() {
      if(analysisView!=='rapor')return;
      document.getElementById('aiReportGeneratedAt').textContent='İçerik: '+(state.orders||[]).length+' sipariş, '+(state.procurements||[]).length+' tedarik kaydı. Dosya indirildiği andaki kayıtlarla oluşturulur.';
    }

    document.getElementById('downloadAiSourceReportBtn').addEventListener('click', () => {
      try {
        const report = buildAiSourceReport();
        const k = report.kpis;
        const money = n => new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY'}).format(Number(n)||0);
        const md = [
          '# '+report.reportTitle,
          '',
          '**Oluşturulma:** '+HasatLogic.getIstanbulDateTime(report.generatedAt),
          '**Kapsam:** '+report.period,
          '',
          '## Yönetici özeti',
          '',
          '| Gösterge | Değer |','|---|---:|',
          '| Satış cirosu | '+money(k.totalRevenue)+' |','| Tahsilat | '+money(k.totalCollected)+' |',
          '| Açık müşteri alacağı | '+money(k.openReceivables)+' |','| Sipariş sayısı | '+k.orderCount+' |',
          '| Ödenen sipariş | '+k.paidOrderCount+' |','| Teslim edilen sipariş | '+k.deliveredOrderCount+' |',
          '| Ürün stok değeri | '+money(k.currentStockValue)+' |','| Ambalaj stok değeri | '+money(k.packagingStockValue)+' |',
          '| Tedarik toplamı | '+money(k.procurementTotal)+' |','| Açık üretici borcu | '+money(k.supplierDebt)+' |',
          '| Fire/hediye/numune maliyet etkisi | '+money(k.wasteGiftSampleCost)+' |',
          '',
          '## Hesaplama notları', ...report.calculationNotes.map(x=>'- '+x),
          '',
          '## Satışlar ürün bazında',
          '| Ürün | Satır | Miktar | Ciro |','|---|---:|---:|---:|',
          ...Object.entries(report.salesByProduct).map(([name,x])=>'| '+name.replace(/\|/g,'/')+' | '+x.orderLines+' | '+x.quantity+' | '+money(x.revenue)+' |'),
          '',
          '## Müşteri performansı',
          '| Müşteri | Sipariş | Ciro | Tahsilat | Açık bakiye |','|---|---:|---:|---:|---:|',
          ...Object.entries(report.salesByCustomer).sort((a,b)=>b[1].revenue-a[1].revenue).map(([name,x])=>'| '+name.replace(/\|/g,'/')+' | '+x.orders+' | '+money(x.revenue)+' | '+money(x.collected)+' | '+money(Math.max(0,x.revenue-x.collected))+' |'),
          '',
          '## Aylık satış eğilimi',
          '| Ay | Sipariş | Ciro | Tahsilat |','|---|---:|---:|---:|',
          ...Object.entries(report.salesByMonth).sort((a,b)=>a[0].localeCompare(b[0])).map(([month,x])=>'| '+month+' | '+x.orders+' | '+money(x.revenue)+' | '+money(x.collected)+' |'),
          '',
          '## Tam kaynak kayıtları (JSON)',
          '',
          'Aşağıdaki veri, analiz için uygulamadan doğrudan alınmıştır. Kayıt alanları değiştirilmemiştir.',
          '',
          '~~~json',
          JSON.stringify(report,null,2),
          '~~~',
          ''
        ].join('\n');
        const blob = new Blob([md], {type:'text/markdown;charset=utf-8'});
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = 'HasatDefter-Yapay-Zeka-Analiz-Kaynagi-'+HasatLogic.toLocalDateKey(new Date())+'.md';
        document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
        showToast('Yapay zekâ analiz kaynak raporu indirildi.');
      } catch (error) {
        console.error('Kaynak raporu oluşturulamadı:', error);
        showToast('Rapor oluşturulamadı. Konsol hata kaydını kontrol edin.');
      }
    });

    document.addEventListener('click',event=>{
      const issueButton=event.target.closest('[data-analytics-audit-index],[data-analytics-audit-severity],[data-analytics-audit-all]');
      if(issueButton){
        const d=window.HasatAnalytics?.compute(state,{period:document.getElementById('analysisPeriod')?.value||'all'});
        const issues=d?.audit?.issues||[];
        let selected=issues;
        const index=issueButton.dataset.analyticsAuditIndex;
        if(index!==undefined)selected=issues[Number(index)]?[issues[Number(index)]]:[];
        else if(issueButton.dataset.analyticsAuditSeverity)selected=issues.filter(x=>x.severity===issueButton.dataset.analyticsAuditSeverity);
        if(selected.length===1&&index!==undefined){
          const issue=selected[0],detail=analyticsAuditExplanation(issue);
          openDashboardDetail(detail.title,[
            'Önem: '+(issue.severity==='high'?'KRİTİK':'İNCELEME UYARISI'),
            'Bulgu: '+plainAuditText(issue.message),
            'Bu neden önemli: '+detail.reason,
            'Kontrol edilmesi gereken: '+detail.next,
            'Not: Bu pencere veriyi değiştirmez; yalnızca denetim bulgusunu açıklar.'
          ]);
        }else{
          const severity=issueButton.dataset.analyticsAuditSeverity;
          const title=severity==='high'?'Kritik denetim bulguları':severity==='medium'?'İnceleme uyarıları':'Tüm denetim bulguları';
          openDashboardDetail(title,selected.length?selected.map((x,i)=>(i+1)+'. ['+(x.severity==='high'?'KRİTİK':'UYARI')+'] '+plainAuditText(x.message)):['Bu kapsamda açık denetim bulgusu yok.']);
        }
        return;
      }
      const kpiButton=event.target.closest('[data-analytics-kpi]');
      if(kpiButton){
        const d=window.HasatAnalytics?.compute(state,{period:document.getElementById('analysisPeriod')?.value||'all'});
        if(!d)return;
        const key=kpiButton.dataset.analyticsKpi;
        const labels={revenue:'Satış cirosu',grossProfit:'Brüt kâr',collected:'Tahsilat',receivable:'Açık müşteri alacağı',stockValue:'Mevcut stok değeri',supplierDebt:'Tedarikçi borcu',packageValue:'Ambalaj stok değeri',expenseTotal:'Sabit işletme gideri'};
        openDashboardDetail(labels[key]||'Gösterge ayrıntısı',analyticsKpiDetail(key,d),/^(Toplam .*|Brüt kâr|Tahsil edilen toplam|Dönemde alınan ödemeler)$/);
      }
    });

    for(const id of ['analysisQuestionGroups','analysisQuick','analysisAnswer'])document.getElementById(id).addEventListener('click',e=>{const b=e.target.closest('[data-analysis-question]');if(b)showAnalyticsAnswer(b.dataset.analysisQuestion,b);});
    document.getElementById('analysisQuestionTabs').addEventListener('click',e=>{const b=e.target.closest('[data-analysis-group]');if(!b)return;analysisGroup=Number(b.dataset.analysisGroup);document.getElementById('analysisQuestionSearch').value='';renderAnalysisQuestions();});
    document.getElementById('analyticsAskForm').addEventListener('submit',e=>{e.preventDefault();const q=document.getElementById('analyticsAskInput').value.trim();if(q)showAnalyticsAnswer(q);});
    document.getElementById('analysisPeriod').addEventListener('change',()=>{
      document.getElementById('analyticsTrendGranularity').value={'7d':'day','30d':'day',month:'day','90d':'week'}[analysisPeriod()]||'month';
      document.getElementById('analysisAnswer').classList.add('hidden');
      setReportRange(window.HasatAnalytics.periodRange(analysisPeriod()));
      renderAnalyticsCenter();
    });
    bindReportControls();
    document.getElementById('analyticsTrendGranularity').addEventListener('change',renderAnalyticsCenter);
    document.getElementById('analysisQuestionSearch').addEventListener('input',renderAnalysisQuestions);
    document.getElementById('aiTargetMargin').addEventListener('input', renderAiAdvisor);
    // Konsinye ve bayi satışları.

    function consignmentSaleUnit(c) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
      return String(c && c.saleUnitSnapshot || (product && product.saleUnit) ||
        (c && c.qtyUnit) || (c && c.product === 'Zeytinyağı' ? 'L' : 'kg'));
    }

    function consignmentStockQuantity(c, quantity) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
      const qty = Math.max(0, Number(quantity) || 0);
      const isOil = c && (c.productId === 'prd_oil' || (product && product.id === 'prd_oil') || c.product === 'Zeytinyağı');
      if (isOil && c.qtyUnit === 'kg') return Number(qty.toFixed(3));
      if (!product) return isOil ? HasatLogic.oilLitresToKg(qty, state.oilKgPerLiter) : qty;
      const snapshot = Number(c && c.saleToStockFactorSnapshot);
      const factor = Number.isFinite(snapshot) && snapshot > 0
        ? snapshot
        : (product.id === 'prd_oil' && !c?.productId
          ? Number(state.oilKgPerLiter) || Number(product.saleToStockFactor) || 1
          : Number(product.saleToStockFactor) || 1);
      return Number((qty * factor).toFixed(6));
    }

    function getConsignmentOutstandingMovements(c) {
      if (!c || c.stockMovementsComplete !== true || !Array.isArray(c.stockMovements)) return null;
      const ledgerTotal = c.stockMovements.reduce((sum, movement) =>
        sum + Math.max(0, Number(movement && movement.qty) || 0), 0);
      const recordedTotal = Number(c.stockQty) || consignmentStockQuantity(c, Number(c.sentQty) || 0);
      if (Math.abs(ledgerTotal - recordedTotal) > 0.002) return null;
      const soldStockQty = consignmentStockQuantity(c, Number(c.soldQty) || 0);
      const afterSales = HasatLogic.splitStockMovements(c.stockMovements, soldStockQty);
      if (!afterSales) return null;
      const returned = Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : [];
      if ((Number(c.returnedQty) || 0) > 0 && !Array.isArray(c.returnedStockMovements)) return null;
      const outstanding = HasatLogic.subtractStockMovements(afterSales.remaining, returned);
      if (!outstanding) return null;
      const expectedOutstanding = consignmentStockQuantity(c,
        Math.max(0, (Number(c.sentQty)||0) - (Number(c.soldQty)||0) - (Number(c.returnedQty)||0)));
      const actualOutstanding = outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0);
      return Math.abs(actualOutstanding - expectedOutstanding) <= 0.002 ? outstanding : null;
    }

    function restoreConsignmentStock(c, stockQty) {
      const quantity = Number(stockQty) || 0;
      if (quantity <= 0.000001) return true;
      if (c && c.stockMovementsComplete === true) {
        const outstanding = getConsignmentOutstandingMovements(c);
        const outstandingTotal = Array.isArray(outstanding)
          ? outstanding.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;
        return outstanding && Math.abs(outstandingTotal - quantity) <= 0.002 &&
          restoreOrderStockMovements(outstanding);
      }
      // Historical consignments predate batch-level movement snapshots. Preserve
      // their existing recovery path, but never fabricate historical batch links.
      if (c && Object.prototype.hasOwnProperty.call(c, 'stockMovements')) return false;
      return applyFifoStockDelta(c.productId || c.product, quantity, 1);
    }

    function consignmentPackageDefinition(c) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
      if (!product || !c || !c.package) return null;
      return (product.packages || []).find(item => item && item.name === String(c.package)) || null;
    }

    function consignmentPackageCapacity(c) {
      const product = productCatalogEntry(c && (c.productId || c.product), { includeArchived: true });
      const packageDefinition = consignmentPackageDefinition(c);
      if (packageDefinition && Number(packageDefinition.capacity) > 0) {
        const unit = consignmentSaleUnit(c) || String((product && product.saleUnit) || packageDefinition.unit || '');
        return HasatProductCatalog.convertQuantityUnit(
          Number(packageDefinition.capacity), packageDefinition.unit || unit, unit
        );
      }
      return HasatLogic.knownPackageCapacity(c && c.package);
    }

    function consignmentPackageIsReturnable(c) {
      const packageDefinition = consignmentPackageDefinition(c);
      return !!(packageDefinition && packageDefinition.returnable) ||
        HasatLogic.isReturnableContainer(c && c.package);
    }

    function consignmentPackageStockCount(c) {
      if (!c || c.packageStockDeducted !== true || !c.package ||
          c.package === 'Ambalajsız' || consignmentPackageIsReturnable(c)) return 0;
      const packageDefinition = consignmentPackageDefinition(c);
      if (packageDefinition && packageDefinition.isPackaging === false) return 0;
      return Math.max(0, Number(c.packageCount) || 0);
    }

    // Kalan ürün geri alınınca dönecek ambalaj: satışta açılanlar ve daha önce dönenler dışındakilerin hepsi.
    function consignmentUnusedPackageCount(c) {
      const stockCount = consignmentPackageStockCount(c), sold = Number(c && c.soldQty) || 0, capacity = consignmentPackageCapacity(c);
      if (stockCount <= 0 || (sold > 0 && !(capacity > 0))) return 0; // Eski kayıtta ambalaj büyüklüğü bilinmiyorsa kaçının açıldığı tahmin edilmez.
      const used = sold > 0 ? Math.ceil(sold / capacity - 0.0000001) : 0;
      return Math.max(0, stockCount - used - Math.max(0, Number(c.returnedPackageCount) || 0));
    }
    function updateConsignmentTotals() {
      const product = document.getElementById('consProduct').value;
      const pkg = document.getElementById('consPackage');
      const count = document.getElementById('consPackageCount');
      const qty = document.getElementById('consQty');
      const price = document.getElementById('consUnitPrice');
      const options = productPackageNames(product);
      const selectedPackage = productPackageDefinition(product, pkg.value);
      const unpackaged = !options.length || pkg.value === 'Ambalajsız' ||
        (selectedPackage && selectedPackage.isPackaging === false);
      const definition = productCatalogEntry(product, { includeArchived: true });
      if (isAutoBag(definition, pkg.value)) count.value = String(autoBagCount(definition, Math.max(0, Number(qty.value) || 0)));
      else if (options.length && !unpackaged) {
        const capacity = productPackageCapacity(product, pkg.value);
        const amount = Number(count.value) * capacity;
        qty.value = Number.isFinite(amount) ? String(Number(amount.toFixed(3))) : '';
      }
      document.getElementById('consTotal').value =
        (Math.max(0, Number(qty.value) || 0) * Math.max(0, Number(price.value) || 0)).toFixed(2);
    }
    function syncConsignmentForm() {
      const product = document.getElementById('consProduct').value;
      const definition = productCatalogEntry(product, { includeArchived: true });
      const pkg = document.getElementById('consPackage');
      const count = document.getElementById('consPackageCount');
      const qty = document.getElementById('consQty');
      const previousPackage = pkg.value;
      const options = productPackageNames(product);
      pkg.innerHTML = options.map(name => '<option value="' + escapeHtml(name) + '">' + escapeHtml(name) + '</option>').join('');
      if (options.includes(previousPackage)) pkg.value = previousPackage;
      const saleUnit = definition ? definition.saleUnit : productSaleUnit(product);
      const selectedPackage = definition ? productPackageDefinition(definition.id, pkg.value) : null;
      const unpackaged = !options.length || pkg.value === 'Ambalajsız' ||
        (selectedPackage && selectedPackage.isPackaging === false);
      const step = definition ? Number(definition.quantityStep) || 1 : 1;
      const autoBag = isAutoBag(definition, pkg.value);
      pkg.disabled = !options.length;
      count.disabled = unpackaged || autoBag;
      qty.step = String(step);
      qty.min = String(step);
      if (unpackaged) {
        count.value = '0';
        qty.readOnly = false;
        qty.placeholder = 'Miktar (' + saleUnit + ')';
        document.getElementById('consQtyHelp').textContent = 'Ambalajsız teslimat: miktarı doğrudan ' + saleUnit + ' olarak girin.';
      } else if (autoBag) {
        qty.readOnly = false;
        qty.placeholder = 'Miktar (' + saleUnit + ')';
        document.getElementById('consQtyHelp').textContent = 'Miktarı ' + saleUnit + ' olarak girin; poşet adedi otomatik hesaplanır.';
      } else {
        if (!Number(count.value) || Number(count.value) < 1) count.value = '1';
        qty.readOnly = true;
        qty.placeholder = 'Toplam ' + saleUnit;
        document.getElementById('consQtyHelp').textContent = 'Ambalaj adedi × ambalaj kapasitesi = toplam ' + saleUnit + '. Stok miktarı ürünün dönüşüm katsayısıyla hesaplanır.';
      }
      updateConsignmentTotals();
    }
    function refreshDealerViews() { renderAll(); renderConsignments(); renderRemindersUI(); }
    // Bayiden şimdi istenecek para: satılanın kalan bedeli; satış bildirilmediyse teslim edilen ürünün bedeli.
    function consignmentAmountDue(c) {
      const money = HasatLogic.consignmentMoney(c);
      return Number(c.soldQty) > 0 ? money.due : Math.max(0, Number((money.total - money.paid).toFixed(2)));
    }
    // Tek dokunuş: istenecek tutarın tamamı bugün alınmış yazılır; farklı tutar "Düzelt" penceresinden girilir.
    function collectConsignment(id) {
      const item = (state.consignments || []).find(x => x.id === id);
      if (!item) return;
      const amount = consignmentAmountDue(item);
      if (!(amount > 0)) { showToast('Bu kayıtta alınacak ödeme yok.'); return; }
      const previousState = structuredClone(state);
      HasatLogic.setConsignmentPaid(item, HasatLogic.consignmentMoney(item).paid + amount);
      if (!saveState()) { state = previousState; refreshDealerViews(); return; }
      refreshDealerViews();
      showToast('Bayi ödemesi alındı olarak kaydedildi: ' + fmtTRY(amount) + '.');
    }
    function renderConsignments() {
      const el = document.getElementById('consList');
      if (!el) return;
      const directSales = (state.orders || []).filter(o => o.dealerSale).map(o => {
        const lines = orderLinesOf(o);
        const products = lines.map(line => escapeHtml(line.product || o.product || '-') + (line.pkg ? ' · ' + escapeHtml(line.pkg) : '') + ' · ' + fmtNum(line.qty) + ' ' + (line.qtyUnit || ((line.product || o.product) === 'Zeytinyağı' ? 'L' : 'kg')) + ' · ' + fmtTRY(Number(line.unitPrice)||0)).join(' / ');
        return '<li class="py-3 flex flex-wrap items-center justify-between gap-3"><div class="min-w-0"><p class="font-semibold">' + escapeHtml(o.dealerName || o.customer) + ' · Net bayi satışı</p><p class="text-xs text-[#60675e]">' + products + '</p><p class="text-xs text-[#60675e]">Tarih: ' + escapeHtml(fmtDate(o.orderDate || '—')) + ' · Teslim: ' + escapeHtml(o.delivery || '-') + ' · Tutar: <strong>' + fmtTRY(Number(o.saleTotal)||0) + '</strong> · Ödeme: <strong>' + escapeHtml(o.payment || 'Ödenmedi') + '</strong>' + (o.paymentTerm === 'Vadeli' ? ' · Vade: ' + escapeHtml(fmtDate(o.dueDate || 'Tarih yok')) : '') + '</p></div><div class="cons-actions text-xs">' + (o.payment === 'Ödendi' ? '<span class="px-2.5 py-1 rounded-lg bg-olive-50 text-olive-800">Ödendi</span>' : '<button type="button" data-dealer-direct-paid="' + escapeHtml(o.id) + '" class="px-2.5 py-1 rounded-lg border border-olive-200 text-olive-800 hover:bg-olive-50">Ödeme Alındı</button>') + '<button type="button" data-dealer-direct-edit="' + escapeHtml(o.id) + '" class="px-2.5 py-1 rounded-lg border border-[#dcd9cf] hover:bg-[#f2f0ea]">Düzelt</button><button type="button" data-dealer-direct-delete="' + escapeHtml(o.id) + '" class="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50">Sil</button></div></li>';
      }).join('');
      const consignmentRows = (state.consignments || []).map(c => {
        const remaining = Math.max(0, (Number(c.sentQty) || 0) - (Number(c.soldQty) || 0) - (Number(c.returnedQty) || 0));
        const qtyUnit = consignmentSaleUnit(c), money = HasatLogic.consignmentMoney(c), counted = HasatLogic.countsAsSale(c), sold = Number(c.soldQty) || 0;
        const estimated = counted && HasatLogic.consignmentRecords(c, state).sales.some(sale => sale.costEstimated);
        const moneyText = sold > 0 && !counted ? 'Bu satış ciroya katılmıyor.'
          : [sold > 0 ? 'Satış: <strong>' + fmtTRY(money.soldValue) + '</strong> (ciroda)' : '', money.paid > 0 ? 'Alınan: <strong>' + fmtTRY(money.paid) + '</strong>' : '',
            money.due > 0 ? 'Kalan alacak: <strong>' + fmtTRY(money.due) + '</strong>' : '', money.ahead > 0 ? 'Satılandan fazla alınan: ' + fmtTRY(money.ahead) : ''].filter(Boolean).join(' · ');
        const payButton = counted && consignmentAmountDue(c) > 0 ? '<button type="button" data-cons-paid="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-olive-200 text-olive-800 hover:bg-olive-50">Ödeme Alındı</button>'
          : counted && c.historicalRecovered !== true ? '<span class="px-2.5 py-1 rounded-lg bg-olive-50 text-olive-800">Ödendi</span>' : '';
        return `<li class="py-3 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="font-semibold">${escapeHtml(c.partner)} · ${escapeHtml(c.product)}</p>
            <p class="text-xs text-[#60675e]">${escapeHtml(c.package || 'Ambalajsız')} · ${Number(c.packageCount)||0} adet · Verilen: ${fmtNum(c.sentQty, 3)} ${qtyUnit} · Birim: ${fmtTRY(Number(c.unitPrice)||0)} / ${qtyUnit} · Toplam: ${fmtTRY(Number(c.total)||0)}</p>
            <p class="text-xs text-[#60675e]">Teslim: ${escapeHtml(fmtDate(c.date || '—'))} · ${escapeHtml(c.paymentTerm || 'Peşin')} · ${c.paymentTerm === 'Vadeli' ? 'Vade: ' + escapeHtml(fmtDate(c.dueDate || 'Tarih yok')) + ' · ' : ''}Ödeme: <strong>${escapeHtml(counted ? money.status : c.payment || 'Ödenmedi')}</strong> · Satılan: <strong>${fmtNum(c.soldQty, 3)} ${qtyUnit}</strong> · İade: ${fmtNum(c.returnedQty, 3)} ${qtyUnit} · Kalan: <strong>${fmtNum(remaining, 3)} ${qtyUnit}</strong></p>
            ${moneyText ? `<p class="text-xs text-[#60675e]">${moneyText}</p>` : ''}
            ${estimated ? '<p class="mt-1 text-xs text-[#536b58]">Stok partisi kayıtlı olmadığı için ürün maliyeti alış ortalamasıyla hesaplandı.</p>' : ''}
            ${c.historicalRecovered === true ? '<p class="mt-1 text-xs text-[#536b58]">Geçmiş işlem kaydı, stok miktarı değiştirilmeden geri yüklendi.</p>' : ''}
          </div>
          <div class="cons-actions text-xs">
            ${c.historicalRecovered === true
              ? '<span class="rounded-lg bg-[#eef3ed] px-2.5 py-1 font-semibold text-[#426149]">Geçmişten kurtarıldı · Tamamlandı</span>' + (sold > 0 ? '<button type="button" data-cons-count="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-olive-200 text-olive-800 hover:bg-olive-50">' + (counted ? 'Ciroya katma' : 'Ciroya kat') + '</button>' : '') + payButton
              : payButton + '<button type="button" data-cons-sold="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-olive-200 text-olive-800 hover:bg-olive-50">Satış Miktarını Gir</button><button type="button" data-cons-edit="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-[#dcd9cf] hover:bg-[#f2f0ea]">Düzelt</button><button type="button" data-cons-return="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-[#dcd9cf] hover:bg-[#f2f0ea]">Kalanı İade Al</button><button type="button" data-cons-delete="' + escapeHtml(c.id) + '" class="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50">Sil</button>'}
          </div>
        </li>`;
      }).join('');
      el.innerHTML = (directSales + consignmentRows) || '<li class="py-3 text-xs text-[#60675e]">Henüz bayi net satışı veya konsinye kaydı yok.</li>';
    }

    function syncConsignmentPaymentFields() {
      const credit = document.getElementById('consPaymentTerm').value === 'Vadeli';
      document.getElementById('consDueDateWrap').classList.toggle('hidden', !credit);
      document.getElementById('consDueDate').required = credit;
      if (!credit) document.getElementById('consDueDate').value = '';
    }
    document.getElementById('consPaymentTerm').addEventListener('change', syncConsignmentPaymentFields);
    document.getElementById('consProduct').addEventListener('change', syncConsignmentForm);
    document.getElementById('consPackage').addEventListener('change', syncConsignmentForm);
    document.getElementById('consPackageCount').addEventListener('input', updateConsignmentTotals);
    document.getElementById('consQty').addEventListener('input', updateConsignmentTotals);
    document.getElementById('consUnitPrice').addEventListener('input', updateConsignmentTotals);
    document.getElementById('consForm').addEventListener('submit', e => {
      e.preventDefault();
      const partner = document.getElementById('consPartner').value.trim();
      const product = document.getElementById('consProduct').value;
      const packageLabel = document.getElementById('consPackage').value || '';
      const packageCount = Math.max(0, Number(document.getElementById('consPackageCount').value)||0);
      const sentQty = Math.max(0, Number(document.getElementById('consQty').value)||0);
      const unitPrice = Math.max(0, Number(document.getElementById('consUnitPrice').value)||0);
      const total = Number((sentQty * unitPrice).toFixed(2));
      const payment = document.getElementById('consPayment').value;
      const paymentTerm = document.getElementById('consPaymentTerm').value;
      const dueDate = document.getElementById('consDueDate').value || '';
      const date = document.getElementById('consDate').value || HasatLogic.toLocalDateKey(new Date());
      const selectedPackageDefinition = productPackageDefinition(product, packageLabel);
      const packageChoiceRequired = productPackageDefinitions(product).some(item => item.isPackaging !== false);
      const packageRequiresCount = !!packageLabel && packageLabel !== 'Ambalajsız' &&
        (selectedPackageDefinition ? selectedPackageDefinition.isPackaging !== false : true);
      const packageSelectionInvalid = (packageChoiceRequired && !packageLabel) ||
        (packageRequiresCount && packageCount <= 0);
      const saleMode = document.getElementById('consSaleMode').value;
      if (saleMode === 'direct') {
        if (editingOrderId) { showToast('Bir sipariş düzenleniyor. Önce onu kaydedin veya "Vazgeç" deyin; bayi satışı kaydedilmedi.'); return; }
        if (!partner || sentQty <= 0 || unitPrice <= 0 || (paymentTerm === 'Vadeli' && !dueDate) || packageSelectionInvalid) {
          showToast('Bayi, miktar, ambalaj, fiyat ve vade bilgilerini kontrol edin.'); return;
        }
        const definition = productCatalogEntry(product);
        if (!definition) { showToast('Seçilen ürün aktif katalogda bulunamadı.'); return; }
        let buyer = (state.customers || []).find(x => String(x.name || '').trim().toLocaleLowerCase('tr-TR') === partner.toLocaleLowerCase('tr-TR'));
        if (!buyer) { buyer = { id: 'c_' + Date.now(), name: partner, note: 'Bayi' }; state.customers.push(buyer); dealerSaleNewBuyerId = buyer.id; }
        renderCustomerSelect(partner);
        document.getElementById('orderCustomer').value = partner;
        document.getElementById('orderNote').value = 'Bayi net satışı';
        document.getElementById('orderPayment').value = payment;
        document.getElementById('orderShipping').value = '0';
        document.getElementById('orderDate').value = date;
        document.getElementById('orderDeliveryDate').value = date;
        const listPrice = getOrderListUnitPrice(product, packageLabel, sentQty) || unitPrice;
        draftOrderLines = [{
          product, productId: definition.id, qty: Number(sentQty.toFixed(3)), qtyUnit: definition.saleUnit,
          pkg: productPackageNames(product).length ? packageLabel : '', unitPrice,
          listUnitPriceSnapshot: listPrice, discountPct: listPrice > 0 ? Math.max(0, (listPrice-unitPrice)/listPrice*100) : 0
        }];
        dealerDirectSaleMeta = { dealerSale: true, dealerName: partner, paymentTerm, dueDate: paymentTerm === 'Vadeli' ? dueDate : '' };
        renderDraftOrderLines();
        // Kayıt olmazsa asıl neden (ör. yetersiz stok) bildirimde kalsın.
        document.getElementById('toast').textContent = '';
        document.getElementById('orderForm').requestSubmit();
        if (!orderMergeOpen) settleDealerSale(DEALER_SALE_FAILED);
        return;
      }
      if (!partner || sentQty <= 0 || unitPrice <= 0 || (paymentTerm === 'Vadeli' && !dueDate) || packageSelectionInvalid) {
        showToast('Bayi, miktar, ambalaj ve birim fiyat bilgilerini kontrol edin.');
        return;
      }
      const definition = productCatalogEntry(product);
      if (!definition) { showToast('Konsinye için aktif ürün seçilmelidir.'); return; }
      const selectedPackage = productPackageDefinition(definition.id, packageLabel);
      const packageIsPackaging = packageLabel && packageLabel !== 'Ambalajsız' &&
        !(selectedPackage && selectedPackage.isPackaging === false);
      const packageIsReturnable = !!(selectedPackage && selectedPackage.returnable) ||
        HasatLogic.isReturnableContainer(packageLabel);
      if (packageIsReturnable) {
        showToast('İade edilebilir ambalajlı konsinye henüz fiziksel varlık takibine bağlı değil. Bu ambalaj türünü sipariş teslimatında kullanın.');
        return;
      }
      const packageStockRequired = packageIsPackaging ? packageCount : 0;
      if (packageStockRequired > 0 && (Number(state.pkgStock?.[packageLabel]) || 0) < packageStockRequired) {
        showToast(packageLabel + ' ambalaj stoğu yetersiz.'); return;
      }
      const saleFactor = Number(definition.id === 'prd_oil' ? state.oilKgPerLiter : definition.saleToStockFactor) || 1;
      const conversionContext = { product, productId: definition.id, saleToStockFactorSnapshot: saleFactor };
      const previousState = structuredClone(state);
      const stockQty = consignmentStockQuantity(conversionContext, sentQty);
      const stockMovements = [];
      if (!applyFifoStockDelta(definition.id, stockQty, -1, stockMovements)) {
        showToast('Konsinye çıkışı yapılamadı; yeterli stok bulunmuyor.');
        return;
      }
      if (packageStockRequired > 0) {
        state.pkgStock[packageLabel] = Math.max(0, (Number(state.pkgStock[packageLabel]) || 0) - packageStockRequired);
      }
      state.consignments = state.consignments || [];
      state.consignments.unshift({
        id: 'cn_' + Date.now(), partner, product, productId: definition.id, package: packageLabel,
        packageCount: packageStockRequired, sentQty, stockQty, qtyUnit: definition.saleUnit,
        saleUnitSnapshot: definition.saleUnit, saleToStockFactorSnapshot: saleFactor, stockUnitSnapshot: definition.stockUnit,
        stockMovements, stockMovementsComplete: true, returnedStockMovements: [],
        unitPrice, total, payment, paymentTerm, dueDate, date, soldQty: 0, returnedQty: 0, returnedPackageCount: 0, packageStockDeducted: packageStockRequired > 0,
        ...(packageStockRequired > 0 && Number(state.pkgCosts?.[packageLabel]) > 0 ? { packageUnitCostSnapshot: Number(state.pkgCosts[packageLabel]) } : {}),
        sales: [], payments: payment === 'Ödendi' ? [{ id: 'pay_' + Date.now(), date, amount: total }] : [],
        createdAt: new Date().toISOString()
      });
      if (!saveState()) { state = previousState; refreshDealerViews(); return; }
      refreshDealerViews();
      e.target.reset();
      document.getElementById('consDate').value = HasatLogic.toLocalDateKey(new Date());
      document.getElementById('consPackageCount').value = '1';
      syncConsignmentPaymentFields();
      syncConsignmentForm();
      showToast('Konsinye çıkışı kaydedildi; ürün en eski partiden düşüldü.');
    });
    /* Bayi net satışını düzeltme: yanıtlar sipariş formuna yazılır, stok, ambalaj, tutar ve tahsilat
       siparişin kendi düzenleme akışında hesaplanır. */
    function dealerSaleLine(line, order) {
      const product = line.product || order.product, reference = line.productId || product;
      const definition = productCatalogEntry(reference, { includeArchived: true });
      const choices = definition && definition.id === 'prd_walnut' ? [] : productPackageDefinitions(reference).map(item => item.name);
      const current = line.pkg || (choices.length ? 'Ambalajsız' : '');
      if (choices.length && !choices.includes(current)) choices.unshift(current);
      const unit = line.qtyUnit || (definition ? definition.saleUnit : productSaleUnit(product));
      const capacity = name => {
        const pkg = productPackageDefinition(reference, name, { includeInactive: true });
        if (!name || name === 'Ambalajsız' || isAutoBag(definition, name) || !pkg || pkg.isPackaging === false || !(Number(pkg.capacity) > 0)) return 0;
        return HasatProductCatalog.convertQuantityUnit(Number(pkg.capacity), pkg.unit || unit, unit);
      };
      return { product, reference, choices, unit, capacity, pkg: current, qty: Number(line.qty) || Number(order.qty) || 0, unitPrice: Number(line.unitPrice) || 0 };
    }
    function editDealerSale(id) {
      const order = (state.orders || []).find(x => x.id === id && x.dealerSale);
      if (!order) return;
      if (editingOrderId) { showToast('Bir sipariş düzenleniyor. Önce onu kaydedin veya "Vazgeç" deyin.'); return; }
      const rows = orderLinesOf(order).map(line => dealerSaleLine(line, order)), many = rows.length > 1, paid = getOrderCollected(order);
      const chosen = (row, i, values) => row.choices.length > 1 ? row.choices[Number(values['pkg' + i]) - 1] : row.pkg;
      const pick = (labels, index) => ({ type: 'select', value: Math.max(0, index) + 1, options: () => labels.map((label, i) => ({ value: i + 1, label })) });
      editWithDialog({
        title: 'Bayi satışını düzelt', submitLabel: 'Düzeltmeyi uygula',
        intro: orderProductsText(order) + '. Eski ambalaj ve ürün stoğa döner, yenisi stoktan düşer.',
        fields: [
          { key: 'partner', label: 'Bayi / yer adı', value: order.dealerName || order.customer || '' },
          { key: 'date', label: 'Teslim tarihi', type: 'date', value: order.orderDate || (order.createdAt || '').slice(0, 10) },
          ...rows.flatMap((row, i) => {
            const first = many ? { section: (i + 1) + '. ' + row.product } : {}, packed = values => row.capacity(chosen(row, i, values)) > 0, choose = row.choices.length > 1;
            return [
              ...(choose ? [{ key: 'pkg' + i, ...first, label: 'Ambalaj', ...pick(row.choices, row.choices.indexOf(row.pkg)) }] : []),
              { key: 'count' + i, label: 'Ambalaj adedi', type: 'number', min: 1, step: () => 1, value: row.capacity(row.pkg) > 0 ? Math.ceil(row.qty / row.capacity(row.pkg) - 0.0000001) : 1, visible: packed },
              { key: 'qty' + i, label: 'Miktar (' + row.unit + ')', type: 'number', value: row.qty, visible: values => !packed(values) },
              { key: 'price' + i, ...(choose ? {} : first), label: 'Birim fiyat (₺/' + row.unit + ')', type: 'number', value: row.unitPrice }
            ];
          }),
          { key: 'term', ...(many ? { section: 'Ödeme' } : {}), label: 'Ödeme anlaşması', ...pick(['Peşin', 'Vadeli'], order.paymentTerm === 'Vadeli' ? 1 : 0) },
          { key: 'due', label: 'Vade tarihi', type: 'date', value: order.dueDate || '', visible: values => values.term === '2' },
          { key: 'payment', label: 'Bayiden alınan ödeme', ...pick(['Alınmadı', 'Ödendi', 'Tutarı yazacağım'], ['Ödenmedi', 'Ödendi', 'Kısmen Ödendi'].indexOf(order.payment)) },
          { key: 'paid', label: 'Alınan toplam (₺)', type: 'number', value: paid, visible: values => values.payment === '3' }
        ]
      }, ask => applyDealerSaleEdit(id, ask));
    }
    function applyDealerSaleEdit(id, ask) {
      const order = (state.orders || []).find(x => x.id === id && x.dealerSale);
      if (!order) { showToast('Bu bayi satışı artık yok; değişiklik uygulanmadı.'); return; }
      const savedDate = order.orderDate || (order.createdAt || '').slice(0, 10), read = (...question) => String(ask(...question) ?? '').trim();
      const partner = read('Bayi / yer adı:', order.dealerName || order.customer || '', 'partner');
      const date = read('Teslim tarihi (YYYY-AA-GG):', savedDate, 'date');
      if (!partner || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { showToast('Bayi adı veya tarih geçersiz.'); return; }
      const lines = [];
      for (const [i, line] of orderLinesOf(order).entries()) {
        const row = dealerSaleLine(line, order);
        const pkg = row.choices.length > 1
          ? row.choices[Number(read('Ambalajı seçin:\n' + row.choices.map((name, n) => (n + 1) + '. ' + name).join('\n'), String(Math.max(0, row.choices.indexOf(row.pkg)) + 1), 'pkg' + i)) - 1] : row.pkg;
        if (pkg === undefined) { showToast('Geçersiz ambalaj seçimi.'); return; }
        const capacity = row.capacity(pkg);
        let qty = row.qty;
        if (capacity > 0) {
          const before = pkg === row.pkg ? Math.ceil(row.qty / capacity - 0.0000001) : 0;
          const count = parseDecimal(read('Ambalaj adedi:', String(before || 1), 'count' + i));
          if (!Number.isInteger(count) || count < 1) { showToast('Ambalaj adedi en az 1 olmalı.'); return; }
          if (count !== before) qty = Number((count * capacity).toFixed(3));
        } else qty = parseDecimal(read('Miktar (' + row.unit + '):', String(row.qty), 'qty' + i));
        const unitPrice = parseDecimal(read('Birim fiyat (₺):', String(row.unitPrice), 'price' + i));
        if (!(qty > 0) || !(unitPrice > 0) || !Number.isFinite(qty * unitPrice)) { showToast('Miktar ve birim fiyat sıfırdan büyük olmalı.'); return; }
        lines.push({ pkg, qty, unitPrice, changed: pkg !== row.pkg || qty !== row.qty || unitPrice !== row.unitPrice });
      }
      const term = read('Ödeme anlaşması: 1 = Peşin, 2 = Vadeli', order.paymentTerm === 'Vadeli' ? '2' : '1', 'term');
      const dueDate = term === '2' ? read('Vade tarihi (YYYY-AA-GG):', order.dueDate || '', 'due') : '';
      if (!['1', '2'].includes(term) || (term === '2' && !dueDate)) { showToast('Vade tarihi girin.'); return; }
      const payment = { 1: 'Ödenmedi', 2: 'Ödendi', 3: 'Kısmen Ödendi' }[read('Ödeme durumu: 1 = Ödenmedi, 2 = Ödendi, 3 = Tutarı yaz', { 'Ödendi': '2', 'Kısmen Ödendi': '3' }[order.payment] || '1', 'payment')];
      if (!payment) { showToast('Ödeme durumunu seçin.'); return; }
      const paid = payment === 'Kısmen Ödendi' ? parseDecimal(read('Alınan toplam (₺):', String(getOrderCollected(order)), 'paid')) : 0;
      if (editingOrderId) { showToast('Bir sipariş düzenleniyor. Önce onu kaydedin veya "Vazgeç" deyin.'); return; }
      if (!loadOrderIntoForm(order)) return;
      let buyer = customerRecordOf(partner);
      if (!buyer) { buyer = { id: 'c_' + Date.now(), name: partner, note: 'Bayi' }; state.customers = [...(state.customers || []), buyer]; dealerSaleNewBuyerId = buyer.id; }
      renderCustomerSelect(buyer.name);
      document.getElementById('orderCustomer').value = buyer.name;
      if (date !== savedDate) { document.getElementById('orderDate').value = date; document.getElementById('orderDeliveryDate').value = date; }
      document.getElementById('orderPayment').value = payment;
      document.getElementById('orderCollectedAmount').value = String(paid);
      syncOrderPaymentForm();
      draftOrderLines = draftOrderLines.map((line, i) => {
        const { changed, ...next } = lines[i];
        if (!changed) return line;
        const listPrice = getOrderListUnitPrice(line.product, next.pkg, next.qty) || next.unitPrice;
        return { ...line, ...next, listUnitPriceSnapshot: listPrice, discountPct: listPrice > 0 ? Math.max(0, (listPrice - next.unitPrice) / listPrice * 100) : 0 };
      });
      dealerDirectSaleMeta = { dealerSale: true, dealerName: buyer.name, paymentTerm: term === '2' ? 'Vadeli' : 'Peşin', dueDate };
      renderDraftOrderLines();
      document.getElementById('toast').textContent = '';
      document.getElementById('orderForm').requestSubmit();
      const saved = !dealerDirectSaleMeta;
      if (!saved) setOrderEditMode(null);
      settleDealerSale(DEALER_EDIT_FAILED);
      return saved;
    }
    function consignmentEditPackages(c, definition) {
      const definitions = productPackageDefinitions(definition.id);
      const choices = definitions.map(item => item.name);
      if (c.package && !choices.includes(c.package)) choices.unshift(c.package);
      if (choices.length && !choices.includes('Ambalajsız')) choices.push('Ambalajsız');
      const selectable = choices.length > 1 && (definitions.some(item => item.isPackaging !== false) || Boolean(c.package));
      return { choices, selectable };
    }
    function editConsignment(c) {
      const definition = productCatalogEntry(c.productId || c.product, { includeArchived: true });
      if (!definition) { showToast('Konsinye ürün tanımı bulunamadı; kayıt değiştirilemedi.'); return; }
      const unit = consignmentSaleUnit(c), { choices, selectable } = consignmentEditPackages(c, definition), money = HasatLogic.consignmentMoney(c);
      const packed = values => {
        const name = selectable ? choices[Number(values.package) - 1] : (c.package || '');
        const pkg = (definition.packages || []).find(item => item.name === name);
        return !!name && name !== 'Ambalajsız' && !isAutoBag(definition, name) && !(pkg && pkg.isPackaging === false) && ((pkg && Number(pkg.capacity) > 0) || HasatLogic.knownPackageCapacity(name) > 0);
      };
      const pick = (labels, current) => ({ type: 'select', value: Math.max(0, labels.indexOf(current)) + 1, options: () => labels.map((label, i) => ({ value: i + 1, label })) });
      editWithDialog({
        title: 'Konsinye kaydını düzelt',
        intro: c.product + '. Verilen miktar değişirse aradaki fark stoktan düşülür veya stoğa geri alınır.',
        submitLabel: 'Düzeltmeyi uygula',
        fields: [
          { key: 'partner', label: 'Bayi / yer adı', value: c.partner || '' },
          { key: 'date', label: 'Teslim tarihi', type: 'date', value: c.date || '' },
          ...(selectable ? [{ key: 'package', label: 'Ambalaj', ...pick(choices, c.package || 'Ambalajsız') }] : []),
          { key: 'count', label: 'Ambalaj adedi', type: 'number', min: 1, step: () => 1, value: Number(c.packageCount) || 1, visible: packed },
          { key: 'qty', label: 'Verilen miktar (' + unit + ')', type: 'number', value: Number(c.sentQty) || 0, visible: values => !packed(values) },
          { key: 'sold', label: 'Bugüne kadar satılan (' + unit + ')', type: 'number', value: Number(c.soldQty) || 0 },
          { key: 'price', label: 'Birim fiyat (₺/' + unit + ')', type: 'number', value: Number(c.unitPrice) || 0 },
          { key: 'term', label: 'Ödeme anlaşması', ...pick(['Peşin', 'Vadeli'], c.paymentTerm) },
          { key: 'due', label: 'Vade tarihi', type: 'date', value: c.dueDate || '', visible: values => values.term === '2' },
          { key: 'payment', label: 'Bayiden alınan ödeme', ...pick(['Ödenmedi', 'Ödendi', 'Kısmen Ödendi'], money.status), options: () => ['Alınmadı', 'Ödendi', 'Tutarı yazacağım'].map((label, i) => ({ value: i + 1, label })) },
          { key: 'paid', label: 'Alınan toplam (₺)', type: 'number', value: money.paid, visible: values => values.payment === '3' },
          { key: 'counted', label: 'Bayi satışı ciroya katılsın mı?', type: 'select', value: HasatLogic.countsAsSale(c) ? 1 : 2,
            options: () => [{ value: 1, label: 'Evet' }, { value: 2, label: 'Hayır, sipariş olarak da girdim' }] }
        ]
      }, ask => applyConsignmentEdit(c, ask));
    }
    // Reddedilen işlem veya eşitleme durumu yeniler; açık kalan pencere kaydın güncel hâline yazmalıdır.
    function currentConsignment(c) {
      const current = (state.consignments || []).find(x => x.id === c.id);
      if (!current) showToast('Bu konsinye kaydı artık yok; değişiklik uygulanmadı.');
      return current;
    }
    function applyConsignmentEdit(source, ask) {
      const c = currentConsignment(source);
      if (!c) return;
      const previousState = structuredClone(state);
      const partner = ask('Bayi / yer adı:', c.partner || '', 'partner');
      if (partner === null) return;
      const date = ask('Konsinye tarihi (YYYY-AA-GG):', c.date || '', 'date');
      if (date === null) return;
      const definition = productCatalogEntry(c.productId || c.product, { includeArchived: true });
      if (!definition) { showToast('Konsinye ürün tanımı bulunamadı; kayıt değiştirilemedi.'); return; }
      const unit = consignmentSaleUnit(c);
      let packageLabel = c.package || '';
      let packageCount = Number(c.packageCount) || 0;
      let sentQty = Number(c.sentQty) || 0;
      const packageDefinitions = productPackageDefinitions(definition.id);
      const { choices: packageChoices, selectable } = consignmentEditPackages(c, definition);
      if (selectable) {
        const currentIndex = Math.max(0, packageChoices.indexOf(packageLabel || 'Ambalajsız'));
        const selected = ask('Ambalajı seçin:\n' + packageChoices.map((x,i) => (i+1) + '. ' + x).join('\n'), String(currentIndex + 1), 'package');
        if (selected === null) return;
        const choiceIndex = Number(selected) - 1;
        if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= packageChoices.length) {
          showToast('Geçersiz ambalaj seçimi.'); return;
        }
        packageLabel = packageChoices[choiceIndex];
      }
      const packageDefinition = packageDefinitions.find(item => item.name === packageLabel) ||
        (definition.packages || []).find(item => item && item.name === packageLabel) || null;
      const isUnpackaged = !packageLabel || packageLabel === 'Ambalajsız' ||
        (packageDefinition && packageDefinition.isPackaging === false);
      const isReturnablePackage = !!(packageDefinition && packageDefinition.returnable) ||
        HasatLogic.isReturnableContainer(packageLabel);
      if (isReturnablePackage) {
        showToast('İade edilebilir ambalajlı konsinye henüz fiziksel varlık takibine bağlı değil. Kayıt düzenlenmedi.');
        return;
      }
      const packageCapacity = !isUnpackaged && packageDefinition && Number(packageDefinition.capacity) > 0
        ? HasatProductCatalog.convertQuantityUnit(
          Number(packageDefinition.capacity), packageDefinition.unit || unit, unit
        )
        : (!isUnpackaged ? HasatLogic.knownPackageCapacity(packageLabel) || 0 : 0);
      const autoBag = isAutoBag(definition, packageLabel);
      if (isUnpackaged || autoBag || !packageCapacity) {
        const qtyInput = ask('Miktar (' + unit + '):', String(sentQty), 'qty');
        if (qtyInput === null) return;
        sentQty = parseDecimal(qtyInput);
        packageCount = 0;
        if (isUnpackaged) packageLabel = packageLabel || 'Ambalajsız';
        if (!Number.isFinite(sentQty) || sentQty <= 0) { showToast('Miktar sıfırdan büyük olmalı.'); return; }
        if (autoBag) packageCount = autoBagCount(definition, sentQty);
      } else {
        const countInput = ask('Ambalaj adedi:', String(packageCount || 1), 'count');
        if (countInput === null) return;
        packageCount = parseDecimal(countInput);
        if (!Number.isInteger(packageCount) || packageCount < 1) { showToast('Ambalaj adedi en az 1 olmalı.'); return; }
        sentQty = Number((packageCount * packageCapacity).toFixed(3));
      }
      const soldInput = ask('Bayinin bugüne kadar sattığı toplam miktar (' + unit + '):', String(Number(c.soldQty) || 0), 'sold');
      if (soldInput === null) return;
      const soldQty = parseDecimal(soldInput);
      if (!Number.isFinite(soldQty) || soldQty < 0 || sentQty + 0.000001 < soldQty + (Number(c.returnedQty)||0)) {
        showToast('Satılan + iade edilen miktar, verilen miktarı aşamaz.'); return;
      }
      const priceInput = ask('Birim fiyat (₺):', String(c.unitPrice || 0), 'price');
      if (priceInput === null) return;
      const unitPrice = parseDecimal(priceInput);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) { showToast('Birim fiyat sıfırdan büyük olmalı.'); return; }
      const termInput = ask('Ödeme anlaşması: 1 = Peşin, 2 = Vadeli', c.paymentTerm === 'Vadeli' ? '2' : '1', 'term');
      if (termInput === null) return;
      if (!['1','2'].includes(termInput.trim())) { showToast('Ödeme anlaşması için 1 veya 2 girin.'); return; }
      const dueInput = termInput.trim() === '2' ? ask('Vade tarihi (YYYY-AA-GG):', c.dueDate || '', 'due') : '';
      if (termInput.trim() === '2' && !dueInput) { showToast('Vade tarihi girin.'); return; }
      const moneyBefore = HasatLogic.consignmentMoney(c);
      const paymentInput = ask('Ödeme durumu: 1 = Ödenmedi, 2 = Ödendi, 3 = Tutarı yaz', { 'Ödendi': '2', 'Kısmen Ödendi': '3' }[moneyBefore.status] || '1', 'payment');
      if (paymentInput === null) return;
      if (!['1','2','3'].includes(paymentInput.trim())) { showToast('Ödeme durumu için 1, 2 veya 3 girin.'); return; }
      const netTotal = Number((Math.max(0, sentQty - (Number(c.returnedQty) || 0)) * unitPrice).toFixed(2));
      const paidInput = paymentInput.trim() === '3' ? parseDecimal(ask('Alınan toplam (₺):', String(moneyBefore.paid), 'paid')) : 0;
      if (!Number.isFinite(paidInput) || paidInput < 0 || (paidInput > netTotal + 0.005 && paidInput > moneyBefore.paid + 0.005)) {
        showToast('Alınan ödeme, bayideki ürünün toplam bedelini (' + fmtTRY(netTotal) + ') aşamaz.'); return;
      }
      const countedInput = String(ask('Bayi satışı ciroya katılsın mı? 1 = Evet, 2 = Hayır', HasatLogic.countsAsSale(c) ? '1' : '2', 'counted') || '').trim();
      const saleFactorSnapshot = Number(c.saleToStockFactorSnapshot) > 0
        ? Number(c.saleToStockFactorSnapshot)
        : (definition.id === 'prd_oil' && !c.productId
          ? Number(state.oilKgPerLiter) || Number(definition.saleToStockFactor) || 1
          : Number(definition.saleToStockFactor) || 1);
      const conversionRecord = {
        ...c, productId: c.productId || definition.id,
        saleUnitSnapshot: c.saleUnitSnapshot || unit,
        saleToStockFactorSnapshot: saleFactorSnapshot
      };
      const oldStockQty = c.stockQty !== null && c.stockQty !== undefined && c.stockQty !== '' &&
        Number.isFinite(Number(c.stockQty))
        ? Number(c.stockQty) : consignmentStockQuantity(conversionRecord, Number(c.sentQty) || 0);
      const newStockQty = consignmentStockQuantity(conversionRecord, sentQty);
      const soldAndReturned = Number((Math.max(0, Number(c.soldQty)||0) + Math.max(0, Number(c.returnedQty)||0)).toFixed(3));
      if (sentQty + 0.000001 < soldAndReturned) {
        showToast('Verilen miktar, satılmış ve iade edilmiş miktarın altına düşemez.'); return;
      }
      const oldRemainingQty = Math.max(0, (Number(c.sentQty)||0) - soldAndReturned);
      const newRemainingQty = Math.max(0, sentQty - soldAndReturned);
      const oldRemainingStockQty = consignmentStockQuantity(conversionRecord, oldRemainingQty);
      const newRemainingStockQty = consignmentStockQuantity(conversionRecord, newRemainingQty);
      const delta = Number((newRemainingStockQty - oldRemainingStockQty).toFixed(6));
      if (c.stockMovementsComplete === true) {
        const outstandingMovements = getConsignmentOutstandingMovements(c);
        const outstandingTotal = Array.isArray(outstandingMovements)
          ? outstandingMovements.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;
        if (!outstandingMovements || Math.abs(outstandingTotal - oldRemainingStockQty) > 0.002) {
          showToast('Konsinye stok hareketleri satılmamış/iade edilmemiş miktarla uyuşmuyor. Veri güvenliği için düzeltme durduruldu.'); return;
        }
        if (delta > 0) {
          const addedMovements = [];
          if (!applyFifoStockDelta(c.productId || definition.id || c.product, delta, -1, addedMovements)) {
            showToast('Miktar artırılamadı; yeterli stok bulunmuyor.'); return;
          }
          c.stockMovements = [...c.stockMovements, ...addedMovements];
        } else if (delta < 0) {
          const restoreQty = Number(Math.abs(delta).toFixed(3));
          const split = HasatLogic.splitStockMovements(outstandingMovements, restoreQty, true);
          const retainedLedger = split && HasatLogic.subtractStockMovements(c.stockMovements, split.taken);
          if (!split || !split.taken.length || !retainedLedger ||
              !restoreOrderStockMovements(split.taken)) {
            state = previousState; showToast('Parti dağılımı güvenle düzeltilemedi; işlem geri alındı.'); return;
          }
          c.stockMovements = retainedLedger;
        }
      } else {
        // Legacy rows have no reliable source-batch ledger. Adjust only the
        // still-outstanding quantity; do not fabricate historical batch links.
        if (delta > 0 && !applyFifoStockDelta(c.productId || definition.id || c.product, delta, -1)) {
          showToast('Miktar artırılamadı; yeterli stok bulunmuyor.'); return;
        }
        if (delta < 0 && !applyFifoStockDelta(c.productId || definition.id || c.product, Math.abs(delta), 1)) {
          state = previousState; showToast('Stok düzeltmesi yapılamadı.'); return;
        }
      }
      const oldPackage = String(c.package || '');
      const oldPackageStockCount = consignmentPackageStockCount(c);
      const newPackageStockCount = !isUnpackaged && !isReturnablePackage ? packageCount : 0;
      // Bayiden geri alınmış ambalaj zaten stoktadır; ne ikinci kez eklenir ne de yeniden düşülür.
      const oldReturnedPackages = Math.min(oldPackageStockCount, Math.max(0, Number(c.returnedPackageCount) || 0));
      const newReturnedPackages = oldPackage === packageLabel ? Math.min(oldReturnedPackages, newPackageStockCount)
        : (newPackageStockCount > 0 ? Math.floor((Number(c.returnedQty) || 0) * newPackageStockCount / sentQty + 0.0000001) : 0);
      const deltaCount = (newPackageStockCount - newReturnedPackages) - (oldPackage === packageLabel ? oldPackageStockCount - oldReturnedPackages : 0);
      if (deltaCount > 0 && (Number(state.pkgStock[packageLabel]) || 0) < deltaCount) {
        const available = Number(previousState.pkgStock?.[packageLabel]) || 0;
        state = previousState; showToast(packageLabel + ' stoğu yetersiz: ' + fmtNum(deltaCount) + ' adet gerekiyor, stokta ' + fmtNum(available) + ' var. Önce Ambalaj bölümünden alımını girin; düzeltme uygulanmadı.'); return;
      }
      if (oldPackage !== packageLabel && oldPackageStockCount - oldReturnedPackages > 0) {
        state.pkgStock[oldPackage] = (Number(state.pkgStock[oldPackage]) || 0) + oldPackageStockCount - oldReturnedPackages;
      }
      const packageUnitCost = Number((state.pkgCosts || {})[packageLabel]) || 0;
      if (!(newPackageStockCount > 0) || (oldPackage !== packageLabel && !(packageUnitCost > 0))) delete c.packageUnitCostSnapshot;
      else if (packageUnitCost > 0 && (oldPackage !== packageLabel || !(Number(c.packageUnitCostSnapshot) > 0))) c.packageUnitCostSnapshot = packageUnitCost;
      if (deltaCount !== 0 && packageLabel) {
        state.pkgStock[packageLabel] = Math.max(0, (Number(state.pkgStock[packageLabel]) || 0) - deltaCount);
      }
      c.partner = partner.trim();
      c.date = date;
      c.package = packageLabel;
      c.packageCount = packageCount;
      c.packageStockDeducted = newPackageStockCount > 0;
      c.returnedPackageCount = newReturnedPackages;
      c.payments = moneyBefore.payments;
      c.sentQty = sentQty;
      c.stockQty = newStockQty;
      c.productId = c.productId || definition.id;
      c.saleUnitSnapshot = conversionRecord.saleUnitSnapshot;
      c.saleToStockFactorSnapshot = conversionRecord.saleToStockFactorSnapshot;
      c.stockUnitSnapshot = c.stockUnitSnapshot || definition.stockUnit;
      c.qtyUnit = unit;
      c.unitPrice = unitPrice;
      c.total = Number((sentQty * unitPrice).toFixed(2));
      HasatLogic.setConsignmentSold(c, soldQty);
      const moneyAfter = HasatLogic.consignmentMoney(c);
      // "Ödendi" değiştirilmediyse ödenen miktar korunur: fiyat düzeltmesi tutarı izler, yeni satış ödenmiş sayılmaz.
      HasatLogic.setConsignmentPaid(c, paymentInput.trim() === '1' ? 0 : paymentInput.trim() === '3' ? paidInput
        : moneyBefore.status !== 'Ödendi' ? Math.max(soldQty > 0 ? moneyAfter.soldValue : moneyAfter.total, Math.min(moneyBefore.paid, moneyAfter.total))
          : moneyBefore.paid + 0.005 >= moneyBefore.total ? moneyAfter.total
            : Math.min(moneyAfter.total, moneyBefore.price > 0 ? moneyBefore.paid * moneyAfter.price / moneyBefore.price : moneyBefore.paid));
      if (countedInput === '2') c.countInSales = false;
      else if (countedInput === '1') { if (c.historicalRecovered === true) c.countInSales = true; else delete c.countInSales; }
      c.paymentTerm = termInput.trim() === '2' ? 'Vadeli' : 'Peşin';
      c.dueDate = c.paymentTerm === 'Vadeli' ? dueInput : '';
      if (!c.partner || !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) {
        state = previousState; showToast('Bayi adı veya tarih geçersiz.'); return;
      }
      if (!saveState()) { state = previousState; refreshDealerViews(); return; }
      refreshDealerViews();
      showToast('Konsinye kaydı düzeltildi; stok farkı otomatik işlendi.');
      return true;
    }
    document.getElementById('consList').addEventListener('click', e => {
      const directPaidId = e.target.closest('[data-dealer-direct-paid]')?.dataset.dealerDirectPaid;
      if (directPaidId) {
        const item = (state.orders || []).find(x => x.id === directPaidId && x.dealerSale);
        if (!item) return;
        const previousState = structuredClone(state);
        HasatLogic.setOrderCollected(item, Number(item.saleTotal) || 0);
        item.paidAt = HasatLogic.toLocalDateKey(new Date());
        if (!saveState()) { state = previousState; renderAll(); renderOrders(); renderConsignments(); return; }
        renderAll(); renderOrders(); renderConsignments(); renderRemindersUI();
        showToast('Bayi net satış ödemesi alındı olarak kaydedildi.');
        return;
      }
      const directEditId = e.target.closest('[data-dealer-direct-edit]')?.dataset.dealerDirectEdit;
      if (directEditId) { editDealerSale(directEditId); return; }
      const directDeleteId = e.target.closest('[data-dealer-direct-delete]')?.dataset.dealerDirectDelete;
      if (directDeleteId) {
        if (editingOrderId === directDeleteId) { showToast('Bu kayıt şu an düzenleniyor. Önce düzenlemeyi bitirin.'); return; }
        deleteOrder(directDeleteId);
        return;
      }
      const paidId = e.target.closest('[data-cons-paid]')?.dataset.consPaid;
      if (paidId) {
        collectConsignment(paidId);
        return;
      }
      const soldId = e.target.closest('[data-cons-sold]')?.dataset.consSold;
      if (soldId) {
        const c = (state.consignments || []).find(x => x.id === soldId);
        if (!c) return;
        const unit = consignmentSaleUnit(c);
        const limit = Math.max(0, (Number(c.sentQty) || 0) - (Number(c.returnedQty) || 0));
        editWithDialog({
          title: 'Satılan miktarı gir', intro: c.partner + ' · ' + c.product + '. Bugüne kadarki toplam satışı yazın; en çok ' + fmtNum(limit, 3) + ' ' + unit + '. Yeni satılan bölüm, yazdığınız tarihte ciroya girer.',
          fields: [{ key: 'sold', label: 'Toplam satılan (' + unit + ')', type: 'number', value: Number(c.soldQty) || 0 },
            { key: 'day', label: 'Satış tarihi', type: 'date', value: HasatLogic.toLocalDateKey(new Date()) }]
        }, ask => {
        const c = currentConsignment({ id: soldId });
        if (!c) return;
        const soldInput = ask('Bu konsinye çıkışından bugüne kadar toplam kaç ' + unit + ' satıldı?', String(Number(c.soldQty)||0), 'sold');
        if (soldInput === null) return;
        const soldQty = parseDecimal(soldInput);
        if (!Number.isFinite(soldQty) || soldQty < 0 || soldQty + (Number(c.returnedQty)||0) > (Number(c.sentQty)||0) + 0.000001) {
          showToast('Satılan miktar ile iade edilen miktar, verilen miktarı aşamaz.'); return;
        }
        const day = String(ask('Satış tarihi (YYYY-AA-GG):', HasatLogic.toLocalDateKey(new Date()), 'day') || '');
        const dated = /^\d{4}-\d{2}-\d{2}$/.test(day);
        if (dated && c.date && day < c.date && soldQty > (Number(c.soldQty) || 0)) { showToast('Satış tarihi, ürünün bayiye verildiği tarihten (' + fmtDate(c.date) + ') önce olamaz.'); return; }
        const previousState = structuredClone(state);
        HasatLogic.setConsignmentSold(c, soldQty, dated ? day : '');
        if (!saveState()) { state = previousState; refreshDealerViews(); return; }
        refreshDealerViews();
        showToast('Bayi satışı kaydedildi; ciro ve alacak güncellendi.');
          return true;
        });
        return;
      }
      const deleteId = e.target.closest('[data-cons-delete]')?.dataset.consDelete;
      if (deleteId) {
        const c = (state.consignments || []).find(x => x.id === deleteId);
        if (!c) return;
        if (consignmentPackageIsReturnable(c)) {
          showToast('İade edilebilir ambalaj için konsinye kayıt silme işlemi desteklenmiyor; fiziksel varlık takibi korunuyor.');
          return;
        }
        const remaining = Math.max(0, (Number(c.sentQty)||0) - (Number(c.soldQty)||0) - (Number(c.returnedQty)||0));
        const unit = consignmentSaleUnit(c);
        const sold = Number(c.soldQty) || 0;
        // Satış bildirilmiş kayıtta silme iki farklı şey demektir; satış ciroda olduğu için kullanıcı seçer.
        if (sold > 0) { deleteSoldConsignment(c, sold, remaining, unit); return; }
        if (!confirm('Bu konsinye kaydı silinecek. Bayideki ' + fmtNum(remaining, 3) + ' ' + unit + ' ürün ve ambalajları stoğa geri alınacak. Devam edilsin mi?')) return;
        const previousState = structuredClone(state);
        const stockQty = consignmentStockQuantity(c, remaining);
        if (remaining > 0.000001 && !restoreConsignmentStock(c, stockQty)) {
          state = previousState; showToast('Konsinye stoğu geldiği partilere güvenle iade edilemedi; kayıt silinmedi.'); return;
        }
        const unusedPackages = consignmentUnusedPackageCount(c);
        if (unusedPackages > 0) {
          state.pkgStock[c.package] = (Number(state.pkgStock[c.package]) || 0) + unusedPackages;
        }
        state.consignments = (state.consignments || []).filter(x => x.id !== deleteId);
        if (!saveState()) { state = previousState; refreshDealerViews(); return; }
        refreshDealerViews();
        showToast('Konsinye kaydı silindi; ürün ve ambalaj stoğa geri alındı.');
        return;
      }
      const editId = e.target.closest('[data-cons-edit]')?.dataset.consEdit;
      if (editId) {
        const c = (state.consignments || []).find(x => x.id === editId);
        if (!c) return;
        if (consignmentPackageIsReturnable(c)) {
          showToast('İade edilebilir ambalajın fiziksel varlık takibi bu konsinye kaydıyla bağlı değil. Güvenlik için düzenleme durduruldu.');
          return;
        }
        editConsignment(c);
        return;
      }
      const countId = e.target.closest('[data-cons-count]')?.dataset.consCount;
      if (countId) {
        const c = (state.consignments || []).find(x => x.id === countId);
        if (!c) return;
        const previousState = structuredClone(state);
        c.countInSales = !HasatLogic.countsAsSale(c);
        if (!saveState()) { state = previousState; refreshDealerViews(); return; }
        refreshDealerViews();
        showToast(c.countInSales ? 'Bu bayi satışı ciroya katıldı.' : 'Bu bayi satışı cirodan çıkarıldı.');
        return;
      }
      const retId = e.target.closest('[data-cons-return]')?.dataset.consReturn;
      const c = retId && (state.consignments || []).find(x => x.id === retId);
      if (c) returnConsignmentRemainder(c);
    });
    function returnConsignmentRemainder(c) {
      const previousState = structuredClone(state);
      if (consignmentPackageIsReturnable(c)) {
        showToast('İade edilebilir ambalaj için fiziksel varlık takibi tamamlanmadan konsinye iadesi yapılamaz.');
        return false;
      }
      const remaining = Math.max(0, (Number(c.sentQty)||0) - (Number(c.soldQty)||0) - (Number(c.returnedQty)||0));
      if (remaining <= 0) { showToast('İade alınacak kalan ürün yok.'); return false; }
      const stockQty = consignmentStockQuantity(c, remaining);
      const returnPackages = consignmentUnusedPackageCount(c);
      if (c.stockMovementsComplete === true) {
        const outstandingMovements = getConsignmentOutstandingMovements(c);
        const outstandingTotal = Array.isArray(outstandingMovements)
          ? outstandingMovements.reduce((sum, movement) => sum + Number(movement.qty), 0) : -1;
        if (!outstandingMovements || Math.abs(outstandingTotal - stockQty) > 0.002 ||
            !restoreOrderStockMovements(outstandingMovements)) {
          showToast('İade stoğu geldiği partilere güvenle aktarılamadı.'); return false;
        }
        c.returnedStockMovements = [...(Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : []),
          ...outstandingMovements.map(movement => ({ ...movement }))];
      } else if (!restoreConsignmentStock(c, stockQty)) {
        showToast('İade stoğu güvenle aktarılamadı.'); return false;
      }
      if (c.package && returnPackages > 0) {
        state.pkgStock[c.package] = (Number(state.pkgStock[c.package]) || 0) + returnPackages;
        c.returnedPackageCount = (Number(c.returnedPackageCount)||0) + returnPackages;
      }
      c.returnedQty = (Number(c.returnedQty)||0) + remaining;
      if (Array.isArray(c.payments)) c.payment = HasatLogic.consignmentMoney(c).status;
      if (!saveState()) { state = previousState; refreshDealerViews(); return false; }
      refreshDealerViews();
      showToast('Kalan konsinye ürün stoğa iade edildi.');
      return true;
    }
    function deleteSoldConsignment(c, sold, remaining, unit) {
      const amount = qty => fmtNum(qty, 3) + ' ' + unit, value = fmtTRY(HasatLogic.consignmentMoney(c).soldValue);
      const removeAll = () => {
        const previousState = structuredClone(state), all = Math.max(0, (Number(c.sentQty) || 0) - (Number(c.returnedQty) || 0));
        const movements = c.stockMovementsComplete === true
          ? HasatLogic.subtractStockMovements(c.stockMovements, Array.isArray(c.returnedStockMovements) ? c.returnedStockMovements : []) : null;
        if (c.stockMovementsComplete === true ? !(movements && restoreOrderStockMovements(movements)) : !restoreConsignmentStock(c, consignmentStockQuantity(c, all))) {
          state = previousState; showToast('Ürün, çıktığı stok partilerine güvenle geri alınamadı; kayıt silinmedi.'); return false;
        }
        const packages = Math.max(0, consignmentPackageStockCount(c) - (Number(c.returnedPackageCount) || 0));
        if (packages > 0) state.pkgStock[c.package] = (Number(state.pkgStock[c.package]) || 0) + packages;
        state.consignments = state.consignments.filter(x => x.id !== c.id);
        if (!saveState()) { state = previousState; refreshDealerViews(); return false; }
        refreshDealerViews();
        showToast('Konsinye kaydı silindi; ürünün tamamı stoğa geri alındı ve satış cirodan çıktı.');
        return true;
      };
      if (remaining <= 0.000001) {
        if (confirm(c.partner + ' · ' + amount(sold) + ' satış (' + value + ') cirodan çıkacak, ürün stoğa geri alınacak ve kayıt silinecek. Satış gerçekse kaydı silmeyin. Devam edilsin mi?')) removeAll();
        return;
      }
      const choices = ['Satış doğru, yalnız kalanı geri al', 'Kayıt yanlış, hepsini geri al'];
      editWithDialog({
        title: 'Konsinye kaydını kapat veya sil', intro: c.partner + ' · ' + c.product + '. Bu kayıtta ' + amount(sold) + ' satış (' + value + ') bildirilmiş. Satış doğruysa ciroda kalır, bayideki ' + amount(remaining) + ' stoğa döner. Kayıt yanlışsa ürünün tamamı stoğa döner, satış cirodan çıkar ve kayıt silinir.', submitLabel: 'Uygula',
        fields: [{ key: 'choice', label: 'Ne yapılsın?', type: 'select', value: 1, wide: true, options: () => choices.map((label, index) => ({ value: index + 1, label })) }]
      }, ask => {
        const choice = String(ask('1 = ' + choices[0] + '\n2 = ' + choices[1], '1', 'choice') || '').trim();
        return choice === '1' ? returnConsignmentRemainder(c) : choice === '2' ? removeAll() : false;
      });
    }

    document.getElementById('consDate').value = HasatLogic.toLocalDateKey(new Date());
    syncConsignmentPaymentFields();
    syncConsignmentForm();
    // Açılış: ilk çizim, bulut bağlantısı ve çevrimdışı kurulum.

    ['dailyMetricSelect', 'dailyChartType'].forEach(id => {
      const control = document.getElementById(id);
      if (control) control.addEventListener('change', renderDailySalesAnalytics);
    });
    bindCostManagement(); renderCostManagement(); renderAnalysisQuestions();

    window.addEventListener('load', () => {
      if (window.lucide) window.lucide.createIcons();
      renderAll();
      renderProductCatalog();
      renderProductSelectors();
      renderCustomerSelect();
      syncListPriceInputs();
      renderProcurements();
      renderPackagingCosts();
      renderWasteLog();
      renderCustomerAnalytics();
      renderRemindersUI();
      renderWeeklyClosing();
      renderReport();
      renderAiAdvisor();
      renderConsignments();
      syncOrderPackagingUI();
      renderOrders();
      // Sayfa yenilendiğinde son kullanılan ana sekmeyi geri yükle.
      let savedTab = 'overview';
      try { savedTab = localStorage.getItem('hasatdefter_active_tab') || 'overview'; } catch (_) {}
      switchTab(savedTab);
      const orderDateInput = document.getElementById('orderDate');
      if (orderDateInput && !orderDateInput.value) orderDateInput.value = HasatLogic.toLocalDateKey(new Date());
      renderStorageNotice();
      try {
        if (!window.HasatCloud || typeof window.HasatCloud.create !== 'function') throw new Error('Bulut senkronizasyon bileşeni yüklenemedi.');
        window.hasatCloudSync = window.HasatCloud.create({
          getState: () => state,
          isLocalUsable: () => !stateUnreadable,
          keepCopy: payload => writeSafetyBackup('_conflict_', JSON.stringify(payload)),
          applyState: (payload, meta) => {
            if (meta && meta.source === 'cloud' && !stateUnreadable) {
              try {
                writeSafetyBackup('_before_cloud_', JSON.stringify(state));
              } catch (backupError) {
                console.error('Bulut verisi yüklenmeden önce yerel güvenlik kopyası oluşturulamadı.', backupError);
                showToast('Yerel güvenlik kopyası oluşturulamadı. Bulut verisi yüklenmedi; mevcut cihaz kaydı korundu.');
                throw new Error('Yerel güvenlik kopyası oluşturulamadı; bulut verisi yüklenmedi.');
              }
              if (Number(payload && payload.schemaVersion || 0) < 12) {
                try {
                  writeSafetyBackup('_cloud_payload_before_v12_', JSON.stringify(payload || {}));
                } catch (backupError) {
                  console.error('Bulut verisi için geçiş yedeği oluşturulamadı; güvenli geçiş iptal edildi.', backupError);
                  showToast('Bulut geçiş yedeği oluşturulamadı. Veri güvenliği için eşitleme durduruldu.');
                  throw new Error('Bulut geçiş yedeği oluşturulamadı; bulut verisi yüklenmedi.');
                }
              }
            }
            let normalizedCloudState;
            try {
              normalizedCloudState = normalizeState(payload || {});
            } catch (error) {
              if (meta && (meta.source === 'cloud' || meta.source === 'realtime')) {
                window.__hasatStateRecoveryNeeded = true;
                updateCloudUI({ state: 'error', message: error.message || 'Bulut verisi bu uygulama sürümüyle uyumlu değil; mevcut kayıt korunuyor.' });
                showToast('Bulut verisi daha yeni veya geçersiz bir şema kullanıyor. Bu cihazdan yazma güvenlik nedeniyle durduruldu.');
              }
              throw error;
            }
            state = normalizedCloudState;
            committedStateSnapshot = structuredClone(state);
            if (meta && (meta.source === 'cloud' || meta.source === 'realtime')) window.__hasatStateRecoveryNeeded = stateUnreadable = false;
            const needsConsignmentPackagingSave = state.consignmentPackagingMigration === true;
            const needsHistoricalOrderGroupingSave = state.historicalOrderGroupingMigration === true;
            const needsInventoryClassificationSave = state.inventoryClassificationMigration === true;
            const needsReturnableContainerSave = state.returnableContainerMigration === true;
            const needsProcurementBatchCodeSave = state.procurementBatchCodeMigration === true;
            const needsProcurementStockLinkSave = state.procurementStockLinkMigration === true;
            delete state.consignmentPackagingMigration;
            delete state.historicalOrderGroupingMigration;
            delete state.inventoryClassificationMigration;
            delete state.returnableContainerMigration;
            delete state.procurementBatchCodeMigration;
            delete state.procurementStockLinkMigration;
            delete state.cloudLabel;
            delete state.supabaseUrl;
            delete state.lastCloudSync;
            dropUndo();
            try { writeStoredState(JSON.stringify(state)); } catch (error) { console.error('Bulut verisi yerel kopyaya yazılamadı:', error); }
            renderAfterCloudLoad();
            if ((needsConsignmentPackagingSave || needsHistoricalOrderGroupingSave || needsInventoryClassificationSave || needsReturnableContainerSave || needsProcurementBatchCodeSave || needsProcurementStockLinkSave) && window.hasatCloudSync) window.hasatCloudSync.scheduleSave();
            if (meta && meta.source === 'cloud') showToast('Bulut kayıtları bu cihaza yüklendi.');
          },
          onStatus: status => updateCloudUI(status),
          onUser: user => updateCloudUI(null, user)
        });
        window.addEventListener('online', () => window.hasatCloudSync.resume());
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') { window.hasatCloudSync.flush(); return; }
          adoptStoredState();
          window.hasatCloudSync.resume();
        });
        window.hasatCloudSync.init().catch(error => updateCloudUI({ state: 'error', message: error.message || 'Bulut bağlantısı kurulamadı.' }));
      } catch (error) {
        updateCloudUI({ state: 'error', message: error.message || 'Bulut bileşeni başlatılamadı.' });
      }
      if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
        navigator.serviceWorker.register('./service-worker.js').catch(err => console.warn('Service worker kaydı başarısız:', err));
      }
    });

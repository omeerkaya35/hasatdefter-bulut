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

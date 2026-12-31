    // Satış dışı çıkışlar: fire, numune, hediye.

    const WASTE_PACKAGE_CAPACITY = {
      '750 ml Cam Şişe': 0.75, '1L Cam Şişe': 1, '1L PET Şişe': 1, '3L PET Şişe': 3,
      '3L Teneke': 3, '5L PET Şişe': 5, '5L Teneke': 5,
      '500g Sızdırmaz Kap': 0.5, '1 kg Sızdırmaz Kap': 1, '2 kg Sızdırmaz Kap': 2,
      'Ambalajsız': 0
    };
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
        const capacity = isEmptyBottle ? 1 : productPackageCapacity(value, pkg.value) || WASTE_PACKAGE_CAPACITY[pkg.value] || 0;
        const packageCount = Math.max(1, Number(count.value) || 1);
        qty.value = Number((packageCount * capacity).toFixed(3)).toString();
      } else {
        count.value = '0';
        if (!(Number(qty.value) > 0)) qty.value = String(step);
      }
    }
    function renderWasteAndCrm() {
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
      const cBody=document.getElementById('customerAnalyticsBody');
      if(cBody){bindCustomerAnalyticsControls();const rows=customerAnalyticsRows();const groupSelect=document.getElementById('customerAnalyticsGroupFilter');if(groupSelect){const selected=customerViewState.group||'all';const groups=[...new Set((state.customerGroups||[]).map(g=>String(g.name||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'tr'));groupSelect.innerHTML='<option value="all">Tüm özel gruplar</option>'+groups.map(g=>`<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');groupSelect.value=groups.includes(selected)?selected:'all';customerViewState.group=groupSelect.value;}const q=(customerViewState.search||'').trim().toLocaleLowerCase('tr');let cs=rows.filter(c=>{const f=customerViewState.filter,g=customerViewState.group||'all',searchable=[c.name,c.note,...c.groups].join(' ').toLocaleLowerCase('tr');return(!q||searchable.includes(q))&&(g==='all'||c.groups.includes(g))&&(f==='all'||(f==='orders'&&c.orders>0)||(f==='receivable'&&c.receivable>0)||(f==='noorders'&&c.orders===0));});const k=customerViewState.sort,d=customerViewState.direction==='asc'?1:-1;cs.sort((x,y)=>k==='name'?x.name.localeCompare(y.name,'tr')*d:((x[k]||0)-(y[k]||0))*d);const count=document.getElementById('customerAnalyticsCount');if(count)count.textContent=cs.length+' müşteri gösteriliyor. Not / Bölge alanı müşteri kartındaki kayıtla, gruplar ise Müşteri Grupları tanımlarıyla eşleştirilir.';cBody.innerHTML=cs.map(c=>`<tr><td class="py-2 pr-3 font-medium">${escapeHtml(c.name)}</td><td class="py-2 px-2">${escapeHtml(c.note||'—')}</td><td class="py-2 px-2">${c.groups.length?c.groups.map(g=>`<span class="inline-block mr-1 mb-1 rounded-full bg-[#edf1ec] px-2 py-0.5">${escapeHtml(g)}</span>`).join(''):'—'}</td><td class="py-2 px-2 text-right">${c.orders}</td><td class="py-2 px-2 text-right">${fmtTRY(c.revenue)}</td><td class="py-2 px-2 text-right">${fmtPct(c.discount)}</td><td class="py-2 px-2 text-right">${fmtTRY(c.collected)}</td><td class="py-2 pl-2 text-right font-semibold ${c.receivable>0?'text-amberwarm-700':'text-olive-800'}">${fmtTRY(c.receivable)}</td></tr>`).join('')||'<tr><td colspan="8" class="py-3 text-xs text-[#60675e]">Filtreye uygun müşteri yok.</td></tr>';}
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
      if (!saveState()) { state = previousState; renderAll(); renderWasteAndCrm(); return; }
      renderAll();
      renderWasteAndCrm();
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
        const capacity = choice.id === '__empty_bottle__' ? 1 : (pkg && Number(pkg.capacity)) || WASTE_PACKAGE_CAPACITY[name] || 0;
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
      const capacity = isEmptyBottle ? 1 : (declaredCapacity || WASTE_PACKAGE_CAPACITY[nextPackage] || 0);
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
        state = previousState; renderAll(); renderWasteAndCrm(); return;
      }
      renderAll();
      renderWasteAndCrm();
      renderOrders();
      renderProcurements();
      renderConsignments();
      renderReport();
      renderAiAdvisor();
      renderAiSourceReport();
      showToast('Satış dışı çıkış düzeltildi; stok, maliyet ve analizler güncellendi.');
      return true;
    }

    // Satış dışı çıkışlar: fire, numune, hediye.

    function wastePackageCapacity(name) { return HasatLedger.wastePackageCapacity(name); }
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
      const value = id => document.getElementById(id).value;
      commitResult(HasatLedger.recordWaste(state, { type: value('wasteType'), personName: value('wasteName'), product: value('wasteProduct'), package: value('wastePackage'),
        packageCount: value('wastePackageCount'), qty: value('wasteQty'), now: new Date() }));
    });

    document.getElementById('wasteList').addEventListener('click', e => {
      const editButton = e.target.closest('[data-edit-waste]');
      if (!editButton) return;
      const item = (state.wasteLogs || []).find(x => x.id === editButton.dataset.editWaste);
      if (!item) return;
      const products = HasatLedger.wasteEditProducts(state, item);
      const productOf = values => products[Number(values.product) - 1] || products[0];
      const packagesOf = values => HasatLedger.wasteEditPackages(state, item, productOf(values));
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
      }, ask => commitResult(HasatLedger.correctWaste(state, item.id, (key, fallback) => ask(key, fallback, key))));
    });

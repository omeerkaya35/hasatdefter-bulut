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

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
        renderAll(); renderProcurements(); renderOrders(); renderConsignments(); renderWasteAndCrm();
        const cost = Number(effect.cost.toFixed(2)), debt = Number((debtOf() - oldDebt).toFixed(2));
        showToast((dateChanged && !costChanged ? 'Tedarik tarihi düzeltildi; partiler tarihe göre yeniden sıralandı.' : qtyChanged ? 'Düzeltme kaydedildi; kalan stok ve birim maliyetler güncellendi.' : 'Tutarlar kaydedildi; birim maliyetler güncellendi.') + (effect.records.size ? ' ' + effect.records.size + ' satış/çıkış kaydı yeniden maliyetlendi' + (cost ? '; geçmiş net kâr ' + fmtTRY(Math.abs(cost)) + (cost > 0 ? ' azaldı.' : ' arttı.') : '.') : '') + (debt ? ' Üretici borcu ' + fmtTRY(Math.abs(debt)) + (debt > 0 ? ' arttı.' : ' azaldı.') : '') + (effect.early.size ? ' Dikkat: ' + effect.early.size + ' satış/çıkış kaydı yeni tedarik tarihinden önce görünüyor.' : ''));
        return true;
      });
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



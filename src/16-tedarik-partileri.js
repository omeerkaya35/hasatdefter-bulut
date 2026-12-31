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
        renderAll(); renderProcurements(); renderOrders(); renderConsignments(); renderWasteAndCrm();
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

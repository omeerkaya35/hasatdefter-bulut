    // Tedarik listesi, partiler, nakliye, birleştirme ve düzeltmeler.

    let procPartyOpen = {};
    function procurementParties(list = state.procurements || []) { return HasatLedger.procurementParties(list); }
    function hasSharedFreight(record) { return HasatLedger.hasSharedFreight(state, record); }
    function handlingOf(record) { return HasatLedger.handlingOf(record); }
    function freightOf(record) { return HasatLedger.freightOf(record); }
    function partyWeightText(records, otherwise) {
      const weights = records.map(record => HasatLedger.procurementWeightKg(state, record));
      return weights.every(weight => weight > 0) ? fmtNum(weights.reduce((a, b) => a + b, 0), 3) + ' kg' : otherwise;
    }
    function procurementPartyRow(party, open) {
      const sum = read => party.records.reduce((total, record) => total + (Number(read(record)) || 0), 0);
      const ship = sum(freightOf), handling = sum(handlingOf), pkg = sum(record => record.pkgCost), debt = sum(getSupplierPayable), advance = sum(getSupplierAdvance);
      const names = [...new Set(party.records.map(record => String(record.shipmentName || '').trim()).filter(Boolean))].join(', ');
      const line = (label, value) => value > 0 ? '<div class="text-xs text-[#60675e]">' + label + ' ' + fmtTRY(value) + '</div>' : '';
      const cell = html => '<td class="text-right">' + html + '</td>';
      return '<tr class="party-row"><td><button type="button" data-party-toggle="' + escapeHtml(party.key) + '" aria-expanded="' + open + '" class="font-semibold text-left">' + (open ? '▾' : '▸') + ' Parti ' + party.number + '</button>' +
        '<div class="text-xs text-[#60675e]">' + escapeHtml(party.date ? fmtDate(party.date) : 'Tarih yok') + (names ? ' · ' + escapeHtml(names) : '') + '</div>' +
        '<div class="text-xs text-[#60675e]">' + (party.records.length > 1 ? party.records.length + ' alım: ' : '') + escapeHtml(party.records.map(record => record.batchCode || record.product || 'Ürün').join(', ')) + '</div></td>' +
        cell(partyWeightText(party.records, party.records.length + ' ürün')) +
        cell('<div class="font-semibold">' + fmtTRY(sum(procurementTotal)) + '</div>' + line('Nakliye', ship) + line('Hamaliye', handling) + line('Nakliye ambalajı', pkg)) +
        cell('<span class="' + (debt > 0 ? 'text-amberwarm-700 font-semibold' : '') + '">' + fmtTRY(debt) + '</span>' + line('Ödenen tutarı girilmemiş alım:', sum(getLegacyUnallocatedBalance))) + '<td class="text-right' + (advance > 0 || sum(getSupplierExtra) > 0 ? '' : ' phone-hide') + '">' + (advance > 0 ? '+' + fmtTRY(advance) : '—') + line('Ek ödeme', sum(getSupplierExtra)) + '</td>' + '<td class="text-right phone-hide">—</td>' +
        '<td class="text-right">' + '<button type="button" data-edit-shipment="' + escapeHtml(party.key) + '" class="text-xs text-olive-700 hover:underline">Partiyi düzelt</button>' +
        '<button type="button" class="row-menu-btn" popovertarget="partyMenu-' + escapeHtml(party.key) + '" aria-label="Parti ' + party.number + ', birleştirme ve ad" title="Diğer işlemler"><span aria-hidden="true">⋯</span></button>' +
        '<div id="partyMenu-' + escapeHtml(party.key) + '" class="row-menu" popover><p>Parti ' + party.number + (names ? ' · ' + escapeHtml(names) : '') + '</p>' +
        ((state.procurements || []).length > party.records.length ? '<button type="button" data-merge-party="' + escapeHtml(party.key) + '">Başka partiye dahil et</button>' : '') +
        (HasatLogic.partyMergedGroups(state.procurements || [], party.key).length ? '<button type="button" data-split-party="' + escapeHtml(party.key) + '">Birleştirmeyi çöz</button>' : '') +
        '<button type="button" data-rename-party="' + escapeHtml(party.key) + '">Parti adını değiştir</button></div></td></tr>';
    }
    function renderPartyLinkNotice() {
      const { records, suggested } = HasatLedger.linkableProcurements(state), box = document.getElementById('partyLinkNotice');
      box.classList.toggle('hidden', records.length < 2);
      document.getElementById('partyLinkText').textContent = suggested.length
        ? 'Aynı tarihte alınmış ama partiye bağlanmamış ' + suggested.length + ' tedarik var. Girdiğiniz nakliye, ambalaj ve maliyetler değişmeden bağlanabilir.'
        : 'Tek başına duran ' + records.length + ' tedarik var. Birlikte geldiyse aynı partide toplayabilirsiniz.';
    }
    function openPartyLinkDialog() {
      const { records, suggested, choices, initial } = HasatLedger.partyLinkChoices(state);
      if (records.length < 2) return;
      const labelOf = choice => ({ solo: () => 'Ayrı parti olsun', day: () => fmtDate(choice.day) + ' partisi', new: () => 'Yeni parti ' + choice.number,
        party: () => 'Parti ' + choice.party.number + ' · ' + fmtDate(choice.party.date) })[choice.type]();
      const options = choices.map(choice => ({ value: choice.value, label: labelOf(choice) }));
      editWithDialog({
        title: 'Tedarikleri partilere bağla',
        intro: (suggested.length ? 'Aynı tarihliler birlikte önerildi. ' : '') + 'Birlikte gelen ürünlerin hepsinde aynı seçeneği seçin (örneğin “Yeni parti 1”). Girdiğiniz nakliye, ambalaj, birim maliyet ve stoklar değişmez.',
        submitLabel: 'Partileri oluştur',
        fields: records.map(record => ({ key: 'party_' + record.id, type: 'select', wide: true, value: initial(record), options: () => options,
          label: (record.batchCode ? record.batchCode + ' · ' : '') + record.product + ' · ' + fmtDate(record.procurementDate || 'Tarih yok') + ' · Nakliye ' + fmtTRY(freightOf(record)) + (handlingOf(record) > 0 ? ' · Hamaliye ' + fmtTRY(handlingOf(record)) : '') + ' · Ambalaj ' + fmtTRY(Number(record.pkgCost) || 0) }))
      }, ask => commitResult(HasatLedger.linkParties(state, (key, fallback) => ask(key, fallback, key), new Date())));
    }

    function partyLabel(party) {
      const name = party.records.map(record => record.shipmentName).find(Boolean);
      return 'Parti ' + party.number + (name ? ' · ' + name : '') + ' · ' + (party.date ? fmtDate(party.date) : 'Tarih yok') + ' · ' + party.records.map(record => record.batchCode || record.product).join(', ');
    }
    // Partinin tamamını (recordId yoksa) veya tek ürününü başka partiye taşır; hiçbir tutar ve stok değişmez.
    function openPartyMoveDialog(key, recordId) {
      const move = HasatLedger.partyMove(state, key, recordId);
      if (!move) return;
      const { source, moving, targets } = move, nameOf = value => HasatLedger.partyMoveName(move, value);
      const preview = values => {
        const moved = HasatLedger.movedParty(state, move, values.target, '', new Date());
        if (!moved) return ['Hedef parti bulunamadı.'];
        const { number, date, records } = moved.party, weight = partyWeightText(records, '');
        return ['Sonuç: Parti ' + number + ' · ' + (date ? fmtDate(date) : 'Tarih yok'),
          'Ürünler: ' + records.map(record => (record.batchCode ? record.batchCode + ' ' : '') + record.product).join(', '),
          'Toplam: ' + (weight ? weight + ' · ' : '') + fmtTRY(records.reduce((sum, record) => sum + procurementTotal(record), 0)),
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
        const result = HasatLedger.moveParty(state, key, recordId, (field, fallback) => ask(field, fallback, field), new Date());
        return commitResult(result, () => { procPartyOpen[result.openKey] = true; });
      });
    }
    function splitMergedParty(key) {
      const groups = HasatLogic.partyMergedGroups(state.procurements || [], key);
      if (!groups.length) return;
      const run = id => commitResult(HasatLedger.splitParty(state, key, id));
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
      }, ask => commitResult(HasatLedger.renameParty(state, key, (field, fallback) => ask(field, fallback, field))));
    }

    function editBatchInfo(procurementId) {
      const record = (state.procurements || []).find(x => x.id === procurementId);
      if (!record) return;
      const labels = { harvestYear: ['Hasat yılı', 'number'], acidity: ['Asit (%)', 'number'], fillingDate: ['Dolum tarihi', 'date'], bestBefore: ['Son tüketim tarihi', 'date'] };
      editWithDialog({
        title: 'Parti bilgisi', intro: (record.batchCode || record.product) + ' · Bilmediğiniz alanı boş bırakın. Stok ve maliyet değişmez.', submitLabel: 'Kaydet',
        fields: HasatLedger.batchInfoKeys(record).map(key => ({ key, label: labels[key][0], type: labels[key][1], required: false, value: record[key] ?? '' }))
      }, ask => commitResult(HasatLedger.setBatchInfo(state, procurementId, (key, fallback) => ask(key, fallback, key), new Date())));
    }

    function renderProcurements() {
      const tbody = document.getElementById('procTableBody');
      if (!tbody) return;
      renderPartyLinkNotice();
      const parties = procurementParties();
      const recordRow = (p, open) => {
        const total = procurementTotal(p);
        // paidAmount means the amount paid directly to the raw-product supplier.
        // Logistics expenses are included in stock cost, but not in supplier debt.
        const supplierDebt = getSupplierPayable(p);
        const supplierAdvance = getSupplierAdvance(p);
        const hasExplicitSupplierPayment = Object.prototype.hasOwnProperty.call(p, 'supplierPaidAmount');
        const unit = p.qty > 0 ? total / p.qty : 0;
        const out = HasatLedger.procurementOutflow(state, p), { batch, remaining, added, consumed } = out, recordedOutflow = out.recorded, reconciliationGap = out.gap;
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
                  <div>Siparişlerden çıkan: ${qtyText(out.orders)} kg</div>
                  <div>Fire / hediye / numune: ${qtyText(out.waste)} kg</div>
                  <div>Konsinye çıkışları (net): ${qtyText(out.consignments)} kg</div>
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

    function procurementUnit(record) { return HasatLedger.procurementUnit(state, record); }
    // Ortak nakliye faturası sonradan değişirse toplam bir kez yazılır, paylar yeniden hesaplanır.
    function editShipmentFreight(key) {
      const party = HasatLedger.partyCorrection(state, key);
      if (!party) return;
      const { records, several, oneDate, used: sold, mode: initialMode } = party;
      const modes = [{ value: 'weight', label: 'Tek toplam gireyim, kiloya göre paylaştırılsın' }, { value: 'each', label: 'Ürün ürün kendim gireyim' }];
      const byWeight = values => (values.mode || initialMode) === 'weight';
      const label = record => (record.batchCode ? record.batchCode + ' · ' : '') + record.product, dateOf = record => String(record.procurementDate || '');
      editWithDialog({
        title: 'Partiyi düzelt',
        intro: sold.length ? 'Bu partiden satış veya çıkış yapılmış: ' + sold.map(label).join(', ') + '. Yeni değerlerle o satışların maliyeti ve geçmiş kârınız da yeniden hesaplanır.' : 'Yeni değerlerle ürünlerin birim maliyeti yeniden hesaplanır.',
        submitLabel: 'Düzeltmeyi uygula',
        fields: [
          ...(oneDate ? [{ key: 'date', label: 'Tedarik tarihi', type: 'date', wide: true, required: false, value: dateOf(records[0]) }] : []),
          ...(several ? [{ key: 'mode', label: 'Nakliye nasıl dağıtılsın?', type: 'select', wide: true, value: initialMode, options: () => modes },
            { key: 'ship', label: 'Toplam nakliye (₺)', type: 'number', value: party.freight, wide: true, visible: byWeight }] : []),
          { key: 'handling', label: several ? 'Toplam nakliye hamaliyesi (₺) · kiloya göre paylaştırılır' : 'Nakliye hamaliyesi (₺)', type: 'number', value: party.handling, wide: true },
          ...records.flatMap(record => [
            ...(oneDate ? [] : [{ key: 'date_' + record.id, section: label(record), label: 'Tedarik tarihi', type: 'date', wide: true, required: false, value: dateOf(record) }]),
            { key: 'qty_' + record.id, section: oneDate ? label(record) : '', label: 'Miktar (' + procurementUnit(record) + ')', type: 'number', value: Number(record.qty) || 0 },
            { key: 'goods_' + record.id, label: 'Toplam alış bedeli (₺)', type: 'number', value: Number(record.goodsCost) || 0 },
            { key: several ? 'ship_' + record.id : 'ship', label: 'Nakliye (₺)', type: 'number', value: freightOf(record), visible: several ? values => !byWeight(values) : undefined },
            { key: 'pkg_' + record.id, label: 'Nakliye ambalajı (₺)', type: 'number', value: Number(record.pkgCost) || 0 }
          ])
        ]
      }, ask => commitResult(HasatLedger.correctParty(state, key, (field, fallback) => ask(field, fallback, field), new Date())));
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
      if (e.target.dataset.detachProc) { commitResult(HasatLedger.detachFromParty(state, e.target.dataset.detachProc, new Date())); return; }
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
      const result = HasatLedger.deleteProcurement(state, id);
      if (result.ok && !confirm((target.batchCode ? target.batchCode + ' · ' : '') + target.product + ' tedarik kaydı silinsin mi? Partinin kalan stoğu da kaldırılır.')) return;
      commitResult(result);
    });

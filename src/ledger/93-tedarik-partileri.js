  // Tedarik partileri: kayıtlardan türetilir, bağlanır, birleştirilir, ayrılır ve adlandırılır. Hiçbiri tutar, miktar ve stoğa dokunmaz.

  const partyNameOf = party => party.records.map(record => record.shipmentName).find(Boolean) || '';

  // Numara tedarik tarihine göre verilir, saklanmaz. shipmentId taşımayan kayıt tek başına bir partidir; ürün kodları (ZY01…) hiç değişmez.
  function procurementParties(list) {
    const groups = new Map();
    list.forEach((record, index) => {
      const key = record.shipmentId || 'single:' + record.id, date = String(record.procurementDate || record.date || '');
      if (!groups.has(key)) groups.set(key, { key, records: [], order: 0, date: '' });
      const party = groups.get(key);
      party.records.push(record);
      party.order = index; // Liste yeniden eskiye dizilidir; büyük sıra daha eski kayıttır.
      if (date && (!party.date || date < party.date)) party.date = date;
    });
    const parties = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || b.order - a.order);
    parties.forEach((party, i) => { party.number = i + 1; });
    return parties.reverse();
  }

  function partyRecords(state, key) {
    return String(key).startsWith('single:') ? procurementList(state).filter(record => 'single:' + record.id === key) : shipmentRecords(state, key);
  }

  function shipmentIdMaker(state, now) {
    const used = new Set(procurementList(state).map(record => record.shipmentId).filter(Boolean)), base = 'ship_link_' + now.getTime();
    return () => {
      let id = base, i = 0;
      while (used.has(id)) id = base + '_' + (i += 1);
      used.add(id);
      return id;
    };
  }

  // ---- Tek duran kayıtları bağlama ----

  // Yalnız duran kayıtlar bağlanabilir; hiç karara bağlanmamış aynı tarihli kayıtlar önerilir.
  function linkableProcurements(state) {
    const records = procurementParties(procurementList(state)).filter(party => party.records.length === 1).map(party => party.records[0]), days = {};
    for (const record of records) if (!record.shipmentId && record.procurementDate) days[record.procurementDate] = (days[record.procurementDate] || 0) + 1;
    return { records, suggested: records.filter(record => !record.shipmentId && days[record.procurementDate] > 1) };
  }

  // Seçenekler: ayrı kalsın, aynı günün partisi, yeni parti (tarihi boş veya farklı kayıtlar da birlikte gelmiş olabilir) veya var olan parti.
  function partyLinkChoices(state) {
    const { records, suggested } = linkableProcurements(state);
    const days = [...new Set(records.map(record => record.procurementDate).filter(Boolean))].sort();
    return {
      records, suggested,
      choices: [{ value: 'solo', type: 'solo' }, ...days.map(day => ({ value: 'day:' + day, type: 'day', day })),
        ...Array.from({ length: Math.floor(records.length / 2) }, (_, i) => ({ value: 'new:' + (i + 1), type: 'new', number: i + 1 })),
        ...procurementParties(procurementList(state)).filter(party => party.records.length > 1).map(party => ({ value: 'ship:' + party.key, type: 'party', party }))],
      initial: record => suggested.includes(record) ? 'day:' + record.procurementDate : 'solo'
    };
  }

  function linkParties(state, read, now) {
    return change(state, book => {
      const { records, choices, initial } = partyLinkChoices(book), picked = [];
      for (const record of records) {
        const choice = read('party_' + record.id, initial(record));
        if (choice === null) return refuse('');
        if (!choices.some(option => option.value === choice)) return refuse('Geçersiz parti seçimi.');
        picked.push(choice);
      }
      const lonely = picked.find(choice => choice.startsWith('new:') && picked.filter(other => other === choice).length < 2);
      if (lonely) return refuse('Yeni parti ' + lonely.slice(4) + ' için en az iki ürün seçin.');
      const newId = shipmentIdMaker(book, now), shared = {}, target = new Map();
      records.forEach((record, i) => {
        const choice = picked[i];
        target.set(record.id, choice.startsWith('ship:') ? choice.slice(5) : choice === 'solo' ? record.shipmentId || newId() : shared[choice] = shared[choice] || newId());
      });
      const touched = new Set(target.values());
      // Elle girilmiş paylar korunur: bağlama hiçbir tutarı ve stok maliyetini değiştirmez.
      book.procurements = book.procurements.map(record => target.has(record.id) ? { ...record, shipmentId: target.get(record.id), shipmentFreightManual: true }
        : touched.has(record.shipmentId) && !record.shipmentFreightManual ? { ...record, shipmentFreightManual: true } : record);
      return done('Partiler oluşturuldu; girdiğiniz nakliye, ambalaj ve maliyetler aynen korundu.');
    });
  }

  function detachFromParty(state, id, now) {
    return change(state, book => {
      const record = findProcurement(book, id);
      if (!record || shipmentRecords(book, record.shipmentId).length < 2) return refuse('');
      const { shipmentOrigins, ...kept } = record;
      replaceProcurement(book, { ...kept, shipmentId: shipmentIdMaker(book, now)(), shipmentName: '', shipmentFreightManual: true });
      return done('Ürün partiden ayrıldı; nakliye payı ve maliyeti kendisinde kaldı.');
    });
  }

  // ---- Birleştirme ve taşıma: partinin tamamı (recordId yoksa) veya tek ürünü ----

  function partyMove(state, key, recordId) {
    const parties = procurementParties(procurementList(state)), source = parties.find(party => party.key === key), targets = parties.filter(party => party.key !== key);
    const moving = !source ? [] : recordId ? source.records.filter(record => record.id === recordId) : source.records;
    return moving.length && targets.length ? { source, moving, targets, whole: !recordId } : null;
  }

  function partyMoveName(move, targetKey) {
    const target = move.targets.find(party => party.key === targetKey);
    return target && partyNameOf(target) || (move.whole ? partyNameOf(move.source) : '');
  }

  // Taşımadan sonraki kayıtlar ve taşınanların bulunduğu parti; hedef yoksa null.
  function movedParty(state, move, targetKey, name, now) {
    const next = move.targets.some(party => party.key === targetKey) &&
      HasatLogic.movePartyRecords(procurementList(state), move.moving.map(record => record.id), targetKey, name, shipmentIdMaker(state, now)());
    return next ? { next, party: procurementParties(next).find(party => party.records.some(record => record.id === move.moving[0].id)) } : null;
  }

  function moveParty(state, key, recordId, read, now) {
    return change(state, book => {
      const move = partyMove(book, key, recordId), target = move && read('target', move.targets[0].key), name = target && read('name', partyMoveName(move, target));
      if (!move || target === null || name === null) return refuse('');
      const result = movedParty(book, move, target, name, now);
      if (!result) return refuse('Geçersiz parti seçimi.');
      book.procurements = result.next;
      return { ...done((recordId ? 'Ürün taşındı' : 'Partiler birleşti') + '; yeni numarası: Parti ' + result.party.number + '. Maliyet ve stok değişmedi.'), openKey: result.party.key };
    });
  }

  function splitParty(state, key, groupId) {
    return change(state, book => {
      const next = HasatLogic.splitPartyGroup(procurementList(book), key, groupId);
      if (!next) return refuse('Geçersiz parti seçimi.');
      book.procurements = next;
      return done('Birleştirme çözüldü; ürünler geldikleri partiye döndü. Maliyet ve stok değişmedi.');
    });
  }

  function renameParty(state, key, read) {
    return change(state, book => {
      const records = partyRecords(book, key), answer = records.length ? read('name', partyNameOf({ records })) : null;
      if (answer === null) return refuse('');
      const name = String(answer).trim().slice(0, 80);
      for (const record of records) record.shipmentName = name;
      return done(name ? 'Parti adı kaydedildi.' : 'Parti adı kaldırıldı.');
    });
  }

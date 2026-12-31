  // Ambalaj alımı: tek alım, parti, eski alım, düzeltme ve silme. Stok, ortalama maliyet ve istenirse eski siparişler birlikte değişir.

  const isPastPurchase = record => Number.isFinite(record.stockPool);
  const namedPurchases = (book, name) => packagePurchaseList(book).filter(item => item.name === name);

  function addPackagePurchase(book, row) {
    const { name } = row, beforeQty = packageStockOf(book, name), beforeCost = packageCostOf(book, name);
    (book.packagingPurchases = packagePurchaseList(book)).push({ ...row, total: HasatLogic.packagePurchaseTotal(row), beforeQty, beforeCost });
    book.pkgStock[name] = beforeQty + row.qty;
    book.pkgCosts[name] = HasatLogic.averagePackageCost(beforeQty, beforeCost, row.qty, HasatLogic.packagePurchaseUnitCost(row));
  }

  // Adedi stokta zaten sayılı olan eski alımı tarih sırasındaki yerine koyar; stok ve maliyet henüz değişmez.
  function placePastPackagePurchase(book, row) {
    const { name } = row, list = book.packagingPurchases = packagePurchaseList(book);
    const { record, nextId } = HasatLogic.pastPackagePurchase({ purchases: namedPurchases(book, name), row, stock: packageStockOf(book, name), cost: packageCostOf(book, name),
      used: packageUsedSince(book, name, row), movedSince: purchase => packageMovedSince(book, name, purchase) });
    list.splice(nextId ? list.findIndex(item => item.id === nextId && item.name === name) : list.length, 0, record);
  }

  // Alımın eski ortalamasıyla yazılmış kullanımları bulur; başka fiyatla yazılmış kayda dokunmaz.
  const purchaseUnitOf = changes => (date, old, count) => {
    const match = changes.filter(item => date >= item.date && Math.abs(old - count * item.from) <= 0.011).pop();
    return match ? match.to : null;
  };

  // Değişikliği adımlara çevirir: ambalaj türü değiştiyse yeni türe eklenir, eski türden çıkar.
  // Stok ara adımda eksiye inmesin diye artanlar önce, azalanlar sonra uygulanır.
  function packageChangeSteps(book, changes) {
    return changes.flatMap(({ id, next }) => {
      const record = book.packagingPurchases.find(item => item.id === id), { name } = record, past = isPastPurchase(record);
      if (next && next.name !== name) {
        const leave = { id, name, next: null, delta: past ? 0 : -record.qty };
        if (!past) { addPackagePurchase(book, { ...record, ...next }); return leave; }
        placePastPackagePurchase(book, { ...record, ...next });
        return [leave, { id, name: next.name, next, delta: 0 }];
      }
      const same = next && next.date === record.date && ['qty', 'unitPrice', 'shipCost'].every(key => (Number(next[key]) || 0) === (Number(record[key]) || 0));
      return same ? [] : { id, name, next, delta: past ? 0 : (next ? next.qty : 0) - record.qty };
    }).sort((a, b) => b.delta - a.delta);
  }

  // next null ise alım silinir. Kaydı yerinde değiştirir; stok eksisini çağıran en sonda denetler.
  function applyPackageChanges(book, changes, reflect) {
    const steps = packageChangeSteps(book, changes), kept = new Set(), skipped = new Map(), others = new Set();
    const find = (id, name) => book.packagingPurchases.find(item => item.id === id && item.name === name);
    let difference = 0;
    for (const { id, name, next } of steps) {
      const record = find(id, name);
      const result = HasatLogic.revisePackagePurchase({ purchases: namedPurchases(book, name), id, next, stock: packageStockOf(book, name), cost: packageCostOf(book, name),
        movedSince: purchase => packageMovedSince(book, name, purchase) });
      book.pkgStock[name] = result.stock;
      book.pkgCosts[name] = result.cost;
      for (const { id: snapshotId, beforeQty, beforeCost } of result.snapshots) Object.assign(find(snapshotId, name), { beforeQty, beforeCost });
      if (result.kept) kept.add(name);
      if (reflect) {
        const effect = repricePackage(book, name, purchaseUnitOf(result.changes));
        difference += effect.difference;
        skipped.set(name, effect.skipped);
      }
      // Eski alım girilirken başka birim maliyetle yazılmış siparişler değişmez; sayısı kullanıcıya söylenir.
      if (reflect && next && isPastPurchase(record) && result.changes.length) for (const order of book.orders) {
        const differs = line => line.pkg === name && Number(line.pkgCount) > 0 && Number.isFinite(line.pkgCostSnapshot) &&
          !result.changes.some(item => Math.abs(line.pkgCostSnapshot - line.pkgCount * item.to) <= 0.011);
        if (String(order.orderDate || order.deliveryDate || '').slice(0, 10) >= next.date && (order.lines || []).some(differs)) others.add(order.id);
      }
      if (next) Object.assign(record, next, { total: HasatLogic.packagePurchaseTotal(next) });
      else book.packagingPurchases = book.packagingPurchases.filter(item => item !== record);
    }
    return { kept, difference, others: others.size, skipped: [...skipped.values()].reduce((sum, count) => sum + count, 0), names: [...new Set(steps.map(step => step.name))] };
  }

  function packageShortageText(book, names) {
    const name = names.find(item => book.pkgStock[item] < 0);
    return name ? name + ': bu alımın bir kısmı kullanılmış, değişiklik stoğu ' + num(-book.pkgStock[name]) + ' adet eksiye düşürüyor. Adedi artırın veya önce ambalajın yanındaki Düzenle ile stoğu düzeltin.' : '';
  }

  function packageChangeText(before, book, result) {
    const differs = (list, old, key) => (list || []).filter((row, i) => row[key] !== (old || [])[i]?.[key]).length, priceOf = (source, name) => money(packageCostOf(source, name));
    const moved = Object.keys(book.pkgCosts).filter(name => Math.abs(packageCostOf(book, name) - packageCostOf(before, name)) >= 0.005), kept = [...result.kept].filter(name => !moved.includes(name));
    return (moved.length > 3 ? ' ' + moved.length + ' ambalajın birim maliyeti yeniden hesaplandı.'
      : moved.map(name => ' ' + name + ' birim maliyeti ' + (packageCostOf(before, name) > 0 ? priceOf(before, name) + ' → ' : '') + priceOf(book, name) + '.').join('')) +
      (kept.length ? ' ' + kept.map(name => name + ' (' + priceOf(book, name) + ')').join(', ') + ' birim maliyeti olduğu gibi kaldı; ambalajın yanındaki Düzenle ile değiştirebilirsiniz.' : '') +
      packageEffectText({ orders: differs(book.orders, before.orders, 'pkgCost'), waste: differs(book.wasteLogs, before.wasteLogs, 'packageCostImpact'),
        consignments: differs(book.consignments, before.consignments, 'packageUnitCostSnapshot'), difference: result.difference, skipped: result.skipped }) +
      (result.others ? ' ' + result.others + ' sipariş başka bir birim maliyetle yazıldığı için değişmedi; ambalajın yanındaki Düzenle ile seçtiğiniz tarihten sonrasına işleyebilirsiniz.' : '');
  }

  // ---- Tek alımı düzeltme, silme ----

  function purchasePackageNames(state, record) {
    return [...new Set([...Object.keys(state.pkgCosts || {}), record.name])];
  }

  function correctPackagePurchase(state, id, read) {
    return change(state, book => {
      const record = packagePurchaseList(book).find(item => item.id === id);
      if (!record) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      const names = purchasePackageNames(book, record), answers = {};
      for (const [key, fallback] of [['name', String(names.indexOf(record.name) + 1)], ['date', record.date || ''], ['qty', String(record.qty)], ['price', String(record.unitPrice)], ['ship', String(Number(record.shipCost) || 0)], ['reflect', '1']]) {
        answers[key] = read(key, fallback);
        if (answers[key] === null) return refuse('');
      }
      const next = { name: names[Number(answers.name) - 1], date: answers.date, qty: HasatLogic.parseDecimal(answers.qty), unitPrice: HasatLogic.parseDecimal(answers.price),
        shipCost: String(answers.ship).trim() === '' ? 0 : HasatLogic.parseDecimal(answers.ship) };
      if (!next.name || !isDay(next.date) || !Number.isInteger(next.qty) || next.qty < 1 || !Number.isFinite(next.unitPrice) || next.unitPrice <= 0 || !Number.isFinite(next.shipCost) || next.shipCost < 0) {
        return refuse('Ambalaj, tarih, adet (tam sayı), alış fiyatı ve nakliyeyi kontrol edin.');
      }
      return revisePurchases(state, book, [{ id, next }], String(answers.reflect) === '1', 'Ambalaj alımı düzeltildi.');
    });
  }

  function revisePurchases(before, book, changes, reflect, message) {
    const result = applyPackageChanges(book, changes, reflect), shortage = packageShortageText(book, result.names);
    return shortage ? refuse(shortage) : packageDone(book, message + packageChangeText(before, book, result));
  }

  function deletePackagePurchases(state, ids, reflect, message) {
    return change(state, book => {
      const found = ids.filter(id => packagePurchaseList(book).some(item => item.id === id));
      return found.length ? revisePurchases(state, book, found.map(id => ({ id, next: null })), reflect, message) : refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
    });
  }

  // ---- Parti: alımlar ortak `shipmentId` taşır; her satır ayrı kayıttır ve nakliye payını kendi üstünde tutar ----

  function packagePurchaseGroups(state) {
    const groups = new Map();
    for (const record of packagePurchaseList(state)) {
      const key = record.shipmentId || record.id;
      if (!groups.has(key)) groups.set(key, { key, party: !!record.shipmentId, records: [] });
      groups.get(key).records.push(record);
    }
    return [...groups.values()];
  }

  // Nakliyesiz tutar, nakliye ve toplam.
  function packageGroupTotals(group) {
    const sum = read => group.records.reduce((total, record) => total + read(record), 0), freight = sum(record => Number(record.shipCost) || 0), total = sum(HasatLogic.packagePurchaseTotal);
    return { goods: total - freight, freight, total };
  }

  function dissolvePackageParty(state, key) {
    return change(state, book => {
      const group = packagePurchaseGroups(book).find(item => item.key === key);
      if (!group) return refuse('');
      for (const record of group.records) { delete record.shipmentId; delete record.shipmentName; }
      return packageDone(book, 'Parti dağıtıldı. Alımlar ve nakliye payları aynen kaldı.');
    });
  }

  // ---- Alım formu: yeni alım da, kayıtlı alımların düzeltilip tek partide toplanması da aynı satırları kullanır ----

  // past: adedi stokta zaten sayılı eski alım. picked: listeden seçildiği için boş bırakılırsa sessizce atlanmaz.
  function packageLineIsEmpty(line) {
    return !line.id && !line.picked && ['qty', 'unitPrice', 'amount'].every(key => String(line[key]).trim() === '');
  }

  // Son yazılan alan esastır: tutar yazıldıysa birim fiyat ondan bulunur.
  function packageLineUnit(line) {
    if (line.by !== 'amount') return Number(line.unitPrice) || 0;
    return Number(line.qty) > 0 ? Number(((Number(line.amount) || 0) / Number(line.qty)).toFixed(8)) : 0;
  }

  function packageFormRows(lines, freight) {
    return HasatLogic.packageBatchRows(lines.filter(line => !packageLineIsEmpty(line)).map(line =>
      ({ line, id: line.id, past: !line.id && line.past, name: line.name, qty: Number(line.qty) || 0, unitPrice: packageLineUnit(line) })), Number(freight) || 0);
  }

  // Form açıkken kayıtlar başka yerde değiştiyse anlaşılsın.
  function packagePurchaseStamp(records) {
    return JSON.stringify(records.map(record => [record.id, record.name, record.date, record.qty, record.unitPrice, record.shipCost, record.shipmentId, record.shipmentName]));
  }

  function packageFormProblem(rows, { ids, date, freight }) {
    const ship = Number(String(freight).trim());
    if (!rows.length) return ids.length ? 'Partide en az bir ambalaj kalmalı. Tümünü silmek için listedeki Sil’i kullanın.' : 'En az bir ambalaj, adet ve fiyat yazın.';
    if (rows.some(row => !row.name || !Number.isInteger(row.qty) || row.qty < 1 || !(row.unitPrice > 0) || !Number.isFinite(row.unitPrice))) return 'Her satırda ambalajı seçin; adedi (tam sayı) ve fiyatı yazın.';
    if (!Number.isFinite(ship) || ship < 0) return 'Toplam nakliyeyi kontrol edin.';
    return (date ? !isDay(date) : !ids.length || rows.some(row => !row.id)) ? 'Alış tarihini seçin.' : '';
  }

  // input: { ids, stamp, shipmentId, deleted, lines, title, date, freight, reflect, now }. Partiden çıkarılan alım nakliyesiz tek alım olur.
  function recordPackagePurchase(state, input) {
    return change(state, book => {
      const { ids, deleted, date } = input, title = String(input.title || '').trim(), stamp = input.now.getTime(), rows = packageFormRows(input.lines, input.freight);
      const records = ids.map(id => packagePurchaseList(book).find(record => record.id === id));
      if (ids.length && (records.some(record => !record) || packagePurchaseStamp(records) !== input.stamp)) return refuse('Bu alımlar siz düzeltirken değişmiş. Listeden yeniden açın.', 'stale');
      const problem = packageFormProblem(rows, input);
      if (problem) return refuse(problem);

      const values = row => ({ name: row.name, qty: row.qty, unitPrice: row.unitPrice, shipCost: row.shipCost }), byId = new Map(rows.map(row => [row.id, row]));
      const fresh = rows.filter(row => !row.id), past = fresh.filter(row => row.past);
      fresh.forEach((row, i) => { row.id = (row.past ? 'pkgs_' : 'pkg_') + stamp + (i ? '_' + i : ''); });
      for (const row of fresh) if (!row.past) addPackagePurchase(book, { id: row.id, date, ...values(row) });
      for (const row of past) placePastPackagePurchase(book, { id: row.id, date, ...values(row) });
      const nextOf = record => byId.has(record.id) ? { ...values(byId.get(record.id)), date: date || record.date }
        : deleted.includes(record.id) ? null : { name: record.name, date: record.date, qty: record.qty, unitPrice: record.unitPrice, shipCost: 0 };
      const result = applyPackageChanges(book, [...past.map(row => ({ id: row.id, next: { ...values(row), date } })), ...records.map(record => ({ id: record.id, next: nextOf(record) }))], input.reflect);
      const shortage = packageShortageText(book, result.names);
      if (shortage) return refuse(shortage);

      const party = rows.length > 1 || title ? input.shipmentId || 'pkgp_' + stamp : '', members = new Set(rows.map(row => row.id));
      for (const record of book.packagingPurchases) {
        if (!members.has(record.id) && !ids.includes(record.id)) continue;
        delete record.shipmentId; delete record.shipmentName;
        if (party && members.has(record.id)) Object.assign(record, { shipmentId: party }, title ? { shipmentName: title } : {});
      }
      const total = money(rows.reduce((sum, row) => sum + row.total, 0)), [first] = rows;
      const message = ids.length ? 'Ambalaj partisi düzeltildi.' : past.length === rows.length ? 'Eski ambalaj alımı kaydedildi: toplam ' + total + '. Stok sayısı değişmedi.'
        : rows.length > 1 ? 'Ambalaj partisi kaydedildi: ' + rows.length + ' ambalaj, toplam ' + total + '.' : first.name + ' alımı kaydedildi: stok ' + num(book.pkgStock[first.name]) + ' adet.';
      return packageDone(book, message + packageChangeText(state, book, result));
    });
  }

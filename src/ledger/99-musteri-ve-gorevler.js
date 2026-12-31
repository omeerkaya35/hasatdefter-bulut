  // Müşteri, grup, hatırlatma, görev ve uyarı sınırları. Siparişler müşteriye adıyla bağlıdır; ad burada değişmez.

  const sameText = (a, b) => String(a || '').trim().toLocaleLowerCase('tr-TR') === String(b || '').trim().toLocaleLowerCase('tr-TR');
  const customerOf = (state, name) => listOf(state.customers).find(item => HasatLogic.customerKey(item.name) === HasatLogic.customerKey(name));
  const PHONE_PROBLEM = 'Telefon numarası tanınmadı. Örnek: 0532 123 45 67';
  const badPhone = phone => !!phone && !HasatLogic.normalizePhone(phone);

  function addCustomer(state, input) {
    return change(state, book => {
      const [name, note, phone, address] = ['name', 'note', 'phone', 'address'].map(key => String(input[key] || '').trim());
      if (!name) return refuse('');
      // Aynı adla ikinci kayıt alacakları birbirine karıştırır.
      if (listOf(book.customers).some(item => sameText(item.name, name))) return refuse('Bu adla kayıtlı bir müşteri var. Listeden seçin veya ayırt edici bir ad yazın.');
      if (badPhone(phone)) return refuse(PHONE_PROBLEM);
      book.customers.push({ id: 'c_' + input.now.getTime(), name, note, ...(phone && { phone }), ...(address && { address }) });
      return done('Müşteri kaydedildi.');
    });
  }

  // Yalnız siparişte adı geçen kişi, bilgileri yazılınca müşteri olarak kaydedilir. Bayi işareti nottadır; bayinin notu sorulmaz.
  function isDealer(customer) { return String(customer && customer.note || '').trim() === 'Bayi'; }

  function correctCustomer(state, name, read, now) {
    return change(state, book => {
      const record = customerOf(book, name) || {}, answers = {};
      for (const key of isDealer(record) ? ['phone', 'address'] : ['phone', 'note', 'address']) {
        const answer = read(key, record[key] || '');
        if (answer === null) return refuse('');
        answers[key] = answer.trim();
      }
      if (badPhone(answers.phone)) return refuse(PHONE_PROBLEM);
      if (!record.id && !record.name) book.customers.push(Object.assign(record, { id: 'c_' + now.getTime(), name }));
      Object.assign(record, { phone: answers.phone, note: answers.note ?? String(record.note).trim(), address: answers.address });
      return done();
    });
  }

  // key, "Aramanın zamanı geldi" listesindeki satırdır. Müşteri sipariş vermezse bir süre sonra yeniden listeye girer.
  function markCustomerCalled(state, key, now) {
    return change(state, book => {
      const today = HasatLogic.toLocalDateKey(now), row = HasatLogic.customersToCall(book, today).find(item => item.key === key), customer = row && customerOf(book, row.name);
      if (!customer) return refuse('');
      customer.lastContactAt = today;
      return done(row.name + ' listeden çıktı. Sipariş vermezse ' + row.quiet + ' gün sonra yeniden görünür.');
    });
  }

  function addCustomerGroup(state, name, now) {
    return change(state, book => {
      const text = String(name || '').trim(), groups = book.customerGroups = listOf(book.customerGroups);
      if (!text) return refuse('');
      if (groups.some(group => sameText(group.name, text))) return refuse('Bu adla bir müşteri grubu zaten var.');
      groups.push({ id: 'g_' + now.getTime(), name: text, members: [] });
      return done('Grup eklendi.');
    });
  }

  function setGroupMember(state, groupId, customer, isMember) {
    return change(state, book => {
      const group = listOf(book.customerGroups).find(item => item.id === groupId);
      if (!group) return refuse('');
      const others = listOf(group.members).filter(name => name !== customer), had = others.length < listOf(group.members).length;
      if (!isMember || !had) group.members = isMember ? [...others, customer] : others;
      return done();
    });
  }

  function addReminder(state, { groupName, product, periodDays, now }) {
    return change(state, book => {
      const days = parseInt(periodDays, 10) || 30, nextDate = HasatLogic.toLocalDateKey(new Date(now.getTime() + days * 86400000));
      book.reminders.unshift({ id: 'r_' + now.getTime(), groupName: groupName || 'Genel', product, periodDays: days, nextDate });
      return done('Hatırlatma eklendi.');
    });
  }

  function deleteReminder(state, id) {
    return change(state, book => { book.reminders = book.reminders.filter(item => item.id !== id); return done('Hatırlatma silindi.'); });
  }

  // ---- Görevler, hesaplayıcı ve uyarı sınırları ----

  function addTask(state, text, message, now) {
    return change(state, book => {
      const line = String(text || '').trim();
      if (!line) return refuse('');
      book.tasks.unshift({ id: 't_' + now.getTime(), text: line, done: false });
      return done(message);
    });
  }

  function setTaskDone(state, id, isDone) {
    return change(state, book => {
      const task = book.tasks.find(item => item.id === id);
      if (!task) return refuse('');
      task.done = isDone;
      return done();
    });
  }

  function deleteTask(state, id) {
    return change(state, book => { book.tasks = book.tasks.filter(item => item.id !== id); return done(); });
  }

  function setCalculator(state, values) {
    return change(state, book => { book.calc = { ...values }; return done(); });
  }

  // key: minStockThreshold (ürün) veya pkgAlertThreshold (ambalaj).
  function setAlertThreshold(state, key, value) {
    return change(state, book => { book[key] = Math.max(0, parseFloat(value) || 0); return done(); });
  }

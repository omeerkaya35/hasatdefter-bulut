  // İşletme giderleri: ekleme, düzeltme, silme.

  function readExpense({ name, date, amount, note }) {
    const expense = { date: String(date), name: String(name).trim(), amount: cents(Number(amount)), note: String(note || '').trim() };
    return expense.name && isDay(expense.date) && expense.amount > 0 ? expense : null;
  }

  function addExpense(state, input) {
    return change(state, book => {
      const expense = readExpense(input);
      if (!expense) return refuse('Gider bilgilerini kontrol edin.');
      (book.operatingExpenses = listOf(book.operatingExpenses)).push({ id: 'expense_' + input.now.getTime(), ...expense });
      return done('Gider kaydedildi.');
    });
  }

  function correctExpense(state, id, read) {
    return change(state, book => {
      const record = listOf(book.operatingExpenses).find(item => item.id === id), answers = {};
      if (!record) return refuse('Bu kayıt artık yok; değişiklik uygulanmadı.');
      for (const [key, fallback] of [['name', record.name || ''], ['date', record.date || ''], ['amount', String(record.amount)], ['note', record.note || '']]) {
        answers[key] = read(key, fallback);
        if (answers[key] === null) return refuse('');
      }
      const expense = readExpense({ ...answers, amount: HasatLogic.parseDecimal(answers.amount) });
      if (!expense) return refuse('Gider adı, tarih ve tutarı kontrol edin.');
      Object.assign(record, expense);
      return done('Gider düzeltildi.');
    });
  }

  function deleteExpense(state, id) {
    return change(state, book => {
      const list = listOf(book.operatingExpenses);
      if (!list.some(item => item.id === id)) return refuse('');
      book.operatingExpenses = list.filter(item => item.id !== id);
      return done('Gider silindi.');
    });
  }

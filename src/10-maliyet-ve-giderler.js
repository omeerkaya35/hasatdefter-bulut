    // Maliyet ekranı ve işletme giderleri.

    // Gider kaydı düzeltme ve silme: toplam gider, net kâr, analiz ve raporlar kayıttan okunduğu için birlikte değişir.
    function editOperatingExpense(id) {
      const record = (state.operatingExpenses || []).find(item => item.id === id);
      if (!record) return;
      editWithDialog({
        title: 'Gideri düzelt', intro: 'Net kâr, analiz ve raporlar yeni tutarla hesaplanır. Kapanmış haftalar değişmez.', submitLabel: 'Düzeltmeyi uygula',
        fields: [
          { key: 'name', label: 'Gider adı', value: record.name || '' },
          { key: 'date', label: 'Tarih', type: 'date', value: String(record.date || '').slice(0, 10) },
          { key: 'amount', label: 'Tutar (₺)', type: 'number', value: Number(record.amount) || 0 },
          { key: 'note', label: 'Not (isteğe bağlı)', value: record.note || '', required: false }
        ]
      }, ask => {
        const name = ask('Gider adı:', record.name || '', 'name');
        const date = name === null ? null : ask('Tarih (YYYY-AA-GG):', record.date || '', 'date');
        const amountText = date === null ? null : ask('Tutar (₺):', String(record.amount), 'amount');
        const note = amountText === null ? null : ask('Not:', record.note || '', 'note');
        if (note === null) return;
        const amount = parseDecimal(amountText);
        if (!name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(amount) || amount <= 0) { showToast('Gider adı, tarih ve tutarı kontrol edin.'); return; }
        const previousState = structuredClone(state);
        Object.assign(state.operatingExpenses.find(item => item.id === id), { name: name.trim(), date, amount: Number(amount.toFixed(2)), note: note.trim() });
        const saved = commitOrderChange(previousState, 'Gider düzeltildi.');
        renderCostManagement();
        return saved;
      });
    }
    function deleteOperatingExpense(id) {
      const record = (state.operatingExpenses || []).find(item => item.id === id);
      if (!record || !confirm(fmtDate(record.date) + ' · ' + record.name + ' · ' + fmtTRY(record.amount) + ' gideri silinecek. Net kâr bu gider olmadan hesaplanır. Devam edilsin mi?')) return;
      const previousState = structuredClone(state);
      state.operatingExpenses = state.operatingExpenses.filter(item => item.id !== id);
      commitOrderChange(previousState, 'Gider silindi.');
      renderCostManagement();
    }
    document.getElementById('operatingExpenseHistory').addEventListener('click', event => {
      const button = event.target.closest('[data-edit-expense],[data-del-expense]');
      if (!button) return;
      if (button.dataset.editExpense) editOperatingExpense(button.dataset.editExpense);
      else deleteOperatingExpense(button.dataset.delExpense);
    });
    function renderCostManagement(){
      const el=document.getElementById('costKpis');if(!el)return;const lots=state.procurements||[],stock=state.stock||[],v=stock.reduce((a,x)=>a+(Number(x.qty)||0)*(Number(x.cost)||0),0),p=Object.keys(state.pkgStock||{}).reduce((a,k)=>a+(Number(state.pkgStock[k])||0)*(Number(state.pkgCosts[k])||0),0),expenses=(state.operatingExpenses||[]).reduce((a,x)=>a+(Number(x.amount)||0),0);
      el.innerHTML=[['Tedarik toplamı',lots.reduce((a,x)=>a+procurementTotal(x),0)],['Mevcut ürün stok değeri',v],['Ambalaj stok değeri',p],['Sabit gider kaydı',expenses]].map(x=>'<div class="rounded-xl border p-3"><p class="text-xs text-[#69766d]">'+x[0]+'</p><p class="text-lg font-bold">'+fmtTRY(x[1])+'</p></div>').join('');
      document.getElementById('costLotTable').innerHTML=lots.length?'<table class="w-full text-xs"><thead><tr><th>Tarih</th><th>Ürün / tedarikçi</th><th>Miktar</th><th>Toplam</th><th>Birim</th></tr></thead><tbody>'+lots.map(x=>{const q=Number(x.qty)||0;return '<tr><td>'+escapeHtml(fmtDate(x.procurementDate||x.date||'—'))+'</td><td>'+escapeHtml((x.product||'')+' / '+(x.supplier||''))+'</td><td>'+fmtNum(q)+' '+escapeHtml(x.purchaseUnitSnapshot||'kg')+'</td><td>'+fmtTRY(procurementTotal(x))+'</td><td>'+fmtTRY(q?procurementTotal(x)/q:0)+'</td></tr>';}).join('')+'</tbody></table>':'<p>Tedarik kaydı yok.</p>';
      document.getElementById('costStockTable').innerHTML=stock.map(x=>'<div class="flex justify-between border-b py-2"><span>'+escapeHtml(fmtDate(x.name))+' · '+fmtNum(x.qty)+' '+escapeHtml(x.unit||'kg')+' × '+fmtTRY(Number(x.cost)||0)+'</span><strong>'+fmtTRY((Number(x.qty)||0)*(Number(x.cost)||0))+'</strong></div>').join('')||'<p>Stok kaydı yok.</p>';
      renderPackageHistory();
      document.getElementById('operatingExpenseHistory').innerHTML=(state.operatingExpenses||[]).slice().reverse().map(x=>'<div class="flex flex-wrap items-center justify-between gap-2 border-b py-2"><div class="min-w-0"><p class="text-sm font-semibold">'+escapeHtml(x.name)+' · '+fmtTRY(x.amount)+'</p><p class="text-[#60675e]">'+escapeHtml(fmtDate(x.date))+(x.note?' · '+escapeHtml(x.note):'')+'</p></div><div class="flex gap-2"><button type="button" data-edit-expense="'+escapeHtml(x.id)+'" class="min-h-[36px] px-3 rounded-lg border border-[#dce5dc] text-xs font-semibold text-olive-800 bg-white hover:bg-olive-50">Düzenle</button><button type="button" data-del-expense="'+escapeHtml(x.id)+'" class="min-h-[36px] px-3 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50">Sil</button></div></div>').join('')||'<p>Henüz gider kaydı yok.</p>';
    }
    function bindCostManagement(){
      const e=document.getElementById('operatingExpenseDate');if(e&&!e.value)e.value=HasatLogic.toLocalDateKey(new Date());
      const ef=document.getElementById('operatingExpenseForm');if(ef&&!ef.dataset.bound){ef.dataset.bound='1';ef.addEventListener('submit',e=>{e.preventDefault();const date=document.getElementById('operatingExpenseDate').value,name=document.getElementById('operatingExpenseName').value.trim(),amount=Number(document.getElementById('operatingExpenseAmount').value),note=document.getElementById('operatingExpenseNote').value.trim();if(!date||!name||amount<=0)return showToast('Gider bilgilerini kontrol edin.');const prev=structuredClone(state);state.operatingExpenses=state.operatingExpenses||[];state.operatingExpenses.push({id:'expense_'+Date.now(),date,name,amount,note});if(!saveState()){state=prev;return;}ef.reset();document.getElementById('operatingExpenseDate').value=today;renderAll();renderCostManagement();showToast('Gider kaydedildi.');});}
    }

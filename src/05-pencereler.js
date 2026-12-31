    function showToast(msg, undoable = saveTurnOpen) {
      if (saveFailure) return; // Kaydı reddeden işlem ardından "kaydedildi" diyemez.
      const el = document.getElementById('toast'), undo = undoable && !!undoPoint, text = String(msg || '');
      if (saveTurnOpen) saveTurnToast = text;
      el.textContent = msg;
      el.classList.remove('hidden');
      document.getElementById('undoSaveBtn').classList.toggle('hidden', !undo);
      if (!undo) undoPoint = null;
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => { el.classList.add('hidden'); dropUndo(); }, Math.min(12000, (undo ? 6000 : 2600) + text.length * 35));
    }
    document.getElementById('undoSaveBtn').addEventListener('click', undoLastSave);
    window.addEventListener('storage', event => { if (event.key === STORAGE_KEY || event.key === null) adoptStoredState(); });

    const DIFF_COLLECTIONS=[{key:'productCatalog',label:'Ürün tanımı',name:x=>x.name||x.id||'Ürün'},{key:'orders',label:'Sipariş',name:x=>x.customer||x.product||x.id||'Sipariş'},{key:'procurements',label:'Tedarik',name:x=>(x.batchCode?x.batchCode+' · ':'')+(x.product||'Alım')+' · '+(x.supplier||'Tedarikçi')},{key:'stock',label:'Stok partisi',name:x=>x.batchCode||x.name||x.id||'Stok'},{key:'stockAuditIssues',label:'Stok denetim bulgusu',name:x=>x.title||x.message||x.id||'Stok bulgusu'},{key:'legacyPackagingBalances',label:'Eski ambalaj bakiyesi',name:x=>x.name||x.package||x.id||'Ambalaj bakiyesi'},{key:'customers',label:'Müşteri',name:x=>x.name||x.id||'Müşteri'},{key:'customerGroups',label:'Müşteri grubu',name:x=>x.name||x.id||'Grup'},{key:'consignments',label:'Bayi / konsinye',name:x=>(x.partner||x.location||'Bayi')+' · '+(x.product||'Ürün')},{key:'customerReturns',label:'Ürün iadesi',name:x=>(x.customer||'Müşteri')+' · '+x.summary+' · satıştan düşen '+fmtTRY(x.amount)+(x.refund>0?' · müşteriye geri ödenen '+fmtTRY(x.refund):'')},{key:'wasteLogs',label:'Satış dışı çıkış',name:x=>(x.type||'Çıkış')+' · '+(x.product||x.personName||'Ürün')},{key:'operatingExpenses',label:'İşletme gideri',name:x=>x.name||x.id||'Gider'},{key:'packagingPurchases',label:'Ambalaj alımı',name:x=>x.name||x.id||'Ambalaj'},{key:'packageStockAdjustments',label:'Ambalaj stok hareketi',name:x=>x.name||x.package||x.id||'Ambalaj'},{key:'weeklyClosings',label:'Haftalık kapanış',name:x=>x.week||x.id||'Haftalık kapanış'},{key:'reminders',label:'Hatırlatma',name:x=>x.product||x.groupName||x.id||'Hatırlatma'},{key:'tasks',label:'Görev',name:x=>x.text||x.id||'Görev'},{key:'returnableContainerAssets',label:'İade edilebilir kap',name:x=>x.name||x.id||'Kap'}];
    const DIFF_FIELD_LABELS={lastContactAt:'Son görüşme',stockPool:'Alım günündeki ambalaj adedi',beforeQty:'Alım öncesi stok',beforeCost:'Alım öncesi birim maliyet',harvestYear:'Hasat yılı',acidity:'Asit (%)',fillingDate:'Dolum tarihi',bestBefore:'Son tüketim tarihi',phone:'Telefon',address:'Adres',shipmentId:'Parti kimliği',shipmentName:'Parti alımı',shipmentWeightKg:'Ağırlık (kg)',shipmentFreightManual:'Nakliye payı elle girildi',shipmentOrigins:'Birleştirme geçmişi',customer:'Müşteri',supplier:'Tedarikçi',supplierAdvanceRecipient:'Fazla ödemenin alıcısı',supplierAdvanceConfirmed:'Fazla ödeme teyidi',product:'Ürün',qty:'Miktar',qtyUnit:'Birim',saleTotal:'Sipariş toplamı',goodsCost:'Ham ürün bedeli',shipCost:'Nakliye gideri (hamaliye dahil)',handlingCost:'Nakliye hamaliyesi',pkgCost:'Ambalaj gideri',supplierPaidAmount:'Üreticiye ödenen',supplierAdvanceAmount:'Bilinçli fazla ödeme / avans',supplierAdvanceNote:'Fazla ödeme açıklaması',supplierExtraAmount:'Ek ödeme',supplierExtraStatus:'Ek ödeme kararı',supplierExtraNote:'Ek ödeme açıklaması',paidAmount:'Toplam ödeme',payment:'Ödeme durumu',delivery:'Teslim durumu',date:'Tarih',orderDate:'Sipariş tarihi',procurementDate:'Tedarik tarihi',promisedDate:'Söz verilen teslim tarihi',dueDate:'Vade tarihi',unitPrice:'Birim fiyat',cost:'Birim maliyet',collectedAmount:'Tahsilat',payments:'Tahsilat geçmişi',orderGroupId:'Parçalı teslimat bağlantısı',awaitingDelivery:'Teslim bekliyor',note:'Not',batchName:'Parti adı',batchCode:'Parti kodu',stockQtyAdded:'Parti başlangıç miktarı',stockBatchId:'Stok parti bağlantısı',name:'Ad',amount:'Tutar',partner:'Bayi',sentQty:'Verilen miktar',soldQty:'Satılan miktar',returnedQty:'İade miktarı',paymentTerm:'Vade türü',paidAt:'Ödeme tarihi',discountPct:'İndirim oranı',pkg:'Ambalaj',pkgCount:'Ambalaj adedi',members:'Grup üyeleri',status:'Durum',region:'Bölge',minStockThreshold:'Asgari ürün stoğu',pkgAlertThreshold:'Asgari ambalaj stoğu',lines:'Sipariş kalemleri',stockMovements:'Stok hareketleri',returnedStockMovements:'İade edilen stok hareketleri',movements:'Hareket geçmişi',pkgStock:'Ambalaj stoğu',pkgCosts:'Ambalaj birim maliyeti',listPrices:'Liste fiyatı',calc:'Maliyet hesabı',raw:'Ham ürün',pack:'Ambalaj',label:'Etiket',shipping:'Kargo',price:'Fiyat',ZeytinyağıBulk:'Zeytinyağı (toplu)',shippingCost:'Kargo gideri',deliveryDate:'Teslim tarihi',stockDeducted:'Stoktan düşüldü',saleUnitSnapshot:'Satış birimi',saleToStockFactorSnapshot:'Satış → stok katsayısı',stockUnitSnapshot:'Stok birimi',productId:'Ürün kimliği',customerId:'Müşteri kimliği',procurementId:'Tedarik kimliği',mergeWindowStart:'Birleştirme başlangıcı',mergeWindowEnd:'Birleştirme bitişi',createdAt:'Kayıt zamanı',updatedAt:'Güncelleme zamanı',archivedAt:'Arşivlenme zamanı',active:'Etkin',packages:'Ambalaj tanımları',purchaseUnit:'Alış birimi',saleUnit:'Satış birimi',stockUnit:'Stok birimi',purchaseToStockFactor:'Alış → stok katsayısı',saleToStockFactor:'Satış → stok katsayısı',quantityStep:'Miktar adımı',bulkPrice:'Toplu satış fiyatı',bulkPriceThreshold:'Toplu fiyat eşiği',batchPrefix:'Parti öneki',family:'Ürün ailesi',aliases:'Eski adlar',unit:'Birim',category:'Kategori',supplierAdvanceApplications:'Avans mahsupları',supplierAdvanceAppliedAmount:'Mahsup edilen avans',done:'Tamamlandı',text:'Görev',groupName:'Grup',periodDays:'Tekrar (gün)',nextDate:'Sonraki tarih',type:'Tür',personName:'Kişi',package:'Ambalaj',packageCount:'Ambalaj adedi',stockQty:'Stok karşılığı',total:'Toplam',costImpact:'Maliyet etkisi',productCostImpact:'Ürün maliyeti etkisi',packageCostImpact:'Ambalaj maliyeti etkisi',returnedPackageCount:'İade ambalaj adedi',packageStockDeducted:'Ambalaj stoktan düşüldü',legacyPartialCollectedAmount:'Eski kısmi tahsilat',oilKgPerLiter:'Zeytinyağı katsayısı (kg/L)',currentCustomer:'Müşterideki kişi',returnedAt:'İade tarihi',issuedAt:'Teslim tarihi',activeWeek:'Etkin hafta',dealerName:'Bayi adı',dealerSale:'Bayi satışı'};
    const DIFF_MONEY_FIELDS=/cost|price|amount|total|advance|paid|debt|revenue|profit|balance/i;
    function diffNestedText(key,value){const rows=Array.isArray(value)?value:[];if(!rows.length)return 'boş';if(key==='lines')return rows.map((x,i)=>'Kalem '+(i+1)+': '+String(x.product||'Ürün')+' · '+diffValueText('qty',x.qty)+' '+String(x.qtyUnit||(x.product==='Zeytinyağı'?'L':'kg'))+' · '+diffValueText('unitPrice',x.unitPrice)+' / birim · '+String(x.pkg||'Ambalajsız')+(Number(x.pkgCostSnapshot)>0?' ('+diffValueText('unitPrice',x.pkgCostSnapshot)+')':'')+' · indirim %'+diffValueText('discountPct',x.discountPct)).join(' | ');if(key==='stockMovements'||key==='returnedStockMovements')return rows.map((x,i)=>'Parti '+(i+1)+': '+String(x.batchCode||x.name||x.stockId||x.category||'Stok')+' · '+diffValueText('qty',x.qty)+' · '+diffValueText('cost',x.cost)+' / birim'+(x.procurementDate?' · tedarik '+fmtDate(x.procurementDate):'')).join(' | ');if(key==='payments')return rows.map(x=>(x.date?fmtDate(x.date):'Tarihsiz')+' '+fmtTRY(x.amount)+(x.note?' ('+x.note+')':'')).join(' | ');if(key==='members')return rows.map(String).join(', ');return rows.slice(0,8).map((x,i)=>typeof x==='object'?(String(x.name||x.title||x.message||x.type||x.id||('Kayıt '+(i+1)))+' · '+Object.entries(x).filter(([k])=>k!=='id').slice(0,4).map(([k,v])=>(DIFF_FIELD_LABELS[k]||k)+': '+(v&&typeof v==='object'?'detay değişti':String(v))).join(', ')):String(x)).join(' | ')+(rows.length>8?' · +'+(rows.length-8)+' kayıt':'');}
    function diffValueText(key,value){if(value===null||value===undefined||value==='')return '—';if(typeof value==='boolean')return value?'Evet':'Hayır';if(Array.isArray(value))return diffNestedText(key,value);if(value&&typeof value==='object')return Object.entries(value).map(([k,v])=>(DIFF_FIELD_LABELS[k]||k)+': '+(v&&typeof v==='object'?'detay değişti':String(v))).join(', ');if(typeof value==='number'&&DIFF_MONEY_FIELDS.test(key))return fmtTRY(value);if(typeof value==='number')return value.toLocaleString('tr-TR',{maximumFractionDigits:3});const text=fmtDate(value);return text.length>120?text.slice(0,117)+'…':text;}
    // Bulut (önce) ile bu cihaz (sonra) arasındaki farklar; ok işaretinin solu bulut, sağı bu cihazdır.
    function stateDiffLines(before,after){const rows=[];for(const cfg of DIFF_COLLECTIONS){const oldRows=Array.isArray(before[cfg.key])?before[cfg.key]:[],newRows=Array.isArray(after[cfg.key])?after[cfg.key]:[],keyOf=(item,index)=>String(item&&item.id||'#'+index),oldMap=new Map(oldRows.map((x,i)=>[keyOf(x,i),x])),newMap=new Map(newRows.map((x,i)=>[keyOf(x,i),x]));for(const [id,oldItem] of oldMap){if(!newMap.has(id)){rows.push('Yalnız bulutta: '+cfg.label+' · '+cfg.name(oldItem));continue;}const next=newMap.get(id),fields=[...new Set([...Object.keys(oldItem||{}),...Object.keys(next||{})])].filter(key=>key!=='id'&&JSON.stringify(oldItem?.[key])!==JSON.stringify(next?.[key]));if(!fields.length)continue;const details=fields.map(key=>{const label=DIFF_FIELD_LABELS[key]||key,oldVal=oldItem?.[key],newVal=next?.[key];return label+': '+diffValueText(key,oldVal)+' → '+diffValueText(key,newVal);});rows.push('Farklı: '+cfg.label+' · '+cfg.name(next)+' · '+details.join(' · '));}for(const [id,newItem] of newMap)if(!oldMap.has(id))rows.push('Yalnız bu cihazda: '+cfg.label+' · '+cfg.name(newItem));}const mapKeys=['pkgStock','pkgCosts','listPrices','calc'];for(const key of mapKeys){const oldMap=before[key]&&typeof before[key]==='object'?before[key]:{},newMap=after[key]&&typeof after[key]==='object'?after[key]:{};for(const name of new Set([...Object.keys(oldMap),...Object.keys(newMap)])){if(JSON.stringify(oldMap[name])===JSON.stringify(newMap[name]))continue;rows.push('Farklı: '+(DIFF_FIELD_LABELS[key]||key)+' · '+(DIFF_FIELD_LABELS[name]||name)+': '+diffValueText(key==='pkgStock'?'qty':'cost',oldMap[name])+' → '+diffValueText(key==='pkgStock'?'qty':'cost',newMap[name]));}}const handled=new Set([...DIFF_COLLECTIONS.map(x=>x.key),...mapKeys]);for(const key of new Set([...Object.keys(before),...Object.keys(after)])){if(handled.has(key)||!DIFF_FIELD_LABELS[key])continue;const oldVal=before[key],newVal=after[key];if(JSON.stringify(oldVal)===JSON.stringify(newVal))continue;if((oldVal&&typeof oldVal==='object')||(newVal&&typeof newVal==='object'))continue;rows.push('Farklı: '+DIFF_FIELD_LABELS[key]+': '+diffValueText(key,oldVal)+' → '+diffValueText(key,newVal));}return rows;}
    // Bildirim, alt menünün gerçek yüksekliğine göre yerleşir (menü açılınca veya yazı büyüyünce de).
    function bindBottomDock(){
      const nav=document.querySelector('header.sticky > div:nth-child(2)');
      if(typeof ResizeObserver==='undefined'||!nav)return;
      const measure=()=>document.documentElement.style.setProperty('--dock-h',nav.offsetHeight+'px');
      new ResizeObserver(measure).observe(nav,{box:'border-box'});measure();
    }
    bindBottomDock();
    // Pencereler: Escape en üsttekini kapatır, Sekme tuşu pencerenin içinde kalır, kapanınca odak geri döner.
    const DISMISSIBLE_MODALS=['dashboardDetailModal','formDialog','customerModal','cloudModal'];
    let modalReturnFocus=null;
    function setModalOpen(id,open){
      const box=document.getElementById(id);if(!box)return;
      if(open&&box.classList.contains('hidden')&&!DISMISSIBLE_MODALS.some(other=>other!==id&&openModal()===other))modalReturnFocus=document.activeElement;
      box.classList.toggle('hidden',!open);box.classList.toggle('flex',open);
      if(open)(box.querySelector?.('[data-autofocus]')||box.querySelector?.('input:not([type=hidden]):not(.hidden),select,button'))?.focus?.();
      else{modalReturnFocus?.focus?.();modalReturnFocus=null;if(id==='formDialog'&&formDialogSpec?.onClose){const closed=formDialogSpec.onClose;formDialogSpec.onClose=null;closed();}}
    }
    function openModal(){return DISMISSIBLE_MODALS.find(id=>{const box=document.getElementById(id);return box&&!box.classList.contains('hidden');});}
    document.addEventListener('keydown',event=>{
      const id=openModal();if(!id)return;
      if(event.key==='Escape'){event.preventDefault();setModalOpen(id,false);return;}
      if(event.key!=='Tab')return;
      const box=document.getElementById(id),items=[...box.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex="0"]')].filter(node=>!node.disabled&&node.offsetParent!==null);
      if(!items.length)return;
      const first=items[0],last=items[items.length-1],inside=box.contains(document.activeElement);
      if(event.shiftKey&&(!inside||document.activeElement===first)){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&(!inside||document.activeElement===last)){event.preventDefault();first.focus();}
    });
    ['customerModal','cloudModal','formDialog'].forEach(id=>document.getElementById(id)?.addEventListener('mousedown',event=>{if(event.target===event.currentTarget)setModalOpen(id,false);}));

    /* Kayıt düzeltme penceresi. Alanlar tek ekranda toplanır; hesaplama ve doğrulama, yanıtları
       ask(etiket, varsayılan, anahtar) ile isteyen mevcut düzeltme akışında kalır. */
    let formDialogSpec=null;
    function formDialogValues(){
      const values={};
      formDialogSpec.fields.forEach(field=>{const input=document.getElementById('formDialogField_'+field.key);values[field.key]=input?input.value:String(field.value??'');});
      return values;
    }
    function renderFormDialogFields(values){
      const host=document.getElementById('formDialogFields');
      host.innerHTML=formDialogSpec.fields.map(field=>{
        if(field.visible&&!field.visible(values))return '';
        const id='formDialogField_'+field.key,css='mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-white';
        if(field.type==='note')return '<div class="sm:col-span-2 rounded-xl border bg-white p-4 text-sm">'+field.lines(values).map(text=>'<p>'+escapeHtml(text)+'</p>').join('')+'</div>';
        let control;
        if(field.type==='select'){
          const options=field.options(values);
          if(!options.some(option=>String(option.value)===String(values[field.key])))values[field.key]=options.length?String(options[0].value):'';
          control='<select '+'id="'.concat(id)+'" class="'+css+'">'+options.map(option=>'<option value="'+escapeHtml(option.value)+'"'+(String(option.value)===String(values[field.key])?' selected':'')+'>'+escapeHtml(option.label)+'</option>').join('')+'</select>';
        }else control='<input '+'id="'.concat(id)+'" type="'+(field.type||'text')+'"'+(field.type==='number'?' inputmode="decimal" min="'+(field.min??0)+'" step="'+(field.step?field.step(values):'any')+'"':'')+(field.required===false?'':' required')+' value="'+escapeHtml(values[field.key]??'')+'" class="'+css+'" />';
        const label=typeof field.label==='function'?field.label(values):field.label;
        return (field.section?'<p class="sm:col-span-2 pt-2 border-t text-sm font-semibold">'+escapeHtml(field.section)+'</p>':'')+'<label class="text-xs text-[#60675e]'+(field.wide?' sm:col-span-2':'')+'">'+escapeHtml(label)+control+'</label>';
      }).join('');
    }
    function openFormDialog(spec){
      formDialogSpec=spec;
      document.getElementById('formDialogTitle').textContent=spec.title;
      document.getElementById('formDialogIntro').textContent=spec.intro||'';
      document.getElementById('formDialogSubmit').textContent=spec.submitLabel||'Kaydet';
      const alternate=document.getElementById('formDialogAlternate');
      alternate.classList.toggle('hidden',!spec.alternate);alternate.textContent=spec.alternate?spec.alternate.label:'';
      renderFormDialogFields(Object.fromEntries(spec.fields.map(field=>[field.key,String(field.value??'')])));
      setModalOpen('formDialog',true);
    }
    // Gerçek sayfa dışında (testlerde) aynı akış tarayıcı soru kutularıyla çalışır.
    function editWithDialog(spec,apply){
      if(typeof HTMLElement==='undefined'){apply((label,fallback)=>prompt(label,fallback));return;}
      openFormDialog({...spec,onSubmit:values=>apply((label,fallback,key)=>key in values?String(values[key]):fallback)});
    }
    document.getElementById('formDialogFields')?.addEventListener('change',event=>{
      if(!formDialogSpec||event.target.tagName!=='SELECT')return;
      const id=event.target.id;
      const values=formDialogValues();
      formDialogSpec.onChange?.(id.replace('formDialogField_',''),values);
      renderFormDialogFields(values);
      document.getElementById(id)?.focus?.();
    });
    document.getElementById('formDialogForm')?.addEventListener('submit',event=>{
      event.preventDefault();
      if(formDialogSpec&&formDialogSpec.onSubmit(formDialogValues())===true)setModalOpen('formDialog',false);
    });
    document.getElementById('formDialogAlternate')?.addEventListener('click',()=>formDialogSpec?.alternate?.run());
    document.getElementById('formDialogClose')?.addEventListener('click',()=>setModalOpen('formDialog',false));
    document.getElementById('formDialogCancel')?.addEventListener('click',()=>setModalOpen('formDialog',false));
    function computeCalc() {
      const c = state.calc;
      const direct = (Number(c.raw) || 0) + (Number(c.pack) || 0) + (Number(c.label) || 0) + (Number(c.shipping) || 0);
      const price = Number(c.price) || 0;
      const deductions = 0;
      const netProfit = price - direct;
      const marginPct = price > 0 ? (netProfit / price) * 100 : 0;
      const breakEven = direct;
      return { direct, deductions, netProfit, marginPct, breakEven };
    }

    function switchTab(tabName) {
      const validTabs = Array.from(document.querySelectorAll('[role="tab"]')).map(btn => btn.dataset.tab);
      if (!validTabs.includes(tabName)) tabName = 'overview';
      try { localStorage.setItem('hasatdefter_active_tab', tabName); } catch (_) {}
      document.querySelectorAll('[role="tab"]').forEach(btn => {
        btn.setAttribute('aria-selected', String(btn.dataset.tab === tabName));
      });
      const activeTab = document.querySelector('[role="tab"][aria-selected="true"]');
      document.getElementById('pageTitle').textContent = activeTab?.querySelector?.('.nav-long')?.textContent || 'HasatDefter';
      document.getElementById('pageDate').textContent = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
      document.getElementById('navMoreBtn').classList.toggle('is-current', !!activeTab && !activeTab.hasAttribute?.('data-primary'));
      const panelGroups = {
        overview: ['today', 'overview'],
        orders: ['orders'],
        customers: ['customers'],
        products: ['products'],
        stock: ['stock', 'non-sales'],
        procurement: ['procurement'],
        packaging: ['packaging'],
        'cost-management': ['calculator', 'cost-management'],
        tasks: ['tasks', 'reminders'],
        reports: ['smart-analysis']
      };
      const visiblePanels = new Set(panelGroups[tabName] || [tabName]);
      ['today', 'overview', 'stock', 'procurement', 'orders', 'customers', 'products', 'packaging', 'calculator', 'tasks', 'reminders', 'non-sales', 'cost-management', 'smart-analysis'].forEach(name => {
        document.getElementById('panel-' + name).classList.toggle('hidden', !visiblePanels.has(name));
      });
      document.querySelector('[role="tab"][aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
      if (tabName === 'customers') renderCustomers();
      if (tabName === 'products') renderProductCatalog();
      if (tabName === 'packaging' || tabName === 'cost-management') renderCostManagement();
      if (tabName === 'reports') renderAnalyticsCenter();
    }


    function renderKpiTrendSparklines() {
      const delivered = salesOrders();
      const monday = date => { const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); const day = (d.getDay()+6)%7; d.setDate(d.getDate()-day); d.setHours(0,0,0,0); return d; };
      const currentWeek = monday(new Date());
      const buckets = Array.from({length:6},(_,i)=>({start:new Date(currentWeek.getTime()-(5-i)*7*86400000),revenue:0,profit:0,complete:true}));
      delivered.forEach(order=>{
        const date=new Date(HasatLogic.saleDateKey(order)+'T12:00:00');
        if(!Number.isFinite(date.getTime())) return;
        const week=monday(date), index=buckets.findIndex(b=>b.start.getTime()===week.getTime());
        if(index<0)return;
        buckets[index].revenue+=Number(order.saleTotal)||0;
        const profit=computeOrderNetProfit(order);
        if(profit.net===null){buckets[index].complete=false;} else buckets[index].profit+=Number(profit.net)||0;
      });
      const draw=(id,values,color)=>{
        const svg=document.getElementById(id);if(!svg)return;
        if(!values.length||values.every(v=>v===0)){svg.innerHTML='<path d="M2 20 L118 20" stroke="#cbd5c8" stroke-width="1.5" fill="none"/>';return;}
        const min=Math.min(0,...values),max=Math.max(1,...values),range=max-min||1;
        const points=values.map((v,i)=>(4+i*112/(values.length-1||1))+','+(20-((v-min)/range)*16)).join(' ');
        svg.innerHTML='<polyline points="'+points+'" fill="none" stroke="'+color+'" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>';
      };
      draw('kpiRevenueSpark',buckets.map(b=>b.revenue),'#5f7f3e');
      draw('kpiProfitSpark',buckets.map(b=>b.profit),'#c09a61');
      draw('kpiMarginSpark',buckets.map(b=>b.revenue>0&&b.complete?b.profit/b.revenue*100:0),'#86a9bd');
      const trend=(id,values,complete=true,points=false)=>{
        const el=document.getElementById(id);if(!el)return;
        // Süren hafta henüz tamamlanmadığı için son iki tamamlanmış hafta karşılaştırılır.
        const a=values[values.length-3]||0,b=values[values.length-2]||0;
        el.title='Son tamamlanan hafta, bir önceki haftayla karşılaştırılır.';
        if(!complete){el.textContent='Eksik maliyet';return;}
        if(a===0&&(b===0||!points)){el.textContent='Son 6 hafta';return;}
        const pct=points?b-a:(b-a)/Math.abs(a)*100;
        el.textContent=(pct>0?'↑ ':pct<0?'↓ ':'→ ')+(points?fmtNum(Math.abs(pct),1)+' puan':fmtPct(Math.abs(pct)));
        el.className='whitespace-nowrap text-xs '+(pct>0?'text-olive-700':pct<0?'text-amber-700':'text-[#69766d]');
      };
      trend('kpiRevenueTrend',buckets.map(b=>b.revenue));
      trend('kpiProfitTrend',buckets.map(b=>b.profit),buckets.slice(-3,-1).every(b=>b.complete));
      trend('kpiMarginTrend',buckets.map(b=>b.revenue>0&&b.complete?b.profit/b.revenue*100:0),buckets.slice(-3,-1).every(b=>b.complete),true);
    }
    function renderAll() {
      const rawStockVal = state.stock.reduce((acc, item) => acc + item.qty * item.cost, 0);
      const pkgCatalogVal = Object.keys(state.pkgCosts || {}).reduce((a, k) => a + (Number(state.pkgCosts[k]) || 0) * (Number((state.pkgStock || {})[k]) || 0), 0);
      const totalStockVal = rawStockVal + pkgCatalogVal;
      const prodMin = Number(state.minStockThreshold) || 0;
      const pkgMin = Number(state.pkgAlertThreshold) || 0;
      const alerts = HasatLogic.stockAlerts(state), lowProducts = new Set(alerts.products.map(row => row.key));
      const alertProdEl = document.getElementById('alertProductMin');
      const alertPkgEl = document.getElementById('alertPkgMin');
      if (alertProdEl) alertProdEl.value = String(prodMin);
      if (alertPkgEl) alertPkgEl.value = String(pkgMin);
      const oilFactorInput = document.getElementById('oilKgPerLiterInput');
      if (oilFactorInput && document.activeElement !== oilFactorInput) oilFactorInput.value = Number(state.oilKgPerLiter || DEFAULT_OIL_KG_PER_LITRE).toFixed(3);
      const openTasks = state.tasks.filter(t => !t.done);
      const calcRes = computeCalc();

      document.getElementById('kpiStockValue').textContent = fmtTRY(totalStockVal);
      renderWeeklyPreview();
      renderToday();
      if (!document.getElementById('panel-customers')?.classList.contains('hidden')) renderCustomers();
      updateCloudUI();
      if (!document.getElementById('panel-smart-analysis')?.classList.contains('hidden')) renderAnalyticsCenter();
      const supplierDebt = (state.procurements || []).reduce((a, p) => {
        return a + getSupplierPayable(p);
      }, 0);
      const legacyProcurementBalance = (state.procurements || []).reduce((sum, p) => sum + getLegacyUnallocatedBalance(p), 0);
      const supplierAdvanceTotal = (state.procurements || []).reduce((sum, p) => sum + getSupplierAdvance(p), 0);
      document.getElementById('kpiStockMeta').textContent = [state.stock.filter(item => Number(item.qty) > 0.0005).length + ' parti stokta',
        ...[['Üretici borcu', supplierDebt], ['Tedarikçi avansı', supplierAdvanceTotal], ['Eski kayıt bakiyesi', legacyProcurementBalance]].filter(([, value]) => Math.abs(value) >= 0.005).map(([label, value]) => label + ': ' + fmtTRY(value))].join(' · ');
      const actualMetrics = HasatLogic.calculateSalesFinancials(
        HasatLogic.salesRecords(state), state.operatingExpenses || [], state.wasteLogs || []
      );
      document.getElementById('kpiProfitMeta').textContent = actualMetrics.costDataComplete
        ? `Kayıtlı gider + fire: ${fmtTRY(actualMetrics.operatingExpenseTotal + actualMetrics.wasteCost)}`
        : `${actualMetrics.incompleteCostOrders} satışta maliyet eksiği`;
      document.getElementById('kpiNetProfit').textContent = actualMetrics.netProfit === null
        ? 'Hesaplanamıyor' : fmtTRY(actualMetrics.netProfit);
      document.getElementById('kpiMargin').textContent = actualMetrics.profitMarginPct === null
        ? '—' : fmtPct(actualMetrics.profitMarginPct);
      document.getElementById('kpiBreakEven').textContent = actualMetrics.costDataComplete
        ? `Satış kârı: ${fmtTRY(actualMetrics.salesProfit)}`
        : 'Maliyet kayıtlarını tamamlayın';
      document.getElementById('kpiOpenTasks').textContent = String(openTasks.length);
      const totalRevenue = actualMetrics.revenue, collected = actualMetrics.collected;
      const remainingReceivable = Math.max(0, totalRevenue - collected);
      document.getElementById('kpiRevenue').textContent = fmtTRY(totalRevenue);
      document.getElementById('kpiCollected').textContent = `Tahsilat: ${fmtTRY(collected)} · Kalan: ${fmtTRY(remainingReceivable)}`;
      document.getElementById('kpiLowStock').textContent = `${alerts.products.length + alerts.packages.length} kritik stok uyarısı`;
      const stockComposition=document.getElementById('kpiStockComposition');
      if(stockComposition){const raw=Math.max(0,rawStockVal),total=raw+Math.max(0,pkgCatalogVal),pct=total>0?raw/total*100:100;stockComposition.innerHTML='<div class="h-full bg-[#5f7f3e] rounded-full" style="width:'+pct.toFixed(1)+'%"></div>';stockComposition.title='Ürün stok değeri '+fmtTRY(raw)+' · Ambalaj stok değeri '+fmtTRY(pkgCatalogVal);}
      renderKpiTrendSparklines();
      const stockSummary=document.getElementById('stockSummaryGrid');
      if(stockSummary){const lotCount=(state.stock||[]).filter(item=>Number(item.qty)>0.0005).length,stockQty=(state.stock||[]).reduce((sum,item)=>sum+(Number(item.qty)||0),0);stockSummary.innerHTML=[['Stoktaki parti',String(lotCount)],['Toplam stok',stockQty.toLocaleString('tr-TR',{maximumFractionDigits:2})+' kg'],['Ürün stok değeri',fmtTRY(rawStockVal)]].map(([label,value])=>'<div class="rounded-xl border border-[#e7e9e1] bg-[#fbfcf9] p-3"><p class="text-xs text-[#758071]">'+label+'</p><p class="mt-1 text-base font-semibold text-[#26382b]">'+value+'</p></div>').join('');}
      const productStockSummary=document.getElementById('productStockSummaryGrid');
      if(productStockSummary){
        const groups=new Map();
        (state.stock||[]).forEach(batch=>{
          const product=String(batch.category||batch.name||'Belirtilmemiş');
          const row=groups.get(product)||{qty:0,value:0,lots:0};
          const qty=Number(batch.qty)||0,cost=Number(batch.cost)||0;
          row.qty+=qty;row.value+=qty*cost;row.lots+=1;groups.set(product,row);
        });
        const rows=[...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0],'tr'));
        productStockSummary.innerHTML=rows.length
          ? '<div class="overflow-x-auto rounded-xl border border-[#e7e9e1] bg-white"><div class="px-3.5 py-2.5 border-b border-[#edf0ea] text-xs font-semibold text-[#4b5b4d]">Ürün bazında toplam stok</div><table class="w-full text-sm"><thead class="bg-[#f8faf7] text-xs text-[#69766d]"><tr><th class="px-3 py-2 text-left">Ürün</th><th class="px-3 py-2 text-right">Parti</th><th class="px-3 py-2 text-right">Toplam stok</th><th class="px-3 py-2 text-right">Ort. maliyet / kg</th><th class="px-3 py-2 text-right">Stok değeri</th></tr></thead><tbody class="stock-products divide-y divide-[#edf0ea]">'+rows.map(([product,row])=>'<tr><td class="px-3 py-2.5 font-medium">'+escapeHtml(product)+'</td><td class="px-3 py-2.5 text-right">'+row.lots+'</td><td class="px-3 py-2.5 text-right font-semibold">'+row.qty.toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+' kg</td><td class="px-3 py-2.5 text-right">'+fmtTRY(row.qty>0?row.value/row.qty:0)+'</td><td class="px-3 py-2.5 text-right">'+fmtTRY(row.value)+'</td></tr>').join('')+'</tbody></table></div>'
          : '<div class="rounded-xl border border-dashed border-[#dfe5dc] p-3 text-xs text-[#758071]">Henüz ürün stoğu bulunmuyor.</div>';
      }

      // Calculator fields & output
      const c = state.calc;
      document.getElementById('calcRaw').value = c.raw;
      document.getElementById('calcPack').value = c.pack;
      document.getElementById('calcLabel').value = c.label;
      document.getElementById('calcShipping').value = c.shipping;
      document.getElementById('calcPrice').value = c.price;

      document.getElementById('outDirectCost').textContent = fmtTRY(calcRes.direct);
      document.getElementById('outBreakEven').textContent = fmtTRY(calcRes.breakEven);
      document.getElementById('outNetProfit').textContent = fmtTRY(calcRes.netProfit);
      document.getElementById('outMarginPct').textContent = fmtPct(calcRes.marginPct);

      // Stock Table
      const tbody = document.getElementById('stockTableBody');
      const inStock = state.stock.filter(item => Number(item.qty) > 0.0005), finished = state.stock.filter(item => !(Number(item.qty) > 0.0005));
      document.getElementById('stockFinished').classList.toggle('hidden', !finished.length);
      document.getElementById('stockFinishedCount').textContent = finished.length + ' parti';
      document.getElementById('stockFinishedList').innerHTML = finished.map(item => `<li data-stock-batch="${escapeHtml(item.id)}" tabindex="0" role="button"><span>${escapeHtml(fmtDate(item.name))}<small>${escapeHtml(item.category)}</small></span><span>${fmtTRY(item.cost)} / ${escapeHtml(item.unit || 'kg')}</span></li>`).join('');
      tbody.innerHTML = inStock.map(item => {
        const isLow = lowProducts.has(String(item.productId || item.category));
        return `
          <tr data-stock-batch="${escapeHtml(item.id)}" tabindex="0" role="button" class="cursor-pointer hover:bg-[#f7f8f4]">
            <td class="py-3 pr-4 font-medium">${escapeHtml(fmtDate(item.name))}</td>
            <td class="py-3 px-3 text-[#60675e]">${escapeHtml(item.category)}</td>
            <td class="py-3 px-3 text-right ${isLow ? 'text-amberwarm-700 font-semibold' : ''}">${fmtNum(item.qty)} ${escapeHtml(item.unit || 'kg')}</td>
            <td class="py-3 px-3 text-right">${fmtTRY(item.cost)}</td>
            <td class="py-3 pl-3 text-right font-medium">${fmtTRY(item.qty * item.cost)}</td>
          </tr>
        `;
      }).join('') || '<tr><td colspan="5" class="py-4 text-xs text-[#60675e]">Stokta ürün yok.</td></tr>';

      // Overview Stock List
      document.getElementById('overviewStockList').innerHTML = inStock.slice(0, 4).map(item => `
        <div class="py-2.5 flex items-center justify-between text-sm">
          <div>
            <p class="font-medium">${escapeHtml(fmtDate(item.name))}</p>
            <p class="text-xs text-[#60675e]">${escapeHtml(item.category)} · ${fmtNum(item.qty)} ${escapeHtml(item.unit || 'kg')}</p>
          </div>
          <span class="font-semibold">${fmtTRY(item.qty * item.cost)}</span>
        </div>
      `).join('');

      // Tasks
      const filteredTasks = state.tasks.filter(t => {
        if (state.taskFilter === 'open') return !t.done;
        if (state.taskFilter === 'done') return t.done;
        return true;
      });
      document.getElementById('taskList').innerHTML = filteredTasks.map(t => `
        <li class="py-3 flex items-center justify-between gap-3">
          <label class="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
            <input type="checkbox" data-toggle-task="${escapeHtml(t.id)}" ${t.done ? 'checked' : ''} class="w-4 h-4 accent-olive-800 rounded" />
            <span class="text-sm truncate ${t.done ? 'line-through text-[#8a9188]' : ''}">${escapeHtml(t.text)}</span>
          </label>
          <button type="button" data-del-task="${escapeHtml(t.id)}" class="text-xs text-[#60675e] hover:text-red-700">Kaldır</button>
        </li>
      `).join('') || '<li class="py-4 text-sm text-[#60675e]">Bu filtrede görev yok.</li>';

      document.getElementById('overviewTaskList').innerHTML = openTasks.slice(0, 4).map(t => `
        <div class="py-2.5 flex items-center gap-2.5 text-sm">
          <span class="w-2 h-2 rounded-full bg-amberwarm-600 shrink-0"></span>
          <span class="truncate">${escapeHtml(t.text)}</span>
        </div>
      `).join('') || '<p class="py-3 text-sm text-[#60675e]">Tüm görevler tamamlandı.</p>';

      document.querySelectorAll('.task-filter').forEach(btn => {
        const active = btn.dataset.filter === state.taskFilter;
        btn.className = `task-filter px-3 py-1 rounded-lg text-xs font-medium ${active ? 'bg-olive-800 text-white' : 'bg-[#efede7] text-[#4b5249]'}`;
      });

      renderSalesFinancialSummary();
    }



# HasatDefter — Çalışma Kuralları

1. Proje Dili ve İletişim:
   - Her zaman Türkçe yanıt ver; açıklamaları sade, net ve anlaşılır tut.
   - Teknik bir değişiklik yapmadan önce hangi dosyaları neden değiştireceğini kısaca özetle.

2. Uygulama Yapısı ve Mimari:
   - HasatDefter'in dosya organizasyonunu ve her dosyanın (index.html, app-logic.js, cloud-sync.js, product-catalog.js, analytics-engine.js, design-system.css, manifest.webmanifest, service-worker.js, firestore.rules vb.) görevini belgeleyerek sabit referans hâline getir.
   - Dosya referansı:
     - `index.html`: Tüm ekranların ve formların HTML'i.
     - `src/`: Arayüz betiği, ekranlara göre numaralı parçalar hâlinde; her dosyanın ilk satırı içeriğini söyler. Durum (state), kayıt ve geri alma (`saveState`, `undoLastSave`, `commitResult`) `01-kayit.js`, ortak biçimlendirme `00-ortak.js` içindedir. Yeni işlev kendi ekranının dosyasına yazılır.
     - `app.js`: `src/` parçalarının `npm run build` ile birleştirilmiş hâli; tarayıcıya bu gider, elle düzenlenmez.
     - `app-logic.js`: Saf hesaplama: birim dönüşümü, FIFO, tahsilat geçmişi, kısmi teslimat bölme, finansal toplamlar.
     - `src/ledger/`: Defter işlemleri (`HasatLedger`): kaydı ve isteği alır, yeni kaydı ya da gerekçeli reddi döndürür. Veri göçü (`05-veri-gocu.js`: `defaultState`, `normalizeState`), ürün ve fiyat, stok ve bidon, sipariş kaydı ve kârı, teslimat, tahsilat, iade, fire, konsinye, bayi satışı, tedarik, ambalaj, gider, haftalık kapanış, müşteri ve görevler ayrı parçalardadır.
     - `ledger.js`: `src/ledger/` parçalarının derlenmiş hâli; elle düzenlenmez. Üst düzey her `function` kendiliğinden dışarı açılır.
     - `product-catalog.js`: Ürün ve ambalaj tanımları, birim dönüşümü, kayıtları kalıcı ürün kimliğine bağlama.
     - `analytics-engine.js`: Analiz Merkezi hesapları, veri denetimi ve soru yanıtları.
     - `cloud-sync.js`: Supabase oturumu, revizyon kontrollü kayıt, canlı eşitleme ve çakışma koruması.
     - `design-system.css`: Bütün stiller. Üstte temel stiller, altta onların üzerine yazan tasarım sistemi durur; sıra değişmez. `index.html` içine `<style>` eklenmez.
     - `manifest.webmanifest`: PWA adı, renkleri ve simgeleri.
     - `service-worker.js`: Çevrimdışı önbellek (`CACHE_NAME`, `APP_SHELL`).
     - `firestore.rules`, `firebase.json`, `.firebaserc`: Firebase kuralları, barındırma ve içerik güvenlik politikası (CSP).
     - `vendor/`: `npm run build` ile üretilen kütüphane, simge, yazı tipi ve Tailwind dosyaları; elle düzenlenmez.
     - `scripts/`: `build.mjs` derler, `validate.mjs` doğrular, `csp.mjs` CSP özetlerini hesaplar, `page.cjs` parçaları birleştirir ve testlere sayfayı betiğiyle birlikte verir.
     - `tests/`: Node.js regresyon testleri.
     - `.github/workflows/firebase-hosting.yml`: `main` dalını test edip canlıya yayınlar.

3. Sabit İş Mantığı ve Birim/Hesaplama Hassasiyeti:
   - Zeytinyağı (1L cam şişe, 1L plastik şişe, 3L plastik şişe, 3L teneke, 5L teneke), kuru incir (0.5 kg, 1 kg, 2 kg kap ve poşet) ve ceviz ambalaj/stok mantığını koru.
   - Stok düşümü, maliyet, kâr ve kısmi teslimat/ödeme hesaplarında ondalık yuvarlama (kuruş) ve birim düşüm hatalarına izin verme.

4. Mobil Uyumlu Tasarım (PWA) ve Önbellek Kuralı:
   - Mobil uyumlu (PWA) arayüzü, mevcut zeytin yeşili tasarımı ve manifest.webmanifest yapısını bozma.
   - Arayüz veya JS dosyalarında değişiklik yaptığında eski önbelleğin takılı kalmaması için service-worker.js önbellek sürüm numarasını (CACHE_NAME/version) kontrol edip güncelle.

5. Veri Güvenliği ve Bulut Senkronizasyonu:
   - cloud-sync.js veri şemasını geriye dönük uyumlu tut; mevcut kullanıcı, satış ve stok kayıtlarını sıfırlayacak veya ezecek değişiklikler yapma.
   - Kullanıcı açıkça onaylamadan firestore.rules güvenlik kurallarını gevşetme.

6. Çalışma Prensibi ve Kod Kalitesi:
   - Gereksiz yeni dosya oluşturma; tüm dosyayı baştan yazmak yerine sadece ilgili satırları güncelle.
   - Kod değişikliği sonrasında tests/ ve scripts/ altındaki mevcut testleri/kontrolleri çalıştırarak hata olmadığını doğrula.
   - Önemli her güncellemeden sonra ne değiştiğini kısaca özetle ve yedekleme için Git commit öner.

7. Ek Bulgular ve Kritik Notlar:
   - Tarama sırasında fark ettiğin kritik dosya, bağımlılık veya potansiyel riskleri mantığıyla birlikte bu bölüme belgeleyip koru.
   - Bulut verisi Supabase'dedir (`hasat_user_state`); uygulama Firestore kullanmaz, Firebase yalnızca barındırma içindir. Veri güvenliği Supabase RLS kurallarına bağlıdır.
   - `src/` değişince `npm run build` şarttır; yoksa `app.js` eski kalır. `index.html` içindeki küçük betik değişince de şarttır; CSP özeti eski kalırsa o betik çalışmaz.
   - `src/` parçaları tek kapsamı paylaşır ve ad sırasıyla birleşir; ES modülü değildir. İşlev tanımları dosyalar arasında taşınabilir; açılışta çalışan satırların ve `let`/`const` tanımlarının sırası değişirse açılış bozulabilir. Betik içeriğini arayan test `index.html` yerine `readPage` kullanır, yoksa boş yere geçer. Aynı adlı ikinci işlev ilkini sessizce ezer; `validate.mjs` bunu durdurur.
   - Para ve stok hesabı ekran kodunda durmaz. Kaydı değiştiren yeni hesap `src/ledger/` altındaki kendi konusunun parçasına yazılır, ilk parametresi `state` olur, ekrana ve depoya dokunmaz (`validate.mjs` bunu durdurur) ve `tests/ledger.test.cjs` içinde ekransız denenir. `src/` içindeki aynı adlı tek satırlık işlevler yalnız `state` ekleyip oraya geçer; içlerine hesap yazılmaz.
   - Kaydı değiştiren defter işlemi `change` ile kopyada çalışır; ret `refuse(gerekçe)`, başarı `done(bildirim)` döner. Ekran sonucu yalnız `commitResult` ile uygular: gerekçeyi gösterir, kaydeder, kaydedemezse geri döner ve `renderRecords` ile bütün listeleri tazeler. Düzeltme pencereleri yanıtı `read(alan, varsayılan)` ile verir; `null` vazgeçmektir. Silmede ret, soru sorulmadan önce gösterilir. Tedarik ve ambalaj işlemleri de buna uyar; her ambalaj işlemi `packageDone` ile biter. `commitResult` işlevinin üçüncü parametresi, stok ve paraya dokunmayan küçük kayıtta yalnız gereken bölümü tazeler. Kayıttan türetilen hafta kapanışı `keepDerived` ile yazılır; geri alınmaz ve bulut yazımı başlatmaz.
   - Ekran kodu kaydın içine hiç yazmaz: `validate.mjs` `src/` içindeki doğrudan yazmaları durdurur, testlerdeki uygulama düzeneği uygulanan kaydı kilitler (`lockRecord`) ve dolaylı yazma testi düşürür. `state` yalnız `01-kayit.js`, yedekten yükleme (`07`) ve buluttan yükleme (`21`) içinde yer değiştirir; görünüm tercihi (`setViewPreference`) tek istisnadır.
   - Veri göçü (`HasatLedger.normalizeState`) verilen kayda dokunmaz ve yinelenince sonucu değiştirmez; yeni göç adımı eklenirse eski şemalı kayıtla `tests/ledger.test.cjs` içinde denenir.
   - Liste fiyatı `listPrices` ile ürün tanımında, zeytinyağı katsayısı `oilKgPerLiter` ile zeytinyağı tanımında durur; siparişe ürün tanımındaki değer uygulanır. İkisi yalnız `setListPrice`, `setOilFactor` ve `saveProduct` ile birlikte yazılır; kutular `listPriceOf` değerini gösterir.
   - Sipariş ekleme, düzeltme ve birleştirme tek yerden geçer: `HasatLedger.placeOrder`. Verilen kayda dokunmaz; ret (`message`, `field`), soru (`ask`) veya yeni kayıt (`state`, `outcome`) döner. Ekran `readOrderForm` ile formu okur, sonucu gösterir.
   - `renderAll` yalnız sırayı tutar; her bölümü kendi dosyasındaki işlev çizer (`renderOverviewCards`, `renderStockPanel`, `renderTasks`, `renderCalculator`). Stok değeri `stockWorth` ile okunur.
   - Bilinen ambalaj hacimleri yalnız `app-logic.js` içindedir; ürün tanımında hacim yoksa `HasatLogic.knownPackageCapacity` kullanılır, ekran dosyasına hacim tablosu yazılmaz. Fire ve hediyede poşet 0 sayılır, miktar elle yazılır (`wastePackageCapacity`).
   - Ekran işlevlerinin testleri `tests/screens.test.cjs` içindedir; yeni ekran işlevi orada veya kendi konusunun testinde denenir.
   - `main` dalına gönderilen kod testlerden geçince otomatik canlıya çıkar.
   - Uygulama en fazla 12. veri şemasını açar; şema numarası artarsa eski sürümlü cihazlar veriyi reddeder.
   - Kısmi teslimat, `orderGroupId` ile bağlı ayrı kayıtlardır. Teslim edilmeyen hiçbir sipariş ciroya ve alacağa girmez; satış toplamlarında `salesOrders()` kullanılır.
   - Yeni sipariş kendiliğinden birleştirilmez; aynı gün veya bir gün önceki teslim edilmiş sipariş için kullanıcıya sorulur (`askOrderMerge`).
   - Tahsilatta toplam `collectedAmount` alanıdır, `payments` yalnızca geçmiştir; değişiklik `HasatLogic.setOrderCollected` ile yapılır.
   - Müşteri telefonu ve adresi yalnız müşteri kaydında durur; yapay zekâ analiz dosyasına ve müşteriye giden mesajlara eklenmez. Siparişler müşteriye adıyla bağlıdır, ad değişikliği tüm bağlı kayıtları güncellemeden yapılmaz.
   - Müşteri iadesi `HasatLedger.returnItems` ve `undoReturn` ile, bölme hesabı `HasatLogic.splitOrderForReturn` ile işlenir: sipariş satırı, FIFO hareketi, ambalaj, tutar ve tahsilat birlikte azalır. Satılamayan ürünün hareketi siparişten fire kaydına taşınır; stok ikinci kez düşülmez. İade geçmişi `customerReturns` alanındadır; `undo` parçası geri alma içindir ve yapay zekâ dosyasına eklenmez. İlgili kayıt sonradan değiştiyse geri alma durur.
   - Hasat yılı, asit, dolum ve son tüketim tarihi yalnız tedarik kaydında durur. Belge başlığı (işletme adı) cihazda saklanır, buluta gitmez.
   - Analiz Merkezi'ndeki hazır sorular ve yanıtları yalnız `analytics-engine.js` içindeki `LIBRARY` listesinden gelir; ekranda ayrı soru listesi tutulmaz. Raporlar da yalnız `HasatAnalytics.report` satırlarını kullanır; ekran, PDF ve Excel için ayrı hesap yazılmaz, telefon ve adres eklenmez. Muhasebeciye aylık dosya da `muhasebe` raporudur: öbür raporların bölümlerini toplar, `reportWorkbook` ile sayfalı `.xlsx` olur; KDV hesaplamaz. Dönem tahsilatı ödemenin alındığı güne göre sayılır, ciroya yalnız teslim edilen siparişler ve bildirilen bayi satışları girer.
   - Bayinin sattığını bildirdiği konsinye ürün satıştır; bayide duran ürün değildir. Satırlar `HasatLogic.salesRecords(state)` ile kayıttan türetilir ve hiçbir yere yazılmaz (`consignmentSale: true`, kimliği `kayıt#sıra`); ciro, kâr ve alacak hesapları `state.orders` yerine bunu veya `salesOrders()` listesini kullanır. Kasaya giren para `cashRecords` ile hesaplanır. Veri denetimi ve parti izleme (`audit`, `traceBatch`) türetilmiş satırları almaz, yoksa stok çıkışı iki kez sayılır.
   - Konsinyede satılan miktar `setConsignmentSold`, bayi ödemesi `setConsignmentPaid` ile değişir; `soldQty` toplam, `sales` ve `payments` geçmiştir. `historicalRecovered` kayıtları yalnız `countInSales: true` ise ciroya katılır. Partisi bilinmeyen eski kayıtta maliyet alış ortalamasıdır (`costEstimated`) ve ekranda belirtilir.
   - Haftalık raporda "bu satışlardan tahsil edilen" ile "bu hafta alınan ödemeler" ayrı rakamlardır. Satışın günü her yerde (haftalık rapor, Analiz Merkezi, raporlar, grafikler, yapay zekâ dosyası) `HasatLogic.saleDateKey` ile okunur: teslim günü, sipariş gününden önceyse sipariş günü. Yalnız "kaç sipariş aldım" ve sipariş sıklığı soruları sipariş gününe bakar. Kapanmış haftalar yeniden hesaplanmaz; kapanıştan sonraki değişiklik cari raporda ayrı satırdır.
   - Kart ayrıntı pencerelerinin hepsi `openDashboardDetail` ile açılır; satırlar `detailRow` ile tek görünüme çevrilir, ayrı pencere tasarımı yazılmaz. Stok değeri kartı ile penceresindeki toplam aynı olmalıdır.
   - Barındırma `/index.html` adresini `/` adresine yönlendirir; çevrimdışı sayfa bu yüzden yalnız `./` adıyla önbelleğe alınır.
   - Parti birleştirme yalnız `HasatLogic.movePartyRecords` ve `splitPartyGroup` ile yapılır; miktar, tutar, tarih ve stoğa dokunmaz. Kaydın geldiği parti `shipmentOrigins` listesindedir; son satırın `into` değeri kaydın partisi değilse geçersizdir. Parti numarası saklanmaz.
   - Parti hamaliyesi `handlingCost` alanındadır ve `shipCost` tutarının içindedir; maliyete ikinci kez eklenmez. Nakliyenin kendisi `freightOf`, hamaliye `handlingOf` ile okunur, ikisi birlikte `withFreight` ile yazılır.
   - Üreticiye fazla ödeme iki türlüdür: avans (`supplierAdvanceAmount`) sonraki alımdan düşülür; ek ödeme (`supplierExtraAmount`, `supplierExtraStatus`) hiçbir borca, maliyete ve kâra katılmaz. Yakınlık bilgisi programa yazılmaz.
   - Ambalajın stoğu, alımı, alım geçmişi ve geri dönüşlü bidonları tek yerdedir: Ambalaj bölümü (`panel-packaging`). Ürün Stoku ve Ürün Tedariki ambalaj işlemi göstermez. Stok kartlarında serbest sayı kutusu yoktur; satın alma "Alım gir", sayım farkı "Düzenle" ile yazılır. Ambalaj peşin alınır, satıcı borcu tutulmaz.
   - Ambalaj alımının nakliyesi isteğe bağlı `shipCost` alanıdır (alımın toplamı) ve birim maliyete girer; birim ve toplam yalnız `HasatLogic.packagePurchaseUnitCost` ve `packagePurchaseTotal` ile hesaplanır. `unitPrice` nakliyesiz alış fiyatıdır.
   - Birlikte alınan ambalajlar ortak `shipmentId` (isteğe bağlı `shipmentName`) taşır; her satır ayrı alım kaydıdır, partinin nakliyesi satırların `shipCost` toplamıdır ve yalnız `HasatLogic.packageBatchRows` ile alış tutarına göre dağıtılır. Yeni alım, parti düzeltme ve eski alımları toplama aynı formu (`costPackageForm`, `packageDraft`) kullanır. Kayıtlı alımı değiştiren her işlem `applyPackageChanges` adımlarından geçer; stok eksisi en sonda denetlenir, eksi olursa hiçbir şey yazılmaz.
   - Stoğu eskiden elle yazılmış ambalajın alımı sonradan girilebilir: `stockPool` alanı taşıyan kayıt stoğa eklenmez ve silinince stoktan düşmez; yalnız o günkü adetlerin birim maliyetini düzeltir (`HasatLogic.pastPackagePurchase` tarih sırasına koyar, fiyatı `revisePackagePurchase` işler). Alım kaydı olmayan ambalajlar toplama listesinde `unrecordedPackages` ile çıkar.
   - Ambalaj alımı `beforeQty`/`beforeCost` ile alım öncesi durumu saklar; düzeltme ve silme `HasatLogic.revisePackagePurchase` ile ortalamayı yeniden yürütür, elle yazılmış maliyeti ezmez. Eski siparişe yansıtma yalnız kullanıcı seçerse `repricePackageUse` ile yapılır; satırdaki `pkgCostSnapshot` ile siparişteki `pkgCost` birlikte değişir. Ambalaj adı bağlı tüm kayıtlarla birlikte `renamePackage` ile değişir; hazır ambalajların adı sabittir.
   - Söz verilen teslim günü isteğe bağlı `promisedDate` alanıdır; `HasatLogic.promisedDay` ile okunur. Günlük teslimat listesi yalnız `HasatLogic.deliveryList` satırlarını kullanır. Adres ve telefon bu listede müşteri kaydından okunur, siparişe yazılmaz; çıktıya yalnız kullanıcı seçerse eklenir.
   - Azalan stok uyarısı yalnız `HasatLogic.stockAlerts` ile hesaplanır: ürün, partilerin toplamına göre; ambalaj, daha önce kullanıldıysa uyarılır. Ekranlar ve Analiz Merkezi ayrı hesap yapmaz.
   - Sipariş formundaki tahmini kâr ve zarar uyarısı yalnız `HasatLogic.estimateOrderProfit` ile hesaplanır; kaydı engellemez, maliyeti bilinmeyen kalem varsa kâr söylenmez ve kâr müşteriye giden belge veya mesaja yazılmaz. Ambalaj sayımı (`packageCountForm`) yalnız yazılan satırları değiştirir ve her fark için `packageStockAdjustments` izini (`stock_count`) bırakır; maliyete dokunmaz.
   - "Aramanın zamanı geldi" listesi yalnız `HasatLogic.customersToCall` ile çıkar: sipariş günleri arasındaki ortanca süreye bakar, en az üç ayrı alışveriş ister. Görüşme günü müşteri kaydındaki `lastContactAt` alanıdır; mesajı program göndermez.
   - Bayi net satışı sipariş formuna yazılmaz: `HasatLedger.sellToDealer` ve `correctDealerSale` doğrudan `placeOrder` kullanır, ayrı stok veya tutar hesabı yazılmaz; yeni bayi yalnız satış kaydedilirse müşterilere eklenir. Sipariş formu ile bayi satışı aynı kayıt yolundan (`submitOrder`) geçer. Sipariş formu telefonda ve bilgisayarda kapalı gelir, `setOrderFormOpen` ile açılır. Sipariş satırında yalnız asıl işlem (`row-main`) görünür; diğer işlemler `row-menu` içindedir. Haftalık rapor kutuları `buildWeeklyReceiptText` metninden okunur, ayrı hesap yapılmaz. Düzeltme penceresinin yanıtı kaydı her seferinde kimliğiyle yeniden bulur; pencere açılırken alınan nesneye yazılmaz. Tedarik formu tek ürünle başlar. Ürün formunda katsayılar "Gelişmiş" bölümündedir; birimler farklıysa `openProductFactors` bölümü açar, katsayı gizli kalmaz.
   - Ekrandaki en küçük yazı 12 pikseldir (`text-xs`); daha küçük boy eklenmez.
   - Birim maliyeti 0 TL olan tek kullanımlık ambalaj "eksik maliyet" sayılır ve net kâr gösterilmez.
   - Kayıtlar ek onay istemeden tek adımda yazılır; bildirimdeki "Geri al" son işlemi geri alır. Yalnız sipariş, tedarik ve benzeri silmelerde tek soru sorulur; yeni bir onay adımı eklenmez. `saveState` başarısızsa ekran son kayda döner ve ardından gelen "kaydedildi" bildirimi gösterilmez.
   - Bulut: `hasatdefter_bulut_v1_cloud_base` yerel kaydın hangi bulut sürümünden türediğini, `_cloud_dirty` gönderilmemiş değişikliği tutar. Bulut aynı sürümdeyse bekleyen kayıt kendiliğinden gönderilir; değilse kullanıcı `resolveConflict` ile seçer ve seçilmeyen taraf güvenlik kopyasına yazılır. Okunamayan yerel kayıt buluta gönderilmez.
   - Aynı tarayıcıda açık ikinci sekme `adoptStoredState` ile güncellenir; depodaki metin bu sekmenin bildiğinden farklıysa üzerine yazılmaz. `localStorage` kaydı yalnız `writeStoredState` ile yazılır.
   - Depo herkese açıktır: test ve belgelere gerçek kişi adı, tutar veya kayıt kimliği yazılmaz.
   - Supabase panelinde yeni üye kaydı ve anonim giriş kapalı tutulur; bulut tabloları oturumsuz erişime kapalıdır. Yeni hesap açmadan önce RLS kuralları gözden geçirilir.

8. Odaklı Hata Yakalama (Token Dostu):
   - Bir değişiklik yaparken tüm projeyi baştan sona okuma; yalnızca değiştirdiğin fonksiyonun doğrudan etkilediği dosya ve satırları kontrol et.
   - Bu sırada doğrudan ilgili bir mantık hatası, kırılma riski veya eski kayıt uyumsuzluğu görürsen kodu hemen değiştirme; yanıtının sonunda "Dikkatimi Çeken Riskler" başlığı altında en fazla 3 kısa madde hâlinde bildir.
   - Otomatik doğrulamayı token harcamadan tests/ altındaki Node.js testlerini çalıştırarak yap.

# HasatDefter 5.18 — Bulut senkronizasyonlu sürüm

HasatDefter; zeytinyağı, kuru incir ve ceviz için stok, tedarik, sipariş, ambalaj ve kârlılık takibi yapan tek sayfalı bir web uygulamasıdır. Uygulama yerel çalışmayı sürdürür; HasatDefter hesabıyla giriş yapıldığında veriler Supabase üzerinde kullanıcıya özel olarak saklanır ve diğer cihazlarla canlı eşitlenir.

## Ölçü birimleri ve satış kuralları

- Fiziksel stok ve tedarik miktarları **kg** olarak tutulur. Zeytinyağı stoğu daima kg'dır.
- Zeytinyağı sipariş miktarı **litre (L)**, satış fiyatı **TL/L** olarak girilir. Teslim sırasında litre, ayarlanabilir `kg/L` katsayısıyla kilograma çevrilerek stoktan düşülür. Varsayılan katsayı `0.910 kg/L`'dir.
- Kuru incir ve ceviz miktarları kg, fiyatları TL/kg'dır.
- Ceviz için manuel ambalaj seçimi yoktur; poşet sayısı ağırlığa göre otomatik hesaplanır.
- Kuru incirde 500 g, 1 kg ve 2 kg sızdırmaz kaplar ile poşet bulunur; poşet sayısı cevizdeki gibi ağırlığa göre (5 kg'a kadar bir adet) hesaplanır.
- Ambalaj alımları düzenlenir veya silinir; stok ve ortalama maliyet yeniden hesaplanır, istenirse eski siparişlerin ambalaj maliyeti de düzelir.
- Sipariş ödeme durumu `Ödendi` / `Ödenmedi` / `Kısmen Ödendi` olarak izlenir; kısmi tahsilat tutarı ayrıca saklanır.
- Her tahsilat tarih, tutar ve notla `payments` geçmişine yazılır; `collectedAmount` toplam olarak kalır. 4.6 öncesi tahsilatlar "Önceki tahsilat" olarak görünür.
- Teslimat `Tamamı` / `Bir kısmı` / `Henüz teslim edilmedi` olarak girilir. Kısmi teslimatta sipariş, `orderGroupId` ile bağlı iki kayda ayrılır: teslim edilen kısım stoktan düşer ve ciroya girer, kalan kısım bekler. Ciro ve alacak yalnızca teslim edilmiş kayıtlardan hesaplanır ve sipariş tarihine yazılır.
- Zeytinyağında `1L Cam Şişe` ambalajı bulunur; maliyeti ve stoğu 0 ile başlar, kullanmadan önce Ambalaj ekranından girilmelidir.
- Tek nakliyeyle gelen birden çok ürün **Parti alımı** formundan girilir. Ortak nakliye ağırlığa (kg) göre paylaştırılır; her ürün kendi ambalaj gideri ve nakliye payıyla ayrı bir FIFO stok partisi olur. Bir ürünün miktarı düzeltilir veya ürün partiden silinirse toplam nakliye korunup paylar otomatik yeniden hesaplanır; satışı yapılmış ürünlerin payı sabit kalır. Nakliye toplamı sonradan değişirse tablodaki `Nakliye` düğmesi payları yeniden hesaplar.
- Tedarik partileri tarihe göre Parti 1, 2, 3… diye numaralanır; numara saklanmaz, eski tarihli kayıt girilince yeniden hesaplanır. Eski kayıtlar `Partilere bağla` ile gruplanır: nakliye, ambalaj ve maliyetler değişmez (`shipmentFreightManual`), otomatik paylaşım ancak `Partiyi düzelt` düğmesiyle istenirse başlar.
- Parti satırındaki `⋯` menüsünden parti başka partiye dahil edilir, birleştirme çözülür ve ad değiştirilir; tek ürün `Taşı` ile başka partiye geçer. Yalnız gruplama değişir: stok, maliyet, nakliye payı ve satışlar aynı kalır. Birleşen partinin numarası en eski tarihe göre verilir.
- `Partiyi düzelt` düğmesi tedarik tarihi, alış miktarı, alış bedeli, nakliye ve ambalajı satışı yapılmış partide de düzeltir; alış bedeli üretici borcuna da yansır ve ödenen tutarın altına inemez: stok partisinin, o partiden yapılmış satışların, konsinyelerin ve fire/hediye çıkışlarının kayıtlı maliyeti birlikte düzeltilir, geçmiş kâr buna göre değişir. Satılan miktarlar değişmez; alış miktarı satılanın altına inemez ve fark kalan stoğa işlenir. Tarih değişince parti numaraları ve sonraki satışların FIFO sırası değişir; geçmiş çıkışların partisi değişmez.
- Tedarikçi ödemelerinde yeni kayıtlar ham ürün bedeline yapılan ödemeyi `supplierPaidAmount` alanında izler. Nakliye ve ambalaj giderleri üretici borcuna dahil edilmez. Eski kayıtların ödeme dağılımı teyit edilmediğinden kalan bakiyeleri ayrı gösterilir.
- Bir sipariş birden çok ürün ve ambalaj kalemi içerebilir. Müşterinin aynı gün veya bir gün önce teslim edilmiş siparişi varsa birleştirme sorulur; onaylanmadan birleştirilmez.
- Ekranda sayı, yüzde ve tarihler Türkçe yazılır (`%28,6`, `210,4 kg`, `10.12.2026`); kayıtlarda ISO tarih ve ondalık nokta kullanılır.

## Bulut senkronizasyonu

- Bulut hesabı Supabase Auth e-posta/şifre girişiyle açılır. Uygulamada yeni hesap oluşturma kapalıdır; kurulu tek kullanıcı hesabı kullanılır.
- Aynı hesapla giriş yapılan cihazlar, `hasat_user_state` tablosundaki kullanıcıya özel kayıt üzerinden eşitlenir.
- Yerel değişiklikler kısa gecikmeyle otomatik kaydedilir; diğer cihazdaki değişiklikler Realtime üzerinden alınır.
- Her bulut kaydı `hasat_state_history` tablosuna sürüm geçmişi olarak eklenir.
- Veritabanı erişimi RLS ile `auth.uid()` değerine bağlanmıştır. Eski ortak `hasat_state` tablosunun anonim/genel erişimi kapatılmıştır.
- Supabase istemci anahtarı publishable anahtardır; service-role/secret anahtarı tarayıcıya konulmaz.
- İnternet yoksa uygulama bu cihazın `localStorage` alanında çalışır. Bağlantı geri geldiğinde giriş yapılmış oturum değişiklikleri buluta aktarır.

## Veri güvenliği ve yedekleme

- Bulut hesabına ilk girişte mevcut yerel kayıt, önce kurtarma kopyasına alınır; buluttaki hesap kaydı uygulamaya yüklenir.
- JSON dışa aktarma ve geri yükleme her zaman kullanılabilir. Geri yükleme öncesi mevcut verinin ayrıca kurtarma kopyası alınır.
- Bozuk JSON okunursa ham veri kurtarma anahtarıyla saklanır; uygulama bunu sessizce temizlemez.
- Şifre unutulursa Bulut Senkronizasyonu ekranındaki `Şifremi unuttum` bağlantısı kullanılır.

## Yerelde açma

Proje klasöründe:

```bash
python -m http.server 8000
```

Tarayıcıda `http://localhost:8000` adresini açın. Bulut hesabı için internet bağlantısı gerekir; uygulamanın yerel özellikleri çevrimdışı çalışır.

## Derleme

Uygulama çalışırken dış CDN kullanmaz. Grafik, simge, Supabase istemcisi, yazı tipleri ve Tailwind sınıfları `vendor/` altında sürüm sabitlenmiş olarak tutulur. Arayüz betiği `src/` altında ekranlara göre parçalıdır; derleme bunları `app.js`, `src/ledger/` altındaki para ve stok hesaplarını `ledger.js` dosyasında birleştirir. `src/` veya `index.html` değiştiğinde:

```bash
npm ci --ignore-scripts
npm run build
```

Bu komut `vendor/` dosyalarını ve `firebase.json` içindeki Content-Security-Policy özetlerini yeniler. Unutulursa `validate.mjs` hata verir.

## Test ve doğrulama

Node.js 22 ile:

```bash
node scripts/validate.mjs
node --test tests/*.test.cjs
```

Testler kg/L dönüşümünü, eski sipariş göçünü, FIFO stok hareketlerini, ambalaj adetlerini, tedarik hesaplarını, sipariş/teslimat/ödeme akışlarını, veri geri yüklemesini, haftalık kapanışı ve bulut oturumu/yükleme/kayıt/Realtime akışını kapsar.

## Yayın

GitHub Actions `main` dalındaki doğrulama ve regresyon testleri başarılı olursa Firebase Hosting'e otomatik yayın yapar. Ayrıntılar `DEPLOY.md` dosyasındadır.

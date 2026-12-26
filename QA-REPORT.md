# HasatDefter 4.5 — teknik doğrulama raporu

## Son otomatik doğrulama

- Son ana dal dağıtımı 18 Aralık 2026 tarihinde başarılı tamamlandı; dağıtım günlüğünde 165 regresyon testi geçti, başarısız test olmadı.
- Kaynak sözdizimi, statik kimlik kontrolleri ve PWA uygulama kabuğu doğrulaması dağıtım öncesinde çalıştırıldı.
- Son doğrulamada HTML içinde 3 gömülü script, 258 tekil kimlik ve 9 uygulama kabuğu varlığı doğrulandı.
- Bulut eşitleme testleri sahte istemciyle oturum değişimi, revizyon çakışması, sıralı yazma, aynı tarayıcıdaki ayrı uygulama örnekleri ve gerçek zamanlı güncelleme akışlarını kapsar; fiziksel cihazlar arası canlı tarayıcı testi ayrıca gerekir.
- Test kapsamı sipariş/ödeme, FIFO stok hareketleri, ambalaj, tedarik, analiz, veri geri yükleme ve bulut senkronizasyonunu içerir.
- JSON yedeğinin üst düzey `schemaVersion` alanı, gömülü normalize edilmiş durumun şema sürümüyle aynı olacak şekilde dışa aktarılır ve regresyon testinde doğrulanır.
- Uygulamanın desteklediği şema sürümünden daha yeni yerel, yedek veya bulut verisi geriye dönük normalize edilmez; yerel yazma kilitlenir ve mevcut ham veri korunur.
- İç içe yedek şema sürümü ile üst düzey yedek metaverisi uyuşmazsa geri yükleme reddedilir.
- Bulut yüklemesinde veya gerçek zamanlı güncellemede veri uygulanmadan revizyon ilerletilmez; uyumsuz payload sonrasında eski yerel verinin buluta yazılması engellenir.
- Başarılı bulut şema geçişleri, normalize edilmiş veriyi bulut kayıt kuyruğuna alabilir; payload uygulaması başarısız olursa bulut yazma yetkisi kapalı kalır.
- Kurtarma kilidi yalnızca geçerli JSON yedeği veya uyumlu bulut verisi başarıyla uygulandığında kaldırılır.
- Konsinye çıkışları kaynak FIFO parti hareketlerini saklar; satılmış miktar ayrıldıktan sonra kalan stok, yalnızca doğrulanmış kaynak partilerine iade edilir.
- Tüketilmiş tedarik partilerinde miktar, maliyet bileşenleri ve tedarik tarihi kilitlenir; stok maliyetini değiştirmeyen tedarikçi/açıklama/ödeme bilgileri düzenlenebilir.
- Tedarik formu geçersiz veya boş zorunlu miktar/maliyet alanlarını varsayılan bir değerle kaydetmez.
- Sipariş FIFO hareketi geri yüklenirken kaynak stok partisinin ürün grubu ve kaydedilmiş tedarik kimliği doğrulanır; hareketlerin tamamı doğrulanmadan stok güncellenmez.
- Geri yükleme öncesinde FIFO hareket miktarları sipariş kalemlerinin stok ihtiyacıyla ürün bazında mutabık olmalıdır; eksik, fazla veya belirsiz dağılımda sipariş silme/düzenleme geri alma işlemi atomik olarak reddedilir.

## Tedarikçi borcu mutabakatı

- Yeni tedarik kayıtlarında teyitli üretici borcu yalnızca ham ürün bedeli eksi `supplierPaidAmount` olarak hesaplanır.
- Nakliye ve diğer doğrudan giderler stok edinim maliyetine dahildir; üretici borcuna otomatik eklenmez.
- Eski kayıtlardaki `paidAmount` alanı genel ödeme niteliğinde olduğundan, kalan tutar `legacyUnallocatedBalance` olarak ayrı tutulur ve teyitli üretici borcuna eklenmez.
- Analiz Merkezi KPI'ı, tedarikçi bazlı soru yanıtı ve veri denetimi aynı ödeme esasını kullanır.
- Yeni ve eski kayıtların ödeme üst sınırları ayrı ayrı denetlenir.

## Tedarik kaydı ve FIFO stok partisi mutabakatı

- Açık `stockBatchId` bağlantısı bulunan tedarik kayıtları, gerçek stok partisiyle eşleştirilir.
- Eksik parti, yinelenen parti bağlantısı, tedarik kimliği uyuşmazlığı, ürün grubu uyuşmazlığı, başlangıç miktarı farkı, imkânsız kalan stok ve birim maliyet farkı denetlenir.
- Eski kayıtlarda açık parti bağlantısı yoksa sistem tahmini eşleştirme yapmaz; böylece geçmiş kayıtlar yanlış bir partiye zorla bağlanmaz.
- Kısmen tüketilmiş geçerli bir partinin kalan miktarı, tedarik başlangıç miktarıyla tutarlıysa hata olarak işaretlenmez.

## Supabase Auth ve RLS güvenlik incelemesi

- Aktif senkronizasyon tablosu `public.hasat_user_state` için RLS açıktır. `authenticated` rolünün SELECT, INSERT ve UPDATE politikaları yalnızca `auth.uid() = user_id` koşuluyla kendi kaydına erişir; UPDATE politikası aynı sahiplik koşulunu `WITH CHECK` ile de uygular.
- `save_hasat_state` RPC'si SECURITY INVOKER olarak çalışır, yalnızca `authenticated` rolüne EXECUTE izni vardır, `anon` rolüne açık değildir ve kullanıcı kimliğini `auth.uid()` üzerinden alır. Revizyon kilidi ve çakışma kontrolü korunur.
- `public.hasat_state_history` için de kullanıcıya ait satırlara SELECT/INSERT politikaları vardır.
- Eski `public.hasat_state` tablosunda RLS açık ve politika yoktur; ancak tablo izinlerinde SELECT/INSERT/UPDATE/DELETE yalnızca `postgres` rolündedir. `anon` ve `authenticated` rollerine tablo erişim izni verilmemiştir. Bu nedenle mevcut bulgu eski tabloya ait bilgilendirme niteliğindedir; mevcut uygulamanın kullandığı `hasat_user_state` tablosunun erişim kuralı değildir. Eski tabloya bu denetimde müdahale edilmedi.
- Supabase Auth içindeki sızdırılmış parola koruması hâlâ kapalıdır. Bu ayar bu çalışma sırasında değiştirilmedi; Supabase Dashboard üzerinden ayrıca etkinleştirilmelidir. Özellik Pro ve üzeri planlarda sunulur; bu projenin plan bilgisi denetim aracının çıktısında yer almadığından uygunluk ayrıca kontrol edilmelidir.

## Tamamlanmamış canlı doğrulama

- Gerçek tarayıcı oturumunda giriş, parola doğrulaması ve iki fiziksel cihaz arasındaki canlı senkronizasyon testi ayrıca yapılmalıdır.
- Supabase güvenlik ayarlarında sızdırılmış/parolası ele geçirilmiş şifre koruması uyarısı yeniden kontrol edilmelidir.

## Veri koruma

- Bu çalışmalar sırasında kullanıcı kayıtları veya Supabase verileri değiştirilmedi.
- Kod değişiklikleri regresyon testleri ve Firebase ön izleme dağıtımından sonra ana dala alınır.


## 2026-12-19 — User-approved record commits and supplier advance accounting

- Manual data changes are staged in memory and shown in a review dialog with before/after values; local storage and cloud writes occur only after the final approval action.
- Pending review state is protected from incoming realtime snapshots; cancellation restores the last committed application state.
- System-generated weekly rollover is separated from user-confirmed record changes and joins an already pending draft instead of committing it.
- Procurement records support a separately identified, explained and user-confirmed supplier advance. It is reported separately from procurement expense and supplier payable debt.
- Supplier advance totals appear in analytics and AI source exports.
- Regression coverage verifies confirmed overpayments and unconfirmed overpayment findings.
- Physical browser testing across separate Android/Windows sessions remains a required release check.

## 2026-12-22 — 4.3 bütüncül gözden geçirme

- Masaüstünde yalnızca "Genel Bakış"ı gösteren menü hatası giderildi; sekiz sekmenin tıklanabildiği tarayıcıda doğrulandı.
- Taslak açıkken doğrulama hataları artık görünür; kısmi ödemeler grafikte ve süzgeçte ayrı gösterilir.
- Dönem ve görev süzgeçleri onay istemez; hafta kapanışı kullanıcıdan onay beklemez.
- Yerel güvenlik kopyaları tür başına en yeni 2–3 kopyayla sınırlandı.
- Konsinye ve satış dışı çıkış düzeltmeleri art arda açılan soru kutuları yerine tek pencerede yapılır.
- CDN bağımlılıkları kaldırıldı, içerik güvenlik politikası zorunlu kipe alındı.
- Gerçek hesapla giriş ve iki fiziksel cihaz arasındaki eşitleme bu çalışmada denenmedi.

## 4.4 — Parti alımı

- Ortak nakliyenin kiloya göre dağılımı, kuruş yuvarlaması, boş ve eksik satırlar, tedarikçi avansının tek mahsubu ve nakliye düzeltmesi testlerle doğrulandı.
- Satışı yapılmış partide nakliye düzeltmesi 4.5.1, ambalaj düzeltmesi 4.5.2, alış bedeli düzeltmesi 4.5.3, miktar düzeltmesi 4.5.4, tarih düzeltmesi 4.5.5 ile açıldı; satış, konsinye ve fire maliyetlerinin birlikte güncellendiği testlerle doğrulandı.

## 5.5.1 — Sipariş formu ve yayın klasörü

- Sipariş satırında miktardan fiyata geçince alanın silinmesi, düzenlemede sipariş tarihinin değişmemesi ve 0 TL hediye kaleminin ücretli olması giderildi; fare, sekme tuşu ve telefon görünümünde denendi.
- Yayına yalnız uygulama dosyaları çıkar: gizli klasörlerin içi (`**/.*/**`) dışarıda bırakıldı, yayın işi depo anahtarını diske yazmaz.

## 5.6.0 — Tek adımda kayıt ve kesintisiz eşitleme

- Her kayıttan sonra çıkan onay çubuğu ve inceleme penceresi kaldırıldı. Kayıt tek adımda yazılır, bildirimde kısa süre "Geri al" görünür; sipariş ve tedarik silmede tek soru sorulur.
- İnternet kesilince bekleyen kayıt, bağlantı dönünce, uygulama öne gelince veya yeniden açılınca kendiliğinden gönderilir.
- İki cihaz ayrı kayıt yaparsa farklar gösterilir ve hangisinin geçerli olacağı seçilir; seçilmeyen taraf güvenlik kopyası olarak saklanır.
- Aynı tarayıcıda açık iki sekme birbirinin kaydını ezmez.
- Cihazdaki güvenlik kopyaları listelenir, geri yüklenir, indirilir ve silinir. Okunamayan kayıtta uyarı kalıcıdır; bulut kaydı varsa kendiliğinden geri gelir.
- Cihaz alanı dolunca değişiklik kaydedilmiş gibi görünmez.
- Ambalaj kartlarında bir kutudan diğerine geçince yazılan kaybolmaz. Yeni cihaz örnek ambalaj stoğuyla başlamaz.
- Gerçek tarayıcıda sahte bulut sunucusuyla masaüstü ve telefon görünümünde denendi. Gerçek hesap ve iki fiziksel cihazla denenmedi.

## 5.7.0 — Bayi satışları ciroda, erişilebilirlik

- Bayinin sattığını bildirdiği konsinye ürün, bildirildiği tarihte ciroya, kâra, alacağa ve müşteri hesabına girer; bayide duran ürün girmez. Ürün maliyeti çıkan stok partilerinden, ambalaj maliyeti satılan bölüm kadar hesaplanır.
- Bayi ödemesi tutarla izlenir: kısmi ödeme yazılabilir, ödemeden sonra bildirilen satış ödenmiş görünmez.
- Stok partisi kayıtlı olmayan eski konsinye satışında ürün maliyeti alış ortalamasıyla hesaplanır ve kartta belirtilir. Geçmişten kurtarılmış kayıtlar kullanıcı seçmeden ciroya katılmaz.
- Ambalaj türü değişince veya ikinci iadede ambalaj stoğunun yanlış artması ya da eksik dönmesi giderildi.
- Satış bildirilmiş kayıt silinirken "satış doğru, yalnız kalanı geri al" ile "kayıt yanlış, hepsini geri al" ayrıldı.
- Yaklaşık 38 bin rastgele satış, ödeme, düzeltme, iade ve silme işleminde ürün ve ambalaj stoğu, satış geçmişi, ciro ve ödeme durumu tutarlı kaldı.
- Etiketsiz form alanları etiketlendi, soluk yazılar koyulaştırıldı, telefonda düğmeler en az 40 piksel oldu.
- Kapanmış haftalık raporlar yeniden hesaplanmadı. Gerçek hesap verisiyle denenmedi.

# HasatDefter 4.2 — teknik doğrulama raporu

## Son otomatik doğrulama

- Son başarılı ana dal CI çalışmasında kaynak doğrulama tamamlandı.
- Son raporlanan test sayısı 144 başarılı, 0 başarısızdır. Bu sayı, tedarikçi borcu mutabakatı için bu dalda eklenen iki yeni regresyon testinden önceki ana dal sonucudur.
- HTML içindeki gömülü JavaScript sözdizimi, statik kimlikler ve PWA kabuk dosyaları doğrulanmaktadır.
- Test kapsamı sipariş/ödeme, FIFO stok hareketleri, ambalaj, tedarik, analiz, veri geri yükleme ve bulut senkronizasyonunu içerir.

## Tedarikçi borcu mutabakatı

- Yeni tedarik kayıtlarında teyitli üretici borcu yalnızca ham ürün bedeli eksi `supplierPaidAmount` olarak hesaplanır.
- Nakliye ve diğer doğrudan giderler stok edinim maliyetine dahildir; üretici borcuna otomatik eklenmez.
- Eski kayıtlardaki `paidAmount` alanı genel ödeme niteliğinde olduğundan, kalan tutar `legacyUnallocatedBalance` olarak ayrı tutulur ve teyitli üretici borcuna eklenmez.
- Analiz Merkezi KPI'ı, tedarikçi bazlı soru yanıtı ve veri denetimi aynı ödeme esasını kullanır.
- Yeni ve eski kayıtların ödeme üst sınırları ayrı ayrı denetlenir.

## Tamamlanmamış canlı doğrulama

- Gerçek tarayıcı oturumunda giriş, parola doğrulaması ve iki fiziksel cihaz arasındaki canlı senkronizasyon testi ayrıca yapılmalıdır.
- Supabase güvenlik ayarlarında sızdırılmış/parolası ele geçirilmiş şifre koruması uyarısı yeniden kontrol edilmelidir.

## Veri koruma

- Bu çalışma sırasında kullanıcı kayıtları veya Supabase verileri değiştirilmedi.
- Kod değişiklikleri ayrı bir geliştirme dalında tutulur; ana dala alınmadan önce test ve dağıtım doğrulaması beklenir.

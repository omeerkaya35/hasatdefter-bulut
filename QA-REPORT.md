# HasatDefter 4.2 — teknik doğrulama raporu

## Kaynak ve fonksiyon testleri

- `node scripts/validate.mjs`: başarılı. HTML içindeki gömülü JavaScript, `app-logic.js`, `cloud-sync.js` ve servis çalışanı sözdizimi kontrol edildi. 138 HTML kimliği tekil; statik kimlik referansları çözümlendi. PWA önbellek dosyaları mevcut.
- `node --test tests/*.test.cjs`: **20 test başarılı, 0 başarısız**.
- Uygulama testleri: yağ stok kg / satış litre dönüşümü, eski sipariş göçü, FIFO stok, ambalaj, ceviz poşet hesabı, tedarik hesapları ve düzenleme, ödeme/teslimat, JSON kurtarma, haftalık kapanış.
- Bulut testleri: oturum açma, kullanıcıya ait kaydın indirilmesi, eski bağlantı anahtarlarının bulut yükünden ayıklanması, atomik kayıt çağrısı ve diğer cihazdan gelen Realtime güncellemesi.

## Supabase canlı proje kontrolleri

- Proje durumu `ACTIVE_HEALTHY`.
- E-posta/şifre kullanıcısı mevcut ve e-posta doğrulanmış.
- Kullanıcıya özel `hasat_user_state` kaydı ve 4 eski sürüm geçmişi mevcuttu; eski ortak tabloyla birleştirilerek 5. sürüm kaydı oluşturuldu.
- `save_hasat_state` fonksiyonu `SECURITY INVOKER`, oturum UID kontrolü ve revision artışıyla oluşturuldu.
- `hasat_user_state` tablosu Supabase Realtime yayınına eklendi.
- Eski `hasat_state` tablosunun genel erişim politikası kaldırıldı; anon ve authenticated rollerinin tablo yetkileri iptal edildi.
- Fonksiyonun authenticated rolü ve UID bağlamında çalışması işlem geri alınarak test edildi; test verisi kalıcılaştırılmadı.

## Tamamlanmamış canlı doğrulama

- Uygulamanın gerçek tarayıcı oturumunda giriş ekranı, parola doğrulaması ve iki fiziksel cihaz arasındaki canlı senkronizasyon testi bu çalışma ortamında tamamlanamadı. İlk kullanıcı girişi ve ikinci cihaz kontrolü uygulama içinden yapılmalıdır.
- Supabase güvenlik denetiminde bir uyarı devam ediyor: sızdırılmış/parolası ele geçirilmiş şifre koruması kapalı. Bu, Auth ayarlarından ayrıca etkinleştirilmelidir.

## Veri koruma

Mevcut Supabase kullanıcı verisi silinmedi. Eski ortak tablo içeriği korunarak erişimi kapatıldı. Yeni uygulama, bulut verisini yerel duruma yüklemeden önce tarayıcıdaki mevcut veriyi kurtarma anahtarına kopyalar.

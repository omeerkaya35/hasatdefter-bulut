# HasatDefter 5.18 — yayın ve bulut kurulumu

## Mevcut kurulum

Bu depo `hasatdefter` Firebase Hosting projesine ve `bvtkjagpblurhkzqyevj` Supabase projesine bağlanmıştır. Supabase veritabanı, e-posta/şifre kimlik doğrulaması, kullanıcıya özel kayıt tablosu ve Realtime yayını hazırlanmıştır. Uygulamada yeni hesap açma kapalıdır; mevcut HasatDefter hesabıyla giriş yapılır.

## Yayın öncesi doğrulama

Node.js 22 ile proje klasöründe:

```bash
npm ci --ignore-scripts
npm run build
node scripts/validate.mjs
node --test tests/*.test.cjs
```

Komutların tümü başarılı olmadan yayına almayın.

## GitHub Actions ile yayın

- `main` dalına gönderilen commit, doğrulama ve regresyon testlerinden sonra Firebase Hosting'in canlı kanalına dağıtılır.
- GitHub Actions, `FIREBASE_SERVICE_ACCOUNT_HASATDEFTER` Secret'ını kullanır. Bu Secret'ın özel anahtarını kaynak koda veya sohbet mesajlarına koymayın.
- Pull request'ler `preview` kanalına dağıtılır.

## Kullanım

1. `https://hasatdefter.web.app` adresini açın.
2. Üst menüdeki bulut simgesine dokunun.
3. Önceden oluşturulmuş HasatDefter hesabının e-posta ve şifresiyle giriş yapın.
4. Aynı hesapla diğer cihazlarda da giriş yapın. Kayıtlar otomatik eşitlenir.
5. Şifre hatırlanmıyorsa e-posta alanına adresi yazıp `Şifremi unuttum` seçeneğini kullanın.

## Veri saklama ve yedekleme

- Yerel kopya, uygulamanın çalıştığı tarayıcıda kalır; bulut kaydı Supabase `hasat_user_state` tablosundadır.
- Her başarılı bulut yazımı `hasat_state_history` tablosunda sürüm geçmişi oluşturur.
- Bulut verisi girişte indirilir; yerel kayıt yükleme öncesinde kurtarma kopyasına alınır.
- Tarayıcı/site verisini temizlemeden önce uygulama içindeki `Yedek indir` işlemiyle ayrıca dışa aktarım alın.
- Kullanıcı verisi RLS ile yalnızca oturum açan UID'ye açılır. Eski genel `hasat_state` tablosuna anon ve authenticated erişimi kapalıdır.

## Güvenlik sınırı

Tarayıcıda yalnızca Supabase publishable anahtarı bulunur. `service_role` veya secret key kullanılmaz. `save_hasat_state` fonksiyonu `SECURITY INVOKER` çalışır, `auth.uid()` doğrular ve kayıt sürümünü atomik artırır. Kullanıcı kayıtları ve geçmiş satırları RLS ile korunur.

## Yayın güvenliği kontrol listesi

Aşağıdakiler kod ile değil, GitHub ve Supabase panellerinden yapılır; her sürüm öncesinde gözden geçirin.

- GitHub: `main` dalı için branch protection açın; pull request ve `validate-and-deploy` kontrolünü zorunlu yapın.
- Supabase Auth: yeni kullanıcı kaydını (signup) panelden kapatın. Uygulamadaki kayıt formunun kapalı olması tek başına yeterli değildir; publishable anahtar herkese açıktır.
- Supabase Auth: sızdırılmış parola korumasını (planınız destekliyorsa) açın.
- Supabase şeması: tablolar, RLS politikaları ve `save_hasat_state` fonksiyonu `supabase/migrations/` altında SQL olarak tutulmalıdır (henüz depoda yok).
- `Content-Security-Policy` zorunlu kipte çalışır ve satır içi betikleri SHA-256 özetiyle tanır. `index.html` veya `src/` değiştiyse yayından önce `npm run build` çalıştırın; aksi halde tarayıcı betiği engeller veya eski `app.js` yayınlanır.
- Uygulama kabuğunu değiştirdiğinizde `service-worker.js` içindeki `app-vN` sürüm numarasını artırın.

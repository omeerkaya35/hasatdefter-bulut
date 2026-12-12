# HasatDefter Bulut — Firebase yayını

Bu depo Firebase Hosting ve Cloud Firestore için yapılandırılmıştır.

## İlk yayın (Google Cloud Shell)

1. Firebase Console'da `hasatdefter` projesi açıkken Cloud Shell'i açın.
2. Aşağıdaki komutları çalıştırın:

```bash
git clone https://github.com/omeerkaya35/hasatdefter-bulut.git
cd hasatdefter-bulut
npm install -g firebase-tools
firebase login --no-localhost
firebase use hasatdefter
firebase deploy --only hosting,firestore:rules
```

Cloud Shell Firebase hesabıyla zaten kimlik doğrulaması yapmışsa `firebase login` adımını atlayabilirsiniz; CLI proje erişimini doğrulamalıdır.

## İlk hesap ve tek kullanıcıya kilitleme

İlk yayın sonrası uygulamayı açıp kendi e-posta adresinizle `İlk hesabı oluştur` seçeneğini yalnızca bir kez kullanın. Giriş sonrası Firestore erişimi reddedilirse uygulama UID bilgisini hata metninde gösterir.

`firestore.rules` içindeki kullanıcı kuralı, UID bilindikten sonra aşağıdaki gibi sabitlenmelidir:

```text
match /users/{userId}/{document=**} {
  allow read, write: if request.auth != null
                     && request.auth.uid == "SAHIP_UID_BURAYA";
}
```

Ardından `firebase deploy --only firestore:rules` komutunu yeniden çalıştırın. Son olarak uygulamadaki hesap oluşturma butonunu kaldırın veya devre dışı bırakın.

## Veri aktarımı

İlk girişte mevcut cihazdaki localStorage verisi, Firestore'da henüz kayıt yoksa ilk bulut kaydı olarak aktarılır. Diğer cihazlarda aynı hesapla giriş yapıldığında bulut kaydı yüklenir. İlk aktarım öncesinde JSON yedeği alınması önerilir.

## Sınırlar

- Firebase web yapılandırması istemci tarafında bulunur; özel servis hesabı anahtarı değildir.
- Firestore güvenlik kuralları veri erişiminin gerçek güvenlik sınırıdır.
- Bu belge yayın komutlarını verir; deploy komutları bu değişiklik sırasında uzaktan çalıştırılmamıştır.
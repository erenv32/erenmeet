# ErenMeet

Arkadaşlarla sesli sohbet ve sesli ekran paylaşımıyla birlikte dizi izleme.

- **Bilgisayar (Windows):** Releases sayfasından `ErenMeet Setup` dosyasını indirip kur.
- **Telefon:** https://erenv32.github.io/erenmeet/ adresini aç, adını yaz, Katıl'a bas.

Ses ve görüntüyü LiveKit Cloud taşıyor. Mikrofonda RNNoise gürültü bastırma var. Masaüstünde bir pencere paylaşınca yalnızca o pencerenin sesi gidiyor.

## Geliştirme

```
npm install
npm start        # masaüstü uygulamasını aç
npm run web      # tarayıcı sürümü (http://localhost:5173)
npm run dist     # Windows kurulum dosyası (cikti/)
```

`.env` dosyasına `VITE_LIVEKIT_SANDBOX_ID=...` yazarsan kod uygulamaya gömülür (LiveKit Cloud > Project settings > Development token server). Yazmazsan giriş ekranı "Sunucu kodu" sorar. Bu kodu depoya koyma.

# Football Agent bulut kayıt

1. Supabase SQL Editor'da `setup.sql` dosyasını çalıştır. Yeni hesap açmayı kapat ve ihtiyaç duyduğun hesapları Authentication → Users üzerinden ekle.
2. Oyun ayarlarından **Bulut kayıt** bölümüne gir. Önce aktif kariyerin bulunduğu cihazı buluta bağla. Diğer cihazda aynı oyun hesabına girip bulut kaydını bir kez aç.
3. Ardından normal oyun kayıtları cihazda ve bağlantı varken bulutta saklanır. Farklı ilerleme otomatik üzerine yazılmaz. Dosya akışı sadece el yordamıyla yedek almak için kalır.

Depo özeldir ve kayıtlar kullanıcı kimliğiyle sınırlıdır. Oyun yalnızca açık publishable anahtarı kullanır; gizli anahtar veya veritabanı parolası konmaz. Büyük dosyalarda TUS, taşıma bütünlüğünde SHA-256 ve kayıt sıralamasında koşullu güncelleme kullanılır. Ayrıntılı cihaz içi maç arşivi eşitlenmez.

## Paketleme ve SQL testi

İlk kez bulut özelliği eklenmemiş temel `index.html` dosyasını girdi kullan. Halihazırda yamalanmış HTML'ye tekrar uygulama.

```sh
npm ci
npx esbuild game-ui.mjs --bundle --platform=browser --target=es2022 --format=esm --minify --outfile=cloud-ui.bundle.js
FA_CLOUD_URL=https://PROJECT.supabase.co FA_PUBLIC_KEY=sb_publishable_EXAMPLE python3 build.py /path/to/base.html /path/to/output.html
node setup.test.mjs
```

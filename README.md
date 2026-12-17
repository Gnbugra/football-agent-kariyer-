# Football Agent · Kariyer güncellemesi

[GitHub Pages’te oyna](https://gnbugra.github.io/football-agent-kariyer-/)

Orijinal Android 10.4.27 ana APK’sı ve altı ek paket [Android arşiv dalında](https://github.com/Gnbugra/football-agent-kariyer-/tree/refs/heads/original-android-10.4.27/android) bulunur. [Yedi paketi ZIP olarak indir](https://github.com/Gnbugra/football-agent-kariyer-/archive/refs/heads/original-android-10.4.27.zip). Bu arşiv orijinal sürümdür. Güncel Android projesi `flutter_app/` içindedir ve `public/` kaynaklarını paketler.

## Oynamak

```bash
python3 scripts/serve-web.py --bind 0.0.0.0 --port 3000
```

Tarayıcıda `http://localhost:3000` adresini aç. Kariyer tarayıcıda otomatik kaydedilir. Önceki web sürümünün kayıtları açılabilir. Yeni kariyerde 2024, 2025 veya 2026 kadrosunu seçebilirsin.

- **Ligler ve Kupalar** ülkeye özgü kuralları, lig bölünmelerini, Apertura/Clausura etaplarını, ülke ve kıta kupalarını, eleme ve grup tablolarını içerir. Başlangıçta Premier League ve Türkiye’nin ilk üç ligi ayrıntılı olarak çalışır. Ligler ekranından diğer ligleri etkinleştirebilirsin.
- **Maç arşivi ve ödüller** oynanmış maçları hafta ve lige göre saklar. Maç ekranında dakika dakika skor ve olay akışı bulunur. Sezon kapanışında kulüp ve milli takım sıralamaları, play-off sonuçları, ödüller ve yılın 11’i kayda girer.
- **Oyuncu keşfi, Portföyüm ve Kiralık listesi** temsil, ajans tazminatı, pazarlık, geçici kulüp değişimi ve Oyuncu Merkezi karakter çalışmaları.
- **Kulüpler ve Teknik direktörler** hisse, kulüp kasası, teknik ekip, taktik, bilet, tesis, akademi, alt takım ve teknik direktör kariyer geçmişi.
- **Ofis, Federasyonlar ve Haberler** personel, gözlem raporları, şirket, seçimler, elle milli kadro seçimi ve kariyer olayları.
- **Ajanslar** kullanıcının ajansı ve 70 rakip için kasa, ortalama oyuncu puanı, portföy sayısı ve ajans değeri. Sütunlara göre sıralama, ajans arama ve portföyden oyuncu profilini açma var.

- **Maç yönetimi** başkanı olduğun kulübün lig maçında diziliş, taktik ve oyuncu değişiklikleri sonucu etkiler. Başka kulüplerin maçları izlenebilir.
- **Diğer** favoriler, kayıt bazlı editör, futbol gazetesi, MLS taslağı, sanal bahis, VIP seviyesi, tema mağazası ve çevrimiçi oda maçlarını açar.

Çevrimiçi oda maçları için iki tarayıcı aynı web sunucusuna erişmelidir. Oda koduyla giriş yapılır. Sunucu aynı 90 dakikayı dokuz turda hesaplar ve her iki tarafa aynı skoru gönderir. Odalar sunucunun belleğinde yaşar. Sunucu yeniden başladığında veya oda 90 dakika kullanılmadığında kapanır. Çevrimdışı HTML’de oda maçları devre dışıdır.

Çevrimiçi profiller için HTTPS adresini `FA_AUTH_ORIGIN` ile tanımla. Google için `FA_GOOGLE_CLIENT_ID` ve `FA_GOOGLE_CLIENT_SECRET`, Apple için `FA_APPLE_CLIENT_ID` ve geçerli bir Apple istemci JWT’sini `FA_APPLE_CLIENT_SECRET` olarak sunucuya ver. Sağlayıcıda `/api/auth/google/callback` veya `/api/auth/apple/callback` adresini HTTPS dönüş adresi olarak kaydet. Profil girişinde Python `cryptography` paketi kullanılır. Kalıcı kullanıcı adları `--profile-db` ile seçilen SQLite dosyasına yazılır. Sağlayıcılar yapılandırılmadan da davet koduyla misafir maçı açılabilir.

Bahis ayrı oyun puanı kullanır. VIP kariyerde kazanılan puanlarla açılır. Mağaza, aynı puanlarla oyun temaları verir. Gerçek ödeme veya APK’daki eski sunucu bağlantıları bulunmaz.

Maç arşivinde ayrıntılı kayıtlar bu güncelleme sonrasında simüle edilen haftalardan başlar. Tarayıcı arşivi, oyunun açıldığı adrese ve tarayıcıya bağlıdır.

## Dart kuralları

APK rehberinde doğrulanan temel kariyer kuralları Dart modülünde uygulanır. Kaynak kurtarma bulguları ve yeniden derleme adımları [DART-KURTARMA.md](DART-KURTARMA.md) dosyasında.

## Kaynak ve doğruluk

- `public/engine.mjs` kariyer kaydı, oyuncu ilişkileri, transfer ve lig fikstürü.
- `public/agency.mjs`, `public/clubs.mjs`, `public/competitions.mjs` haftalık kariyer, bütçe, yönetim ve müsabaka sistemleri.
- `public/formats.mjs`, `public/tournaments.mjs`, `public/loans.mjs`, `public/history.mjs`, `public/coaches.mjs` formatlar, kupalar, kiralık pazarı, maç arşivi ve teknik direktör kariyerleri.
- `flutter_app/` Flutter Android kaynak projesi. Kurulum adımları klasörün kendi README dosyasında.
- `public/world.json` APK içindeki SQLite veritabanından aktarılan kadro, kulüp, lig, ülke, sponsor, isim ve 928 tarihî kulüp kaydı.
- `public/assets/` APK içindeki Flutter varlıkları, 25 dilde özgün rehber metinleri ve SQLite veritabanı. Yeni web arayüzü Türkçe. Rehber dili ayarlardan değiştirilebilir.
- `scripts/recover.py` dosyaları verilen Android ZIP arşivinden tekrar çıkarır. `scripts/install-android.sh` ADB ile orijinal 10.4.27 paketini kurar.

Oyuncuyla konuşma ve transfer görüşmesi, kademeli temsil eşikleri, kulüp başkanlığı, hisse alım vergisi ve uyruk değiştirme yaşı gibi kurallar APK’nın yardım metinlerine dayanıyor. Kupa adları, kıta ve lig kimlikleri, kadrolar ve açıklamalar APK verisinden geliyor. Veritabanında başlangıçta boş olan fikstür ve kota alanları için lig bazında yeniden yazılan formatlar kullanıldı. Transfer pencereleri, turnuva takvimleri, eleme eşleşmeleri, gençlik ve dünya kupası katılımı, maç, seçim ve finans hesapları yeniden uygulandı. Flutter kaynak kodu olmadığı için simülasyon sonuçları orijinal APK ile birebir doğrulanmadı. Orijinal Android paketleri yeniden derlenmeden ayrı saklanıyor.

## Tek dosya ve testler

```bash
python3 scripts/build-offline.py Football-Agent-Oyna.html
node --test tests/update.test.mjs
python3 -m unittest discover -s tests -p '*_api_test.py'
```

Tek dosya dış ağ isteği olmadan oynanabilir. Çevrimdışı pakete eldeki kulüp logoları gömülür. Görseli bulunmayan kulüplerde baş harfler görünür. Tarayıcı kaydı, oyunu açtığın dosyaya veya site adresine bağlıdır.


GitHub Pages kökteki `index.html` dosyasını sunar. Web kaynaklarını güncelledikten sonra aynı dizinde `python3 scripts/build-offline.py index.html` komutuyla yayın dosyasını yeniden üret.

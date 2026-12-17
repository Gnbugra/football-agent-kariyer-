# Football Agent 10.4.27 için Dart kaynak kurtarma

Dağıtım paketinde Dart kaynak metni yok. ARM64 ve ARMv7 paketlerinin her birinde 87 özgün Dart dosyası yolu duruyor. ARM64 `libapp.so` dosyasında `_kDartSnapshotText`, `_kDartSnapshotData` ve derleme kimliği dışa aktarılıyor. Kaynak seviyesinde hata ayıklama bölümleri bulunmuyor. Birlikte gelen motor kendini Dart 3.14.2 stable olarak tanımlıyor. Bu bilgiler derlenmiş kod incelemesinde kullanılabiliyor. Derlenmiş koddan özgün dosyaların tamamını veya içeriğini doğrulamak mümkün olmadı.

## Çalışan Dart kuralları ve maç hesabı

`flutter_app/lib/game/career_rules.dart` ve `match_rules.dart` düzenlenebilir kaynak dosyaları. Tarayıcı oyunu derlenmiş çıktıyı `public/career-rules.mjs` üzerinden çağırır. Tarayıcı kayıt biçimi değişmedi.

| Kural | APK içindeki doğrulama |
|---|---|
| Oyuncuyla konuşma ve transfer görüşmesi sınırları | Türkçe rehber `page1`, `page3` |
| Yaşa, kulübe ve mevcut ajansa göre temsil sınırları | `page3b` |
| Uyruk değişiminde 20 yaş sınırı | `Change_Nation` |
| %51 başkanlık, hisse alım takvimi, alım vergisi, bağış ve piyasa değeri | `pa_finans`, `tut4` |
| Oyuncu önerme, kadro ve yabancı oyuncu kotası | `pa_kulup`; yabancı kota değeri `ligs.ysinir` |

Transfer pencerelerinin hafta numaraları, 35 kişilik tarayıcı kadro sınırı ve parasal yuvarlama mevcut web uygulamasındaki kabulleri izler. Mevcut web sürümünün lig ve kupa skor hesapları Dart’a aktarıldı ve önceki web hesabıyla karşılaştırıldı. Kadro seçimi, maç istatistikleri, lig ve turnuva akışı, ekonomi ve kayıt işlemleri hâlâ JavaScript modüllerinde bulunuyor. Rehberde yazmayan hesapların Android ile eşleştiği doğrulanmadı.

## Yeniden derleme ve doğrulama

```bash
dart run flutter_app/tool/check_career_rules.dart
bash scripts/build-dart-rules.sh
node --test tests/update.test.mjs
python3 scripts/build-offline.py Football-Agent-Oyna.html
```

Dart 3.9.2 ile doğrulandı. Bu komutlar Android APK üretmez veya kurmaz.

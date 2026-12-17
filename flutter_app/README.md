# Football Agent · Flutter Android

Bu proje güncel Football Agent web oyununu, veritabanını ve görsellerini Android uygulamasının içinde sunar. Flutter arayüzü Android oyun görünümünü açar ve yükleme ile geri tuşunu yönetir. Oyun motoru ve ekranları bir üst dizindeki `public/` içinde JavaScript olarak bulunur. Android, kaynakları paket içindeki sabit yerel HTTPS adresinden okur. Oyun sunucuya bağlanmadan açılır ve kariyer cihazda saklanır.

```bash
cd flutter_app
flutter pub get
flutter analyze
flutter test
flutter build apk --release
```

Derleme için Flutter 3.35.7, JDK 21 ve Android SDK gerekir. `flutter_app/` klasörü ile `public/` aynı üst dizinde olmalıdır. Üretilen APK `build/app/outputs/flutter-apk/app-release.apk` konumuna yazılır.

Bu test paketi `tr.footballagent.rebuilt` kimliğini ve yerel test imzasını kullanır. Eski Android uygulamasından ayrı yüklenir. Web tarayıcısındaki ve eski Android uygulamasındaki kayıtlar otomatik taşınmaz. APK içindeki Dart kodu makine kodu olarak derlenmiş olduğu için bu Flutter projesi yeniden yazıldı.

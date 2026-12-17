#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
abi="$(adb shell getprop ro.product.cpu.abilist | tr -d '\r')"
case ",$abi," in
  *,arm64-v8a,*) architecture="$root/android/config.arm64_v8a.apk" ;;
  *,armeabi-v7a,*) architecture="$root/android/config.armeabi_v7a.apk" ;;
  *)
    printf 'Bu arşivde cihazın işlemci mimarisi için paket yok (%s).\n' "$abi" >&2
    exit 1
    ;;
esac
adb install-multiple -r "$root/android/Football_Agent-10.4.27.apk" "$architecture" \
  "$root/android/config.en.apk" "$root/android/config.es.apk" \
  "$root/android/config.ru.apk" "$root/android/config.xxhdpi.apk"

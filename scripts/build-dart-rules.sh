#!/usr/bin/env bash
set -euo pipefail

project="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
dart_bin="${DART_BIN:-dart}"
output="$(mktemp -d)"
trap 'python3 -c "import shutil, sys; shutil.rmtree(sys.argv[1])" "$output"' EXIT
cd "$project"
"$dart_bin" compile js -O2 --no-source-maps \
  -o "$output/compiled.js" flutter_app/tool/export_career_rules.dart
cp "$output/compiled.js" public/career-rules-generated.mjs

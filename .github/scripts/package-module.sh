#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STAGING_DIR="$ROOT_DIR/dist/many-tweaks"
OUTPUT_FILE="$ROOT_DIR/many-tweaks.zip"

rm -rf "$STAGING_DIR" "$OUTPUT_FILE"
mkdir -p "$STAGING_DIR"

rsync -a \
  --exclude='.git/' \
  --exclude='.github/' \
  --exclude='dist/' \
  --exclude='tests/' \
  --exclude='node_modules/' \
  --exclude='scripts/dev/' \
  --exclude='package.json' \
  --exclude='package-lock.json' \
  --exclude='.gitignore' \
  --exclude='.editorconfig' \
  --exclude='README.md' \
  --exclude='CHANGELOG.md' \
  "$ROOT_DIR/" "$STAGING_DIR/"

# Foundry expects the ZIP to contain one top-level module directory.
(
  cd "$ROOT_DIR/dist"
  zip -qr "$OUTPUT_FILE" "many-tweaks"
)

ZIP_CONTENTS="$(unzip -Z1 "$OUTPUT_FILE")"
if ! grep -Fxq "many-tweaks/" <<<"$ZIP_CONTENTS"; then
  echo "Package archive is missing the top-level many-tweaks/ directory." >&2
  exit 1
fi

for required_file in many-tweaks/module.json many-tweaks/scripts/main.js many-tweaks/styles/many-tweaks.css many-tweaks/lang/pt-BR.json many-tweaks/lang/en.json; do
  if ! grep -Fxq "$required_file" <<<"$ZIP_CONTENTS"; then
    echo "Package archive is missing required entry: $required_file" >&2
    exit 1
  fi
done

if grep -Ev '^many-tweaks(/|$)' <<<"$ZIP_CONTENTS" | grep -q .; then
  echo "Package archive contains entries outside the top-level many-tweaks/ directory." >&2
  exit 1
fi

echo "Foundry package created and validated: $OUTPUT_FILE"

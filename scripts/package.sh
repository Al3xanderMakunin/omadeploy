#!/bin/bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
version=$(node -p 'require("./makunin.omadeploy/manifest.json").version')
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
if [[ ${GITHUB_REF_TYPE:-} == tag && ${GITHUB_REF_NAME:-} != "v$version" ]]; then
  printf '%s\n' 'Release tag must match the plugin manifest version.' >&2
  exit 1
fi

mkdir -p dist
archive="omadeploy-$version.tar.gz"
files=(LICENSE README.md README.ru.md CHANGELOG.md install.sh omadeploy
       makunin.omadeploy/manifest.json makunin.omadeploy/BarWidget.qml
       makunin.omadeploy/dokploy.ts makunin.omadeploy/i18n/en.json makunin.omadeploy/i18n/ru.json)
tar --sort=name --format=gnu --mtime='@0' --owner=0 --group=0 --numeric-owner \
  --mode='u+rw,go+r,go-w' --transform="s,^,omadeploy-$version/," -cf - "${files[@]}" |
  gzip -n > "dist/$archive"
(cd dist && sha256sum "$archive" > "$archive.sha256")
printf 'dist/%s\n' "$archive"

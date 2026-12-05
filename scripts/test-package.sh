#!/bin/bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
archive=$(bash scripts/package.sh)
(cd dist && sha256sum --check "$(basename "$archive").sha256")
tar -xzf "$archive" -C "$work"

# CI validates packaging separately from Omarchy's GUI and Secret Service.
mkdir "$work/stubs"
printf '#!/bin/sh\n[ "$1 $2" = "plugin validate" ] && test -f "$3/manifest.json"\n' > "$work/stubs/omarchy"
printf '#!/bin/sh\nexit 1\n' > "$work/stubs/secret-tool"
chmod +x "$work/stubs/"*
export PATH="$work/stubs:$PATH"
export XDG_CONFIG_HOME="$work/config"
export OMADEPLOY_BIN_DIR="$work/bin"
package="$work/$(basename "$archive" .tar.gz)"
"$package/install.sh" --no-enable
"$work/bin/omadeploy" --help | grep '^Usage: omadeploy'
config="$XDG_CONFIG_HOME/omarchy/plugins/makunin.omadeploy/instance.json"
test ! -e "$config"
printf '%s\n' '{"origin":"https://fixture.example"}' > "$config"
"$package/install.sh" --no-enable
"$work/bin/omadeploy" instances | grep -Fx '["https://fixture.example"]'

# Marketplace checkouts are already inside their final plugin directory.
export XDG_CONFIG_HOME="$work/marketplace-config"
checkout="$XDG_CONFIG_HOME/omarchy/plugins/makunin.omadeploy"
mkdir -p "$checkout"
tar -xzf "$archive" -C "$checkout" --strip-components=1
"$checkout/install.sh" --no-enable
"$work/bin/omadeploy" --help | grep '^Usage: omadeploy'

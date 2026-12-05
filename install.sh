#!/bin/sh
set -eu

source_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
plugin_id=makunin.omadeploy
source_plugin="$source_dir/$plugin_id"
plugin_dir="${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/plugins/$plugin_id"
bin_dir="${OMADEPLOY_BIN_DIR:-$HOME/.local/bin}"

case "${1:-}" in
  ''|--no-enable) ;;
  *) printf '%s\n' 'Usage: ./install.sh [--no-enable]' >&2; exit 2 ;;
esac

command -v node >/dev/null
command -v secret-tool >/dev/null
omarchy plugin validate "$source_plugin"
install -d "$plugin_dir/i18n" "$bin_dir"

for file in dokploy.ts i18n/en.json i18n/ru.json BarWidget.qml manifest.json; do
  install -m 0644 "$source_plugin/$file" "$plugin_dir/$file"
done
install -m 0755 "$source_dir/omadeploy" "$bin_dir/omadeploy"

if [ "${1:-}" != --no-enable ]; then
  omarchy-shell shell rescanPlugins
  omarchy bar put "$plugin_id"
  omarchy-shell shell reloadPlugins
fi
printf 'Installed OmaDeploy in %s\n' "$plugin_dir"

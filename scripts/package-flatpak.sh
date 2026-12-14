#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
  echo "Usage: bash scripts/package-flatpak.sh <amd64.deb> <output-directory>" >&2
  exit 2
fi

deb=$1
output_dir=$2
app_id=app.lode.desktop
runtime_branch=51
runtime_repo=https://dl.flathub.org/repo/flathub.flatpakrepo

if [[ $(dpkg-deb --field "$deb" Package) != lode || $(dpkg-deb --field "$deb" Architecture) != amd64 ]]; then
  echo "Expected an amd64 Lode Debian package: $deb" >&2
  exit 1
fi
version=$(dpkg-deb --field "$deb" Version)

work_dir=$(mktemp -d)
trap 'rm -rf -- "$work_dir"' EXIT
build_dir="$work_dir/build"
mkdir -p "$build_dir"
dpkg-deb --extract "$deb" "$work_dir/deb"

# Flatpak mounts files/ at /app. Keep the binary and its Tauri resources together.
files="$build_dir/files"
mv "$work_dir/deb/usr" "$files"
test -x "$files/bin/lode"
desktop="$files/share/applications"
sed -i "s/^Icon=lode$/Icon=$app_id/" "$desktop/Lode.desktop"
mv "$desktop/Lode.desktop" "$desktop/$app_id.desktop"
for icon in "$files"/share/icons/hicolor/*/apps/lode.png; do
  mv "$icon" "${icon%/*}/$app_id.png"
done
desktop-file-validate "$desktop/$app_id.desktop"

# Initialize the metadata directly: the executable is already built, so no SDK is needed.
cat > "$build_dir/metadata" <<EOF
[Application]
name=$app_id
runtime=org.gnome.Platform/x86_64/$runtime_branch
sdk=org.gnome.Sdk/x86_64/$runtime_branch
EOF

# Keep access to local vaults and the Secret Service used by Lode Sync.
flatpak build-finish --no-inherit-permissions --command=lode \
  --share=ipc --share=network --socket=wayland --socket=fallback-x11 \
  --socket=pulseaudio --device=dri --filesystem=home \
  --talk-name=org.freedesktop.secrets "$build_dir"
flatpak build-export --arch=x86_64 "$work_dir/repo" "$build_dir" stable
flatpak build-bundle --arch=x86_64 --runtime-repo="$runtime_repo" \
  "$work_dir/repo" "$work_dir/lode.flatpak" "$app_id" stable

mkdir -p "$output_dir"
mv "$work_dir/lode.flatpak" "$output_dir/Lode_${version}_x86_64.flatpak"

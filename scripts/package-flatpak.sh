#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
  echo "Usage: bash scripts/package-flatpak.sh <Lode amd64 or arm64 .deb> <output-directory>" >&2
  exit 2
fi

deb=$1
output_dir=$2
app_id=app.lode.desktop
runtime_branch=51
runtime_repo=https://dl.flathub.org/repo/flathub.flatpakrepo

if [[ $(dpkg-deb --field "$deb" Package) != lode ]]; then
  echo "Expected a Lode Debian package: $deb" >&2
  exit 1
fi
case $(dpkg-deb --field "$deb" Architecture) in
  amd64) arch=x86_64 ;;
  arm64) arch=aarch64 ;;
  *)
    echo "Expected an amd64 or arm64 Debian package: $deb" >&2
    exit 1
    ;;
esac
version=$(dpkg-deb --field "$deb" Version)

repo_url=${FLATPAK_REPO_URL:-}
repo_url=${repo_url%/}
repo_dir=${FLATPAK_REPO_DIR:-}
signing_key=${FLATPAK_GPG_KEY:-}
if [[ -n "$repo_url$repo_dir$signing_key" ]]; then
  if [[ ! "$repo_url" =~ ^https://[^[:space:]]+$ || -z "$repo_dir" || -z "$signing_key" ]]; then
    echo 'Set FLATPAK_REPO_DIR, FLATPAK_REPO_URL (HTTPS), and FLATPAK_GPG_KEY together.' >&2
    exit 2
  fi
  if [[ -f "$repo_dir/lode-version" ]] && dpkg --compare-versions "$version" lt "$(cat "$repo_dir/lode-version")"; then
    echo "Refusing to replace a newer Flatpak release with $version." >&2
    exit 1
  fi
fi

work_dir=$(mktemp -d)
trap 'rm -rf -- "$work_dir"' EXIT
build_dir="$work_dir/build"
repo_dir=${repo_dir:-$work_dir/repo}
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
mkdir -p "$files/share/metainfo"
sed -e "s/@VERSION@/$version/" -e "s/@RELEASE_DATE@/$(date -u +%F)/" \
  "$(dirname -- "$0")/flatpak/$app_id.metainfo.xml.in" > "$files/share/metainfo/$app_id.metainfo.xml"

# Initialize the metadata directly: the executable is already built, so no SDK is needed.
cat > "$build_dir/metadata" <<EOF
[Application]
name=$app_id
runtime=org.gnome.Platform/$arch/$runtime_branch
sdk=org.gnome.Sdk/$arch/$runtime_branch
EOF

# Keep access to local vaults and the Secret Service used by Lode Sync.
flatpak build-finish --no-inherit-permissions --command=lode \
  --share=ipc --share=network --socket=wayland --socket=fallback-x11 \
  --socket=pulseaudio --device=dri --filesystem=home \
  --talk-name=org.freedesktop.secrets "$build_dir"
bundle_options=()
if [[ -n "$signing_key" ]]; then
  public_key="$work_dir/lode.gpg"
  gpg --batch --export "$signing_key" > "$public_key"
  test -s "$public_key"
  flatpak build-export --arch="$arch" --no-update-summary "$repo_dir" "$build_dir" stable
  flatpak build-sign --arch="$arch" --gpg-sign="$signing_key" "$repo_dir" "$app_id" stable
  flatpak build-update-repo --title=Lode --default-branch=stable --gpg-sign="$signing_key" \
    --generate-static-deltas "$repo_dir"
  bundle_options=(--repo-url="$repo_url" --gpg-keys="$public_key")
  cat > "$work_dir/lode.flatpakref" <<EOF
[Flatpak Ref]
Name=$app_id
Branch=stable
Title=Lode
Url=$repo_url
SuggestRemoteName=lode
RuntimeRepo=$runtime_repo
IsRuntime=false
GPGKey=$(base64 -w0 "$public_key")
EOF
else
  flatpak build-export --arch="$arch" "$repo_dir" "$build_dir" stable
fi
flatpak build-bundle --arch="$arch" --runtime-repo="$runtime_repo" \
  "${bundle_options[@]}" "$repo_dir" "$work_dir/lode.flatpak" "$app_id" stable

mkdir -p "$output_dir"
mv "$work_dir/lode.flatpak" "$output_dir/Lode_${version}_${arch}.flatpak"
if [[ -n "$signing_key" ]]; then
  printf '%s\n' "$version" > "$repo_dir/lode-version"
  mv "$work_dir/lode.flatpakref" "$output_dir/lode.flatpakref"
fi

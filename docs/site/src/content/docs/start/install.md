---
title: Install Lode
description: Install or update Lode on Windows, Linux, macOS, and Android, and check iPhone preview availability.
sidebar:
  label: Install and platform support
---

Get the latest package for your platform from the [Lode download page](https://lodenotes.com/download/). [GitHub Releases](https://github.com/lode-notes/lode/releases) has release notes and SHA-256 checksums. Windows is stable, Linux and Android are in beta, and Apple builds are previews. Packages can become available at different times for the same release.

## Version 1.6.3 downloads

[Release assets and checksums](https://github.com/lode-notes/lode/releases/tag/v1.6.3) include Windows installer and portable executables, Linux packages for x64 and ARM64, and unsigned macOS app ZIPs for Intel and Apple silicon. Windows executables are not Authenticode signed. The macOS apps are not notarized and macOS may block opening them. Verify the supplied SHA-256 checksums before installation.

The iOS ZIP runs in the Apple silicon iOS Simulator only. Android and physical iPhone distribution packages for 1.6.3 are unavailable because release signing credentials are not configured. Keep your existing mobile installation; older platform downloads may have an earlier version.

## Install on Windows

- **Installer (x64):** Run the `Lode_*_x64-setup.exe` download, then open Lode from the Start menu.
- **Portable (x64):** Run `Lode-portable.exe` from a writable folder. It stores settings in `Lode-data` next to the executable. If you rename the executable, launch it with `--portable`. Quit Lode before moving the executable and its data folder together.

Both builds require Microsoft Edge WebView2. If it's missing when you launch the portable build, install the [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download).

To move notes and attachments, [copy the project folder](projects.md#move-a-project-to-another-computer).

Windows setup lets you choose the initial interface language for a fresh profile. The portable build offers a language picker on first launch. Change your choice any time in [General settings](../settings/general.md#interface-language).

## Linux, macOS, and mobile

### Install on Linux (beta)

Choose a package from the [download page](https://lodenotes.com/download/) or the [GitHub release assets](https://github.com/lode-notes/lode/releases). Package availability depends on the release.

On Debian or Ubuntu, download the `.deb` for your architecture. Use `amd64` on x64 or `arm64` on ARM64. In a terminal in the download folder, run the following, replacing `VERSION` with the version in the filename:

```sh
sudo apt install ./Lode_VERSION_amd64.deb
```

Open **Lode** from your app menu. The `.deb` requires WebKitGTK 4.1, and media playback depends on your installed codecs.

For an **AppImage**, use the file ending in `_amd64.AppImage` on x64 or `_aarch64.AppImage` on ARM64. Run the following from a writable folder using your package’s filename.

```sh
chmod +x Lode_VERSION_amd64.AppImage
./Lode_VERSION_amd64.AppImage
```

If FUSE is unavailable, run `./Lode_VERSION_amd64.AppImage --appimage-extract-and-run`.

On **Fedora**, download the `.rpm` ending in `.x86_64.rpm` or `.aarch64.rpm` for your machine. From the download folder, run `sudo dnf install ./Lode-VERSION-1.x86_64.rpm` with the actual filename. DNF installs the required runtime dependencies, including OpenSSL 3.

On **Nix or NixOS**, use the release’s `lode-nix-flake.tar.gz` on x64 or ARM64. Replace `VERSION` with the release version.

```sh
nix profile add tarball+https://github.com/lode-notes/lode/releases/download/vVERSION/lode-nix-flake.tar.gz
```

Use `nix run` with the same URL for a one-time launch.

For **Flatpak**, install [Flatpak and enable Flathub](https://flatpak.org/setup/) for the GNOME runtime. Download the Flatpak bundle from the Lode download page and run these commands from the download folder. Use the file ending in `_x86_64.flatpak` on x64 or `_aarch64.flatpak` on ARM64.

```sh
flatpak install --user ./Lode_VERSION_x86_64.flatpak
flatpak run app.lode.desktop
```

The Flatpak can open projects in your home folder. On x64, if the download page offers `lode.flatpakref`, you can open it in your software center or run `flatpak install --user ./lode.flatpakref`. The signed bundle and the reference file can configure the update remote for new installs.

If Lode has an update remote, get later releases through your software center or with `flatpak update app.lode.desktop`. To update a bundle without an update remote, download and install the newer bundle.

If you installed an older bundle and Lode's origin is disabled, you can switch to automatic updates when the signed bundle or reference file is available. Uninstall Lode without the `--delete-data` option, then install the new package. Use `--user` for a user installation or `--system` for a system installation in both commands.

Linux supports [Lode Sync](../settings/sync.md) in Sync-enabled builds. Use a desktop session with an unlocked Secret Service keyring.

### Install on Android (beta)

1. On an ARM64 or x86-64 device running Android 8.0 or later, update Android System WebView and download `Lode-android-universal.apk`.
2. Open the APK from your downloads. If Android prompts you, allow installs from the browser or file manager opening the APK, then tap **Install**.
3. Open Lode. To update, open the newer APK and install it over the existing app.

Android opens local projects for editing. Compatible builds can [edit synced Markdown notes offline](../settings/sync.md#edit-synced-notes-on-mobile) and [start drafts from a home-screen widget](../notes/templates-and-journal.md#capture-an-idea-without-switching-notes).

### macOS and iPhone

On macOS 13.3 or later, use the **Universal DMG** when it appears in the [release assets](https://github.com/lode-notes/lode/releases). The DMG is signed and notarized and supports Apple silicon and Intel Macs. Open the disk image and drag `Lode.app` to **Applications**.

The Apple silicon and Intel ZIP downloads are development previews. They lack Apple notarization, so Gatekeeper can block them on first launch. Developers can also [build Lode from source](https://github.com/lode-notes/lode#build-from-source).

The **iOS Simulator** ZIP runs in Xcode Simulator on Apple silicon. Unzip the download and drag `Lode.app` onto a booted iPhone simulator running iOS 16.4 or later. Contributors can help with physical-device testing and distribution. See the [contributing guide](https://github.com/lode-notes/lode/blob/main/CONTRIBUTING.md).

See [plugin platform support](../settings/plugins.md#feature-and-plugin-platform-support) and the [platform compatibility notes](https://github.com/lode-notes/lode/blob/main/docs/platform-compatibility.md) for prerequisites and test coverage.

## Update Lode

On desktop, open **Settings → General → Updates**. Updater-enabled Windows installer and standalone portable builds, Linux AppImages, and universal macOS apps can show **Download and update**. Install the first updater-enabled release manually. For standalone Windows portable, replace the executable in the same folder to keep `Lode-data`. Use Scoop to update Scoop-managed copies. On Linux, keep the AppImage in a writable folder. On macOS, run Lode from **Applications**. For other packages, update through the channel you used to install Lode or download the newer package.

In Windows builds after v1.6.1, the signed updater applies supported installer updates in place without setup prompts and can replace an updater-enabled standalone portable executable in its current folder.

Turn on **Automatically install updates** to download compatible updates in the background and apply them when you quit Lode. Linux AppImage releases include a `.zsync` file for update tools that support delta downloads.

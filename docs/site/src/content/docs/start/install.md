---
title: Install Lode
description: Install Lode on Windows, Linux, or Android and check macOS, iPhone, and Lode Sync availability.
sidebar:
  label: Install and platform support
---

Get the latest package for your platform from the [Lode download page](https://lodenotes.com/#download). [GitHub Releases](https://github.com/lode-notes/lode/releases) has release notes and SHA-256 checksums. Public prerelease downloads are available for Windows, Linux, Android, and macOS.

## Install on Windows

- **Installer (x64):** Run the `Lode_*_x64-setup.exe` download, then open Lode from the Start menu.
- **Portable (x64):** Run `Lode-portable.exe` from a writable folder. It stores settings in `Lode-data` next to the executable. If you rename the executable, launch it with `--portable`. Quit Lode before moving the executable and its data folder together.

Both builds require Microsoft Edge WebView2. If it's missing when you launch the portable build, install the [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download).

To move notes and attachments, [copy the project folder](projects.md#move-a-project-to-another-computer).

## Linux, macOS, and mobile

### Install on Linux

On Debian or Ubuntu (x86-64), download the `.deb`. In a terminal in the download folder, run the following, replacing `VERSION` with the version in the filename:

```sh
sudo apt install ./Lode_VERSION_amd64.deb
```

Open **Lode** from your app menu. The `.deb` requires WebKitGTK 4.1, and media playback depends on your installed codecs.

For the x86-64 Flatpak, install [Flatpak and enable Flathub](https://flatpak.org/setup/), then download the `.flatpak` bundle. Replace `VERSION` with the version in your downloaded filename:

```sh
flatpak install --user ./Lode_VERSION_x86_64.flatpak
flatpak run app.lode.desktop
```

The Flatpak can open projects in your home folder. To update it, install the newer bundle from the download page.

Linux supports [Lode Sync](../settings/sync.md) in Sync-enabled builds. Use a desktop session with an unlocked Secret Service keyring.

### Install on Android

1. On an ARM64 or x86-64 device running Android 8.0 or later, update Android System WebView and download `Lode-android-universal.apk`.
2. Open the APK from your downloads. If Android prompts you, allow installs from the browser or file manager opening the APK, then tap **Install**.
3. Open Lode. To update, open the newer APK and install it over the existing app.

Android opens local projects for editing. Configured Sync previews also support [offline reading and editing of synced Markdown notes](../settings/sync.md#edit-synced-notes-on-mobile).

### macOS and iPhone

On macOS 13.3 or later, download the **Apple silicon preview** or **Intel preview** for your Mac. Unzip the download and move `Lode.app` to **Applications**. This preview is for local use and doesn't include hosted Sync sign-in. It isn't notarized, so macOS may block the first launch. If you downloaded it from the official release and verified its checksum, see [Apple's instructions for opening an app from an unidentified developer](https://support.apple.com/guide/mac-help/mh40616/mac).

There's no installable iPhone download yet. If you have Xcode on an Apple silicon Mac, the **iOS Simulator** ZIP on GitHub Releases lets you try Lode in Simulator without building it. Unzip the download and drag `Lode.app` onto a booted iPhone simulator running iOS 16.4 or later.

See [plugin platform support](../settings/plugins.md#plugin-platform-support) and the [platform compatibility notes](https://github.com/lode-notes/lode/blob/v1.3.0/docs/platform-compatibility.md) for prerequisites and test results.

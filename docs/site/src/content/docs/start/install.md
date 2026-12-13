---
title: Install Lode
description: Choose the Windows installer or portable executable and check Lode availability on Linux, macOS, iPhone, and Android.
sidebar:
  label: Install and platform support
---

Windows and Linux are **alpha**. macOS, Android, and iPhone are **beta previews**. Both are prerelease stages; a stage does not mean a download is available. Check [GitHub Releases](https://github.com/lode-notes/lode/releases) for published packages and [the platform notes](https://github.com/lode-notes/lode/blob/main/docs/platform-compatibility.md) for build instructions.

## Install on Windows

- **Installer:** Run the installer, then open Lode from the Start menu. Lode uses Microsoft Edge WebView2.
- **Portable:** Run `Lode-portable.exe` from a writable folder. It stores settings in `Lode-data` next to the executable. If you rename the executable, launch it with `--portable`. Quit Lode before moving either file or folder.

To move notes and attachments, [copy the project folder](projects.md#move-a-project-to-another-computer).

## Linux, macOS, and mobile

| Platform | Stage | Requirements and build notes |
| --- | --- | --- |
| Linux | Alpha | Debian x86-64 packages have been tested locally. Media support depends on WebKitGTK and installed codecs. |
| macOS | Beta preview | Targets macOS 13.3 or later. Public packages still need verification. |
| Android | Beta preview | Android 8.0 or later with an up-to-date Android System WebView. See the [Android build instructions](https://github.com/lode-notes/lode/blob/main/docs/mobile.md#android). |
| iPhone | Beta preview | iOS 16.4 or later. Building requires macOS with Xcode. See the [iPhone build instructions](https://github.com/lode-notes/lode/blob/main/docs/mobile.md#iphone). |

See [plugin platform support](../settings/plugins.md#plugin-platform-support) and the [platform compatibility notes](https://github.com/lode-notes/lode/blob/main/docs/platform-compatibility.md) for prerequisites and test results.

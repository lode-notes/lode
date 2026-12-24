# Cross-platform tester handoff

See [GitHub Releases](https://github.com/lode-notes/lode/releases) for packages, checksums, and release-specific CI results. Report device results with your OS, WebView version, package, and reproduction steps. [Contribute test results](../CONTRIBUTING.md)

## Linux packages

The release workflow targets x64 and ARM64 with AppImage, Debian, Fedora, and Flatpak packages, plus a Nix flake for both architectures. Use the [Linux install guide](site/src/content/docs/start/install.md#install-on-linux-beta) for architecture-specific filenames and the release assets to check availability.

## Linux verification

- Debian 12 with WebKitGTK 2.50.6 passed offline project I/O under Xvfb. Coverage included case-sensitive links, exact save and rename bytes, conflicts, split panes, rich paste, image and PDF handling, and GTK **Print to File**. The custom quote paste action fell back to system paste.
- Ubuntu 24.04 with WebKitGTK 2.52.6 under WSLg verified WAV decoding and seeking in both inline and attachment views. Linux uses Blob previews with a 32 MiB per-file limit. For larger media, choose **Save a copy** and play it externally.
- On a physical Linux desktop, verify audible playback and microphone permission and recording. The WSLg runtime lacked a supported recording format. Managed OCR, Mermaid setup, and external integrations also need target-desktop checks.

| Platform | What testers can verify |
| --- | --- |
| Linux | Build the Tauri desktop app on the target distro. Project I/O uses its GTK folder picker and ordinary filesystem paths. Use an up-to-date WebKitGTK 4.1 runtime; the ABI name alone does not tell you the WebKit version. |
| macOS | Test on macOS 13.3 or later, the conservative floor for WebKit 16.4 features such as Markdown's regex lookbehind. Test the signed and notarized universal DMG on Apple silicon and Intel when it is available. |
| iPhone | Build the [native mobile app](mobile.md) on macOS with Xcode. The minimum iOS version is 16.4. |
| Android | Build the [native mobile app](mobile.md) with Android Studio and the NDK. Android 8.0+ with an up-to-date Android System WebView is required. |

## Desktop builds

Install Node.js 22.13+ and Rust 1.93+ on the target host. On Linux, follow the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/#linux), including the GTK/WebKitGTK development libraries and OpenSSL headers for native TLS. On macOS, install the Xcode command-line tools and pick the Rust toolchain for the machine's architecture. Then run either desktop app from the checkout:

```sh
npm ci
npm run tauri -- dev
```

Build on the target OS. On Linux x64, use `npm run tauri -- build --bundles deb,appimage -- --locked`. For a local macOS app bundle, run `npm run tauri -- build --bundles app -- --locked`. Use the [release build guide](release-builds.md#macos-release) for a distributable universal DMG. The app bundle supplies a microphone usage description for the system prompt.

## Manual desktop checks

1. Start on a fresh profile. In the sample, edit Markdown, open a wiki link, and run Project Search. Use **Open project** to select a disposable folder with notes and attachments. Close and relaunch, then select the folder in **Recent projects** and verify that it opens directly.
2. In the project, create, edit, rename, and trash notes; verify the files on disk and verify that links follow a rename. Switch notes immediately after editing and reopen them to check autosave. Change a dirty note from another editor and verify that the conflict UI preserves your draft. Include a filename with accents and spaces on macOS, and two notes that differ only by case on a case-sensitive Linux volume; exact links should point to the intended file.
3. Paste plain and rich text with the system shortcut (**⌘V** on macOS, **Ctrl+V** on Linux). Check the command palette, undo, custom paste commands, and split panes. Custom clipboard reads may prompt or be denied by the WebView; ordinary paste should still work when the OS supplies clipboard data.
4. Preview a PNG or SVG; play and seek in an audio or video file over 1 MiB from both the attachment pane and an inline note embed. This checks Blob playback on Linux and the custom media protocol on other desktops. Open a PDF in the system viewer, import a text PDF offline, and try printing or saving it as PDF through the system print dialog. If testing the optional engines, include a scanned PDF and a Mermaid diagram: their first-time downloads and offline reuse exercise a different code path from the bundled PDF text engine.
5. Try **Record audio**, both accepting and denying the prompt, and verify a saved recording plays back. Available formats and playback codecs depend on the WebView and OS. Enable the official plugins before testing Project Git or Pandoc Export. Check that Git, Pandoc, installed Tesseract, or Ollama is discoverable to the launched app before exercising its integration. The direct WebView2 PDF-save path, installed-font enumeration, and Quick Capture launcher shortcut are Windows-specific. AI provider keys are session-only on Linux and macOS.

## Phone checks

Serve the editable `npm run dev` sample to test devices over HTTPS so browser features that require a secure context are available. Verify touch navigation, opening and dismissing sidebars and dialogs, the virtual keyboard, selection and paste, and switching away immediately after editing and returning to the sample. Check both orientations and an external keyboard if available. Android Chromium can resize the layout when the keyboard appears; iPhone Safari handles its visible viewport separately, so verify that the cursor stays visible there too. The browser sample stores notes in its own browser storage and cannot open a local Lode project folder.

Use the [mobile smoke checklist](mobile.md#device-smoke-check) for native projects, ZIP import/export, background saves, and bundled plugin checks.

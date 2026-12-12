# Cross-platform tester handoff

On 2026-12-11 UTC, the Debian 12 (x86-64) `.deb` built with Node 22.24.0, Rust 1.93.0, and WebKitGTK 2.50.6. The installed app passed an offline GTK/WebKit smoke in a disconnected container: open a disposable folder, read two Markdown files whose names differ only by case, autosave an edit to just one file, preserve the exact bytes through a rename with accents and spaces, preview a local PNG, and reopen the renamed note after relaunch. The full checklist below still needs a Linux desktop test. No macOS package or mobile app was tested.

A follow-up with the same package in disconnected Debian 12 under Xvfb covered sample editing, wiki-link navigation, Vault Search, reopening from **Recent projects** through the GTK picker, case-sensitive links, autosave when switching notes, rename with link updates, creating and moving a note to Lode Trash, and keeping a dirty draft after an external edit. System Ctrl+V handled plain and rich text; undo and split panes passed. The custom quote paste command reported that clipboard access was unavailable and offered standard paste. PNG preview, opening a PDF in Evince, and importing a text PDF to an on-disk Markdown note passed. With WebDriver disabled, the GTK **Print to File** dialog produced a PDF containing the sample note text.

Linux acceptance is still open on a target desktop. Both a short WAV and a 1.43 MiB WAV failed to load under `vault-media` in the container WebView, and a WebM over 1 MiB did not reach playable state. **Record audio** reported no compatible recording format before asking for microphone access. Retest media playback and seeking, microphone allow/deny, and playback of a saved recording in a normal desktop session with its audio codecs and devices. Optional OCR, Mermaid, and tool integrations were not exercised in this follow-up.

On 2026-12-11 UTC, the existing Lode build reproduced the 1.28 MiB WAV failure in Ubuntu 24.04 WSL2, both under Xvfb and through WSLg. The earlier in-app Blob control was blocked by Lode's content security policy. In a standalone WebKitGTK 2.52.6 browser in the same WSLg session, the WAV played and sought successfully over both loopback HTTP and Blob URLs. [WebKitGTK's GStreamer media source](https://github.com/WebKit/WebKit/blob/webkitgtk-2.52.6/Source/WebCore/platform/graphics/gstreamer/WebKitWebSourceGStreamer.cpp) handles HTTP(S) and Blob URLs, not `vault-media:`. Lode now reads project-scoped files into Blob previews on Linux, with a 32 MiB per-file limit. For larger files, use **Save a copy** from the attachment pane and play them outside Lode.

A rebuilt Linux binary with the bundled frontend passed the WSLg playback smoke. The 1.28 MiB WAV played past its start and sought to 12 seconds both in a note embed and in the attachment pane. An attachment one byte over 32 MiB showed the size limit and still offered **Save a copy**. The automated players were muted; this verifies decoding and seeking, not audible output on a physical Linux desktop.

The WSLg WebKitGTK browser also reported that none of Lode's recording MIME types were available, before any microphone prompt. That runtime ships GStreamer 1.24.2; WebKitGTK 2.52.6 [requires at least 1.24.9 for non-MP4 recording](https://github.com/WebKit/WebKit/blob/webkitgtk-2.52.6/Source/WebCore/platform/mediarecorder/MediaRecorderPrivateGStreamer.cpp), and MP4 still needs a supported encoder and muxer. Use a target Linux desktop with a compatible runtime and a real audio device for microphone allow/deny and saved recording playback.

| Platform | What testers can verify |
| --- | --- |
| Linux | Build the Tauri desktop app on the target distro. Project I/O uses its GTK folder picker and ordinary filesystem paths. Use an up-to-date WebKitGTK 4.1 runtime; the ABI name alone does not tell you the WebKit version. |
| macOS | Build the Tauri desktop app on macOS 13.3 or later, the conservative floor for WebKit 16.4 features such as Markdown's regex lookbehind. Start with Apple silicon and include an Intel build if you intend to distribute one. |
| iPhone | Safari 16.4+ can be used to check the browser sample. There is no native iOS target to hand to testers. |
| Android | Use an up-to-date Chrome to check the browser sample. There is no native Android target to hand to testers. |

## Desktop builds

Install Node.js 22.13+ and Rust 1.93+ on the target host. On Linux, follow the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/#linux), including the GTK/WebKitGTK development libraries and OpenSSL headers for native TLS. On macOS, install the Xcode command-line tools and pick the Rust toolchain for the machine's architecture. Then run either desktop app from the checkout:

```sh
npm ci
npm run tauri -- dev
```

For an Ubuntu/Debian test package, run `npm run tauri -- build --bundles deb -- --locked`. On macOS, run `npm run tauri -- build --bundles app -- --locked`. Build on the target OS. If distributing macOS builds, plan for code signing and notarization; include the audio-input entitlement in hardened-runtime release signing if enabling recording. The app bundle supplies a microphone usage description for the system prompt.

## Manual desktop checks

1. Start on a fresh profile. In the sample, edit Markdown, open a wiki link, and run Vault Search. Use **Open project** to select a disposable folder with notes and attachments. Close and relaunch; reopen it from **Recent projects**. After a restart, confirming the folder in the picker is expected: access granted by the picker is scoped to the running process.
2. In the project, create, edit, rename, and trash notes; verify the files on disk and verify that links follow a rename. Switch notes immediately after editing and reopen them to check autosave. Change a dirty note from another editor and verify that the conflict UI preserves your draft. Include a filename with accents and spaces on macOS, and two notes that differ only by case on a case-sensitive Linux volume; exact links should point to the intended file.
3. Paste plain and rich text with the system shortcut (**⌘V** on macOS, **Ctrl+V** on Linux). Check the command palette, undo, custom paste commands, and split panes. Custom clipboard reads may prompt or be denied by the WebView; ordinary paste should still work when the OS supplies clipboard data.
4. Preview a PNG or SVG; play and seek in an audio or video file over 1 MiB from both the attachment pane and an inline note embed. This checks Blob playback on Linux and the custom media protocol on other desktops. Open a PDF in the system viewer, import a text PDF offline, and try printing or saving it as PDF through the system print dialog. If testing the optional engines, include a scanned PDF and a Mermaid diagram: their first-time downloads and offline reuse exercise a different code path from the bundled PDF text engine.
5. Try **Record audio**, both accepting and denying the prompt, and verify a saved recording plays back. Available formats and playback codecs depend on the WebView and OS. Test **Vault Git**, Pandoc, installed Tesseract, or Ollama only with the corresponding program installed and discoverable to the launched app. The direct WebView2 PDF-save path, installed-font enumeration, and Quick Capture launcher shortcut are Windows-specific. AI provider keys are session-only on Linux and macOS.

## Phone checks and native blockers

Serve the editable `npm run dev` sample to test devices over HTTPS so browser features that require a secure context are available. Verify touch navigation, opening and dismissing sidebars and dialogs, the virtual keyboard, selection and paste, and switching away immediately after editing and returning to the sample. Check both orientations and an external keyboard if available. Android Chromium can resize the layout when the keyboard appears; iPhone Safari handles its visible viewport separately, so verify that the cursor stays visible there too. The browser sample stores notes in its own browser storage and cannot open a local Lode project folder.

Native tests require a mobile entry point and Xcode/Gradle projects. The pinned `tauri-plugin-dialog` version rejects the directory picker's `directory: true` option on both mobile targets. Lode's vault layer joins local paths and relies on filesystem operations such as directory enumeration and atomic file replacement, so generating projects alone would not make vaults work. Choose a mobile storage model first: external folders require iOS security-scoped access and Android's Storage Access Framework with persisted document-tree grants; app-owned vaults require explicit import/export. A port also needs save and recovery handling when the app is backgrounded, and touch-accessible alternatives to right-click, drag, and desktop-window actions.

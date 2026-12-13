# Lode on Android and iPhone

Android and iPhone are **beta previews**. See [GitHub Releases](https://github.com/lode-notes/lode/releases) for published packages or testing links; the build instructions below are for testing from source.

The mobile app uses Lode's existing editor, Markdown files, links, search, and local recovery. Use the folder button in the bottom toolbar to create, import, reopen, or export a project. The file drawer's **…** buttons open note and folder actions without a mouse.

## Moving projects between devices

1. On desktop, ZIP the **contents** of a project folder, so its top-level notes and folders are at the root of the ZIP.
2. On your phone, open **Projects on this device**, enter a new project name, and tap **Import ZIP**. Lode makes a copy. Edits don't modify the original ZIP or desktop folder.
3. To move changes back or keep an independent backup, use **Export current project as ZIP**. On Android, choose a destination in the system save picker. On iPhone, open **Files → On My iPhone → Lode → Lode Exports** and move or share the ZIP.

Export a copy outside the app before uninstalling or clearing app storage. The ZIP includes project files and attachments, not the local recovery database, app settings, or plugin installs. ZIPs are limited to 512 MiB compressed, 1 GiB unpacked, and 20,000 entries. Use UTF-8 paths that work on Windows, macOS, and Linux. Case-conflicting names and links to files outside the project are not supported in ZIPs; common system metadata and `.git` are skipped.

## Differences from desktop

| Feature | Mobile behavior |
| --- | --- |
| Local folders and sync | Local projects live in the app's storage. Android document providers, iCloud Drive, and other external folders are not opened in place. Configured Android builds support [offline reading and Inbox capture with Lode Sync](lode-sync.md#android-sync-preview). Lode Sync is not available on iPhone. |
| Bundled plugins | Daily Notes, Clean Paste, Tasks and Planning, Flashcard Review, Offline Charts, Visual Workspace, Import Inbox, and Reading Highlight Sync use the same project data. Vault Publish exports selected notes as a searchable website ZIP. Folder-based imports work within the local project; they don't monitor an external folder or run while the app is suspended. |
| Downloadable plugins and desktop tools | Downloadable plugins (including Lode AI), Vault Git, local Ollama semantic search, installed Tesseract, and Pandoc are desktop-only. Themes and CSS snippets can be imported as copies; live source-file watching is desktop-only. |
| Document export | HTML, attachment copies, and ZIP export are available on both platforms. On Android, run **Print and export → Print or save as PDF**, then choose a printer or **Save as PDF** in the system dialog. Printing and PDF export are not available on iPhone. PDF attachments show the first page in Lode unless opened to a specific search result. |
| Recording and playback | Run **Record audio** in a project note where the WebView supports recording. Allow microphone access, then tap **Stop recording** to save and link the attachment. Lode also attempts to stop and save when sent to the background. Audio/video previews depend on WebView codecs and have a 32 MiB per-file limit; save a copy to play larger files. |
| Note windows | Detached note windows are desktop-only. To compare two notes, use **Open in other pane** from a note's **…** menu. |
| On-demand features | PDF.js is bundled. Mermaid and managed OCR may need a first-time download. Recheck these optional features on the intended OS and WebView before release. |

## Build and install

From the Lode checkout, use Node.js 22.13+ and Rust 1.93+ and run `npm ci`. See [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for native setup. The npm commands generate the platform projects under `src-tauri/gen/` as needed.

### Android

Install Android Studio, JDK 21 (the Studio JBR works), Android SDK Platform 36, Build Tools 36, platform-tools, and a side-by-side NDK r28 or newer. Set `JAVA_HOME`, `ANDROID_HOME`, and `NDK_HOME` if your tooling does not discover them. Android 8.0+ (API 26) with an up-to-date Android System WebView is required.

```sh
# Debug APK for most phones and an x86_64 emulator
npm run build:android -- --debug --apk --target aarch64 x86_64 --ci
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
# Develop on a connected device or emulator
npm run dev:android
```

In PowerShell, pass the argument separator as a literal: `npm.cmd run build:android '--' --debug --apk --target aarch64 x86_64 --ci`.

For Google Play, configure release signing in the generated Android Studio project and build an AAB (`npm run build:android -- --aab --target aarch64`). Keep the signing key outside the repository and advance the Android version code for releases.

### iPhone

Use macOS with Xcode and an iOS simulator runtime or a connected iPhone running iOS 16.4+. To build an Apple-silicon simulator app or run the dev app:

```sh
npm run build:ios -- --debug --target aarch64-sim --ci
npm run dev:ios
```

The **iOS simulator build** GitHub Actions workflow runs the same build on macOS without signing credentials.

For a physical iPhone, select an Apple development team. Use `APPLE_DEVELOPMENT_TEAM` or the generated Xcode project's **Signing & Capabilities**. For TestFlight and App Store distribution, configure the App Store Connect app, certificates, and provisioning, then archive in Xcode or use `npm run build:ios -- --target aarch64`. Confirm that `app.lode.mobile` is the identifier you want to register before signing either mobile release.

## Device smoke check

1. Create a project and a Markdown note in airplane mode. Edit in Live Preview and Source, follow a wiki link, and find text with project search.
2. Edit and immediately background the app. Reopen it, then force-close and launch again to check the saved note or recovery draft. Repeat in both orientations and with the virtual keyboard visible.
3. Import a desktop ZIP with nested notes, a Unicode filename, and an image. Rename a note with the **…** menu, check its links, and export the project. Open the exported ZIP on desktop and verify both the Markdown and attachment bytes. Cancel the file pickers once to make sure the active project is unchanged.
4. Import an attachment using the OS picker, save a copy, and export HTML. On iPhone, confirm the files are visible in Files. On Android, try both Downloads and another storage provider. Open a text PDF and try the bundled plugins you use on desktop.
5. Install **Vault Publish**, select notes including one marked `publish: false`, and export the website ZIP. Unzip it and verify the site, search, included images, and omission of the private note. Cancel the export once on Android.
6. Run **Record audio**, try denying and allowing the prompt, and check playback from the saved note link after **Stop recording**. On Android, print a note containing an image and save it as a PDF, then verify the saved file contains the note rather than the workspace UI.

`npm run check:mobile-browser` exercises the phone layout, project flow, print and publish actions, and recording with mocked native calls and a fake microphone. `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib project_archive` and the same command with `site_archive` check real ZIP handling. These checks do not replace the device smoke check.

The Android debug APK has been built for arm64 and x86_64. Native device testing and iOS build verification are still pending.

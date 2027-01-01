# Lode on Android and iPhone

Android and iPhone are **beta previews**. See [GitHub Releases](https://github.com/lode-notes/lode/releases) for published packages or testing links; the build instructions below are for testing from source.

The mobile app uses Lode's existing editor, Markdown files, links, search, and local recovery. Use the folder button in the bottom toolbar to create, import, reopen, or export a project. The file drawer's **…** buttons open note and folder actions without a mouse.

Use **Open file** in the bottom toolbar or command palette to preview Markdown, plain text, and common images from the system picker, even without a project open. The original stays read-only. With a project open, **Import into project** creates a separate copy of a Markdown file.

## Quick Capture shortcuts

Tap **Capture** in the bottom toolbar to jot something down. The composer keeps **Save capture** and the destination within reach when the keyboard is open. Tap the destination to choose `Quick Capture.md`, **Today’s note**, a recently opened note, or another Markdown path. **Make default for this project** remembers your choice on this device. Saving leaves the current note open; tap **Open note** in the confirmation to visit the destination.

Unfinished drafts stay on this device when you close the composer, switch apps, or restart Lode. Tap **Capture** again to resume. The destination button also reveals **Saved drafts**, **New capture**, and **Discard draft** when available. A shared draft is kept separately from any capture you were already writing.

On Android, share selected text or a link from another app and choose **Lode** in the share sheet. On iPhone, you can also share photos and files. Choose **Share → Lode → Add draft**, then open Lode to review the draft. Edit the text or change the destination before tapping **Save capture**.

An iPhone draft can include up to eight files, with a limit of 16 MiB per file and 32 MiB total. Files stay in the draft until you save or discard it. Saving copies them to the project's configured attachment location and adds image embeds or file links to the destination note.

On Android, add **Lode Capture** from your home screen's widget picker. Tap **Quick Capture** to start a draft or **Today’s note** to open the current project's daily journal note. The Today shortcut uses your project's Daily Notes folder, filename, and template settings.

Use these links on Android and iPhone, including in the **Open URLs** action in iOS Shortcuts.

| Link | Opens |
| --- | --- |
| `lode://today` or `lode://daily` | Today’s journal note |
| `lode://capture` | A blank Quick Capture draft |
| `lode://capture?text=Call%20Sam%0AAsk%20about%20Friday` | Quick Capture with two prefilled lines |
| `lode://capture?path=Inbox%2FCalls.md&text=Call%20Sam` | Quick Capture with editable text and an editable destination |

In Shortcuts, turn on **Show in Share Sheet** and set the shortcut to receive text. Apply **URL Encode** to **Shortcut Input**, put the result after `lode://capture?text=` in a **URL** action, then use **Open URLs**.

Lode uses the open or most recently opened project when available. If there is no project, choose one in Lode and continue with the same draft. A destination supplied in the link must be a project-relative Markdown path. When the link omits it, Lode uses the project’s default capture destination.

### Direct to Quick Capture.md

To skip review from a shortcut you control, open the composer’s destination menu, expand **Direct capture shortcut**, and tap **Enable and copy shortcut link**. In your shortcut or automation, append URL-encoded text to the copied link and open the resulting URL. The link appends directly to `Quick Capture.md` only when its configured project is active. Keep this link private. To revoke it, use **Disable direct capture shortcut** in the same menu. Ordinary sharing and shortcuts without the private link still open a review draft.

## Moving projects between devices

1. On desktop, ZIP the **contents** of a project folder, so its top-level notes and folders are at the root of the ZIP.
2. On your phone, open **Projects on this device**, enter a new project name, and tap **Import ZIP**. Lode makes a copy. Edits don't modify the original ZIP or desktop folder.
3. To move changes back or keep an independent backup, use **Export current project as ZIP** for a local project or **Export notes saved on this device** for a [synced project](lode-sync.md#mobile-sync). On Android, choose a destination in the system save picker. On iPhone, open **Files → On My iPhone → Lode → Lode Exports** and move or share the ZIP.

Export a copy outside the app before uninstalling or clearing app storage. The ZIP includes project files and attachments, not the local recovery database, app settings, or plugin installs. ZIPs are limited to 512 MiB compressed, 1 GiB unpacked, and 20,000 entries. Use UTF-8 paths that work on Windows, macOS, and Linux. Case-conflicting names and links to files outside the project are not supported in ZIPs; common system metadata and `.git` are skipped.

## Differences from desktop

| Feature | Mobile behavior |
| --- | --- |
| Local folders and sync | Local projects live in the app's storage. Configured Android and iPhone builds can [create, edit, rename, or delete synced notes offline and open synced attachments on demand](lode-sync.md#mobile-sync). Use ZIP import to bring in a project from an external provider. |
| Tasks and Planning | Install and enable the official plugin for a local project. Task checkboxes, dates, and recurrence are stored in the notes. |
| Flashcard Review | Install and enable the official plugin for a local project. Card IDs stay in notes and review history stays in the app profile. |
| Built-in features | Daily Notes and Clean Paste use the same project data. |
| Offline Charts | Install the official plugin to chart Markdown tables and project CSV or TSV files. |
| Capture and folder import | [Import & Capture](https://github.com/lode-notes/official-plugins/tree/main/lode-import-inbox#document-scanner) scans pages into a PDF and business cards into contact notes. Its Import Inbox and the Reading Highlight Sync plugin can also watch a local project folder while Lode is active. |
| Plugin packages and desktop tools | API v15 packages must declare mobile support. Install Project Publish to export a searchable website ZIP. Install Visual Workspace for property boards, note graphs, and Canvas editing. Project processes and timers run while Lode is open. Durable jobs resume when the project reopens. External folder grants are read-only for the session. Project Git, Project Terminal, Ollama, installed Tesseract, and Pandoc require desktop. Themes and CSS snippets import as local copies. |
| Document export | HTML, attachment copies, ZIP export and system printing are available on both platforms. Run **Print and export → Print or save as PDF**. Choose AirPrint on iPhone or a printer on Android. To save a PDF, share the expanded preview to Files on iPhone or choose **Save as PDF** on Android. The PDF viewer supports page navigation and opens highlights or search results at their linked page. |
| Recording and playback | Run **Record audio** in a project note where the WebView supports recording. Allow microphone access, then tap **Stop recording** to save and link the attachment. Lode also attempts to stop and save when sent to the background. Audio/video previews depend on WebView codecs and have a 32 MiB per-file limit; save a copy to play larger files. |
| Note windows | Detached note windows are desktop-only. To compare two notes, use **Open in other pane** from a note's **…** menu. |
| On-demand features | PDF.js is bundled. Mermaid and managed OCR may need a first-time download. Use the intended OS and WebView to investigate problems with these optional features. |

For plugin requirements, see the [platform matrix](site/src/content/docs/settings/plugin-compatibility.md). On a physical device, check touch selection and undo, dialogs and tab switching, permission prompts, and a hardware keyboard if available.

## Build and install

From the Lode checkout, use Node.js 22.13+ and Rust 1.93+ and run `npm ci`. See [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for native setup. The npm commands generate the platform projects under `src-tauri/gen/` as needed.

### Android

Install Android Studio, JDK 21 (the Studio JBR works), Android SDK Platform 36, Build Tools 36, platform-tools, a side-by-side NDK r28 or newer, and LLVM with `libclang` for generating the QuickJS plugin bindings. Set `JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME`, and `LIBCLANG_PATH` if your tooling does not discover them. Android 8.0+ (API 26) with an up-to-date Android System WebView is required.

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

For a physical iPhone, select an Apple development team for the app and its `CaptureShare` extension. Use `APPLE_DEVELOPMENT_TEAM` before initializing, or select the team for both targets in Xcode under **Signing & Capabilities**. Register `app.lode.mobile` and `app.lode.mobile.capture-share` and enable the `group.app.lode.mobile` App Group for both IDs. For TestFlight and App Store distribution, configure certificates and provisioning for both targets, then archive in Xcode using automatic signing or use `npm run build:ios -- --target aarch64`.

## Device smoke check

1. Create a project and a Markdown note in airplane mode. Edit in Live Preview and Source, follow a wiki link, and find text with project search.
2. Edit and immediately background the app. Reopen it, then force-close and launch again to check the saved note or recovery draft. Repeat in both orientations and with the virtual keyboard visible.
3. Import a desktop ZIP with nested notes, a Unicode filename, and an image. Rename a note with the **…** menu, check its links, and export the project. Open the exported ZIP on desktop and verify both the Markdown and attachment bytes. Cancel the file pickers once to make sure the active project is unchanged.
4. Pick an external Markdown file with **Open file** and confirm the viewer is read-only. Cancel once, then import a copy and check that the original is unchanged. Try Downloads and another storage provider on Android, and On My iPhone and iCloud Drive on iPhone. Import an attachment using the OS picker, save a copy, and export HTML. On iPhone, confirm the files are visible in Files. Open a text PDF and try the built-in tools you use on desktop.
5. Install **Project Publish** and enable it for the project. Run **Publish project as website**, select notes including one marked `publish: false`, and export the website ZIP. Unzip it and verify the site, search, included images, and omission of the private note. Cancel the export once on Android.
6. Run **Record audio**, try denying and allowing the prompt, and check playback from the saved note link after **Stop recording**. On Android and iPhone, print a note containing an image and a page break. Cancel, reopen the print sheet, save a PDF and verify its page count, embedded image and absence of workspace UI. Check a reordered combined export with two short notes sharing a page.
7. Open **Capture**, type a draft, and force-close Lode. Reopen and confirm the draft and destination are still there. With the keyboard open in both orientations, check that **Save capture** is reachable. Share a link and selected text containing punctuation or line breaks. On iPhone, also share multiple photos from Photos and a PDF from Files. Use **Add draft**, then open Lode and check that each share appears as a separate draft. Save one and verify the note's links and the attachment folder. Discard another and verify it does not return on restart.
8. Enable **Import & Capture**, open a note for editing, and run **Scan into current note**. Cancel the camera once, then take two photos. Adjust the corners by touch, rotate one page, reorder the pages, and verify the attached PDF. Repeat with **Business card**, check recognized fields, and verify the linked contact note and its image.

`npm run check:mobile-browser` exercises the phone layout, project flow, printing, and recording with mocked native calls and a fake microphone. `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib project_archive` and the same command with `export_archive` check real ZIP handling. To include website export in the browser check, set `LODE_TEST_PUBLISH_PACKAGE` to a built Project Publish package.

The Android debug APK has been built for arm64 and x86_64. Native device testing and iOS build verification are still pending.

# Lode

Lode is an offline Markdown editor. Open a folder on desktop or create or import a project on Android. Notes and attachments are ordinary files in your project. You can edit and search them without an account.

**[Download Lode 1.2.0 beta](https://github.com/lode-notes/lode/releases/tag/v1.2.0)** · [Install guide](https://docs.lodenotes.com/start/install/) · [Release source](https://github.com/lode-notes/lode/tree/v1.2.0)

![Lode showing a Markdown note beside its rendered preview](https://raw.githubusercontent.com/lode-notes/lode/v1.2.0/docs/site/src/assets/screenshots/split-view.webp)

## Downloads

| Platform | What shipped in 1.2.0 |
| --- | --- |
| Windows x64 | Installer and portable executable. Both require Edge WebView2 and may show a SmartScreen warning because they are unsigned. |
| Linux x86-64 | `.deb` for Debian and Ubuntu with WebKitGTK 4.1, and a Flatpak bundle. |
| Android | Signed APK for Android 8.0+ on ARM64 and x86-64. |
| macOS 13.3+ | Separate Apple silicon and Intel previews. They are not notarized and do not include hosted Sync sign-in. |
| iOS Simulator | ZIP for Xcode Simulator on Apple silicon. There is no TestFlight or physical iPhone download. |

See the [release notes](https://github.com/lode-notes/lode/releases/tag/v1.2.0) for SHA-256 checksums and what CI verified.

## Working with notes

- Edit in Live Preview, Markdown source, or split view. Use [distraction-free mode](https://docs.lodenotes.com/notes/editing/#write-without-distractions) for full-screen writing.
- Link notes with `[[wiki links]]`, find backlinks, and search notes and attachments locally.
- Import PDFs, paste rich text as Markdown, and export notes to PDF or HTML.

[Lode Sync](https://docs.lodenotes.com/settings/sync/) is optional. Windows and Linux support two-way Sync in this beta; Linux requires an unlocked Secret Service keyring. Android can read downloaded notes offline and send new Inbox captures. Existing synced notes are read-only on Android; local projects are editable.

## Related repositories

- [Lode Web Clipper](https://github.com/lode-notes/lode-web-clipper) — Save pages, selections, and highlights as Markdown notes.
- [Official plugins](https://github.com/lode-notes/official-plugins) — Lode-maintained plugin source and the official catalog. No listings yet.
- [Community plugins](https://github.com/lode-notes/community-plugins) — Third-party plugin listings and submissions. No listings yet.

## Build from source

Install Node.js 22.13+, Rust 1.93+, and the [prerequisites for your platform](https://github.com/lode-notes/lode/blob/v1.2.0/docs/platform-compatibility.md). To start from the published release:

```sh
git clone --branch v1.2.0 https://github.com/lode-notes/lode.git
cd lode
npm ci
```

On desktop, run `npm run tauri -- dev` to start the native app or `npm run dev` to open the browser sample. See the [release build guide](https://github.com/lode-notes/lode/blob/v1.2.0/docs/release-builds.md) for desktop packaging and the [mobile build guide](https://github.com/lode-notes/lode/blob/v1.2.0/docs/mobile.md) for Android and iOS.

## Contributing

Open an [issue](https://github.com/lode-notes/lode/issues) with your Lode version, OS, and steps to reproduce. The [repository guide](AGENTS.md) points to the code and relevant checks. For a Windows test in a disposable folder, see the [desktop smoke tests](docs/user-guide.md#windows-smoke-check).

To build an extension, start with the [TypeScript plugin example](templates/github-plugin) or the [theme authoring guide](docs/theme-authoring.md).

## License

Lode is [AGPL-3.0-only](LICENSE). The [Plugin SDK](packages/plugin-sdk/LICENSE) is MIT-licensed.

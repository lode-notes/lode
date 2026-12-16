# Lode

Lode is an offline editor for Markdown notes. Open a folder on desktop or create or import a project on your phone. Notes and attachments stay in the project. Editing, search, and export work without an account.

**[Download Lode 1.3.0 beta](https://github.com/lode-notes/lode/releases/tag/v1.3.0)** · [Install guide](https://docs.lodenotes.com/start/install/) · [Release source](https://github.com/lode-notes/lode/tree/v1.3.0)

![Lode showing a Markdown note beside its rendered preview](docs/site/src/assets/screenshots/split-view.webp)

- Edit in Live Preview, Markdown source, or split view, with [inline styling for text and links](docs/site/src/content/docs/notes/editing.md#style-text-and-links).
- Write in the [distraction-free editor](docs/site/src/content/docs/notes/editing.md#write-without-distractions) with full-screen editing, adjustable context lines, and optional typewriter scrolling.
- Link notes with `[[wiki links]]`, find backlinks, and search notes and attachments locally.
- Import PDFs, paste rich text as Markdown, and export notes to PDF or HTML.
- Save articles, selections, links, and highlights with [Lode Web Clipper](docs/site/src/content/docs/import-export/web-clipper.md). It is awaiting submission to the browser extension stores; [install it from GitHub Releases](https://github.com/lode-notes/lode-web-clipper/releases/latest) in the meantime.
- Use [GPU acceleration](docs/site/src/content/docs/settings/appearance-and-layout.md#gpu-acceleration) by default on supported devices for the interface, note graphs, and Canvas navigation.

[Project Terminal](https://docs.lodenotes.com/settings/plugins/#project-terminal) is an upcoming official plugin that opens a shell in your project folder.

[Lode documentation](docs/site/src/content/docs/index.md) · [Platform compatibility](docs/platform-compatibility.md) · [Optional Lode Sync beta](docs/site/src/content/docs/settings/sync.md)

## Related repositories

- [Lode Web Clipper](https://github.com/lode-notes/lode-web-clipper) — Save pages, selections, and highlights as Markdown notes.
- [Official plugins](https://github.com/lode-notes/official-plugins) — Lode-maintained plugin source and the official catalog. No listings yet.
- [Community plugins](https://github.com/lode-notes/community-plugins) — Third-party plugin listings and submissions. No listings yet.
- [Plugin SDK](packages/plugin-sdk/README.md) for portable automation and trusted extensions, including live Bases and graph hooks, Windows scheduled jobs, mobile folder access, device secrets, and desktop CLI and system links.

## Downloads

| Platform | What ships in 1.3.0 |
| --- | --- |
| Windows x64 | Installer and portable executable. Both require Edge WebView2 and may show a SmartScreen warning because they are unsigned. |
| Linux x86-64 | `.deb` for Debian and Ubuntu with WebKitGTK 4.1, and a Flatpak bundle. |
| Android | Signed APK for Android 8.0+ on ARM64 and x86-64. |
| macOS 13.3+ | Separate Apple silicon and Intel previews. They are not notarized and do not include hosted Sync sign-in. |
| iPhone | Physical-device distribution is pending. See GitHub Releases for Xcode Simulator previews. |

See the [release notes](https://github.com/lode-notes/lode/releases/tag/v1.3.0) for SHA-256 checksums and what CI verified. See [release builds](docs/release-builds.md) for packaging instructions.

Windows and Linux support two-way [Lode Sync](https://docs.lodenotes.com/settings/sync/) in this beta; Linux requires an unlocked Secret Service keyring. Android can read downloaded notes offline and send new Inbox captures. Existing synced notes are read-only on Android; local projects are editable.

## Build from source

Install Node.js 22.13+, Rust 1.93+, and the [prerequisites for your platform](docs/platform-compatibility.md). To build from the published source, start with:

```sh
git clone --branch v1.3.0 https://github.com/lode-notes/lode.git
cd lode
npm ci
```

## Run on Android or iPhone

Lode has native mobile targets. Phone projects are saved on-device and can be transferred as ZIPs containing ordinary Markdown files and attachments. See [mobile setup, builds, and feature limits](docs/mobile.md).

## Run on Windows

Install Node.js 22.13+, Rust 1.93+ with MSVC, Visual Studio C++ Build Tools with the Windows SDK, and Edge WebView2. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```powershell
npm ci
npm run tauri -- dev
```

`npm run dev` opens the editable browser sample. `npm run build:windows` builds the installer in `src-tauri/target/release/bundle/nsis/` and `Lode-portable.exe` in `src-tauri/target/release/`. Use `npm run build:portable` for just the portable executable.

Run `Lode-portable.exe` from a writable folder. It keeps its app settings in `Lode-data` beside the executable. Close Lode before moving either. If you rename the executable, use `--portable` to keep using that folder.

## Contributing

**We’re looking for contributors.** Bug fixes, clearer docs, platform testing, and plugins are all welcome. Browse [GitHub Issues](https://github.com/lode-notes/lode/issues) or read [how to contribute](CONTRIBUTING.md) before opening a pull request. For core changes, we prefer small, focused commits so each change is easy to review. A complete standalone plugin can be developed and shared in its own repository.

To make a plugin, start with the [TypeScript plugin starter](templates/github-plugin) and check the [API compatibility matrix](docs/site/src/content/docs/settings/plugin-compatibility.md). The [Obsidian plugin migration guide](docs/site/src/content/docs/settings/migrate-obsidian-plugin.md) covers host-object adapters, editor transactions, and tested source ports. For themes, see the [theme authoring guide](docs/theme-authoring.md).

Plugin API v15 supports inline Markdown directives, custom serializers, and render hooks with cleanup for nested note embeds. See the [v15 author guide](templates/github-plugin/DEVELOPMENT.md#plugin-api-v15).

Trusted plugins can use API v13 for dynamic commands and menus, custom settings and dialogs, editor suggestions, and custom tabs with lifecycle hooks. See the [plugin development guide](templates/github-plugin/DEVELOPMENT.md#plugin-api-v13).

The [Starlight docs site](docs/site/README.md) lives in `docs/site/` and builds separately from the app. The [original user guide](docs/user-guide.md) remains available as a feature reference and desktop test checklist.

### Windows smoke check

Use a disposable folder and follow the [desktop smoke tests](docs/user-guide.md#windows-smoke-check).

## License

Lode is [AGPL-3.0-only](LICENSE). The [Plugin SDK](packages/plugin-sdk/LICENSE) is MIT-licensed.

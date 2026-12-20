# Lode

Lode is an offline-first Markdown editor for Windows, Linux, macOS, and mobile. A project is a folder of plain Markdown files and attachments. Editing, linking, and search work offline without an account.

**[Download Lode](https://lodenotes.com/download/)** · [Install guide](https://docs.lodenotes.com/start/install/) · [Documentation](https://docs.lodenotes.com/) · [Get help](#get-help)

![Lode's editor with a project file tree, a Markdown note with an embedded map, and a heading outline](docs/readme/workspace.webp)

## Quick start

1. Open **Sample project** to try the editor, or choose **Open project** on desktop and select a folder of notes.
2. Create a note in **Files**. Type `[[Another note]]` to link to an existing note or create it.
3. Open **Project Search** to find text across notes and attachments.

[Write your first note](docs/site/src/content/docs/start/quick-start.md) · [Open an Obsidian vault](docs/site/src/content/docs/start/obsidian.md)

## Get help

For common questions about using Lode, try Copilot Chat from this repository on GitHub. Sign in and open the Copilot icon at the top of the repository page. 

> How do I open an existing Obsidian vault in Lode? Use the guides in `docs/site/src/content/docs/` and link to the pages that support your answer.

You can also browse the [Lode documentation](https://docs.lodenotes.com/) and read [what changed since v1.4.2](docs/site/src/content/docs/start/whats-new.md).

## Features

- Edit in [Live Preview, Source, or Split view](docs/site/src/content/docs/notes/editing.md). Compare notes in [separate panes](docs/site/src/content/docs/settings/appearance-and-layout.md#arrange-the-editor-and-sidebars) and save the layout as a workspace.
- Use wiki links and [backlinks](docs/site/src/content/docs/notes/links.md) to navigate notes. [Project Search](docs/site/src/content/docs/notes/search.md) filters by folder, links, tags, and properties.
- Explore note graphs and create, edit, or embed JSON Canvas files with [Visual Workspace](docs/site/src/content/docs/workflows/visual-workspace.md).
- [Preview Excel workbooks](docs/site/src/content/docs/notes/attachments.md#preview-a-spreadsheet) offline and edit spreadsheets with the optional IronCalc Spreadsheets plugin.
- [Import PDFs](docs/site/src/content/docs/import-export/pdf-and-ocr.md), paste rich text as Markdown, and [export to PDF or HTML](docs/site/src/content/docs/import-export/export.md).
- Clip web pages with [Lode Web Clipper](https://github.com/lode-notes/lode-web-clipper) and add tools from the [official](https://github.com/lode-notes/official-plugins) or [community](https://github.com/lode-notes/community-plugins) plugin catalogs.
- Back up committed changes for free with [Project Git](docs/site/src/content/docs/workflows/git.md#schedule-free-git-backups). The schedule runs on your desktop while the project is open and sends commits to a Git remote you choose.

| Markdown and preview | Search and backlinks |
| --- | --- |
| [![Markdown source and rendered preview side by side](docs/readme/split-view.webp)](docs/readme/split-view.webp) | [![Project Search results and the Backlinks panel around a note](docs/readme/project-search.webp)](docs/readme/project-search.webp) |

## Downloads

| Platform | Availability |
| --- | --- |
| Windows x64 | Installer and portable executable. Both require Edge WebView2. |
| Linux x86-64 (beta) | Debian/Ubuntu `.deb` and Flatpak. Choose an AppImage when it appears in the release assets. |
| Android 8.0+ (beta) | Signed APK for ARM64 and x86-64. |
| macOS 13.3+ (preview) | Use the signed, notarized universal DMG when listed. Apple silicon and Intel development ZIPs may also be available. |
| iPhone (preview) | Xcode Simulator build when listed. Contributors wanted for physical-device testing and distribution. |

See [GitHub Releases](https://github.com/lode-notes/lode/releases) for checksums and the [platform compatibility guide](docs/platform-compatibility.md) for requirements. Windows and Linux support two-way [Lode Sync](docs/site/src/content/docs/settings/sync.md). Compatible mobile builds queue Markdown creation, edits, renames, and deletions offline and open synced attachments on demand.

## Build from source

Install Node.js 22.13+, Rust 1.93+, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

```sh
git clone --branch v1.4.2 https://github.com/lode-notes/lode.git
cd lode
npm ci
npm run tauri -- dev
```

Use `npm run dev` for the editable browser sample.

### Run on Windows

Use Rust with the MSVC toolchain, Visual Studio C++ Build Tools, the Windows SDK, and Edge WebView2. Run the commands above to launch the desktop app. Use `npm run build:windows` for the installer and portable executable, or `npm run build:portable` for just the executable. See the [release build guide](docs/release-builds.md) for output paths.

### Run on Android or iPhone

See [mobile setup and builds](docs/mobile.md) for prerequisites, device workflows, and feature limits.

## Contributing

- [Contributing guide](CONTRIBUTING.md) and [Windows smoke check](docs/user-guide.md#windows-smoke-check)
- [Plugin starter](templates/github-plugin/README.md), [Plugin SDK](packages/plugin-sdk/README.md), and [API compatibility matrix](docs/site/src/content/docs/settings/plugin-compatibility.md)
- [Theme authoring](docs/theme-authoring.md) and [documentation site](docs/site/README.md)

## License

Lode is [AGPL-3.0-only](LICENSE). The [Plugin SDK](packages/plugin-sdk/LICENSE) is MIT-licensed.

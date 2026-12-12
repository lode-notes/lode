# Lode

Lode is a desktop editor for Markdown notes. Open a folder and start writing. Notes and attachments stay in that folder. Editing, search, and export work offline without an account.

- Edit in Live Preview, Markdown source, or split view.
- Link notes with `[[wiki links]]`, find backlinks, and search notes and attachments locally.
- Import PDFs, paste rich text as Markdown, and export notes to PDF or HTML.

[User guide](docs/user-guide.md) · [Platform compatibility](docs/platform-compatibility.md) · [Optional Lode Sync beta](docs/lode-sync.md)

## Run on Windows

Install Node.js 22.13+, Rust 1.93+ with MSVC, Visual Studio C++ Build Tools with the Windows SDK, and Edge WebView2. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```powershell
npm ci
npm run tauri -- dev
```

`npm run dev` opens the editable browser sample. `npm run build:windows` builds the installer in `src-tauri/target/release/bundle/nsis/` and `Lode-portable.exe` in `src-tauri/target/release/`. Use `npm run build:portable` for just the portable executable.

Run `Lode-portable.exe` from a writable folder. It keeps its app settings in `Lode-data` beside the executable. Close Lode before moving either. If you rename the executable, use `--portable` to keep using that folder.

## Contributing

Run `npm run check` for TypeScript and Svelte checks. See the [repository guide](AGENTS.md), [plugin starter](templates/github-plugin), and [theme authoring guide](docs/theme-authoring.md).

### Windows smoke check

Use a disposable folder and follow the [desktop smoke tests](docs/user-guide.md#windows-smoke-check).

## License

Lode is [AGPL-3.0-only](LICENSE). The [Plugin SDK](packages/plugin-sdk/LICENSE) is MIT-licensed.

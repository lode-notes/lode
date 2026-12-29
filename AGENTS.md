# Contributing to Lode

Lode is an offline-first desktop editor. A project is a local folder of UTF-8 Markdown notes and attachments. Keep ordinary editing, saving, navigation, and search usable with an empty plugin profile and no network connection.



## Find the smallest relevant scope

- Consult the [feature map](docs/feature-map.md) and update it in the same change when a new feature, function, or source file changes where it should point.
- Start with the row that matches the behavior being changed. Search for the feature name, UI label, or symbol in those files and follow the relevant imports or callers. Search within large files such as `src/App.svelte` before reading surrounding code. Widen the search when a caller, failing check, or shared contract points to another area.
- For ordinary editor, workspace, or UI work, start in `src/components/` and `src/lib/`. Skip `plugins/`, `packages/plugin-sdk/`, `templates/`, and unrelated `src/plugins/` features unless the change affects their behavior or API. Importing an SDK type in core code does not by itself make the task plugin work.
- Wrap all app-authored, user-facing UI copy in `t('English text')`, including labels, menus, dialog titles, tooltips, placeholders, accessibility text, notifications, and errors. Use literal, complete messages with named placeholders for dynamic values. Keep IDs, paths, syntax examples, and user content as data. Follow the [translation workflow](docs/localization.md) for locale catalogs and run `npm run i18n:check` after changing interface copy.
- When reviewing a release, audit the UI copy added since the last release tag, including text passed to native dialogs and app-authored diagnostics surfaced from workers and native commands. Translate worker and native diagnostics where they enter the UI so the current interface language is used.
- For a frontend-only change, leave `src-tauri/` out of the initial search. Follow the native boundary when the behavior depends on an `invoke` call, desktop file access, or permissions.
- Skip dependency, build, and local runtime directories (`node_modules/`, `dist/`, `target/`, `src-tauri/gen/`, `.local/`, `supabase/`, and `Lode-data/`) during source searches. Look at lockfiles, build config, or `.github/workflows/` when working on dependencies, packaging, or CI, or when a failure points there.

## Core and desktop entry points

| Task | Start here | Closest check |
| --- | --- | --- |
| App shell, commands, menus, keyboard shortcuts | [`src/App.svelte`](src/App.svelte) for wiring; [`commands.ts`](src/lib/commands.ts), [`context-menu.ts`](src/lib/context-menu.ts), [`keyboard.ts`](src/lib/keyboard.ts) for shared behavior | `npm run check`; `npm run check:keyboard-browser` for shortcut behavior |
| Project open/save, tabs, paths, recovery | [`workspace.svelte.ts`](src/lib/workspace.svelte.ts) for state, [`note-tabs.ts`](src/lib/note-tabs.ts) for tabs, [`vault.ts`](src/lib/vault.ts) for desktop file I/O, [`paths.ts`](src/lib/paths.ts) for path/link rules, [`recovery.ts`](src/lib/recovery.ts) for recovery. Browser sample data is in [`sample.ts`](src/lib/sample.ts). | `npm run check`; `node scripts/check-navigation-writing.mjs` for covered navigation/writing behavior |
| Markdown source, Live Preview, Reading view | [`Editor.svelte`](src/components/Editor.svelte) and [`live-editor.ts`](src/lib/live-editor.ts) for CodeMirror; [`Preview.svelte`](src/components/Preview.svelte) and [`markdown.ts`](src/lib/markdown.ts) for rendering. Follow imports to the relevant syntax, formatting, or embed helper. | `npm run check`; `npm run check:markdown-quality` for format/lint behavior |
| Project search and query embeds | [`VaultSearch.svelte`](src/components/VaultSearch.svelte), [`search-query.ts`](src/lib/search-query.ts), [`vault-search.ts`](src/lib/vault-search.ts), [`search-client.ts`](src/lib/search-client.ts) / [`search-worker.ts`](src/lib/search-worker.ts); [`search-embed.ts`](src/lib/search-embed.ts) for embeds | `npm run check:vault-search`; add `npm run check:vault-search-browser` for UI wiring |
| Project-wide changes or attachment inspection | [`vault-change.ts`](src/lib/vault-change.ts) and the relevant `vault-change-*` helper for writes; [`attachment-inspector.ts`](src/lib/attachment-inspector.ts) for scanning | `npm run check:vault-changes` or `npm run check:attachment-inspector` |
| Bases, Dataview, and properties | [`src/lib/bases/`](src/lib/bases/), [`BaseFile.svelte`](src/components/BaseFile.svelte), [`base-embed.ts`](src/lib/base-embed.ts), [`frontmatter.ts`](src/lib/frontmatter.ts) | `npm run check:bases`; add `npm run check:bases-browser` for view changes |
| Appearance and themes | The affected component for local styles; [`src/app.css`](src/app.css) / [`src/settings.css`](src/settings.css) for shared styles; [`ThemeSettings.svelte`](src/components/ThemeSettings.svelte) and [`theme.ts`](src/lib/theme.ts) for theme settings. For theme packages, see [`docs/theme-authoring.md`](docs/theme-authoring.md). | `npm run check:themes` or `npm run check:themes-browser` for theme behavior |
| PDF import/OCR or Mermaid | [`pdf-import.ts`](src/lib/pdf-import.ts), [`pdf-engine.ts`](src/lib/pdf-engine.ts), or [`mermaid.ts`](src/lib/mermaid.ts); see [`docs/on-demand-features.md`](docs/on-demand-features.md) for engine download and version pins | `npm run check:pdf-engine` or `npm run check:mermaid-engine` for engine changes |
| Native commands, permissions, or desktop packaging | Search for the frontend `invoke` name in [`src-tauri/src/main.rs`](src-tauri/src/main.rs) to find the owning Rust module. Open [`capabilities/`](src-tauri/capabilities/) and [`permissions/`](src-tauri/permissions/) when access changes; [`tauri.conf.json`](src-tauri/tauri.conf.json) and [`windows.yml`](.github/workflows/windows.yml) for Windows packaging/CI. | Filtered Cargo test or the relevant desktop smoke check |

The frontend uses Svelte 5, TypeScript, Vite, and CodeMirror 6. Tauri 2 and Rust provide the native layer. Follow the existing workspace, vault, and command APIs when changing a feature. Preserve Markdown and attachment paths already saved on disk. For file operations, use the vault helpers to keep access scoped to the selected project and preserve existing conflict and recovery behavior.

### Lode Sync

- For Lode Sync product scope, current status, acceptance checks, public API, and ciphertext format, start with [`docs/lode-sync.md`](docs/lode-sync.md). The desktop client entry point is [`src-tauri/src/lode_sync.rs`](src-tauri/src/lode_sync.rs); the implementation and vectors live under [`src-tauri/src/lode_sync/`](src-tauri/src/lode_sync/). For UI work, start with [`LodeSyncSettings.svelte`](src/components/LodeSyncSettings.svelte) and [`LodeSyncProjects.svelte`](src/components/LodeSyncProjects.svelte).
- Use the authorized private Sync backend checkout for hosted-service work (`docs/staging.md`, `docs/pilot.md`, and `docs/production-ops.md` there). Keep deployment coordinates, dashboard links, billing event IDs, and operational evidence in the private runbooks. Keep credentials and recovery keys in approved secret storage, out of both repos. This public repo documents client behavior, the protocol, and release readiness. The offline app builds and tests without the backend checkout.

## Plugin ownership

| Task | Start here | Widen scope when |
| --- | --- | --- |
| Bundled feature (e.g. Frontmatter Migrations) | Its loader `src/plugins/<feature>.ts` and implementation `src/plugins/<feature>/`. Daily Notes and Clean Paste are wired through [`src/plugins/index.ts`](src/plugins/index.ts). These features ship with Lode; some load on demand. | A toggle, command, or view needs app wiring in `src/App.svelte`, shared editor or project behavior changes, or the feature calls native code. Skip standalone packages and starters by default. |
| Community plugin install/update, settings, runtime, permissions, or catalog downloads | [`src/plugins/community.svelte.ts`](src/plugins/community.svelte.ts) and [`CommunityPlugins.svelte`](src/components/CommunityPlugins.svelte) for frontend behavior; [`src-tauri/src/community.rs`](src-tauri/src/community.rs) and the relevant [`community/`](src-tauri/src/community/) module for native behavior | The public API changes (check the SDK), or a particular package is needed to reproduce a compatibility issue. Catalog consumption is host work; catalog scaffolding is starter work. |
| Standalone plugin behavior or release | The [official plugins repository](https://github.com/lode-notes/official-plugins) for Lode AI, Tasks and Planning, Flashcard Review, Import Inbox, Reading Highlight Sync, Project Publish, Pandoc Export, Visual Workspace, Project Git, Offline Charts, or other official downloads, or the author's repository for a community plugin. Use the plugin’s README, manifest, and checks. | The issue reproduces at the host/SDK boundary. Use the public SDK and request only the capabilities needed. Keep source, tests, and release workflow together; refer to [`plugins/README.md`](plugins/README.md) for publishing and catalog ownership. |
| Public SDK or starter/catalog scaffolding | [`packages/plugin-sdk/index.d.ts`](packages/plugin-sdk/index.d.ts) for the SDK; [`templates/github-plugin/`](templates/github-plugin/README.md) for the plugin starter; [`templates/github-catalog/`](templates/github-catalog/README.md) for the catalog starter | A public contract changes: check host compatibility and mirror SDK declarations in [`templates/github-plugin/sdk/index.d.ts`](templates/github-plugin/sdk/index.d.ts). CI checks parity. A core checkout must build and pass its checks without any separate plugin or catalog checkout. |

The [Lode AI package](https://github.com/lode-notes/official-plugins/tree/main/lode-ai) owns its chat, prompts, and provider settings. [`plugin-ai.ts`](src/lib/plugin-ai.ts) loads its views and connects them to the [native AI commands](src-tauri/src/community/ai.rs).

For API changes, keep the native runtime, frontend bridge, starter validator, SDK mirror, [author guide](templates/github-plugin/DEVELOPMENT.md), [compatibility matrix](docs/site/src/content/docs/settings/plugin-compatibility.md), and [Obsidian migration guide](docs/site/src/content/docs/settings/migrate-obsidian-plugin.md) in sync. Use API v15 for new plugins and starter examples. Exercise API v15 and verify that packages declaring an unsupported API cannot install or run. Verify mobile opt-in with the native build when affecting platform support.

For bundled features, look up the feature’s `check:<name>` in [`package.json`](package.json). If there is no npm alias, look for a matching check in [`scripts/`](scripts/). For standalone plugins and starters, run checks from their own directories.

## Develop and verify

- See [CONTRIBUTING.md](CONTRIBUTING.md) for issue and PR guidance. Prefer small, focused core commits; standalone plugins can group their manifest, hooks, tests, and docs in one reviewable change in their own repository.
- Use Node.js 22.13 or newer and install the core dependencies with `npm ci`. `npm run dev` opens the editable browser sample. For native file access, plugin installs, and other desktop behavior, run `npm run tauri -- dev` with the [Windows prerequisites](README.md#run-on-windows).
- Inspect the affected code and give a short plan. Implement the smallest working change first. After each meaningful step, run the closest targeted check from [`package.json`](package.json) or [`scripts/`](scripts/). Use `npm run check` for Svelte and TypeScript changes when a feature-specific check does not cover them. Browser checks typically launch Edge by default; use `LODE_TEST_BROWSER` to point them at another Chromium executable.
- For Rust changes, use `cargo test --locked --manifest-path src-tauri/Cargo.toml <test-filter>` with the narrowest relevant filter. For desktop verification, use a disposable project and the relevant [smoke check](docs/user-guide.md#windows-smoke-check).
- Diagnose targeted failures before widening verification. Defer broad lint, full suites, end-to-end tests, and production builds until the feature works. Keep unrelated cleanup out of the change.
- In the handoff, list changed files, checks and results, assumptions, and any unresolved issues. Ask before irreversible, security-sensitive, or materially broader work.

- Keep branches simple. Unless it is a very special update, commit all to main with concise, useful commit messages. 

## Production releases

- When publishing a Lode app release, follow the [README's pending official plugins checklist](README.md#releasing-lode) and verify the resulting plugin catalog entries.

- GitHub release descriptions should tell users which file to download. The [Release download guide workflow](.github/workflows/release-download-guide.yml) adds platform logos and direct links for assets actually attached to the release. Run it with the published tag to refresh an older release or include a later upload. Keep release highlights and upgrade notes outside the generated download block.
- Before building any new production release for GitHub or the website, check the last published app version and bump it. Use one app version across Windows, Linux, macOS, Android, and iPhone: patch for fixes (e.g. `v1.0.1`), minor for backward-compatible features (e.g. `v1.1.0`), and major for breaking changes. Do not replace previously published binaries with a different build under the same version.
- Keep the app version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json` in sync. Use the matching `v<version>` Git tag and verify the packaged versions and increasing store build numbers before publishing. Local test builds and website-only edits do not require an app version bump. See [release builds](docs/release-builds.md).

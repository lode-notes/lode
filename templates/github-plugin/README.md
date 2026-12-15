# Lode Plugin Starter

Build a plugin for Lode. The starter adds a greeting to the command palette and trims trailing whitespace on smart paste while preserving Markdown's two-space hard line breaks.

The sample targets Plugin API v2. Use [API v11](DEVELOPMENT.md#plugin-api-v11) for OS-scheduled jobs, mobile folders, credentials, and desktop launch hooks. Use [API v10](DEVELOPMENT.md#plugin-api-v10) for live Bases views and settings, custom formulas, and graph colors and layouts. Use [API v9](DEVELOPMENT.md#plugin-api-v9) for nestable Markdown blocks, block serializers, and trusted CodeMirror extensions on mobile. Use [API v8](DEVELOPMENT.md#plugin-api-v8) for trusted desktop pane and window controls, searchable suggestions, scoped hotkeys, and file-tree contributions. Use [API v7](DEVELOPMENT.md#plugin-api-v7) for settings pages, custom modals, mobile attachment viewers, shared syntax, Bases and graph queries, and durable jobs. Use [API v5](DEVELOPMENT.md#plugin-api-v5) for persistent sandboxed views and automation, or [API v6](DEVELOPMENT.md#plugin-api-v6) for trusted desktop CodeMirror extensions, scripted views, and native file workflows. See the [compatibility matrix](https://docs.lodenotes.com/settings/plugin-compatibility/) and [migration guide for Obsidian plugins](https://docs.lodenotes.com/settings/migrate-obsidian-plugin/).

Use [API v12](DEVELOPMENT.md#plugin-api-v12) for sandboxed editor snapshots and undoable multi-selection transactions. The [source ports](src/examples/ports/README.md) show how to adapt Obsidian editor commands and rename events.

Use [API v13](DEVELOPMENT.md#plugin-api-v13) for dynamic commands and menus, custom settings and dialogs, editor suggestions, and stateful custom views with pane lifecycle events. The [review UI example](src/examples/review-ui.ts) uses the trusted WebView entry point.

Use [API v14](DEVELOPMENT.md#plugin-api-v14) for resolved links, metadata source ranges, detailed vault events, and structured frontmatter transforms on desktop and opted-in mobile.

Use [API v15](DEVELOPMENT.md#plugin-api-v15) for inline Markdown directives, trusted inline serializers, and render hooks with per-embed cleanup on desktop and opted-in mobile.

## Try the starter

1. Copy this folder’s contents (including `.github/` and `AGENTS.md`) into your own folder or repository. If using a standalone GitHub template repo, choose **Use this template**.
2. Install Node.js 22.13 or later and run these from the plugin folder:

   ```sh
   npm ci
   npm run check
   npm test
   ```

   `npm test` builds the `.lode-plugin` file and `catalog-entry.json` into `dist/` before running the tests.
3. In Lode desktop, open a disposable project. Go to **Settings → Community plugins**, turn on community plugins, choose **Install from file**, and pick the `.lode-plugin` from `dist/`. Enable it for the project. Open the command palette and run **Say hello from Lode Greeting** to confirm the example works. Open the plugin's **Settings** to customize the greeting or turn off whitespace cleanup on paste.

## Make it your own

| File | What it does |
| --- | --- |
| [`manifest.json`](manifest.json) | Gives the plugin its ID, name, version, hooks, permissions, and settings. Replace the example identity with your own. |
| [`src/index.ts`](src/index.ts) | Implements the declared hooks. Keep command and panel IDs identical to the manifest. |
| [`sdk/index.d.ts`](sdk/index.d.ts) | The bundled TypeScript reference for Plugin API v1–v15. |
| [`src/examples/data-views.ts`](src/examples/data-views.ts) | A v10 trusted example with a Bases view, formula, and graph hooks. |
| [`sdk/porting.ts`](sdk/porting.ts) and [`src/examples/porting.ts`](src/examples/porting.ts) | Adapters for vault files, workspace panes, metadata, project data, and the v12 editor. The v7 example reads metadata and opens a modal. |
| [`tests/plugin.test.mjs`](tests/plugin.test.mjs) | Tests plugin behavior. Replace the greeting-specific tests with tests for your plugin. |
| [`tests/package.test.mjs`](tests/package.test.mjs) | Checks that the built package, catalog metadata, and declared hooks match. Keep this check. |

Use a **command** for an action from the palette or a note menu, a **panel** for a view with buttons and form fields, or a **paste transform** for Markdown cleanup. See [DEVELOPMENT.md](DEVELOPMENT.md) for editor, project, and storage APIs, permission rules, and examples. After changing the plugin, rerun `npm run check` and `npm test`, then install the rebuilt file and exercise the hook in Lode.

For faster iteration, run `npm run watch` and choose the output file under **Settings → Community plugins → Installed → Watch local package…**. See [Check your work](DEVELOPMENT.md#check-your-work) for the compatibility harness and logs.

## Publish a plugin

After a desktop smoke test, push a `v<version>` tag matching `manifest.json` **in your plugin’s own repository**. The tag workflow publishes the tested `.lode-plugin` and `catalog-entry.json` as GitHub Release assets. To appear in Lode’s community store, [submit that release’s catalog entry](https://github.com/lode-notes/community-plugins#submit-a-plugin). You can also attach the files manually; use your actual `owner/repo` in the catalog entry if you built locally.

Add your own license if you want to grant others rights to your source; Lode doesn’t require plugin source to be public.

## Contributing

Use **Issues → New issue → Plugin change** to propose a change. See the [development guide](DEVELOPMENT.md) for API, permissions, and testing. Before merging or tagging, download the **lode-plugin** artifact from the PR’s Actions run and test it in Lode Desktop.

## Gallery screenshot

Upload or commit one image named `gallery.png`, `gallery.jpg`, `gallery.jpeg`, or `gallery.webp` at the repository root **before tagging the release**. Use a 16:9 screenshot if possible and keep it under 1 MiB. The build adds the optional `image` field to `catalog-entry.json`; Lode fetches the preview from that tag when browsing. There is no need to attach it as a release asset or put it inside the plugin package.

## Plugin settings

Add an optional `settings` array to `manifest.json`. Lode renders it in the plugin’s **Settings** page:

```json
{
  "settings": [
    { "id": "greeting", "type": "text", "label": "Greeting", "default": "Hello!" },
    { "id": "trim-paste", "type": "toggle", "label": "Trim trailing space", "default": true },
    { "id": "style", "type": "select", "label": "Style", "options": ["Short", "Long"], "default": "Short" }
  ]
}
```

Commands, paste transforms, and panels receive a read-only `settings` object keyed by the field IDs. Read `settings.greeting` or `settings['trim-paste']` each time your hook runs. Lode supplies the saved value or the manifest default. Settings are plain local preferences shared by this plugin across projects in the same Lode profile. Removing a plugin removes its saved settings. Older Lode builds that predate plugin settings cannot install packages declaring `settings`.

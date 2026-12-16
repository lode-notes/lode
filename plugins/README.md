# Lode plugin repositories

| Repository | Owns | In Lode |
| --- | --- | --- |
| [`lode-notes/official-plugins`](https://github.com/lode-notes/official-plugins) | Lode-maintained plugin source and the official catalog. See [downloadable official plugins](../docs/site/src/content/docs/settings/plugins.md#downloadable-official-plugins) for release requirements. | **Official plugins → Browse official** |
| [`lode-notes/community-plugins`](https://github.com/lode-notes/community-plugins) | Third-party plugin listings and submissions. Authors publish from their own repositories. | **Community plugins → Browse community** |
| [`lode-notes/lode`](https://github.com/lode-notes/lode) | Editor, sandbox, catalogs' shared browser, [Plugin SDK](../packages/plugin-sdk/README.md), and bundled tools. | **Official plugins → Bundled with Lode** |

See the [Plugin API compatibility matrix](../docs/site/src/content/docs/settings/plugin-compatibility.md) for API versions and mobile support, and the [Obsidian migration guide](../docs/site/src/content/docs/settings/migrate-obsidian-plugin.md) for porting an existing plugin.

For editor and vault port examples, see the [Case Formatter and Title Sync source ports](../templates/github-plugin/src/examples/ports/README.md). Validate them from a Lode checkout with `npm run check:plugin:ports`.

Use the trusted v10 API for live Bases views and settings, custom formulas, and Visual Workspace graph hooks. See the [v10 author guide](../templates/github-plugin/DEVELOPMENT.md#plugin-api-v10).

Use the trusted v11 API for Windows OS jobs, mobile folder access, device secrets, and desktop CLI and system-link hooks. See the [v11 author guide](../templates/github-plugin/DEVELOPMENT.md#plugin-api-v11).

Use the trusted v13 API for dynamic commands and menus, custom settings and dialogs, editor suggestions, and stateful views with pane lifecycle events. See the [v13 author guide](../templates/github-plugin/DEVELOPMENT.md#plugin-api-v13).

Use the sandboxed v14 API for resolved links, metadata positions, file and note cache events, and structured frontmatter edits. These capabilities use the project’s vault grants and work offline on desktop and opted-in mobile. See the [v14 author guide](../templates/github-plugin/DEVELOPMENT.md#plugin-api-v14).

Use v15 for inline directives with Markdown bodies, trusted inline serializers, and render hooks with cleanup in Reading view, Live Preview, exports, and nested note embeds. See the [v15 author guide](../templates/github-plugin/DEVELOPMENT.md#plugin-api-v15).

One official monorepo gives Lode maintainers a single place for publishing and review. Each plugin has its own directory and versioned tag (`<plugin>-v<version>`); releases are independent of the app and of other plugins. Community authors can use the [plugin starter](../templates/github-plugin/README.md) and submit only their listing metadata after cutting a release. Both catalogs use the [static GitHub format](../templates/github-catalog/README.md).

## Moving bundled tools to downloads

Keep the editor and host-side integration APIs in `lode`. API v7 adds portable settings pages, attachment viewers, shared Markdown syntax, Bases and graph contributions, and durable jobs. API v6 adds trusted desktop views, CodeMirror extensions, nested workspace layouts, Markdown hooks, and native file workflows. API v5 provides the sandboxed views and adapters used for portable automation. Use catalog format 2 to list multiple releases. Lode resolves compatible providers across participating catalogs. Migrate a bundled tool when the download preserves its offline workflow and carries over its saved settings. Daily Notes and Clean Paste have built-in editor integration.

Installed packages require explicit project access. Only packages pinned by the official catalog and hosted in its release repository are treated as official. Sideloaded packages still use community opt-in. Safe mode disables all downloaded packages.

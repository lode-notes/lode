# Lode Plugin SDK

`@lode/plugin-sdk` defines manifests, TypeScript interfaces, and porting helpers for Lode plugins. Desktop v15 hosts run v1–v15 packages. Sandboxed packages from v4 and trusted packages from v9 can opt into mobile.

Use `CommunityPluginManifestV15` for namespaced inline directives with Markdown bodies. Use `TrustedPluginContextV15` for inline HTML serializers and render hooks with cleanup for each nested note embed. See the [v15 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v15).

Use `CommunityPluginManifestV14` and `CommunityPluginModuleV14` for link resolution, metadata with source ranges, typed vault and note cache events, and conflict-checked structured frontmatter edits. The porting helpers expose `getFirstLinkpathDest` and `processFrontMatter` for migrated plugins. See the [v14 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v14).

Use `CommunityPluginManifestV13` and `TrustedPluginContextV13` to register context-aware commands and menus, custom settings pages and dialogs, editor suggestions, and custom tab instances with mount, update, and close callbacks. The trusted UI hooks support desktop and mobile opt-in. Desktop adds pane and window mutations through the existing workspace API. See the [v13 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v13) and [review UI example](../../templates/github-plugin/src/examples/review-ui.ts).

Use `CommunityPluginManifestV12` and `CommunityPluginModuleV12` for sandboxed editor snapshots and text and selection transactions in commands and panels. Snapshots require `editor:read` and transactions require `editor:write`. The SDK exposes `portEditor`, `portApp`, `portVault`, `portFile`, and `portData` from the `@lode/plugin-sdk/porting` TypeScript entry point. Bundle that entry with your plugin. The starter vendors the same source. See the [v12 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v12) and [Title Sync and Case Formatter ports](../../templates/github-plugin/src/examples/ports/README.md).

Use `CommunityPluginManifestV11` and `TrustedPluginContextV11` for Windows Task Scheduler jobs, user-selected mobile folders, device credential storage, and desktop CLI and system-link hooks. Each capability has its own grant and is optional in the trusted context. See the [v11 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v11).

Use `CommunityPluginManifestV10` and `TrustedPluginContextV10` for live Bases views and per-view settings, custom Bases functions, and graph node colors and layouts. See the [v10 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v10) and [typed Data Views example](../../templates/github-plugin/src/examples/data-views.ts).

Use `CommunityPluginManifestV9` to contribute nestable Markdown blocks. Use `TrustedPluginContextV9` for block HTML serializers and shared CodeMirror extensions on desktop, Android, and iPhone. See the [v9 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v9).

Use `CommunityPluginManifestV8` and `TrustedPluginContextV8` for pane and window management, searchable suggestion dialogs, scoped hotkeys, and file-tree badges and drop targets. These desktop UI contributions use the `app:trusted` grant. See the [v8 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v8).

New to plugins? Follow the [starter walkthrough](../../templates/github-plugin/README.md) to build and install a working example on desktop.

Use `CommunityPluginManifestV7` and `CommunityPluginModuleV7` for sandboxed settings pages, modal workflows, file-tree commands, attachment viewers, workspace events, shared Markdown syntax, Bases, graph, custom trash restores, and durable jobs. See the [v7 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v7) and [typed porting example](../../templates/github-plugin/src/examples/porting.ts).

Use `TrustedPluginContextV7` for persistent desktop folder mounts. `files.mounts` requests user-selected access and reopens grants for the same project and release. See [saved external folders](../../templates/github-plugin/DEVELOPMENT.md#saved-external-folders-on-desktop).

Use `CommunityPluginManifestV6` and `TrustedPluginContext` for desktop plugins that need app-wide DOM and CSS, scripted views, CodeMirror, nested layouts, widgets, Markdown rendering hooks, or native file workflows. Declare `app:trusted` and export `activate` from `src/webview.ts`. The [v6 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v6) gives a working example and describes the trust grant and cleanup lifecycle.

The [v5 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v5) covers HTML/CSS views, persistent tabs, editor contributions, Markdown post-processing, layout, timers, HTTPS, file lifecycle, attachment transfers, and dependency negotiation. For inherited event, editor, search, and service APIs, see the [v4 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v4). For compatibility, see the [version and platform matrix](../../docs/site/src/content/docs/settings/plugin-compatibility.md) and [Obsidian migration guide](../../docs/site/src/content/docs/settings/migrate-obsidian-plugin.md).

Use the matching `V5`, `V4`, `V3`, or `V1` manifest and module types for older hosts. API v2 uses `CommunityPluginManifest` and `CommunityPluginModule` with `apiVersion: 2`. See the [v3 author guide](../../templates/github-plugin/DEVELOPMENT.md#plugin-api-v3) and [v2 host APIs](../../templates/github-plugin/DEVELOPMENT.md#host-api-and-permissions).

Commands and panels can work with project notes, look up the current workspace, read or replace the active editor selection, keep local project data, and show plain-text notices. Each host call is checked against its permission and the grant for the active project. A v2 command can set `noteMenu: true` to also appear in note context menus. Paste transforms receive Markdown, the clipboard source type, and settings, with no host calls.

Lode builds with AI support accept the optional `ai:ask` permission. `context.ai.open(scope)` opens Lode's own confirmation and results dialog from a command; the plugin receives no note text, credentials, or model output from it. See the [Lode AI source](https://github.com/lode-notes/official-plugins/tree/main/lode-ai) for an example.

`CommunityPluginManifest.settings` can declare `text`, `toggle`, or `select` fields. Lode renders those fields and handles saving and restoring defaults. Commands, paste transforms, and panels receive a read-only settings snapshot for each invocation. Values belong to the individual plugin and app profile, while permissions remain project-specific. See the starter’s [settings examples](../../templates/github-plugin#plugin-settings).

## Custom panels

Declare up to 16 panels in `manifest.json` and match their IDs under `panels` in the bundle’s default export. Once enabled, a panel can open from the command palette. Side docks and toolbar entries require v3 or later. Omit `dock` to open a dialog, or use `"dock": "tab"` on v4 to open a workspace tab. In v4, commands or panel handlers can also open declared views with `workspace.openView(id)` or force a modal with `workspace.openDialog(id)`.

In v5, declare `html: true` and request `views:html` to return `document: { html, css }` alongside the usual blocks. To restore tab state and include the tab in saved workspaces, declare `persistent: true` and request `storage:project`.

To build a panel-only flashcard plugin from the starter, remove `commands`, `pasteTransform`, and the sample `settings` from `manifest.json`. Keep `"permissions": []` and add the following panel declaration.

```json
{
  "panels": [{ "id": "review", "title": "Review flashcards" }]
}
```

In the starter’s `src/index.ts`, export the panel handler.

```ts
import type { CommunityPluginModule } from '../sdk/index';

const cards = [
  { question: 'What does `#` start in Markdown?', answer: 'A level-one heading.' },
  { question: 'What does `[[Note]]` do in Lode?', answer: 'Links to a note named Note.' },
];

export default {
  panels: {
    review({ action, state }) {
      const index = Number(state ?? 0);
      const current = action === 'next' ? (index + 1) % cards.length : index;
      const card = cards[current];
      const revealed = action === 'reveal';
      return {
        state: String(current),
        blocks: [
          { type: 'heading', text: `Card ${current + 1} of ${cards.length}` },
          { type: 'text', text: card.question },
          ...(revealed ? [{ type: 'text' as const, text: card.answer }] : []),
          revealed
            ? { type: 'button', label: 'Next card', action: 'next' }
            : { type: 'button', label: 'Reveal answer', action: 'reveal' },
        ],
      };
    },
  },
} satisfies CommunityPluginModule;
```

Lode renders headings, plain text, lists, buttons, and form inputs using its own controls. Each button calls the handler again with its `action`, the previous view’s optional `state`, and a `values` snapshot of its form fields. The opening call receives `null` for `action` and `state`, and empty `values`. Each invocation starts in a fresh sandbox, and closing the panel discards its state. Use `storage` to remember values after closing. API v1 panels support headings, text, and buttons, and do not receive `values`.

Use lowercase slugs of up to 48 characters for panel IDs, button actions, and unique field IDs. Panel titles and labels can have up to 100 characters, and headings up to 160. A view supports up to 64 blocks, 32 KiB of UTF-8 per text block, 16 KiB of UTF-8 for state, and 256 KiB for the serialized view. Each invocation has a five-second budget and up to 64 host requests. See the [panel form example](../../templates/github-plugin/DEVELOPMENT.md#build-a-panel-form).

Use the [GitHub plugin starter](../../templates/github-plugin) to build, test, and release a `.lode-plugin` file. The starter vendors these declarations, so a public npm package is not needed. This package contains types and can also be packed with `npm pack --workspace @lode/plugin-sdk` from the repository root.

# Lode Plugin SDK

`@lode/plugin-sdk` defines manifests, TypeScript interfaces, and porting helpers for Lode plugins. Lode runs plugins on API v15. Sandboxed and trusted packages can opt into Android and iPhone.

Use `apiVersion: 15` and `CommunityPluginManifestV15` for the manifest, `CommunityPluginModuleV15` for the sandboxed default export, and `TrustedPluginContextV15` for a trusted `activate` entry point. Trusted hooks require `app:trusted`. The [starter walkthrough](../../templates/github-plugin/README.md) shows how to build and install a working package.

The [development guide](../../templates/github-plugin/DEVELOPMENT.md) covers current features, including [editor transactions](../../templates/github-plugin/DEVELOPMENT.md#editor-transactions), [trusted UI hooks](../../templates/github-plugin/DEVELOPMENT.md#dynamic-commands-menus-dialogs-suggestions-and-tabs), [vault and metadata](../../templates/github-plugin/DEVELOPMENT.md#link-resolution-vault-events-and-frontmatter), and [Markdown extensions](../../templates/github-plugin/DEVELOPMENT.md#inline-markdown-serializers-and-render-hooks). Bundle the `@lode/plugin-sdk/porting` TypeScript entry point to use the adapters. The starter includes a local copy.

Trusted attachment editors can check for the optional `projectFiles.replace` method. Pass the original `stat` result and the edited `Blob` for a version-checked save. With older API v15 hosts, use `importFile` to save a separate copy. See the [compatibility matrix](../../docs/site/src/content/docs/settings/plugin-compatibility.md).

Trusted plugins can feature-detect `workspace.registerAttachmentSearch` on API v15 hosts after Lode v1.6.1. With `attachments:read`, register a text extractor and a view for Project Search hits. Normal attachment opens continue to use the existing viewer for that file type.

Commands and panels can work with project notes, look up the current workspace, read or replace the active editor selection, keep local project data, and show plain-text notices. Each host call is checked against its permission and the grant for the active project. A command can set `noteMenu: true` to also appear in note context menus. Paste transforms receive Markdown, the clipboard source type, and settings, with no host calls.

Lode builds with AI support accept the optional `ai:ask` permission. `context.ai.open(scope)` opens Lode's own confirmation and results dialog from a command; the plugin receives no note text, credentials, or model output from it. See the [Lode AI source](https://github.com/lode-notes/official-plugins/tree/main/lode-ai) for an example.

`CommunityPluginManifest.settings` can declare `text`, `toggle`, or `select` fields. Lode renders those fields and handles saving and restoring defaults. Commands, paste transforms, and panels receive a read-only settings snapshot for each invocation. Values belong to the individual plugin and app profile, while permissions remain project-specific. See the starter’s [settings examples](../../templates/github-plugin#plugin-settings).

To pack the SDK locally, run `npm pack --workspace @lode/plugin-sdk` from the Lode checkout. The archive includes the TypeScript declarations and porting entry point. The starter can use its local SDK copy.

## Custom panels

Declare up to 16 panels in `manifest.json` and match their IDs under `panels` in the bundle’s default export. Once enabled, a panel can open from the command palette. Omit `dock` to open a dialog, use `left` or `right` for a side dock, or use `tab` to open a workspace tab. Commands or panel handlers can also open declared views with `workspace.openView(id)` or force a modal with `workspace.openDialog(id)`.

Declare `html: true` and request `views:html` to return `document: { html, css }` alongside the usual blocks. To restore tab state and include the tab in saved workspaces, declare `persistent: true` and request `storage:project`.

To build a panel-only flashcard plugin from the starter, remove `commands`, `pasteTransform`, and the sample `settings` from `manifest.json`. Keep `"permissions": []` and add the following panel declaration.

```json
{
  "panels": [{ "id": "review", "title": "Review flashcards" }]
}
```

In the starter’s `src/index.ts`, export the panel handler.

```ts
import type { CommunityPluginModuleV15 } from '../sdk/index';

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
} satisfies CommunityPluginModuleV15;
```

Lode renders headings, plain text, lists, buttons, and form inputs using its own controls. Each button calls the handler again with its `action`, the previous view’s optional `state`, and a `values` snapshot of its form fields. The opening call receives `null` for `action` and `state`, and empty `values`. Each invocation starts in a fresh sandbox, and closing the panel discards its state. Use `storage` to remember values after closing.

Use lowercase slugs of up to 48 characters for panel IDs, button actions, and unique field IDs. Panel titles and labels can have up to 100 characters, and headings up to 160. A view supports up to 64 blocks, 32 KiB of UTF-8 per text block, 16 KiB of UTF-8 for state, and 256 KiB for the serialized view. Each invocation has a five-second budget and up to 64 host requests. See the [panel form example](../../templates/github-plugin/DEVELOPMENT.md#build-a-panel-form).

Use the [GitHub plugin starter](../../templates/github-plugin) to build, test, and release a `.lode-plugin` file. The starter vendors these declarations, so a public npm package is not needed. This package contains types and can also be packed with `npm pack --workspace @lode/plugin-sdk` from the repository root.

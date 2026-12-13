# Lode Plugin SDK

`@lode/plugin-sdk` 0.1.0 defines the manifest and TypeScript interfaces for Lode commands, note operations, paste transforms, and custom panels. The current manifest API version is `1`.

New to plugins? Follow the [starter walkthrough](../../templates/github-plugin/README.md) to build and install a working example on desktop. It includes a [prompt for coding assistants](../../templates/github-plugin/README.md#use-an-ai-coding-assistant).

Community bundles default-export a `CommunityPluginModule` and supply a `CommunityPluginManifest`. Commands receive a capability-checked `CommunityCommandContext` with note operations and plain-text notices. Note paths are relative to the open project and use forward slashes. Paste transforms receive Markdown and the clipboard source type. They run without note access.

Lode builds with AI support accept the optional `ai:ask` permission. `context.ai.open(scope)` opens Lode's own confirmation and results dialog; the plugin receives no note text, credentials, or model output from it. An AI command can declare `noteMenu: true` to appear in note context menus. The [Lode AI package](https://github.com/lode-notes/official-plugins/tree/main/lode-ai) is a complete on-demand example.

`CommunityPluginManifest.settings` can declare `text`, `toggle`, or `select` fields. Lode renders those fields and handles saving and restoring defaults. Commands, paste transforms, and panels receive a read-only settings snapshot for each invocation. Values belong to the individual plugin and app profile, while permissions remain project-specific. See the starter’s [settings examples](../../templates/github-plugin#plugin-settings).

## Custom panels

Declare up to 16 panels in `manifest.json` and match their IDs under `panels` in the bundle’s default export. Once the plugin is enabled for the project, its panel titles appear in the command palette and open a dialog inside Lode. Older Lode releases that predate panels cannot install packages declaring `panels`.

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

Lode renders headings, plain text, and buttons using its own controls. Each button replaces the view by calling the handler again with its `action` and the previous view’s optional `state`. The opening call receives `null` for both. Each invocation starts in a fresh sandbox, and closing the panel discards its state. Panels can use `notes` with the same per-project `vault:read` and `vault:write` permissions as commands.

Use lowercase slugs of up to 48 characters for panel IDs and button actions. Panel titles and button labels can have up to 100 characters, and headings up to 160. A view supports up to 64 blocks, 32 KiB of UTF-8 per text block, 16 KiB of UTF-8 for state, and 256 KiB for the serialized view. Each invocation has a five-second budget and up to 64 host requests.

Use the [GitHub plugin starter](../../templates/github-plugin) to build, test, and release a `.lode-plugin` file. The starter vendors these declarations, so a public npm package is not needed. This package contains types and can also be packed with `npm pack --workspace @lode/plugin-sdk` from the repository root.

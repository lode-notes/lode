# Plugin development

Start with the [README](README.md) to build and install the starter. Use [`sdk/index.d.ts`](sdk/index.d.ts) as the API reference while editing [`manifest.json`](manifest.json) and [`src/index.ts`](src/index.ts). Plugin hooks run in Lode’s sandbox, not in Node.js or the app’s web page. There is no direct filesystem, network, browser DOM, editor, or Tauri API.

## Match the manifest to your code

Replace `example.greeting` with a stable, lowercase `publisher.plugin-name` ID (segments up to 48 characters, total up to 96; `lode.` is reserved). Use a `major.minor.patch` version, `apiVersion: 1`, a name, author, and short description. In your module’s default export:

| Hook | In `manifest.json` | In `src/index.ts` |
| --- | --- | --- |
| Command | `"commands": [{ "id": "hello", "title": "Say hello" }]` | A `hello` handler in `commands`, keyed by the same lowercase slug. Commands can show notices or work with notes. |
| Panel | `"panels": [{ "id": "review", "title": "Review notes" }]` | A `review` handler in `panels` that returns a `PluginPanelView` with headings, text, and buttons. |
| Paste transform | `"pasteTransform": true` | A `paste` handler that receives `{ markdown, source, settings }` and returns Markdown. |

Remove declarations and handlers you don’t use. A paste-only plugin can omit `commands` and `panels` and use `"permissions": []`. Return the input Markdown unchanged for paste cases you don’t handle, and don’t retain pasted text.

Panel titles appear in the command palette. You can declare up to 16 panels. A panel opens with `action` and `state` set to `null`. Clicking a button calls the handler again with its `action` and the optional state string from the previous view (up to 16 KiB of UTF-8). See the [working panel example in the SDK guide](https://github.com/lode-notes/lode/tree/main/packages/plugin-sdk#custom-panels).

## Request the permissions you need

| In your hook | Manifest permission |
| --- | --- |
| `notice(text)` in a command (plain text, up to 300 UTF-8 bytes) | None |
| `notes.list()`, `notes.read(path)`, `notes.open(path)` | `vault:read` |
| `notes.create(path, markdown)` (never overwrites an existing note) | `vault:write` |
| `ai.open(scope)` in a command, in builds with AI support | `ai:ask`; opens Lode’s own dialog without returning note text, credentials, or model output to the plugin |

Note access is limited to the project that enabled the plugin. Use project-relative `.md` paths with `/`; absolute paths, hidden files, links, and trash paths aren’t supported. `await` host calls and handle expected rejections. Paste transforms have no note access even if the same plugin has commands with note permissions.

Every invocation starts fresh. Don’t keep a context between calls. Stay well below 150 ms for paste or 5 s for commands and panels. Paste input/output and note text are limited to 256 KiB, and commands and panels may make up to 64 host requests per invocation.

## Add settings if users need them

Declare up to 16 fields in the optional `settings` array. Use a stable, unique lowercase slug ID (max 48 characters), a `label` (max 80), and an optional `description` (max 240). Choose `text` with a single-line default up to 256 UTF-16 code units, `toggle` with a boolean default, or `select` with up to 16 distinct nonempty options (max 80 characters each) and a default that matches an option. See the [settings examples](README.md#plugin-settings).

Lode renders the settings screen and stores the values in the app profile. Commands, panels, and paste transforms get a read-only snapshot keyed by ID. Keep IDs and options stable so saved preferences carry over.

## Check your work

Update `tests/plugin.test.mjs` for your behavior and keep `tests/package.test.mjs` to verify the bundle, catalog entry, checksum, and exports. Run `npm run check` and `npm test`. Install the rebuilt `dist/*.lode-plugin` in a disposable desktop project and exercise the relevant hook. Where it applies, try denying permissions, changing settings, or pasting Markdown with formatting. In your PR, list the tests you ran and give desktop verification steps for anything you couldn’t test.

For release steps and an optional gallery screenshot, see the [starter README](README.md#publish-a-plugin). Submit the catalog entry from the release with its SHA-256 intact.

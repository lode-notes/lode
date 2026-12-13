# Lode Plugin Starter

Build a command, custom panel, or paste transform for Lode on desktop. The starter adds a greeting to the command palette and trims trailing whitespace on smart paste while preserving Markdown's two-space hard line breaks.

## Try the starter

1. Copy this folder’s contents (including `.github/` and `AGENTS.md`) into your own folder or repository. If using a standalone GitHub template repo, choose **Use this template**.
2. Install Node.js 22.13 or later and run these from the plugin folder:

   ```sh
   npm ci
   npm run check
   npm test
   ```

   `npm test` builds the `.lode-plugin` file and `catalog-entry.json` into `dist/` before running the tests.
3. In Lode desktop, open a disposable project. Go to **Settings → Community plugins**, turn on community plugins, choose **Install from file**, and pick the `.lode-plugin` from `dist/`. Enable it for the project. Open the command palette and run **Say hello from Lode Greeting** to confirm the example works.

## Make it your own

| File | What it does |
| --- | --- |
| [`manifest.json`](manifest.json) | Gives the plugin its ID, name, version, hooks, permissions, and settings. Replace the example identity with your own. |
| [`src/index.ts`](src/index.ts) | Implements the declared hooks. Keep command and panel IDs identical to the manifest. |
| [`sdk/index.d.ts`](sdk/index.d.ts) | Lists what Lode lets your plugin do. This bundled Plugin API v1 reference is all you need. |
| [`tests/plugin.test.mjs`](tests/plugin.test.mjs) | Tests plugin behavior. Replace the greeting-specific tests with tests for your plugin. |
| [`tests/package.test.mjs`](tests/package.test.mjs) | Checks that the built package, catalog metadata, and declared hooks match. Keep this check. |

Use a **command** for a single action, a **panel** for a view with buttons, or a **paste transform** for Markdown cleanup. See [DEVELOPMENT.md](DEVELOPMENT.md) for permissions, limits, and links to examples. After changing the plugin, rerun `npm run check` and `npm test`, then install the rebuilt file and exercise the hook in Lode.

## Use an AI coding assistant

Open your copy of the starter as the assistant’s workspace and give it a specific example of what should happen. For example:

```text
Turn this starter into a Lode plugin called Meeting Note. From the command
palette, create Meeting Template.md with headings for Agenda and Actions.
If the note already exists, show a message and leave it unchanged.

Read AGENTS.md, DEVELOPMENT.md, and sdk/index.d.ts first. Use only the Lode
Plugin API v1 methods defined in the SDK. Ask for only the permissions the
command needs. Update the manifest, implementation, and behavior tests.
Run npm run check and npm test. Tell me which file to install in Lode and how
to check creation and the existing-note case in a test project.
```

For your own request, swap in the feature you want, an example input and result, and what should happen if the input is missing or the action can’t complete.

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

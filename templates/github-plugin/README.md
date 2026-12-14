# Lode Plugin Starter

Use this template to build a command, custom panel, or paste transform for Lode. The example shows a notice from the command palette and trims trailing whitespace on smart paste while preserving Markdown's two-space hard line breaks.

## Try the starter

1. Copy this folder's contents (including `.github/`) to the root of your own repository. If you're using a standalone GitHub template, choose **Use this template**.
2. With Node.js 22.13+, run `npm ci`, `npm run check`, and `npm test`. `npm test` builds the package into `dist/` before testing.
3. In Lode desktop, open a test project. Go to **Settings → Community plugins**, turn on community plugins, choose **Install from file**, and pick the `.lode-plugin` from `dist/`. Use the toggle to enable it for the project. Open its **Settings** to customize the greeting shown by **Say hello from Lode Greeting** or turn off whitespace cleanup on paste.

## Make it your own

Change the ID, name, author, and version in `manifest.json`. Edit `src/index.ts` to implement your hook and replace the example behavior tests in `tests/plugin.test.mjs`. Keep `tests/package.test.mjs`, which checks the built package, catalog metadata and checksum, and manifest-declared hooks. [`sdk/index.d.ts`](sdk/index.d.ts) contains the Plugin API v1 types; you don't need a separate SDK package.

To build a panel, declare its `id` and `title` in `manifest.json` under `panels` and export a handler for that ID under `panels` in `src/index.ts`. Return a `PluginPanelView` with heading, text, and button blocks. The handler receives the clicked button’s `action` and optional state from the previous view. Enable the plugin for a project and open the panel by title from the command palette. See [the SDK types](sdk/index.d.ts).

Run `npm run check` and `npm test` again, then install the rebuilt package in the test project and try your hook.

## Publish a plugin

After review and a desktop smoke test, push a `v<version>` tag matching the version in `manifest.json`. The tag workflow publishes the files from that run's successful test job as GitHub Release assets. To list the plugin, [submit the release's catalog entry](https://github.com/lode-notes/community-plugins#submit-a-plugin). You can also attach the files manually; set the catalog entry's `repository` to your real `owner/repo` if you built locally.

Add your own license if you want to grant others rights to your source; Lode doesn't require plugin source to be public.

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

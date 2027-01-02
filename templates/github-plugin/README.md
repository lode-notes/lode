# Lode Plugin Starter

Build a plugin for Lode. The starter adds a greeting to the command palette and trims trailing whitespace on smart paste while preserving Markdown's two-space hard line breaks.

The sample targets Plugin API v15. Start with the [development guide](DEVELOPMENT.md) and the [compatibility matrix](https://docs.lodenotes.com/settings/plugin-compatibility/). For Obsidian plugins, use the [migration guide](https://docs.lodenotes.com/settings/migrate-obsidian-plugin/) and the [source ports](src/examples/ports/README.md) for working editor commands and rename events.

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

Use `apiVersion: 15` in `manifest.json` and type the default export with `CommunityPluginModuleV15`. The [development guide](DEVELOPMENT.md) covers available hooks and grants.

| File | What it does |
| --- | --- |
| [`manifest.json`](manifest.json) | Gives the plugin its ID, name, version, hooks, permissions, and settings. Replace the example identity with your own. |
| [`src/index.ts`](src/index.ts) | Implements the declared hooks. Keep command and panel IDs identical to the manifest. |
| [`sdk/index.d.ts`](sdk/index.d.ts) | The bundled TypeScript reference for the v15 manifest and hooks. |
| [`src/examples/data-views.ts`](src/examples/data-views.ts) | A trusted example with a Bases view, formula, and graph hooks. |
| [`sdk/porting.ts`](sdk/porting.ts) and [`src/examples/porting.ts`](src/examples/porting.ts) | Adapters for vault files, workspace panes, metadata, project data, and editor transactions. The example reads metadata and opens a modal. |
| [`tests/plugin.test.mjs`](tests/plugin.test.mjs) | Tests plugin behavior. Replace the greeting-specific tests with tests for your plugin. |
| [`tests/package.test.mjs`](tests/package.test.mjs) | Checks that the built package, catalog metadata, and declared hooks match. Keep this check. |

After changing a hook, run `npm run check` and `npm test`. Install the rebuilt package and run the hook in Lode with the declared grants.

For faster iteration, run `npm run watch` and choose the output file under **Settings → Community plugins → Installed → Watch local package…**. See [Check your work](DEVELOPMENT.md#check-your-work) for the compatibility harness and logs.

## Publish a plugin

Set the first ready version in `manifest.json` and smoke-test the package. Every update gets a higher version and keeps the same plugin ID and publishing repository.

- **Automatic releases.** In your plugin repository, open **Settings → Secrets and variables → Actions → Variables** and set `LODE_AUTO_RELEASE` to `true`. Merge the release-ready manifest version to `main`. The workflow tests the package, creates its `v<version>` tag, and publishes the `.lode-plugin` and `catalog-entry.json` as GitHub Release assets. Use **Actions → Lode plugin → Run workflow** on `main` if you enable the variable after the version is already there.
- **Release by tag.** Push a `v<version>` tag matching `manifest.json` to your plugin’s repository. The same tests and asset publication run. Authors using an older starter workflow can keep using tags or copy the updated workflow to enable automatic releases from `main`.

[Submit the published catalog entry](https://github.com/lode-notes/community-plugins#submit-a-plugin) for your first listing and each update. Catalog maintainers review listings before they appear in Lode. You can also attach the two assets manually. If you built locally, use your actual `owner/repo` in the entry.

For [in-place updates](https://github.com/lode-notes/community-plugins#deliver-in-place-updates), keep the same manifest ID and publisher repository, increment the manifest version, and replace the listing with the new release’s `catalog-entry.json` in your catalog PR. After merge, Lode offers the new version to catalog installs. No updater code is needed in your plugin.

Add your own license if you want to grant others rights to your source; Lode doesn’t require plugin source to be public.

## Contributing

Use **Issues → New issue → Plugin change** to propose a change. See the [development guide](DEVELOPMENT.md) for API, permissions, and testing. Before merging or tagging, download the **lode-plugin** artifact from the PR’s Actions run and test it in Lode Desktop.

## Gallery screenshot

Commit one image named `gallery.png`, `gallery.jpg`, `gallery.jpeg`, or `gallery.webp` at the repository root before merging the release version or pushing its tag. Use a 16:9 screenshot if possible and keep it under 1 MiB. The build adds the optional `image` field to `catalog-entry.json`. Lode fetches the preview from the tagged source when browsing.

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

Each command, paste transform, and panel receives a read-only `settings` snapshot keyed by field ID. The snapshot uses the saved value or manifest default. Settings are shared across projects in the same app profile and removed when you uninstall the plugin.

### Localize your plugin interface

The starter includes a **Plugin language** setting because API v15 does not pass Lode's selected interface language into plugin hooks. Wrap all plugin-authored UI text with the plugin-local `t(...)`, including labels, menus, tooltips, placeholders, accessibility labels, notices, errors, and empty states. Use complete English literals and named placeholders for dynamic values, such as `t('Open {note}', { note })`:

```ts
import { translator } from './i18n';
// Inside a hook:
const t = translator(settings?.language);
await notice(t('Reading list'));
```

Add translations to `src/locales/<locale>.json` inside your plugin, one JSON file per language. Each plugin must ship its own dictionaries, even if several plugins share a repository. Lode's main app dictionaries are separate and don't supply plugin UI translations. For example, add this entry to [`src/locales/es.json`](src/locales/es.json):

```json
{ "Reading list": "Lista de lectura" }
```

For a new language, import the JSON and register its code in [`src/i18n.ts`](src/i18n.ts), then add the code to the `language` options in `manifest.json`. The build bundles the dictionaries into your `.lode-plugin`. Missing translations fall back to English. Never translate user input. Try **Say hello from Lode Greeting** with a blank custom greeting in English and Spanish, then enter your own text and verify it stays unchanged.

Keep a default dictionary for missing translations. For HTML panels or trusted views, set the content’s `lang` and `dir` when you render it and test Arabic with mixed-direction filenames. Keep action IDs, setting keys, and stored option values stable. Lode displays the single name, description, and declared titles in a community package’s manifest as published. The language selector controls the text your plugin renders.

If you use Google Cloud Translation, run it during development on fixed interface strings and ship the reviewed dictionaries in the package. Keep the API key in your build environment and project content on the user’s device.

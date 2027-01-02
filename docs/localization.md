# Interface localization

Write the English copy where it is used, for example `t('Open project')`. For dynamic values use a named placeholder, as in `t('Open {project}', { project })`. Use readable literal strings so extraction can find them. Keep command IDs, filenames, and note contents outside translation calls. Missing messages display in English. The app includes its locale catalogs for offline use.

The main app uses `src/lib/locales/<locale>.json`. Every separately packaged plugin uses its own `src/locales/<locale>.json` within its package directory, even when several plugins share a repository. Add new UI messages to the dictionaries owned by the code that renders them. Plugin-rendered copy uses the plugin's `t(...)`; official manifest labels rendered by Lode use the main app's `t(...)`. Keep `manifest.json` as plain JSON. See the [plugin starter localization guide](../templates/github-plugin/README.md#localize-your-plugin-interface).

The native terminal confirmation uses `t("English text")` in [`terminal.rs`](../src-tauri/src/terminal.rs). Its messages are extracted into the same catalogs and bundled at build time so the native dialog controls the wording. Translate native command and worker errors shown in the interface where they enter the UI.

## Manual translations

1. From the repository root, run `node scripts/update-translations.mjs --missing es` to print a JSON draft of the missing Spanish entries. Replace `es` with the locale filename without `.json`. Use `--messages` to print the full list of English strings. Both exports work locally without credentials.
2. Copy the English text you want to translate into Google Translate or another translator. Use small batches and review labels in the app when the meaning is ambiguous. Keep the English keys exact and preserve named placeholders such as `{project}` in the translated values.
3. Add the finished key-value pairs to the existing catalog in `src/lib/locales/`. The [Arabic catalog](../src/lib/locales/ar.json) shows the format. Keep unfinished entries out of the catalog so they continue to display in English.
4. Run `npm run i18n:check` to validate saved entries and see how many strings remain.

## Automated translations

On changes to `main`, the [translation workflow](../.github/workflows/interface-translations.yml) updates one catalog pull request. Set the GitHub Actions repository secret `GOOGLE_CLOUD_TRANSLATE_API_KEY` to a Google Cloud API key restricted to Cloud Translation and enable GitHub Actions to create pull requests in the repository settings. The workflow sends only marked English copy missing from the catalogs or from the current translation pull request.

Translations are keyed by the exact English source text. The updater keeps translations for unused strings so restoring copy does not require a new request. Keep generated catalogs in version control so future runs can reuse them. The workflow stops before calling the API if GitHub cannot confirm whether its cache branch exists.

`npm run i18n:check` works without credentials. It validates saved translations and reports missing entries. `npm run i18n:update` uses the same API key from the environment. Review provider output in the catalog diff before merging. The updater retries a rejected translation with its placeholders protected. If validation still fails, the string displays in English and the updater reports it for review.

To add a language, add its JSON catalog under `src/lib/locales/` and register its native name, catalog, and direction in [the locale list](../src/lib/i18n.svelte.ts). Interface language and note text direction are independent.

New catalogs can start as `{}` and be filled manually or through the translation workflow. A language becomes selectable in General settings and at first launch when its catalog contains translations. With the System language setting, Lode follows the browser or OS language order and uses the script of Chinese locale tags to choose Simplified or Traditional Chinese.

On Windows, the setup language also sets the initial app language for a fresh profile. When adding an installer language, list it in [the installer config](../src-tauri/tauri.conf.json) and map its NSIS language ID in [the first-launch command](../src-tauri/src/lib.rs). The [installer hooks](../src-tauri/windows/installer-hooks.nsh) load Lode's Bengali language files because NSIS does not ship them. Some setup messages use English where NSIS or Tauri has no translation.

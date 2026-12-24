# Interface localization

Write the English copy where it is used, for example `t('Open project')`. For dynamic values use a named placeholder, as in `t('Open {project}', { project })`. Use readable literal strings so extraction can find them. Keep command IDs, filenames, and note contents outside translation calls. Missing messages display in English. The app includes its locale catalogs for offline use.

On changes to `main`, the [translation workflow](../.github/workflows/interface-translations.yml) updates one catalog pull request. Set the GitHub Actions repository secret `GOOGLE_CLOUD_TRANSLATE_API_KEY` to a Google Cloud API key restricted to Cloud Translation and enable GitHub Actions to create pull requests in the repository settings. The workflow sends only marked English copy missing from the catalogs or from the current translation pull request.

Translations are keyed by the exact English source text. The updater keeps translations for unused strings so restoring copy does not require a new request. Keep generated catalogs in version control so future runs can reuse them. The workflow stops before calling the API if GitHub cannot confirm whether its cache branch exists.

`npm run i18n:check` works without credentials. It validates saved translations and reports missing entries. `npm run i18n:update` uses the same API key from the environment. Review provider output in the catalog diff before merging. The updater retries a rejected translation with its placeholders protected. If validation still fails, the string displays in English and the updater reports it for review.

To add a language, add its JSON catalog under `src/lib/locales/` and register its native name, catalog, and direction in [the locale list](../src/lib/i18n.svelte.ts). Interface language and note text direction are independent.

New catalogs start as `{}`. Once the configuration lands on `main`, the translation workflow fills the catalogs in its usual pull request. A language becomes selectable in General settings and at first launch when its catalog contains translations. With the System language setting, Lode follows the browser or OS language order and uses the script of Chinese locale tags to choose Simplified or Traditional Chinese.

On Windows, the setup language also sets the initial app language for a fresh profile. When adding a language supported by NSIS, list it in [the installer config](../src-tauri/tauri.conf.json) and map its NSIS language ID in [the first-launch command](../src-tauri/src/lib.rs). Bengali is available in General settings and in the portable first-launch picker. Some Tauri-specific setup messages fall back to English when Tauri has no translation for an NSIS language.

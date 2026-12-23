# Interface localization

Write the English copy where it is used, for example `t('Open project')`. For dynamic values use a named placeholder, as in `t('Open {project}', { project })`. Use readable literal strings so extraction can find them. Keep command IDs, filenames, and note contents outside translation calls. Missing messages display in English. The app includes its locale catalogs for offline use.

On changes to `main`, the [translation workflow](../.github/workflows/interface-translations.yml) updates one catalog pull request. Set the GitHub Actions repository secret `GOOGLE_CLOUD_TRANSLATE_API_KEY` to a Google Cloud API key restricted to Cloud Translation and enable GitHub Actions to create pull requests in the repository settings. The workflow sends only marked English copy missing from the catalogs or from the current translation pull request.

`npm run i18n:check` works without credentials. It validates saved translations and reports missing entries. `npm run i18n:update` uses the same API key from the environment. Review provider output in the catalog diff before merging. If a translation changes a named placeholder, the updater leaves that string in English and reports it for review.

To add a language, add its JSON catalog under `src/lib/locales/` and register its native name, catalog, and direction in [the locale list](../src/lib/i18n.svelte.ts). Interface language and note text direction are independent.

# Standalone Lode plugins

Publish each standalone plugin from its own repository as a `.lode-plugin` package. Lode’s editor and core workflows work without these repositories or any installed community plugins.

| Plugin | Source | Publish from |
| --- | --- | --- |
| Lode AI | [Standalone source](lode-ai/README.md) | A dedicated `lode-ai` repository |

Use the [plugin starter](../templates/github-plugin/README.md) to create a new plugin repository. For source staged here, copy the plugin directory’s contents, including `.github/` and its license, into the root of the dedicated repository. Run its documented checks, then tag the release there. Once published, link to that repository here and make subsequent plugin changes in its own checkout.

The [Plugin SDK](../packages/plugin-sdk/README.md) and the [catalog starter](../templates/github-catalog/README.md) are maintained in the Lode repo. App-bundled features and the frontend plugin host live in [`src/plugins/`](../src/plugins/).

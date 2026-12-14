# Standalone Lode plugins

Publish each standalone plugin from its own repository as a `.lode-plugin` package. Lode’s editor and core workflows work without these repositories or any installed community plugins.

| Plugin | Source | Publish from |
| --- | --- | --- |
| Lode AI (source available) | [Lode AI](https://github.com/lode-notes/official-plugins/tree/main/lode-ai) | [Official plugins](https://github.com/lode-notes/official-plugins) |

The official and [community](https://github.com/lode-notes/community-plugins) catalogs are both empty. Use the [plugin starter](../templates/github-plugin/README.md) to build a plugin in your own repository and submit a listing to the community catalog.

The [Plugin SDK](../packages/plugin-sdk/README.md) and the [catalog starter](../templates/github-catalog/README.md) are maintained in the Lode repo. App-bundled features and the frontend plugin host live in [`src/plugins/`](../src/plugins/).

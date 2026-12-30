# Lode plugin repositories

| Repository | Owns | In Lode |
| --- | --- | --- |
| [`lode-notes/official-plugins`](https://github.com/lode-notes/official-plugins) | Lode-maintained plugin source and the official catalog. See [downloadable official plugins](../docs/site/src/content/docs/settings/plugins.md#downloadable-official-plugins) for release requirements. | **Official plugins → Browse** |
| [`lode-notes/community-plugins`](https://github.com/lode-notes/community-plugins) | Third-party plugin listings and submissions. Authors publish from their own repositories. | **Community plugins → Browse** |
| [`lode-notes/lode`](https://github.com/lode-notes/lode) | Editor, sandbox, catalogs' shared browser, [Plugin SDK](../packages/plugin-sdk/README.md), and bundled tools. | **Official plugins → Installed** |

See the [Plugin API compatibility matrix](../docs/site/src/content/docs/settings/plugin-compatibility.md) for API versions and mobile support, and the [Obsidian migration guide](../docs/site/src/content/docs/settings/migrate-obsidian-plugin.md) for porting an existing plugin.

For editor and vault port examples, see the [Case Formatter and Title Sync source ports](../templates/github-plugin/src/examples/ports/README.md). Validate them from a Lode checkout with `npm run check:plugin:ports`.

Use the [API v15 development guide](../templates/github-plugin/DEVELOPMENT.md) for capability requirements and examples.

The official repository publishes each new manifest version merged to `main` and updates `catalog-v1.6.json` after verifying the release assets. Lode 1.6.0 and later use that catalog; `catalog.json` preserves the listings for older builds. Each plugin has its own directory and versioned tag (`<plugin>-v<version>`). See the [official release guide](https://github.com/lode-notes/official-plugins#release-a-plugin).

Community authors can [enable automatic publishing in the plugin starter](../templates/github-plugin/README.md#publish-a-plugin) and [submit the published entry for catalog review](https://github.com/lode-notes/community-plugins#submit-a-plugin). Both catalogs use the [static GitHub format](../templates/github-catalog/README.md).

The [plugin updates guide](../docs/site/src/content/docs/start/plugin-updates.md#plugin-changes-in-development) tracks source packages ahead of the published official catalog. The [SDK](../packages/plugin-sdk/README.md) describes host capabilities such as attachment search providers.

## Moving bundled tools to downloads

Keep editor and host APIs in Lode. Move a bundled tool to a download only if the package preserves offline use and carries over its saved settings. Daily Notes and Clean Paste have editor integration.

Catalog installs resolve providers across participating sources. Official status requires an official catalog entry and package from its release repository. Sideloaded packages use community opt-in. Per-project access and safe mode apply to downloaded packages.

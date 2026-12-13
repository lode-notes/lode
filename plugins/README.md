# Lode plugin repositories

| Repository | Owns | In Lode |
| --- | --- | --- |
| [`lode-notes/official-plugins`](https://github.com/lode-notes/official-plugins) | Source, tests, release assets, and catalog for plugins maintained and published by Lode. Start with Lode AI. | **Official plugins → Browse official** |
| [`lode-notes/community-plugins`](https://github.com/lode-notes/community-plugins) | Public index of third-party packages, reports, and submission PRs. Each author keeps their source and GitHub Releases in their own repository. | **Community plugins → Browse community** |
| [`lode-notes/lode`](https://github.com/lode-notes/lode) | Editor, sandbox, catalogs' shared browser, [Plugin SDK](../packages/plugin-sdk/README.md), and bundled tools. | **Official plugins → Bundled with Lode** |

One official monorepo gives Lode maintainers a single place for publishing and review. Each plugin has its own directory and versioned tag (`<plugin>-v<version>`); releases are independent of the app and of other plugins. Community authors can use the [plugin starter](../templates/github-plugin/README.md) and submit only their listing metadata after cutting a release. Both catalogs use the [static GitHub format](../templates/github-catalog/README.md).

## Moving bundled tools to downloads

Keep the editor and the host-side integration APIs in `lode`. Today the sandbox can run commands, simple panels, and paste transforms on desktop. Tasks and Planning, Visual Workspace, Offline Charts, Flashcards, Import Inbox, Reading Highlight Sync, Vault Publish, and Vault Git use app-owned UI, mobile support, vault watches, or native services beyond that API. Keep their current offline behavior and migrate each tool only when the download can provide the same workflow and carry over its saved settings. Daily Notes and Clean Paste also have built-in editor integration.

Installed packages require explicit project access. Only packages pinned by the official catalog and hosted in its release repository are treated as official. Sideloaded packages still use community opt-in. Safe mode disables all downloaded packages.

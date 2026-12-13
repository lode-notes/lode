# Lode Community Catalog

Make a public GitHub repository under your personal account or organization. Put `catalog.json` from this folder at the root of its `main` branch. The repository is only the index; author accounts host each plugin's versioned `.lode-plugin` file on GitHub Releases. Multiple plugins may use one release or repository (each needs its own package asset and catalog entry).

## Try it in Lode

1. Build a package in `templates/github-plugin`. Sideloading works without publishing anything.
2. For the full download flow, publish the package as a public GitHub Release asset and copy its generated `dist/catalog-entry.json` object into this catalog's `plugins` array. Make sure `repository` names the asset's actual `owner/repo`. Commit the catalog change to `main`.
3. In **Settings → Community plugins → Browse community**, open **Catalog source**, enter the **catalog** `owner/repository`, and click **Load source**. Lode defaults to [`lode-notes/community-plugins`](https://github.com/lode-notes/community-plugins); a custom build can override that default with `LODE_PLUGIN_CATALOG_REPO=owner/repository`.

## Catalog entries

Each entry has `id`, `name`, `author`, `description`, `apiVersion`, `repository`, `version`, `tag`, `asset`, and lowercase `sha256` fields. See the author starter for exact spelling. `id` is unique in this catalog. `version` must match the bundled manifest; `tag` is the GitHub release tag. Use the checksum of the uploaded package bytes. No source code or open-source license is required; the shipped JavaScript is still readable in the package. Listings are not vetted or endorsed by Lode.

An optional `image` field names a `gallery.png`, `gallery.jpg`, `gallery.jpeg`, or `gallery.webp` committed at the root of the plugin repository at the listed tag. Lode loads the preview from GitHub when browsing the gallery. Omit the field for listings without a screenshot.

Accept a PR for a new listing or a change to its pinned version and checksum. Merging publishes the catalog entry; Lode only offers the pinned versions. Don't update an existing asset in place. An issue tracker is enough for reports. Remove a listing to hide it, or put its package's SHA-256 in `blocked` to also prevent installations and execution from this catalog after refresh. The blocklist doesn't reach offline clients until they refresh or affect manually sideloaded copies.

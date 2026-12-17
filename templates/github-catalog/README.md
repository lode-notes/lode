# Lode Community Catalog

Make a public GitHub repository under your personal account or organization. Put `catalog.json` from this folder at the root of its `main` branch. The repository is only the index; author accounts host each plugin's versioned `.lode-plugin` file on GitHub Releases. Multiple plugins may use one release or repository (each needs its own package asset and catalog entry).

## Try it in Lode

1. Build a package in `templates/github-plugin`. Sideloading works without publishing anything.
2. For the full download flow, publish the package as a public GitHub Release asset and copy its generated `dist/catalog-entry.json` object into this catalog's `plugins` array. Make sure `repository` names the asset's actual `owner/repo`. Commit the catalog change to `main`.
3. In **Settings → Community plugins → Browse**, open **Catalog source**, enter the **catalog** `owner/repository`, and click **Load source**. Lode defaults to [`lode-notes/community-plugins`](https://github.com/lode-notes/community-plugins); a custom build can override that default with `LODE_PLUGIN_CATALOG_REPO=owner/repository`.

## Catalog entries

Each entry has `id`, `name`, `author`, `description`, `apiVersion`, `repository`, `version`, `tag`, `asset`, and lowercase `sha256` fields. See the author starter for exact spelling. `format: 1` lists one release per plugin ID. Use `format: 2` to list multiple releases of the same ID. The pair `(id, version)` is unique and all releases of one ID use the same publishing repository. `version` and `apiVersion` must match the bundled manifest; `tag` is the GitHub release tag. Use the checksum of the uploaded package bytes. No source code or open-source license is required; the shipped JavaScript is still readable in the package. Listings are not vetted or endorsed by Lode.

List compatible releases of declared dependencies in this catalog or in catalogs already used by the profile. The installer can reuse installed providers and checks inclusive minimum versions, exclusive maximum versions, minimum API versions, and the current platform. It rejects dependency cycles and ambiguous publishers. The updater plans compatible releases across enabled installed sources and commits changes together. Keep publisher repositories stable across releases and increment versions for updates. Each trusted release requires fresh project approval, including after an automatic update.

New packages use `apiVersion: 15`. Copy the API version from the packaged manifest into the catalog entry, including the declared version of an older release that Lode loads as v15. The manifest also defines platform support, required permissions, HTTPS origins, and dependencies. List required providers as separate packages. See the [Plugin API compatibility matrix](https://docs.lodenotes.com/settings/plugin-compatibility/).

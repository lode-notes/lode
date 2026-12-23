# Lode theme authoring · API 1

Use plain CSS to restyle the whole Lode workspace. The [Switchyard](../templates/themes/switchyard) and [Folio](../templates/themes/folio) packages are authoring examples based on the themes in **Appearance → Themes → Built-in themes**. Shared Style settings apply to both built-in and installed themes.

## Edit and test a theme

1. Create a UTF-8 `theme.css`. In the desktop app, open **Appearance → Themes → Theme development → Watch CSS or theme package** and select it. Save from your own editor to reload. Lode keeps the last valid stylesheet if the file is temporarily missing or has a parse error. **Reload now** forces a reread. Watching is for the current session.
2. Use the sample project to test Read, Live Preview, Source, split notes, narrow windows, keyboard focus, and both color modes. Try a dialog, a collapsed sidebar, and a pinned tab. Check long filenames, horizontal scrolling, and readability with `prefers-reduced-motion` enabled.
3. For a layout that's part of the design, prefer a suggested built-in layout (see below). You can style other parts of the workspace with normal CSS: grid, flex, typography, backgrounds, borders, pseudo-elements, media queries, and animation.
4. Press **Ctrl+Shift+F12** (**⌘+Shift+F12** on macOS) if the theme makes the interface hard to use. This pauses all custom CSS until you resume it in Appearance. `Lode.exe --safe-mode` is also available when starting a new desktop instance.

### Example

```css
:root[data-theme='dark'] {
  --paper: #182123;
  --accent: #8ae2ba;
  --reading-size: 18px;
}

[data-lode-part='workspace'] {
  --note-max-width: 70ch;
  --note-padding: 48px clamp(20px, 7%, 70px) 80px;
}

[data-lode-part='tree-row'] {
  min-height: 25px;
  border-radius: 0;
}

[data-lode-part='note-heading'][data-level='2'] {
  border-block-end: 1px solid var(--line);
  letter-spacing: -.025em;
}

[data-note-path^='Daily/'] [data-lode-part='note-title'] {
  color: var(--accent);
  font-style: italic;
}

@media (prefers-reduced-motion: reduce) {
  [data-lode-part='note-tab'] { transition: none; }
}
```

## Public CSS hooks

Use `[data-lode-part='…']` for the components below. These hooks and tokens are supported for theme API 1. Elements can move or gain wrappers; avoid relying on exact ancestry or generated Svelte and CodeMirror class names. You can target other classes for deeper changes, but those are app internals.

| Part | Purpose and supported state |
| --- | --- |
| `workspace` | Overall app grid; `data-status-bar` is `off`, `simple`, or `detailed`. |
| `workspace-bar`, `tool-rail`, `status-bar` | Top workspace controls, side tool icons, and bottom status. |
| `explorer`, `note-sidebar` | Project files and note details. `data-side` is `left` or `right`; `[data-drawer]` marks compact overlay mode. |
| `file-tree`, `tree-row` | File navigation. Rows have `data-kind="file"` or `"folder"`, `[data-active]` for the current note, and `[data-selected]` for multi-selection. Use `[aria-expanded]` on folder toggle buttons. |
| `document`, `note-pane`, `note` | Document area, one group of tabs, and the current note. The focused group has `[data-active]`; the note has `data-note-view="live"`, `"source"`, `"read"`, or `"split"`, and a project-relative `data-note-path` with `/` separators. |
| `note-tabs`, `note-tab` | Tab bar and each tab. Use `[aria-selected='true']` and `[data-pinned]`. |
| `editor-pane`, `live-editor`, `source-editor`, `format-toolbar` | Editor shell, CodeMirror hosts, and formatting tools. CodeMirror's public `.cm-scroller`, `.cm-content`, and `.cm-line` classes can be scoped to an editor host. |
| `reading-pane`, `markdown` | Scrollable Read/preview area and rendered Markdown body. |
| `note-title`, `note-heading` | Shared title and heading hooks in Read and Live Preview. Headings have `data-level="1"` through `"6"`. |
| `callout` | Rendered Markdown callout. `data-callout` identifies the callout type; interactive callouts can use the native `[open]` state. |
| `outline`, `dialog`, `context-menu` | Note outline, main dialog, and context menu. The main dialog's `data-dialog` identifies the active view (e.g. `appearance`, `palette`, or `settings`). |

On `:root`, `data-theme` is `light` or `dark`. `data-lode-theme` is the active CSS theme's package ID, when present. Keep theme-editable values on `:root` and reference them from component rules instead of hardcoding the color or typography. This lets personal Appearance controls work with your design.

| Tokens | Used for |
| --- | --- |
| `--paper`, `--sidebar`, `--rail`, `--panel`, `--chrome`, `--surface`, `--field`, `--line` | Editor and reading surfaces, files, tools, note details, bars, menus/cards, inputs, and borders. |
| `--text`, `--muted`, `--accent`, `--accent-ink`, `--highlight`, `--selection`, `--link`, `--quote`, `--code`, `--warning` | Main text, secondary text, accents and text on accents, active/hover states, selection, links, quote/code backgrounds, inline code text, and warnings. |
| `--h1` … `--h6` | Markdown heading colors. |
| `--font-ui`, `--font-note`, `--font-heading`, `--font-source` | CSS font families/stacks for interface, notes, headings, and source/code. |
| `--ui-size`, `--reading-size`, `--source-size` | Interface, prose, and source/code font lengths. |
| `--title-scale`, `--heading-scale`, `--note-leading` | Unitless title multiplier, heading multiplier, and prose line height. For example, `1.2` is 120% for a scale. |
| `--workspace-bar-height`, `--status-bar-height` | Sizes to set on the workspace; keep the status height at `0px` when `data-status-bar` is `off`. |
| `--note-max-width`, `--note-padding` | Reading/Live Preview width and margins; `--note-padding` accepts CSS padding shorthand. |

The cascade is **app defaults → CSS theme → personal Appearance values → enabled CSS snippets → shared Style settings**. Put editable tokens on `:root` and keep them free of `!important`. Lode retains colors per theme and mode, and typography per theme. Use the reset controls to pick up changed package defaults.

## Add controls to Style settings

Add an `@lode-settings` comment to a theme or CSS snippet. Each comment holds a JSON group with a `title` and `settings` array. Set `collapsed` to `true` to start with the group folded. The installed theme and enabled snippets appear below the shared controls under **Appearance → Style settings**.

```css
/* @lode-settings
{
  "title": "Note page",
  "settings": [
    { "id": "page-width", "label": "Page width", "type": "range", "property": "--style-notebook-width",
      "min": 50, "max": 100, "step": 5, "unit": "ch", "default": 70 },
    { "id": "divider-color", "label": "Divider color", "type": "color", "property": "--style-notebook-divider",
      "default": { "dark": "#859d93", "light": "#497361" } },
    { "id": "show-dividers", "label": "Show heading dividers", "type": "toggle", "flag": "notebook-dividers", "default": false }
  ]
}
*/

:root { --note-max-width: var(--style-notebook-width, 70ch); }
:root[data-lode-style~='notebook-dividers'] [data-lode-part='note-heading'] {
  border-block-end: 1px solid var(--style-notebook-divider, var(--line));
}
```

Give each setting an `id`, `label`, `type`, and `default`. An optional `description` appears beneath the label. Keep IDs stable and unique within the stylesheet. IDs and flags start with a lowercase letter and can contain lowercase letters, digits, and hyphens. Prefix CSS properties and flags with a theme or snippet name to avoid collisions.

| Type | Additional fields and behavior |
| --- | --- |
| `toggle` | A boolean `default`. The `flag` appears in `data-lode-style` on `:root` when enabled. |
| `variant` | An `options` array of `{ "label": "…", "value": "…" }` entries. Each value is a flag. Use `""` for an option that adds no flag. |
| `select` | A `property` and an `options` array of `{ "label": "…", "value": "…" }` entries. The selected literal becomes the property value. |
| `text` | A `property` and a literal string such as a font stack. Values can include words, numbers, matched quotes, spaces, and punctuation used in font stacks and lengths. |
| `color` | A `property` and a hex color in `#RRGGBB` or `#RRGGBBAA` form. The text field accepts alpha values. |
| `number`, `range` | A `property`, numeric `min`, `max`, and `step`, plus an optional CSS `unit` such as `px`, `ch`, or `%`. Defaults and presets must fit the range and step. |

All `property` names start with `--style-`. Lode sets them on `:root`. Reference them with `var()` and a CSS fallback for readers using older versions. A scalar `default` shares one preference across modes. Use `{ "dark": …, "light": … }` as the default to give each mode its own value and reset. Each stylesheet can expose up to 64 controls. Theme settings apply after their theme CSS and before personal Appearance values. Snippet settings apply after their own CSS and before the next snippet.

Presets contain the control values for one stylesheet, including both modes when defined. Import a preset from the matching stylesheet’s controls. Import replaces its saved overrides, and changes to setting definitions can affect which values still apply. Stylesheet defaults and presets work offline.

## Build and share an offline package

Lode can import a standalone `theme.css` or a versioned `.lode-theme`. Use a package for distribution. Keep the same ID for updates, and increase `version` with each release.

```json
{
  "id": "yourname.notebook",
  "name": "Notebook",
  "author": "Your name",
  "description": "A quiet workspace inspired by a paper notebook.",
  "version": "1.0.0",
  "modes": ["light", "dark"],
  "layout": "Focus"
}
```

Save this as `manifest.json` next to `theme.css`. IDs have two or three dot-separated segments of lowercase letters, numbers, and hyphens. Versions are `major.minor.patch`. List one or both modes. `layout` is an optional recommendation the user can apply in Appearance. Valid layouts are Balanced, Focus, Browse, Read, Compare, Stacked, Left dock, Right dock, Reference, Writing, Terminal, Drafting, Field notes, Workbench, and Manuscript.

Use relative paths for fonts and images (e.g. `url('./assets/paper.webp')`). The packer embeds them so the stylesheet works offline. `@import`, external URLs, and JavaScript are not supported. The limit is 4 MB per package. An optional PNG, JPEG, or WebP screenshot appears on the installed theme card. Include the licenses for any fonts or images you redistribute in the release repository.

From the Lode source checkout after `npm ci`.

```sh
npm run pack:theme -- path/to/notebook notebook-1.0.0.lode-theme screenshot.webp
```

The screenshot path is relative to the theme folder. Omit it if you don't have one. The packer prints the package's SHA-256 checksum. You can watch the built `.lode-theme` in Lode and rebuild it during development. Share the package as a download or publish it as a GitHub Release asset.

## Submit to the community catalog

Open a pull request in [Lode Community Themes](https://github.com/lode-notes/community-themes). Put a versioned package at `sanitized/<id>/<version>.lode-theme` or `advanced/<id>/<version>.lode-theme` and regenerate the catalog index using the repository’s instructions.

Sanitized themes set Lode’s six-digit hex color tokens on `:root`, `:root[data-theme="dark"]`, or `:root[data-theme="light"]`. Lode parses the stylesheet and rebuilds it from those values. Use the advanced tier for layout CSS, screenshots, embedded fonts and images, or Style settings. Advanced releases request permission to restyle the full interface on each download. Both tiers use CSS packages.

## Publish to a custom GitHub catalog

Add the following `themes.json` to the root of a public catalog repository's `main` branch. `repository` identifies the theme's release repository, which can differ from the catalog. Use the actual tag, asset filename, and lowercase SHA-256 printed by the packer.

```json
{
  "format": 1,
  "themes": [
    {
      "id": "yourname.notebook",
      "name": "Notebook",
      "author": "Your name",
      "description": "A quiet workspace inspired by a paper notebook.",
      "version": "1.0.0",
      "repository": "yourname/notebook-theme",
      "tag": "v1.0.0",
      "asset": "notebook-1.0.0.lode-theme",
      "sha256": "REPLACE_WITH_THE_PACKAGE_SHA256"
    }
  ]
}
```

Users enter the catalog's `owner/repository` under **Appearance → Themes → Browse community themes → Catalog source**. Format 1 catalogs appear under **Advanced**. Desktop builds can override the default catalog via `LODE_THEME_CATALOG_REPO`. Lode verifies each download before installing and stores the previous installed release for rollback. Installed styles work offline.

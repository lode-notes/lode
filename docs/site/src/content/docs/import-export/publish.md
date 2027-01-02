---
title: Publish Markdown notes as a static website
description: Export a searchable site with Project Publish, exclude private notes, and deploy the files to a static host.
sidebar:
  label: Publish notes as a website
---

**Platforms:** Windows, Linux, and macOS export a site folder. Android and iPhone export a ZIP.

Project Publish exports selected notes as static files with search, backlinks, and heading and block links. It supports note embeds, renders [inline text styling](../notes/editing.md#style-text-and-links), and can include referenced raster images.

Install **Project Publish** from **Settings → Official plugins** and enable it for your project. Use the plugin’s **Export profiles** settings to save note selections, titles, and image options for reuse.

Run **Open Publish preview for current note** to prepare the export review with the focused Markdown note selected. Review the note and referenced files before choosing whether to export.

## Publish translations

In Project Publish settings, set **Default publishing language** to a language tag such as `en`. In each translated Markdown file, add the same `publish-translation` ID and set its `publish-language` tag. For example:

```yaml
---
publish-translation: getting-started
publish-language: fr
---
```

Notes without `publish-language` use the default language. Select all the versions you want to publish. Readers can switch between published translations of the same note, and each language has its own URLs. When a linked note is unavailable in the reader’s language, links use its default-language version if published. You can hide the switcher in plugin settings.

Leave **Default publishing language** blank to keep existing single-language URLs. See the [Project Publish plugin guide](https://github.com/lode-notes/official-plugins/tree/main/lode-project-publish#publish-translations) for details and how to keep old URLs working.

## Set navigation and redirects

In an export profile’s **Website sidebar**, enter one item per line. Use `Label | Path/to/Note.md` for a link, indent child items by two spaces, and use `@ Folder/` to start a menu for that folder. The current page’s branch opens automatically.

In **Old URLs**, add a line such as `notes/old-page.html | Guides/New page.md`. Use the path from the previous site without a domain or hosting prefix. Re-export the complete site. Redirects keep query strings and fragments; export review flags targets that aren’t published.

Project Publish can also add [automatic glossary links](../settings/plugins.md#link-glossary-terms-automatically) and show review banners for [overdue or unreviewed notes](../settings/plugins.md#track-note-reviews-with-runbooks). Turn each on in the plugin settings. Only published definitions become link targets.

## Preview the site while editing

On desktop, select your notes and choose **Review export → Open live preview in browser**. The preview uses the reviewed title, selection, and image setting. Edit any selected note in Lode and the browser refreshes the page you’re viewing. You can follow links and try search as you edit.

The preview stays on your computer until you switch projects, close the project window, or run **Stop Publish live preview**. Use **Reopen Publish live preview in browser** to open it again from the command palette.

## Keep a read-only site updated

On a compatible desktop build, review an export and choose **Start live publishing**. Choose an output folder. Project Publish writes a snapshot of the selected notes and updates it as you save changes. To share it, configure a separate web server using the snapshot path shown in Lode; see the [Project Publish setup guide](https://github.com/lode-notes/official-plugins/tree/main/lode-project-publish).

Stopping live publishing or closing the project stops updates. The web server can still serve the last snapshot. Stop the server or remove its public route to take the site offline.

## Export the site

1. Run **Publish project as website** in an open project.
2. Select notes and review their images. On desktop, choose a parent folder for the export. On Android and iPhone, choose **Export website ZIP** and unzip it.
3. Open the exported `index.html` to check links, search, and included content before sharing.
4. Deploy the entire export folder to your static host. Replace the previous export on each update so removed pages don't stay online.

## Keep private notes out

Deselect private notes or set `publish: false` in their YAML frontmatter. They won't appear in the site or search index. Links to them display as text. Review the selected notes and images before deploying.

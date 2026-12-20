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

## Preview the site while editing

On desktop, select your notes and choose **Review export → Open live preview in browser**. The preview uses the reviewed title, selection, and image setting. Edit any selected note in Lode and the browser refreshes the page you’re viewing. You can follow links and try search as you edit.

The preview stays on your computer until you switch projects, close the project window, or run **Stop Publish live preview**. Use **Reopen Publish live preview in browser** to open it again from the command palette.

## Export the site

1. Run **Publish project as website** in an open project.
2. Select notes and review their images. On desktop, choose a parent folder for the export. On Android and iPhone, choose **Export website ZIP** and unzip it.
3. Open the exported `index.html` to check links, search, and included content before sharing.
4. Deploy the entire export folder to your static host. Replace the previous export on each update so removed pages don't stay online.

## Keep private notes out

Deselect private notes or set `publish: false` in their YAML frontmatter. They won't appear in the site or search index. Links to them display as text. Review the selected notes and images before deploying.

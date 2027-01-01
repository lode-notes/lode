---
title: Export Markdown to PDF, HTML, Word, or slides
description: Print a note, export PDF or HTML, present slides, or use Pandoc for Word, EPUB, and PowerPoint.
sidebar:
  label: Print, export, and slides
---

Run **Export note as HTML** or **Export note as PDF** from the command palette to export the note in the focused pane. HTML includes embedded project images. Windows saves PDFs directly through WebView2. Use **Print and export** for printing and layout options. Export includes math and, if the renderer is installed, Mermaid diagrams.

HTML, PDF, and print render [inline text styling](../notes/editing.md#style-text-and-links), including styled link labels, custom colors and highlights, and font sizes. The same formatting is used for the note and slide layouts.

## Control page breaks and note order

Type `/page break` on a blank line and choose **Page break**, or run **Page break** from the command palette. Lode inserts `<!-- lode:page-break -->` on its own line. The dashed line in Live Preview and Reading view starts a new page when you print or save a PDF. Remove the marker to let text flow again. Slides still use `---`.

In the Files sidebar, turn on **Select files**, select Markdown notes, and choose **Export PDF**. To include a folder and its subfolders, choose **Export folder as PDF** from the folder menu.

Under **Note order**, use the arrows to move notes before exporting. Clear **Start each note on a new page** to let consecutive notes share space. Use the checkbox beside an individual note to start it on a fresh page. These choices apply only to this export. Explicit page breaks inside notes still apply.

## Set up a PDF on desktop

In **Print and export**, open **Page settings** to set the paper size, orientation, and each margin in millimetres. You can enter custom page dimensions, add page numbers, and toggle background colors. Page numbers reserve at least 10 mm of bottom margin. Use **Preview document** to review the formatted content before printing or saving.

On Windows, **Save as PDF** uses headings as bookmarks when the option is enabled. The PDF uses the note’s `title` property as its document title when present. Links to headings and blocks within the exported notes remain clickable.

On Windows, **One PDF per note** saves the notes in a folder you choose. If a filename already exists, Lode adds a numbered suffix.

## Print on mobile

Choose **Print and export → Print or save as PDF**. On Android, select a printer or **Save as PDF**. On iPhone, select an AirPrint printer, or expand the print preview and use **Share → Save to Files** to keep a PDF. The rendered mobile print document, including embedded images, can be up to 16 MiB.

For a ZIP of the open project, run **Export project archive** on desktop. On mobile, use **Settings → Backups → Export project ZIP**. [Export, schedule, and restore project ZIPs](../notes/file-recovery.md#back-up-a-project-as-dated-zips)

In builds after v1.6.1, **Print and export** opens with the document preview visible. Use **Hide preview** to collapse it. The panel stays open after saving a PDF, so you can revise the layout and export again.

## Save a Mermaid diagram

In **Live Preview** or **Read**, use **Save PNG** or **Save SVG** on a rendered Mermaid diagram. Use **Copy SVG markup** to copy the vector markup. These actions export just the diagram; export the note as HTML or PDF to include its surrounding text and equations.

## Present a note as slides

Separate slides with a top-level `---` and blank lines on both sides. Run **Present slides**. Use the arrow keys to navigate and **Esc** to exit. To export slides, choose **Slides** in **Print and export**.

```markdown
# Project update

- The prototype is ready.

---

## Next steps

- Schedule a review.
```

## Export to Word and other formats with Pandoc

1. Install **Pandoc Export** from **Settings → Official plugins** on desktop and enable it for your project. [Install Pandoc](https://pandoc.org/installing.html) on the same computer.
2. In **Print and export → More formats with Pandoc**, choose **Check again** or **Locate Pandoc…**.
3. Choose a format such as Word (`.docx`), OpenDocument, EPUB, PowerPoint, or plain text. Word, OpenDocument, and PowerPoint accept a reference file for styles. Pandoc HTML, LaTeX, and Typst accept custom templates. Check **Choose a custom template** to select one when you export.

The Pandoc panel remembers your checkbox choices for each format across sessions. Lode asks you to select any reference document, template, or bibliography when you export.

On newer packages, set a default format in Pandoc Export settings. Turn on **Use saved options in quick export commands** to use that format’s saved checkboxes and file prompts from the command palette.

When Lode detects Pandoc on desktop, you can run commands such as **Export note as Word** and **Export note as EPUB 3** directly from the palette. Assign a key in **Settings → Keyboard shortcuts** or from the command’s palette menu. Use **Print and export** to choose a reference document.

Conversion runs locally. Check image links in the exported file. To share several linked notes as a site, use [Project Publish](publish.md).

Pandoc uses rendered HTML by default. HTML and EPUB can preserve inline colors, highlights, and font sizes. Word, OpenDocument, PowerPoint, and RTF may omit those styles. Plain text keeps the words. Choose Lode’s HTML or PDF export when the visual formatting matters.

Word export uses native footnotes for both inline and named notes. LaTeX and Typst exports can render those footnotes when compiled to PDF. Lode’s direct print and PDF export follows the note’s **Footnote placement** setting.

### Assemble a document from several notes

Put note embeds on separate lines in the order you want them to appear. Pandoc exports their contents in place, including section embeds and images from the project. Use **Add a table of contents** where available. EPUB always includes a table of contents.

```markdown
---
title: Field Guide
subtitle: Notes from the watershed
author: [Casey Quinn, A. Coates]
date: "2026-12-16"
---

![[Introduction]]

![[Chapters/Rivers#Seasonal flow]]

![[Glossary]]
```

Pandoc uses the top note’s `title`, `subtitle`, `author`, and `date` properties where the output format supports them. `author` can be a single name or a list.

### Format citations and a bibliography

Write citations such as `[@quinn2024]` or `[@quinn2024, p. 21]` using keys from your bibliography. In **Print and export → More formats with Pandoc**, select **Format citations from a bibliography**, then choose a BibTeX (`.bib` or `.bibtex`) or CSL JSON (`.json`) file when you export. Pandoc formats the citations and inserts a bibliography using its default citation style.

Citation export reads the note’s Markdown source. Lode converts its inline styles for Pandoc, including small caps and underline. Colors, highlights, and font sizes depend on the output format. This mode skips Lode’s rendering of note embeds, project images, and plugin formatting. [Pandoc citation syntax](https://pandoc.org/MANUAL.html#citations)

## Convert an existing ebook

With Pandoc Export 0.2.0 and a compatible desktop build, run **Convert ebook with Pandoc**. Choose the output format and select **Choose ebook…** to convert a DRM-free EPUB or FictionBook `.fb2` using the readers available in your Pandoc installation. Save the result anywhere, including inside your project. Markdown output does not extract illustrations into separate files; choose Word to package them with the text.

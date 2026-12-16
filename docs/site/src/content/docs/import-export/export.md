---
title: Export Markdown to PDF, HTML, Word, or slides
description: Print a note, export PDF or HTML, present slides, or use Pandoc for Word, EPUB, and PowerPoint.
sidebar:
  label: Print, export, and slides
---

Run **Export note as HTML** or **Export note as PDF** from the command palette to export the note in the focused pane. HTML includes embedded project images. Windows saves PDFs directly through WebView2. Use **Print and export** for printing and layout options. Export includes math and, if the renderer is installed, Mermaid diagrams.

HTML, PDF, and print render [inline text styling](../notes/editing.md#style-text-and-links), including styled link labels, custom colors and highlights, and font sizes. The same formatting is used for the note and slide layouts.

On Android, PDF export opens the system print dialog. Select a printer or **Save as PDF**. On iPhone, use **Export note as HTML**.

For a ZIP of the open project, run **Export project archive** in the installed app. [Back up projects and preferences](../start/projects.md#back-up-notes-and-preferences-separately)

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

1. [Install Pandoc](https://pandoc.org/installing.html).
2. In **Print and export → More formats with Pandoc**, choose **Check again** or **Locate Pandoc…**.
3. Choose a format such as Word (`.docx`), OpenDocument, EPUB, PowerPoint, or plain text. Word, OpenDocument, and PowerPoint accept a reference file for styles.

When Lode detects Pandoc on desktop, you can run commands such as **Export note as Word** and **Export note as EPUB 3** directly from the palette. Use **Print and export** to choose a reference document.

Conversion runs locally. Check image links in the exported file. To share several linked notes as a site, use [Project Publish](publish.md).

Pandoc receives rendered HTML. HTML and EPUB can preserve inline colors, highlights, and font sizes. Word, OpenDocument, PowerPoint, and RTF may omit those styles. Plain text keeps the words. Choose Lode’s HTML or PDF export when the visual formatting matters.

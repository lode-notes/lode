---
title: PDF to Markdown and OCR
description: Import text or scanned PDFs, choose an OCR language, and review the generated Markdown.
sidebar:
  label: PDF import and OCR
---

**Import PDF** accepts one PDF up to 100 MiB and creates a Markdown note beside the current note or at the project root. Cancel during page processing to stop without creating a note. To preview first, run **Open Paste Lab** and choose, drop, or paste the PDF.

Pages with selectable text convert offline without a download. Lode uses heading tags when present and otherwise infers structure from the layout. Check the result against the PDF, especially tables and multi-column pages.

## Link to a PDF highlight

Open a PDF from **Files** or Project Search. Use the page arrows or enter a page number. Select text, or choose **Select region** and drag around a figure or scanned passage.

Choose **Copy highlight**, then paste into a Markdown note. A text highlight pastes a quote and a link. A region highlight pastes a link. Follow the link in Lode to reopen the page and see the highlighted passage or region.

The note stores the reference as a Markdown link. References use the page's layout, so replacing the PDF with a version that rearranges pages or text can shift the highlight.

## Recognize text with OCR

**Import PDF** uses optical character recognition (OCR) on pages without selectable text. Choose **Re-OCR all pages** to ignore the embedded text. Select the document language. The first run may download the engine and language files; later runs use the local copies.

- For Paste Lab and direct pastes, choose **Enable OCR** in Paste Lab. **Turn OCR off** keeps the downloads. Delete them with **Advanced OCR options → Remove OCR downloads**.
- To index screenshots and scans in [Project Search](../notes/search.md), choose **Set up OCR**.
- To use Tesseract from `PATH` for this session, choose **Advanced OCR options → Use installed Tesseract**. Enter installed language codes such as `eng+deu`.

OCR can convert simple, fully bordered grids to tables. Verify numbers, reading order, and merged cells in the output.

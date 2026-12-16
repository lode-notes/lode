---
title: PDF to Markdown and OCR
description: Import text or scanned PDFs, choose an OCR language, and review the generated Markdown.
sidebar:
  label: PDF import and OCR
---

**Import PDF** accepts one PDF up to 100 MiB. It creates a Markdown note beside the current note or at the project root. To preview the conversion first, run **Open Paste Lab** and choose, drop, or paste the PDF.

Pages with selectable text convert offline without a download. Lode uses heading tags when present and otherwise infers structure from the layout. Check the result against the PDF, especially tables and multi-column pages.

## Recognize text with OCR

**Import PDF** uses optical character recognition (OCR) on pages without selectable text. Choose **Re-OCR all pages** to ignore the embedded text. Select the document language. The first run may download the engine and language files; later runs use the local copies.

- For Paste Lab and direct pastes, choose **Enable OCR** in Paste Lab. **Turn OCR off** keeps the downloads. Delete them with **Advanced OCR options → Remove OCR downloads**.
- To index screenshots and scans in [Project Search](../notes/search.md), choose **Set up OCR**.
- To use Tesseract from `PATH` for this session, choose **Advanced OCR options → Use installed Tesseract**. Enter installed language codes such as `eng+deu`.

OCR can convert simple, fully bordered grids to tables. Verify numbers, reading order, and merged cells in the output.

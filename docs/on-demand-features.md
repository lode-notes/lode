# On-demand features

| Feature | Packaging | Offline use |
| --- | --- | --- |
| PDF display, import, and text search | Pinned PDF.js display module and worker from `pdfjs-dist` ship with the app. | Available from first use. |
| Mermaid | A first-use download from jsDelivr installs the pinned renderer, about 5.8 MB. | The cached renderer also works for exports. |
| OCR | Managed OCR downloads a shared Tesseract.js runtime and selected language packs. Desktop can also use an installed Tesseract executable. | Uses the local runtime and language files once available. |
| Math, Bases, and attachment inspection | Bundled. Math uses Temml and Noto Sans Math. | Available from first use. |

In [Offline mode](site/src/content/docs/settings/general.md#offline-mode-and-remote-media), use engines and language files already installed. Turn Offline mode off to download missing Mermaid or OCR assets.

## Update the pinned engines

- **PDF.js:** Update `pdfjs-dist` and [the PDF engine pins](../src-tauri/pdf-engine.json) with the version, sizes, and SHA-256 digests of `legacy/build/pdf.min.mjs` and `legacy/build/pdf.worker.min.mjs`. Run `npm run check:pdf-engine`. The native loader checks the bundled assets.
- **Mermaid:** Update [the Mermaid engine pins](../src-tauri/mermaid-engine.json) for `dist/mermaid.min.js` and run `npm run check:mermaid-engine`. The native loader verifies the downloaded bytes before caching or serving them. The app build checks that Mermaid stays outside the base bundle.

See [PDF import and OCR](site/src/content/docs/import-export/pdf-and-ocr.md) and [math and diagrams](site/src/content/docs/notes/editing.md#add-math-or-a-diagram).

# On-demand feature size audit

**PDF-to-Markdown import now downloads its engine on demand.** Before the change, `npm run build` emitted a 1,327.59 kB PDF.js worker and a 563.84 kB PDF import chunk (including PDF.js). The PDF import chunk is now about 6.7 kB and the PDF.js worker is no longer shipped. That's about **1.88 MB less in uncompressed frontend assets**. Installer compression changes the on-disk savings.

| Feature | Evidence | Recommendation |
| --- | --- | --- |
| PDF-to-Markdown import, scanned-page OCR, and PDF table reconstruction | **Import PDF**, **Paste Lab**, and smart paste share one pipeline. The managed OCR engine and language models are separate downloads (about 18 MiB for the first English setup). | Implemented: the two PDF.js modules download on first conversion and are cached for offline use. |
| Mermaid diagrams and layouts | The upstream standalone build is **5.76 MB** uncompressed, including Dagre and ELK. | Implemented: one built-in on-demand plugin, confirmed from a Mermaid block and cached for offline use. |
| Offline Charts | The chart setup, data handling, and SVG renderer build to about **15 kB** of lazy frontend chunks. | Implemented: install in **Settings → Official plugins**. Uses local app assets and requires no download or network access. |
| Tasks and Planning | Live task queries and dependency tracking added **14.4 kB** to the uncompressed production frontend embedded in the portable app. | Implemented: install in **Settings → Official plugins**. The offline engine loads after opt-in, and the planner and task query views load when opened. |
| Visual Workspace | JSON Canvas editing and previews, a note property board, and interactive project and local graphs with filters and color groups. Views load on demand; graphs use the existing Markdown index. | Implemented: install in **Settings → Official plugins**. Uses local app assets and requires no download or network access. |
| Bases and Dataview | Matched Windows release builds with embedded frontend assets measured 16,429,056 bytes before and 16,454,144 bytes after, an increase of 25,088 bytes. | Built in, with view and query code loaded on first use. |
| Equations and fonts | The production math engine is **206 kB**; Noto Sans Math WOFF2 is **271 kB**; Temml's styles and supplemental WOFF2 add about **19 kB**. | Built in: about **0.50 MB** of uncompressed frontend assets. |
| Local PNG and SVG | Native WebView image support reads files from the selected project. | Built in: no extra rendering library. |
| Slide presentation and slide-layout export | Optional workflows for reusing notes as decks. The lazy **document export** chunk (including regular note export) was 7.51 kB; presentation UI is in the main bundle and was not measured separately. | A reasonable second candidate if simplifying the UI is also a goal. Keep ordinary note printing/export available. |
| Audio recording | Optional capture UI built around platform recording APIs; its bundled code was not measured separately. | Consider an extension for recording. Keep playback and existing audio attachments readable. |
| Daily Notes, Clean Paste, and Local Graph | The Daily Notes and Clean Paste chunks total about 0.59 kB; Local Graph JS and CSS total about 2.71 kB. | Low priority for package size. |
| Attachment inspector | The Windows portable release grew from 16,107,520 to 16,126,976 bytes (+19,456 bytes) with `npm run build:portable`. | Built in and loaded on first use; no download needed. |

The PDF downloader uses the public, versioned PDF.js package on jsDelivr. Lode verifies both files against `src-tauri/pdf-engine.json` before serving the display module or starting the worker. When updating `pdfjs-dist`, update that version, the exact byte sizes, and the SHA-256 hashes for `legacy/build/pdf.min.mjs` and `legacy/build/pdf.worker.min.mjs`, then run `npm run check:pdf-engine`.

The Mermaid downloader similarly verifies the versioned `dist/mermaid.min.js` from jsDelivr before caching it or serving it to the WebView. Update `src-tauri/mermaid-engine.json` and run `npm run check:mermaid-engine` when changing versions. The build rejects accidentally bundled diagram engines.

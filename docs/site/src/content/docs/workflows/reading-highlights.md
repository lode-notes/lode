---
title: Import KOReader highlights into Markdown notes
description: Import KOReader JSON exports with excerpts, comments, and page or chapter details.
sidebar:
  label: KOReader highlights
---

**Platforms:** Windows, Linux, macOS, Android, and iPhone. On mobile, put the KOReader JSON export inside the local project; Lode can't watch an external folder or import while suspended.

Install and enable [**Import & Capture**](import-inbox.md) 0.6.0 or later for your project. If it is unavailable for your build, use the compatible standalone **Reading Highlight Sync** package. Under **Project access**, allow **Make project changes from event hooks** so the plugin can save highlights while watching the folder.

1. Run **Open Reading Highlight Sync** from the command palette and choose a folder in the project.
2. Export highlights as **JSON** in KOReader and copy the file into that folder. Lode reads single-book and multi-book exports up to 8 MiB while the project is open. It doesn't connect to the reader.
3. Open **Reading Highlights**. Notes are grouped by title and author and include comments, pages, and chapters when available.

Later exports append new highlights. Keep the notes and their hidden markers so Lode can skip duplicates. **Sync now** checks or retries. **Pause watching** keeps the folder configured. **Stop watching** clears it. Imported notes stay in the project.

Choose a scan interval and set **Export filename starts with** to skip unrelated JSON files. The prefix is case-insensitive. A changed export must stay unchanged across two scans before it is processed.

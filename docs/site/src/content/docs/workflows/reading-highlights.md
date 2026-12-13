---
title: Import KOReader highlights into Markdown notes
description: Import KOReader JSON exports with excerpts, comments, and page or chapter details.
sidebar:
  label: KOReader highlights
---

**Platforms:** Windows, Linux, macOS, Android, and iPhone. On mobile, put the KOReader JSON export inside the local project; Lode can't watch an external folder or import while suspended.

1. Enable **Reading Highlight Sync** in **Settings → Official plugins**. Run **Open Reading Highlight Sync** and choose a folder in the project.
2. Export highlights as **JSON** in KOReader and copy the file into that folder. Lode reads single-book and multi-book exports up to 8 MiB while the project is open. It doesn't connect to the reader.
3. Open **Reading Highlights**. Notes are grouped by title and author and include comments, pages, and chapters when available.

Later exports append new highlights. Keep the notes and their hidden markers in place so Lode can skip duplicates. Use **Sync now** to check or retry, or **Stop watching** to pause imports. Disabling the plugin leaves the notes in place.

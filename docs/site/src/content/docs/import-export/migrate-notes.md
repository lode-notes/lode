---
title: Move notes into Lode
description: Move notes from Joplin, Evernote, and other apps into a folder of Markdown files and attachments you can use in Lode.
sidebar:
  label: Move notes into Lode
---

If you already have a folder of Markdown notes, choose **Open project → Open folder…** in Lode Desktop. Select the folder containing the notes and their attachments. If your notes are in a ZIP, extract it first and keep the folder structure together so relative links still work. The same folder can be opened in other Markdown editors. [Projects and local files](../start/projects.md)

## Joplin

1. In Joplin Desktop, choose **File → Export all → MD - Markdown + Front Matter** and select an empty folder. This export includes available metadata such as tags and creation dates. [Joplin’s front matter format](https://joplinapp.org/help/dev/spec/interop_with_frontmatter/)
2. Open the export folder in Lode. Keep the `_resources` folder with the exported notebooks so attachments can be found. [Joplin’s Markdown exporter](https://github.com/laurent22/joplin/blob/dev/packages/lib/services/interop/InteropService_Exporter_Md.ts)
3. Open a few notes with attachments, links to other notebooks, and to-do metadata. Links to notes outside the export may still point to Joplin. To-do due dates and completion state can appear as properties at the top of a note. Check for `.html` files too, since Joplin can export notes originally written in HTML in that format. [Joplin’s Markdown exporter](https://github.com/laurent22/joplin/blob/dev/packages/lib/services/interop/InteropService_Exporter_Md.ts)

If you have a `.jex` backup, restore it in Joplin and export to Markdown with front matter, or use Jimmy to convert the backup directly to a Markdown folder. Add `--frontmatter joplin` to the Jimmy command to include available metadata. [Joplin import and export](https://joplinapp.org/help/apps/import_export/) · [Jimmy’s Joplin guide](https://marph91.github.io/jimmy/formats/joplin/) · [Jimmy’s front matter options](https://marph91.github.io/jimmy/import_instructions/#joplin)

## Evernote and Google Keep

In Evernote Desktop, export each notebook as `.enex` and select the attributes you want to carry over. Use a separate destination folder per notebook to preserve that grouping. Evernote’s export can leave a note link’s target ambiguous. Check important links after conversion. [Evernote export guide](https://help.evernote.com/hc/en-us/articles/209005557-Export-Notes-and-Notebooks-as-ENEX-or-HTML) · [ENEX link limitations](https://joplinapp.org/help/apps/import_export/)

On Lode Desktop, install **Import & Capture** from **Settings → Official plugins**. Copy your export into the project, refresh the file explorer, then right-click the export and choose **Open Project Importer**. Choose a destination, select **Preview import**, and review the output before importing in batches. For Google Keep, use a Takeout ZIP or its extracted Keep folder. The plugin accepts up to 2 MiB per input file and 3 MiB expanded per archive. [Project Importer formats and limits](https://github.com/lode-notes/official-plugins/tree/main/lode-import-inbox#project-importer)

For a larger export, convert it with Jimmy and open the output folder in Lode. Add `--frontmatter joplin` to the Jimmy command to include available metadata. For ENEX files, you can also import them into Joplin and follow the Markdown export steps above. [Jimmy’s Evernote guide](https://marph91.github.io/jimmy/formats/evernote/) · [Jimmy’s Google Keep guide](https://marph91.github.io/jimmy/formats/google_keep/) · [Joplin import and export](https://joplinapp.org/help/apps/import_export/)

## Other note apps

| App | Route to a Markdown folder |
| --- | --- |
| Notion | Export **Markdown & CSV** with subpages and extract the ZIP. Open the folder in Lode. Pages are Markdown and full-page databases export to CSV with Markdown for their subpages. Review important relations and views in the original workspace. [Notion export guide](https://www.notion.com/help/export-your-content) |
| Bear | Export as Markdown. For notes with attachments, use Bear’s TextBundle export and convert the bundles to Markdown folders with Jimmy. [Bear export formats](https://bear.app/faq/export-your-notes/) · [Jimmy’s TextBundle guide](https://marph91.github.io/jimmy/formats/textbundle/) |
| Apple Notes | On macOS 26, use **File → Export as → Markdown** for each note you want to move. [Apple Notes export guide](https://support.apple.com/guide/notes/import-export-and-print-notes-not201900c07/4.13/mac/26) |
| OneNote | Where you can export `.one` files or a ZIP containing them, use Jimmy to convert the notebook and open the resulting folder. OneNote’s web export is limited to personal OneDrive notebooks. [Microsoft’s export guide](https://support.microsoft.com/en-us/onenote/export-and-import-onenote-notebooks) · [Jimmy’s OneNote guide](https://marph91.github.io/jimmy/formats/onenote/) |
| Simplenote, Standard Notes, and others | Check whether the app exports Markdown directly. For other formats, check Jimmy’s supported inputs. [Jimmy’s format list](https://marph91.github.io/jimmy/#supported-apps) |

Keep the source export until you’ve checked the folder structure, opened representative attachments, and followed a few links between notes. If an app exported its settings or workspace layout separately, keep those files with your backup so you can refer to them when setting up Lode.

---
title: Images, media, and attachments
description: Embed images and media in Markdown, choose an attachment folder, or find missing and duplicate files.
sidebar:
  label: Images and attachments
---

Paste a screenshot or drop files into a project note. Lode copies them into the project and inserts relative links. **Live Preview** and **Read** show playback controls for standalone links to supported audio and video. Media support depends on your WebView and codecs.

Turn on **Settings → Editor → Name pasted images before saving** to preview a single pasted image, see its file size and destination folder, and edit its name. Choose **Save image** to create the attachment and insert its link at the paste location. **Cancel** leaves the note and project unchanged.

While editing, run **Attach local file** to copy one or more selected files into the configured attachment folder. Run **Insert existing attachment** to search files already in the project and insert a relative link. Images are embedded.

Open an attachment in the focused pane and run **Save a copy of attachment** from the command palette. On desktop, choose **Open in default app** for supported files or **Copy absolute path** to copy the full path from the file menu. Windows also offers **Open with…** to pick an app.

To show externally hosted images, audio, and video embedded in Markdown, enable **Allow remote media** in [Network settings](../settings/general.md#offline-mode-and-remote-media).

Choose **Settings → Editor → Default image alignment** to position standalone images in Live Preview and Reading view. For a single image, right-click it and choose **Image alignment**, or add an attribute directly in Markdown:

```markdown
![Photo](photo.png){align=left}
![[photo.png|320]]{align=right}
```

Use **Use default** in the image menu to remove the override. The attribute supports `left`, `center`, and `right`.

## Search photos and handwriting

Lode Images 0.3.1 adds **Search images** on desktop builds with the local image-search bridge. Set up a compatible local vision model, open the view from the command palette, and click **Update index**. Search for a photo subject in English or a handwritten phrase in its original language. Select a result to preview the image and see the matching region when one was recognized. Photo and handwriting indexing can be enabled independently. [Model setup and indexing options](https://github.com/lode-notes/official-plugins/tree/main/lode-image-grids#search-photos-and-handwriting)

## Edit an image attachment

On desktop with [Lode Images](https://github.com/lode-notes/official-plugins/tree/main/lode-image-grids#edit-image-attachments) enabled, open a PNG, JPEG, or WebP attachment and choose **Edit image…** in the preview. Crop a selection, rotate the image, change its dimensions, or permanently cover selected pixels in the saved output. **Save as copy** creates a new attachment next to the original. The original stays intact unless you explicitly replace it; backups and sync history may still hold earlier versions.

## Link to a playback time

Pause or scrub a project audio or video file, then select **Copy link at current time** below the player. Paste the Markdown link into any note in the same project. Following the link opens the attachment at that time. Standalone links in Live Preview and Reading view also cue their inline player at that time.

```markdown
[Interview.wav · 1:23.250](/Attachments/Interview.wav#t=83.25)
```

The path starts at the project root, and `#t=` gives the time in seconds.

## Browse a note’s attachments

Run **Show note attachments** or select **Attachments** in the note sidebar. The pane lists files linked or embedded in the active note, including links you just typed. Select a file to open it. While editing, drag a file into the editor or use its **Insert into note** button. Lode inserts a relative link and embeds images.

To create a file from a template, put a reusable file such as a blank workbook or diagram in your project’s `Templates/Attachments` folder. Select it in the pane and click **New from template**. Lode copies it into your configured attachment folder and inserts a link at the cursor. Template files can be up to 100 MiB. If a file with the same name already exists, Lode gives the copy a numbered suffix.

## Preview a spreadsheet

Open an `.xlsx` file from **Files** or a note link to browse it in a read-only grid. Use **Sheet** to switch worksheets. The built-in viewer works offline, accepts unencrypted workbooks up to 32 MiB, and shows saved values. To edit `.xlsx`, `.csv`, or `.tsv` files on desktop, install and enable [IronCalc Spreadsheets](https://github.com/lode-notes/official-plugins/tree/main/lode-ironcalc-spreadsheets). Use **Save a copy** if your build lacks in-place attachment saving or if the original has changed.

In IronCalc settings, choose the grid page size and whether Enter stays on the current cell or moves down or right after applying an edit.

## Preview Word documents and edit text files

Open a Word `.docx` file up to 25 MiB from **Files** or a note link for a read-only preview. Lode also previews UTF-8 text, logs, and CSV or TSV files up to 2 MiB. CSV and TSV open in a grid. On desktop, choose **Edit source** on a supported local text attachment to edit the original text, including CSV and TSV. Lode keeps your draft if another app changes the file before you save.

For `.rtf` on desktop, enable [Document Preview](https://github.com/lode-notes/official-plugins/tree/main/lode-document-preview). Open an RTF attachment up to 4 MiB in **Files** to see formatted text and supported embedded images. Set default zoom and page width in the plugin settings. The preview does not open external links.

## Embed a local image

```markdown
![Map of the venue](Attachments/venue.png)
![[diagram.svg|400]]
```

Paths are relative to the note. `|400` requests a width of 400 pixels.

## Add a note cover

Run **Set note cover…** from the command palette and choose an image already in the project. The cover appears above the note title. Use **Reposition cover** to preview the crop, then **Save position** to keep it. **Change cover** picks a different image, and **Remove cover** clears the cover while keeping the attachment.

Lode stores the project-root image path and crop position in the note’s YAML frontmatter:

```yaml
lode-cover:
  image: /Attachments/Venue%20photo.jpg
  x: 50
  y: 30
```

Position values are percentages: `0` aligns to the left or top, `50` centers the image, and `100` aligns to the right or bottom. Cropping only affects the note header.

## Record audio

To attach a recording, run **Record audio** and allow microphone access. **Stop recording** saves the file and adds a playback link.

Use the desktop [Audio Transcription plugin](../workflows/audio-transcription.md) to turn a recording into a searchable transcript locally with Whisper.

## Read EPUB books

Use [Lode Reader](https://github.com/lode-notes/official-plugins/tree/main/lode-ebook-reader) to open DRM-free EPUB files from the project tree on compatible desktop and mobile builds. Filter chapter titles in **Contents** or select text and choose **Copy passage link** to cite it in a note. The reader remembers your place on this device. On compatible Lode builds, [Project Search](search.md) opens and highlights matches in book text.

Lode Reader also includes Markdown auto-scroll. Open a rendered note and start auto-scroll, then adjust the reading speed or mirror the text for a teleprompter. You can start paused or pause when you scroll manually. See [how to upgrade from standalone Auto-scroll Reading](../settings/plugins.md#upgrade-merged-plugins).

On a compatible desktop build, run **Lode Reader: Calibre Library**, choose **Connect Calibre library**, and select the folder containing `metadata.db`. Filter by title, author, series, or tag, then choose **Import and read** to copy a DRM-free EPUB to `Books/Calibre`. Lode reads the Calibre library without modifying it. Any saved reading position or passage link refers to the project copy.

## Choose where attachments are saved

When moving a note, choose **Move attachments used only by this note and update links** in the move prompt to move its exclusive attachments along with it. Attachments shared with other notes stay where they are.

In **Settings → Project files → Attachments**, choose **Beside the note**, **In an Attachments subfolder beside the note**, or **In one shared project folder**. This changes where new files go in the current project. Existing files stay put.

Turn on **Use a subfolder for each note** to append `{note-name}` to the chosen location. With the shared `Attachments` folder, `Meeting notes.md` saves new files in `Attachments/Meeting notes/`. If two notes have the same filename, they share that subfolder when using the same base location. If the filename without `.md` can’t be used as a portable folder name, Lode uses the chosen location directly. Turning the setting off or renaming a note does not move existing attachments.

## Find missing or duplicate attachments

Run **Attachment inspector → Check now** to find broken embeds, byte-identical images, and files with no resolved links from scanned notes. Click a result to open the note or file. The offline scan is read-only. Each project defaults to **Manual only**. Schedule scans from one minute to one hour while it is open.

Choose **Run project health check** from Ctrl+K to check local Markdown and Canvas links and find byte-identical or potentially unused attachments. Open files directly from the report. For eligible duplicates, choose **Review consolidation**. For a file with no references in the scan, check how it is used and choose **Preview archive** if you want to move it to **Archive**. The unused report excludes Canvas, Bases, CSV, transcripts, and recordings with paired transcripts. [Repair broken links](links.md#repair-broken-links)

Run **Consolidate duplicate attachments** to keep one copy. Review affected files first. Lode updates references and moves duplicates to **Lode Trash**. Consolidation skips Canvas, Bases, CSV, and paired recordings and transcripts. An unlinked file can still be in use elsewhere.

## Inspect attachment storage

Run **Attachment Gallery** from the command palette for thumbnails, or **Largest Attachments** for a list. Both views let you switch between **Grid** and **Details**, sort by size or modified date, and filter by size or date range. Open **Largest Attachments** from a folder’s context menu to scan just that folder and its subfolders.

Choose **File Info** from Files, a tab menu, or an attachment result to see its containing folder, exact size, dates, and read-only status. Choose **Calculate SHA-256** if you need to compare the file with a known checksum. **Review archive** shows where an attachment would move before you apply the change.

---
title: Import & Capture
description: Scan documents and business cards, watch files for Markdown conversion, import note exports, and sync KOReader highlights with Lode.
sidebar:
  label: Import & Capture
---

Install and enable **Import & Capture** for your project from [Official plugins](../settings/plugins.md#downloadable-official-plugins). It combines Import Inbox, Project Importer, and Loose Files. Version 0.6.0 and later also includes [KOReader highlight sync](reading-highlights.md).

If you installed Import Inbox before, update it to keep your rules and import history. Once the replacement is available for your build, disable duplicate standalone plugins. Choose external folders again to grant access to the updated release.

## Scan documents and business cards

Import & Capture 0.4.0 adds **Scan into current note**. Open a Markdown note for editing, then run the command from the palette or editor menu. Choose existing photos or tap **Take photo** on a compatible mobile build. Adjust the corners, rotate or clean up each page, and order the pages before selecting **Attach PDF to note**. The scanner saves an image-only PDF beside the note and inserts a link.

Choose **Business card** to save a linked contact note with the cleaned photo. Use **Recognize card text** to suggest fields, then review or enter them before saving. First use may download OCR language files. Recognition runs on the device.

## Watch files with Import Inbox

The inbox is available on Windows, Linux, macOS, Android, and iPhone. On mobile, use **Choose files** to copy files into the inbox. Lode watches folders inside the local project and stops watching while the mobile app is suspended.

Run **Open Import Inbox** from the command palette and pick a folder in the project. Add PDFs, HTML, Markdown, text, CSV, TSV, or raster images. On desktop, you can also drop files into the folder or inbox. Lode watches the folder while the project is open.

### Set a conversion rule

**Conversion rules** match file types or filename prefixes and set destinations and OCR options. The first matching rule wins. Automatic preparation sends matching files straight to review.

### Review and save the note

Check the Markdown, metadata, filename, and destination. After a failed or canceled conversion, adjust the rule and choose **Retry this file**. [OCR](../import-export/pdf-and-ocr.md#recognize-text-with-ocr) may download language files on first use.

Import preserves the original and detects byte-identical copies after a rename. It normalizes line endings in Markdown and runs Clean Paste on other converted drafts. Unsaved review edits last only for the current project session.

In **Import Inbox settings**, choose **Unfinished files** to hide items already saved as notes and their duplicates, or sort the queue by file modification time.

When another tool delivers Markdown to the inbox, give each record a stable frontmatter value such as `import_record: "crm:ticket-42"`. Save the first delivery. Later files with the same ID offer **Open imported note** without overwriting your edits. Keep `lode_import_record` on the saved note after a rename. [Record ID format and delivery steps](https://github.com/lode-notes/official-plugins/tree/main/lode-import-inbox#retry-safe-markdown-imports).

## Migrate note exports

Run **Open Project Importer** to preview a note export and import it in batches. See [Project Importer formats and limits](https://github.com/lode-notes/official-plugins/tree/main/lode-import-inbox#project-importer).

## Browse external folders

On desktop, run **Browse folder beside editor**, choose an external folder, and approve read access. Pin folders for quick access, preview text and common images, or use **Import a Copy** to copy an external file into the project. To convert files arriving in Downloads or a scanner folder instead, choose **Watch external folder** in Import Inbox.

External watching reads files directly in the chosen folder and leaves originals untouched. **Stop watching external folder** clears the source. Remove the grant under **Project access → Saved external folders** if you also want to revoke access. Pick external folders again after a plugin update.

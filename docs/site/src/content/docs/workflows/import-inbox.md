---
title: Import Inbox for Markdown conversion
description: Watch a folder for PDFs, HTML, spreadsheets, text, or images and review conversions before saving Markdown notes.
sidebar:
  label: Import Inbox
---

**Platforms:** Windows, Linux, macOS, Android, and iPhone. On mobile, use **Choose files** to copy files into the inbox. Lode only watches folders inside the local project and stops watching while the app is suspended.

Install and enable **Import Inbox** for your project from [Official plugins](../settings/plugins.md#downloadable-official-plugins).

Run **Open Import Inbox** from the command palette and pick a folder in the project. Add PDFs, HTML, Markdown, text, CSV, TSV, or raster images. On desktop, you can also drop files into the folder or inbox. Lode watches the folder while the project is open.

## Set a conversion rule

**Conversion rules** match file types or filename prefixes and set destinations and OCR options. The first matching rule wins. Automatic preparation sends matching files straight to review.

## Review and save the note

Check the Markdown, metadata, filename, and destination. After a failed or canceled conversion, adjust the rule and choose **Retry this file**. [OCR](../import-export/pdf-and-ocr.md#recognize-text-with-ocr) may download language files on first use.

Import preserves the original and detects byte-identical copies after a rename. It normalizes line endings in Markdown and runs Clean Paste on other converted drafts. Unsaved review edits last only for the current project session.

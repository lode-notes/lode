---
title: Project Search for notes and attachments
description: Search notes, PDFs, and screenshots offline. Filter by phrase, folder, tag, property, or task.
sidebar:
  label: Project Search
---

Open **Search** in the project sidebar or press **Ctrl+Shift+F** (**⌘⇧F** on macOS). Selected text becomes the initial query. Lode searches file names, paths, Markdown, JSON Canvas cards, PDF text, and transcripts locally. For the current note only, use **Ctrl+F** (**⌘F** on macOS).

Use **Ctrl+K** (**⌘K** on macOS) and choose **Saved searches** to reopen a bookmarked Project Search or note search. The [command palette](../settings/keyboard-shortcuts.md) also finds files, folders, and tags by name and previews supported files as you browse.

## Start a search from the command palette

- **Search selection** looks for the active note’s selected text as a phrase.
- **Search current folder** searches the active file’s folder and its subfolders. For a file at the project root, it searches root-level files.
- **Search backlinks** fills in a `linksto:` filter for the active note. The folder and backlink commands add selected text when present.
- **Search titles**, **Search aliases**, **Search tasks**, **Search properties**, and **Search attachments** start queries with `file:`, `alias:`, `task:`, `[property]`, and `ext:` respectively. Type over the highlighted example value to start searching.

The queries open in Project Search for editing and run offline. Run **Find orphan notes**, **Find notes with no outgoing links**, or **Find duplicate titles** to browse and open audit results in the palette. Orphans have no resolved links to or from another note. The outgoing check looks for resolved links to other notes. Duplicate titles match Markdown filenames, ignoring case and the `.md` extension.

## Find and Replace

Open **Find and Replace** from the formatting toolbar or command palette, or press **Ctrl+H** (**⌘⌥F** on macOS). In **Look in**, choose **Current note**, **Entire project**, or **Folder**. Folder searches can include subfolders. Enter literal text to match anywhere in Markdown, including frontmatter and code. Use **Match case** and **Whole words** to control what matches. Leave **Replace with** blank to remove matches.

In the current note, use **Find next** and **Find previous** to browse matches, or click the excerpt to go to it. Replace the current match or replace all matches in the note. Use the editor’s Undo to revert a note replacement.

For a folder or the entire project, use **Find all** to list matching notes. In a local project, choose **Preview changes** to review the before and after text for each matching note. Uncheck any notes to skip, then apply the change. Previous versions are available in File Recovery. [Undo a project-wide change](file-recovery.md#undo-a-project-wide-change)

## Search syntax by example

Try `path:Writing/ clipboard` in the sample project. It finds “clipboard” in notes under `Writing/`.

![The Search tab is selected in the project sidebar. Results show two highlighted matches in Wiki links.md.](../../../assets/screenshots/vault-search.webp)

| Find | Query |
| --- | --- |
| A phrase, excluding drafts | `"release checklist" -draft` |
| Markdown files tagged `#work` in Projects | `path:Projects/ file:*.md tag:#work` |
| Notes with an alias or files by extension | `alias:Roadmap` or `ext:pdf` |
| Notes that link to a file and contain a word | `linksto:"Projects/Roadmap.md" review` |
| Two words in the same block | `block:(contact email)` |
| Headings or incomplete tasks | `heading:Decisions` or `task-todo:invoice` |
| Text inside registered plugin Markdown syntax | `syntax:"example term"` |
| YAML properties with a range or alternatives | `[status:Active OR Draft] [effort:<5]` |
| Regular expression, ignoring case | `content:/ticket-\d+/i` |

Click a result excerpt to jump to the match or PDF page. **Search syntax and options** shows how Lode parsed the query. Bookmark it to reuse it, or embed it in a note:

````markdown
```query
tag:#work task-todo:invoice
```
````

## Find text in images, scans, and recordings

- Choose **Set up OCR** to index screenshots and scanned PDFs. See [OCR setup](../import-export/pdf-and-ocr.md#recognize-text-with-ocr).
- Put a UTF-8 `.vtt` or `.srt` transcript beside its recording, for example `Interview.wav.vtt` beside `Interview.wav`. Click a result to seek to its timestamp.
- Use **Refresh search index** if edits to closed notes or attachments outside Lode don't appear. Edits in Lode are indexed as you type.

## Search by meaning with a local model

**Local semantic search → Search by meaning** ranks files by related passages. Run Ollama on this device with an embedding model such as `nomic-embed-text`. Lode sends the query and eligible passages to the local service and keeps embeddings in memory while the project is open. Keyword search doesn't require Ollama.

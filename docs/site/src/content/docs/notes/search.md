---
title: Project Search for notes and attachments
description: Search notes, PDFs, screenshots, and audio transcripts offline. Filter by phrase, folder, tag, property, or task.
sidebar:
  label: Project Search
---

Open **Search** in the project sidebar or press **Ctrl+Shift+F** (**⌘⇧F** on macOS). Selected text becomes the query. Lode searches file names, paths, Markdown, JSON Canvas cards, PDF text, and transcripts locally.

For a single note, choose **Find in note** on the top bar or press **Ctrl+F** (**⌘F** on macOS). Read view searches rendered text and skips nested note embeds. Editing views search Markdown.

Use **Ctrl+K** (**⌘K** on macOS) and choose **Saved searches** to reopen a bookmarked Project Search or note search. The [command palette](../settings/keyboard-shortcuts.md) also finds files, folders, and tags by name and previews supported files as you browse.

## Search inside Word, Excel, and PowerPoint

With Document Preview 0.2.0 and a compatible desktop build after v1.6.1, enable the [Document Preview official plugin](https://github.com/lode-notes/official-plugins/tree/main/lode-document-preview#search-word-excel-and-powerpoint) and grant attachment read access for your local project. Project Search can then find Word paragraphs (`.docx`), Excel cell values (`.xlsx`), and PowerPoint slide text (`.pptx`) offline. Click an excerpt to open and highlight it in a read-only text view. For example, try `ext:xlsx "quarterly budget"` to search only Excel workbooks.

In the plugin’s settings, choose which formats to index and how much surrounding text to show. Files larger than 32 MiB, password-protected files, and legacy Office formats are skipped.

## Read notes as a feed

In Project Search, select **Open as note feed**. The same action is available in the context menu for folders in Files, tags in Tags, and saved searches in Bookmarks. The feed renders matching Markdown notes in one scrollable, read-only view. A folder feed includes notes directly in that folder. Select a note title to open it for editing.

## Start a search from the command palette

- **Search selection** looks for the active note’s selected text as a phrase.
- **Search current folder** searches the active file’s folder and its subfolders. For a file at the project root, it searches root-level files.
- **Search backlinks** fills in a `linksto:` filter for the active note.
- **Search outgoing links** fills in a `linksfrom:` filter for the active note. The folder and link search commands add selected text when present.
- **Search titles**, **Search aliases**, **Search tasks**, **Search properties**, and **Search attachments** start queries with `file:`, `alias:`, `task:`, `[property]`, and `ext:` respectively. Type over the highlighted example value to start searching.

The queries open in Project Search for editing and run offline. Run **Find orphan notes**, **Find notes with no outgoing links**, or **Find duplicate titles** to browse and open audit results in the palette. Orphans have no resolved links to or from another note. The outgoing check looks for resolved links to other notes. Duplicate titles match Markdown filenames, ignoring case and the `.md` extension.

## Search across projects

On desktop, open the command palette and choose **All projects**. Choose **Choose parent folder…** to treat each immediate subfolder as a project and search all of its nested folders. Notes directly in the parent folder get their own group. Or use **Choose project folders…** to select the folders to search individually.

Type a word or phrase to search Markdown filenames, project-relative paths, and note text. Results are grouped by project. Select a result to open its note at the first text match. Lode may ask you to approve opening a project for editing the first time. Text search reads notes up to 2 MiB; larger notes can still match by name or path.

## Find and Replace

Open **Find and Replace** from the formatting toolbar or command palette, or press **Ctrl+H** (**⌘⌥F** on macOS). In **Look in**, choose **Current note**, **Entire project**, or **Folder**. Folder searches can include subfolders. Enter literal text to match anywhere in Markdown, including frontmatter and code. Use **Match case** and **Whole words** to control what matches. Leave **Replace with** blank to remove matches.

Enable **Regular expression** to match a pattern. Enter it without `/` delimiters; `^` and `$` match the start and end of lines. For example, find `^(?<label>Ticket) (\d+)$` and replace it with `$2: $<label>` to turn `Ticket 42` into `42: Ticket`. Use `$1`, `$2`, and so on for numbered groups, `$<name>` or `${name}` for named groups, `$&` for the whole match, and `$$` for a literal dollar sign. A group that exists but did not participate in the match inserts nothing.

In the current note, use **Find next** and **Find previous** to browse matches, or click the excerpt to go to it. Replace the current match or replace all matches in the note. Use the editor’s Undo to revert a note replacement.

For folder and project scopes, **Include globs** and **Exclude globs** narrow the notes that are searched. Enter comma-separated, case-sensitive paths relative to the project root using `/`. `*` matches within one path segment, `?` matches one character within a segment, and a `**` segment matches across folders. For example, include `Projects/**/*.md` and exclude `Projects/Archive/**`. A blank include list allows every note in the chosen scope. Exclusions take precedence.

For a folder or the entire project, use **Find all** to list matching notes. In a local project, choose **Preview changes** to review the before and after text for each matching note. Uncheck any notes to skip, then apply the change. Previous versions are available in File Recovery. [Undo a project-wide change](file-recovery.md#undo-a-project-wide-change)

## Search syntax by example

Use `lexical:bike` to find **bike** and **bikes** as whole words, without matching **motorbike**. `lexical:bikes` works in reverse. This covers common regular English plurals such as **cities** and **boxes**, not irregular forms. Use `lexical:(bike OR city)` to apply it to a group.

For Arabic, `lexical:احمد` also finds **أَحْمَد**. The matcher skips vowel marks and elongation strokes and groups common spelling variants, including forms of alef, yeh and kaf. Results highlight the original spelling. Use quotes for literal phrases or `/…/` for regular expressions, even inside a lexical group.

Try `path:Writing/ clipboard` in the sample project. It finds “clipboard” in notes under `Writing/`.

![The Search tab is selected in the project sidebar. Results show two highlighted matches in Wiki links.md.](../../../assets/screenshots/vault-search.webp)

| Find | Query |
| --- | --- |
| Words, phrases, and exclusions | `launch (review OR "next steps") -draft` |
| Markdown files tagged `#work` in Projects | `path:Projects/ file:*.md tag:#work` |
| Files directly in a folder, or at the project root | `folder:"Projects/Active"` or `folder:.` |
| Notes with an alias or files by extension | `alias:Roadmap` or `ext:pdf` |
| Notes that link to a file and contain a word | `linksto:"Projects/Roadmap.md" review` |
| Files linked from a reading list, filtered by tag and phrase | `linksfrom:"Research/Reading List.md" tag:#todo "field notes"` |
| Terms in the same line, block, or section | `line:(launch date)`, `block:(contact email)`, `section:(risks owners)` |
| Headings or tasks | `heading:Decisions`, `task-todo:invoice`, `task-done:review` |
| Text inside registered plugin Markdown syntax | `syntax:"example term"` |
| YAML values, ranges, or missing values | `[status:Active OR Draft] [effort:<5]`, `[due:>=2026-01-01]`, `[owner:null]` |
| Regular expression or exact case | `content:/ticket-\d+/i`, `match-case:NASA` |

`linksfrom:` follows direct links to files in the current project. Use the source note's project-relative path, including `.md`, or use a regular expression to match multiple source paths. For example, `linksfrom:/^Research\// ext:pdf` finds PDFs linked from notes in `Research` and its subfolders. Use `-linksfrom:/./` to find files that no other indexed note links to.

`folder:` matches the exact parent folder. Use `path:` when you want to include its subfolders. Exact folder and link path filters match equivalent Unicode spellings, such as an accented letter stored as one character or as a letter with a combining accent.

Click an excerpt to open the match or PDF page. **Search syntax and options** shows how Lode parsed the query and lets you include hidden folders. Sort by relevance, name, path, match count, or file date. Bookmark a query or embed it in a note.

Chinese, Japanese, and Korean searches find and highlight the text you type, even when there are no spaces around it. Relevance gives extra weight to matches that start and end at word boundaries. Matches inside longer words still appear.

````markdown
```query
tag:#work task-todo:invoice
```
````

## Reuse saved searches and subqueries

In Project Search, bookmark a query. In **Bookmarks**, select **Edit saved search** beside it, enter a name such as **Unread Sources**, and save. You can edit the query and its **Match case** setting in the same form.

| Find | Query |
| --- | --- |
| Results from Unread Sources that are under `Research/` | `saved:"Unread Sources" path:Research/` |
| Notes linking to any result of Unread Sources | `ext:md linksto:saved:"Unread Sources"` |
| Files linked from any note returned by Unread Sources | `linksfrom:saved:"Unread Sources"` |
| Notes linking to any file matched by a one-off query | `ext:md linksto:query:(path:Research/ tag:#unread)` |

Type `saved:`, `linksto:`, or `linksfrom:` in Project Search or a search tab to get name or note path suggestions. Use **↑** or **↓** and **Enter** to insert a suggestion. The Project Search **Add filter** menu also inserts `linksto:saved:` for you.

Names are case-insensitive and unique within the current project. The same syntax works in `query` and `query-blocks` fences. A subquery uses the surrounding search's hidden-folder filter; a named search uses its own saved **Match case** setting. Editing the saved query updates dependent searches. If you rename or remove a saved search, update references to its old name. Missing and circular references show an error.

## Open a search in its own tab

Choose **Open in Search Tab** from Project Search or from a `query` or `query-blocks` block. Opening a Project Search bookmark also opens a tab. Select any result to jump to its source.

Results update as the project changes. If the edited query is invalid, the tab shows the error and keeps the last successful results visible. Edits in the tab are temporary; they leave the original bookmark or query block unchanged.

## Collect matching blocks in a note

Choose **Insert → Insert block query** in an editing view, or run **Insert block query** from the command palette. Fill in any combination of **Tag**, **Contains text**, and **Source folder**. A block must match every field you fill in.

In Live Preview and Read view, the query shows one result per matching Markdown block, including separate rows for matches in the same note. Select a result to jump to its source. Results update when notes change and can include blocks from the note that holds the query. Hidden folders and query fences are skipped.

You can also write or edit the query in Markdown. This example collects decisions from the `Meetings` folder and its subfolders.

````markdown
```query-blocks
path:/^Meetings\// tag:#decision
```
````

`tag:#decision` and `#decision` look for an inline tag on the matching block. Use `OR`, quoted phrases, or `-` to combine filters, as in `(#decision OR #action) "launch plan" -draft`. Text terms in this example must match within the same Markdown block. File, link, and property filters apply to the note containing the block.

## Save query results as Markdown

Place the cursor inside a standalone `query`, `query-blocks`, `base`, or `dataview` code block and run **Create or refresh query snapshot** from the command palette. For example:

```query
tag:#decision
```

The command replaces the block with a Markdown list of matching files. Block searches include excerpts. Both searches skip the current note. A Base uses its first view, and Dataview supports `TABLE` and `LIST`. For a smaller snapshot, set a limit in the Base or Dataview query.

The results stay fixed until you run the same command with the cursor inside them. Refresh replaces any edits between the two hidden comments. Keep both comments to refresh later, or remove them in Source mode to keep just the Markdown. The opening comment contains the original query, so remove it before sharing if the query is private.

## Find text in images, scans, and recordings

- Choose **Set up OCR** to index screenshots and scanned PDFs. See [OCR setup](../import-export/pdf-and-ocr.md#recognize-text-with-ocr).
- Use [Audio Transcription](../workflows/audio-transcription.md) to generate a searchable transcript offline, or put an existing UTF-8 `.vtt` or `.srt` beside its recording. For `Interview.wav`, use `Interview.wav.vtt` or `Interview.vtt` if the base name is unique in that folder. Click a matching cue to seek to its timestamp.
- Use **Refresh search index** if edits to closed notes or attachments outside Lode don't appear. Edits in Lode are indexed as you type.

## Search by meaning with a local model

On desktop, run Ollama at `127.0.0.1:11434` with an embedding model such as `nomic-embed-text`. Enter a plain-text query with **Match case** off, then choose **Local semantic search → Search keywords and meaning**. Project Search shows filename and keyword matches while Ollama works, then adds up to 100 meaning matches to the same relevance-ranked list. If Ollama is unavailable, keyword results stay usable. Use regular Project Search for filters, quoted phrases, and other query syntax.

Lode stores a bounded cache of passage embeddings in its local app data. When you reopen a project, it reuses cached embeddings for unchanged passages and the same installed model version. Blank lines separate Markdown paragraphs for meaning search, so editing one paragraph can leave the others' embeddings reusable. The cache does not travel with the project.

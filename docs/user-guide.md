# Lode user guide

The [Lode documentation](site/src/content/docs/index.md) covers current app behavior. See [what’s new since v1.4.4](site/src/content/docs/start/whats-new.md) or use the [Windows smoke check](#windows-smoke-check) to verify a build.

## Lode Web Clipper

[Install the extension and save a page, selection, or highlight](site/src/content/docs/import-export/web-clipper.md).

## Project workflow

- [Open, move, and back up projects](site/src/content/docs/start/projects.md)
- [Edit Markdown, format notes, and use math or diagrams](site/src/content/docs/notes/editing.md)
- [Link notes and repair broken links](site/src/content/docs/notes/links.md)
- [Insert templates and open daily through yearly journal notes](site/src/content/docs/notes/templates-and-journal.md)
- [Browse, template, embed, or preview attachments](site/src/content/docs/notes/attachments.md)
- [Change the layout, typography, or theme](site/src/content/docs/settings/appearance-and-layout.md)
- [Change the interface language or control network activity](site/src/content/docs/settings/general.md)
- [Connect an external MCP client](site/src/content/docs/settings/plugins.md#connect-external-mcp-tools)
- [Use the command palette and keyboard shortcuts](site/src/content/docs/settings/keyboard-shortcuts.md)

## Project search

[Search notes, PDF text, and transcripts](site/src/content/docs/notes/search.md).

## Bases and Dataview

[Edit YAML properties, create Bases views, and run Dataview queries](site/src/content/docs/notes/properties-and-bases.md).

## Project-wide changes

- [Find and Replace](site/src/content/docs/notes/search.md#find-and-replace)
- [Move, rename, or archive selected files](site/src/content/docs/start/projects.md#move-rename-or-archive-selected-files)
- [Split or merge notes](site/src/content/docs/start/projects.md#split-or-merge-notes)
- [Run the project health check and consolidate duplicate attachments](site/src/content/docs/notes/attachments.md#find-missing-or-duplicate-attachments)
- [Undo a project-wide change](site/src/content/docs/notes/file-recovery.md#undo-a-project-wide-change)

## Tasks and Planning

Install and enable the [Tasks and Planning official plugin](https://github.com/lode-notes/official-plugins/tree/main/lode-tasks-planning) for your local project.

[Plan tasks, set dependencies, and embed task queries](site/src/content/docs/workflows/tasks.md).

## Flashcard Review

Install and enable the official plugin for a local project. [Create Markdown flashcards and review by tag](site/src/content/docs/workflows/flashcards.md).

## Import Inbox

Install and enable the official plugin for a local project. [Watch an import folder and configure conversion rules](site/src/content/docs/workflows/import-inbox.md).

## Reading Highlight Sync

Install and enable the official plugin for a local project. [Import KOReader highlights](site/src/content/docs/workflows/reading-highlights.md).

## Diagrams and equations

[Write equations and render Mermaid diagrams](site/src/content/docs/notes/editing.md#add-math-or-a-diagram).

## Visual Workspace

[Create and edit Canvas files, browse note graphs, or group notes by property](site/src/content/docs/workflows/visual-workspace.md).

## Project Git

[Review diffs, resolve Markdown conflicts, and schedule Git backups](site/src/content/docs/workflows/git.md).

## Project Publish

[Preview selected notes in your browser and export a searchable website](site/src/content/docs/import-export/publish.md).

## Offline Charts

[Chart a Markdown table, CSV, or TSV](site/src/content/docs/workflows/charts.md).

## PDF import and OCR

[Convert PDFs to Markdown, link highlights, and set up OCR](site/src/content/docs/import-export/pdf-and-ocr.md).

## Project Terminal

[Check desktop availability](site/src/content/docs/settings/plugins.md#project-terminal).

## Plugin SDK

- [Install plugins and manage project access](site/src/content/docs/settings/plugins.md)
- [Build a plugin](site/src/content/docs/settings/build-a-plugin.md)
- [Pack the SDK](../packages/plugin-sdk/README.md)
- [Host a catalog](../templates/github-catalog/README.md)

## Windows smoke check

Use a disposable project and a fresh app profile. Test offline where the feature supports it.

1. Open **Sample project**. Follow a wiki link, open Backlinks, and search for `clipboard`. In the palette, use `#` to jump to a heading.
2. Open a folder containing nested notes and an image. Create a note, edit it, switch away immediately, and check the saved bytes. Rename it and verify its links. Open the image in the attachment pane and as an embed.
3. Edit a dirty note from another app. Compare the conflict, keep your draft, and check File Recovery. Create a daily note and verify the configured path and template.
4. Move a heading with descendants from Outline and undo it. Nest and reorder list items in Live Preview. Use **Find in note** in an editing view and in Read.
5. Bookmark a file, heading, and search. Reopen each from Bookmarks. Switch projects to check that bookmarks stay scoped to their project.
6. Change theme colors, a heading color, and typography. Resize a sidebar, enable a stacked split, and add a custom command button. Restart and check that the changes persist. Disable interface animations and dialog blur in **Settings → General → Performance** and test system reduced motion.
7. Paste rich text containing headings, a list, and a table. Check the Markdown in Source. Import a text PDF in Paste Lab and cancel a longer import. In a fresh profile, import a mixed text and scanned PDF, then run **Re-OCR all pages** offline after setup. Check page order, progress, and that canceling creates no note.
8. Build the [plugin starter](../templates/github-plugin/README.md) with `npm ci` and `npm test`. Install it and approve it in the disposable project, then change its settings. Check that the command runs there and is unavailable in a second project or with `--safe-mode`. Remove the package and verify that it leaves **Installed**. With a test catalog, check cards with and without a screenshot.
9. Use **Attachment inspector → Check now** on a broken embed, a duplicate image, and an unreferenced file. Set a one-minute schedule, add the missing image, and check that the result clears. Verify that findings and settings are per project.
10. Chart a note table and a project CSV. Edit each source and verify its chart refreshes and survives app restart. Open a `.canvas` with Markdown and file cards. Test pan, zoom, Fit, an embed, and opening a file card. Open both graphs and group notes by `status` on a property board.
11. With a project open, launch the Lode executable again. Open a different folder from the new window’s project picker and verify that the original project and tabs are still open. In the original project picker, choose **Open current project in new window**. Open different notes in the two windows, then verify that an edit saved in one window becomes visible when the other opens that note. Close the extra windows and check that the original stays open.

See [desktop checks](platform-compatibility.md#manual-desktop-checks) and [mobile checks](mobile.md#device-smoke-check).

## Release milestones

- [Release builds and platform packaging](release-builds.md)
- [Sync acceptance and protocol](lode-sync.md)
- [On-demand engine packaging](on-demand-features.md)

For performance comparisons with Obsidian, use the same machine and a copy of the same project. Record app versions, installer size, cold startup to a usable note, idle memory for the process tree, and rich paste latency with identical clipboard input. Repeat each measurement.

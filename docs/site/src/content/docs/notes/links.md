---
title: Wiki links, backlinks, and Markdown embeds
description: Link to Markdown notes, headings, and blocks. Use backlinks, embed notes, or repair broken links in Lode.
sidebar:
  label: Links and backlinks
---

Type `[[` and a note name or alias. Press **Enter** or **Tab** to accept a suggestion. Type `#` after a note name to list its headings, or type `[[#` to link within the current note. In a writable project, follow a broken wiki link to create the missing note.

While editing, run **Insert link from project** from **Ctrl+K** (**⌘K** on macOS). Search by note name, alias, or path, then choose **Whole note**, **Heading**, or **Block**. Choose a **Markdown link**, **Wiki link**, or **Wiki embed** and edit the display text. The picker uses the editor selection as the starting display text. The block picker lists blocks with an existing `^block-id`.

| To… | Write… |
| --- | --- |
| Link to a note by name | `[[Roadmap]]` |
| Choose a folder and a label | `[[Planning/Roadmap\|the roadmap]]` |
| Link to a heading | `[[Roadmap#Milestones]]` |
| Link to a block | `[[Roadmap#^first-release]]` |
| Use a relative Markdown link | `[Roadmap](Planning/Roadmap.md)` |

Wiki links can use any unique ending of a project path. For example, `[[Planning/Roadmap]]` can open `Archive/Planning/Roadmap.md` even when another folder also contains a `Roadmap.md`. If the ending matches more than one file, add another folder to identify the target. In **Settings → Project files → Links**, choose **Shortest unique path** or **Full project path** for new wiki links inserted through suggestions or the project link picker.

For wiki links with folder paths, Lode checks the project root before the current note's folder. Use a leading slash (`[[/Planning/Roadmap]]`) to require a project-root match. Markdown links are relative to the current note unless they start with a slash.

Put a block ID at the end of its paragraph, such as `^first-release`. Add `!` to embed a note, heading, or block, as in `![[Roadmap#Milestones]]`. Previews expand up to three levels and show a link for circular or deeper embeds. See [image embeds](attachments.md).

Run **Search project blocks** or type `^first` in the command palette. Move through the matching IDs to preview each block and its note path. Press **Enter** to jump to the selected block.

When you follow `[[#^first-release]]`, Lode looks in the current note first. If the ID appears in just one other indexed note, Lode jumps there. If several notes match or indexing is incomplete, choose a result in the palette. Use `[[Roadmap#^first-release]]` to specify the note explicitly, including for embeds.

## Link to a note in another project

In Lode Desktop, open the destination project once. Use its folder name in a link such as `[[Reference::Field guide]]` or `[[Reference::/Manuals/Field guide#Setup|Setup guide]]`. Use the project-relative path when notes share a name. You can also open the destination note and run **Copy cross-project note link** from the command palette, then paste the link into the source note.

Lode looks for the project in your recent and favorite projects. Star a project to keep its folder name available after it leaves the recent list. To use a shorter or unique name, open the destination project and run **Set project link alias**. Aliases take precedence over folder names and are saved on this device. Project names and aliases are case-insensitive.

Follow the link to open the destination in a new project window. Lode may ask you to confirm the destination folder. If you move or rename the destination note, update links to it in other projects.

## Focus on one block

While editing, right-click a block and choose **Focus block**, or run **Focus block under cursor** from the command palette. In Reading view, the right-click action is available on list items and named blocks. Focusing a list item shows its nested items and hides the rest of the note. Use **Back to full note** to return, or **Edit in note** to resume editing at the block.

**Block backlinks** lists links and embeds that point directly to the focused block, including references from the same note. Select a result to jump to its source. **Copy block link** copies a Markdown link and adds a block ID to the source if it needs one.

## See what connects to a note

Open **Backlinks** in the note sidebar to see which notes link here. Each result shows the source note and the text around the link.

Run **Find unlinked mentions** from the command palette to open Backlinks and start scanning for text that mentions the current note. Select **Link mention** next to a match to add a link.

![Backlinks for Paste to Markdown, showing links from Start here and Wiki links.](../../../assets/screenshots/backlinks.webp)

**Outgoing** lists links from the current note. **Show local graph** lists up to 30 directly connected notes and shows which way the links point. For a graph view, use [Visual Workspace](../workflows/visual-workspace.md).

Run **Search backlinks** to start an editable Project Search for notes linking to the active note. Use **Find orphan notes** or **Find notes with no outgoing links** for a project-wide check. [Palette search commands](search.md#start-a-search-from-the-command-palette)

## Navigate note relationships

Add note links to frontmatter properties. Use `up` for parents, `down` for children, `prev` and `next` for a sequence, and `same` for peers. Lode shows the reverse relationship automatically, so a child with `up` also appears in its parent's **Children** list.

```yaml
---
up: '[[Field guide]]'
next: '[Chapter 3](Chapter%203.md)'
same:
  - '[[Chapter 2 exercises]]'
  - '[[Chapter 2 references]]'
relationship.cites: '[[Project handbook]]'
---
```

Quote links in YAML. Use a list for multiple links and the `relationship.` prefix for your own labels, such as `relationship.cites`. Custom links appear under their label on the source note and under **Incoming** with the same label on the destination note.

Select an ancestor or a sequence link above the note to open it. When there are several parents, the trail shows one route to a root. Run **Show note relationships** from the command palette or select **Relations** in the note sidebar to see all parents, expand the children tree, and find unresolved links. Relationships work offline and stay in your Markdown files.

In **Relations**, select **Show relationship graph** to put parents above the active note, children below, and references, peers, and sequence links to the side. Select a node to open its note. To add a relationship, choose its type and select **Connect note…**. **Create linked child** makes a note in the current note’s folder and writes the parent link into the new note. Both actions use the project’s configured relationship properties; **Reference** uses `relationship.references`.

## Repair broken links

Lode updates wiki links and relative Markdown links when you rename or move files in **Files**. Creating a note with a matching name can also add folders to existing wiki links so they keep pointing to their original targets. Use **Update links after file changes** in **Settings → Project files → Links** to control these edits.

To take a note’s attachments with it in a local project, choose **Move note**, select a destination, and check **Move attachments used only by this note and update links**. Review the paths before choosing **Move**. Lode puts those files beside the note and updates links for this move, even if automatic updates are off. Files referenced by other notes or canvases stay in place. If a name conflicts, choose another folder or uncheck the option.

Search for **Run project health check** to list broken links and open each source file. Choose **Repair link** on a finding, or run **Repair broken links** to pick a target yourself. Choose the replacement file and, if needed, a heading or block, then use **Review affected files** before applying. [Undo a project-wide change](file-recovery.md#undo-a-project-wide-change)

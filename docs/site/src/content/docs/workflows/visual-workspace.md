---
title: JSON Canvas, note graphs, and property boards
description: Create, edit, and embed JSON Canvas files, explore note links, or group notes by a YAML property in Visual Workspace.
sidebar:
  label: Visual Workspace
---

Install **Visual Workspace** from **Settings → Official plugins** and enable it for your project. It works offline on desktop and mobile.

## View or embed a Canvas

Open an existing `.canvas` file from **Files**, or search for its name in the command palette and choose **Open Canvas**. Lode displays it in a read-only preview.

Drag to pan, scroll to zoom, or choose **Fit** to frame the board. Scroll inside a Markdown card to read more text. Open a file card to go to its target.

Use **Copy embed link** or type `![[My canvas.canvas]]` to preview the saved Canvas in **Live Preview** or **Read**.

Full-size previews use GPU compositing for pan and zoom when the webview supports it. This is enabled by default in [Performance settings](../settings/appearance-and-layout.md#gpu-acceleration).

## Create or edit a Canvas

With Visual Workspace 0.2.0 or later, run **New Canvas** from the command palette or open an existing `.canvas` file. In its tab, select **Edit canvas**. Grant attachment write access to save changes.

Use the toolbar to add text cards, file cards, web links, or groups. Drag a card by its header, resize it from its edge, and connect cards using the side handles. Select a card or connection to edit its properties. Changes save to the `.canvas` file automatically. If the file changes outside the editor, save your draft as a new Canvas to keep both versions.

### Arrange, copy, and export cards

On compatible builds, use **Box select** or Ctrl-click (⌘-click on macOS) card headers. Choose an alignment, spacing, row, or grid and select **Arrange**. **Group selection** puts a frame around the cards; set a **Background image** on the group if needed. **Copy selected cards** and **Paste cards** work across boards in the same project and keep connections between copied cards.

Markdown cards can show a whole note or a heading or block. **Edit note → Save note** changes the original with note-edit access. **Convert to note** creates a Markdown file beside the board and keeps the card’s layout and connections. Undo restores the text card but leaves the created note. Media cards can play supported local audio and video.

Choose **Export PNG** for the full board or current viewport. **Mask text and images** leaves the shapes and connections while hiding their contents and labels. On compatible desktop builds, choose a destination in the Save dialog. On mobile, the image saves beside the board with attachment write access.

## Explore connections with the graph

Run **Open project graph** for the whole project or **Open local graph map** for the current note. Select a node to see its links. **Hops** sets the local graph's depth. **Color groups** takes [Project Search queries](../notes/search.md#search-syntax-by-example).

Enable **Attachments** to see Canvas boards and their links in the graph. A note's **Backlinks** panel lists each board that references it through a file card or a link in a text card. Select a board there to open it.

Approved plugins can add node colors and layouts under **Graph layout**. Plugin node colors override color groups. See the [plugin compatibility matrix](../settings/plugin-compatibility.md).

The graph toolbar shows **WebGL** when the accelerated renderer is active and **Canvas 2D** when using the fallback. Lode tries WebGL by default when the device and webview support it.

Enable **Unresolved links** on compatible builds to show missing note targets. Open **Display and forces** to change node size, edge thickness, arrowheads, or the force-directed layout. Bookmark the project graph, local graph, or a saved view to reopen it later.

On desktop, run **Open local graph beside** to pair the current editor with a graph tab. The graph follows the note in that editor; choosing a graph node opens it in the paired editor. Right-click a graph tab to change or remove the link.

## Retrace a session

With Visual Workspace 0.6.0 or later on a supported Lode build, choose **Open session map** in the command palette or graph toolbar. The map shows notes you visited in the current project. Indented branches show links you followed.

Select a note to preview the path to it, then choose **Reopen branch** to open those notes in order. Lode uses the usual tab limit. The map is kept in memory for the current project session and is cleared when you close or switch projects, close the window, or disable the plugin.

## Plot notes on an offline map

Visual Workspace 0.7.0 and later includes the former Bases Map plugin. In a saved or embedded Base, add a **Map** view and select the property with latitude and longitude. You can use other properties for marker labels and colors. See [configure map markers](../notes/properties-and-bases.md#plot-places-on-a-map).

## Group notes by a property

Run **Open note property board** and choose a [YAML property](../notes/properties-and-bases.md), such as `status`. A note with `status: In progress` appears in **In progress**. Use **Edit note properties** on the card to change its column.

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

## Explore connections with the graph

Run **Open project graph** for the whole project or **Open local graph map** for the current note. Select a node to see its links. **Hops** sets the local graph's depth. **Color groups** takes [Project Search queries](../notes/search.md#search-syntax-by-example).

Enable **Attachments** to see Canvas boards and their links in the graph. A note's **Backlinks** panel lists each board that references it through a file card or a link in a text card. Select a board there to open it.

Approved plugins can add node colors and layouts under **Graph layout**. Plugin node colors override color groups. See the [plugin compatibility matrix](../settings/plugin-compatibility.md).

The graph toolbar shows **WebGL** when the accelerated renderer is active and **Canvas 2D** when using the fallback. Lode tries WebGL by default when the device and webview support it.

## Retrace a session

With Visual Workspace 0.6.0 or later on a supported Lode build, choose **Open session map** in the command palette or graph toolbar. The map shows notes you visited in the current project. Indented branches show links you followed.

Select a note to preview the path to it, then choose **Reopen branch** to open those notes in order. Lode uses the usual tab limit. The map is kept in memory for the current project session and is cleared when you close or switch projects, close the window, or disable the plugin.

## Group notes by a property

Run **Open note property board** and choose a [YAML property](../notes/properties-and-bases.md), such as `status`. A note with `status: In progress` appears in **In progress**. Use **Edit note properties** on the card to change its column.

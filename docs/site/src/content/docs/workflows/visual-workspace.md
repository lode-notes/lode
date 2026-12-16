---
title: JSON Canvas, note graphs, and property boards
description: Edit and embed Canvas files, explore note links, or group notes by a YAML property in Visual Workspace.
sidebar:
  label: Visual Workspace
---

**Platforms:** Windows, Linux, macOS, Android, and iPhone.

Install **Visual Workspace** in **Settings → Official plugins**. It works offline.

## Make or embed a Canvas

Run **New canvas**, or open a `.canvas` file and choose **Edit canvas**. Add Markdown, file, or web-link cards. Use **Connect card** to join cards and **Save canvas** to write the JSON Canvas file. Dragging a group moves its cards with it.

Search the palette for a Canvas name and choose **Open Canvas**. While a Markdown note is focused, choose **Add note to Canvas** and the Canvas name to open its editor with a file card for that note. Select **Save canvas** to keep the card.

Use **Copy embed link** or type `![[My canvas.canvas]]` to preview the saved Canvas in **Live Preview** or **Read**. Drag to pan, scroll to zoom, or choose **Fit** to see the whole Canvas.

Canvas editors and full-size previews use GPU compositing for pan and zoom when the webview supports it. This is enabled by default in [Performance settings](../settings/appearance-and-layout.md#gpu-acceleration).

## Explore connections with the graph

Run **Open project graph** for the whole project or **Open local graph map** for the current note. Select a node to see its links. **Hops** sets the local graph's depth. **Color groups** takes [Project Search queries](../notes/search.md#search-syntax-by-example).

Approved v10 plugins can supply node colors and extra layouts. Choose a contributed layout in **Graph layout** or select **Default** for Lode's layout. Plugin node colors apply on top of Color groups. See the [plugin compatibility matrix](../settings/plugin-compatibility.md).

The graph toolbar shows **WebGL** when the accelerated renderer is active and **Canvas 2D** when using the fallback. Lode tries WebGL by default when the device and webview support it.

## Group notes by a property

Run **Open note property board** and choose a [YAML property](../notes/properties-and-bases.md), such as `status`. A note with `status: In progress` appears in **In progress**. Use **Edit note properties** on the card to change its column.

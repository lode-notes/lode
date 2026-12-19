---
title: JSON Canvas, note graphs, and property boards
description: View and embed Canvas files, explore note links, or group notes by a YAML property in Visual Workspace.
sidebar:
  label: Visual Workspace
---

Install **Visual Workspace** from **Settings → Official plugins** and enable it for your project. It works offline on desktop and mobile.

## View or embed a Canvas

Open an existing `.canvas` file from **Files**, or search for its name in the command palette and choose **Open Canvas**. Lode displays it in a read-only preview.

Drag to pan, scroll to zoom, or choose **Fit** to frame the board. Scroll inside a Markdown card to read more text. Open a file card to go to its target.

Use **Copy embed link** or type `![[My canvas.canvas]]` to preview the saved Canvas in **Live Preview** or **Read**.

Full-size previews use GPU compositing for pan and zoom when the webview supports it. This is enabled by default in [Performance settings](../settings/appearance-and-layout.md#gpu-acceleration).

## Explore connections with the graph

Run **Open project graph** for the whole project or **Open local graph map** for the current note. Select a node to see its links. **Hops** sets the local graph's depth. **Color groups** takes [Project Search queries](../notes/search.md#search-syntax-by-example).

Approved plugins can add node colors and layouts under **Graph layout**. Plugin node colors override color groups. See the [plugin compatibility matrix](../settings/plugin-compatibility.md).

The graph toolbar shows **WebGL** when the accelerated renderer is active and **Canvas 2D** when using the fallback. Lode tries WebGL by default when the device and webview support it.

## Group notes by a property

Run **Open note property board** and choose a [YAML property](../notes/properties-and-bases.md), such as `status`. A note with `status: In progress` appears in **In progress**. Use **Edit note properties** on the card to change its column.

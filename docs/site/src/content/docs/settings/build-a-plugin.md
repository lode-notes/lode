---
title: Build a plugin
description: Build, test, and install a Lode community plugin from the TypeScript starter, with or without an AI coding assistant.
---

Community plugins run in Lode on Windows, Linux, and macOS. You can build one for yourself and install it from a file without publishing it anywhere.

## Pick what your plugin does

| If you want to… | Use |
| --- | --- |
| Run an action from the command palette, such as creating a note from a template | A **command** |
| Show an interactive view with headings, text, and buttons | A **panel** |
| Clean up Markdown when you use smart paste | A **paste transform** |

## Start with a working example

1. Copy the [TypeScript plugin starter](https://github.com/lode-notes/lode/tree/main/templates/github-plugin) to its own folder. Install Node.js 22.13 or later, then run `npm ci` and `npm test` in that folder. The example builds into `dist/`.
2. Edit `manifest.json` to name the plugin and declare its capabilities. Edit `src/index.ts` to implement them. Follow `sdk/index.d.ts` for the API methods Lode actually supports. If you’re using a coding assistant, start with the [copy-paste prompt in the starter](https://github.com/lode-notes/lode/tree/main/templates/github-plugin#use-an-ai-coding-assistant).
3. Run `npm run check` and `npm test`. In a disposable desktop project, open **Settings → Community plugins → Install from file**, pick `dist/*.lode-plugin`, and enable it for that project. Try the new action and make sure it behaves as expected.

Start without permissions unless you need them. Reading and opening notes require `vault:read`; creating notes requires `vault:write`. Paste transforms only receive the Markdown being pasted, its source type, and plugin settings. See the [development guide](https://github.com/lode-notes/lode/blob/main/templates/github-plugin/DEVELOPMENT.md) for the full contract and examples.

## Share it when it’s ready

Keep your plugin in its own repository. Follow the [starter’s release instructions](https://github.com/lode-notes/lode/tree/main/templates/github-plugin#publish-a-plugin) to attach the package to a GitHub release, then [submit a listing](https://github.com/lode-notes/community-plugins#submit-a-plugin) if you want it to appear in the community store. To report an issue with the plugin API, use [Lode’s GitHub Issues](https://github.com/lode-notes/lode/issues).

# Obsidian plugin source ports

These source ports target Lode’s sandbox on desktop and with mobile opt-in. They use Lode’s declarative manifests, capability grants, and per-invocation adapters.

| Port | Upstream revision and adaptation |
| --- | --- |
| [Title Sync](title-sync/index.ts) | [Artem Sapegin and contributors](https://github.com/sapegin/obsidian-title-sync/tree/0d143b071d8efc9ed99aa55af9d9ff2eb38f671e). The `note-rename` hook passes a Markdown file value to `portVault(context).process`. This uses Lode’s conflict-checked note update. |
| [Case Formatter](case-formatter/index.ts) | [Dario Castellano, v1.0.1](https://github.com/dariocast/obsidian-case-formatter/tree/c94302abfdf3e9477f3c97120b00139080f57392). The four conversions use the v12 editor adapter. The manifest declares commands and static editor menu entries. Commands leave the note alone when there is no selection. Lode supplies the undo boundary. Sentence case uses punctuation and line boundaries in QuickJS. |

The upstream MIT notices are in each port’s directory. Keep the relevant notice with redistributed source or packages.

From the Lode checkout, run `npm ci --prefix templates/github-plugin` and `npm run check:plugin:ports`. This builds the ports with the starter and exercises their hooks against the native manifest and QuickJS runtime. Scripted replies verify exact reads and writes, no-op cases, stale writes, and denied access. The runner also checks the adapters and selection transactions against CodeMirror state.

To try a port in a disposable project, use a copy of the starter. Copy the desired port’s `manifest.json` over the starter manifest and set `src/index.ts` to `export { default } from './examples/ports/title-sync';` or `export { default } from './examples/ports/case-formatter';`. Run `npm ci` and `npm run build`. Import the resulting file under `dist/` through **Settings → Community plugins → Installed**.

- For **Title Sync**, approve vault read, modify, and background writes. Rename a note whose H1 matches its old filename and check the heading. Repeat with a custom H1 and deny background writes to exercise those cases.
- For **Case Formatter**, approve editor read and write. Select text in two places, including a backwards selection with `ß`. Invoke **UPPERCASE** from the command palette, check the selections, and undo once. Try the editor menu and repeat with editor write access denied.

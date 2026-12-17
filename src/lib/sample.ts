import { safeRelative } from './paths';

export const firstSampleNote = 'Start here.md';
const sampleNotes: Record<string, string> = {
  'Start here.md': `# Start here

This is an editable sample project. Each note is a Markdown file.

## Try the workspace

- Follow a wiki link like [[Writing/Paste to Markdown|Paste to Markdown]] to jump between notes.
- Use **Go to note** to open a note by name, or **Search** to find text across the project.
- Use **Backlinks** to see which notes link here.
- Select text on one line and use **Text color**, **Underline**, or other font controls in the formatting toolbar. You can also type \`[example]{green,u}\` in Markdown.

## Open your own notes

In the desktop app, choose **Open project** and select a folder. Your notes can still be opened in any text editor.
`,
  'Writing/Paste to Markdown.md': `# Paste to Markdown

Paste from a web page or rich-text editor with **Ctrl+V** (Windows/Linux) or **⌘V** (Mac). Lode converts the HTML to Markdown on your device.

| Rich text | Markdown |
| --- | --- |
| Headings and lists | Ready to edit |
| Links and inline code | Kept as Markdown |
| Tables and strikethrough | GitHub-flavored Markdown |

Paste a URL over selected text to make a link. Smart Paste also handles spreadsheet cells and images.

Use **Ctrl+Shift+V** (Windows/Linux) or **⌘⇧V** (Mac) to paste plain text. The right-click menu and Command palette also offer paste as table, code block, quote, or attachment.

Back to [[Start here]].
`,
  'Writing/Wiki links.md': `# Wiki links

Type \`[[Note title]]\` to link to a note. If names repeat, include the path from the project root. Use \`|\` to set the link label.

\`[[Writing/Paste to Markdown|Clipboard guide]]\`

Open [[Writing/Paste to Markdown|Clipboard guide]] or return to [[Start here]].
`,
  'Daily notes.md': `# Daily notes

Run **Open today’s note** in a writable project. Daily Notes creates or reopens the note in **Daily**.

## A starting point

- What needs your attention today?
- What do you want to remember?

Back to [[Start here]].
`,
};

export const sampleNoteStoragePrefix = 'lode.sample-notes.v1.';
export const sampleProjectStorageKey = 'lode.sample-project.v1';
export const sampleProjectRootKey = 'lode.sample-project-root.v1';
const sampleDateStoragePrefix = 'lode.sample-note-dates.v1.';

export type SampleEntry = { id: string; path: string } & (
  { kind: 'folder' } | { kind: 'note'; markdown: string; modifiedAt?: number }
);

export function loadSampleProject(useSavedNotes = true): SampleEntry[] {
  const defaults: SampleEntry[] = [
    ...['Writing', 'Archive'].map((path): SampleEntry => ({ id: path, path, kind: 'folder' })),
    ...Object.entries(sampleNotes).map(([path, markdown]): SampleEntry => ({ id: path, path, kind: 'note', markdown })),
  ];
  if (!useSavedNotes) return defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(sampleProjectStorageKey) ?? 'null') as SampleEntry[] | null;
    if (Array.isArray(saved)) {
      const byId = new Map(saved.map((entry) => [entry?.id, entry]));
      const entries = defaults.map((original) => {
        const entry = byId.get(original.id);
        if (!entry || typeof entry.path !== 'string' || !safeRelative(entry.path)) return original;
        if (original.kind === 'folder') return { ...original, path: entry.path };
        if (entry.kind !== 'note' || typeof entry.markdown !== 'string') return original;
        return { ...original, path: entry.path, markdown: entry.markdown,
          modifiedAt: Number.isFinite(entry.modifiedAt) ? entry.modifiedAt : undefined };
      });
      const paths = new Set(entries.map(({ path }) => path.toLowerCase()));
      if (paths.size === entries.length) return entries;
    }
    return defaults.map((entry) => {
      if (entry.kind === 'folder') return entry;
      const modifiedAt = Number(localStorage.getItem(sampleDateStoragePrefix + entry.path));
      return { ...entry, markdown: localStorage.getItem(sampleNoteStoragePrefix + entry.path) ?? entry.markdown,
        modifiedAt: modifiedAt > 0 && Number.isFinite(modifiedAt) ? modifiedAt : undefined };
    });
  } catch { return defaults; }
}

export function hasSavedSampleNotes() {
  return localStorage.getItem(sampleProjectStorageKey) !== null ||
    Object.keys(sampleNotes).some((path) => localStorage.getItem(sampleNoteStoragePrefix + path) !== null);
}

export function loadSampleProjectRoot() {
  try { return localStorage.getItem(sampleProjectRootKey); }
  catch { return null; }
}

export function loadSampleNotes() {
  return new Map(loadSampleProject().flatMap((entry) => entry.kind === 'note' ? [[entry.path, entry.markdown] as const] : []));
}

export function saveSampleProject(entries: SampleEntry[]) {
  localStorage.setItem(sampleProjectStorageKey, JSON.stringify(entries));
}

export function saveSampleNote(path: string, markdown: string) {
  const entries = loadSampleProject();
  const note = entries.find((entry) => entry.path === path);
  if (note?.kind !== 'note') throw new Error('This sample note moved in another window.');
  const modifiedAt = Date.now();
  if (localStorage.getItem(sampleProjectStorageKey) === null) {
    localStorage.setItem(sampleNoteStoragePrefix + path, markdown);
    try { localStorage.setItem(sampleDateStoragePrefix + path, String(modifiedAt)); }
    catch { /* The note was saved even if there is no room for its sort timestamp. */ }
  } else {
    note.markdown = markdown;
    note.modifiedAt = modifiedAt;
    saveSampleProject(entries);
  }
  return modifiedAt;
}

const sampleNotes: Record<string, string> = {
  'Start here.md': `# Start here

A space for notes, ideas, and the connections between them.

Edit these sample notes, or open a local folder to use your own notes and attachments.

> **Plain files, yours to keep.**\x20\x20
> Notes are Markdown files. Open them in any text editor.

## Find your way around

- Follow a wiki link like [[Writing/Paste to Markdown|Paste to Markdown]] to jump between notes.
- Use **Search** to find titles or note text.
- Use **Backlinks** to see which notes link here.

## Make it yours

In the sidebar, choose **Open project** and pick a folder.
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

export function hasSavedSampleNotes() {
  return Object.keys(sampleNotes).some((path) => localStorage.getItem(sampleNoteStoragePrefix + path) !== null);
}

export function loadSampleNotes() {
  return new Map(Object.entries(sampleNotes).map(([path, markdown]) => {
    try { return [path, localStorage.getItem(sampleNoteStoragePrefix + path) ?? markdown]; }
    catch { return [path, markdown]; }
  }));
}

export function saveSampleNote(path: string, markdown: string) {
  localStorage.setItem(sampleNoteStoragePrefix + path, markdown);
}

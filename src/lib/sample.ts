import { safeRelative } from './paths';
import { t } from './i18n.svelte';

export const firstSampleNote = 'Start here.md';
const sampleNotePaths = [firstSampleNote, 'Writing/Paste to Markdown.md', 'Writing/Wiki links.md', 'Daily notes.md'] as const;

function sampleNotes(): Record<(typeof sampleNotePaths)[number], string> {
  const pasteTitle = t('Paste to Markdown');
  const pasteLink = `[[Writing/Paste to Markdown|${pasteTitle}]]`;
  const clipboardLink = `[[Writing/Paste to Markdown|${t('Clipboard guide')}]]`;
  const startLink = `[[Start here|${t('Start here')}]]`;
  const back = t('Back to {startLink}.', { startLink });
  return {
    'Start here.md': `# ${t('Start here')}

${t('This is an editable sample project. Each note is a Markdown file.')}

## ${t('Try the workspace')}

- ${t('Follow a wiki link like {pasteLink} to jump between notes.', { pasteLink })}
- ${t('Use {go} to open a note by name, or {search} to find text across the project.', { go: `**${t('Go to note')}**`, search: `**${t('Search')}**` })}
- ${t('Use {backlinks} to see which notes link here.', { backlinks: `**${t('Backlinks')}**` })}
- ${t('Hover at the top of the editor for formatting tools like {color} and {underline}. You can also type {example} in Markdown.', { color: `**${t('Text color')}**`, underline: `**${t('Underline')}**`, example: '`[example]{green,u}`' })}

## ${t('Open your own notes')}

${t('In the desktop app, choose {openProject} and select a folder. Your notes can still be opened in any text editor.', { openProject: `**${t('Open project')}**` })}
`,
    'Writing/Paste to Markdown.md': `# ${pasteTitle}

${t('Paste from a web page or rich-text editor with {windowsShortcut} (Windows/Linux) or {macShortcut} (Mac). Lode converts the HTML to Markdown on your device.', { windowsShortcut: '**Ctrl+V**', macShortcut: '**⌘V**' })}

| ${t('Rich text')} | Markdown |
| --- | --- |
| ${t('Headings and lists')} | ${t('Ready to edit')} |
| ${t('Links and inline code')} | ${t('Kept as Markdown')} |
| ${t('Tables and strikethrough')} | ${t('GitHub-flavored Markdown')} |

${t('Paste a URL over selected text to make a link. Smart Paste also handles spreadsheet cells and images.')}

${t('Use {windowsShortcut} (Windows/Linux) or {macShortcut} (Mac) to paste plain text. The right-click menu and Command palette also offer paste as table, code block, quote, or attachment.', { windowsShortcut: '**Ctrl+Shift+V**', macShortcut: '**⌘⇧V**' })}

${back}
`,
    'Writing/Wiki links.md': `# ${t('Wiki links')}

${t('Type {example} to link to a note. If names repeat, include the path from the project root. Use {separator} to set the link label.', { example: '`[[' + t('Note title') + ']]`', separator: '`|`' })}

\`${clipboardLink}\`

${t('Open {clipboardLink} or return to {startLink}.', { clipboardLink, startLink })}
`,
    'Daily notes.md': `# ${t('Daily notes')}

${t('Run {command} in a writable project. {feature} creates or reopens the note in {folder}.', { feature: t('Daily Notes'), command: `**${t('Open today’s note')}**`, folder: '**Daily**' })}

## ${t('A starting point')}

- ${t('What needs your attention today?')}
- ${t('What do you want to remember?')}

${back}
`,
  };
}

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
    ...Object.entries(sampleNotes()).map(([path, markdown]): SampleEntry => ({ id: path, path, kind: 'note', markdown })),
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
    sampleNotePaths.some((path) => localStorage.getItem(sampleNoteStoragePrefix + path) !== null);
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

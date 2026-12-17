import type { CommunityHostContextV7, CommunityHostContextV12, CommunityNoteOperationsV14, PluginFileInfo,
  PluginFrontmatter, PluginJson, PluginProjectStorage } from './index';

export type PortFile = { readonly path: string };
type ProjectMarkdown = { notes: Pick<CommunityHostContextV7['notes'], 'read' | 'create' | 'update' | 'page'> };

/** Build an invocation-local file value, for example from a Lode note event. */
export function portFile<Kind extends PluginFileInfo['kind']>(path: string, kind: Kind) {
  if (path !== '' || kind !== 'folder') path = projectPath(path);
  const slash = path.lastIndexOf('/');
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  const hasExtension = kind !== 'folder' && dot > 0;
  return {
    path, kind, name, parent: slash < 0 ? '' : path.slice(0, slash),
    basename: hasExtension ? name.slice(0, dot) : name,
    extension: hasExtension ? name.slice(dot + 1) : '',
  };
}

/** Keep path-based application code portable across the desktop and mobile sandbox. */
export function projectPath(...parts: string[]) {
  const path = parts.join('/');
  if (/[\\:\x00-\x1f]/u.test(path) || path.split('/').some((part) => !part || part.startsWith('.'))) {
    throw new Error('Use a visible path relative to the project.');
  }
  return path;
}

/** An async substitute for a subset of Node's fs/promises text operations. */
export function projectMarkdown({ notes }: ProjectMarkdown) {
  return {
    readFile: (path: string) => notes.read(projectPath(path)),
    createFile: (path: string, text: string) => notes.create(projectPath(path), text),
    updateFile: (path: string, expected: string, text: string) => notes.update(projectPath(path), expected, text),
  };
}

/** Build file and folder operations inside a command, panel, or lifecycle hook. */
export function portVault(context: ProjectMarkdown & Pick<CommunityHostContextV7, 'files'>) {
  const io = projectMarkdown(context);
  const describe = (info: PluginFileInfo) => ({ ...info, ...portFile(info.path, info.kind) });
  const getRoot = () => portFile('', 'folder');
  const getAbstractFileByPath = async (path: string): Promise<ReturnType<typeof describe> | null> => {
    if (path === '') return getRoot();
    const info = await context.files.stat(projectPath(path));
    return info ? describe(info) : null;
  };
  // A concurrent edit rejects the write. The callback runs once per call.
  const process = async ({ path }: PortFile, transform: (text: string) => string) => {
    const before = await io.readFile(path);
    const after = transform(before);
    if (after !== before) await io.updateFile(path, before, after);
    return after;
  };
  return {
    async getMarkdownFiles(offset?: number, limit?: number) {
      return (await context.notes.page(offset, limit)).map((note) => ({ ...note, ...portFile(note.path, 'note') }));
    },
    getRoot,
    getAbstractFileByPath,
    async getFileByPath(path: string) {
      const file = await getAbstractFileByPath(path);
      return file && file.kind !== 'folder' ? file : null;
    },
    async getFolderByPath(path: string) {
      const folder = await getAbstractFileByPath(path);
      return folder?.kind === 'folder' ? folder : null;
    },
    async listChildren(path = '', offset?: number, limit?: number) {
      return (await context.files.list(path ? projectPath(path) : '', offset, limit)).map(describe);
    },
    read: ({ path }: PortFile) => io.readFile(path),
    cachedRead: ({ path }: PortFile) => io.readFile(path),
    async create(path: string, text: string) {
      const note = await io.createFile(path, text);
      return { ...note, ...portFile(note.path, 'note') };
    },
    async modify(file: PortFile, expectedOrText: string, text?: string) {
      if (text === undefined) await process(file, () => expectedOrText);
      else await io.updateFile(file.path, expectedOrText, text);
    },
    async append(file: PortFile, text: string) {
      await process(file, (before) => before + text);
    },
    process,
  };
}

type PortAppContext = Pick<CommunityHostContextV7, 'notes' | 'workspace' | 'graph' | 'files'>;
type PortNoteLookup = Pick<CommunityNoteOperationsV14, 'resolveLink' | 'readFrontmatter' | 'updateFrontmatter'>;
type PortAppV14Context = Omit<PortAppContext, 'notes'> & { notes: CommunityNoteOperationsV14 };

/** Run a frontmatter transform inside the current invocation, then commit against the original note. */
export function portFrontmatter(notes: Pick<PortNoteLookup, 'readFrontmatter' | 'updateFrontmatter'>) {
  return async ({ path }: PortFile, transform: (data: PluginFrontmatter) => void | Promise<void>) => {
    path = projectPath(path);
    const { expected, data } = await notes.readFrontmatter(path);
    const before = JSON.stringify(data);
    await transform(data);
    if (JSON.stringify(data) !== before) await notes.updateFrontmatter(path, expected, data);
  };
}

function portAppBase(context: PortAppContext) {
  const vault = portVault(context);
  const workspace = context.workspace;
  const noteFile = (path: string | null) => path ? portFile(path, 'note') : null;
  const getTargetEntry = async (): ReturnType<typeof vault.getAbstractFileByPath> => {
    const { targetNote, targetPath } = await workspace.getContext();
    if (targetNote) return noteFile(targetNote);
    return targetPath == null ? null : vault.getAbstractFileByPath(targetPath);
  };
  return {
    vault,
    fileManager: {
      renameFile: ({ path }: PortFile, to: string) => context.files.move(projectPath(path), projectPath(to)),
      trashFile: ({ path }: PortFile) => context.files.trash(projectPath(path)),
    },
    metadataCache: {
      getFileCache: ({ path }: PortFile) => context.notes.metadata(projectPath(path)),
      getNeighbors: ({ path }: PortFile) => context.graph.neighborhood(projectPath(path)),
      async getBacklinksForFile({ path }: PortFile) {
        const result = await context.graph.neighborhood(projectPath(path));
        return { ...result, neighbors: result.neighbors.filter(({ direction }) => direction !== 'outgoing') };
      },
    },
    workspace: {
      async getActiveFile() { return noteFile((await workspace.getContext()).activeNote); },
      getTargetEntry,
      async getTargetFile() {
        const target = await getTargetEntry();
        return target && target.kind !== 'folder' ? target : null;
      },
      async getLeaf(pane?: number) {
        const layout = await workspace.layout();
        const index = pane ?? layout.focusedPane;
        const leaf = layout.panes[index];
        if (!leaf) return null;
        return {
          index, ...leaf,
          openFile: ({ path }: PortFile) => workspace.apply({ type: 'open', pane: index, path: projectPath(path) }),
          focus: () => workspace.apply({ type: 'focus', pane: index }),
        };
      },
      openFile: ({ path }: PortFile) => context.notes.open(projectPath(path)),
      openModal: workspace.openModal,
    },
  };
}

/** Adapt a path-based subset of Obsidian's App APIs inside a command or panel. */
export function portApp(context: PortAppV14Context): ReturnType<typeof portAppV14>;
export function portApp(context: PortAppContext): ReturnType<typeof portAppBase>;
export function portApp(context: PortAppContext | PortAppV14Context) {
  return 'resolveLink' in context.notes ? portAppV14(context as PortAppV14Context) : portAppBase(context);
}

function portAppV14(context: PortAppV14Context) {
  const app = portAppBase(context);
  return {
    ...app,
    fileManager: { ...app.fileManager, processFrontMatter: portFrontmatter(context.notes) },
    metadataCache: {
      ...app.metadataCache,
      getFileCache: ({ path }: PortFile) => context.notes.metadata(projectPath(path)),
      async getFirstLinkpathDest(target: string, sourcePath: string) {
        const destination = await context.notes.resolveLink(sourcePath === '' ? '' : projectPath(sourcePath), target);
        return destination ? portFile(destination.path, destination.kind) : null;
      },
    },
  };
}

/** Store JSON data per project using the storage:project grant. */
export function portData(storage: PluginProjectStorage, key = 'data') {
  return {
    async loadData(): Promise<PluginJson> {
      const value = await storage.get(key);
      return value === null ? null : JSON.parse(value);
    },
    saveData: (value: PluginJson) => storage.set(key, JSON.stringify(value)),
  };
}

export interface PortEditorPosition { line: number; ch: number }
type PortEditorRange = { from: PortEditorPosition; to?: PortEditorPosition };
type PortEditorSelection = { anchor: PortEditorPosition; head?: PortEditorPosition };

/** Create synchronous editor reads over an editor snapshot and an async write transaction. */
export async function portEditor(editor: CommunityHostContextV12['editor']) {
  const snapshot = await editor.snapshot();
  if (!snapshot) return null;
  const { markdown, ranges, mainIndex } = snapshot;
  const document = editorCoordinates(markdown);
  const main = ranges[mainIndex];
  const from = Math.min(main.anchor, main.head);
  const to = Math.max(main.anchor, main.head);
  const replace = (text: string, from: number, to: number) => editor.applyTransaction([{
    from, to, insert: text.replace(/\r\n?/g, '\n'),
  }]);
  const setSelections = (selections: readonly PortEditorSelection[], mainIndex = 0) => editor.applyTransaction([], {
    ranges: selections.map(({ anchor, head = anchor }) => ({
      anchor: document.posToOffset(anchor), head: document.posToOffset(head),
    })),
    mainIndex,
  });
  return {
    path: snapshot.path,
    mainIndex,
    getValue: () => markdown,
    getLine: (line: number) => document.lines[line],
    lineCount: () => document.lines.length,
    lastLine: () => document.lines.length - 1,
    getSelection: () => markdown.slice(from, to),
    somethingSelected: () => ranges.some(({ anchor, head }) => anchor !== head),
    getCursor: (side: 'from' | 'to' | 'anchor' | 'head' = 'head') =>
      document.offsetToPos({ from, to, anchor: main.anchor, head: main.head }[side]),
    getRange: (from: PortEditorPosition, to: PortEditorPosition) =>
      markdown.slice(document.posToOffset(from), document.posToOffset(to)),
    listSelections: () => ranges.map(({ anchor, head }) => ({
      anchor: document.offsetToPos(anchor), head: document.offsetToPos(head),
    })),
    offsetToPos: document.offsetToPos,
    posToOffset: document.posToOffset,
    setCursor: (position: PortEditorPosition | number, ch = 0) =>
      setSelections([{ anchor: typeof position === 'number' ? { line: position, ch } : position }]),
    setSelection: (anchor: PortEditorPosition, head?: PortEditorPosition) => setSelections([{ anchor, head }]),
    setSelections,
    setValue: (text: string) => replace(text, 0, markdown.length),
    replaceSelection(text: string) {
      const insert = text.replace(/\r\n?/g, '\n');
      const cursor = from + insert.length;
      const shift = (offset: number) => offset < to ? offset : offset + cursor - to;
      return editor.applyTransaction([{ from, to, insert }], {
        ranges: ranges.map(({ anchor, head }, index) => index === mainIndex
          ? { anchor: cursor, head: cursor }
          : { anchor: shift(anchor), head: shift(head) }),
        mainIndex,
      });
    },
    replaceRange: (text: string, from: PortEditorPosition, to = from) =>
      replace(text, document.posToOffset(from), document.posToOffset(to)),
    async transaction(transaction: {
      changes?: readonly (PortEditorRange & { text: string })[];
      selection?: PortEditorRange;
      selections?: readonly PortEditorRange[];
      mainIndex?: number;
    }) {
      const changes = (transaction.changes ?? []).map(({ from, to = from, text }) => ({
        from: document.posToOffset(from), to: document.posToOffset(to), insert: text.replace(/\r\n?/g, '\n'),
      })).sort((a, b) => a.from - b.from);
      const selections = transaction.selection ? [transaction.selection] : transaction.selections;
      if (!selections) {
        if (changes.length) await editor.applyTransaction(changes);
        return;
      }
      let cursor = 0;
      let text = '';
      for (const { from, to, insert } of changes) {
        text += markdown.slice(cursor, from) + insert;
        cursor = to;
      }
      const result = editorCoordinates(text + markdown.slice(cursor));
      return editor.applyTransaction(changes, {
        ranges: selections.map(({ from, to = from }) => ({
          anchor: result.posToOffset(from), head: result.posToOffset(to),
        })),
        mainIndex: transaction.mainIndex ?? 0,
      });
    },
  };
}

function editorCoordinates(text: string) {
  const lines = text.split('\n');
  const starts = [0];
  for (let index = 1; index < lines.length; index++) {
    starts.push(starts[index - 1] + lines[index - 1].length + 1);
  }
  return {
    lines,
    posToOffset({ line, ch }: PortEditorPosition) {
      if (!Number.isInteger(line) || !Number.isInteger(ch) || line < 0 || line >= lines.length
          || ch < 0 || ch > lines[line].length) throw new RangeError('Position is outside the editor text.');
      return starts[line] + ch;
    },
    offsetToPos(offset: number): PortEditorPosition {
      if (!Number.isInteger(offset) || offset < 0 || offset > text.length) throw new RangeError('Offset is outside the editor text.');
      let low = 0;
      let high = starts.length;
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (starts[middle] > offset) high = middle;
        else low = middle;
      }
      return { line: low, ch: offset - starts[low] };
    },
  };
}

/** Use from a trusted desktop view's own click handler when porting Electron clipboard writes. */
export async function copyText(text: string) {
  await navigator.clipboard.writeText(text);
}

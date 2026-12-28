import type { PluginCleanup, PluginPermission } from '@lode/plugin-sdk';
import { save } from '@tauri-apps/plugin-dialog';
import { open } from '@tauri-apps/plugin-fs';
import { mediaKind } from './attachments';
import type { GraphBookmark } from './bookmarks';
import { frontmatter, noteProperties } from './frontmatter';
import { t } from './i18n.svelte';
import { canvasByteLimit, parseCanvas } from './json-canvas';
import { findHeading, headingLinkFragments, noteBlocks, noteOutline, prepareMarkdownNote, renderMarkdown, replaceEmbeddedBlock } from './markdown';
import { mobileApp } from './mobile';
import { canvasEmbedLink, fileName, isMarkdown, linkFragment, noteTitle, parentPath, safeRelative } from './paths';
import { withMarkdownSyntax } from './plugin-markdown';
import type { VaultLink } from './paths';
import { withPluginSignal } from './plugin-signal';
import { buildProjectGraph } from './project-graph';
import type { GraphColorContribution, GraphLayoutContribution } from './project-graph';
import { VaultSearchClient } from './search-client';
import { parseSearch } from './search-query';
import { imageType, writeBytes } from './vault';
import type { DesktopVault } from './vault';
import { editorText, type Workspace } from './workspace.svelte';

export type CanvasMount = (root: HTMLElement, context: {
  path: string;
  signal: AbortSignal;
  embedded: boolean;
  open(path: string, subpath?: string): void;
  navigate(link: VaultLink): void;
  copy?(text: string): void;
  onLayout?(): void;
}) => void | PluginCleanup;

type Watch = <T>(read: () => T, listen: (value: T) => void) => PluginCleanup;
type GraphAppearance = { colors: readonly GraphColorContribution[]; layouts: readonly GraphLayoutContribution[]; hardwareAcceleration: boolean };
type GraphIndex = { indexing: boolean; busy: boolean; missed: number;
  build(operation: AbortSignal, includeUnresolved?: boolean): ReturnType<typeof buildProjectGraph> };
type SearchMatches = (query: string, operation: AbortSignal) => Promise<string[]>;
type CanvasFiles = { files: readonly string[]; revision: number };

/** Data and platform operations for the official Visual Workspace package. */
export function visualWorkspaceAccess(model: Workspace, vault: DesktopVault, signal: AbortSignal, watch: Watch,
  check: (permission: PluginPermission) => void, dispose: (cleanup: PluginCleanup) => PluginCleanup,
  appearance: () => GraphAppearance, refresh: () => Promise<void>,
  openFile: (path: string) => Promise<boolean>, openTag: (tag: string) => void,
  bookmarkGraph: (graph: GraphBookmark) => void,
  onNoteLink: (listen: (from: string, to: string) => void) => PluginCleanup) {
  return {
    supportsUnresolvedLinks: true,
    onNoteLink,
    watchGraph: (listen: (snapshot: GraphIndex) => void) => watch(() => {
      const indexing = model.indexing;
      const paths = indexing ? [] : model.entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path);
      const documents = indexing ? [] : model.graphDocuments();
      const links = new Map(documents.map(({ path, links }) => [path, links]));
      return {
        indexing, busy: model.busy, missed: model.indexMisses,
        build: (operation: AbortSignal, includeUnresolved?: boolean) => withPluginSignal(signal, operation, (live) =>
          buildProjectGraph(paths, documents, (path) => links.get(path) ?? [], live, includeUnresolved)),
      };
    }, listen),
    watchAppearance: (listen: (value: GraphAppearance) => void) => watch(appearance, listen),
    watchSearch: (listen: (search: SearchMatches | undefined) => void) => {
      const client = new VaultSearchClient();
      const stop = watch(() => model.indexing ? undefined : model.searchCorpus, (documents) => {
        listen(documents && ((query, operation) => withPluginSignal(signal, operation, async (live) => {
          const { paths } = await client.run(documents,
            { query, matchCase: false, limit: 0, offset: 0, sort: 'path', excludedFolders: [] }, live);
          return paths;
        })));
      });
      return dispose(() => { stop(); client.destroy(); });
    },
    validateSearch: (query: string) => Boolean(parseSearch(query)),
    watchNotes: (listen: (paths: string[]) => void) => watch(() => model.notes.map(({ path }) => path), listen),
    async properties(path: string, operation: AbortSignal) {
      check('vault:read');
      return withPluginSignal(signal, operation, async (live) => {
        const source = model.documents.get(path)?.draft ?? await vault.readNoteWithin(path, 2 * 1024 * 1024, live);
        live.throwIfAborted();
        if (source === undefined) return;
        const { fields, error } = noteProperties(source);
        return error ? undefined : fields.map(({ name, value }) => ({ name, value }));
      });
    },
    watchCanvas: (listen: (files: CanvasFiles) => void) => watch(() => ({
      files: model.entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path),
      revision: model.canvasChange,
    }), listen),
    readCanvas(path: string, operation: AbortSignal) {
      check('attachments:read');
      return withPluginSignal(signal, operation, async (live) => {
        const source = await vault.readCanvas(path, canvasByteLimit, live);
        live.throwIfAborted();
        return parseCanvas(source);
      });
    },
    watchCanvasNote(path: string, operation: AbortSignal, listen: (source: string | undefined) => void) {
      check('vault:read');
      if (!safeRelative(path) || !isMarkdown(path)) return () => {};
      let revision = 0;
      return watch(() => model.previewNote(path, vault, operation), (read) => {
        const current = ++revision;
        void Promise.resolve(read).catch(() => undefined).then((source) => {
          if (!signal.aborted && !operation.aborted && current === revision) {
            listen(source !== undefined && source.length <= 512 * 1024 ? editorText(source) : undefined);
          }
        });
      });
    },
    canvasNote(source: string, subpath: string) {
      return withMarkdownSyntax(model.pluginMarkdownSyntax, () => {
        const fragment = linkFragment(subpath);
        const prepared = prepareMarkdownNote(source);
        const html = prepared.render(fragment);
        if (html === undefined) return;
        if (fragment.startsWith('^')) {
          const id = fragment.slice(1);
          const markdown = prepared.blockSource(id)!;
          return { html, markdown, replace: (value: string) => withMarkdownSyntax(model.pluginMarkdownSyntax,
            () => replaceEmbeddedBlock(source, id, markdown, value)) };
        }
        const outline = fragment ? noteOutline(source) : [];
        const section = outline[findHeading(outline, fragment)];
        const header = section ? undefined : frontmatter(source);
        const from = section?.from ?? header?.end ?? 0;
        const to = section && section.to < source.length
          ? from + source.slice(from, section.to).trimEnd().length : source.length;
        const separator = header?.end === source.length && !source.endsWith('\n') ? '\n' : '';
        return { html, markdown: source.slice(from, to), replace: (value: string) =>
          source.slice(0, from) + (value ? separator + value : '') + source.slice(to) };
      });
    },
    canvasTargets(source: string) {
      return withMarkdownSyntax(model.pluginMarkdownSyntax, () => {
        const outline = noteOutline(source);
        const fragments = headingLinkFragments(outline);
        return {
          headings: outline.map(({ title }, index) => ({ label: title, value: `#${fragments[index]}` })),
          blocks: noteBlocks(source).map(({ id, text }) => ({ label: text ? `^${id} — ${text}` : `^${id}`, value: `#^${id}` })),
        };
      });
    },
    async canvasMedia(path: string, operation: AbortSignal) {
      check('attachments:read');
      if (!safeRelative(path) || !mediaKind(path)) throw new Error(t('This file type cannot be played in Lode.'));
      const url = await vault.media(path);
      if ((signal.aborted || operation.aborted) && url?.startsWith('blob:')) URL.revokeObjectURL(url);
      signal.throwIfAborted();
      operation.throwIfAborted();
      return url;
    },
    canvasImage(path: string, operation: AbortSignal) {
      check('attachments:read');
      const type = imageType(path);
      if (!type) throw new Error('This file is not a supported image.');
      return withPluginSignal(signal, operation, async (live) => {
        const bytes = await vault.readAttachmentWithin(path, 12 * 1024 * 1024, live);
        live.throwIfAborted();
        return new Blob([bytes.slice().buffer], { type });
      });
    },
    async saveCanvas(path: string) {
      check('attachments:read');
      await vault.exportAttachment(path);
    },
    saveCanvasPng: mobileApp ? undefined : (path: string, png: Blob, operation: AbortSignal) => {
      check('attachments:read');
      return withPluginSignal(signal, operation, async (live) => {
        const destination = await save({ title: t('Export Canvas as PNG'), defaultPath: `${fileName(path).replace(/\.canvas$/iu, '')}.png`,
          filters: [{ name: 'PNG', extensions: ['png'] }] });
        if (!destination) return false;
        const bytes = new Uint8Array(await png.arrayBuffer());
        live.throwIfAborted();
        const file = await open(destination, { write: true, create: true, truncate: true });
        try { await writeBytes(file, bytes); }
        finally { await file.close(); }
        return true;
      });
    },
    async refresh() { check('vault:read'); await refresh(); },
    async openFile(path: string) {
      check(isMarkdown(path) ? 'vault:read' : 'attachments:read');
      if (!model.entries.some((entry) => entry.path === path && entry.kind !== 'folder')) return false;
      return openFile(path);
    },
    openTag(tag: string) { check('vault:read'); openTag(tag); },
    bookmarkGraph({ path, view }: GraphBookmark) {
      check('vault:read');
      if (path !== undefined && !model.entries.some((entry) => entry.path === path && entry.kind === 'note')) return;
      if (view !== undefined && (typeof view !== 'string' || !view.trim())) return;
      bookmarkGraph({ path, view });
    },
    canvasEmbedLink, fileName, imageType, isMarkdown, mediaKind, noteTitle, parentPath, renderMarkdown, safeRelative, t,
  };
}

export type VisualWorkspaceAccess = ReturnType<typeof visualWorkspaceAccess>;

import type { PluginCleanup, PluginPermission } from '@lode/plugin-sdk';
import { noteProperties } from './frontmatter';
import { canvasByteLimit, parseCanvas } from './json-canvas';
import { renderMarkdown } from './markdown';
import { canvasEmbedLink, fileName, isMarkdown, noteTitle, parentPath, safeRelative } from './paths';
import type { VaultLink } from './paths';
import { withPluginSignal } from './plugin-signal';
import { buildProjectGraph } from './project-graph';
import type { GraphColorContribution, GraphLayoutContribution } from './project-graph';
import { VaultSearchClient } from './search-client';
import { parseSearch } from './search-query';
import { imageType } from './vault';
import type { DesktopVault } from './vault';
import type { Workspace } from './workspace.svelte';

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
type GraphIndex = { indexing: boolean; busy: boolean; missed: number; build(operation: AbortSignal): ReturnType<typeof buildProjectGraph> };
type SearchMatches = (query: string, operation: AbortSignal) => Promise<string[]>;
type CanvasFiles = { files: readonly string[]; revision: number };

/** Data and platform operations for the official Visual Workspace package. */
export function visualWorkspaceAccess(model: Workspace, vault: DesktopVault, signal: AbortSignal, watch: Watch,
  check: (permission: PluginPermission) => void, dispose: (cleanup: PluginCleanup) => PluginCleanup,
  appearance: () => GraphAppearance, refresh: () => Promise<void>,
  openFile: (path: string) => Promise<boolean>, openTag: (tag: string) => void) {
  return {
    watchGraph: (listen: (snapshot: GraphIndex) => void) => watch(() => {
      const indexing = model.indexing;
      const paths = indexing ? [] : model.entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path);
      const notes = indexing ? [] : model.graphNotes();
      const links = new Map(notes.map(({ path, links }) => [path, links]));
      return {
        indexing, busy: model.busy, missed: model.indexMisses,
        build: (operation: AbortSignal) => withPluginSignal(signal, operation, (live) =>
          buildProjectGraph(paths, notes, (path) => links.get(path) ?? [], live)),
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
    async refresh() { check('vault:read'); await refresh(); },
    async openFile(path: string) {
      check(isMarkdown(path) ? 'vault:read' : 'attachments:read');
      if (!model.entries.some((entry) => entry.path === path && entry.kind !== 'folder')) return false;
      return openFile(path);
    },
    openTag(tag: string) { check('vault:read'); openTag(tag); },
    canvasEmbedLink, fileName, imageType, isMarkdown, noteTitle, parentPath, renderMarkdown, safeRelative,
  };
}

export type VisualWorkspaceAccess = ReturnType<typeof visualWorkspaceAccess>;

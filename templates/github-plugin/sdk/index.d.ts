// Author new plugins with CommunityPluginManifestV15, CommunityPluginModuleV15, and TrustedPluginContextV15.
// Earlier type names are available for existing TypeScript source.

export type VaultPermission = 'vault:read' | 'vault:write';
export type PluginPermissionV1 = VaultPermission | 'ai:ask' | 'terminal:open';
export type PluginPermission = PluginPermissionV1 | 'vault:modify' | 'editor:read' | 'editor:write' | 'storage:project';
export type AiScope = 'auto' | 'selection' | 'note' | 'selected-notes' | 'project-search';

export interface NoteInfo {
  /** Vault-relative path with forward slashes and the .md extension. */
  path: string;
  title: string;
}

export interface NoteOperations {
  list(): Promise<readonly NoteInfo[]>;
  read(path: string): Promise<string>;
  /** Create a note without replacing an existing file. */
  create(path: string, markdown: string): Promise<NoteInfo>;
  open(path: string): Promise<void>;
}

export interface CommandContext {
  /** Each operation checks the permission granted for the active vault. */
  notes: NoteOperations;
}

export interface PasteContext {
  markdown: string;
  source: 'html' | 'text';
}

export interface PluginModule {
  commands?: Record<string, (context: CommandContext) => Promise<void> | void>;
  paste?: (input: PasteContext) => Promise<string> | string;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: 1;
  permissions: readonly PluginPermissionV1[];
  commands?: readonly { id: string; title: string; noteMenu?: boolean }[];
  pasteTransform?: boolean;
}

export type PluginSettingValue = string | boolean;
export type PluginSettings = Readonly<Partial<Record<string, PluginSettingValue>>>;

/** A field rendered by Lode in the plugin's settings page. Use a stable lowercase slug for id. */
export type PluginSetting = { id: string; label: string; description?: string } & (
  | { type: 'text'; default: string }
  | { type: 'toggle'; default: boolean }
  | { type: 'select'; default: string; options: readonly string[] }
);

/** Host-owned, per-project access; each method can reject. */
export interface CommunityCommandContextV1 extends CommandContext {
  /** Read-only snapshot of this plugin's profile settings, including defaults. */
  settings: PluginSettings;
  /** Show a short, plain-text notice in Lode. No project permission is needed. */
  notice(message: string): Promise<void>;
  /** Open Lode's AI dialog. No note text, credentials, or response are returned to the plugin. */
  ai: { open(scope: AiScope): Promise<void> };
}

export interface CommunityPasteContext extends PasteContext {
  /** Read-only snapshot of this plugin's profile settings, including defaults. */
  settings: PluginSettings;
}

export type PluginPanelBlockV1 =
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'button'; label: string; action: string };

export interface PluginPanelViewV1 {
  blocks: readonly PluginPanelBlockV1[];
  /** Opaque state for the next action in this open panel. Up to 16 KiB of UTF-8. */
  state?: string;
}

export interface CommunityPanelContextV1 extends CommandContext {
  settings: PluginSettings;
  /** The clicked button's action, or null when opening the panel. */
  action: string | null;
  /** State returned by the previous view, or null if absent. */
  state: string | null;
}

/** Default export for a Lode community bundle. Each invocation starts with fresh state. */
export interface CommunityPluginModuleV1 {
  commands?: Record<string, (context: CommunityCommandContextV1) => Promise<void> | void>;
  paste?: (input: CommunityPasteContext) => Promise<string> | string;
  panels?: Record<string, (context: CommunityPanelContextV1) => Promise<PluginPanelViewV1> | PluginPanelViewV1>;
}

export interface CommunityPluginManifestV1 extends PluginManifest {
  author: string;
  description: string;
  panels?: readonly { id: string; title: string }[];
  settings?: readonly PluginSetting[];
}

export interface PluginNoteMetadata {
  tags: readonly string[];
  aliases: readonly string[];
  headings: readonly string[];
  /** Properties Lode can edit. List inputs contain one item per line. */
  properties: readonly { name: string; type: 'text' | 'number' | 'checkbox' | 'date' | 'list'; input: string }[];
  propertyError?: string;
}

export interface PluginNoteGraph {
  neighbors: readonly { path: string; direction: 'incoming' | 'outgoing' | 'both' }[];
  truncated: boolean;
  /** Notes the index could not read. Results can also be partial while indexing. */
  skipped: number;
}

export interface CommunityNoteOperations extends NoteOperations {
  /** List a page in project order. Defaults to offset 0 and 100 notes. */
  page(offset?: number, limit?: number): Promise<readonly NoteInfo[]>;
  /** Search paths and indexed text. Returns up to 30 results. */
  search(query: string): Promise<readonly NoteInfo[]>;
  metadata(path: string): Promise<PluginNoteMetadata>;
  graph(path: string): Promise<PluginNoteGraph>;
  /** Replace Markdown only if the note still matches the supplied original text. */
  update(path: string, expected: string, markdown: string): Promise<void>;
}

export interface PluginWorkspaceContext {
  source: 'command' | 'note-menu' | 'panel';
  /** Focused note at invocation, or null for a non-Markdown tab. */
  activeNote: string | null;
  /** The clicked note, or the focused note for commands or panels. */
  targetNote: string | null;
  /** Unique Markdown paths with tabs open in any pane. */
  openNotes: readonly string[];
  view: 'source' | 'live' | 'split' | 'read' | null;
  indexing: boolean;
}

export interface PluginEditorSelection {
  path: string;
  /** UTF-16 offsets in the Markdown editor, with LF newlines. */
  from: number;
  to: number;
  text: string;
}

export interface PluginProjectStorage {
  keys(): Promise<readonly string[]>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface CommunityHostContext {
  notes: CommunityNoteOperations;
  workspace: { getContext(): Promise<PluginWorkspaceContext> };
  editor: {
    /** Snapshot at invocation, or null without a single editable selection/cursor. */
    selection(): Promise<PluginEditorSelection | null>;
    /** Replace the original selection or insert at the cursor as one undoable edit. */
    replaceSelection(markdown: string): Promise<void>;
  };
  storage: PluginProjectStorage;
  notice(text: string): Promise<void>;
}

export interface CommunityCommandContext extends CommunityHostContext {
  settings: PluginSettings;
  ai: CommunityCommandContextV1['ai'];
}

export type PluginPanelValue = string | boolean;
export type PluginPanelValues = Readonly<Partial<Record<string, PluginPanelValue>>>;

export type PluginPanelBlock = PluginPanelBlockV1
  | { type: 'list'; items: readonly string[] }
  | { type: 'input'; id: string; label: string; value?: string }
  | { type: 'checkbox'; id: string; label: string; value?: boolean }
  | { type: 'select'; id: string; label: string; options: readonly string[]; value?: string };

export interface PluginPanelView extends Omit<PluginPanelViewV1, 'blocks'> {
  blocks: readonly PluginPanelBlock[];
}

export interface CommunityPanelContext extends CommunityHostContext {
  settings: PluginSettings;
  action: string | null;
  state: string | null;
  /** Form fields from the previous view, submitted by a button. Empty on open. */
  values: PluginPanelValues;
}

/** Default export for Plugin API v2. Each invocation starts with fresh state. */
export interface CommunityPluginModule {
  commands?: Record<string, (context: CommunityCommandContext) => Promise<void> | void>;
  paste?: (input: CommunityPasteContext) => Promise<string> | string;
  panels?: Record<string, (context: CommunityPanelContext) => Promise<PluginPanelView> | PluginPanelView>;
}

export interface CommunityPluginManifest extends Omit<CommunityPluginManifestV1, 'apiVersion' | 'permissions'> {
  apiVersion: 1 | 2;
  permissions: readonly PluginPermission[];
}

export type PluginLifecycleEvent =
  | { type: 'project-open' }
  | { type: 'note-open'; path: string }
  | { type: 'note-save'; path: string }
  | { type: 'note-trash'; path: string }
  | { type: 'note-rename'; previousPath: string; path: string };

export interface PluginSearchOptions {
  /** Lode search syntax, including AND, OR, tag:, and [property:value]. */
  query?: string;
  /** All listed tags must match. The leading # is optional. */
  tags?: readonly string[];
  /** All listed properties must match. Omit value to test for existence. */
  properties?: readonly { name: string; value?: string }[];
  matchCase?: boolean;
  offset?: number;
  limit?: number;
}

export interface PluginSearchPage {
  total: number;
  nextOffset: number | null;
  indexing: boolean;
  /** Known index read failures, which can leave results incomplete. */
  skipped: number;
  results: readonly (NoteInfo & {
    score: number;
    matches: readonly { from: number; to: number; line: number; before: string; text: string; after: string }[];
    moreMatches: boolean;
  })[];
}

export interface PluginPropertyEdit {
  name: string;
  /** Null removes the property. List inputs contain one item per line. */
  value: { type: PluginNoteMetadata['properties'][number]['type']; input: string } | null;
}

export type PluginNoteEdit = { path: string; expected: string } & (
  | { markdown: string }
  | { properties: readonly PluginPropertyEdit[] }
);

export interface CommunityNoteOperationsV3 extends CommunityNoteOperations {
  searchPage(options?: PluginSearchOptions): Promise<PluginSearchPage>;
  /** Apply one undoable vault change. Every note must still match its expected Markdown. */
  editBatch(edits: readonly PluginNoteEdit[]): Promise<void>;
  updateProperties(path: string, expected: string, properties: readonly PluginPropertyEdit[]): Promise<void>;
}

export interface PluginAttachmentOperations {
  page(offset?: number, limit?: number): Promise<readonly { path: string }[]>;
  /** Read at most 512 KiB. Returns standard base64. */
  read(path: string): Promise<string>;
}

export interface CommunityHostContextV3 extends Omit<CommunityHostContext, 'notes' | 'workspace'> {
  notes: CommunityNoteOperationsV3;
  attachments: PluginAttachmentOperations;
  workspace: { getContext(): Promise<Omit<PluginWorkspaceContext, 'source'> & {
    source: PluginWorkspaceContext['source'] | 'lifecycle' | 'toolbar';
  }> };
  log(level: 'debug' | 'info' | 'warn' | 'error', message: string): Promise<void>;
}

export interface CommunityLifecycleContext<Event extends PluginLifecycleEvent = PluginLifecycleEvent>
  extends Pick<CommunityHostContextV3, 'workspace' | 'attachments' | 'storage' | 'notice' | 'log'> {
  settings: PluginSettings;
  notes: Omit<CommunityNoteOperationsV3, 'open' | 'create' | 'update' | 'editBatch' | 'updateProperties'>;
  event: Event;
}

export interface CommunityCommandContextV3 extends CommunityHostContextV3, Pick<CommunityCommandContext, 'settings' | 'ai'> {}

export interface CommunityPanelContextV3 extends CommunityHostContextV3, Omit<CommunityPanelContext, keyof CommunityHostContext> {}

export interface PluginEditorSnapshot {
  path: string;
  /** Markdown with LF newlines. Offsets are UTF-16. */
  markdown: string;
}

export type PluginDiagnostic = { from: number; to: number; severity: 'info' | 'warning' | 'error'; message: string };
export type PluginDecoration = { from: number; to: number; style: 'highlight' | 'underline' | 'muted'; title?: string };
export interface PluginEditorAnalysis {
  diagnostics?: readonly PluginDiagnostic[];
  decorations?: readonly PluginDecoration[];
}

export interface PluginCompletion {
  label: string;
  insert?: string;
  detail?: string;
}

export interface PluginRenderInput {
  kind: 'block' | 'embed';
  path: string;
  /** Fence body or the text after the embed name. */
  text: string;
  settings: PluginSettings;
}

export type PluginRenderView = { text: string };

/** Default export for v3. Editor and rendering hooks are pure, bounded callbacks. */
export interface CommunityPluginModuleV3 {
  commands?: Record<string, (context: CommunityCommandContextV3) => Promise<void> | void>;
  paste?: CommunityPluginModule['paste'];
  panels?: Record<string, (context: CommunityPanelContextV3) => Promise<PluginPanelView> | PluginPanelView>;
  events?: {
    [Type in PluginLifecycleEvent['type']]?: (context: CommunityLifecycleContext<Extract<PluginLifecycleEvent, { type: Type }>>) => Promise<void> | void;
  };
  editor?: {
    analyze?: (input: PluginEditorSnapshot & { settings: PluginSettings }) => PluginEditorAnalysis | Promise<PluginEditorAnalysis>;
    complete?: (input: PluginEditorSnapshot & { cursor: number; prefix: string; explicit: boolean; settings: PluginSettings }) =>
      readonly PluginCompletion[] | Promise<readonly PluginCompletion[]>;
  };
  render?: Record<string, (input: PluginRenderInput) => PluginRenderView | null | Promise<PluginRenderView | null>>;
}

export interface CommunityPluginManifestV3 extends Omit<CommunityPluginManifest, 'apiVersion'> {
  apiVersion: 3;
  events?: readonly PluginLifecycleEvent['type'][];
  editor?: readonly ('analyze' | 'complete')[];
  renderers?: readonly { id: string; kind: 'block' | 'embed' }[];
  /** A toolbar button invokes an existing command or opens an existing panel. */
  toolbar?: readonly { kind: 'command' | 'panel'; id: string }[];
  panels?: readonly { id: string; title: string; dock?: 'left' | 'right' }[];
}

export type PluginPermissionV4 = PluginPermission | 'vault:background-write' | 'folders:write'
  | 'attachments:read' | 'attachments:write' | 'editor:quick-fix' | 'plugins:call' | 'sync:events';

export type PluginEventV4 = PluginLifecycleEvent
  | { type: 'project-close' }
  | { type: 'file-create' | 'file-restore'; path: string; kind: 'note' | 'attachment' | 'folder' }
  | { type: 'metadata-change' | 'link-change'; path: string }
  | { type: 'external-edit'; path: string; change: 'created' | 'modified' | 'deleted' }
  | { type: 'sync'; status: 'complete' | 'error'; changed?: boolean }
  | { type: 'query-change'; id: string; page: PluginSearchPageV4 };

export type PluginMenuSurface = 'note' | 'editor' | 'preview' | 'folder' | 'attachment' | 'file-tree' | 'file-tree-root';
export type PluginPanelContribution = { id: string; title: string; dock?: 'left' | 'right' | 'tab' };
export type PluginJson = null | boolean | number | string | readonly PluginJson[] | { readonly [key: string]: PluginJson };
export type PluginTextChange = { from: number; to: number; insert: string };
export type PluginQuickFix = { label: string; changes: readonly PluginTextChange[] };
export type PluginEditorAnalysisV4 = Omit<PluginEditorAnalysis, 'diagnostics'> & {
  diagnostics?: readonly (PluginDiagnostic & { fixes?: readonly PluginQuickFix[] })[];
};
export type PluginRenderAction = { action: string; state: string | null };
export type PluginRenderViewV4 = PluginRenderView & {
  buttons?: readonly { label: string; action: string }[];
  state?: string;
};
export type PluginSearchOptionsV4 = PluginSearchOptions & { scope?: 'notes' | 'attachments' | 'all' };
export type PluginSearchPageV4 = Omit<PluginSearchPage, 'results'> & {
  results: readonly (Omit<PluginSearchPage['results'][number], 'matches'> & {
    kind: 'note' | 'attachment';
    matches: readonly (PluginSearchPage['results'][number]['matches'][number] & {
      location?: { kind: 'pdf'; page: number } | { kind: 'image' } | { kind: 'transcript'; seconds: number };
    })[];
  })[];
};

export interface PluginAttachmentOperationsV4 extends PluginAttachmentOperations {
  /** Read a base64 chunk of up to 512 KiB. Pass the returned version to subsequent reads. */
  readChunk(path: string, offset?: number, length?: number, version?: string): Promise<{
    data: string; size: number; nextOffset: number | null; version: string;
  }>;
  /** Stage a file in an existing folder. Supply a version from readChunk to replace it. */
  beginWrite(path: string, expectedVersion?: string): Promise<void>;
  writeChunk(data: string): Promise<void>;
  finishWrite(): Promise<void>;
  move(path: string, destination: string): Promise<void>;
}

export interface CommunityHostContextV4 extends Omit<CommunityHostContextV3, 'workspace' | 'editor' | 'attachments'> {
  workspace: {
    getContext(): Promise<Awaited<ReturnType<CommunityHostContextV3['workspace']['getContext']>> & {
      targetPath: string | null; menu: PluginMenuSurface | null; targetView?: string;
    }>;
    /** Open a declared panel, dock, or custom tab from this plugin. */
    openView(id: string): Promise<void>;
    /** Open a declared panel in a modal dialog, regardless of its default placement. */
    openDialog(id: string): Promise<void>;
  };
  editor: CommunityHostContext['editor'] & {
    selections(): Promise<{ ranges: readonly PluginEditorSelection[]; mainIndex: number } | null>;
    /** Apply nonoverlapping changes in original document coordinates as one undo step. */
    transact(changes: readonly PluginTextChange[]): Promise<void>;
  };
  folders: { page(offset?: number, limit?: number): Promise<readonly { path: string }[]>;
    create(path: string): Promise<void>; move(path: string, destination: string): Promise<void> };
  attachments: PluginAttachmentOperationsV4;
  history: { undo(): Promise<string | null>; redo(): Promise<string | null> };
  search: { page(options?: PluginSearchOptionsV4): Promise<PluginSearchPageV4>;
    /** Subscribe under a declared query ID for the lifetime of this open project. */
    subscribe(id: string, options?: PluginSearchOptionsV4): Promise<void>; unsubscribe(id: string): Promise<void> };
  plugins: { call(plugin: string, endpoint: string, input: PluginJson): Promise<PluginJson> };
}

type PluginBackgroundContext = Pick<CommunityHostContextV4, 'workspace' | 'notes' | 'search' | 'storage' | 'notice' | 'log' | 'attachments' | 'folders'>;
export interface CommunityLifecycleContextV4<Event extends PluginEventV4 = PluginEventV4>
  extends Omit<PluginBackgroundContext, 'workspace' | 'notes' | 'attachments' | 'search' | 'folders'> {
  settings: PluginSettings;
  event: Event;
  workspace: Pick<PluginBackgroundContext['workspace'], 'getContext'>;
  notes: Omit<PluginBackgroundContext['notes'], 'open'>;
  attachments: Omit<PluginBackgroundContext['attachments'], 'beginWrite' | 'writeChunk' | 'finishWrite'>;
  search: PluginBackgroundContext['search'];
  folders: PluginBackgroundContext['folders'];
}

type PluginEventOf<Type> =
  PluginEventV4 extends infer Event ? Event extends { type: infer Types } ? Type extends Types
    ? Omit<Event, 'type'> & { type: Type } : never : never : never;

export interface CommunityPluginModuleV4 extends Omit<CommunityPluginModuleV3, 'commands' | 'panels' | 'events' | 'editor' | 'render'> {
  commands?: Record<string, (context: CommunityHostContextV4 & Pick<CommunityCommandContextV3, 'settings' | 'ai'>) => Promise<void> | void>;
  panels?: Record<string, (context: CommunityHostContextV4 & Pick<CommunityPanelContextV3, 'settings' | 'values' | 'action' | 'state'>) => Promise<PluginPanelView> | PluginPanelView>;
  events?: { [Type in PluginEventV4['type']]?: (context: CommunityLifecycleContextV4<PluginEventOf<Type>>) => Promise<void> | void };
  editor?: Omit<NonNullable<CommunityPluginModuleV3['editor']>, 'analyze'> & {
    analyze?: (input: PluginEditorSnapshot & { settings: PluginSettings }) => PluginEditorAnalysisV4 | Promise<PluginEditorAnalysisV4>;
  };
  render?: Record<string, (input: PluginRenderInput & { interaction: PluginRenderAction | null }) => PluginRenderViewV4 | null | Promise<PluginRenderViewV4 | null>>;
  services?: Record<string, (input: { caller: string; data: PluginJson; settings: PluginSettings }) => PluginJson | Promise<PluginJson>>;
}

export interface CommunityPluginManifestV4 extends Omit<CommunityPluginManifestV3, 'apiVersion' | 'permissions' | 'events' | 'panels'> {
  apiVersion: 4;
  permissions: readonly PluginPermissionV4[];
  events?: readonly PluginEventV4['type'][];
  panels?: readonly PluginPanelContribution[];
  menus?: readonly { command: string; surface: Exclude<PluginMenuSurface, 'file-tree' | 'file-tree-root'> }[];
  queries?: readonly string[];
  services?: readonly string[];
  /** Defaults to desktop for every API version. */
  platforms?: readonly ('desktop' | 'mobile')[];
}

export type PluginPermissionV5 = PluginPermissionV4 | 'views:html' | 'editor:extensions'
  | 'markdown:postprocess' | 'workspace:layout' | 'process:run' | 'network:request';

export interface PluginDependency {
  id: string;
  minVersion: string;
  /** Exclusive upper bound. Versions are numeric major.minor.patch triplets. */
  maxVersion?: string;
  minApiVersion?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;
}

export interface PluginFileInfo {
  path: string;
  kind: 'note' | 'attachment' | 'folder';
  modifiedAt?: number;
  createdAt?: number;
}

export type PluginFileChange = {
  operation: 'create' | 'modify' | 'move' | 'trash' | 'restore' | 'delete';
  path: string;
  kind: PluginFileInfo['kind'];
  previousPath?: string;
  origin: 'lode' | 'disk';
};

export type PluginEventV5 = PluginEventV4 | { type: 'timer'; id: string } | { type: 'files-changed' };

export interface PluginWorkspaceLayout {
  direction: 'horizontal' | 'vertical';
  focusedPane: number;
  panes: readonly {
    active: string | null;
    tabs: readonly { path: string; pinned: boolean }[];
    view: NonNullable<PluginWorkspaceContext['view']>;
  }[];
}

export type PluginLayoutAction =
  | { type: 'split'; direction: PluginWorkspaceLayout['direction'] }
  | { type: 'focus'; pane: number }
  | { type: 'view'; pane: number; view: NonNullable<PluginWorkspaceContext['view']> }
  | { type: 'open'; pane: number; path: string }
  | { type: 'close'; pane: number; path: string }
  | { type: 'move'; pane: number; to: number; path: string };

export interface PluginNetworkRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  contentType?: 'application/json' | 'text/plain';
  headers?: Readonly<Partial<Record<'authorization' | 'accept' | 'if-match' | 'if-none-match', string>>>;
  body?: string;
}

export interface PluginFileOperations {
  stat(path: string): Promise<PluginFileInfo | null>;
  list(folder?: string, offset?: number, limit?: number): Promise<readonly PluginFileInfo[]>;
  move(path: string, destination: string): Promise<void>;
  /** Move a file or folder tree to project trash. Returns its restore identifier. */
  trash(path: string): Promise<string>;
  restore(id: string): Promise<string>;
  /** Pass the last successfully processed cursor. Reset means rescan before continuing. */
  changes(after?: number): Promise<{
    changes: readonly (PluginFileChange & { cursor: number })[];
    cursor: number;
    more: boolean;
    reset: boolean;
  }>;
}

export interface PluginAttachmentTransfers {
  begin(path: string, expectedVersion?: string): Promise<string>;
  write(id: string, offset: number, data: string): Promise<number>;
  finish(id: string): Promise<void>;
  cancel(id: string): Promise<void>;
}

export interface CommunityHostContextV5 extends CommunityHostContextV4 {
  workspace: CommunityHostContextV4['workspace'] & {
    layout(): Promise<PluginWorkspaceLayout>;
    apply(action: PluginLayoutAction): Promise<void>;
  };
  files: PluginFileOperations;
  transfers: PluginAttachmentTransfers;
  process: { schedule(id: string, delayMs: number, repeat?: boolean): Promise<void>; cancel(id: string): Promise<void> };
  network: { request(url: string, options?: PluginNetworkRequest): Promise<{ status: number; contentType: string | null; body: string }> };
  plugins: CommunityHostContextV4['plugins'] & {
    resolve(id: string): Promise<{ id: string; version: string; apiVersion: number; services: readonly string[] } | null>;
  };
}

export interface PluginPanelViewV5 extends PluginPanelView {
  /** Render inside an isolated, script-free document. The ordinary panel blocks remain interactive. */
  document?: { html: string; css?: string };
}

export interface CommunityPluginModuleV5 extends Omit<CommunityPluginModuleV4, 'commands' | 'panels' | 'events'> {
  commands?: Record<string, (context: CommunityHostContextV5 & Pick<CommunityCommandContextV3, 'settings' | 'ai'>) => Promise<void> | void>;
  panels?: Record<string, (context: CommunityHostContextV5 & Pick<CommunityPanelContextV3, 'settings' | 'values' | 'action' | 'state'>) => Promise<PluginPanelViewV5> | PluginPanelViewV5>;
  events?: { [Type in PluginEventV5['type']]?: (context: Omit<CommunityLifecycleContextV4, 'event'> &
    Pick<CommunityHostContextV5, 'files' | 'transfers' | 'process' | 'network'> & {
      event: Type extends PluginEventV4['type'] ? PluginEventOf<Type> : Extract<PluginEventV5, { type: Type }>;
    }) => Promise<void> | void };
  /** Process sanitized Reading view or transclusion HTML. Null preserves the input. */
  postprocess?: (input: { path: string; html: string; settings: PluginSettings }) => string | null | Promise<string | null>;
}

export interface CommunityPluginManifestV5 extends Omit<CommunityPluginManifestV4, 'apiVersion' | 'permissions' | 'events' | 'toolbar' | 'panels'> {
  apiVersion: 5;
  permissions: readonly PluginPermissionV5[];
  events?: readonly PluginEventV5['type'][];
  panels?: readonly (PluginPanelContribution & { html?: boolean; persistent?: boolean })[];
  toolbar?: readonly { kind: 'command' | 'panel'; id: string; location?: 'workspace' | 'note' | 'status' }[];
  dependencies?: readonly PluginDependency[];
  networkOrigins?: readonly string[];
  timers?: readonly string[];
  postprocess?: boolean;
  /** CodeMirror key bindings for declared commands. Core and user bindings take precedence. */
  keybindings?: readonly { key: string; command: string }[];
  /** Highlight literal text in the viewport with a host CodeMirror view plugin. */
  editorMarks?: readonly { text: string; style: PluginDecoration['style']; caseSensitive?: boolean }[];
}

export type PluginPermissionV6 = PluginPermissionV5 | 'app:trusted';
export interface CommunityPluginManifestV6 extends Omit<CommunityPluginManifestV5, 'apiVersion' | 'permissions'> {
  apiVersion: 6;
  permissions: readonly PluginPermissionV6[];
}
export type CommunityPluginModuleV6 = CommunityPluginModuleV5;

/** A literal, namespaced inline construct written :publisher.plugin/id[text]. */
export interface PluginMarkdownSyntax {
  id: string;
  style: 'highlight' | 'underline' | 'muted';
}

export interface PluginBasePage {
  columns: readonly string[];
  rows: readonly { path: string; values: readonly PluginJson[] }[];
  total: number;
  indexing: boolean;
}

export interface PluginJob {
  key: string;
  task: string;
  data: PluginJson;
  dueAt: number;
  attempt: number;
  state: 'pending' | 'running' | 'failed';
}

export type PluginEventV7 = PluginEventV5
  | { type: 'workspace-change'; path: string | null; view: PluginWorkspaceContext['view']; pane: number; paths: readonly string[] }
  | { type: 'index-ready' }
  | { type: 'job'; key: string; task: string; data: PluginJson; attempt: number };

export interface CommunityHostContextV7 extends CommunityHostContextV5 {
  workspace: CommunityHostContextV5['workspace'] & { openModal(id: string, initialState?: string): Promise<void> };
  files: CommunityHostContextV5['files'] & { restoreTo(id: string, destination: string): Promise<string> };
  bases: { query(path: string, view?: string, offset?: number, limit?: number): Promise<PluginBasePage> };
  graph: {
    neighborhood(path: string): Promise<PluginNoteGraph>;
    page(offset?: number, limit?: number): Promise<{
      notes: readonly { path: string; outgoing: readonly string[]; truncated: boolean }[]; total: number; indexing: boolean;
    }>;
  };
  jobs: {
    schedule(task: string, data: PluginJson, delay?: number): Promise<string>;
    list(): Promise<readonly PluginJob[]>;
    cancel(key: string): Promise<boolean>;
  };
}

type PluginContextV7<Context> = Omit<Context, keyof CommunityHostContextV7> & CommunityHostContextV7;

export interface PluginPanelViewV7 extends PluginPanelViewV5 { close?: boolean }

export interface CommunityPluginModuleV7 extends Omit<CommunityPluginModuleV6, 'commands' | 'panels' | 'events'> {
  commands?: Readonly<Record<string, (context: PluginContextV7<CommunityCommandContextV3>) => void | Promise<void>>>;
  panels?: Readonly<Record<string, (context: PluginContextV7<CommunityPanelContextV3>) => PluginPanelViewV7 | Promise<PluginPanelViewV7>>>;
  events?: { readonly [Event in PluginEventV7 as Event['type']]?: (context:
    Omit<CommunityLifecycleContextV4, 'event'> & Pick<CommunityHostContextV7, 'files' | 'transfers' | 'process' | 'network' | 'bases' | 'graph' | 'jobs'>
    & { event: Event }) => void | Promise<void> };
}

export interface CommunityPluginManifestV7 extends Omit<CommunityPluginManifestV6, 'apiVersion' | 'events' | 'menus'> {
  apiVersion: 7;
  events?: readonly PluginEventV7['type'][];
  menus?: readonly { command: string; surface: PluginMenuSurface }[];
  /** Panel IDs shown under the plugin's settings. */
  settingsPages?: readonly string[];
  /** Panel IDs usable as a Bases view type via publisher.plugin:panel. */
  baseViews?: readonly string[];
  /** Panel IDs displayed below the local graph. */
  graphPanels?: readonly string[];
  /** Use a declared panel to view an attachment type on desktop or mobile. */
  fileViews?: readonly { extension: string; panel: string }[];
  markdownSyntax?: readonly PluginMarkdownSyntax[];
  /** Task IDs dispatched to the job event. Requires process:run. */
  jobs?: readonly string[];
}

export type PluginCleanup = () => void;
export type PluginWorkspaceTree = { pane: number } | {
  direction: 'horizontal' | 'vertical';
  first: PluginWorkspaceTree;
  second: PluginWorkspaceTree;
  /** Fraction of the space given to first. Defaults to 0.5. */
  ratio?: number;
};

export type PluginMount = (container: HTMLElement, context: { path: string; signal: AbortSignal }) => void | PluginCleanup;
export type PluginMarkdownSurface = 'reading' | 'live-preview' | 'export';
export type PluginNativeFileEvent = {
  kind: 'create' | 'modify' | 'remove' | 'other';
  /** Relative paths in the watched project or mount. A native rename may include two paths. */
  paths: readonly string[];
};

export interface PluginExternalMount {
  readonly name: string;
  list(folder?: string): Promise<readonly { name: string; kind: 'file' | 'folder' }[]>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<void>;
  watch(listener: (event: PluginNativeFileEvent) => void): Promise<PluginCleanup>;
  close(): void;
}

export interface PluginSavedMountInfo {
  readonly id: string;
  readonly name: string;
  readonly access: 'read' | 'read-write';
}

export interface PluginSavedMount extends PluginSavedMountInfo {
  list(folder?: string, offset?: number, limit?: number): ReturnType<PluginExternalMount['list']>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<void>;
  close(): void;
}

export interface PluginSavedMounts {
  /** Opens a native folder picker. The default grant is read-only. */
  request(access?: PluginSavedMountInfo['access']): Promise<PluginSavedMountInfo | null>;
  list(): Promise<readonly PluginSavedMountInfo[]>;
  open(id: string): Promise<PluginSavedMount>;
}

export interface PluginResumableTransfers {
  begin(path: string, expectedVersion?: string): Promise<string>;
  list(): Promise<readonly { id: string; path: string; offset: number }[]>;
  write(id: string, offset: number, data: Uint8Array): Promise<number>;
  finish(id: string): Promise<void>;
  cancel(id: string): Promise<void>;
}

/** Desktop WebView privileges. Access is approved for this exact package and project. */
export interface TrustedPluginContext {
  readonly document: Document;
  readonly signal: AbortSignal;
  readonly project: string;
  readonly settings: PluginSettings;
  onDispose(cleanup: PluginCleanup): PluginCleanup;
  addStyle(css: string): PluginCleanup;
  readonly codeMirror: {
    readonly state: typeof import('@codemirror/state');
    readonly view: typeof import('@codemirror/view');
    readonly language: typeof import('@codemirror/language');
    register(extension: import('@codemirror/state').Extension): PluginCleanup;
  };
  readonly workspace: {
    getLayout(): PluginWorkspaceTree;
    setLayout(layout: PluginWorkspaceTree | null): Promise<boolean>;
    registerView(id: string, title: string, mount: PluginMount): PluginCleanup;
    openView(id: string, pane?: number): Promise<boolean>;
    openFile(path: string, pane?: number): Promise<boolean>;
    registerFileViewer(extension: string, mount: PluginMount): PluginCleanup;
    registerWidget(location: 'workspace' | 'note' | 'status', mount: PluginMount): PluginCleanup;
  };
  /** Handles lode://plugin/<plugin-id>/<action> URLs. */
  registerProtocolHandler(action: string, handler: (url: URL) => void | Promise<void>): PluginCleanup;
  registerMarkdownHook(surface: PluginMarkdownSurface, hook: PluginMount): PluginCleanup;
  readonly files: {
    read(path: string): Promise<Uint8Array>;
    attachmentVersion(path: string): Promise<string>;
    watch(listener: (event: PluginNativeFileEvent) => void): Promise<PluginCleanup>;
    mount(): Promise<PluginExternalMount | null>;
    /** Opens a confirmation dialog. Recursive folder deletion must be requested explicitly. */
    deletePermanent(path: string, options?: { recursive?: boolean }): Promise<boolean>;
  };
  readonly transfers: PluginResumableTransfers;
}

/** Export activate from src/webview.ts in a package that declares app:trusted. */
export interface TrustedPluginModule {
  activate(context: TrustedPluginContext): void | PluginCleanup | Promise<void | PluginCleanup>;
}

export interface TrustedPluginContextV7 extends TrustedPluginContext {
  readonly files: TrustedPluginContext['files'] & { readonly mounts: PluginSavedMounts };
}

export interface TrustedPluginModuleV7 {
  activate(api: TrustedPluginContextV7): ReturnType<TrustedPluginModule['activate']>;
}

export interface CommunityPluginManifestV8 extends Omit<CommunityPluginManifestV7, 'apiVersion'> {
  apiVersion: 8;
}

export type CommunityPluginModuleV8 = CommunityPluginModuleV7;

export interface PluginPaneState extends Pick<PluginWorkspaceLayout, 'focusedPane' | 'panes'> {
  /** Pane indices can change when a pane closes. Read the state again after changing the layout. */
  tree: PluginWorkspaceTree;
}

export interface PluginWindowInfo {
  id: string;
  kind: 'main' | 'project' | 'file';
}

export interface PluginWindowFileOptions {
  view?: NonNullable<PluginWorkspaceContext['view']>;
  /** Move the tab from this pane after the new window opens. Omit to keep this window's tabs. */
  moveFromPane?: number;
}

export interface PluginSuggestion {
  id: string;
  label: string;
  detail?: string;
  keywords?: readonly string[];
}

export interface PluginSuggestionOptions {
  title: string;
  placeholder?: string;
  initialQuery?: string;
  items: readonly PluginSuggestion[];
}

export type PluginHotkeyScope = 'workspace' | 'editor' | 'reading' | 'file-tree' | { view: string };
export interface PluginScopedHotkey {
  /** Use Lode's shortcut syntax, such as Mod+Shift+K. */
  key: string;
  scope: PluginHotkeyScope;
  run(): void | Promise<void>;
}

export type PluginFileTreeItem = { path: string; kind: 'note' | 'attachment' | 'folder' };
export interface PluginFileTreeBadge {
  text: string;
  tooltip?: string;
  tone?: 'neutral' | 'accent';
}

export interface PluginFileTreeDropTarget {
  /** Project-relative path of the target row. Use an empty string for the root. */
  path: string;
  label: string;
  accepts?(source: PluginFileTreeItem): boolean;
  onDrop(event: { source: PluginFileTreeItem; target: PluginFileTreeItem }): void | Promise<void>;
}

export interface TrustedPluginContextV8 extends TrustedPluginContextV7 {
  readonly workspace: TrustedPluginContext['workspace'] & {
    getPanes(): PluginPaneState;
    splitPane(pane: number, direction: 'horizontal' | 'vertical', ratio?: number): Promise<number | null>;
    /** Merge the closing pane's tabs into its neighbor, preserving open files. */
    closePane(pane: number): Promise<boolean>;
    focusPane(pane: number): Promise<boolean>;
    setPaneView(pane: number, view: NonNullable<PluginWorkspaceContext['view']>): Promise<boolean>;
    moveTab(path: string, from: number, to: number): Promise<boolean>;
    closeTab(path: string, pane?: number): Promise<boolean>;
  };
  readonly windows: {
    current(): PluginWindowInfo;
    /** Open this project in another Lode window. */
    openProject(): Promise<boolean>;
    openFile(path: string, options?: PluginWindowFileOptions): Promise<boolean>;
  };
  readonly dialogs: {
    /** Returns the selected item ID, or null when dismissed or unavailable. */
    suggest(options: PluginSuggestionOptions): Promise<string | null>;
  };
  readonly hotkeys: {
    register(binding: PluginScopedHotkey): PluginCleanup;
  };
  readonly fileTree: {
    /** Project-relative row path. Use an empty string for the root. */
    registerBadge(path: string, badge: PluginFileTreeBadge): PluginCleanup;
    registerDropTarget(target: PluginFileTreeDropTarget): PluginCleanup;
  };
}

export interface TrustedPluginModuleV8 {
  activate(api: TrustedPluginContextV8): ReturnType<TrustedPluginModule['activate']>;
}

export interface PluginMarkdownBlockGrammar {
  /** The local ID in `::: publisher.plugin/id`. */
  id: string;
  /** Parse the body as Markdown or preserve it as literal text. */
  body: 'markdown' | 'literal';
}

export interface CommunityPluginManifestV9 extends Omit<CommunityPluginManifestV8, 'apiVersion'> {
  apiVersion: 9;
  /** Namespaced fenced blocks contributed with `editor:extensions`. */
  markdownBlocks?: readonly PluginMarkdownBlockGrammar[];
}

export type CommunityPluginModuleV9 = CommunityPluginModuleV8;

export interface PluginMarkdownBlock {
  /** The full `publisher.plugin/id` name. */
  readonly name: string;
  readonly argument: string;
  readonly body: string;
  readonly closed: boolean;
  /** Lode's default serialization of the Markdown or literal body. */
  readonly html: string;
}

export interface PluginMarkdownSerializers {
  /** Serialize an owned block to HTML. Return null to use Lode's default output. */
  registerSerializer(id: string, serialize: (block: PluginMarkdownBlock) => string | null): PluginCleanup;
}

interface TrustedPluginEditorContextV9 extends Pick<TrustedPluginContext, 'project' | 'settings' | 'signal' | 'document' | 'onDispose' | 'codeMirror' | 'addStyle'> {
  readonly markdown: PluginMarkdownSerializers;
}

export type TrustedPluginContextV9 = (TrustedPluginContextV8 & TrustedPluginEditorContextV9 & { readonly platform: 'desktop' })
  | (TrustedPluginEditorContextV9 & { readonly platform: 'mobile' });

export interface TrustedPluginModuleV9 {
  activate(api: TrustedPluginContextV9): ReturnType<TrustedPluginModule['activate']>;
}

export interface CommunityPluginManifestV10 extends Omit<CommunityPluginManifestV9, 'apiVersion'> {
  apiVersion: 10;
}

export type CommunityPluginModuleV10 = CommunityPluginModuleV9;

export type PluginBaseValue = string | number | boolean | null | readonly PluginBaseValue[];
export type PluginBaseViewOption = { readonly id: string; readonly label: string } & (
  | { readonly type: 'text'; readonly default: string }
  | { readonly type: 'number'; readonly default: number }
  | { readonly type: 'checkbox'; readonly default: boolean });

export interface PluginBaseViewSnapshot {
  readonly name: string;
  readonly options: Readonly<Record<string, string | number | boolean>>;
  readonly columns: readonly { readonly id: string; readonly title: string }[];
  readonly total: number;
  readonly indexing: boolean;
  readonly grouped: boolean;
  readonly summaries: Readonly<Record<string, string>>;
  /** Read up to 500 rows in display order. Defaults to the first 100. */
  readRows(offset?: number, limit?: number): readonly {
    readonly path: string;
    readonly group: PluginBaseValue;
    readonly values: readonly PluginBaseValue[];
    readonly errors: Readonly<Record<string, string>>;
    readonly groupSummaries: Readonly<Record<string, string>>;
  }[];
}

export interface PluginBaseViewContext {
  /** The project-relative .base file, when the view comes from a file. */
  readonly path?: string;
  /** The note containing the embed, when applicable. */
  readonly embedPath?: string;
  readonly signal: AbortSignal;
  /** Receive the current result and subsequent changes. Null means a result is pending or unavailable. */
  subscribe(listener: (snapshot: PluginBaseViewSnapshot | null) => void): PluginCleanup;
  open(path: string): void;
}

export interface PluginLiveBaseView {
  readonly title: string;
  readonly options?: readonly PluginBaseViewOption[];
  mount(container: HTMLElement, context: PluginBaseViewContext): void | PluginCleanup;
}

export interface PluginBasesExtensions {
  /** Use publisher.plugin:id as the saved view type. */
  registerView(id: string, view: PluginLiveBaseView): PluginCleanup;
  /** Call as plugin["publisher.plugin/id"](...) in a Bases expression. */
  registerFormula(id: string, calculate: (args: readonly PluginBaseValue[]) => PluginBaseValue): PluginCleanup;
}

export type PluginGraphNode = { readonly id: string; readonly label: string } & (
  | { readonly kind: 'note' | 'attachment'; readonly path: string }
  | { readonly kind: 'tag'; readonly tag: string });

export interface PluginGraphPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export interface PluginGraphLayoutInput {
  readonly center?: string;
  readonly nodes: readonly (PluginGraphNode & PluginGraphPoint & { readonly width: number; readonly height: number })[];
  readonly edges: readonly { readonly from: string; readonly to: string; readonly directed: boolean }[];
}

export interface PluginGraphExtensions {
  /** Return a six-digit hex node color, or null to keep the current color. */
  registerNodeColor(id: string, color: (node: PluginGraphNode, center?: string) => string | null): PluginCleanup;
  /** Add a selectable layout. Omitted nodes keep their default coordinates. */
  registerLayout(id: string, title: string, layout: (graph: PluginGraphLayoutInput) => readonly PluginGraphPoint[]): PluginCleanup;
}

export type TrustedPluginContextV10 = TrustedPluginContextV9 & {
  readonly bases: PluginBasesExtensions;
  readonly graph: PluginGraphExtensions;
};

export interface TrustedPluginModuleV10 {
  activate(api: TrustedPluginContextV10): ReturnType<TrustedPluginModule['activate']>;
}

export type PluginPermissionV11 = PluginPermissionV6 | 'jobs:os' | 'folders:external'
  | 'secrets:device' | 'cli:hook' | 'protocol:global';

export interface CommunityPluginManifestV11 extends Omit<CommunityPluginManifestV10, 'apiVersion' | 'permissions'> {
  apiVersion: 11;
  permissions: readonly PluginPermissionV11[];
  backgroundTasks?: readonly string[];
  cliHooks?: readonly string[];
  protocolHandlers?: readonly string[];
}

export type CommunityPluginModuleV11 = CommunityPluginModuleV10;

export interface PluginExternalFolder {
  readonly name: string;
  entries(path?: string, offset?: number, limit?: number): Promise<readonly { name: string; kind: 'file' | 'folder' }[]>;
  read(path: string): Promise<Uint8Array>;
  close(): Promise<void>;
}

export interface PluginOsJob {
  readonly id: string;
  readonly task: string;
  readonly data: PluginJson;
  readonly dueAt: number;
}

export type TrustedPluginContextV11 = TrustedPluginContextV10 & {
  /** Device-local credentials isolated to the project and exact release. */
  readonly secrets?: {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    remove(key: string): Promise<void>;
  };
  /** Read access to user-selected folders for this activation. */
  readonly externalFolders?: { request(): Promise<PluginExternalFolder | null> };
  /** Windows Task Scheduler wakes Lode to deliver one-shot tasks in the approved project. */
  readonly backgroundJobs?: {
    register(task: string, handler: (job: PluginOsJob) => void | Promise<void>): PluginCleanup;
    schedule(task: string, data: PluginJson, dueAt: number): Promise<string | null>;
    list(): Promise<readonly PluginOsJob[]>;
    cancel(id: string): Promise<boolean>;
  };
  readonly cli?: {
    register(action: string, handler: (args: readonly string[]) => void | Promise<void>): PluginCleanup;
  };
  readonly protocol?: {
    register(action: string, handler: (url: URL) => void | Promise<void>): PluginCleanup;
  };
};

export interface TrustedPluginModuleV11 {
  activate(api: TrustedPluginContextV11): ReturnType<TrustedPluginModule['activate']>;
}

export interface CommunityPluginManifestV12 extends Omit<CommunityPluginManifestV11, 'apiVersion'> {
  apiVersion: 12;
}

/** UTF-16 offsets in LF-normalized text. Anchor and head preserve direction. */
export interface PluginEditorRanges {
  ranges: readonly { anchor: number; head: number }[];
  mainIndex: number;
}

export interface PluginEditorDocument extends PluginEditorRanges {
  path: string;
  markdown: string;
}

export interface CommunityHostContextV12 extends CommunityHostContextV7 {
  editor: CommunityHostContextV7['editor'] & {
    /** Invocation snapshot, up to 256 KiB of Markdown and 64 ranges. Requires editor:read. */
    snapshot(): Promise<PluginEditorDocument | null>;
    /** Text changes form one undo step. Pass [] with a selection to move the cursor without changing text.
     * Changes use snapshot offsets and selections use result offsets.
     * Requires editor:write. Rejects if the original editor, text, or selection changed. */
    applyTransaction(changes: readonly PluginTextChange[], selection?: PluginEditorRanges): Promise<void>;
  };
}

type PluginContextV12<Context> = Omit<Context, keyof CommunityHostContextV12> & CommunityHostContextV12;
export type CommunityCommandContextV12 = PluginContextV12<CommunityCommandContextV3>;
export type CommunityPanelContextV12 = PluginContextV12<CommunityPanelContextV3>;

export interface CommunityPluginModuleV12 extends Omit<CommunityPluginModuleV11, 'commands' | 'panels'> {
  commands?: Readonly<Record<string, (context: CommunityCommandContextV12) => void | Promise<void>>>;
  panels?: Readonly<Record<string, (context: CommunityPanelContextV12) => PluginPanelViewV7 | Promise<PluginPanelViewV7>>>;
}

export interface CommunityPluginManifestV13 extends Omit<CommunityPluginManifestV12, 'apiVersion'> {
  apiVersion: 13;
}

export type CommunityPluginModuleV13 = CommunityPluginModuleV12;

export interface PluginSourceRange {
  /** Half-open UTF-16 offsets in the BOM-free, LF-normalized Markdown. */
  from: number;
  to: number;
}

export interface PluginLinkDestination {
  path: string;
  kind: 'note' | 'attachment';
  /** Decoded text after the hash, or an empty string. */
  fragment: string;
}

export interface PluginPositionedLink extends PluginSourceRange {
  target: string;
  wiki: boolean;
  label: string;
  destination: PluginLinkDestination | null;
}

export interface PluginNoteMetadataV14 extends PluginNoteMetadata {
  positions: {
    /** Includes the opening and closing delimiters. */
    frontmatter: PluginSourceRange | null;
    headings: readonly (PluginSourceRange & { title: string; level: number })[];
    blocks: readonly (PluginSourceRange & { id: string })[];
    links: readonly PluginPositionedLink[];
    embeds: readonly PluginPositionedLink[];
  };
}

export type PluginFrontmatterValue = null | boolean | number | string | PluginFrontmatterValue[] | PluginFrontmatter;
export interface PluginFrontmatter { [key: string]: PluginFrontmatterValue }
export interface PluginFrontmatterSnapshot {
  data: PluginFrontmatter;
  /** Original Markdown for the conflict check. Pass it back unchanged. */
  expected: string;
}

export type CommunityNoteOperationsV14 = Omit<CommunityHostContextV12['notes'], 'metadata'> & {
  metadata(path: string): Promise<PluginNoteMetadataV14>;
  /** Resolve a raw destination from a project note, or from the project root with an empty source path. Defaults to wiki-link rules. */
  resolveLink(sourcePath: string, target: string, wiki?: boolean): Promise<PluginLinkDestination | null>;
  readFrontmatter(path: string): Promise<PluginFrontmatterSnapshot>;
  /** Replace the mapping as one undoable edit if the note still matches expected. */
  updateFrontmatter(path: string, expected: string, data: PluginFrontmatter): Promise<void>;
};

export type PluginVaultChange = PluginFileChange & { cursor: number };
export type PluginEventV14 = PluginEventV7
  /** Up to 32 journal entries in cursor order. Use files.changes for replay. */
  | { type: 'vault-change'; changes: readonly PluginVaultChange[] }
  /** The note's normalized Markdown changed, including body-only edits. */
  | { type: 'note-cache-change'; path: string; origin: PluginFileChange['origin'] };

export interface CommunityHostContextV14 extends CommunityHostContextV12 {
  notes: CommunityNoteOperationsV14;
}

type PluginContextV14<Context> = Omit<Context, keyof CommunityHostContextV14> & CommunityHostContextV14;
export type CommunityCommandContextV14 = PluginContextV14<CommunityCommandContextV12>;
export type CommunityPanelContextV14 = PluginContextV14<CommunityPanelContextV12>;
type PluginLifecycleV14 = NonNullable<NonNullable<CommunityPluginModuleV7['events']>['note-save']>;
type EventForV14<Event, Type> = Event extends { type: infer Types } ? Type extends Types
  ? Omit<Event, 'type'> & { type: Type } : never : never;

export type CommunityLifecycleContextV14<Event extends PluginEventV14 = PluginEventV14> =
  Omit<Parameters<PluginLifecycleV14>[0], 'event' | 'notes'> & {
    event: Event;
    notes: Omit<CommunityNoteOperationsV14, 'open'>;
  };

export interface CommunityPluginManifestV14 extends Omit<CommunityPluginManifestV13, 'apiVersion' | 'events'> {
  apiVersion: 14;
  events?: readonly PluginEventV14['type'][];
}

export interface CommunityPluginModuleV14 extends Omit<CommunityPluginModuleV13, 'commands' | 'panels' | 'events'> {
  commands?: Readonly<Record<string, (context: CommunityCommandContextV14) => void | Promise<void>>>;
  panels?: Readonly<Record<string, (context: CommunityPanelContextV14) => PluginPanelViewV7 | Promise<PluginPanelViewV7>>>;
  events?: { readonly [Type in PluginEventV14['type']]?:
    (context: CommunityLifecycleContextV14<EventForV14<PluginEventV14, Type>>) => void | Promise<void> };
}

export type PluginContextMenuSurface = PluginMenuSurface | 'tab' | 'custom-view' | 'status';

export interface PluginActionContext {
  readonly surface: PluginContextMenuSurface | 'command';
  /** Project-relative target, or null for the workspace and custom tabs. The root is ''. */
  readonly path: string | null;
  readonly kind: PluginFileTreeItem['kind'] | 'custom-view' | null;
  readonly pane: number;
  readonly view: NonNullable<PluginWorkspaceContext['view']>;
  readonly selection: string;
  /** Opaque tab path for a custom view. */
  readonly viewPath?: string;
}

export interface PluginDynamicCommand {
  title: string;
  keywords?: string;
  /** Return true to enable, false or an explanation to disable, or null to hide. */
  available?(context: PluginActionContext): boolean | string | null;
  run(context: PluginActionContext): void | Promise<void>;
}

export interface PluginMenuItem {
  label: string;
  disabled?: boolean;
  run(context: PluginActionContext): void | Promise<void>;
}

export interface PluginSettingsPageContext {
  readonly signal: AbortSignal;
  getValues(): PluginSettings;
  /** Patch declared profile settings. Unspecified values are preserved. */
  update(values: Readonly<Record<string, PluginSettingValue>>): Promise<void>;
  onChange(listener: (values: PluginSettings) => void): PluginCleanup;
}

export interface PluginCustomModal {
  title: string;
  mount(container: HTMLElement, context: {
    readonly signal: AbortSignal;
    close(result?: PluginJson): void;
  }): void | PluginCleanup;
}

export interface PluginEditorSuggestionContext extends PluginEditorSnapshot {
  readonly cursor: number;
  readonly line: string;
  readonly lineStart: number;
  readonly explicit: boolean;
  readonly signal: AbortSignal;
}

export interface PluginEditorSuggestionResult {
  /** UTF-16 offsets on the cursor's line, spanning the cursor. to defaults to the cursor. */
  from: number;
  to?: number;
  items: readonly PluginCompletion[];
}

export interface PluginViewState {
  readonly pane: number;
  readonly selected: boolean;
  readonly focused: boolean;
  readonly visible: boolean;
  readonly pinned: boolean;
  readonly title: string;
  readonly data: PluginJson;
}

export interface PluginViewHandle {
  readonly id: string;
  /** Opaque tab path for getPanes(), moveTab(), and tab menu contexts. */
  readonly path: string;
  readonly signal: AbortSignal;
  getState(): PluginViewState;
  setState(data: PluginJson): void;
  setTitle(title: string): void;
  focus(): Promise<boolean>;
  close(): Promise<boolean>;
}

export interface PluginCustomView {
  title: string;
  /** Called once per open instance. */
  create(view: PluginViewHandle): {
    /** Called each time the tab's content is shown. Return cleanup for this mount. */
    mount(container: HTMLElement, signal: AbortSignal): void | PluginCleanup;
    onChange?(state: PluginViewState): void;
    onClose?(): void;
  };
}

export interface PluginViewWorkspace {
  getPanes(): PluginPaneState;
  /** Receives the current snapshot, then changes to layout, tabs, and focus. */
  onPaneChange(listener: (state: PluginPaneState) => void): PluginCleanup;
  registerViewType(id: string, view: PluginCustomView): PluginCleanup;
  createView(id: string, options?: { pane?: number; state?: PluginJson }): Promise<PluginViewHandle | null>;
  getViews(id?: string): readonly PluginViewHandle[];
}

interface TrustedPluginUiV13 {
  readonly commands: {
    register(id: string, command: PluginDynamicCommand): PluginCleanup;
    /** Recheck availability when plugin-owned state changes. */
    invalidate(): void;
  };
  readonly menus: {
    register(id: string, surface: PluginContextMenuSurface,
      items: (context: PluginActionContext) => readonly PluginMenuItem[]): PluginCleanup;
  };
  readonly settingsPages: {
    register(id: string, page: {
      title: string;
      mount(container: HTMLElement, context: PluginSettingsPageContext): void | PluginCleanup;
    }): PluginCleanup;
  };
  readonly dialogs: TrustedPluginContextV8['dialogs'] & {
    /** Resolves with the supplied result, or undefined on dismissal. */
    open(modal: PluginCustomModal): Promise<PluginJson | undefined>;
  };
  readonly editor: {
    registerSuggestions(id: string, provide: (context: PluginEditorSuggestionContext) =>
      PluginEditorSuggestionResult | null | Promise<PluginEditorSuggestionResult | null>): PluginCleanup;
  };
}

type TrustedPluginV13Platform<Context> = Context extends { platform: 'desktop'; workspace: infer Workspace }
  ? Context & TrustedPluginUiV13 & { readonly workspace: Workspace & PluginViewWorkspace }
  : Context & TrustedPluginUiV13 & { readonly workspace: PluginViewWorkspace };

export type TrustedPluginContextV13 = TrustedPluginV13Platform<TrustedPluginContextV11>;

export interface TrustedPluginModuleV13 {
  activate(api: TrustedPluginContextV13): ReturnType<TrustedPluginModule['activate']>;
}

export interface PluginMarkdownSyntaxV15 extends PluginMarkdownSyntax {
  /** Interpret the bracketed body as inline Markdown. Omit for literal text. */
  body?: 'markdown' | 'literal';
}

export interface CommunityPluginManifestV15 extends Omit<CommunityPluginManifestV14, 'apiVersion' | 'markdownSyntax'> {
  apiVersion: 15;
  markdownSyntax?: readonly PluginMarkdownSyntaxV15[];
}

export type CommunityPluginModuleV15 = CommunityPluginModuleV14;

export interface PluginMarkdownInline {
  /** The full `publisher.plugin/id` name. */
  readonly name: string;
  /** The source inside the brackets. */
  readonly text: string;
  /** Lode's default styled HTML, including the rendered body. */
  readonly html: string;
}

interface PluginMarkdownRenderLocation {
  readonly surface: PluginMarkdownSurface;
  /** Project-relative path of the note whose markup is being rendered. */
  readonly path: string;
  /** Project-relative path of the note that owns the render. */
  readonly hostPath: string;
}

export type PluginMarkdownRenderContext = PluginMarkdownRenderLocation & (
  | { readonly scope: 'note' | 'widget'; readonly depth: 0; readonly fragment: '' }
  | { readonly scope: 'embed'; readonly depth: number; readonly fragment: string }
) & {
  /** Aborted when the render is replaced or disposed, or the hook is unregistered. */
  readonly signal: AbortSignal;
};

export interface PluginMarkdownExtensions extends PluginMarkdownSerializers {
  /** Serialize an owned inline declaration. Return null for the default output. HTML is sanitized by Lode. */
  registerInlineSerializer(id: string, serialize: (inline: PluginMarkdownInline) => string | null): PluginCleanup;
  /** Mount synchronously for each rendered root, widget, or note embed. A returned cleanup runs on abort. */
  registerRenderHook(surface: PluginMarkdownSurface,
    hook: (root: HTMLElement, context: PluginMarkdownRenderContext) => void | PluginCleanup): PluginCleanup;
}

export type TrustedPluginContextV15 = TrustedPluginContextV13 & { readonly markdown: PluginMarkdownExtensions };

export interface TrustedPluginModuleV15 {
  activate(api: TrustedPluginContextV15): ReturnType<TrustedPluginModule['activate']>;
}

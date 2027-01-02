import { invoke } from '@tauri-apps/api/core';
import { registerLiveTable } from '../lib/plugin-tables';
import { registerTableFormula } from '../lib/markdown-table-formulas';
import { openUrl } from '@tauri-apps/plugin-opener';
import { untrack } from 'svelte';
import type { Extension } from '@codemirror/state';
import type { PluginCleanup, PluginFileTreeBadge, PluginFileTreeDropTarget, PluginFileTreeItem, PluginMarkdownExtensions,
  PluginMarkdownRenderContext, PluginMarkdownSurface, PluginTaskEdit,
  PluginBasesExtensions, PluginFileViewerOptions, PluginGraphExtensions, PluginMount, PluginScopedHotkey, TrustedPluginDesktop,
  TrustedPluginContextV15, TrustedPluginModuleV15, PluginPermission,
  PluginActionContext, PluginContextMenuSurface, PluginCustomView, PluginDynamicCommand, PluginMenuItem,
  PluginCustomModal, PluginJson, PluginPaneState, PluginSettings, PluginSettingValue, PluginViewWorkspace } from '@lode/plugin-sdk';
import { platformPluginPermissions, type InstalledPlugin } from './community.svelte';
import { normalizeChord } from '../lib/keyboard';
import { safeRelative } from '../lib/paths';
import { message } from '../lib/workspace.svelte';
import { t } from '../lib/i18n.svelte';
import { savedPluginMounts } from '../lib/plugin-saved-mounts';
import { pluginPlatform, type PluginExternalRequest } from '../lib/plugin-platform';
import type { OfficialExportAccess } from '../lib/plugin-export';
import { mobileApp } from '../lib/mobile';
import type { MarkdownSerializer } from '../lib/plugin-markdown';
import type { BaseFunction, BaseFunctions } from '../lib/bases/expression';
import { pluginFormulaResult, validateBaseViewOptions } from '../lib/plugin-bases';
import type { LiveBaseView } from '../lib/plugin-bases';
import type { GraphColorContribution, GraphLayoutContribution } from '../lib/project-graph';
import { projectGitId, type GitRequest, type ProjectGitAccess } from '../lib/plugin-project-git';
import type { CanvasMount, VisualWorkspaceAccess } from '../lib/plugin-visual-workspace';
import type { GraphBookmark } from '../lib/bookmarks';
import { ManagedPluginView, type PluginViewPosition } from '../lib/plugin-view-lifecycle';
import type { EditorSuggestionProvider } from '../lib/plugin-editor';
import { vimCodeNavigation } from '../lib/vim-code-navigation';
import { codeFences } from '../lib/code-fences';
import type { MeasurePluginCallback, PluginPerformance } from './performance';

type Host = Pick<TrustedPluginDesktop, 'transfers' | 'notes' | 'journal' | 'projectFiles' | 'conversion'> & {
  files: Omit<TrustedPluginDesktop['files'], 'mounts'>;
  workspace: Pick<TrustedPluginDesktop['workspace'], 'getLayout' | 'setLayout' | 'openView' | 'openFile'>;
  panes: Pick<TrustedPluginDesktop['workspace'], 'getPanes' | 'splitPane' | 'closePane' | 'focusPane' | 'setPaneView' | 'moveTab' | 'closeTab'>;
  windows: TrustedPluginDesktop['windows'];
  dialogs: TrustedPluginContextV15['dialogs'] & {
    open(modal: PluginCustomModal & { wide?: boolean }): Promise<PluginJson | undefined>;
  };
  exports(): OfficialExportAccess;
  visualWorkspace(): VisualWorkspaceAccess;
  projectGit(): ProjectGitAccess;
  captureEditor: NonNullable<TrustedPluginContextV15['editor']['capture']>;
  viewPosition(path: string): PluginViewPosition | undefined;
  saveSettings(values: Readonly<Record<string, PluginSettingValue>>): Promise<void>;
};
type Session = { plugin: InstalledPlugin; controller: AbortController; grants: readonly PluginPermission[];
  settingsChanged?: (values: PluginSettings) => void };
type Mounted = { owner: string; mount: PluginMount };
type View = Mounted & { path: string; title: string; scope?: string; managed?: ManagedPluginView; close?: PluginCleanup };
type Command = Omit<PluginDynamicCommand, 'run' | 'available'> & {
  id: string; plugin: InstalledPlugin;
  available(context: PluginActionContext): boolean | string | null;
  run(context: PluginActionContext): Promise<boolean>;
};
type Menu = { id: string; surface: PluginContextMenuSurface; items(context: PluginActionContext): readonly PluginMenuItem[] };
type Widget = Mounted & { location: 'workspace' | 'note' | 'status'; key: number };
type Markdown = Mounted & { surface: PluginMarkdownSurface };
type MarkdownHook = { surface: PluginMarkdownSurface; mount(root: HTMLElement, context: PluginMarkdownRenderContext): void };
type FileViewer = Mounted & { extension: string; searchOnly: boolean; search?: import('../lib/search-attachments').AttachmentSearchProvider };
type FileTreeBadge = PluginFileTreeBadge & { path: string };
type TabBadge = FileTreeBadge & { paneId: string };
type BaseFormula = { id: string; calculate: BaseFunction };
const prefix = 'plugin-view:';
const visualWorkspaceCommandIds = new Set(['vault-graph', 'local-graph-map', 'property-board']);
const projectGitCommandIds = new Set(['vault-git', 'git-note-diff', 'git-note-history']);
const validId = /^[a-z0-9][a-z0-9-]{0,47}$/;
const pass = () => {};

async function editorModules() {
  const { pluginCodeMirror } = await import('../components/Editor.svelte');
  return pluginCodeMirror;
}

export function pluginProtocolUrl(value: string) {
  if (!value.startsWith('lode://plugin/') || value.length > 8192) return;
  try {
    const url = new URL(value);
    if (url.host === 'plugin' && !url.username && !url.password && /^\/[a-z0-9.-]+\/[a-z0-9-]+$/.test(url.pathname)) return url;
  } catch { /* Invalid URL. */ }
}

export class TrustedPlugins {
  views = $state.raw<View[]>([]);
  commands = $state.raw<Command[]>([]);
  commandRevision = $state(0);
  menus = $state.raw<Menu[]>([]);
  canvasViewers = $state.raw<{ owner: string; mount: CanvasMount }[]>([]);
  graphBookmarkViewers = $state.raw<{ project: string; open: (graph: GraphBookmark) => Promise<void> }[]>([]);
  exportPanels = $state.raw<Mounted[]>([]);
  settingsPages = $state.raw<(Mounted & { id: string; title: string })[]>([]);
  suggestions = $state.raw<EditorSuggestionProvider[]>([]);
  widgets = $state.raw<Widget[]>([]);
  markdown = $state.raw<Markdown[]>([]);
  markdownHooks = $state.raw<MarkdownHook[]>([]);
  serializers = $state.raw<MarkdownSerializer[]>([]);
  private taskEdits: PluginTaskEdit[] = [];
  editTask: PluginTaskEdit = (...args) => {
    for (const edit of this.taskEdits) {
      const changes = edit(...args);
      if (changes !== undefined) return changes;
    }
  };
  editors = $state.raw<Extension[]>([]);
  fileViewers = $state.raw<FileViewer[]>([]);
  badges = $state.raw<FileTreeBadge[]>([]);
  tabBadges = $state.raw<TabBadge[]>([]);
  baseViews = $state.raw<LiveBaseView[]>([]);
  baseFormulas = $state.raw<BaseFormula[]>([]);
  graphColors = $state.raw<GraphColorContribution[]>([]);
  graphLayouts = $state.raw<GraphLayoutContribution[]>([]);
  baseFunctions: BaseFunctions = $derived.by(() => {
    const functions = new Map(this.baseFormulas.map(({ id, calculate }) => [id, calculate] as const));
    for (const name of ['review-status', 'review-due']) {
      const calculate = functions.get(`lode-tools.tasks-planning/${name}`);
      const legacy = `lode-tools.runbooks/${name}`;
      if (calculate && !functions.has(legacy)) functions.set(legacy, calculate);
    }
    return functions;
  });
  dropTargets: PluginFileTreeDropTarget[] = [];
  hotkeys = $state.raw<(PluginScopedHotkey & { pluginName: string })[]>([]);
  fileTreeBadges = $derived.by(() => {
    const badges = new Map<string, FileTreeBadge[]>();
    for (const badge of this.badges) {
      const row = badges.get(badge.path) ?? [];
      row.push(badge);
      badges.set(badge.path, row);
    }
    return badges;
  });
  private protocols = new Map<string, (url: URL) => void | Promise<void>>();
  private sessions = new Map<string, Session>();
  private nextWidget = 0;
  private scope?: object;
  private pendingUrls: { value: string; expires: number }[] = [];
  private externalHooks = new Map<string, (request: PluginExternalRequest) => Promise<void>>();
  private pendingExternal: { request: PluginExternalRequest; expires: number }[] = [];
  private externalSequence = Promise.resolve();
  private externalWaiting = 0;
  private readonly paneListeners = new Set<(state: PluginPaneState) => void>();
  private publishedPanes = '';

  constructor(private readonly report: (id: string, error: string) => void,
    private readonly confirmExternal: (request: PluginExternalRequest, plugin: InstalledPlugin) => Promise<boolean>,
    private readonly performance: PluginPerformance) {}

  reconfigure(project: string | null, scope: object | undefined, plugins: InstalledPlugin[],
    allowed: (plugin: InstalledPlugin) => boolean, permissions: Map<string, readonly PluginPermission[]>,
    host: (owner: string, active: () => boolean, dispose: (fn: PluginCleanup) => PluginCleanup, signal: AbortSignal,
      grants: readonly PluginPermission[], measure: MeasurePluginCallback) => Host) {
    if (this.scope !== scope) this.stop();
    this.scope = scope;
    for (const [id, session] of this.sessions) {
      const replacement = plugins.find((plugin) => plugin.manifest.id === id && plugin.sha256 === session.plugin.sha256);
      const changed = replacement && JSON.stringify(replacement.settings) !== JSON.stringify(session.plugin.settings);
      if (!replacement || String(permissions.get(id) ?? []) !== String(session.grants)) {
        session.controller.abort();
        this.sessions.delete(id);
      } else {
        session.plugin = replacement;
        if (changed) session.settingsChanged?.(replacement.settings);
      }
    }
    if (!project || !scope) return;
    for (const plugin of plugins) if (!this.sessions.has(plugin.manifest.id)) {
      const controller = new AbortController();
      const grants = permissions.get(plugin.manifest.id) ?? [];
      const session = { plugin, controller, grants };
      this.sessions.set(plugin.manifest.id, session);
      void this.activate(project, session, () => allowed(plugin), host);
    }
  }

  stop() {
    for (const session of this.sessions.values()) session.controller.abort();
    this.sessions.clear();
    this.publishedPanes = '';
  }

  syncWorkspace(state: PluginPaneState) {
    for (const view of untrack(() => this.views)) {
      if (view.managed && !view.managed.sync()) view.close?.();
    }
    const snapshot = JSON.stringify(state);
    if (this.publishedPanes === snapshot) return;
    this.publishedPanes = snapshot;
    for (const listener of [...this.paneListeners]) {
      if (this.paneListeners.has(listener)) listener(structuredClone(state));
    }
  }

  private async activate(project: string, session: Session,
    allowed: () => boolean, createHost: Parameters<TrustedPlugins['reconfigure']>[5]) {
    const { plugin, controller, grants } = session;
    const platformGrants = grants.filter((permission) => platformPluginPermissions.includes(permission));
    const owner = plugin.manifest.id;
    const activationStarted = this.performance.now();
    const measure = <T>(label: string, callback: () => T, elapsed = false) =>
      this.performance.callback(plugin.manifest, project, label, callback, elapsed);
    const mountView = <T>(callback: () => T) => this.performance.render(plugin.manifest, project, callback);
    const cleanupCallback = (fn: PluginCleanup) => measure('Cleanup', fn);
    const officialProjectGit = plugin.official && owner === projectGitId;
    const officialProjectPublish = plugin.official && owner === 'lode-tools.project-publish';
    const officialVisualWorkspace = plugin.official && owner === 'lode-tools.visual-workspace';
    const officialEbookReader = plugin.official && owner === 'lode-tools.ebook-reader';
    const officialImages = plugin.official && owner === 'lode-tools.image-grids';
    const { signal } = controller;
    const active = () => !signal.aborted && allowed();
    const dispose = (fn: PluginCleanup) => {
      let pending = true;
      const cleanup = () => {
        if (!pending) return;
        pending = false;
        signal.removeEventListener('abort', cleanup);
        try { fn(); } catch (error) { this.report(owner, message(error)); }
      };
      if (active()) signal.addEventListener('abort', cleanup, { once: true });
      else cleanup();
      return cleanup;
    };
    const check = () => { if (!active()) throw new Error(t('Trusted plugin access is no longer active.')); };
    const wrap = <Context extends { signal: AbortSignal }>(
      mount: (root: HTMLElement, context: Context) => void | PluginCleanup,
      onError?: () => void,
    ) => (root: HTMLElement, context: Context) => {
      if (!active() || context.signal.aborted) return;
      const mounted = new AbortController();
      const cleanup = dispose(() => mounted.abort());
      context.signal.addEventListener('abort', cleanup, { once: true });
      try {
        const result = mountView(() => mount(root, { ...context, signal: mounted.signal }));
        if (result) {
          if (mounted.signal.aborted) cleanupCallback(result);
          else mounted.signal.addEventListener('abort', () => {
            try { cleanupCallback(result); } catch (error) { this.report(owner, message(error)); }
          }, { once: true });
        }
      } catch (error) { this.report(owner, message(error)); onError?.(); cleanup(); }
      return () => { context.signal.removeEventListener('abort', cleanup); cleanup(); };
    };
    const add = <K extends 'views' | 'widgets' | 'editors' | 'markdown' | 'markdownHooks' | 'serializers' | 'fileViewers'
      | 'badges' | 'tabBadges' | 'dropTargets' | 'hotkeys' | 'baseViews' | 'baseFormulas' | 'graphColors' | 'graphLayouts'
      | 'commands' | 'menus' | 'settingsPages' | 'suggestions' | 'exportPanels' | 'canvasViewers' | 'graphBookmarkViewers'>(key: K, value: TrustedPlugins[K][number]) => {
      check();
      (this[key] as unknown[]) = untrack(() => [...this[key], value]);
      return dispose(() => { (this[key] as unknown[]) = untrack(() => this[key].filter((entry) => entry !== value)); });
    };
    const run = async (callback: () => void | Promise<void>) => {
      if (!active()) return;
      try { await measure('Callback', callback, true); }
      catch (error) { this.report(owner, message(error)); }
    };
    try {
      const { parseMarkdown, ...modules } = await editorModules();
      check();
      const token = crypto.randomUUID();
      const common: Pick<TrustedPluginDesktop, 'tables' | 'document' | 'signal' | 'project' | 'settings' | 'onDispose' | 'addStyle' | 'codeMirror'> = {
        tables: {
          registerLiveTable: mount => {
            check();
            return dispose(registerLiveTable(document, owner, mount, error => this.report(owner, message(error))));
          },
          registerFormula: (name, aggregate) => {
            check();
            return dispose(registerTableFormula(name, aggregate));
          },
        },
        project, document, signal, settings: plugin.settings,
        onDispose: (cleanup) => dispose(() => cleanupCallback(cleanup)),
        addStyle: (css) => {
          check();
          const style = document.createElement('style');
          style.dataset.lodePlugin = owner;
          style.textContent = css;
          document.head.append(style);
          return dispose(() => style.remove());
        },
        codeMirror: {
          ...modules,
          codeFences,
          register: (extension) => add('editors', [extension]),
          registerCodeNavigation: (resolve, options) => {
            check();
            if (!grants.includes('editor:extensions') || typeof resolve !== 'function') {
              throw new Error(t('Code navigation requires editor:extensions and a resolver.'));
            }
            return add('editors', vimCodeNavigation.of({
              extendedMotions: options?.extendedMotions === true,
              get markdownMotions() { return options?.markdownMotions === true && untrack(active); },
              resolve: (request) => {
                if (!untrack(active)) return;
                try { return untrack(() => measure('Code navigation', () => resolve(request))); }
                catch (error) { this.report(owner, message(error)); }
              },
            }));
          },
        },
      };
      const serializeHtml = <Input>(serialize: (input: Input) => string | null) => (input: Input) => {
        if (!active()) return null;
        try {
          const html = measure('Markdown serializer', () => serialize(input));
          if (html === null || typeof html === 'string') return html;
          throw new Error(t('Markdown serializers must return HTML or null synchronously.'));
        } catch (error) { this.report(owner, message(error)); return null; }
      };
      const markdown: PluginMarkdownExtensions = {
        parse: (source) => { check(); return parseMarkdown(source); },
        registerTaskEdit: (edit) => {
          check();
          if (!grants.includes('editor:extensions') || !grants.includes('editor:write')) {
            throw new Error(t('Task edits need editor:extensions and editor:write.'));
          }
          const apply: PluginTaskEdit = (...args) => active() ? measure('Task edit', () => edit(...args)) : undefined;
          this.taskEdits.push(apply);
          return dispose(() => { this.taskEdits = this.taskEdits.filter((item) => item !== apply); });
        },
        registerSerializer: (id, serialize) => {
          check();
          const name = `${owner}/${id}`;
          if (!plugin.manifest.markdownBlocks?.some((block) => block.id === id) || typeof serialize !== 'function'
            || this.serializers.some((entry) => entry.kind === 'block' && entry.name === name)) throw new Error(t('Register one serializer per declared Markdown block.'));
          return add('serializers', { name, kind: 'block', serialize: serializeHtml(serialize) });
        },
        registerInlineSerializer: (id, serialize) => {
          check();
          const name = `${owner}/${id}`;
          if (!plugin.manifest.markdownSyntax?.some((inline) => inline.id === id) || typeof serialize !== 'function'
            || this.serializers.some((entry) => entry.kind === 'inline' && entry.name === name)) throw new Error(t('Register one serializer per declared Markdown inline rule.'));
          return add('serializers', { name, kind: 'inline', serialize: serializeHtml(serialize) });
        },
        registerRenderHook: (surface, hook) => {
          check();
          if (!['reading', 'live-preview', 'export'].includes(surface) || typeof hook !== 'function') {
            throw new Error(t('Choose a Markdown render surface and supply a hook.'));
          }
          const mounts = new Set<PluginCleanup>();
          let registered = true;
          const mount = wrap(hook);
          const remove = add('markdownHooks', { surface, mount(root, context) {
            if (!registered) return;
            const cleanup = mount(root, context);
            if (!cleanup) return;
            if (!registered || context.signal.aborted) { cleanup(); return; }
            const release = () => {
              mounts.delete(release);
              context.signal.removeEventListener('abort', release);
              cleanup();
            };
            mounts.add(release);
            context.signal.addEventListener('abort', release, { once: true });
          } });
          return dispose(() => {
            registered = false;
            remove();
            for (const release of [...mounts].reverse()) release();
          });
        },
      };
      const registerFileViewer = (extension: string, mount: PluginMount, searchText?: PluginFileViewerOptions['searchText'], searchOnly = false) => {
        const normalized = extension.toLowerCase().replace(/^\./, '');
        if (!validId.test(normalized)) throw new Error(t('Use a file extension such as csv.'));
        if (searchOnly && !grants.includes('attachments:read')) return pass;
        const search = searchText && grants.includes('attachments:read') ? {
          extension: normalized,
          cacheKey: `${owner}@${plugin.sha256}`,
          async extract(path: string, job: AbortSignal) {
            check();
            const combined = AbortSignal.any([signal, job]);
            combined.throwIfAborted();
            const passages = await measure('Attachment search', () => searchText(path, combined), true);
            combined.throwIfAborted();
            let total = 0;
            return { passages: passages.flatMap(({ text, label, locator }) => {
              total += text.length;
              if (total > 8_000_000 || !locator || locator.length > 4_096 || !text.trim()) return [];
              return [{ text, location: { kind: 'plugin' as const, owner, label: label.slice(0, 200), locator } }];
            }) };
          },
        } : undefined;
        return add('fileViewers', { owner, extension: normalized, mount: wrap(mount), search, searchOnly });
      };
      const registration = (id: string, callback: unknown, exists: boolean) => {
        check();
        if (!validId.test(id) || typeof callback !== 'function' || exists) throw new Error(t('Use a unique contribution ID and a callback.'));
      };
      const report = (error: unknown) => this.report(owner, message(error));
      const guardedHook = <Args extends unknown[], Result>(callback: (...args: Args) => Result, fallback: Result) => {
        let previousError: string | undefined;
        return (...args: Args): Result => {
          if (!untrack(active)) return fallback;
          try { return untrack(() => measure('Callback', () => callback(...args))); }
          catch (error) {
            const detail = message(error);
            if (detail !== previousError) {
              previousError = detail;
              queueMicrotask(() => { if (active()) report(error); });
            }
            return fallback;
          }
        };
      };
      const bases: PluginBasesExtensions = {
        registerView: (id, { title, options, mount }) => {
          const type = `${owner}:${id}`;
          registration(id, mount, this.baseViews.some((view) => view.type === type));
          if (!title.trim()) throw new Error(t('Enter a Bases view title.'));
          return add('baseViews', { type, title, options: validateBaseViewOptions(options), report,
            mount: (root, context) => {
              if (!active()) return;
              const cleanup = mountView(() => mount(root, context));
              return cleanup && (() => cleanupCallback(cleanup));
            },
          });
        },
        registerFormula: (id, calculate) => {
          const name = `${owner}/${id}`;
          registration(id, calculate, this.baseFormulas.some((formula) => formula.id === name));
          return add('baseFormulas', { id: name, calculate: (args) => {
            check();
            try { return pluginFormulaResult(untrack(() => measure('Bases formula', () => calculate(structuredClone(args))))); }
            catch (error) { throw new Error(t('Plugin formula “{name}”: {reason}', { name, reason: message(error) })); }
          } });
        },
      };
      const graph: PluginGraphExtensions = {
        registerNodeColor: (id, color) => {
          const name = `${owner}/${id}`;
          registration(id, color, this.graphColors.some((style) => style.id === name));
          return add('graphColors', { id: name, color: guardedHook((node: Parameters<typeof color>[0], center?: string): string | null => {
            const result = color(node, center);
            if (result === null || (typeof result === 'string' && /^#[a-f0-9]{6}$/i.test(result))) return result;
            throw new Error(t('Graph node colors must be six-digit hex values or null.'));
          }, null) });
        },
        registerLayout: (id, title, layout) => {
          const name = `${owner}/${id}`;
          registration(id, layout, this.graphLayouts.some((entry) => entry.id === name));
          if (!title.trim()) throw new Error(t('Enter a graph layout title.'));
          return add('graphLayouts', { id: name, title, layout: guardedHook((input: Parameters<typeof layout>[0]) => {
            const points = layout(input);
            if (!Array.isArray(points)) throw new Error(t('Graph layouts must return an array of points synchronously.'));
            return points.map(({ id, x, y }) => ({ id, x, y }));
          }, []) });
        },
      };
      const host = createHost(owner, active, dispose, signal, grants, measure);
      const desktop = mobileApp ? undefined : {
        workspace: {
          ...host.workspace,
          ...host.panes,
          registerTabBadge: (paneId, path, { text, tooltip, tone }) => {
            const state = host.panes.getPanes();
            const index = state.paneIds?.indexOf(paneId) ?? -1;
            if (!state.panes[index]?.tabs.some((tab) => tab.path === path) || !text?.trim()) {
              throw new Error(t('Choose an open tab and badge text.'));
            }
            return add('tabBadges', { paneId, path, text: text.trim().slice(0, 32), tooltip: tooltip?.slice(0, 240), tone });
          },
          registerView: (id, title, mount) => {
            const path = `${prefix}${owner}/${id}`;
            if (!validId.test(id) || !title.trim() || this.views.some((entry) => entry.path === path)) throw new Error(t('Use a unique view ID and a title.'));
            return add('views', { owner, path, title, mount: wrap(mount) });
          },
          openView: (id, pane) => {
            check();
            const path = `${prefix}${owner}/${id}`;
            if (!this.views.some((entry) => entry.path === path)) throw new Error(t('Register this view before opening it.'));
            return host.workspace.openView(path, pane);
          },
          registerAttachmentSearch: (extension, mount, searchText) => registerFileViewer(extension, mount, searchText, true),
          registerWidget: (location, mount) => add('widgets', { owner, location, mount: wrap(mount), key: this.nextWidget++ }),
        },
        registerMarkdownHook: (surface, mount) => add('markdown', { owner, surface, mount: wrap(mount) }),
        registerProtocolHandler: (action, handler) => {
          check();
          const key = `/${owner}/${action}`;
          if (!validId.test(action) || this.protocols.has(key)) throw new Error(t('Use a unique protocol action ID.'));
          const callback = (url: URL) => { if (active()) return measure('Protocol handler', () => handler(url), true); };
          this.protocols.set(key, callback);
          const pending = this.pendingUrls.filter(({ expires }) => expires > Date.now());
          this.pendingUrls = pending.filter(({ value }) => pluginProtocolUrl(value)?.pathname !== key);
          for (const { value } of pending) if (pluginProtocolUrl(value)?.pathname === key) {
            queueMicrotask(() => { void this.dispatchProtocol(value); });
          }
          return dispose(() => { this.protocols.delete(key); });
        },
        files: { ...host.files, mounts: savedPluginMounts(token, active, dispose) },
        transfers: host.transfers,
        windows: host.windows,
        hotkeys: {
          register: ({ key, scope, run: handler }: PluginScopedHotkey) => {
            const chord = normalizeChord(key);
            if (!chord || typeof handler !== 'function') throw new Error(t('Use a valid shortcut and a handler.'));
            if (typeof scope === 'object' && scope && validId.test(scope.view)) {
              scope = { view: `${prefix}${owner}/${scope.view}` };
            } else if (scope !== 'workspace' && scope !== 'editor' && scope !== 'reading' && scope !== 'file-tree') {
              throw new Error(t('Choose a shortcut scope or a custom view ID.'));
            }
            return add('hotkeys', { key: chord, scope, pluginName: plugin.manifest.name, run: () => run(handler) });
          },
        },
        fileTree: {
          registerBadge: (path: string, { text, tooltip, tone }: PluginFileTreeBadge) => {
            if ((path !== '' && !safeRelative(path)) || !text?.trim()) throw new Error(t('Choose a file-tree path and badge text.'));
            return add('badges', { path, text: text.trim().slice(0, 32), tooltip: tooltip?.slice(0, 240), tone });
          },
          registerDropTarget: ({ path, label, accepts, onDrop }: PluginFileTreeDropTarget) => {
            if ((path !== '' && !safeRelative(path)) || !label?.trim() || typeof onDrop !== 'function') {
              throw new Error(t('Choose a file-tree path, a label, and a drop handler.'));
            }
            return add('dropTargets', {
              path, label: label.trim().slice(0, 80),
              accepts: (source) => {
                if (!active()) return false;
                try { return accepts ? measure('Drop target', () => accepts({ ...source })) === true : true; }
                catch (error) { this.report(owner, message(error)); return false; }
              },
              onDrop: (event) => run(() => onDrop(event)),
            });
          },
        },
      } satisfies Omit<TrustedPluginDesktop, keyof TrustedPluginContextV15 | 'workspace'> & {
        workspace: Omit<TrustedPluginDesktop['workspace'], 'registerFileViewer' | 'onPaneChange' | 'registerViewType' | 'createView' | 'getViews'>;
      };
      const register = (type: PluginExternalRequest['type'], action: string, callback: (request: PluginExternalRequest) => void | Promise<void>) => {
        check();
        const declared = type === 'cli' ? plugin.manifest.cliHooks : plugin.manifest.protocolHandlers;
        const key = `${type}:${owner}/${action}`;
        if (!declared?.includes(action) || this.externalHooks.has(key)) throw new Error(t('Register one callback for a declared external hook.'));
        this.externalHooks.set(key, async (request) => {
          if (active() && await this.confirmExternal(request, plugin) && active()) {
            await measure('External hook', () => callback(request), true);
          }
        });
        const pending = this.pendingExternal.filter(({ expires }) => expires > Date.now());
        const matches = ({ request }: typeof pending[number]) => request.type === type && request.owner === owner && request.action === action;
        this.pendingExternal = pending.filter((entry) => !matches(entry));
        for (const { request } of pending.filter(matches)) void this.dispatchExternal(request);
        return dispose(() => { this.externalHooks.delete(key); });
      };
      const platformApi = pluginPlatform(plugin.manifest, token, platformGrants, active, dispose,
        (error) => this.report(owner, message(error)),
        (action, handler) => register('cli', action, (request) => { if (request.type === 'cli') return handler(request.args); }),
        (action, handler) => register('protocol', action, (request) => { if (request.type === 'protocol') return handler(request.url); }),
        (handler) => measure('Background job callback', handler, true));
      const settingsListeners = new Set<(values: PluginSettings) => void>();
      const values = () => ({ ...untrack(() => session.plugin.settings) });
      const onSettingsChange = (callback: (settings: PluginSettings) => void, lifetime = signal) => {
        if (!active() || lifetime.aborted) return pass;
        const listener = (settings: PluginSettings) => callback(settings);
        settingsListeners.add(listener);
        const stop = () => {
          settingsListeners.delete(listener);
          lifetime.removeEventListener('abort', stop);
        };
        lifetime.addEventListener('abort', stop, { once: true });
        return stop;
      };
      const invalidate = () => { if (active()) this.commandRevision = untrack(() => this.commandRevision) + 1; };
      session.settingsChanged = () => {
        invalidate();
        for (const callback of settingsListeners) void run(() => callback(values()));
      };

      const viewTypes = new Map<string, { type: PluginCustomView; closeViews: Set<PluginCleanup> }>();
      const workspace: PluginViewWorkspace = {
        registerFileViewer: (extension, mount, options) => registerFileViewer(extension, mount, options?.searchText),
        getPanes: host.panes.getPanes,
        onPaneChange: (listener) => {
          check();
          const receive = (state: PluginPaneState) => { void run(() => listener(state)); };
          this.paneListeners.add(receive);
          receive(host.panes.getPanes());
          return dispose(() => { this.paneListeners.delete(receive); });
        },
        registerViewType: (id, type) => {
          registration(id, type.create, viewTypes.has(id));
          if (!type.title.trim()) throw new Error(t('Enter a view title.'));
          const entry = { type: { ...type }, closeViews: new Set<PluginCleanup>() };
          viewTypes.set(id, entry);
          return dispose(() => {
            viewTypes.delete(id);
            for (const close of entry.closeViews) close();
          });
        },
        createView: async (id, { pane, state = null } = {}) => {
          check();
          const entry = viewTypes.get(id);
          if (!entry) throw new Error(t('Register this view type before creating an instance.'));
          const instanceId = crypto.randomUUID();
          const scope = `${prefix}${owner}/${id}`;
          const path = `${scope}/${instanceId}`;
          const managed = new ManagedPluginView(instanceId, path, entry.type, state, {
            position: () => untrack(() => host.viewPosition(path)),
            focus: async (index) => await host.workspace.openView(path, index) && host.panes.focusPane(index),
            close: async (index) => {
              const closed = await host.panes.closeTab(path, index);
              if (closed && !host.viewPosition(path)) view.close?.();
              return closed;
            },
            refreshTitle: () => { this.views = untrack(() => [...this.views]); },
          }, report, { measure, mount: mountView });
          const view: View = { owner, path, scope, managed, mount: managed.mount, get title() { return managed.title; } };
          const unregister = add('views', view);
          let close = pass;
          close = dispose(() => {
            entry.closeViews.delete(close);
            unregister();
            managed.dispose();
          });
          view.close = close;
          entry.closeViews.add(close);
          try {
            if (await host.workspace.openView(path, pane) && active() && managed.sync()) return managed.handle;
            close();
            return null;
          } catch (error) { close(); throw error; }
        },
        getViews: (id) => {
          check();
          return untrack(() => this.views.flatMap(({ owner: pluginId, scope, managed }) =>
            pluginId === owner && managed && host.viewPosition(managed.handle.path) && (id === undefined || scope === `${prefix}${owner}/${id}`)
              ? [managed.handle] : []));
        },
      };
      const ui: Pick<TrustedPluginContextV15, 'commands' | 'menus' | 'settingsPages' | 'dialogs' | 'editor'> = {
        commands: {
          register: (id, command) => {
            const legacy = (officialVisualWorkspace && visualWorkspaceCommandIds.has(id)) ||
              (officialProjectGit && projectGitCommandIds.has(id));
            const key = legacy ? id : `trusted:${owner}:${id}`;
            registration(id, command.run, this.commands.some((entry) => entry.id === key));
            if (!command.title.trim()) throw new Error(t('Enter a command title.'));
            const available = guardedHook((context: PluginActionContext) => {
              const result = command.available ? command.available({ ...context }) : true;
              if (result === null || typeof result === 'boolean' || typeof result === 'string') return result;
              throw new Error(t('Command availability must return a boolean, explanation, or null synchronously.'));
            }, false);
            const registered: Command = { id: key, plugin, title: command.title, keywords: command.keywords, available,
              run: async (context) => {
                if (!active() || !untrack(() => this.commands.includes(registered)) || available(context) !== true) return false;
                try { await measure('Command', () => command.run({ ...context }), true); return true; }
                catch (error) { report(error); return false; }
              },
            };
            return add('commands', registered);
          },
          invalidate,
        },
        menus: {
          register: (id, surface, items) => {
            const key = `${owner}/${id}`;
            registration(id, items, this.menus.some((entry) => entry.id === key));
            const entry: Menu = { id: key, surface, items: guardedHook((context: PluginActionContext) => {
              const result = items({ ...context });
              if (!Array.isArray(result)) throw new Error(t('Menu items must be returned synchronously.'));
              return (result as readonly PluginMenuItem[]).filter((item) => item?.label?.trim() && typeof item.run === 'function')
                .map(({ label, disabled, run: action }) => ({
                  label, disabled, run: () => run(() => {
                    if (untrack(() => this.menus.includes(entry))) return action({ ...context });
                  }),
                }));
            }, []) };
            return add('menus', entry);
          },
        },
        settingsPages: {
          register: (id, page) => {
            const key = `${owner}/${id}`;
            registration(id, page.mount, this.settingsPages.some((entry) => entry.id === key));
            if (!page.title.trim()) throw new Error(t('Enter a settings page title.'));
            const mount = wrap((root, { signal: pageSignal }) => page.mount(root, {
              signal: pageSignal,
              getValues: values,
              update: async (patch) => {
                if (pageSignal.aborted) throw new Error(t('This settings page is closed.'));
                check();
                await host.saveSettings({ ...patch });
              },
              onChange: (callback) => onSettingsChange(callback, pageSignal),
            }));
            return add('settingsPages', { id: key, title: page.title, owner,
              mount,
            });
          },
        },
        dialogs: {
          ...host.dialogs,
          open: (modal) => host.dialogs.open({ title: modal.title, mount: (root, context) =>
            wrap(modal.mount, () => context.close())(root, context) }),
        },
        editor: {
          capture: host.captureEditor,
          registerSuggestions: (id, provide) => {
            const key = `${owner}/${id}`;
            registration(id, provide, this.suggestions.some((entry) => entry.id === key));
            const controller = new AbortController();
            const provider: EditorSuggestionProvider = {
              id: key, report, signal: controller.signal,
              active: () => active() && !controller.signal.aborted,
              provide: (...args) => measure('Editor suggestions', () => provide(...args), true),
            };
            const unregister = add('suggestions', provider);
            return dispose(() => { controller.abort(); unregister(); });
          },
        },
      };
      const officialProjectRead = plugin.official && grants.includes('vault:read') && grants.includes('attachments:read');
      const projectPublish = officialProjectRead && officialProjectPublish ? (() => {
        const access = host.exports();
        let url: string | undefined;
        const headers = { 'x-lode-preview-session': token };
        async function stop() {
          url = undefined;
          await invoke('community_publish_preview', new Uint8Array(), {
            headers: { ...headers, 'x-lode-preview-action': 'stop' },
          });
        }
        return { ...access.publish, livePreview: desktop ? {
          async replace(snapshot: ArrayBuffer) {
            check();
            url = await invoke<string>('community_publish_preview', snapshot, { headers });
            if (!active()) await stop();
            check();
          },
          open() {
            check();
            if (!url) throw new Error(t('Start the live preview before opening it.'));
            return openUrl(url);
          },
          stop,
          notify: access.document.notify,
        } : undefined };
      })() : undefined;
      const documentExport = officialProjectRead && desktop && owner === 'lode-tools.pandoc-export' ? {
        ...host.exports().document,
        registerPanel: (mount: PluginMount) => {
          registration('export-panel', mount, this.exportPanels.some((panel) => panel.owner === owner));
          return add('exportPanels', { owner, mount: wrap(mount) });
        },
        async native(action: object) {
          check();
          const reply: unknown = await invoke('community_native_export', { token, action });
          check();
          return reply;
        },
      } : undefined;
      const openWideDialog = (modal: PluginCustomModal) => host.dialogs.open({ title: modal.title, wide: true,
        mount: (root, context) => wrap(modal.mount, () => context.close())(root, context) });
      const projectGit = officialProjectRead && officialProjectGit && desktop ? (() => {
        const git = host.projectGit();
        const sendGit = async (request: GitRequest) => {
          check();
          const reply: unknown = await invoke('community_native_git', { token, action: request });
          check();
          return reply;
        };
        let schedule: ReturnType<typeof git.createSchedule> | undefined;
        return {
          conflictResolution: true,
          backupTools: true,
          reviewedMerge: true,
          recoveredHistory: true,
          createSchedule: () => schedule ??= git.createSchedule(sendGit, signal),
          watchAccess: git.watchAccess,
          watchNoteSaves: git.watchNoteSaves,
          prepareDiff: git.prepareDiff,
          openDialog: openWideDialog,
          request: (action: GitRequest, signal: AbortSignal) => git.request(action, sendGit, signal),
        };
      })() : undefined;
      const visualWorkspace = officialProjectRead && officialVisualWorkspace ? {
        ...host.visualWorkspace(),
        updateCanvasNote: grants.includes('vault:modify') ? host.notes?.update : undefined,
        registerCanvas: (mount: CanvasMount) => {
          registration('canvas-viewer', mount, this.canvasViewers.some((viewer) => viewer.owner === owner));
          return add('canvasViewers', { owner, mount: wrap(mount) });
        },
        registerGraphBookmarkViewer: (open: (graph: GraphBookmark) => Promise<void>) => {
          registration('graph-bookmark-viewer', open, this.graphBookmarkViewers.some((viewer) => viewer.project === project));
          return add('graphBookmarkViewers', { project, open: async ({ path, view }) => {
            check();
            await measure('Graph bookmark', () => open({ path, view }), true);
          } });
        },
        openDialog: openWideDialog,
      } : undefined;
      const calibreLibrary = desktop && officialEbookReader && grants.includes('attachments:read') ? {
        canImport: grants.includes('attachments:write') && grants.includes('folders:write'),
        async books(mount: string) {
          check();
          const result: unknown = await invoke('community_calibre_books', { token, mount });
          check();
          return result;
        },
        async epub(mount: string, id: number, uuid: string | null) {
          check();
          const result = await invoke<ArrayBuffer | number[]>('community_calibre_epub', { token, mount, id, uuid });
          check();
          return new Uint8Array(result);
        },
      } : undefined;
      const meetings = desktop && plugin.official && (owner === 'lode-tools.meeting-notes' || owner === 'lode-tools.tasks-planning');
      const calendar = meetings && grants.includes('network:request') && platformApi.secrets
        ? async (action: unknown) => {
            check();
            const result = await invoke('community_calendar', { token, action });
            check();
            return result;
          } : undefined;
      const shared = { calendar, ...common, ...platformApi, ...ui, markdown, bases, graph, calibreLibrary,
        onSettingsChange: (callback: (settings: PluginSettings) => void) => onSettingsChange(callback),
        notes: host.notes, journal: host.journal, projectFiles: host.projectFiles, conversion: host.conversion, projectPublish, documentExport, visualWorkspace, projectGit };
      const officialWritingTools = plugin.official && owner === 'lode-tools.spell-check';
      const mishkal = officialWritingTools && grants.includes('editor:extensions') ? async (text: string) => {
        check();
        const reading = await invoke<string>('community_mishkal', { token, text });
        check();
        return reading;
      } : undefined;
      const espeak = officialWritingTools && grants.includes('editor:read') ? {
        canAnnotate: grants.includes('editor:write'),
        async run(text: string, voice: string, rate: number, audio: boolean) {
          check();
          const bytes = await invoke<ArrayBuffer | number[]>('community_espeak', { token, text, voice, rate, audio });
          check();
          return new Uint8Array(bytes);
        },
      } : undefined;
      const imageSearch = desktop && officialImages && grants.includes('attachments:read') ? {
        t,
        async recognize(image: string, prompt: string, job: AbortSignal) {
          check();
          job.throwIfAborted();
          const result = await invoke<string>('community_image_search', { token, image, prompt });
          check();
          job.throwIfAborted();
          return result;
        },
      } : undefined;
      const api: TrustedPluginContextV15 & { mishkal?: typeof mishkal; espeak?: typeof espeak; imageSearch?: typeof imageSearch } = desktop
        ? { ...shared, ...desktop, mishkal, espeak, imageSearch, platform: 'desktop', workspace: { ...desktop.workspace, ...workspace } }
        : { ...shared, platform: 'mobile', workspace };
      Object.defineProperty(api, 'settings', { get: values, enumerable: true });
      const event = `lode:trusted-plugin:${token}`;
      const load = (received: Event) => {
        if (!active()) return;
        clearTimeout(timer);
        try {
          const activation = measure('Activation', () => {
            const entry = (received as CustomEvent<(cm: typeof modules) => TrustedPluginModuleV15>).detail(modules);
            return entry.activate(api);
          });
          Promise.resolve(activation).then((cleanup) => {
            if (!signal.aborted) this.performance.activated(owner, activationStarted, true);
            if (cleanup) dispose(() => cleanupCallback(cleanup));
          }).catch(failed);
        } catch (error) { failed(error); }
      };
      const failed = (error: unknown) => {
        if (!signal.aborted) {
          this.performance.activated(owner, activationStarted, false);
          this.report(owner, message(error));
        }
        controller.abort();
      };
      const timer = setTimeout(() => failed(new Error(t('The trusted WebView entry point did not load.'))), 5000);
      window.addEventListener(event, load, { once: true, signal });
      dispose(() => clearTimeout(timer));
      await invoke('community_activate_webview', { id: owner, sha256: plugin.sha256, token,
        project: desktop || platformGrants.length ? project : null, grants: platformGrants,
        projectGrants: desktop && (meetings || officialProjectGit || officialProjectPublish || officialEbookReader || officialWritingTools || officialImages) ? grants : undefined });
      if (desktop) dispose(() => { void invoke('community_mount', { token, action: { type: 'stop' } }).catch(() => {}); });
      if (platformGrants.length) dispose(() => { void invoke('community_platform', { token, action: { type: 'stop' } }).catch(() => {}); });
    } catch (error) {
       if (!signal.aborted) {
         this.performance.activated(owner, activationStarted, false);
         this.report(owner, message(error));
       }
      controller.abort();
    }
  }

  findDropTarget(path: string, source: PluginFileTreeItem) {
    return this.dropTargets.find((target) => target.path === path && target.accepts?.(source));
  }

  runHotkey(key: string, event: KeyboardEvent) {
    const element = event.target;
    if (!(element instanceof Element)) return false;
    const view = element.closest<HTMLElement>('[data-trusted-plugin-view]')?.dataset.trustedPluginView;
    const editable = element.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
    const local = this.hotkeys.find(({ key: chord, scope }) => chord === key && (
      typeof scope === 'object' ? scope.view === view
        : scope === 'editor' ? !!element.closest('.document-pane .cm-content')
        : !editable && (scope === 'reading' ? !!element.closest('.document-pane .reading-pane')
          : scope === 'file-tree' && !!element.closest('[data-lode-part="file-tree"]'))));
    const binding = local ?? (!editable && this.hotkeys.find(({ key: chord, scope }) => chord === key && scope === 'workspace'));
    if (!binding) return false;
    if (!event.repeat) void binding.run();
    return true;
  }

  renderMarkdown(surface: PluginMarkdownSurface, root: HTMLElement, path: string, signal: AbortSignal) {
    if (signal.aborted) return pass;
    const cleanups = this.markdown.filter((entry) => entry.surface === surface)
      .map(({ mount }) => mount(root, { path, signal }));
    const cleanup = () => {
      signal.removeEventListener('abort', cleanup);
      for (const dispose of cleanups.reverse()) dispose?.();
    };
    if (signal.aborted) cleanup();
    else signal.addEventListener('abort', cleanup, { once: true });
    return cleanup;
  }

  renderMarkdownScope(root: HTMLElement, context: PluginMarkdownRenderContext) {
    for (const hook of this.markdownHooks) {
      if (context.signal.aborted) break;
      if (hook.surface === context.surface) hook.mount(root, context);
    }
  }

  async dispatchProtocol(value: string, queue = false) {
    const url = pluginProtocolUrl(value);
    if (!url) return false;
    const handler = this.protocols.get(url.pathname);
    if (!handler) {
      if (queue) this.pendingUrls = [...this.pendingUrls.slice(-15), { value, expires: Date.now() + 30_000 }];
      return false;
    }
    try { await handler(url); }
    catch (error) { this.report(url.pathname.split('/')[1], message(error)); }
    return true;
  }

  dispatchExternal(request: PluginExternalRequest) {
    const key = `${request.type}:${request.owner}/${request.action}`;
    const handler = this.externalHooks.get(key);
    if (!handler) {
      this.pendingExternal = [...this.pendingExternal.filter(({ expires }) => expires > Date.now()).slice(-15),
        { request, expires: Date.now() + 120_000 }];
      return this.externalSequence;
    }
    if (this.externalWaiting >= 16) return this.externalSequence;
    this.externalWaiting++;
    const expires = Date.now() + 120_000;
    this.externalSequence = this.externalSequence.then(async () => {
      try {
        if (expires > Date.now() && this.externalHooks.get(key) === handler) await handler(request);
      }
      catch (error) { this.report(request.owner, message(error)); }
      finally { this.externalWaiting--; }
    });
    return this.externalSequence;
  }
}

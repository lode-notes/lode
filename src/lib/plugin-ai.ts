import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { mobileApp } from './mobile';
import type { AiScope, PluginCleanup } from '@lode/plugin-sdk';
import { withPluginSignal } from './plugin-signal';
import { language, t } from './i18n.svelte';
import { uiErrorMessage } from './ui-error-message';
import { compareVersions, supportsPluginApi, type InstalledPlugin } from '../plugins/community.svelte';
import type { ContextMenuItem } from './context-menu';
import type { PluginPerformance } from '../plugins/performance';

export const LODE_AI_PLUGIN_ID = 'lode-tools.ai';

export function isOfficialLodeAi(plugin: InstalledPlugin) {
  return !!plugin.official && plugin.manifest.id === LODE_AI_PLUGIN_ID
    && supportsPluginApi(plugin.manifest) && plugin.manifest.permissions.includes('ai:ask');
}

export function hasLodeAiUi(plugin: InstalledPlugin) {
  return isOfficialLodeAi(plugin) && plugin.manifest.permissions.includes('app:trusted');
}

export function hasLodeAiSearchAnswers(plugin: InstalledPlugin) {
  return hasLodeAiUi(plugin) && compareVersions(plugin.manifest.version, '0.6.0') >= 0;
}

export function lodeAiMenu(plugin: InstalledPlugin, kind: 'folder' | 'note' | 'text' | 'code',
  open: (command: string, action?: string) => Promise<void>): ContextMenuItem[] {
  const command = kind === 'folder' ? 'ask-project' : kind === 'note' ? 'ask-note' : 'ask-selection';
  if (!plugin.manifest.commands?.some(({ id }) => id === command)) return [];
  const ask = kind === 'folder' ? t('Ask AI about this folder…') : t('Ask AI…');
  const actions = [{ label: ask, run: () => open(command) }];
  if (kind !== 'folder' && compareVersions(plugin.manifest.version, '0.5.0') >= 0) {
    const presets = kind === 'code' ? [
      ['explain-code', t('Explain code')],
      ['review-code', t('Review code')],
      ['suggest-tests', t('Suggest tests')],
    ] : [
      ['summarize', t('Summarize')],
      kind === 'text' ? ['paraphrase', t('Paraphrase')] : ['outline', t('Create an outline')],
      ['action-items', t('Find action items')],
    ];
    for (const [id, label] of [...presets, ['research', t('Research')]]) {
      actions.push({ label, run: () => open(command, id) });
    }
  }
  return [{ label: t('Lode AI'), actions }];
}

type Provider = 'local' | 'open-ai' | 'claude' | 'gemini' | 'hugging-face' | 'custom';
type Endpoint = string | null;
type ModelAction = { kind: 'import' } | { kind: 'pull'; link: string };
type Ask = { provider: Provider; model: string; localEndpoint: Endpoint; customEndpoint: Endpoint;
  question: string; sources: readonly { label: string | null; markdown: string }[];
  history?: readonly { question: string; answer: string }[];
  thinkingLevel?: string; speed?: 'standard' | 'fast' };

export function aiConnectionHost(plugin: InstalledPlugin, active: () => boolean, signal: AbortSignal) {
  const identity = { id: plugin.manifest.id, sha256: plugin.sha256 };
  function check() {
    signal.throwIfAborted();
    if (!active()) throw new Error('AI access is no longer active.');
  }
  async function run<T>(command: string, args: object, operation: AbortSignal) {
    check();
    return withPluginSignal(signal, operation, async (live) => {
      const request = crypto.randomUUID();
      const cancel = () => { void invoke('community_ai_cancel', { request }).catch(() => {}); };
      live.addEventListener('abort', cancel, { once: true });
      try {
        const result = await invoke<T>(command, { ...identity, ...args, request });
        if (live.aborted) throw new Error('AI request cancelled.');
        check();
        return result;
      } catch (error) {
        throw new Error(uiErrorMessage(error));
      } finally { live.removeEventListener('abort', cancel); }
    });
  }
  return {
    t,
    get language() { return language.current; },
    mobile: mobileApp,
    async key(provider: Provider, endpoint: Endpoint, action: 'status' | 'save' | 'remove', key?: string) {
      check();
      const saved = await invoke<boolean>('community_ai_key', { ...identity, provider, endpoint, action, key: key ?? null });
      check();
      return saved;
    },
    ask: (ask: Ask, operation: AbortSignal) => run<string>('community_ai_ask', { ask }, operation),
    research: (query: string, token: string, operation: AbortSignal) =>
      run<unknown>('community_ai_research', { query, token }, operation),
    async openResearch(url: string) {
      check();
      const page = new URL(url);
      if (page.protocol === 'https:' && !page.username && !page.password) await openUrl(page.href);
    },
    listModels: (provider: Provider, endpoint: Endpoint, operation: AbortSignal) =>
      run<string[]>('community_ai_list_models', { provider, endpoint }, operation),
    modelOptions: (provider: Provider, endpoint: Endpoint, model: string, operation: AbortSignal) => {
      check();
      return withPluginSignal(signal, operation, async (live) => {
        const options = await invoke<{ thinkingLevels: string[]; fast: boolean }>(
          'community_ai_model_options', { ...identity, provider, endpoint, model },
        );
        live.throwIfAborted();
        check();
        return options;
      });
    },
    model: (endpoint: string, action: ModelAction, operation: AbortSignal) =>
      run<string | null>('community_ai_model', { endpoint, action }, operation),
  };
}

type ConnectionHost = ReturnType<typeof aiConnectionHost>;
type SearchView = {
  query: string;
  results: readonly { path: string; excerpt: string; open(): void }[];
};
type AiPassage = { from: number; anchor: string; anchorOffset: number; length: number };
type ChatContext = {
  initialScope: AiScope; path: string; folder?: string; selection: string; selectionFrom?: number; notes: readonly string[];
  initialAction?: string;
  checkNote(path: string, signal: AbortSignal): Promise<void>;
  read(path: string, signal: AbortSignal): Promise<string>;
  search(term: string): readonly string[];
  searchAttachments?(term: string, signal: AbortSignal): Promise<readonly { label: string; markdown: string; open(): Promise<void> }[]>;
  active(): boolean;
  copy(text: string): Promise<void>;
  insert?: (text: string, replaceSelection?: boolean) => boolean;
  reviewInEditor?: (text: string) => boolean;
  applyEdits?: (edits: readonly { path: string; expected: string; markdown: string }[]) => Promise<void>;
  actionFiles?: () => readonly { path: string; kind: 'note' | 'attachment' }[];
  prepareRelocation?: (kind: 'rename' | 'move', path: string, destination: string, signal: AbortSignal) =>
    Promise<{ to: string; apply(): Promise<void> }>;
  save(title: string, text: string): Promise<boolean>;
  openNote(path: string, passage?: AiPassage): Promise<void>;
};
type AiUi = {
  mountChat(root: HTMLElement, view: ChatContext & { host: ConnectionHost }): PluginCleanup;
  mountSettings(root: HTMLElement, host: ConnectionHost & { openMcp?: () => void }): PluginCleanup;
  mountMcp?(root: HTMLElement, view: McpView): PluginCleanup;
  mountSearchAnswer?(root: HTMLElement, view: SearchView & { host: ConnectionHost }): PluginCleanup;
};

export type McpRequest = { action: 'status' | 'stop' | 'testConnection' }
  | { action: 'start'; folder: string; allowDrafts: boolean; allowEdits?: boolean; allowAttachments?: boolean; semanticModel?: string;
    workflows?: readonly { name: string; title: string; argument: string; instructions: string }[] }
  | { action: 'disconnect'; id: string }
  | { action: 'rememberClient' | 'revokeClient'; id: string }
  | { action: 'finishDraft'; id: string; saved: boolean };

type McpEdit = { oldText: string; newText: string; line: number; column: number };
type McpProposal = { id: string; client: string; path: string } & (
  { kind?: 'new'; markdown: string } |
  ({ kind: 'edit' } & McpEdit) |
  { kind: 'batch'; edits: (McpEdit & { path: string })[] } |
  { kind: 'daily'; date: string }
);

export interface McpStatus {
  sharing: {
    url: string;
    token: string;
    folder: string;
    clients: { id: string; name: string; ready?: boolean; remembered?: boolean }[];
    allowDrafts: boolean;
    allowEdits?: boolean;
    allowAttachments?: boolean;
    semanticModel?: string;
    drafts: McpProposal[];
  } | null;
  activity: { time: number; client: string; action: string; outcome: string; path: string | null }[];
  rememberedClients?: { id: string; name: string; folder: string; allowDrafts: boolean; allowEdits: boolean; allowAttachments?: boolean }[];
  attachmentSearchAvailable?: boolean;
  connectionTest?: string;
  clientToken?: string;
  undoBatchId?: string;
  preparedEdit?: { path: string; previous: string; markdown: string };
  preparedBatch?: { path: string; previous: string; markdown: string }[];
}

export interface McpView {
  name: string;
  folders(): readonly string[];
  send(request: McpRequest): Promise<McpStatus>;
  saveDraft(id: string): Promise<McpStatus>;
  applyEdit(id: string): Promise<McpStatus>;
  copy(text: string): Promise<void>;
  applyBatch?(id: string, selected: number[]): Promise<McpStatus>;
  undoBatch?(id: string): Promise<McpStatus>;
  saveDaily?(id: string): Promise<McpStatus>;
}

type UiTiming = { performance: PluginPerformance; project: string | null };

export async function loadLodeAiUi(plugin: InstalledPlugin, signal: AbortSignal, timing: UiTiming): Promise<AiUi> {
  if (!hasLodeAiUi(plugin)) throw new Error(t('Update Lode AI from Official plugins to use its chat and model settings.'));
  signal.throwIfAborted();
  const { performance, project } = timing;
  const manifest = plugin.manifest;
  const started = performance.now();
  const token = crypto.randomUUID();
  const event = `lode:trusted-plugin:${token}`;
  return new Promise<AiUi>((resolve, reject) => {
    const timer = setTimeout(() => fail(new Error(t('Lode AI’s interface did not load.'))), 4000);
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener(event, load);
      signal.removeEventListener('abort', abort);
    };
    const fail = (reason: unknown) => { cleanup(); reject(reason); };
    const abort = () => fail(signal.reason);
    const load = (received: Event) => {
      try {
        const ui = performance.callback(manifest, project, 'Activation', () => (received as CustomEvent<() => AiUi>).detail());
        if (typeof ui?.mountChat !== 'function' || typeof ui.mountSettings !== 'function') {
          throw new Error(t('This Lode AI release has no compatible interface.'));
        }
        cleanup();
        const mount = (run: () => PluginCleanup) => {
          const cleanup = performance.render(manifest, project, run);
          return () => performance.callback(manifest, project, 'Cleanup', cleanup);
        };
        resolve({
          mountChat: (root, host) => mount(() => ui.mountChat(root, host)),
          mountSettings: (root, host) => mount(() => ui.mountSettings(root, host)),
          mountMcp: ui.mountMcp && ((root, view) => mount(() => ui.mountMcp!(root, view))),
          mountSearchAnswer: typeof ui.mountSearchAnswer === 'function'
            ? (root, view) => mount(() => ui.mountSearchAnswer!(root, view)) : undefined,
        });
      } catch (problem) { fail(problem); }
    };
    window.addEventListener(event, load, { once: true });
    signal.addEventListener('abort', abort, { once: true });
    void invoke('community_activate_webview', {
      id: plugin.manifest.id, sha256: plugin.sha256, token, officialAiUi: true,
    }).catch(fail);
  }).then((ui) => {
    performance.activated(manifest.id, started, true);
    return ui;
  }, (error) => {
    if (!signal.aborted) performance.activated(manifest.id, started, false);
    throw error;
  });
}

export function lodeAiSearchAddon(plugin: InstalledPlugin, active: () => boolean, timing: UiTiming) {
  let loaded: Promise<AiUi> | undefined;
  function load() {
    return loaded ??= loadLodeAiUi(plugin, new AbortController().signal, timing).catch((problem) => {
      loaded = undefined;
      throw problem;
    });
  }
  return (root: HTMLElement, view: SearchView) => mountLodeAiView(root, plugin, active, timing, '',
    (ui, signal) => ui.mountSearchAnswer?.(root, { ...view, host: aiConnectionHost(plugin, active, signal) }), load);
}

export function mountLodeAiSettings(root: HTMLElement, { plugin, active, openMcp, timing }: {
  plugin: InstalledPlugin; active: () => boolean; openMcp?: () => void; timing: UiTiming;
}) {
  return mountLodeAiView(root, plugin, active, timing, t('Loading model settings…'),
    (ui, signal) => ui.mountSettings(root, { ...aiConnectionHost(plugin, active, signal), openMcp }));
}

export function mountLodeMcp(root: HTMLElement, { plugin, active, view, timing }: {
  plugin: InstalledPlugin; active: () => boolean; view: McpView; timing: UiTiming;
}) {
  return mountLodeAiView(root, plugin, active, timing, t('Loading MCP sharing…'), (ui) => {
    if (!ui.mountMcp) throw new Error(t('Update Lode AI from Official plugins to use local MCP sharing.'));
    return ui.mountMcp(root, view);
  });
}

function mountLodeAiView(root: HTMLElement, plugin: InstalledPlugin, active: () => boolean, timing: UiTiming, loading: string,
  mount: (ui: AiUi, signal: AbortSignal) => PluginCleanup | undefined,
  load = (signal: AbortSignal) => loadLodeAiUi(plugin, signal, timing)) {
  const controller = new AbortController();
  const { signal } = controller;
  let unmount: PluginCleanup | undefined;
  const status = document.createElement('p');
  status.className = 'muted';
  status.setAttribute('role', 'status');
  status.textContent = loading;
  if (loading) root.append(status);
  void load(signal).then((ui) => {
    if (signal.aborted || !active()) return;
    status.remove();
    unmount = mount(ui, signal);
  }).catch((problem) => {
    if (signal.aborted) return;
    status.className = 'modal-error';
    status.setAttribute('role', 'alert');
    status.textContent = problem instanceof Error ? problem.message : String(problem);
    root.replaceChildren(status);
  });
  return { destroy() { controller.abort(); unmount?.(); status.remove(); } };
}

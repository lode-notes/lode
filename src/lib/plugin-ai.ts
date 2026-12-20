import { invoke } from '@tauri-apps/api/core';
import type { AiScope, PluginCleanup } from '@lode/plugin-sdk';
import { withPluginSignal } from './plugin-signal';
import { supportsPluginApi, type InstalledPlugin } from '../plugins/community.svelte';

export function isOfficialLodeAi(plugin: InstalledPlugin) {
  return !!plugin.official && plugin.manifest.id === 'lode-tools.ai'
    && supportsPluginApi(plugin.manifest) && plugin.manifest.permissions.includes('ai:ask');
}

export function hasLodeAiUi(plugin: InstalledPlugin) {
  return isOfficialLodeAi(plugin) && plugin.manifest.permissions.includes('app:trusted');
}

type Provider = 'local' | 'open-ai' | 'claude' | 'gemini' | 'hugging-face' | 'custom';
type Endpoint = string | null;
type ModelAction = { kind: 'import' } | { kind: 'pull'; link: string };
type Ask = { provider: Provider; model: string; localEndpoint: Endpoint; customEndpoint: Endpoint;
  question: string; sources: readonly { label: string | null; markdown: string }[];
  history?: readonly { question: string; answer: string }[] };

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
      } finally { live.removeEventListener('abort', cancel); }
    });
  }
  return {
    async key(provider: Provider, endpoint: Endpoint, action: 'status' | 'save' | 'remove', key?: string) {
      check();
      const saved = await invoke<boolean>('community_ai_key', { ...identity, provider, endpoint, action, key: key ?? null });
      check();
      return saved;
    },
    ask: (ask: Ask, operation: AbortSignal) => run<string>('community_ai_ask', { ask }, operation),
    listModels: (provider: Provider, endpoint: Endpoint, operation: AbortSignal) =>
      run<string[]>('community_ai_list_models', { provider, endpoint }, operation),
    model: (endpoint: string, action: ModelAction, operation: AbortSignal) =>
      run<string | null>('community_ai_model', { endpoint, action }, operation),
  };
}

type ConnectionHost = ReturnType<typeof aiConnectionHost>;
type ChatContext = {
  initialScope: AiScope; path: string; folder?: string; selection: string; notes: readonly string[];
  checkNote(path: string, signal: AbortSignal): Promise<void>;
  read(path: string, signal: AbortSignal): Promise<string>;
  search(term: string): readonly string[];
  active(): boolean;
  copy(text: string): Promise<void>;
  insert?: (text: string, replaceSelection?: boolean) => boolean;
  save(title: string, text: string): Promise<boolean>;
  openNote(path: string): Promise<void>;
};
type AiUi = {
  mountChat(root: HTMLElement, view: ChatContext & { host: ConnectionHost }): PluginCleanup;
  mountSettings(root: HTMLElement, host: ConnectionHost): PluginCleanup;
};

export async function loadLodeAiUi(plugin: InstalledPlugin, signal: AbortSignal): Promise<AiUi> {
  if (!hasLodeAiUi(plugin)) throw new Error('Update Lode AI from Official plugins to use its chat and model settings.');
  signal.throwIfAborted();
  const token = crypto.randomUUID();
  const event = `lode:trusted-plugin:${token}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail(new Error('Lode AI’s interface did not load.')), 4000);
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener(event, load);
      signal.removeEventListener('abort', abort);
    };
    const fail = (reason: unknown) => { cleanup(); reject(reason); };
    const abort = () => fail(signal.reason);
    const load = (received: Event) => {
      try {
        const ui = (received as CustomEvent<() => AiUi>).detail();
        if (typeof ui?.mountChat !== 'function' || typeof ui.mountSettings !== 'function') {
          throw new Error('This Lode AI release has no compatible interface.');
        }
        cleanup();
        resolve(ui);
      } catch (problem) { fail(problem); }
    };
    window.addEventListener(event, load, { once: true });
    signal.addEventListener('abort', abort, { once: true });
    void invoke('community_activate_webview', {
      id: plugin.manifest.id, sha256: plugin.sha256, token, officialAiUi: true,
    }).catch(fail);
  });
}

export function mountLodeAiSettings(root: HTMLElement, { plugin, active }: { plugin: InstalledPlugin; active: () => boolean }) {
  const controller = new AbortController();
  const { signal } = controller;
  let unmount: PluginCleanup | undefined;
  const status = document.createElement('p');
  status.className = 'muted';
  status.setAttribute('role', 'status');
  status.textContent = 'Loading model settings…';
  root.append(status);
  void loadLodeAiUi(plugin, signal).then((ui) => {
    if (signal.aborted || !active()) return;
    status.remove();
    unmount = ui.mountSettings(root, aiConnectionHost(plugin, active, signal));
  }).catch((problem) => {
    if (signal.aborted) return;
    status.className = 'modal-error';
    status.setAttribute('role', 'alert');
    status.textContent = problem instanceof Error ? problem.message : String(problem);
    root.replaceChildren(status);
  });
  return { destroy() { controller.abort(); unmount?.(); status.remove(); } };
}

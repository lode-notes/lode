import { Channel, invoke } from '@tauri-apps/api/core';
import type { AiScope, CommandContext, CommunityCommandContext, CommunityPluginManifest, PasteContext, PluginPanelView, PluginPermission, PluginSettingValue, PluginSettings } from '@lode/plugin-sdk';

export interface InstalledPlugin {
  manifest: CommunityPluginManifest;
  sha256: string;
  repository: string | null;
  catalog: string | null;
  previousVersion: string | null;
  blocked: boolean;
  official?: boolean;
  settings: PluginSettings;
}

export interface CatalogPlugin {
  id: string;
  name: string;
  author: string;
  description: string;
  version: string;
  apiVersion: number;
  repository: string;
  sha256: string;
  image?: string;
}

interface Settings { enabled: boolean; safeMode: boolean; defaultRepository: string | null; officialRepository: string }
interface Catalog { plugins: CatalogPlugin[]; stale: boolean }
interface HostRequest { run: number; call: number; operation: string; args: string[] }
type CommandInvocation = { kind: 'command'; command: string };
type PasteInvocation = { kind: 'paste' } & PasteContext;
type PanelInvocation = { kind: 'panel'; panel: string; action: string | null; state: string | null };
type Invocation = CommandInvocation | PasteInvocation | PanelInvocation;
type CommandHost = Omit<CommunityCommandContext, 'settings'>;
type Source = { kind: 'file'; package: string } | { kind: 'catalog'; repository: string; id: string; sha256: string };
type Grant = { project: string; id: string; fingerprint: string };

const grantsKey = 'lode.community-plugin-grants.v1';
const repositoryKey = 'lode.community-plugin-catalog.v1';
const encoder = new TextEncoder();

function readPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function loadGrants(): Grant[] {
  try {
    const values: unknown = JSON.parse(readPreference(grantsKey) ?? '[]');
    if (Array.isArray(values)) return values.filter((item): item is Grant => item && typeof item.id === 'string'
      && typeof item.project === 'string' && typeof item.fingerprint === 'string');
  } catch { /* Ignore an invalid preference. */ }
  return [];
}

function fingerprint(plugin: InstalledPlugin) {
  // Unlisted updates have no catalog-pinned publisher. Require consent for every new file.
  return plugin.repository ? JSON.stringify([plugin.catalog, plugin.repository, [...plugin.manifest.permissions].sort(), !!plugin.manifest.pasteTransform])
    : plugin.sha256;
}

export const permissionLabels: Record<PluginPermission, string> = {
  'vault:read': 'Read and open notes in this project',
  'vault:write': 'Create new notes in this project',
  'ai:ask': 'Open the AI dialog; only you can choose what to send',
  'terminal:open': 'Open a local shell with your account’s permissions',
};

export class CommunityPlugins {
  settings = $state.raw<Settings>();
  plugins = $state.raw<InstalledPlugin[]>([]);
  repository = $state(readPreference(repositoryKey) ?? '');
  catalogRepository = $state('');
  catalog = $state.raw<Catalog>();
  officialCatalog = $state.raw<Catalog>();
  private grants = $state.raw(loadGrants());
  private initialization?: Promise<void>;

  get enabled() { return !!this.settings?.enabled; }
  get officialRepository() { return this.settings?.officialRepository ?? ''; }

  enabledFor(official: boolean) {
    return official ? !!this.settings && !this.settings.safeMode : this.enabled;
  }

  initialize() {
    return this.initialization ??= (async () => {
      const settings = await invoke<Settings>('community_settings');
      if (!this.repository || this.repository === settings.officialRepository) this.repository = settings.defaultRepository ?? '';
      await this.reload();
      this.settings = settings;
    })().catch((error) => { this.initialization = undefined; throw error; });
  }

  async setEnabled(enabled: boolean) {
    if (!this.settings) return;
    if (!enabled) this.settings = { ...this.settings, enabled };
    await invoke('community_opt_in', { enabled });
    this.settings = { ...this.settings, enabled };
  }

  async reload() { this.plugins = await invoke<InstalledPlugin[]>('community_plugins'); }

  async browse(repository = this.repository) {
    const name = repository.trim().toLowerCase();
    if (name === this.officialRepository) throw new Error('Browse this catalog in Official plugins.');
    const catalog = await invoke<Catalog>('community_catalog', { repositoryName: name });
    this.catalog = catalog;
    this.catalogRepository = name;
    this.repository = name;
    try { localStorage.setItem(repositoryKey, name); } catch { /* Still usable for this session. */ }
    await this.reload();
  }

  async browseOfficial() {
    this.officialCatalog = await invoke<Catalog>('community_catalog', { repositoryName: this.officialRepository });
    await this.reload();
  }

  async installFile(file: File) {
    if (!file.name.toLowerCase().endsWith('.lode-plugin')) throw new Error('Choose a .lode-plugin file.');
    if (file.size > 2 * 1024 * 1024) throw new Error('Plugin packages cannot exceed 2 MiB.');
    const contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    return this.install({ kind: 'file', package: contents });
  }

  installListing(item: CatalogPlugin, official: boolean) {
    return this.install({ kind: 'catalog', repository: official ? this.officialRepository : this.catalogRepository, id: item.id, sha256: item.sha256 });
  }

  private async install(source: Source) {
    const installed = await invoke<InstalledPlugin>('community_install', { source });
    await this.reload();
    return installed;
  }

  async manage(id: string, action: 'remove' | 'rollback') {
    await invoke('community_manage', { id, action });
    if (action === 'remove') this.saveGrants(this.grants.filter((grant) => grant.id !== id));
    await this.reload();
  }

  async savePluginSettings(plugin: InstalledPlugin, values: Record<string, PluginSettingValue>) {
    const { manifest: { id }, sha256 } = plugin;
    const settings = await invoke<PluginSettings>('community_save_plugin_settings', { id, sha256, values });
    this.plugins = this.plugins.map((item) => item.manifest.id === id && item.sha256 === sha256 ? { ...item, settings } : item);
  }

  private permitted(plugin: InstalledPlugin, project: string) {
    const key = fingerprint(plugin);
    return this.grants.some((grant) => grant.project === project && grant.id === plugin.manifest.id && grant.fingerprint === key);
  }

  active(plugin: InstalledPlugin, project: string | null) {
    return this.enabledFor(!!plugin.official) && !!project && !plugin.blocked && this.permitted(plugin, project);
  }

  forProject(project: string | null) { return this.plugins.filter((plugin) => this.active(plugin, project)); }

  private saveGrants(grants: Grant[]) {
    this.grants = grants;
    try { localStorage.setItem(grantsKey, JSON.stringify(grants)); } catch { /* Session-only if storage is unavailable. */ }
  }

  grant(plugin: InstalledPlugin, project: string, allowed: boolean) {
    const id = plugin.manifest.id;
    const grants = this.grants.filter((grant) => grant.id !== id || grant.project !== project);
    if (allowed && this.enabledFor(!!plugin.official) && !plugin.blocked) grants.push({ project, id, fingerprint: fingerprint(plugin) });
    this.saveGrants(grants);
  }

  canRun(plugin: InstalledPlugin, project: string | null) {
    return this.plugins.some((entry) => entry.manifest.id === plugin.manifest.id && entry.sha256 === plugin.sha256 && this.active(entry, project));
  }

  run(plugin: InstalledPlugin, invocation: CommandInvocation, alive: () => boolean, context: CommandHost): Promise<null>;
  run(plugin: InstalledPlugin, invocation: PasteInvocation, alive: () => boolean): Promise<string | null>;
  run(plugin: InstalledPlugin, invocation: PanelInvocation, alive: () => boolean, context: CommandContext): Promise<PluginPanelView | null>;
  async run(plugin: InstalledPlugin, invocation: Invocation, alive: () => boolean, context?: CommandContext & Partial<CommandHost>) {
    if (!alive()) return null;
    const requests = new Channel<HostRequest>();
    let pending = true;
    requests.onmessage = async ({ run, call, operation, args }) => {
      // The native runner validates shapes and declared permissions. This also checks that
      // the user's grant and project are still current before handling each request.
      const reply = (ok: boolean, value: unknown) => invoke('community_reply', { run, call, ok, value: value ?? null });
      try {
        if (!pending || !alive() || !context || invocation.kind === 'paste') throw new Error('Project access is no longer active.');
        let value: unknown;
        switch (operation) {
          case 'notes.list': value = await context.notes.list(); break;
          case 'notes.read': value = await context.notes.read(args[0]); break;
          case 'notes.create': value = await context.notes.create(args[0], args[1]); break;
          case 'notes.open': await context.notes.open(args[0]); break;
          case 'notice':
            if (!context.notice) throw new Error('Notices are available to plugin commands.');
            await context.notice(args[0]); break;
          case 'ai.open':
            if (!context.ai) throw new Error('AI is available to plugin commands.');
            await context.ai.open(args[0] as AiScope); break;
          default: throw new Error('Unknown Lode API operation.');
        }
        if (!pending || !alive()) throw new Error('Project access is no longer active.');
        await reply(true, value);
      } catch (error) {
        await reply(false, error instanceof Error ? error.message : String(error)).catch(() => {});
      }
    };
    try {
      const result = await invoke<string | PluginPanelView | null>('community_run', { id: plugin.manifest.id, sha256: plugin.sha256, invocation, requests });
      return alive() ? result : null;
    } finally { pending = false; }
  }

  async paste(input: PasteContext, project: string, current: () => boolean) {
    if (encoder.encode(input.markdown).byteLength > 256 * 1024) return input.markdown;
    const deadline = performance.now() + 300;
    let markdown = input.markdown;
    for (const plugin of this.forProject(project).filter((entry) => entry.manifest.pasteTransform)) {
      if (!current() || performance.now() >= deadline) break;
      try {
        markdown = await this.run(plugin, { kind: 'paste', ...input, markdown }, () => current() && this.canRun(plugin, project)) ?? markdown;
      } catch { /* Unavailable, failed and timed-out transforms leave the last good text intact. */ }
    }
    return markdown;
  }
}

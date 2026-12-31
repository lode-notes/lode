import { Channel, invoke } from '@tauri-apps/api/core';
import { open, stat } from '@tauri-apps/plugin-fs';
import type { AiScope, CommunityHostContext, CommunityCommandContext, CommunityPluginManifestV15,
  PasteContext, PluginCompletion, PluginDependency, PluginEditorAnalysis, PluginEvent, PluginFrontmatter, PluginJson, PluginNoteEdit, PluginPanelValues, PluginPanelView,
  PluginPermission, PluginProjectStorage, PluginRenderAction, PluginRenderInput, PluginRenderView,
  PluginEditorRanges, PluginSearchOptions, PluginNoteSearchOptions, PluginSettingValue, PluginSettings, PluginTextChange } from '@lode/plugin-sdk';
import { t } from '../lib/i18n.svelte';
import { mobileApp } from '../lib/mobile';
import { PluginPerformance, type PluginPerformanceAlert, type SandboxPerformance } from './performance';

const maxPackageMiB = 10;
const maxPackageBytes = maxPackageMiB * 1024 * 1024;

export const latestPluginApi: CommunityPluginManifestV15['apiVersion'] = 15;

export const supportsPluginApi = ({ apiVersion }: { apiVersion: number }) =>
  apiVersion === latestPluginApi;

export type InstalledManifest = Omit<CommunityPluginManifestV15, 'apiVersion'> & {
  apiVersion: number;
};
export interface InstalledPlugin {
  manifest: InstalledManifest;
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
interface Catalog { plugins: CatalogPlugin[]; stale: boolean; officialUpdatesRequireLode?: string }
type HostArgs<T> = T extends (...args: infer Args) => unknown ? Args : never;
type ExtensionGroup = 'files' | 'transfers' | 'process' | 'network' | 'workspace' | 'plugins' | 'bases' | 'graph' | 'jobs';
type ExtensionRequest = {
  [Group in ExtensionGroup]: {
    [Method in keyof CommunityHostContext[Group] & string]:
      { operation: `${Group}.${Method}`; args: HostArgs<CommunityHostContext[Group][Method]> }
  }[keyof CommunityHostContext[Group] & string]
}[ExtensionGroup];
type HostRequest = { run: number; call: number; permissions: PluginPermission[] } & (
  | { operation: 'notes.list' | 'editor.selection' | 'editor.selections' | 'editor.snapshot' | 'storage.keys'
    | 'history.undo' | 'history.redo' | 'attachments.finishWrite'; args: [] }
  | { operation: 'notes.read' | 'notes.open' | 'notes.search' | 'notes.graph' | 'notes.metadata' | 'notes.readFrontmatter'
      | 'editor.replaceSelection' | 'storage.get' | 'storage.delete' | 'notice' | 'attachments.read'
      | 'attachments.writeChunk' | 'folders.create' | 'search.unsubscribe'; args: [string] }
  | { operation: 'attachments.beginWrite'; args: [string, string | undefined] }
  | { operation: 'notes.create' | 'storage.set' | 'attachments.move' | 'folders.move'; args: [string, string] }
  | { operation: 'notes.update'; args: [string, string, string] }
  | { operation: 'notes.resolveLink'; args: [string, string, boolean] }
  | { operation: 'notes.updateFrontmatter'; args: [string, string, PluginFrontmatter] }
  | { operation: 'notes.page' | 'attachments.page' | 'folders.page'; args: [number, number] }
  | { operation: 'attachments.readChunk'; args: [string, number, number, string | undefined] }
  | { operation: 'notes.searchPage'; args: [PluginNoteSearchOptions] }
  | { operation: 'search.page'; args: [PluginSearchOptions] }
  | { operation: 'search.subscribe'; args: [string, PluginSearchOptions] }
  | { operation: 'notes.editBatch'; args: [PluginNoteEdit[]] }
  | { operation: 'editor.transact'; args: [PluginTextChange[]] }
  | { operation: 'editor.applyTransaction'; args: [PluginTextChange[], PluginEditorRanges | null] }
  | { operation: 'log'; args: Parameters<CommunityHostContext['log']> }
  | { operation: 'ai.open'; args: [AiScope] }
  | ExtensionRequest
);
type CommandInvocation = { kind: 'command'; command: string };
type PasteInvocation = { kind: 'paste' } & PasteContext;
type PanelInvocation = { kind: 'panel'; panel: string; action: string | null; state: string | null; values?: PluginPanelValues };
type EventInvocation = { kind: 'event'; event: PluginEvent };
type AnalyzeInvocation = { kind: 'analyze'; path: string; markdown: string };
type CompleteInvocation = { kind: 'complete'; path: string; markdown: string; cursor: number; prefix: string; explicit: boolean };
type RenderInvocation = { kind: 'render'; renderer: string; mode: PluginRenderInput['kind']; path: string; text: string; interaction?: PluginRenderAction };
type PostprocessInvocation = { kind: 'postprocess'; path: string; html: string };
type ServiceInvocation = { kind: 'service'; endpoint: string; caller: string; data: PluginJson };
type Invocation = CommandInvocation | PasteInvocation | PanelInvocation | EventInvocation | AnalyzeInvocation | CompleteInvocation | RenderInvocation | PostprocessInvocation;
type HookHost = CommunityHostContext;
type CommandHost = HookHost & Pick<CommunityCommandContext, 'ai'>;
export interface PluginLog { at: number; plugin: string; level: 'debug' | 'info' | 'warn' | 'error'; message: string }
type CatalogRelease = { repository: string; id: string; sha256: string };
type Source = { kind: 'file'; package: string } | ({ kind: 'catalog' } & CatalogRelease)
  | { kind: 'catalogBatch'; releases: CatalogRelease[] };
type Grant = { project: string; id: string; fingerprint: string; permissions?: PluginPermission[] };
type PluginProcess = {
  project: string; scope: object; plugin: InstalledPlugin; token: string; permissions: string;
  timers: Map<string, ReturnType<typeof setTimeout>>;
};

const grantsKey = 'lode.community-plugin-grants.v1';
const repositoryKey = 'lode.community-plugin-catalog.v1';
const storagePrefix = 'lode.community-plugin-storage.v1:';
const updatesKey = 'lode.community-plugin-auto-updates.v1';
const encoder = new TextEncoder();

function readPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function parseGrants(source: string | null): readonly Grant[] {
  try {
    const values: unknown = source === null ? [] : JSON.parse(source);
    if (Array.isArray(values)) return values.filter((item): item is Grant => item && typeof item.id === 'string'
      && typeof item.project === 'string' && typeof item.fingerprint === 'string'
      && (item.permissions === undefined || Array.isArray(item.permissions)));
  } catch { /* Ignore an invalid preference. */ }
  return [];
}

function readGrantSnapshot() {
  const source = readPreference(grantsKey);
  return { source, grants: parseGrants(source) };
}

function fingerprint(plugin: InstalledPlugin) {
  // Unlisted updates have no catalog-pinned publisher. Require consent for every new file.
  if (!plugin.repository || plugin.manifest.permissions.includes('app:trusted')) return plugin.sha256;
  const identity = [plugin.catalog, plugin.repository, [...plugin.manifest.permissions].sort(), !!plugin.manifest.pasteTransform];
  const { events, editor, renderers, menus, platforms, queries, services, networkOrigins, dependencies, timers,
    panels, keybindings, editorMarks, postprocess, toolbar, settingsPages, baseViews, graphPanels, fileViews,
    markdownSyntax, jobs, markdownBlocks } = plugin.manifest;
  return JSON.stringify([...identity, plugin.manifest.apiVersion, events, editor, renderers, menus, platforms,
    queries, services, networkOrigins, dependencies, timers, panels, keybindings, editorMarks, postprocess, toolbar,
    settingsPages, baseViews, graphPanels, fileViews, markdownSyntax, jobs, markdownBlocks]);
}

export function communityProjectStorage(plugin: InstalledPlugin, project: string, active: () => boolean): PluginProjectStorage {
  const key = `${storagePrefix}${plugin.manifest.id}:${JSON.stringify([plugin.repository, project])}`;
  function load(): Map<string, string> {
    if (!active() || !plugin.manifest.permissions.includes('storage:project')) {
      throw new Error('This plugin needs storage permission for the current project.');
    }
    const stored = localStorage.getItem(key);
    return new Map(stored === null ? [] : JSON.parse(stored));
  }
  function save(values: Map<string, string>) {
    const serialized = JSON.stringify([...values]);
    if (values.size > 128 || encoder.encode(serialized).byteLength > 64 * 1024) {
      throw new Error('This plugin exceeded its project storage limit.');
    }
    if (values.size) localStorage.setItem(key, serialized);
    else localStorage.removeItem(key);
  }
  return {
    keys: async () => [...load().keys()].sort(),
    get: async (name) => load().get(name) ?? null,
    set: async (name, value) => {
      const values = load();
      values.set(name, value);
      save(values);
    },
    delete: async (name) => {
      const values = load();
      if (values.delete(name)) save(values);
    },
  };
}

export function supportsPluginPlatform(plugin: InstalledPlugin) {
  const platforms = plugin.manifest.platforms;
  return platforms?.length ? platforms.includes(mobileApp ? 'mobile' : 'desktop') : !mobileApp;
}

export const platformPluginPermissions: readonly PluginPermission[] = [
  'jobs:os', 'folders:external', 'secrets:device', 'cli:hook', 'protocol:global',
];

export function pluginPermissionDefault(permission: PluginPermission) {
  return ![...platformPluginPermissions, 'vault:background-write', 'network:request', 'process:run', 'app:trusted'].includes(permission);
}

export function compareVersions(a: string, b: string) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

function satisfiesDependency(plugin: InstalledPlugin, requirement: PluginDependency) {
  const { manifest } = plugin;
  return compareVersions(manifest.version, requirement.minVersion) >= 0
    && (!requirement.maxVersion || compareVersions(manifest.version, requirement.maxVersion) < 0);
}

export class CommunityPlugins {
  settings = $state.raw<Settings>();
  plugins = $state.raw<InstalledPlugin[]>([]);
  repository = $state(readPreference(repositoryKey) ?? '');
  catalogRepository = $state('');
  catalog = $state.raw<Catalog>();
  officialCatalog = $state.raw<Catalog>();
  logs = $state.raw<PluginLog[]>([]);
  performanceAlerts = $state.raw<PluginPerformanceAlert[]>([]);
  readonly performance = new PluginPerformance(
    (id, level, text) => this.record(id, level, text),
    (alert) => { this.performanceAlerts = [...this.performanceAlerts, alert]; },
  );
  watchedFile = $state('');
  autoUpdates = $state(readPreference(updatesKey) === 'true');
  private candidates = $state.raw<{ release: CatalogRelease; version: string; current: InstalledPlugin }[]>([]);
  availableUpdates = $derived(this.candidates.filter(({ current }) =>
    this.enabledFor(!!current.official) && this.plugins.some(plugin =>
      plugin.manifest.id === current.manifest.id && plugin.sha256 === current.sha256 &&
      plugin.repository === current.repository && plugin.catalog === current.catalog)));
  checkingUpdates = $state(false);
  private updating?: Promise<number>;
  private lastUpdateCheck = 0;
  private stopWatch?: () => void;
  private watchedPlugin?: string;
  private grantSnapshot = $state.raw(readGrantSnapshot());
  private initialization?: Promise<void>;
  private settingsWrites = new Map<string, Promise<void>>();
  private tail = Promise.resolve();
  private queued = 0;
  backgroundWrites = 0;
  private processes = new Map<string, PluginProcess>();
  onTimer?: (plugin: InstalledPlugin, id: string, active: () => boolean) => Promise<unknown>;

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
    if (!enabled) {
      this.settings = { ...this.settings, enabled };
      this.stopWatching();
    }
    await invoke('community_opt_in', { enabled });
    this.settings = { ...this.settings, enabled };
  }

  async reload() { this.plugins = await invoke<InstalledPlugin[]>('community_plugins'); }

  setAutoUpdates(enabled: boolean) {
    localStorage.setItem(updatesKey, String(enabled));
    this.autoUpdates = enabled;
  }

  checkUpdates(manual = false): Promise<number> {
    if (this.updating) return this.updating;
    if (!this.settings || this.settings.safeMode
      || (!manual && (!this.autoUpdates || Date.now() - this.lastUpdateCheck < 6 * 60 * 60_000))) return Promise.resolve(0);
    this.lastUpdateCheck = Date.now();
    this.checkingUpdates = true;
    this.updating = this.updateFromCatalogs(manual).catch(error => {
      this.record('lode', 'warn', String(error));
      if (manual) throw error;
      return 0;
    }).finally(() => { this.updating = undefined; this.checkingUpdates = false; });
    return this.updating;
  }

  private async updateFromCatalogs(manual: boolean) {
    const errors: string[] = [];
    const before = this.plugins;
    const candidates: typeof this.candidates = [];
    const sources = new Set(before.filter((plugin) => this.enabledFor(!!plugin.official))
      .flatMap((plugin) => plugin.catalog ? [plugin.catalog] : []));
    for (const repositoryName of sources) {
      try {
        const catalog = await invoke<Catalog>('community_catalog', { repositoryName });
        if (catalog.stale) throw new Error(t('The catalog is offline.'));
        if (repositoryName === this.officialRepository) this.officialCatalog = catalog;
        else if (repositoryName === this.catalogRepository) this.catalog = catalog;
        for (const item of catalog.plugins) {
          const prior = before.find((plugin) => plugin.manifest.id === item.id);
          if (!prior || !this.enabledFor(!!prior.official) || prior.catalog !== repositoryName || prior.repository !== item.repository
            || !supportsPluginApi(item) || compareVersions(item.version, prior.manifest.version) <= 0
            || (!manual && item.version === prior.previousVersion)) continue;
          candidates.push({ current: prior, version: item.version,
            release: { repository: repositoryName, id: item.id, sha256: item.sha256 } });
        }
      } catch (error) {
        const problem = `${repositoryName}: ${String(error)}`;
        this.record('lode', 'warn', problem);
        errors.push(problem);
      }
    }
    if (sources.size) await this.reload();
    this.candidates = candidates;
    if (errors.length) throw new Error(errors.join(' '));
    return this.availableUpdates.length;
  }

  async installUpdates(id?: string) {
    const releases = this.availableUpdates.filter(update => !id || update.release.id === id)
      .map(update => update.release);
    if (!releases.length) throw new Error(t('Check for plugin updates'));
    await this.install({ kind: 'catalogBatch', releases });
    this.candidates = this.availableUpdates;
    return releases.filter(release => this.plugins.some(plugin =>
      plugin.manifest.id === release.id && plugin.sha256 === release.sha256)).length;
  }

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
    if (file.size > maxPackageBytes) throw new Error(t('Plugin packages cannot exceed {limit} MiB.', { limit: maxPackageMiB }));
    const contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    return this.install({ kind: 'file', package: contents });
  }

  record(id: string, level: PluginLog['level'], message: string) {
    this.logs = [...this.logs.slice(-99), { at: Date.now(), plugin: id, level, message: message.slice(0, 1024) }];
  }

  clearLogs() { this.logs = []; }

  dismissPerformanceAlert(id: string) {
    this.performanceAlerts = this.performanceAlerts.filter((alert) => alert.id !== id);
  }

  private async runSandbox<T>(plugin: InstalledPlugin, invocation: Invocation | ServiceInvocation, requests: Channel<HostRequest>, session?: string) {
    const { id } = plugin.manifest;
    const started = this.performance.now();
    const diagnostics = this.performance.sampleSandbox(id) ? new Channel<SandboxPerformance>() : undefined;
    if (diagnostics) diagnostics.onmessage = (sample) => this.performance.sandbox(id, invocation.kind, sample);
    try {
      return await invoke<T>('community_run', { id, sha256: plugin.sha256,
        invocation, requests, session, diagnostics });
    } finally {
      this.performance.background(id, invocation.kind, started);
    }
  }

  stopWatching() { this.stopWatch?.(); }

  async watchLocal(path: string, project: string) {
    this.stopWatching();
    if (!this.enabled || !path.toLowerCase().endsWith('.lode-plugin')) throw new Error('Enable community plugins and choose a built .lode-plugin file.');
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let previousContents: string | undefined;
    let previousStamp: string | undefined;
    let id: string | undefined;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      this.watchedFile = '';
      this.watchedPlugin = undefined;
      this.stopWatch = undefined;
    };
    this.stopWatch = stop;
    this.watchedFile = path;
    const refresh = async () => {
      const meta = await stat(path);
      const stamp = `${meta.size}:${meta.mtime?.getTime()}`;
      if (stopped || previousStamp === stamp) return;
      if (!meta.isFile || meta.size > maxPackageBytes) {
        throw new Error(t('Choose a regular plugin package of {limit} MiB or less.', { limit: maxPackageMiB }));
      }
      const file = await open(path, { read: true });
      let contents: string;
      try {
        const bytes = new Uint8Array(meta.size + 1);
        let length = 0;
        while (length < bytes.length) {
          const count = await file.read(bytes.subarray(length));
          if (!count) break;
          length += count;
        }
        if (length !== meta.size) return; // A build is replacing the file; try again.
        contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
      } finally { await file.close(); }
      if (stopped || !this.enabled) return;
      if (contents === previousContents) { previousStamp = stamp; return; }
      const packageId: unknown = JSON.parse(contents)?.manifest?.id;
      if (typeof packageId !== 'string' || (id && packageId !== id)) throw new Error('The watched package changed its plugin ID. Select the new package explicitly.');
      const prior = this.plugins.find((plugin) => plugin.manifest.id === packageId && !plugin.repository);
      const installed = await invoke<InstalledPlugin>('community_install', { source: { kind: 'file', package: contents } });
      const entries = await invoke<InstalledPlugin[]>('community_plugins');
      const identicalAccess = (plugin: InstalledPlugin) => {
        const { version: _version, ...manifest } = plugin.manifest;
        return JSON.stringify(manifest);
      };
      if (!stopped && prior && !installed.manifest.permissions.includes('app:trusted') && entries.some((plugin) => plugin.sha256 === installed.sha256 && !plugin.blocked)
        && identicalAccess(prior) === identicalAccess(installed)) {
        await this.updateGrants((grants) => {
          const grant = this.projectGrant(prior, project, grants);
          if (stopped || !grant || !this.canRun(prior, project)) return grants;
          return grants.map((entry) => entry === grant ? { ...entry, fingerprint: fingerprint(installed) } : entry);
        });
      }
      this.plugins = entries;
      previousContents = contents;
      previousStamp = stamp;
      id = installed.manifest.id;
      if (!stopped) this.watchedPlugin = id;
      this.record(id, 'info', `Loaded local package ${installed.manifest.version}.`);
    };
    const poll = async () => {
      try { await refresh(); }
      catch (error) {
        const message = String(error);
        const last = this.logs.at(-1);
        if (last?.plugin !== (id ?? 'Local plugin') || last.message !== message) this.record(id ?? 'Local plugin', 'error', message);
      } finally {
        if (!stopped) timer = setTimeout(() => void poll(), 900);
      }
    };
    try { await refresh(); }
    catch (error) { if (!stopped) stop(); throw error; }
    if (!stopped) timer = setTimeout(() => void poll(), 900);
    return id;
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
    if (this.watchedPlugin === id) this.stopWatching();
    await invoke('community_manage', { id, action });
    if (action === 'remove') {
      await this.updateGrants((grants) => grants.filter((grant) => grant.id !== id));
      try {
        const prefix = `${storagePrefix}${id}:`;
        for (const key of Object.keys(localStorage).filter((key) => key.startsWith(prefix))) localStorage.removeItem(key);
      } catch { /* The profile may have browser storage disabled. */ }
    }
    await this.reload();
  }

  async savePluginSettings(plugin: InstalledPlugin, values: Readonly<Record<string, PluginSettingValue>>, patch = false) {
    const { manifest: { id }, sha256 } = plugin;
    const prior = this.settingsWrites.get(id);
    const saved = Promise.resolve(prior).catch(() => {}).then(async () => {
      const settings = await invoke<PluginSettings>('community_save_plugin_settings', { id, sha256, values, patch });
      this.plugins = this.plugins.map((item) => item.manifest.id === id && item.sha256 === sha256 ? { ...item, settings } : item);
    });
    this.settingsWrites.set(id, saved);
    try { await saved; }
    finally { if (this.settingsWrites.get(id) === saved) this.settingsWrites.delete(id); }
  }

  syncGrantStorage(key: string | null) {
    if (key !== grantsKey && key !== null) return;
    const snapshot = readGrantSnapshot();
    if (snapshot.source !== this.grantSnapshot.source) this.grantSnapshot = snapshot;
  }

  private get grants() {
    // Read shared storage for authorization even before this window processes the storage event.
    const snapshot = this.grantSnapshot;
    const source = readPreference(grantsKey);
    return source === snapshot.source ? snapshot.grants : parseGrants(source);
  }

  private projectGrant(plugin: InstalledPlugin, project: string, grants = this.grants) {
    if (!supportsPluginApi(plugin.manifest)) return undefined;
    const key = fingerprint(plugin);
    return grants.find((grant) => grant.project === project && grant.id === plugin.manifest.id && grant.fingerprint === key);
  }

  granted(plugin: InstalledPlugin, project: string | null) {
    return !!project && !!this.projectGrant(plugin, project);
  }

  active(plugin: InstalledPlugin, project: string | null) {
    return this.activationError(plugin, project, new Set(), new Map()) === undefined;
  }

  private activationError(plugin: InstalledPlugin, project: string | null, ancestors: Set<string>,
    resolved: Map<string, string | undefined>): string | undefined {
    const { id } = plugin.manifest;
    if (resolved.has(id)) return resolved.get(id);
    if (!this.enabledFor(!!plugin.official) || !project || plugin.blocked || !supportsPluginApi(plugin.manifest) || !supportsPluginPlatform(plugin) || !this.projectGrant(plugin, project)) {
      return `${plugin.manifest.name} is unavailable in this project.`;
    }
    if (ancestors.has(plugin.manifest.id)) return `A plugin dependency cycle includes ${plugin.manifest.id}.`;
    const visited = new Set(ancestors).add(plugin.manifest.id);
    for (const requirement of plugin.manifest.dependencies ?? []) {
      const provider = this.plugins.find(({ manifest }) => manifest.id === requirement.id);
      if (!provider || !satisfiesDependency(provider, requirement)) {
        return `Requires ${requirement.id} ${requirement.minVersion} or later${requirement.maxVersion ? `, below ${requirement.maxVersion}` : ''}.`;
      }
      const problem = this.activationError(provider, project, visited, resolved);
      resolved.set(requirement.id, problem);
      if (problem) return problem;
    }
  }

  permissions(plugin: InstalledPlugin, project: string) {
    const grant = this.projectGrant(plugin, project);
    if (!grant) return [];
    return plugin.manifest.permissions.filter((permission) => grant.permissions?.includes(permission));
  }

  hasPermission(plugin: InstalledPlugin, project: string, permission: PluginPermission) {
    return this.canRun(plugin, project) && this.permissions(plugin, project).includes(permission);
  }

  forProject(project: string | null) {
    const resolved = new Map<string, string | undefined>();
    return this.plugins.filter((plugin) => {
      const reason = this.activationError(plugin, project, new Set(), resolved);
      resolved.set(plugin.manifest.id, reason);
      return reason === undefined;
    });
  }

  private async updateGrants(update: (grants: readonly Grant[]) => readonly Grant[]) {
    const save = () => {
      const current = this.grants;
      const grants = update(current);
      if (grants === current) return;
      const source = JSON.stringify(grants);
      localStorage.setItem(grantsKey, source);
      this.grantSnapshot = { source, grants };
    };
    if (navigator.locks) await navigator.locks.request(grantsKey, save);
    else save();
  }

  grant(plugin: InstalledPlugin, project: string, allowed: boolean, permissions?: readonly PluginPermission[]) {
    const id = plugin.manifest.id;
    return this.updateGrants((grants) => {
      const next = grants.filter((grant) => grant.id !== id || grant.project !== project);
      if (allowed && this.enabledFor(!!plugin.official) && !plugin.blocked && supportsPluginApi(plugin.manifest) && supportsPluginPlatform(plugin)) {
        next.push({ project, id, fingerprint: fingerprint(plugin), permissions: plugin.manifest.permissions.filter((permission) => permissions ? permissions.includes(permission) : pluginPermissionDefault(permission)) });
      }
      return next;
    });
  }

  setGrantPermission(plugin: InstalledPlugin, project: string, permission: PluginPermission, allowed: boolean) {
    return this.updateGrants((grants) => {
      const grant = this.projectGrant(plugin, project, grants);
      if (!grant || !plugin.manifest.permissions.includes(permission)) return grants;
      const permissions = plugin.manifest.permissions.filter((key) => key === permission ? allowed : grant.permissions?.includes(key));
      return grants.map((entry) => entry === grant ? { ...entry, permissions } : entry);
    });
  }

  canRun(plugin: InstalledPlugin, project: string | null) {
    return this.plugins.some((entry) => entry.manifest.id === plugin.manifest.id && entry.sha256 === plugin.sha256 && this.active(entry, project));
  }

  diagnostic(plugin: InstalledPlugin, project: string | null) {
    if (this.settings?.safeMode) return 'Safe mode blocks downloaded plugins.';
    if (plugin.blocked) return 'The catalog blocks this release.';
    if (!supportsPluginApi(plugin.manifest)) return `This package declares API v${plugin.manifest.apiVersion}. This release of Lode runs API v${latestPluginApi}.`;
    if (!supportsPluginPlatform(plugin)) return 'This release does not support this platform.';
    if (!this.enabledFor(!!plugin.official)) return 'Community plugins are disabled.';
    if (!project) return 'Open a project to grant access.';
    if (this.projectGrant(plugin, project)) return this.activationError(plugin, project, new Set(), new Map())
      ?? (plugin.manifest.permissions.includes('app:trusted') && !this.permissions(plugin, project).includes('app:trusted')
        ? 'Allowed in this project. Trusted WebView access is off.' : `Allowed in this project (API v${plugin.manifest.apiVersion}).`);
    if (this.grants.some((grant) => grant.project === project && grant.id === plugin.manifest.id)) {
      return 'This release or its capabilities changed. Allow it again in this project.';
    }
    return 'This project has not granted access.';
  }

  syncProcesses(project: string | null, plugins: InstalledPlugin[], scope?: object) {
    const next = new Map<string, PluginProcess>();
    if (project && scope) for (const plugin of plugins) {
      const permissions = this.permissions(plugin, project);
      if (!permissions.includes('process:run')) continue;
      const id = plugin.manifest.id;
      const prior = this.processes.get(id);
      const fingerprint = JSON.stringify([permissions, plugin.settings, plugin.manifest.dependencies?.map((dependency) =>
        this.plugins.find(({ manifest }) => manifest.id === dependency.id)?.sha256)]);
      next.set(id, prior?.scope === scope && prior.plugin.sha256 === plugin.sha256 && prior.permissions === fingerprint
        ? prior : { project, scope, plugin, token: crypto.randomUUID(), permissions: fingerprint, timers: new Map() });
    }
    for (const [id, process] of this.processes) {
      if (next.get(id) === process) continue;
      for (const timer of process.timers.values()) clearTimeout(timer);
      void this.tail.then(() => invoke('community_stop_session', { id, session: process.token })).catch(() => {});
    }
    this.processes = next;
  }

  schedule(plugin: InstalledPlugin, project: string, id: string, delay: number, repeat: boolean) {
    const process = this.processes.get(plugin.manifest.id);
    const current = () => process && process.project === project && this.processes.get(plugin.manifest.id) === process
      && this.hasPermission(plugin, project, 'process:run');
    if (!process || !current() || !plugin.manifest.timers?.includes(id)) throw new Error('Declare a timer and grant process access first.');
    this.cancelTimer(plugin, id);
    const schedule = () => {
      const timer = setTimeout(async () => {
        const active = () => !!current() && process.timers.get(id) === timer;
        if (!active()) return;
        try { await this.onTimer?.(plugin, id, () => !!current()); }
        finally {
          if (active() && repeat) schedule();
          else if (process.timers.get(id) === timer) process.timers.delete(id);
        }
      }, delay);
      process.timers.set(id, timer);
    };
    schedule();
  }

  cancelTimer(plugin: InstalledPlugin, id: string) {
    const timers = this.processes.get(plugin.manifest.id)?.timers;
    clearTimeout(timers?.get(id));
    timers?.delete(id);
  }

  run(plugin: InstalledPlugin, invocation: CommandInvocation, alive: () => boolean, context: CommandHost): Promise<null>;
  run(plugin: InstalledPlugin, invocation: PasteInvocation, alive: () => boolean): Promise<string | null>;
  run(plugin: InstalledPlugin, invocation: PanelInvocation, alive: () => boolean, context: HookHost): Promise<PluginPanelView | null>;
  run(plugin: InstalledPlugin, invocation: EventInvocation, alive: () => boolean, context: HookHost): Promise<null>;
  run(plugin: InstalledPlugin, invocation: AnalyzeInvocation, alive: () => boolean): Promise<PluginEditorAnalysis | null>;
  run(plugin: InstalledPlugin, invocation: CompleteInvocation, alive: () => boolean): Promise<readonly PluginCompletion[] | null>;
  run(plugin: InstalledPlugin, invocation: RenderInvocation, alive: () => boolean): Promise<PluginRenderView | null>;
  run(plugin: InstalledPlugin, invocation: PostprocessInvocation, alive: () => boolean): Promise<string | null>;
  async run(plugin: InstalledPlugin, invocation: Invocation, alive: () => boolean, context?: HookHost & Partial<CommandHost>) {
    const passive = (invocation.kind === 'event' && !['project-close', 'query-change'].includes(invocation.event.type))
      || invocation.kind === 'analyze' || invocation.kind === 'complete' || invocation.kind === 'render' || invocation.kind === 'postprocess';
    if ((invocation.kind === 'paste' && this.queued > 0) || (passive && this.queued >= 32)) return null;
    this.queued++;
    const job = this.tail.then(() => this.invokeHook(plugin, invocation, alive, context));
    this.tail = job.then(() => {}, () => {});
    try { return await job; }
    catch (error) {
      if (alive()) this.record(plugin.manifest.id, 'error', `${invocation.kind}: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    } finally { this.queued--; }
  }

  private async invokeHook(plugin: InstalledPlugin, invocation: Invocation, alive: () => boolean, context?: HookHost & Partial<CommandHost>) {
    if (!alive()) return null;
    const requests = new Channel<HostRequest>();
    let pending = true;
    requests.onmessage = async ({ run, call, operation, args, permissions }) => {
      // The native runner validates shapes and declared permissions. This also checks that
      // the user's grant and project are still current before handling each request.
      const reply = (ok: boolean, value: unknown) => invoke('community_reply', { run, call, ok, value: value ?? null });
      let background = false;
      try {
        if (!pending || !alive() || !context || invocation.kind === 'paste') throw new Error('Project access is no longer active.');
        if (permissions.length && !contextAllows(context, permissions)) throw new Error(`Grant ${permissions.join(' and ')} in the current project.`);
        background = permissions.includes('vault:background-write');
        if (background) this.backgroundWrites++;
        let value: unknown;
        switch (operation) {
          case 'notes.list': value = await context.notes.list(); break;
          case 'notes.read': value = await context.notes.read(args[0]); break;
          case 'notes.create': value = await context.notes.create(args[0], args[1]); break;
          case 'notes.open': await context.notes.open(args[0]); break;
          case 'notes.page': value = await context.notes.page(...args); break;
          case 'notes.search': value = await context.notes.search(...args); break;
          case 'notes.searchPage': value = await context.notes.searchPage(...args); break;
          case 'notes.editBatch': await context.notes.editBatch(...args); break;
          case 'attachments.page': value = await context.attachments.page(...args); break;
          case 'attachments.read': value = await context.attachments.read(...args); break;
          case 'attachments.readChunk': value = await context.attachments.readChunk(...args); break;
          case 'attachments.beginWrite': await context.attachments.beginWrite(...args); break;
          case 'attachments.writeChunk': await context.attachments.writeChunk(...args); break;
          case 'attachments.finishWrite': await context.attachments.finishWrite(); break;
          case 'attachments.move': await context.attachments.move(...args); break;
          case 'folders.page': value = await context.folders.page(...args); break;
          case 'folders.create': await context.folders.create(...args); break;
          case 'folders.move': await context.folders.move(...args); break;
          case 'search.page': value = await context.search.page(...args); break;
          case 'search.subscribe': await context.search.subscribe(...args); break;
          case 'search.unsubscribe': await context.search.unsubscribe(...args); break;
          case 'history.undo': value = await context.history.undo(); break;
          case 'history.redo': value = await context.history.redo(); break;
          case 'workspace.openView': await context.workspace.openView(args[0]); break;
          case 'workspace.openDialog': await context.workspace.openDialog(args[0]); break;
          case 'workspace.openModal': await context.workspace.openModal(...args); break;
          case 'workspace.layout': value = await context.workspace.layout(); break;
          case 'workspace.apply': await context.workspace.apply(...args); break;
          case 'files.stat': value = await context.files.stat(...args); break;
          case 'files.list': value = await context.files.list(...args); break;
          case 'files.changes': value = await context.files.changes(...args); break;
          case 'files.move': await context.files.move(...args); break;
          case 'files.trash': value = await context.files.trash(...args); break;
          case 'files.restore': value = await context.files.restore(...args); break;
          case 'files.restoreTo': value = await context.files.restoreTo(...args); break;
          case 'bases.query': value = await context.bases.query(...args); break;
          case 'graph.page': value = await context.graph.page(...args); break;
          case 'jobs.schedule': value = await context.jobs.schedule(...args); break;
          case 'jobs.list': value = await context.jobs.list(); break;
          case 'jobs.cancel': value = await context.jobs.cancel(...args); break;
          case 'transfers.begin': value = await context.transfers.begin(...args); break;
          case 'transfers.write': value = await context.transfers.write(...args); break;
          case 'transfers.finish': await context.transfers.finish(...args); break;
          case 'transfers.cancel': await context.transfers.cancel(...args); break;
          case 'process.schedule': await context.process.schedule(...args); break;
          case 'process.cancel': await context.process.cancel(...args); break;
          case 'network.request': break; // Native code performs the request after the current project grant check.
          case 'plugins.resolve': value = await context.plugins.resolve(...args); break;
          case 'plugins.call': value = await context.plugins.call(...args); break;
          case 'log': await context.log(...args); break;
          case 'notes.metadata': value = await context.notes.metadata(...args); break;
          case 'notes.resolveLink': value = await context.notes.resolveLink(...args); break;
          case 'notes.readFrontmatter': value = await context.notes.readFrontmatter(...args); break;
          case 'notes.updateFrontmatter': await context.notes.updateFrontmatter(...args); break;
          case 'notes.graph': value = await context.notes.graph(...args); break;
          case 'notes.update': await context.notes.update(...args); break;
          case 'workspace.getContext': value = await context.workspace.getContext(); break;
          case 'editor.selection': value = await context.editor.selection(); break;
          case 'editor.selections': value = await context.editor.selections(); break;
          case 'editor.replaceSelection': await context.editor.replaceSelection(...args); break;
          case 'editor.transact': await context.editor.transact(...args); break;
          case 'editor.snapshot': value = await context.editor.snapshot(); break;
          case 'editor.applyTransaction': await context.editor.applyTransaction(args[0], args[1] ?? undefined); break;
          case 'storage.keys': value = await context.storage.keys(); break;
          case 'storage.get': value = await context.storage.get(...args); break;
          case 'storage.set': await context.storage.set(...args); break;
          case 'storage.delete': await context.storage.delete(...args); break;
          case 'notice': await context.notice(...args); break;
          case 'ai.open':
            if (!context.ai) throw new Error('AI is available to plugin commands.');
            await context.ai.open(args[0]); break;
          default: throw new Error('Unknown Lode API operation.');
        }
        if (!pending || !alive()) throw new Error('Project access is no longer active.');
        await reply(true, value);
      } catch (error) {
        await reply(false, error instanceof Error ? error.message : String(error)).catch(() => {});
      } finally { if (background) this.backgroundWrites--; }
    };
    try {
      const process = this.processes.get(plugin.manifest.id);
      const session = context && process?.plugin.sha256 === plugin.sha256 && contextAllows(context, ['process:run']) ? process.token : undefined;
      const result = await this.runSandbox<string | PluginPanelView | PluginEditorAnalysis | readonly PluginCompletion[] | PluginRenderView | null>(
        plugin, invocation, requests, session);
      if (!alive()) return null;
      pending = false;
      await (context as CheckedCommunityHost | undefined)?.[communityAfterHook]();
      return alive() ? result : null;
    } finally { pending = false; }
  }

  resolve(project: string, id: string) {
    const target = this.forProject(project).find(({ manifest }) => manifest.id === id);
    if (!target) return null;
    const { version, apiVersion, services = [] } = target.manifest;
    return { id, version, apiVersion, services };
  }

  async callService(caller: InstalledPlugin, project: string, id: string, endpoint: string, data: PluginJson, active: () => boolean) {
    const target = this.forProject(project).find((entry) => entry.manifest.id === id && entry.manifest.services?.includes(endpoint));
    if (!target || !active()) throw new Error('The plugin service is unavailable in this project.');
    // Services run in a fresh, pure sandbox while the calling sandbox is waiting for its reply.
    const result = await this.runSandbox<PluginJson>(target, { kind: 'service', endpoint, caller: caller.manifest.id, data },
      new Channel<HostRequest>());
    if (!active() || !this.canRun(target, project)) throw new Error('The plugin service is no longer active.');
    return result;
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

// Internal host metadata is never passed into the sandbox.
export const communityGrantCheck = Symbol('communityGrantCheck');
export const communityAfterHook = Symbol('communityAfterHook');
export type CheckedCommunityHost = HookHost & {
  [communityGrantCheck]: (permission: PluginPermission) => boolean;
  [communityAfterHook]: () => Promise<void>;
};
function contextAllows(context: CommunityHostContext, permissions: readonly PluginPermission[]) {
  return permissions.every((permission) => (context as CheckedCommunityHost)[communityGrantCheck]?.(permission));
}

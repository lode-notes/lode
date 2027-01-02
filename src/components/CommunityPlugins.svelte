<script lang="ts">
  import { localizePluginLabel } from '../lib/plugin-labels.svelte';
  import { uiErrorMessage } from '../lib/ui-error-message';
  import { t } from '../lib/i18n.svelte';
  import { mount, onMount, tick, unmount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import type { Snippet } from 'svelte';
  import { open } from '@tauri-apps/plugin-dialog';
  import { confirm } from '../lib/confirm-dialog';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Download from '@lucide/svelte/icons/download';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Puzzle from '@lucide/svelte/icons/puzzle';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Search from '@lucide/svelte/icons/search';
  import Settings from '@lucide/svelte/icons/settings';
  import ShieldAlert from '@lucide/svelte/icons/shield-alert';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Upload from '@lucide/svelte/icons/upload';
  import type { PluginPermission, PluginSettingValue } from '@lode/plugin-sdk';
  import PluginAccessTable from './PluginAccessTable.svelte';
  import PluginCover from './PluginCover.svelte';
  import PluginMountGrants from './PluginMountGrants.svelte';
  import SettingsBackButton from './SettingsBackButton.svelte';
  import type { CommunityPlugins, InstalledPlugin, CatalogPlugin } from '../plugins/community.svelte';
  import { supportsPluginApi, pluginPermissionDefault, supportsPluginPlatform } from '../plugins/community.svelte';
  import { mobileApp } from '../lib/mobile';
  import { isOfficialLodeAi, LODE_AI_PLUGIN_ID, mountLodeAiSettings } from '../lib/plugin-ai';
  import { revealSetting, type SettingsSearchResult } from '../lib/settings-search';
  import { networkSettings, setOfflineMode } from '../lib/network-settings.svelte';

  type BundledPlugin = { id: string; name: string; description: string; icon: typeof Puzzle };
  type PluginCard = {
    id: string; name: string; author: string; description?: string;
    installed?: InstalledPlugin; bundled?: BundledPlugin;
  };
  type Filter = 'all' | 'installed' | 'uninstalled';

  let { manager, project, projectName, official = false, showDownloads = true, bundledPlugins = [], bundledDetails, settingsPages, trustedSettingsPages, hasTrustedSettings, onopenmcp }: {
    manager: CommunityPlugins; project: string | null; projectName?: string; official?: boolean;
    showDownloads?: boolean; bundledPlugins?: readonly BundledPlugin[]; bundledDetails?: Snippet<[string]>;
    settingsPages?: Snippet<[InstalledPlugin]>;
    onopenmcp?: () => void;
    trustedSettingsPages?: Snippet<[InstalledPlugin]>; hasTrustedSettings?: (id: string) => boolean;
  } = $props();
  const panelId = $props.id();
  const backLabel = $derived(t('Back to plugins'));
  let filter = $state<Filter>('all');
  let sort = $state<'name' | 'name-desc' | 'installed'>('name');
  let fileInput = $state<HTMLInputElement>();
  let searchInput = $state<HTMLInputElement>();
  let panel = $state<HTMLDivElement>();
  let logDetails = $state<HTMLDetailsElement>();
  let initialization: Promise<void> | undefined;
  let browserScrollTop = 0;
  let repository = $state('');
  let query = $state('');
  let selection = $state<string | null>(null);
  let selectedVersion = $state('');
  let busy = $state(false);
  let refreshing = $state(false);
  let loadedHere = $state(false);
  let error = $state('');
  let catalogError = $state('');
  let status = $state('');
  let settingsId = $state<string | null>(null);
  let settingsHeading = $state<HTMLElement>();
  let draft = $state<Record<string, PluginSettingValue>>({});
  const pendingGrants = new SvelteMap<string, PluginPermission[]>();
  const title = $derived(official ? t('Official plugins') : t('Community plugins'));
  const enabled = $derived(manager.enabledFor(official));
  const catalogEnabled = $derived(enabled && !networkSettings.offline);
  const catalog = $derived(official ? manager.officialCatalog : manager.catalog);
  const catalogRepository = $derived(official ? manager.officialRepository : manager.catalogRepository);
  const sourceRepository = $derived(official ? manager.officialRepository : manager.repository);
  const installedPlugins = $derived(manager.plugins.filter((plugin) => !!plugin.official === official));
  const pluginsById = $derived(new Map(manager.plugins.map((plugin) => [plugin.manifest.id, plugin])));
  const logs = $derived(manager.logs.filter((entry) => !!pluginsById.get(entry.plugin)?.official === official).slice().reverse());
  const catalogVersions = $derived.by(() => {
    const grouped = new Map<string, CatalogPlugin[]>();
    for (const release of catalog?.plugins ?? []) {
      const versions = grouped.get(release.id);
      if (versions) versions.push(release);
      else grouped.set(release.id, [release]);
    }
    return grouped;
  });
  const plugins = $derived.by(() => {
    const entries = new Map<string, PluginCard>();
    if (showDownloads) {
      for (const releases of catalogVersions.values()) {
        const { id, name, author, description } = releases[0];
        entries.set(id, { id, name, author, description });
      }
      for (const installed of installedPlugins) {
        const { id, name, author, description } = installed.manifest;
        entries.set(id, { id, name, author, description, installed });
      }
    }
    for (const item of bundledPlugins) {
      const key = `bundled:${item.id}`;
      entries.set(key, { id: key, name: item.name, author: t('Built in'), description: item.description, bundled: item });
    }
    return [...entries.values()];
  });
  const displayLabel = (source: string) => localizePluginLabel(source, official);
  const installedCount = $derived(plugins.filter(isInstalled).length);
  const filters: readonly { id: Filter; label: string }[] = $derived([
    { id: 'all', label: t('All') },
    { id: 'installed', label: t('Installed') },
    { id: 'uninstalled', label: t('Not installed') },
  ]);
  const search = $derived(query.trim().toLowerCase());
  const visiblePlugins = $derived(plugins.filter((item) =>
    (filter === 'all' || isInstalled(item) === (filter === 'installed'))
    && [item.id, item.name, item.author, item.description, displayLabel(item.name), displayLabel(item.description ?? '')].join(' ').toLowerCase().includes(search))
    .sort((a, b) => (official ? Number(b.id === LODE_AI_PLUGIN_ID) - Number(a.id === LODE_AI_PLUGIN_ID) : 0)
      || (sort === 'installed' ? Number(isInstalled(b)) - Number(isInstalled(a)) : 0)
      || (sort === 'name-desc' ? displayLabel(b.name).localeCompare(displayLabel(a.name)) : displayLabel(a.name).localeCompare(displayLabel(b.name)))
      || a.id.localeCompare(b.id)));
  const selected = $derived(plugins.find((item) => item.id === selection));
  const versions = $derived(selected ? catalogVersions.get(selected.id) ?? [] : []);
  const listing = $derived(versions.find((item) => item.sha256 === selectedVersion) ?? versions.find(supportsPluginApi) ?? versions[0]);
  const settingsPlugin = $derived(settingsId === selected?.id ? selected?.installed : undefined);

  function isInstalled(item: PluginCard) {
    return !!(item.installed || item.bundled);
  }

  function hasAiSettings(plugin: InstalledPlugin) {
    return isOfficialLodeAi(plugin) && (!mobileApp || plugin.manifest.platforms?.includes('mobile'));
  }

  function hasSettings(plugin: InstalledPlugin) {
    return !!(plugin.manifest.settings?.length || hasAiSettings(plugin) || hasTrustedSettings?.(plugin.manifest.id) ||
      (plugin.manifest.settingsPages?.length && manager.canRun(plugin, project)));
  }

  export function revealPluginLogs() {
    if (!logDetails) return;
    const tools = logDetails.parentElement?.closest('details');
    if (tools) tools.open = true;
    logDetails.open = true;
    revealSetting(logDetails.querySelector('summary'));
  }

  export async function revealPluginSetting(result: NonNullable<SettingsSearchResult['plugin']>) {
    await initialization;
    const plugin = plugins.find((item) => item.id === result.id);
    if (!panel || !plugin || busy) return;
    if (selection !== plugin.id) await openPlugin(plugin.id, '', false);
    if (selection !== plugin.id) return;
    const installed = plugin.installed;
    if (installed && hasSettings(installed) && settingsId !== plugin.id) await openSettings(installed);
    if (selection !== plugin.id) return;
    const area = settingsId === plugin.id ? panel?.querySelector<HTMLElement>('.plugin-detail') : undefined;
    const target = result.field ? area?.querySelector<HTMLElement>(`[data-plugin-setting="${CSS.escape(result.field)}"]`)
      : result.panel ? area?.querySelector<HTMLDetailsElement>(`[data-plugin-panel="${CSS.escape(result.panel)}"]`)
      : result.trustedPanel ? area?.querySelector<HTMLElement>(`[data-trusted-settings-panel="${CSS.escape(result.trustedPanel)}"]`)
      : undefined;
    if (target instanceof HTMLDetailsElement) {
      target.open = true;
      revealSetting(target.querySelector('summary'));
    } else {
      revealSetting(target ?? settingsHeading ?? panel?.querySelector<HTMLElement>(`#${CSS.escape(`${panelId}-plugin-${plugin.id}`)}`));
    }
  }

  onMount(() => {
    if (showDownloads) initialization = initialize();
  });

  async function initialize() {
    await act(async () => {
      await manager.initialize();
      await manager.reload();
      repository = manager.repository;
    });
  }

  async function checkUpdates() {
    const count = await manager.checkUpdates(true);
    status = count ? '' : t('No plugin updates found.');
  }

  function update(id?: string) {
    return act(async () => {
      status = t('Plugin updates installed: {count}', { count: await manager.installUpdates(id) });
    });
  }

  async function act(work: () => Promise<void>) {
    if (busy || refreshing) return;
    busy = true;
    error = status = '';
    try { await work(); }
    catch (problem) { error = uiErrorMessage(problem); }
    finally { busy = false; }
  }

  async function openPlugin(id: string, version = '', focus = true) {
    const scroll = panel?.closest('.settings-scroll');
    if (!selection) browserScrollTop = scroll?.scrollTop ?? 0;
    selection = id;
    selectedVersion = version;
    settingsId = null;
    await tick();
    if (scroll) scroll.scrollTop = 0;
    if (focus) document.getElementById(`${panelId}-plugin-${id}`)?.focus({ preventScroll: true });
  }

  async function backToPlugins() {
    const id = selection;
    selection = null;
    settingsId = null;
    await tick();
    const scroll = panel?.closest('.settings-scroll');
    if (scroll) scroll.scrollTop = browserScrollTop;
    const card = document.getElementById(`${panelId}-card-${id}`);
    if (card) card.focus();
    else searchInput?.focus();
  }

  async function loadCatalog(source = sourceRepository) {
    if (!catalogEnabled || !source || busy || refreshing) return;
    refreshing = true;
    catalogError = '';
    try {
      if (official) {
        await manager.browseOfficial();
      } else {
        await manager.browse(source);
        repository = manager.repository;
      }
      loadedHere = true;
    } catch (problem) {
      catalogError = problem instanceof Error ? problem.message : String(problem);
    } finally {
      refreshing = false;
    }
  }

  function importFile(file?: File) {
    if (!file || !manager.enabled) return;
    return installPlugin(() => manager.installFile(file));
  }

  async function watchLocal() {
    const current = project;
    if (!current || !manager.enabled) return;
    let id: string | undefined;
    await act(async () => {
      const path = await open({ title: t('Watch a local plugin package'), filters: [{ name: t('Lode plugin'), extensions: ['lode-plugin'] }] });
      if (typeof path !== 'string' || current !== project) return;
      if (!await confirm(t('Allow Lode to reload code from this file while this project is open? Sandboxed rebuilds with the same manifest keep this project’s grant. Trusted rebuilds require approval for each new checksum.'),
        { title: t('Watch local plugin'), kind: 'warning', okLabel: t('Watch file'), cancelLabel: backLabel }) || current !== project) return;
      id = await manager.watchLocal(path, current);
      if (id) await openPlugin(id, '', false);
      status = t('Watching the package. Rebuild it to reload.');
    });
    if (id && !error) await focusPlugin(id);
  }

  function install(item: CatalogPlugin) {
    return installPlugin(() => manager.installListing(item, official), item.sha256);
  }

  async function installPlugin(installPackage: () => Promise<InstalledPlugin>, version = '') {
    const current = project;
    const targetName = projectName;
    let installedId: string | undefined;
    await act(async () => {
      const plugin = await installPackage();
      const { id, name } = plugin.manifest;
      installedId = id;
      await openPlugin(id, version, false);
      status = `${name} installed.`;
      if (!current) {
        status += ' Open a project to enable it.';
        return;
      }
      if (!isCurrentRelease(plugin, current) || !canGrant(plugin) || manager.granted(plugin, current)) return;
      const requested = selectedPermissions(plugin, current);
      if (await reviewProjectAccess(plugin, targetName, requested, true) && isCurrentRelease(plugin, current) && canGrant(plugin)) {
        await manager.grant(plugin, current, true, requested);
        status = `${name} installed and enabled for this project.`;
      }
    });
    if (installedId && !error) await focusPlugin(installedId);
  }

  async function focusPlugin(id: string) {
    await tick();
    const toggle = document.getElementById(`${panelId}-enable-${id}`);
    if (toggle instanceof HTMLInputElement && !toggle.disabled) toggle.focus();
    else document.getElementById(`${panelId}-plugin-${id}`)?.focus();
  }

  function grantKey(plugin: InstalledPlugin, project: string) {
    return JSON.stringify([project, plugin.manifest.id, plugin.sha256]);
  }

  function selectedPermissions(plugin: InstalledPlugin, project: string) {
    if (manager.granted(plugin, project)) return manager.permissions(plugin, project);
    return pendingGrants.get(grantKey(plugin, project))
      ?? plugin.manifest.permissions.filter((permission) => permission === 'app:trusted' || pluginPermissionDefault(permission));
  }

  function isCurrentRelease(plugin: InstalledPlugin, current: string) {
    return current === project && manager.plugins.some(({ manifest, sha256, blocked }) =>
      manifest.id === plugin.manifest.id && sha256 === plugin.sha256 && blocked === plugin.blocked);
  }

  function canGrant(plugin: InstalledPlugin) {
    return enabled && !plugin.blocked && supportsPluginApi(plugin.manifest) && supportsPluginPlatform(plugin);
  }

  async function selectPermission(plugin: InstalledPlugin, current: string, key: PluginPermission, checked: boolean) {
    if (current !== project) return;
    const active = manager.granted(plugin, current);
    if (active && checked && key === 'app:trusted' && (!await confirm(
      t('Trust {name} to run code with Lode’s privileges in this window?', { name: displayLabel(plugin.manifest.name) }),
      { title: t('Trust this plugin release'), kind: 'warning', okLabel: t('Trust release'), cancelLabel: backLabel },
    ) || !isCurrentRelease(plugin, current) || !manager.granted(plugin, current))) return;
    if (active) return act(() => manager.setGrantPermission(plugin, current, key, checked));
    if (key === 'vault:background-write') return;
    const selected = selectedPermissions(plugin, current);
    const next = checked ? [...selected, key] : selected.filter((permission) => permission !== key);
    pendingGrants.set(grantKey(plugin, current), next);
  }

  async function reviewProjectAccess(plugin: InstalledPlugin, targetName: string | undefined, requested: readonly PluginPermission[], justInstalled = false) {
    const accessTable = document.createElement('div');
    accessTable.className = 'access-review';
    const details = justInstalled ? document.createElement('details') : accessTable;
    if (justInstalled) {
      const summary = document.createElement('summary');
      summary.textContent = t('Review permissions');
      details.append(summary, accessTable);
    }
    const table = mount(PluginAccessTable, { target: accessTable,
      props: { manifest: plugin.manifest, selected: requested, state: 'disabled', community: !official } });
    const trusted = requested.includes('app:trusted');
    const name = displayLabel(plugin.manifest.name);
    const question = targetName ? t('Enable {name} in {project}?', { name, project: targetName }) : t('Enable {name} in this project?', { name });
    try {
      return await confirm(justInstalled && trusted ? question + ' ' + t('It will run with Lode’s app-window privileges.') : question, {
        title: justInstalled ? t('Plugin installed') : t('Enable plugin'),
        kind: trusted ? 'warning' : 'info',
        okLabel: trusted ? t('Enable and trust') : t('Enable'),
        cancelLabel: justInstalled ? t('Keep disabled') : backLabel,
        details,
      });
    } finally { await unmount(table); }
  }

  function toggle(plugin: InstalledPlugin, allowed: boolean) {
    const current = project;
    if (!current) return;
    return act(async () => {
      const requested = selectedPermissions(plugin, current);
      if (allowed && !await reviewProjectAccess(plugin, projectName, requested)) return;
      if (isCurrentRelease(plugin, current)) await manager.grant(plugin, current, allowed, requested);
    });
  }

  async function manage(plugin: InstalledPlugin, action: 'remove' | 'rollback') {
    let removed = false;
    await act(async () => {
      if (action === 'remove' && !await confirm(t('Uninstall {name} from this Lode profile?', { name: plugin.manifest.name }),
        { title: t('Uninstall plugin'), kind: 'warning', okLabel: t('Uninstall'), cancelLabel: backLabel })) return;
      await manager.manage(plugin.manifest.id, action);
      status = action === 'remove' ? t('Plugin uninstalled.') : t('Switched to the previous plugin version.');
      removed = action === 'remove';
    });
    if (removed && !selected) await backToPlugins();
    else if (removed) {
      settingsId = null;
      await focusPlugin(plugin.manifest.id);
    }
  }

  async function openSettings(plugin: InstalledPlugin) {
    if (settingsId === plugin.manifest.id) {
      settingsId = null;
      return;
    }
    draft = {};
    settingsId = plugin.manifest.id;
    error = status = '';
    await tick();
    settingsHeading?.focus();
  }

  function saveSettings(event: SubmitEvent) {
    event.preventDefault();
    const plugin = settingsPlugin;
    if (!plugin) return;
    void act(async () => {
      const patch = plugin.manifest.permissions.includes('app:trusted');
      const values = patch ? { ...draft } : Object.fromEntries((plugin.manifest.settings ?? [])
        .map(({ id, default: fallback }) => [id, draft[id] ?? plugin.settings[id] ?? fallback]));
      await manager.savePluginSettings(plugin, values, patch);
      draft = {};
      status = t('Plugin settings saved.');
    });
  }
</script>

{#snippet pluginHeading(id: string, name: string, metadata: string, Icon = Puzzle)}
  <header class="plugin-heading">
    <span class="settings-plugin-icon" aria-hidden="true"><Icon size={26} /></span>
    <div>
      <h3 id={`${panelId}-plugin-${id}`} tabindex="-1">{name}</h3>
      <p class="muted">{metadata}</p>
    </div>
  </header>
{/snippet}

{#snippet access(plugin: InstalledPlugin)}
  {@const current = project}
  {@const granted = manager.granted(plugin, current)}
  {@const available = canGrant(plugin)}
  <div class="access">
    <strong>{t('Project access')}</strong>
    <p class="muted">{manager.diagnostic(plugin, current)}</p>
    <PluginAccessTable manifest={plugin.manifest} selected={current ? selectedPermissions(plugin, current) : []} community={!official}
      state={!current ? 'no-project' : !available || (granted && !manager.active(plugin, current)) ? 'unavailable' : granted ? 'enabled' : 'disabled'}
      canChange={(permission) => !busy && !refreshing && (granted || permission !== 'vault:background-write')}
      onchange={current && available ? (permission, checked) => void selectPermission(plugin, current, permission, checked) : undefined} />
    {#if current && !mobileApp && plugin.manifest.permissions.includes('app:trusted')}
      {#key current}<PluginMountGrants id={plugin.manifest.id} project={current} sha256={plugin.sha256} />{/key}
    {/if}
  </div>
  {#if plugin.blocked}<p class="notice warning" role="status">{t('This version was blocked by its catalog.')}</p>{/if}
{/snippet}

{#snippet installedActions(plugin: InstalledPlugin)}
  {@const active = manager.granted(plugin, project)}
  <div class="plugin-controls">
    <label class="project-switch">
      <input id={`${panelId}-enable-${plugin.manifest.id}`} type="checkbox" role="switch" class="settings-switch" checked={active}
        aria-label={t('Enable {name} for this project', { name: displayLabel(plugin.manifest.name) })}
        disabled={!project || !canGrant(plugin) || busy || refreshing} onchange={(event) => {
        event.currentTarget.checked = active;
        void toggle(plugin, !active);
      }} />
      <span>{project ? active ? t('On for this project') : t('Off for this project') : t('Open a project to enable')}</span>
    </label>
    {#if hasSettings(plugin)}
      <button class="secondary" disabled={busy || refreshing} aria-expanded={settingsId === plugin.manifest.id}
        aria-label={t('Settings for {name}', { name: displayLabel(plugin.manifest.name) })} onclick={() => openSettings(plugin)}><Settings size={15} aria-hidden="true" /> {t('Settings')}</button>
    {/if}
    {#if plugin.previousVersion}<button class="secondary" disabled={busy || refreshing} onclick={() => manage(plugin, 'rollback')}>{t("Switch to")} {plugin.previousVersion}</button>{/if}
    <button class="secondary" disabled={busy || refreshing} aria-label={t('Uninstall {name}', { name: displayLabel(plugin.manifest.name) })} onclick={() => manage(plugin, 'remove')}><Trash2 size={15} aria-hidden="true" /> {t('Uninstall')}</button>
  </div>
{/snippet}

<div class="community-plugins" bind:this={panel}>
  {#if !official && !selected}
    <div class="trust-panel">
      <span class="settings-plugin-icon" aria-hidden="true"><ShieldAlert size={21} /></span>
      <div class="trust-copy">
        <label for="community-opt-in">{t('Allow community plugins in this Lode profile')}</label>
        <p class="muted" id="community-trust">{t('Plugins run third-party code. Lode does not vet community plugins for security. Check the author and review the source before enabling.')}</p>
        {#if manager.settings?.safeMode}<p class="warning">{t("Safe mode is on. Restart without")} <code>--safe-mode</code> {t("to use community plugins.")}</p>{/if}
      </div>
      <input id="community-opt-in" type="checkbox" class="settings-switch" role="switch" aria-describedby="community-trust"
        checked={manager.enabled} disabled={!manager.settings || manager.settings.safeMode || busy || refreshing}
        onchange={(event) => {
          const enabled = event.currentTarget.checked;
          event.currentTarget.checked = manager.enabled;
          void act(() => manager.setEnabled(enabled));
        }} />
    </div>
  {:else if official && showDownloads && manager.settings?.safeMode}
    <p class="notice warning">{t("Safe mode is on. Restart without")} <code>--safe-mode</code> {t("to use downloaded plugins.")}</p>
  {/if}
  {#if showDownloads && networkSettings.offline}
    <div class="actions">
      <p class="muted" id={`${panelId}-offline-help`}>{t('Turn off Offline mode for this Lode profile to browse and download plugins from GitHub.')}</p>
      <button type="button" class="secondary" disabled={busy || refreshing} aria-describedby={`${panelId}-offline-help`}
        onclick={() => act(() => setOfflineMode(false))}>{t('Turn off Offline mode')}</button>
    </div>
  {/if}
  {#if showDownloads && (!selected || selected.installed)}
    {@render updates()}
  {/if}
  {#if error}<p class="notice warning" role="alert">{error}</p>{/if}
  {#if status || busy}<p class="notice muted" role="status">{busy ? t('Working…') : status}</p>{/if}
  {#if refreshing}<p class="notice muted" role="status">{t('Loading catalog…')}</p>{/if}
  {#if catalogError}<p class="notice warning" role="alert">{catalogError}</p>{/if}
  {#if catalog?.stale}<p class="notice muted">{t("Showing the saved catalog for")} {catalogRepository}.</p>{/if}

  {#snippet pluginSettings(plugin: InstalledPlugin)}
    {@const fields = plugin.manifest.settings ?? []}
    {#if fields.length}
    <form class="plugin-settings" onsubmit={saveSettings}>
      <fieldset class="palette-group" disabled={busy}>
        <legend tabindex="-1" bind:this={settingsHeading}>{t("Settings for {name}", { name: displayLabel(plugin.manifest.name) })}</legend>
        <p class="muted">{t('Applies to all projects using this plugin in this profile.')}</p>
        {#each fields as field (field.id)}
          {@const value = draft[field.id] ?? plugin.settings[field.id] ?? field.default}
          <label class="setting-field settings-row" data-plugin-setting={field.id}>
            <span>{displayLabel(field.label)}{#if field.description}<small class="muted">{displayLabel(field.description)}</small>{/if}</span>
            {#if field.type === 'toggle'}
              <input type="checkbox" class="settings-switch" role="switch" checked={value === true} onchange={(event) => { draft[field.id] = event.currentTarget.checked; }} />
            {:else if field.type === 'select'}
              <select {value} onchange={(event) => { draft[field.id] = event.currentTarget.value; }}>
                {#each field.options as option (option)}<option value={option}>{displayLabel(option)}</option>{/each}
              </select>
            {:else}
              <input type="text" maxlength="256" {value} oninput={(event) => { draft[field.id] = event.currentTarget.value; }} />
            {/if}
          </label>
        {/each}
        <div class="actions">
          <button class="primary" type="submit">{t('Save settings')}</button>
          <button class="secondary" type="button" onclick={() => { draft = Object.fromEntries(fields.map((field) => [field.id, field.default])); error = status = ''; }}>{t('Reset to defaults')}</button>
        </div>
      </fieldset>
    </form>
    {:else}
      <h3 tabindex="-1" bind:this={settingsHeading}>{t("Settings for {name}", { name: displayLabel(plugin.manifest.name) })}</h3>
    {/if}
    {@render settingsPages?.(plugin)}
    {@render trustedSettingsPages?.(plugin)}
    {#if hasAiSettings(plugin)}
      {#if manager.enabledFor(!!plugin.official) && !plugin.blocked}
        {#key plugin.sha256}
          <div use:mountLodeAiSettings={{ plugin, openMcp: mobileApp ? undefined : onopenmcp, timing: { performance: manager.performance, project }, active: () => manager.enabledFor(true) &&
            manager.plugins.some((item) => isOfficialLodeAi(item) && item.sha256 === plugin.sha256 && !item.blocked) }}></div>
        {/key}
      {:else}
        <p class="muted">{t('Enable this plugin source to configure its model.')}</p>
      {/if}
    {/if}
  {/snippet}

  {#snippet catalogActions(release: CatalogPlugin)}
    {@const installed = pluginsById.get(release.id)}
    {@const differentSource = !!installed && (installed.repository !== release.repository || !!installed.official !== official)}
    {@const sameRelease = !differentSource && installed?.sha256 === release.sha256 && !installed.blocked}
    {@const compatible = supportsPluginApi(release)}
    <div class="actions">
      {#if !sameRelease && !differentSource && compatible && enabled}
        <button class="primary" disabled={!catalogEnabled || busy || refreshing} onclick={() => install(release)}>
          <Download size={15} aria-hidden="true" /> {installed ? t('Install listed version') : t('Install')}
        </button>
      {/if}
      <button class="secondary" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${release.repository}`))}>{t("View on GitHub")} <ExternalLink size={13} aria-hidden="true" /></button>
      {#if versions.length > 1}
        <label class="release-field">{t("Release")} <select value={release.sha256} disabled={busy} onchange={(event) => selectedVersion = event.currentTarget.value}>
          {#each versions as option (option.sha256)}
            <option value={option.sha256}>{t("v")}{option.version}{supportsPluginApi(option) ? '' : ' (requires another app version)'}</option>
          {/each}
        </select></label>
      {/if}
    </div>
    {#if differentSource}
      <p class="muted setting-description">{installed?.official === official
        ? t('To install this catalog listing, first uninstall the existing copy.')
        : installed?.official
          ? t('To install this catalog listing, first uninstall the existing copy in Official plugins.')
          : t('To install this catalog listing, first uninstall the existing copy in Community plugins.')}</p>
    {:else if !compatible && !sameRelease}
      <p class="muted setting-description">{t("This version is incompatible with this release of Lode.")}</p>
    {:else if !official && !enabled && !sameRelease && !manager.settings?.safeMode}
      <p class="muted setting-description">{t("Allow community plugins in this profile to install.")}</p>
    {/if}
    {#if installed && !differentSource && !sameRelease}
      <p class="muted setting-description">{t("Catalog version: v")}{release.version}</p>
    {/if}
  {/snippet}

  {#if official && catalog?.officialUpdatesRequireLode}
    <p class="setting-description">
      {t('Newer official plugins require Lode {version} or later.', { version: catalog.officialUpdatesRequireLode })}
      <button class="secondary" onclick={() => act(() => openUrl('https://lodenotes.com/download/'))}>{t('Get the latest Lode')}</button>
    </p>
  {/if}

  {#if selected}
    <SettingsBackButton label={backLabel} disabled={busy} onclick={backToPlugins} />
    {#key selected.id}
      {@const plugin = selected.installed}
      <article class="plugin-detail" aria-labelledby={`${panelId}-plugin-${selected.id}`}>
        {@render pluginHeading(selected.id, displayLabel(plugin?.manifest.name ?? listing?.name ?? selected.name), selected.bundled
          ? selected.author
          : plugin
            ? `v${plugin.manifest.version} · ${selected.author} · ${official ? t('Official catalog') : plugin.repository ? t('Community catalog') : t('Local file')}`
            : `${listing?.author} · v${listing?.version} in catalog`, selected.bundled?.icon)}
        <p class="description">{displayLabel(plugin?.manifest.description ?? listing?.description ?? selected.description ?? '')}</p>
        {#if selected.bundled}
          {@render bundledDetails?.(selected.bundled.id)}
        {:else}
          {#if plugin}{@render installedActions(plugin)}{/if}
          {#if listing}{@render catalogActions(listing)}{/if}
          {#if settingsPlugin}{@render pluginSettings(settingsPlugin)}{/if}
          {#if plugin}{@render access(plugin)}{/if}
          {#if listing?.image && catalogEnabled && loadedHere}<div class="catalog-preview"><PluginCover item={listing} catalog={catalogRepository} /></div>{/if}
        {/if}
      </article>
    {/key}
  {:else}
    {#if showDownloads}
      <p class="muted">{t('Lode never accesses the internet by default. Browsing the plugin catalog and downloading plugins in Lode require a connection to GitHub.')}</p>
      <p class="muted">{t('To install offline, download a .lode-plugin release asset from the plugin’s GitHub Releases page in your browser. In Lode, go to Settings → Community plugins, allow community plugins, then choose Install from file and select the package.')}</p>
      <p class="muted">{t('Plugins that require official catalog verification must be installed through the Official plugins catalog.')}</p>
    {/if}
    <div class="catalog-toolbar">
      <div class="actions">
        <label class="search-field">
          <Search size={18} aria-hidden="true" />
          <input aria-label={official ? t('Search official plugins') : t('Search community plugins')} type="search"
            placeholder={t('Search plugins…')} bind:this={searchInput} bind:value={query} />
        </label>
        {#if showDownloads}
          <button class="secondary" disabled={!catalogEnabled || busy || refreshing || !sourceRepository} onclick={() => loadCatalog()}>
            <RefreshCw size={16} aria-hidden="true" /> {catalog ? t('Refresh catalog') : t('Load plugin catalog')}
          </button>
        {/if}
        {#if !official}
          <button class="secondary" disabled={!enabled || busy || refreshing} onclick={() => fileInput?.click()}><Upload size={15} aria-hidden="true" /> {t("Install from file")}</button>
          <input type="file" hidden bind:this={fileInput} accept=".lode-plugin" onchange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            void importFile(file);
          }} />
        {/if}
      </div>
      <div class="catalog-options">
        {#if showDownloads}
          <div class="catalog-filters" role="group" aria-label={t("Filter plugins")}>
            {#each filters as option (option.id)}
              <button type="button" class="secondary" aria-pressed={filter === option.id} onclick={() => filter = option.id}>
                {option.label} <span>{option.id === 'all' ? plugins.length : option.id === 'installed' ? installedCount : plugins.length - installedCount}</span>
              </button>
            {/each}
          </div>
        {/if}
        <label class="catalog-sort">{t("Sort")} <select bind:value={sort}>
          <option value="name">{t("Name (A–Z)")}</option>
          <option value="name-desc">{t("Name (Z–A)")}</option>
          {#if showDownloads}<option value="installed">{t("Installed first")}</option>{/if}
        </select></label>
      </div>
    </div>
    <div class="catalog-count" role="status">{visiblePlugins.length} {visiblePlugins.length === 1 ? 'plugin' : 'plugins'}</div>
    {#if visiblePlugins.length}
      <ul class="catalog-results" role="list" aria-label={title}>
        {#each visiblePlugins as item (item.id)}
          {@const Icon = item.bundled?.icon ?? Puzzle}
          {@const cardId = `${panelId}-card-${item.id}`}
          <li>
            <button type="button" class="plugin-card" id={cardId} disabled={busy} onclick={() => openPlugin(item.id)}
              aria-labelledby={`${cardId}-name`} aria-describedby={`${cardId}-status ${cardId}-description ${cardId}-author`}>
              <span class="card-top" id={`${cardId}-status`}>
                <span class="settings-plugin-icon" aria-hidden="true"><Icon size={21} /></span>
                {#if item.bundled}
                  <span class="installed-label">{t("Built in")}</span>
                {:else if item.installed}
                  {@const active = manager.active(item.installed, project)}
                  <span class="installed-label" class:active>{active ? t('On for this project') : t('Installed')}</span>
                {/if}
              </span>
              <strong id={`${cardId}-name`}>{displayLabel(item.name)}</strong>
              <span class="card-description" id={`${cardId}-description`} hidden={!item.description}>{displayLabel(item.description ?? '')}</span>
              <span class="card-footer" id={`${cardId}-author`}>
                {#if !item.bundled}<span>{item.author}</span>{/if}
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {:else if !busy && !refreshing && (catalog || search || filter !== 'all')}
      <div class="plugin-empty">
        <span class="settings-plugin-icon" aria-hidden="true"><Search size={21} /></span>
        {#if search}
          <h3>{t('No matching plugins')}</h3>
          <p class="muted">{t('Try another name, author, or keyword.')}</p>
        {:else if filter !== 'all'}
          <h3>{filter === 'installed' ? t('No plugins installed') : t('No uninstalled plugins')}</h3>
          <button class="secondary" onclick={() => filter = 'all'}>{t('Show all plugins')}</button>
        {:else}
          <h3>{t('No plugins in this catalog')}</h3>
        {/if}
      </div>
    {/if}
  {/if}

  {#if showDownloads}
    <details class="catalog-tools">
      <summary>{t("Catalog tools")}</summary>
      <div class="tool-content">{@render catalogTools()}</div>
    </details>
  {/if}
</div>

{#snippet updates()}
  {@const disabled = !catalogEnabled || busy || refreshing || manager.checkingUpdates}
  <div class="plugin-toolbar updates-panel">
    <label><input class="settings-switch" type="checkbox" role="switch" checked={manager.autoUpdates} disabled={(!catalogEnabled && !manager.autoUpdates) || busy || refreshing}
      onchange={(event) => {
        const checked = event.currentTarget.checked;
        event.currentTarget.checked = manager.autoUpdates;
        void act(async () => {
          manager.setAutoUpdates(checked);
          if (checked) await checkUpdates();
        });
      }} /> {t('Automatically check for plugin updates')}</label>
    <button class="secondary" {disabled} onclick={() => act(checkUpdates)}><RefreshCw size={15} aria-hidden="true" /> {t("Check for plugin updates")}</button>
  </div>
  {#if enabled && manager.availableUpdates.length}
    <div class="updates-panel">
      <div class="plugin-toolbar">
        <strong>{t('Plugin updates available: {count}', { count: manager.availableUpdates.length })}</strong>
        {#if manager.availableUpdates.length > 1}
          <button class="primary" {disabled} onclick={() => update()}>{t('Update all')}</button>
        {/if}
      </div>
      {#each manager.availableUpdates as { current, version, release } (release.id)}
        <div class="plugin-toolbar">
          <span>{displayLabel(current.manifest.name)} · {current.official ? t('Official catalog') : t('Community catalog')} · v{current.manifest.version} → v{version}</span>
          <button class="secondary" {disabled} onclick={() => update(release.id)}>{t('Update {name}', { name: displayLabel(current.manifest.name) })}</button>
        </div>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet catalogTools()}
  {#if !official && enabled && !busy && !refreshing}
    <div class="drop-area" data-plugin-package-drop role="region" aria-label={t("Plugin package drop area")} ondragover={(event) => event.preventDefault()}
      ondrop={(event) => { event.preventDefault(); void importFile(event.dataTransfer?.files[0]); }}><Upload size={15} aria-hidden="true" /> <span>{t("Drop a")} <code>.lode-plugin</code> {t("package here")}</span></div>
  {/if}
  {#if !official && !mobileApp}
    <div class="actions">
      {#if manager.watchedFile}
        <button class="secondary" onclick={() => manager.stopWatching()}>{t("Stop watching local plugin")}</button>
        <span class="muted watched-file" title={manager.watchedFile}>{manager.watchedFile.split(/[/\\]/).at(-1)}</span>
      {:else}
        <button class="secondary" disabled={!enabled || !project || busy || refreshing} onclick={watchLocal}>{t("Watch local package…")}</button>
      {/if}
    </div>
  {/if}
  <details class="plugin-logs" bind:this={logDetails}>
    <summary>{t("Plugin logs (")}{logs.length})</summary>
    <button class="secondary" disabled={!manager.logs.length} onclick={() => manager.clearLogs()}>{t("Clear session logs")}</button>
    <ul>
      {#each logs as entry}
        <li><time>{new Date(entry.at).toLocaleTimeString()}</time> <strong>{entry.plugin} · {entry.level}</strong><p>{entry.message}</p></li>
      {:else}
        <li class="muted">{t("No messages for these plugins in this session.")}</li>
      {/each}
    </ul>
  </details>
  {#if !official}
    <details class="catalog-source" open={!catalog && !busy && !refreshing && !catalogError}>
      <summary>{t("Catalog source")}{#if catalogRepository}<span class="muted">{catalogRepository}</span>{/if}</summary>
      <form class="catalog-form" onsubmit={(event) => { event.preventDefault(); void loadCatalog(repository.trim()); }}>
        <label for="community-repository">{t("Catalog repository")}</label>
        <div class="actions">
          <input id="community-repository" placeholder={t("owner/repository")} maxlength="140" bind:value={repository} required />
          <button class="secondary" type="submit" disabled={!catalogEnabled || busy || refreshing || !repository.trim()}>{t("Load source")}</button>
        </div>
        <p class="muted">{t("Use the catalog’s public GitHub repository.")}</p>
        {#if catalog}<button class="secondary back-button" type="button" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${catalogRepository}/issues`))}>{t("Report a catalog listing")} <ExternalLink size={13} aria-hidden="true" /></button>{/if}
      </form>
    </details>
  {/if}
  {#if official && sourceRepository}
    <button class="secondary back-button" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${sourceRepository}`))}>{t("Official plugin source")} <ExternalLink size={13} aria-hidden="true" /></button>
  {:else if !official && manager.settings?.defaultRepository}
    <button class="secondary back-button" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${manager.settings?.defaultRepository}#submit-a-plugin`))}>{t("Submit a plugin")} <ExternalLink size={13} aria-hidden="true" /></button>
  {/if}
{/snippet}

<style>
  .community-plugins { container: plugin-manager / inline-size; display: grid; gap: 16px; min-width: 0; }
  .plugin-logs > ul { max-height: 260px; overflow: auto; padding-inline-start: 22px; }
  .plugin-logs p { margin-block: 3px 10px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .watched-file { min-width: 0; overflow-wrap: anywhere; }
  p, h3 { margin: 0; }
  .actions, .plugin-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .plugin-toolbar { justify-content: space-between; }
  .trust-panel, .updates-panel {
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: var(--lode-panel-radius);
    background: var(--sidebar);
  }
  .trust-panel { display: grid; align-items: start; grid-template-columns: auto minmax(0, 1fr) auto; gap: 12px; }
  .trust-panel .settings-plugin-icon {
    color: var(--warning);
    background: color-mix(in srgb, var(--warning) 10%, var(--sidebar));
    border-color: color-mix(in srgb, var(--warning) 24%, var(--line));
  }
  .trust-panel input { align-self: center; }
  .trust-copy { overflow-wrap: anywhere; }
  .trust-panel label { font-weight: 650; cursor: pointer; }
  .trust-panel p, .plugin-heading p { margin-top: 4px; font-size: .83rem; line-height: 1.45; }
  .updates-panel label { display: inline-flex; align-items: center; gap: 8px; font-size: .86rem; }
  .plugin-heading { display: flex; align-items: center; gap: 12px; }
  .plugin-heading > div { min-width: 0; }
  .plugin-heading .settings-plugin-icon { inline-size: 52px; block-size: 52px; }
  .plugin-heading h3 { font-size: clamp(1.25rem, 3vw, 1.65rem); line-height: 1.2; }
  .plugin-heading h3:focus, .plugin-settings legend:focus { outline: none; }
  .plugin-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .project-switch { display: inline-flex; align-items: center; gap: 7px; min-height: 35px; margin-inline-end: 4px; color: var(--muted); font-size: .83rem; }
  .project-switch input:disabled { cursor: default; }
  .notice { padding: 8px 12px; border-inline-start: 2px solid var(--line); background: var(--sidebar); font-size: .86rem; overflow-wrap: anywhere; }
  .warning { color: var(--warning); }
  .notice.warning { border-color: var(--warning); }
  .back-button { justify-self: start; }
  .plugin-empty { display: grid; place-content: center; justify-items: center; gap: 8px; min-height: 180px; padding: 24px 16px; text-align: center; border: 1px dashed var(--line); border-radius: var(--lode-panel-radius); }
  .plugin-empty h3 { font-size: .98rem; }
  .plugin-empty p { max-width: 35ch; font-size: .86rem; line-height: 1.55; }
  .drop-area { display: flex; justify-content: center; align-items: center; gap: 8px; padding: 12px; text-align: center; color: var(--muted); border: 1px dashed var(--line); border-radius: var(--lode-panel-radius); }
  .plugin-detail { display: grid; gap: 18px; min-width: 0; max-width: 800px; padding: clamp(14px, 3vw, 24px); overflow-wrap: anywhere; background: var(--surface); border: 1px solid var(--line); border-radius: var(--lode-panel-radius); }
  .description { max-width: 72ch; line-height: 1.6; white-space: pre-wrap; }
  .access { display: grid; gap: 8px; min-width: 0; padding: 10px 12px; background: var(--sidebar); border-radius: var(--lode-control-radius); font-size: .86rem; }
  :global(.access-review) { display: grid; gap: 8px; min-width: 0; }
  .plugin-settings .setting-field { padding-block: 7px; }
  .setting-field small { display: block; }
  .setting-field :is(select, input[type='text']), .catalog-form input, .release-field select, .catalog-sort select { min-width: 0; max-width: 100%; padding: 7px 9px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); }
  .catalog-tools, .catalog-source, .plugin-logs { padding: 0 12px; border: 1px solid var(--line); border-radius: var(--lode-panel-radius); }
  .catalog-tools { margin-top: 4px; }
  .tool-content { display: grid; gap: 12px; padding-bottom: 12px; }
  .catalog-tools summary, .catalog-source summary, .plugin-logs summary { padding-block: 10px; cursor: pointer; font-size: .86rem; font-weight: 600; }
  .catalog-source summary span { margin-inline-start: 8px; font-size: .82rem; font-weight: 400; overflow-wrap: anywhere; }
  .catalog-form { display: grid; gap: 8px; padding-bottom: 12px; }
  .catalog-form label, .catalog-form p { font-size: .86rem; }
  .catalog-form input { flex: 1 1 12rem; }
  .catalog-toolbar { display: grid; gap: 10px; min-width: 0; }
  .catalog-options, .catalog-filters, .catalog-sort { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .catalog-options { justify-content: space-between; }
  .catalog-sort { margin-inline-start: auto; color: var(--muted); font-size: .86rem; }
  .catalog-sort select { color: var(--text); }
  .catalog-filters span { color: var(--muted); font-size: .77rem; font-variant-numeric: tabular-nums; font-weight: 500; }
  .search-field { display: flex; flex: 1 1 170px; min-width: 0; align-items: center; gap: 8px; padding: 0 12px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); color: var(--muted); }
  .search-field:focus-within { border-color: var(--accent); }
  .search-field :global(svg) { flex: none; }
  .search-field input { min-width: 0; width: 100%; min-height: 38px; padding: 0; border: none; outline: none; background: transparent; color: var(--text); }
  .catalog-count { margin-bottom: -8px; color: var(--muted); font-size: .83rem; }
  .catalog-results { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 212px), 1fr)); gap: 12px; list-style: none; margin: 0; padding: 0; }
  .catalog-results li { min-width: 0; }
  .plugin-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    width: 100%;
    height: 100%;
    min-height: 164px;
    padding: 14px;
    color: var(--text);
    text-align: start;
    overflow-wrap: anywhere;
  }
  .plugin-card strong { line-height: 1.3; }
  .card-top, .card-footer { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .card-footer { margin-top: auto; color: var(--muted); font-size: .8rem; }
  .card-footer :global(svg) { flex: none; margin-inline-start: auto; }
  .card-description { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; color: var(--muted); font-size: .85rem; line-height: 1.45; }
  .installed-label { padding: 3px 7px; border-radius: 999px; background: var(--field); color: var(--muted); font-size: .73rem; text-align: center; }
  .installed-label.active { background: color-mix(in srgb, var(--accent) 12%, var(--surface)); color: var(--text); }
  .release-field { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; font-size: .83rem; }
  .catalog-preview { overflow: hidden; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
  @container plugin-manager (max-width: 460px) {
    .catalog-results { grid-template-columns: 1fr; gap: 8px; }
    .plugin-card { min-height: 0; }
    .catalog-sort { margin-inline-start: 0; }
  }
</style>

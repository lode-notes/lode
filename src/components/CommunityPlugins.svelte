<script lang="ts">
  import { mount, onMount, tick, unmount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import type { Snippet } from 'svelte';
  import { open } from '@tauri-apps/plugin-dialog';
  import { confirm } from '../lib/confirm-dialog';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import Download from '@lucide/svelte/icons/download';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import PackageCheck from '@lucide/svelte/icons/package-check';
  import Puzzle from '@lucide/svelte/icons/puzzle';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Search from '@lucide/svelte/icons/search';
  import Settings from '@lucide/svelte/icons/settings';
  import ShieldAlert from '@lucide/svelte/icons/shield-alert';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Upload from '@lucide/svelte/icons/upload';
  import type { PluginPermissionV11, PluginSettingValue } from '@lode/plugin-sdk';
  import PluginAccessTable from './PluginAccessTable.svelte';
  import PluginCover from './PluginCover.svelte';
  import PluginMountGrants from './PluginMountGrants.svelte';
  import type { CommunityPlugins, InstalledPlugin, CatalogPlugin } from '../plugins/community.svelte';
  import { supportsPluginApi, pluginPermissionDefault, supportsPluginPlatform } from '../plugins/community.svelte';
  import { mobileApp } from '../lib/mobile';

  let { manager, project, projectName, official = false, bundledPlugins = [], bundledDetails, settingsPages, trustedSettingsPages, hasTrustedSettings }: {
    manager: CommunityPlugins; project: string | null; projectName?: string; official?: boolean;
    bundledPlugins?: readonly { id: string; name: string }[]; bundledDetails?: Snippet<[string]>;
    settingsPages?: Snippet<[InstalledPlugin]>;
    trustedSettingsPages?: Snippet<[InstalledPlugin]>; hasTrustedSettings?: (id: string) => boolean;
  } = $props();
  const panelId = $props.id();
  const backLabel = 'Back to plugins';
  let installedOnly = $state(false);
  let fileInput = $state<HTMLInputElement>();
  let repository = $state('');
  let query = $state('');
  let selection = $state('');
  let selectedVersion = $state('');
  let busy = $state(false);
  let refreshing = $state(false);
  let error = $state('');
  let catalogError = $state('');
  let status = $state('');
  let settingsId = $state<string | null>(null);
  let settingsHeading = $state<HTMLElement>();
  let draft = $state<Record<string, PluginSettingValue>>({});
  const pendingGrants = new SvelteMap<string, PluginPermissionV11[]>();
  const enabled = $derived(manager.enabledFor(official));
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
    const entries = new Map<string, {
      id: string; name: string; author: string; description?: string; installed?: InstalledPlugin; bundled?: string;
    }>();
    for (const releases of catalogVersions.values()) {
      const { id, name, author, description } = releases[0];
      entries.set(id, { id, name, author, description });
    }
    for (const installed of installedPlugins) {
      const { id, name, author, description } = installed.manifest;
      entries.set(id, { id, name, author, description, installed });
    }
    for (const { id, name } of bundledPlugins) {
      const key = `bundled:${id}`;
      entries.set(key, { id: key, name, author: 'Built in', bundled: id });
    }
    return [...entries.values()];
  });
  const search = $derived(query.trim().toLowerCase());
  const visiblePlugins = $derived(plugins.filter(({ id, name, author, description, installed, bundled }) =>
    (!installedOnly || installed || bundled) && `${id} ${name} ${author} ${description ?? ''}`.toLowerCase().includes(search)));
  const selected = $derived(visiblePlugins.find((item) => item.id === selection) ?? visiblePlugins[0]);
  const versions = $derived(selected ? catalogVersions.get(selected.id) ?? [] : []);
  const listing = $derived(versions.find((item) => item.sha256 === selectedVersion) ?? versions.find(supportsPluginApi) ?? versions[0]);
  const settingsPlugin = $derived(settingsId === selected?.id ? selected?.installed : undefined);

  function hasAiSettings(plugin: InstalledPlugin) {
    return !mobileApp && plugin.manifest.id === 'lode-tools.ai'
      && supportsPluginApi(plugin.manifest) && plugin.manifest.permissions.includes('ai:ask');
  }

  onMount(() => {
    void initialize();
  });

  async function initialize() {
    await act(async () => {
      await manager.initialize();
      await manager.reload();
      repository = manager.repository;
    });
    if (!error) await loadCatalog();
  }

  async function act(work: () => Promise<void>) {
    if (busy || refreshing) return;
    busy = true;
    error = status = '';
    try { await work(); }
    catch (problem) { error = problem instanceof Error ? problem.message : String(problem); }
    finally { busy = false; }
  }

  function selectPlugin(id: string) {
    selection = id;
    selectedVersion = '';
    settingsId = null;
  }

  function toggleInstalledFilter() {
    const previous = selected?.id;
    if (previous) selection = previous;
    installedOnly = !installedOnly;
    if (selected?.id !== previous) selectPlugin(selected?.id ?? '');
  }

  async function loadCatalog(source = sourceRepository) {
    if (!source || busy || refreshing) return;
    refreshing = true;
    catalogError = '';
    try {
      if (official) {
        await manager.browseOfficial();
      } else {
        await manager.browse(source);
        repository = manager.repository;
      }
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

  function watchLocal() {
    const current = project;
    if (!current || !manager.enabled) return;
    return act(async () => {
      const path = await open({ title: 'Watch a local plugin package', filters: [{ name: 'Lode plugin', extensions: ['lode-plugin'] }] });
      if (typeof path !== 'string' || current !== project) return;
      if (!await confirm('Allow Lode to reload code from this file while this project is open? Sandboxed rebuilds with the same manifest keep this project’s grant. Trusted rebuilds require approval for each new checksum.',
        { title: 'Watch local plugin', kind: 'warning', okLabel: 'Watch file', cancelLabel: backLabel }) || current !== project) return;
      const id = await manager.watchLocal(path, current);
      if (id) {
        selectPlugin(id);
        if (selected?.id !== selection) query = '';
      }
      status = 'Watching the package. Rebuild it to reload.';
    });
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
      selectPlugin(id);
      selectedVersion = version;
      if (selected?.id !== id) query = '';
      status = `${name} installed.`;
      if (!current) {
        status += ' Open a project to enable it.';
        return;
      }
      if (!isCurrentRelease(plugin, current) || !canGrant(plugin) || manager.granted(plugin, current)) return;
      const requested = selectedPermissions(plugin, current);
      if (await reviewProjectAccess(plugin, targetName, requested, true) && isCurrentRelease(plugin, current) && canGrant(plugin)) {
        manager.grant(plugin, current, true, requested);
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

  async function selectPermission(plugin: InstalledPlugin, current: string, key: PluginPermissionV11, checked: boolean) {
    if (current !== project) return;
    const active = manager.granted(plugin, current);
    if (active && checked && key === 'app:trusted' && (!await confirm(
      `Trust ${plugin.manifest.name} to run code with Lode’s privileges in this window?`,
      { title: 'Trust this plugin release', kind: 'warning', okLabel: 'Trust release', cancelLabel: backLabel },
    ) || !isCurrentRelease(plugin, current) || !manager.granted(plugin, current))) return;
    if (!active && key === 'vault:background-write') return;
    const selected = selectedPermissions(plugin, current);
    const next = checked ? [...selected, key] : selected.filter((permission) => permission !== key);
    if (active) manager.grant(plugin, current, true, next);
    else pendingGrants.set(grantKey(plugin, current), next);
  }

  async function reviewProjectAccess(plugin: InstalledPlugin, targetName: string | undefined, requested: readonly PluginPermissionV11[], justInstalled = false) {
    const accessTable = document.createElement('div');
    accessTable.className = 'access-review';
    const details = justInstalled ? document.createElement('details') : accessTable;
    if (justInstalled) {
      const summary = document.createElement('summary');
      summary.textContent = 'Review permissions';
      details.append(summary, accessTable);
    }
    const table = mount(PluginAccessTable, { target: accessTable,
      props: { manifest: plugin.manifest, selected: requested, state: 'disabled', community: !official } });
    const trusted = requested.includes('app:trusted');
    const projectLabel = targetName ? `“${targetName}”` : 'this project';
    const question = `Enable ${plugin.manifest.name} in ${projectLabel}?`;
    try {
      return await confirm(justInstalled && trusted ? `${question} It will run with Lode’s app-window privileges.` : question, {
        title: justInstalled ? 'Plugin installed' : 'Enable plugin',
        kind: trusted ? 'warning' : 'info',
        okLabel: trusted ? 'Enable and trust' : 'Enable',
        cancelLabel: justInstalled ? 'Keep disabled' : backLabel,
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
      if (isCurrentRelease(plugin, current)) manager.grant(plugin, current, allowed, requested);
    });
  }

  function manage(plugin: InstalledPlugin, action: 'remove' | 'rollback') {
    return act(async () => {
      if (action === 'remove' && !await confirm(`Uninstall ${plugin.manifest.name} from this Lode profile?`,
        { title: 'Uninstall plugin', kind: 'warning', okLabel: 'Uninstall', cancelLabel: backLabel })) return;
      await manager.manage(plugin.manifest.id, action);
      status = action === 'remove' ? 'Plugin uninstalled.' : 'Switched to the previous plugin version.';
    });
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
      const patch = plugin.manifest.apiVersion >= 13 && plugin.manifest.permissions.includes('app:trusted');
      const values = patch ? { ...draft } : Object.fromEntries((plugin.manifest.settings ?? [])
        .map(({ id, default: fallback }) => [id, draft[id] ?? plugin.settings[id] ?? fallback]));
      await manager.savePluginSettings(plugin, values, patch);
      draft = {};
      status = 'Plugin settings saved.';
    });
  }
</script>

{#snippet pluginHeading(id: string, name: string, metadata: string)}
  <header class="plugin-heading">
    <span class="settings-plugin-icon" aria-hidden="true"><Puzzle size={21} /></span>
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
    <strong>Project access</strong>
    <p class="muted">{manager.diagnostic(plugin, current)}</p>
    <PluginAccessTable manifest={plugin.manifest} selected={current ? selectedPermissions(plugin, current) : []} community={!official}
      state={!current ? 'no-project' : !available || (granted && !manager.active(plugin, current)) ? 'unavailable' : granted ? 'enabled' : 'disabled'}
      canChange={(permission) => !busy && !refreshing && (granted || permission !== 'vault:background-write')}
      onchange={current && available ? (permission, checked) => void selectPermission(plugin, current, permission, checked) : undefined} />
    {#if current && !mobileApp && plugin.manifest.permissions.includes('app:trusted')}
      {#key current}<PluginMountGrants id={plugin.manifest.id} project={current} sha256={plugin.sha256} />{/key}
    {/if}
  </div>
  {#if plugin.blocked}<p class="notice warning" role="status">This version was blocked by its catalog.</p>{/if}
{/snippet}

{#snippet installedActions(plugin: InstalledPlugin)}
  {@const active = manager.granted(plugin, project)}
  <div class="plugin-controls">
    <label class="project-switch">
      <input id={`${panelId}-enable-${plugin.manifest.id}`} type="checkbox" role="switch" class="settings-switch" checked={active}
        aria-label={`Enable ${plugin.manifest.name} for this project`}
        disabled={!project || !canGrant(plugin) || busy || refreshing} onchange={(event) => {
        event.currentTarget.checked = active;
        void toggle(plugin, !active);
      }} />
      <span>{project ? active ? 'On for this project' : 'Off for this project' : 'Open a project to enable'}</span>
    </label>
    {#if plugin.manifest.settings?.length || hasAiSettings(plugin) || hasTrustedSettings?.(plugin.manifest.id) ||
      (plugin.manifest.settingsPages?.length && manager.canRun(plugin, project))}
      <button class="secondary" disabled={busy || refreshing} aria-expanded={settingsId === plugin.manifest.id}
        aria-label={`Settings for ${plugin.manifest.name}`} onclick={() => openSettings(plugin)}><Settings size={15} aria-hidden="true" /> Settings</button>
    {/if}
    {#if plugin.previousVersion}<button class="secondary" disabled={busy || refreshing} onclick={() => manage(plugin, 'rollback')}>Switch to {plugin.previousVersion}</button>{/if}
    <button class="secondary" disabled={busy || refreshing} aria-label={`Uninstall ${plugin.manifest.name}`} onclick={() => manage(plugin, 'remove')}><Trash2 size={15} aria-hidden="true" /> Uninstall</button>
  </div>
{/snippet}

<div class="community-plugins">
  {#if !official}
    <div class="trust-panel">
      <span class="settings-plugin-icon" aria-hidden="true"><ShieldAlert size={21} /></span>
      <div class="trust-copy">
        <label for="community-opt-in">Allow community plugins in this Lode profile</label>
        <p class="muted" id="community-trust">Plugins run third-party code. Lode does not vet community plugins for security. Check the author and review the source before enabling.</p>
        {#if manager.settings?.safeMode}<p class="warning">Safe mode is on. Restart without <code>--safe-mode</code> to use community plugins.</p>{/if}
      </div>
      <input id="community-opt-in" type="checkbox" class="settings-switch" role="switch" aria-describedby="community-trust"
        checked={manager.enabled} disabled={!manager.settings || manager.settings.safeMode || busy || refreshing}
        onchange={(event) => {
          const enabled = event.currentTarget.checked;
          event.currentTarget.checked = manager.enabled;
          void act(() => manager.setEnabled(enabled));
        }} />
    </div>
  {:else if manager.settings?.safeMode}
    <p class="notice warning">Safe mode is on. Restart without <code>--safe-mode</code> to use downloaded plugins.</p>
  {/if}
  {#if error}<p class="notice warning" role="alert">{error}</p>{/if}
  {#if status || busy}<p class="notice muted" role="status">{busy ? 'Working…' : status}</p>{/if}

  {#snippet pluginSettings(plugin: InstalledPlugin)}
    {@const fields = plugin.manifest.settings ?? []}
    {#if fields.length}
    <form class="plugin-settings" onsubmit={saveSettings}>
      <fieldset class="palette-group" disabled={busy}>
        <legend tabindex="-1" bind:this={settingsHeading}>{plugin.manifest.name} settings</legend>
        <p class="muted">Applies to all projects using this plugin in this profile.</p>
        {#each fields as field (field.id)}
          {@const value = draft[field.id] ?? plugin.settings[field.id] ?? field.default}
          <label class="setting-field settings-row">
            <span>{field.label}{#if field.description}<small class="muted">{field.description}</small>{/if}</span>
            {#if field.type === 'toggle'}
              <input type="checkbox" class="settings-switch" role="switch" checked={value === true} onchange={(event) => { draft[field.id] = event.currentTarget.checked; }} />
            {:else if field.type === 'select'}
              <select {value} onchange={(event) => { draft[field.id] = event.currentTarget.value; }}>
                {#each field.options as option (option)}<option value={option}>{option}</option>{/each}
              </select>
            {:else}
              <input type="text" maxlength="256" {value} oninput={(event) => { draft[field.id] = event.currentTarget.value; }} />
            {/if}
          </label>
        {/each}
        <div class="actions">
          <button class="primary" type="submit">Save settings</button>
          <button class="secondary" type="button" onclick={() => { draft = Object.fromEntries(fields.map((field) => [field.id, field.default])); error = status = ''; }}>Reset to defaults</button>
        </div>
      </fieldset>
    </form>
    {:else}
      <h3 tabindex="-1" bind:this={settingsHeading}>{plugin.manifest.name} settings</h3>
    {/if}
    {@render settingsPages?.(plugin)}
    {@render trustedSettingsPages?.(plugin)}
    {#if hasAiSettings(plugin)}
      {#if manager.enabledFor(!!plugin.official) && !plugin.blocked}
        {#await import('./AiConnectionSettings.svelte')}
          <p class="muted">Loading model settings…</p>
        {:then { default: AiConnectionSettings }}
          {#key plugin.sha256}
            <AiConnectionSettings id={plugin.manifest.id} sha256={plugin.sha256} setup />
          {/key}
        {/await}
      {:else}
        <p class="muted">Enable this plugin source to configure its model.</p>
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
        <button class="primary" disabled={busy || refreshing} onclick={() => install(release)}>
          <Download size={15} aria-hidden="true" /> {installed ? 'Install listed version' : 'Install'}
        </button>
      {/if}
      <button class="secondary" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${release.repository}`))}>View on GitHub <ExternalLink size={13} aria-hidden="true" /></button>
      {#if versions.length > 1}
        <label class="release-field">Release <select value={release.sha256} disabled={busy} onchange={(event) => selectedVersion = event.currentTarget.value}>
          {#each versions as option (option.sha256)}
            <option value={option.sha256}>v{option.version}{supportsPluginApi(option) ? '' : ' (requires another app version)'}</option>
          {/each}
        </select></label>
      {/if}
    </div>
    {#if differentSource}
      <p class="muted setting-description">To install this catalog listing, first uninstall the existing copy{installed?.official !== official ? ` in ${installed?.official ? 'Official' : 'Community'} plugins` : ''}.</p>
    {:else if !compatible && !sameRelease}
      <p class="muted setting-description">This version is incompatible with this release of Lode.</p>
    {:else if !official && !enabled && !sameRelease && !manager.settings?.safeMode}
      <p class="muted setting-description">Allow community plugins in this profile to install.</p>
    {/if}
    {#if installed && !differentSource && !sameRelease}
      <p class="muted setting-description">Catalog version: v{release.version}</p>
    {/if}
  {/snippet}

  <div class="catalog-browser">
    <div class="catalog-toolbar actions">
      <label class="search-field">
        <Search size={17} aria-hidden="true" />
        <input aria-label={official ? 'Search official plugins' : 'Search community plugins'} type="search" placeholder="Search plugins…" bind:value={query} />
      </label>
      <button type="button" class="secondary installed-filter" aria-pressed={installedOnly} disabled={busy} onclick={toggleInstalledFilter}>
        <PackageCheck size={16} aria-hidden="true" /> Installed <span>({installedPlugins.length + bundledPlugins.length})</span>
      </button>
      <button class="secondary catalog-refresh" aria-label="Refresh catalog" title="Refresh catalog"
        disabled={busy || refreshing || !sourceRepository} onclick={() => loadCatalog()}><RefreshCw size={16} aria-hidden="true" /></button>
      {#if !official}
        <button class="secondary" disabled={!enabled || busy || refreshing} onclick={() => fileInput?.click()}><Upload size={15} aria-hidden="true" /> Install from file</button>
        <input type="file" hidden bind:this={fileInput} accept=".lode-plugin" onchange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void importFile(file);
        }} />
      {/if}
    </div>
    {#if refreshing}<p class="notice muted" role="status">Loading catalog…</p>{/if}
    {#if catalogError}<p class="notice warning" role="alert">{catalogError}</p>{/if}
    {#if catalog?.stale}<p class="notice muted">Showing the saved catalog for {catalogRepository}.</p>{/if}
    {#if selected}
      <div class="catalog-layout">
        <div class="catalog-sidebar">
          <div class="catalog-count" role="status">{visiblePlugins.length} {visiblePlugins.length === 1 ? 'plugin' : 'plugins'}</div>
          <ul class="catalog-results" aria-label={official ? 'Official plugins' : 'Community plugins'}>
            {#each visiblePlugins as item (item.id)}
              <li><button aria-current={selected.id === item.id ? 'true' : undefined} disabled={busy} onclick={() => selectPlugin(item.id)}>
                <span class="catalog-result-copy"><strong>{item.name}</strong><small>{item.author}</small></span>
                {#if !installedOnly && item.installed}<span class="installed-label">Installed</span>{/if}
              </button></li>
            {/each}
          </ul>
        </div>
        {#key selected.id}
          <div class="catalog-detail">
            {#if selected.bundled}
              {@render bundledDetails?.(selected.bundled)}
            {:else}
              {@const plugin = selected.installed}
              <article class="plugin-detail" aria-labelledby={`${panelId}-plugin-${selected.id}`}>
                {@render pluginHeading(selected.id, plugin?.manifest.name ?? listing?.name ?? selected.name, plugin
                  ? `v${plugin.manifest.version} · ${selected.author} · ${official ? 'Official catalog' : plugin.repository ? 'Community catalog' : 'Local file'}`
                  : `${listing?.author} · v${listing?.version} in catalog`)}
                <p class="description">{plugin?.manifest.description ?? listing?.description}</p>
                {#if plugin}
                  {@render installedActions(plugin)}
                  {#if settingsPlugin}{@render pluginSettings(settingsPlugin)}{/if}
                  {@render access(plugin)}
                {/if}
                {#if listing}
                  {@render catalogActions(listing)}
                  {#if listing.image}<div class="catalog-preview"><PluginCover item={listing} catalog={catalogRepository} /></div>{/if}
                {/if}
              </article>
            {/if}
          </div>
        {/key}
      </div>
    {:else if !busy && !refreshing}
      <div class="plugin-empty">
        <span class="settings-plugin-icon" aria-hidden="true"><Search size={21} /></span>
        {#if search}
          <h3>No matching plugins</h3>
          <p class="muted">Try another name, author, or keyword.</p>
        {:else if installedOnly}
          <h3>No plugins installed</h3>
          <button class="secondary" onclick={toggleInstalledFilter}>Show all plugins</button>
        {:else}
          <h3>{catalog ? 'No plugins in this catalog' : 'Catalog unavailable'}</h3>
        {/if}
      </div>
    {/if}
  </div>

  <div class="plugin-toolbar updates-panel">
    <label><input class="settings-switch" type="checkbox" role="switch" checked={manager.autoUpdates} disabled={manager.settings?.safeMode || busy || refreshing}
      onchange={(event) => {
        const checked = event.currentTarget.checked;
        event.currentTarget.checked = manager.autoUpdates;
        void act(async () => {
          manager.setAutoUpdates(checked);
          if (checked) status = `${await manager.checkUpdates(true)} catalog packages updated.`;
        });
      }} /> Automatically update catalog plugins</label>
    <button class="secondary" disabled={manager.settings?.safeMode || busy || refreshing} onclick={() => act(async () => {
      status = `${await manager.checkUpdates(true)} catalog packages updated.`;
    })}><RefreshCw size={15} aria-hidden="true" /> Check for plugin updates</button>
  </div>
  {#if !official && enabled && !busy && !refreshing}
    <div class="drop-area" role="region" aria-label="Plugin package drop area" ondragover={(event) => event.preventDefault()}
      ondrop={(event) => { event.preventDefault(); void importFile(event.dataTransfer?.files[0]); }}><Upload size={15} aria-hidden="true" /> <span>Drop a <code>.lode-plugin</code> package here</span></div>
  {/if}
  {#if !official && !mobileApp}
    <div class="actions">
      {#if manager.watchedFile}
        <button class="secondary" onclick={() => manager.stopWatching()}>Stop watching local plugin</button>
        <span class="muted watched-file" title={manager.watchedFile}>{manager.watchedFile.split(/[/\\]/).at(-1)}</span>
      {:else}
        <button class="secondary" disabled={!enabled || !project || busy || refreshing} onclick={watchLocal}>Watch local package…</button>
      {/if}
    </div>
  {/if}
  <details class="plugin-logs">
    <summary>Plugin logs ({logs.length})</summary>
    <button class="secondary" disabled={!manager.logs.length} onclick={() => manager.clearLogs()}>Clear session logs</button>
    <ul>
      {#each logs as entry}
        <li><time>{new Date(entry.at).toLocaleTimeString()}</time> <strong>{entry.plugin} · {entry.level}</strong><p>{entry.message}</p></li>
      {:else}
        <li class="muted">No messages for these plugins in this session.</li>
      {/each}
    </ul>
  </details>
  {#if !official}
    <details class="catalog-source" open={!catalog && !busy && !refreshing && !catalogError}>
      <summary>Catalog source{#if catalogRepository}<span class="muted">{catalogRepository}</span>{/if}</summary>
      <form class="catalog-form" onsubmit={(event) => { event.preventDefault(); void loadCatalog(repository.trim()); }}>
        <label for="community-repository">Catalog repository</label>
        <div class="actions">
          <input id="community-repository" placeholder="owner/repository" maxlength="140" bind:value={repository} required />
          <button class="secondary" type="submit" disabled={busy || refreshing || !repository.trim()}>Load source</button>
        </div>
        <p class="muted">Use the catalog’s public GitHub repository.</p>
        {#if catalog}<button class="secondary back-button" type="button" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${catalogRepository}/issues`))}>Report a catalog listing <ExternalLink size={13} aria-hidden="true" /></button>{/if}
      </form>
    </details>
  {/if}
  {#if official && sourceRepository}
    <button class="secondary back-button" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${sourceRepository}`))}>Official plugin source <ExternalLink size={13} aria-hidden="true" /></button>
  {:else if !official && manager.settings?.defaultRepository}
    <button class="secondary back-button" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${manager.settings?.defaultRepository}#submit-a-plugin`))}>Submit a plugin <ExternalLink size={13} aria-hidden="true" /></button>
  {/if}
</div>

<style>
  .community-plugins { container: plugin-manager / inline-size; display: grid; gap: 16px; min-width: 0; }
  .plugin-logs > ul { max-height: 260px; overflow: auto; padding-inline-start: 22px; }
  .plugin-logs p { margin-block: 3px 10px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .watched-file { min-width: 0; overflow-wrap: anywhere; }
  p, h3 { margin: 0; }
  .actions, .plugin-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .plugin-toolbar { justify-content: space-between; }
  .installed-filter span { font-size: .75rem; font-weight: 500; }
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
  .plugin-heading h3 { font-size: 1.03rem; line-height: 1.25; }
  .plugin-heading h3:focus, .plugin-settings legend:focus { outline: none; }
  .plugin-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .project-switch { display: inline-flex; align-items: center; gap: 7px; min-height: 35px; margin-inline-end: 4px; color: var(--muted); font-size: .83rem; }
  .project-switch input:disabled { cursor: default; }
  .notice { padding: 8px 12px; border-inline-start: 2px solid var(--line); background: var(--sidebar); font-size: .86rem; overflow-wrap: anywhere; }
  .warning { color: var(--warning); }
  .notice.warning { border-color: var(--warning); }
  .back-button { justify-self: start; }
  .plugin-empty { display: grid; place-content: center; justify-items: center; gap: 8px; min-height: 140px; padding: 20px 16px; text-align: center; }
  .plugin-empty h3 { font-size: .98rem; }
  .plugin-empty p { max-width: 35ch; font-size: .86rem; line-height: 1.55; }
  .drop-area { display: flex; justify-content: center; align-items: center; gap: 8px; padding: 12px; text-align: center; color: var(--muted); border: 1px dashed var(--line); border-radius: var(--lode-panel-radius); }
  .catalog-detail { min-width: 0; padding: 16px; overflow-wrap: anywhere; }
  .catalog-detail > :global(.settings-plugin-row) { padding: 0; border: 0; }
  .plugin-detail { display: grid; align-content: start; gap: 12px; }
  .description { line-height: 1.55; white-space: pre-wrap; }
  .access { display: grid; gap: 8px; min-width: 0; padding: 10px 12px; background: var(--sidebar); border-radius: var(--lode-control-radius); font-size: .86rem; }
  :global(.access-review) { display: grid; gap: 8px; min-width: 0; }
  .plugin-settings .setting-field { padding-block: 7px; }
  .setting-field small { display: block; }
  .setting-field :is(select, input[type='text']), .catalog-form input, .release-field select { min-width: 0; max-width: 100%; padding: 7px 9px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); }
  .catalog-source, .plugin-logs { padding: 0 12px; border: 1px solid var(--line); border-radius: var(--lode-panel-radius); }
  .catalog-source summary, .plugin-logs summary { padding-block: 10px; cursor: pointer; font-size: .86rem; font-weight: 600; }
  .catalog-source summary span { margin-inline-start: 8px; font-size: .82rem; font-weight: 400; overflow-wrap: anywhere; }
  .catalog-form { display: grid; gap: 8px; padding-bottom: 12px; }
  .catalog-form label, .catalog-form p { font-size: .86rem; }
  .catalog-form input { flex: 1 1 12rem; }
  .catalog-browser { min-width: 0; border: 1px solid var(--line); border-radius: var(--lode-panel-radius); }
  .catalog-toolbar { padding: 12px; background: var(--sidebar); border-start-start-radius: inherit; border-start-end-radius: inherit; }
  .catalog-layout { display: grid; grid-template-columns: minmax(180px, 32%) minmax(0, 1fr); border-top: 1px solid var(--line); }
  .catalog-sidebar { min-width: 0; padding: 8px; border-inline-end: 1px solid var(--line); }
  .search-field { display: flex; flex: 1 1 170px; min-width: 0; align-items: center; gap: 8px; padding: 0 10px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); color: var(--muted); }
  .search-field:focus-within { border-color: var(--accent); }
  .search-field :global(svg) { flex: none; }
  .search-field input { min-width: 0; width: 100%; min-height: 34px; padding: 0; border: none; outline: none; background: transparent; color: var(--text); }
  .catalog-count { padding: 4px 8px 6px; color: var(--muted); font-size: .78rem; }
  .catalog-results { display: grid; gap: 4px; max-height: min(42dvh, 384px); list-style: none; margin: 0; padding: 2px; overflow: auto; }
  .catalog-result-copy { display: grid; gap: 2px; flex: 1; min-width: 0; }
  .catalog-result-copy :is(strong, small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .catalog-result-copy strong { color: var(--text); font-size: .86rem; }
  .installed-label { color: var(--text); background: var(--field); border-radius: 999px; padding: 2px 6px; font-size: .69rem; }
  .catalog-detail .plugin-heading h3 { font-size: 1.25rem; }
  .release-field { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; font-size: .83rem; }
  .catalog-preview { overflow: hidden; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
  @container plugin-manager (max-width: 490px) {
    .catalog-layout { grid-template-columns: minmax(0, 1fr); }
    .catalog-sidebar { border-inline-end: none; border-bottom: 1px solid var(--line); }
    .catalog-results { max-height: 148px; }
    .catalog-detail { padding: 12px; }
  }
</style>

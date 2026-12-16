<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import type { Snippet } from 'svelte';
  import { open } from '@tauri-apps/plugin-dialog';
  import { confirm } from '../lib/confirm-dialog';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import Download from '@lucide/svelte/icons/download';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Search from '@lucide/svelte/icons/search';
  import Upload from '@lucide/svelte/icons/upload';
  import type { PluginPermissionV11, PluginSettingValue } from '@lode/plugin-sdk';
  import PluginCover from './PluginCover.svelte';
  import PluginMountGrants from './PluginMountGrants.svelte';
  import type { CommunityPlugins, InstalledPlugin, CatalogPlugin } from '../plugins/community.svelte';
  import { supportsPluginApi, pluginPermissionDefault, pluginPermissionLabel, supportsPluginPlatform } from '../plugins/community.svelte';
  import { mobileApp } from '../lib/mobile';

  let { manager, project, projectName, official = false, bundled, settingsPages, trustedSettingsPages, hasTrustedSettings }: {
    manager: CommunityPlugins; project: string | null; projectName?: string; official?: boolean; bundled?: Snippet; settingsPages?: Snippet<[InstalledPlugin]>;
    trustedSettingsPages?: Snippet<[InstalledPlugin]>; hasTrustedSettings?: (id: string) => boolean;
  } = $props();
  const panelId = $props.id();
  let page = $state<'browse' | 'installed' | 'bundled'>('browse');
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
  const settingsPlugin = $derived(installedPlugins.find((plugin) => plugin.manifest.id === settingsId));
  const logs = $derived(manager.logs.filter((entry) => !!pluginsById.get(entry.plugin)?.official === official).slice().reverse());
  const results = $derived(catalog?.plugins.filter((item) => `${item.id} ${item.name} ${item.author} ${item.description}`.toLowerCase().includes(query.trim().toLowerCase())) ?? []);
  const visibleListings = $derived(results.filter((item, index) => !index || item.id !== results[index - 1].id));
  const selectedId = $derived(visibleListings.find((item) => item.id === selection)?.id ?? visibleListings[0]?.id);
  const versions = $derived(results.filter((item) => item.id === selectedId));
  const listing = $derived(versions.find((item) => item.sha256 === selectedVersion) ?? versions.find(supportsPluginApi) ?? versions[0]);

  onMount(() => {
    void initialize();
  });

  async function initialize() {
    await act(async () => {
      await manager.initialize();
      await manager.reload();
      repository = manager.repository;
    });
    if (!error && page === 'browse') await loadCatalog();
  }

  async function act(work: () => Promise<void>) {
    if (busy || refreshing) return;
    busy = true;
    error = status = '';
    try { await work(); }
    catch (problem) { error = problem instanceof Error ? problem.message : String(problem); }
    finally { busy = false; }
  }

  async function browse() {
    page = 'browse';
    if (!catalog) await loadCatalog();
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

  async function importFile(file?: File) {
    if (!file || !manager.enabled) return;
    await act(async () => {
      const plugin = await manager.installFile(file);
      page = 'installed';
      status = `${plugin.manifest.name} installed. ${project ? 'Enable it for this project when ready.' : 'Open a project to enable it.'}`;
      selection = plugin.manifest.id;
    });
    if (!error) await focusPlugin(selection);
  }

  function watchLocal() {
    const current = project;
    if (!current || !manager.enabled) return;
    return act(async () => {
      const path = await open({ title: 'Watch a local plugin package', filters: [{ name: 'Lode plugin', extensions: ['lode-plugin'] }] });
      if (typeof path !== 'string' || current !== project) return;
      if (!await confirm('Allow Lode to reload code from this file while this project is open? Sandboxed rebuilds with the same manifest keep this project’s grant. Trusted rebuilds require approval for each new checksum.',
        { title: 'Watch local plugin', kind: 'warning', okLabel: 'Watch file', cancelLabel: 'Cancel' }) || current !== project) return;
      const id = await manager.watchLocal(path, current);
      page = 'installed';
      if (id) selection = id;
      status = 'Watching the package. Rebuild it to reload.';
    });
  }

  async function install(item: CatalogPlugin) {
    await act(async () => {
      const plugin = await manager.installListing(item, official);
      status = `${plugin.manifest.name} installed. ${project ? 'Enable it for this project when ready.' : 'Open a project to enable it.'}`;
    });
    if (!error) await focusPlugin(item.id);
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
    return pendingGrants.get(grantKey(plugin, project)) ?? plugin.manifest.permissions.filter(pluginPermissionDefault);
  }

  async function selectPermission(plugin: InstalledPlugin, current: string, key: PluginPermissionV11, checked: boolean) {
    if (current !== project) return;
    const active = manager.granted(plugin, current);
    if (active && checked && key === 'app:trusted' && (!await confirm(
      `Trust ${plugin.manifest.name} to run code with Lode’s privileges in this window?`,
      { title: 'Trust this plugin release', kind: 'warning', okLabel: 'Trust release' },
    ) || current !== project)) return;
    if (!active && key === 'vault:background-write') return;
    const selected = selectedPermissions(plugin, current);
    const next = checked ? [...selected, key] : selected.filter((permission) => permission !== key);
    if (active) manager.grant(plugin, current, true, next);
    else pendingGrants.set(grantKey(plugin, current), next);
  }

  function toggle(plugin: InstalledPlugin, allowed: boolean) {
    const current = project;
    if (!current) return;
    return act(async () => {
      const requested = plugin.manifest.apiVersion >= 4 ? selectedPermissions(plugin, current) : plugin.manifest.permissions;
      if (allowed) {
        const access = [plugin.manifest.pasteTransform && 'Transform text you paste',
          plugin.manifest.events?.length && requested.includes('vault:read') && 'React to project and note activity automatically',
          ...requested.map((key) => key === 'network:request'
            ? `HTTPS access to ${plugin.manifest.networkOrigins?.join(', ') || 'no configured origins'}`
            : pluginPermissionLabel(key, plugin.manifest.apiVersion))].filter(Boolean);
        if (access.length && !await confirm(`Allow ${plugin.manifest.name} in “${projectName}”?\n\n${access.map((item) => `• ${item}`).join('\n')}`,
          { title: 'Enable plugin', kind: requested.includes('app:trusted') ? 'warning' : 'info', okLabel: 'Enable', cancelLabel: 'Cancel' })) return;
      }
      if (current === project) manager.grant(plugin, current, allowed, requested);
    });
  }

  function manage(plugin: InstalledPlugin, action: 'remove' | 'rollback') {
    return act(async () => {
      if (action === 'remove' && !await confirm(`Uninstall ${plugin.manifest.name} from this Lode profile?`,
        { title: 'Uninstall plugin', kind: 'warning', okLabel: 'Uninstall', cancelLabel: 'Cancel' })) return;
      await manager.manage(plugin.manifest.id, action);
      status = action === 'remove' ? 'Plugin uninstalled.' : 'Switched to the previous plugin version.';
    });
  }

  async function openSettings(plugin: InstalledPlugin) {
    draft = {};
    settingsId = plugin.manifest.id;
    error = status = '';
    await tick();
    settingsHeading?.focus();
  }

  async function closeSettings(id: string) {
    settingsId = null;
    error = status = '';
    await tick();
    document.getElementById(`${panelId}-settings-${id}`)?.focus();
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

{#snippet access(plugin: InstalledPlugin)}
  <div class="access">
    <strong>Project access</strong>
    <p class="muted">{manager.diagnostic(plugin, project)}</p>
    {#if plugin.manifest.pasteTransform || plugin.manifest.permissions.length}
      {@const activeProject = project}
      {@const selected = activeProject ? selectedPermissions(plugin, activeProject) : []}
      <ul>
        {#if plugin.manifest.pasteTransform}<li>Transforms text you paste</li>{/if}
        {#each plugin.manifest.permissions as key}
          <li>
            {#if plugin.manifest.apiVersion >= 4 && activeProject && supportsPluginApi(plugin.manifest) && supportsPluginPlatform(plugin) && !plugin.blocked}
              <label><input type="checkbox" checked={selected.includes(key)} disabled={busy || !enabled ||
                (key === 'vault:background-write' && !manager.granted(plugin, activeProject))}
                onchange={(event) => {
                  const checked = event.currentTarget.checked;
                  event.currentTarget.checked = selected.includes(key);
                  void selectPermission(plugin, activeProject, key, checked);
                }} />
                {pluginPermissionLabel(key, plugin.manifest.apiVersion)}
                {#if key === 'network:request'} ({plugin.manifest.networkOrigins?.join(', ') || 'no configured origins'}){/if}
              </label>
            {:else}
              {pluginPermissionLabel(key, plugin.manifest.apiVersion)}{key === 'vault:background-write' ? ' (off until granted separately)' : ''}
            {/if}
          </li>
        {/each}
      </ul>
    {:else}<p class="muted">No note or clipboard access requested.</p>{/if}
    {#if project && !mobileApp && plugin.manifest.permissions.includes('app:trusted')}
      {#key project}<PluginMountGrants id={plugin.manifest.id} {project} sha256={plugin.sha256} />{/key}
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
        disabled={!enabled || !project || plugin.blocked || !supportsPluginApi(plugin.manifest) || !supportsPluginPlatform(plugin) || busy || refreshing} onchange={(event) => {
        event.currentTarget.checked = active;
        void toggle(plugin, !active);
      }} />
      <span>{project ? active ? 'On for this project' : 'Off for this project' : 'Open a project to enable'}</span>
    </label>
    {#if plugin.manifest.settings?.length || hasTrustedSettings?.(plugin.manifest.id)}
      <button id={`${panelId}-settings-${plugin.manifest.id}`} class="secondary" disabled={busy || refreshing}
        aria-label={`Settings for ${plugin.manifest.name}`} onclick={() => openSettings(plugin)}>Settings</button>
    {/if}
    {#if plugin.previousVersion}<button class="secondary" disabled={busy || refreshing} onclick={() => manage(plugin, 'rollback')}>Switch to {plugin.previousVersion}</button>{/if}
    <button class="secondary" disabled={busy || refreshing} aria-label={`Uninstall ${plugin.manifest.name}`} onclick={() => manage(plugin, 'remove')}>Uninstall</button>
  </div>
{/snippet}

<div class="community-plugins">
  {#if !settingsPlugin}
    {#if !official}
      <div class="trust-panel">
        <div>
          <label for="community-opt-in">Turn on community plugins</label>
          <p class="muted" id="community-trust">Plugins run third-party code. Listings aren’t code audits, and source code may be private. Enable only plugins you trust.</p>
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
    <div class="plugin-toolbar">
      <div class="section-tabs plugin-views" role="group" aria-label="Plugin manager views">
        <button aria-pressed={page === 'browse'} disabled={busy} onclick={browse}>{official ? 'Browse official' : 'Browse community'}</button>
        <button aria-pressed={page === 'installed'} disabled={busy} onclick={() => page = 'installed'}>Installed <span>({installedPlugins.length})</span></button>
        {#if bundled}<button aria-pressed={page === 'bundled'} disabled={busy} onclick={() => page = 'bundled'}>Bundled</button>{/if}
      </div>
      {#if !official}
        <button class="secondary" disabled={!enabled || busy || refreshing} onclick={() => fileInput?.click()}><Upload size={15} aria-hidden="true" /> Install from file</button>
        <input type="file" hidden bind:this={fileInput} accept=".lode-plugin" onchange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void importFile(file);
        }} />
      {/if}
    </div>
    {#if page === 'installed'}
      <div class="plugin-toolbar">
        <label><input type="checkbox" checked={manager.autoUpdates} disabled={manager.settings?.safeMode || busy}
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
        })}>Check for plugin updates</button>
      </div>
    {/if}
  {/if}
  {#if error}<p class="notice warning" role="alert">{error}</p>{/if}
  {#if status || busy}<p class="notice muted" role="status">{busy ? 'Working…' : status}</p>{/if}

  {#if settingsPlugin}
    {@const fields = settingsPlugin.manifest.settings ?? []}
    <button class="secondary back-button" disabled={busy} onclick={() => closeSettings(settingsPlugin.manifest.id)}><ArrowLeft size={15} aria-hidden="true" /> Back to plugins</button>
    {#if fields.length}
    <form class="plugin-settings" onsubmit={saveSettings}>
      <fieldset class="palette-group" disabled={busy}>
        <legend tabindex="-1" bind:this={settingsHeading}>{settingsPlugin.manifest.name} settings</legend>
        <p class="muted">Applies to all projects using this plugin in this profile.</p>
        {#each fields as field (field.id)}
          {@const value = draft[field.id] ?? settingsPlugin.settings[field.id] ?? field.default}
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
      <h3 tabindex="-1" bind:this={settingsHeading}>{settingsPlugin.manifest.name} settings</h3>
    {/if}
    {@render trustedSettingsPages?.(settingsPlugin)}
  {:else if page === 'bundled' && bundled}
    {@render bundled()}
  {:else if page === 'installed'}
    {#if !official && !mobileApp}
      <div class="actions">
        {#if manager.watchedFile}
          <button class="secondary" onclick={() => manager.stopWatching()}>Stop watching local plugin</button>
          <span class="muted" title={manager.watchedFile}>{manager.watchedFile.split(/[/\\]/).at(-1)}</span>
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
    <div>
      {#each installedPlugins as plugin (plugin.manifest.id)}
        {@const { manifest } = plugin}
        <article class="installed-row">
          <header class="plugin-heading">
            <h3 id={`${panelId}-plugin-${manifest.id}`} tabindex="-1">{manifest.name}</h3>
            <p class="muted">v{manifest.version} · {manifest.author} · {official ? 'Official catalog' : plugin.repository ? 'Community catalog' : 'Local file'}</p>
          </header>
          {@render installedActions(plugin)}
          <p class="description">{manifest.description}</p>
          {@render access(plugin)}
          {@render settingsPages?.(plugin)}
        </article>
      {:else}
        {#if !busy}
          <div class="plugin-empty">
            <h3>No {official ? 'official downloads' : 'community plugins'} installed</h3>
            <p class="muted">{official ? 'Use Browse official to find downloads.' : 'Browse the catalog or install a local package.'}</p>
          </div>
        {/if}
      {/each}
    </div>
    {#if !official && enabled && !busy && !refreshing}
      <div class="drop-area" role="region" aria-label="Plugin package drop area" ondragover={(event) => event.preventDefault()}
        ondrop={(event) => { event.preventDefault(); void importFile(event.dataTransfer?.files[0]); }}><Upload size={15} aria-hidden="true" /> <span>Drop a <code>.lode-plugin</code> package here</span></div>
    {/if}
  {:else}
    <div class="actions">
      <button class="secondary" disabled={busy || refreshing || !sourceRepository} onclick={() => loadCatalog()}><RefreshCw size={14} aria-hidden="true" /> Refresh catalog</button>
      {#if official && sourceRepository}
        <button class="secondary" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${sourceRepository}`))}>Official plugin source <ExternalLink size={13} aria-hidden="true" /></button>
      {/if}
      {#if !official && manager.settings?.defaultRepository}
        <button class="secondary" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${manager.settings?.defaultRepository}#submit-a-plugin`))}>Submit a plugin <ExternalLink size={13} aria-hidden="true" /></button>
      {/if}
    </div>
    {#if refreshing}<p class="notice muted" role="status">Loading catalog…</p>{/if}
    {#if catalogError}<p class="notice warning" role="alert">{catalogError}</p>{/if}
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
    {#if catalog}
      {#if catalog.stale}<p class="notice muted">Showing the saved catalog for {catalogRepository}.</p>{/if}
      {#if !catalog.plugins.length}
        <div class="plugin-empty">
          <h3>{official ? 'No official releases in the catalog' : 'No community plugins in this catalog'}</h3>
          <p class="muted">{official
            ? 'The catalog lists published packages. Use Official plugin source to see projects such as Lode AI.'
            : 'Published listings will appear here. You can also install a package you already have.'}</p>
        </div>
      {:else}
        <div class="catalog-browser">
          <div class="catalog-sidebar">
            <label class="search-field">
              <Search size={16} aria-hidden="true" />
              <input aria-label={official ? 'Search official plugins' : 'Search community plugins'} type="search" placeholder="Search plugins…" bind:value={query} />
            </label>
            <div class="catalog-count" role="status">{visibleListings.length} {visibleListings.length === 1 ? 'plugin' : 'plugins'}{query.trim() ? ' found' : ''}</div>
            <ul class="catalog-results" aria-label={official ? 'Official catalog results' : 'Community catalog results'}>
              {#each visibleListings as item (item.id)}
                {@const installed = pluginsById.get(item.id)}
                <li><button aria-current={listing?.id === item.id ? 'true' : undefined} disabled={busy} onclick={() => { selection = item.id; selectedVersion = ''; }}>
                  <strong>{item.name}</strong>
                  <small>{item.author}{installed?.repository === item.repository && !!installed?.official === official ? ' · Installed' : ''}</small>
                </button></li>
              {/each}
            </ul>
          </div>
          {#if listing}
            {@const installed = pluginsById.get(listing.id)}
            {@const differentSource = !!installed && (installed.repository !== listing.repository || !!installed.official !== official)}
            {@const sameRelease = !differentSource && installed?.sha256 === listing.sha256 && !installed.blocked}
            {@const compatible = supportsPluginApi(listing)}
            <article class="catalog-detail" aria-labelledby={`${panelId}-plugin-${listing.id}`}>
              <header class="plugin-heading">
                <h3 id={`${panelId}-plugin-${listing.id}`} tabindex="-1">{listing.name}</h3>
                <p class="muted">{listing.author} · {sameRelease ? `v${listing.version} installed` : `v${listing.version} in catalog`}</p>
              </header>
              {#if installed && !differentSource}
                {@render installedActions(installed)}
                {#if !sameRelease}<p class="muted setting-description">Installed version: v{installed.manifest.version}</p>{/if}
              {/if}
              <div class="actions">
                {#if !sameRelease && !differentSource && compatible && enabled}
                  <button class="primary" disabled={busy || refreshing} onclick={() => install(listing)}>
                    <Download size={15} aria-hidden="true" /> {installed ? 'Install listed version' : 'Install'}
                  </button>
                {/if}
                <button class="secondary" disabled={busy || refreshing} onclick={() => act(() => openUrl(`https://github.com/${listing.repository}`))}>View on GitHub <ExternalLink size={13} aria-hidden="true" /></button>
              </div>
              {#if differentSource}
                <p class="muted setting-description">Uninstall the copy from {installed?.official ? 'Official' : 'Community'} plugins → Installed before switching sources.</p>
              {:else if !compatible && !sameRelease}
                <p class="muted setting-description">This version is incompatible with this release of Lode.</p>
              {:else if !official && !enabled && !sameRelease && !manager.settings?.safeMode}
                <p class="muted setting-description">Turn on community plugins to install.</p>
              {/if}
              <p class="description">{listing.description}</p>
              {#if installed && !differentSource}{@render access(installed)}{/if}
              {#if versions.length > 1}
                <label>Release <select value={listing.sha256} disabled={busy} onchange={(event) => selectedVersion = event.currentTarget.value}>
                  {#each versions as release (release.sha256)}
                    <option value={release.sha256}>v{release.version}{supportsPluginApi(release) ? '' : ' (requires another app version)'}</option>
                  {/each}
                </select></label>
              {/if}
              {#if listing.image}<PluginCover item={listing} catalog={catalogRepository} />{/if}
            </article>
          {:else}
            <div class="plugin-empty catalog-detail">
              <h3>No matching plugins</h3>
              <p class="muted">Try another name, author, or keyword.</p>
            </div>
          {/if}
        </div>
      {/if}
    {/if}
  {/if}
</div>

<style>
  .plugin-logs { margin-block: 12px; }
  .plugin-logs > ul { max-height: 260px; overflow: auto; padding-inline-start: 22px; }
  .plugin-logs p { margin-block: 3px 10px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .community-plugins { display: grid; gap: 12px; }
  p, h3 { margin: 0; }
  .actions, .plugin-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .plugin-toolbar { justify-content: space-between; border-bottom: 1px solid var(--line); }
  .plugin-toolbar > .secondary { margin-block: 4px; }
  .plugin-views button { min-height: 36px; padding-inline: 8px; border: 0; border-radius: 0; }
  .plugin-views button[aria-pressed='true'] { color: var(--accent); box-shadow: inset 0 -2px var(--accent); }
  .plugin-views button span { color: var(--muted); font-size: .74rem; }
  .trust-panel { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; padding: 12px 0; border-block: 1px solid var(--line); }
  .trust-panel > div { flex: 1 1 135px; min-width: 0; overflow-wrap: anywhere; }
  .trust-panel label { font-weight: 650; cursor: pointer; }
  .trust-panel p, .plugin-heading p { margin-top: 3px; font-size: .84rem; line-height: 1.45; }
  .plugin-heading h3:focus, .plugin-settings legend:focus { outline: none; }
  .plugin-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .project-switch { display: inline-flex; align-items: center; gap: 7px; color: var(--muted); font-size: .83rem; }
  .project-switch input:disabled { cursor: default; }
  .notice { padding: 8px 12px; border-inline-start: 2px solid var(--line); background: var(--sidebar); font-size: .86rem; overflow-wrap: anywhere; }
  .warning { color: var(--warning); }
  .notice.warning { border-color: var(--warning); }
  .back-button { justify-self: start; }
  .plugin-empty { display: grid; align-content: start; gap: 4px; padding-block: 12px; }
  .drop-area { display: flex; justify-content: center; align-items: center; gap: 8px; padding: 12px; text-align: center; color: var(--muted); border: 1px dashed var(--line); border-radius: var(--lode-panel-radius); }
  .installed-row, .catalog-detail { display: grid; align-content: start; gap: 12px; min-width: 0; padding: 12px; overflow-wrap: anywhere; }
  .installed-row { padding-inline: 0; }
  .installed-row + .installed-row { border-top: 1px solid var(--line); }
  .description { line-height: 1.55; white-space: pre-wrap; }
  .access { display: grid; gap: 4px; padding-inline-start: 8px; border-inline-start: 2px solid var(--line); font-size: .86rem; }
  .access ul { margin: 0; padding-inline-start: 1.4rem; }
  .plugin-settings .setting-field { padding-block: 7px; }
  .setting-field small { display: block; }
  .setting-field :is(select, input[type='text']), .catalog-form input { min-width: 0; max-width: 100%; padding: 7px 9px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); }
  .catalog-source { border-block: 1px solid var(--line); }
  .catalog-source summary { padding: 8px 4px; cursor: pointer; font-weight: 600; }
  .catalog-source summary span { margin-inline-start: 8px; font-size: .82rem; font-weight: 400; overflow-wrap: anywhere; }
  .catalog-form { display: grid; gap: 8px; padding: 0 4px 12px; }
  .catalog-form label, .catalog-form p { font-size: .86rem; }
  .catalog-form input { flex: 1 1 12rem; }
  .catalog-browser { display: grid; grid-template-columns: minmax(155px, 32%) minmax(0, 1fr); border: 1px solid var(--line); border-radius: var(--lode-panel-radius); }
  .catalog-sidebar { min-width: 0; padding: 8px; border-inline-end: 1px solid var(--line); background: var(--sidebar); }
  .search-field { display: flex; align-items: center; gap: 7px; padding: 0 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); color: var(--muted); }
  .search-field:focus-within { border-color: var(--accent); }
  .search-field :global(svg) { flex: none; }
  .search-field input { min-width: 0; width: 100%; min-height: 33px; padding: 0; border: none; outline: none; background: transparent; color: var(--text); }
  .catalog-count { padding: 8px 4px 4px; color: var(--muted); font-size: .78rem; }
  .catalog-results { display: grid; gap: 2px; max-height: min(39dvh, 380px); list-style: none; margin: 0; padding: 2px; overflow: auto; }
  .catalog-results button { display: grid; align-content: center; gap: 2px; width: 100%; padding: 4px 8px; min-height: 44px; border-inline-start: 2px solid transparent; border-radius: var(--lode-control-radius); text-align: start; color: var(--muted); }
  .catalog-results button:hover { background: var(--highlight); }
  .catalog-results button[aria-current='true'] { background: var(--highlight); border-inline-start-color: var(--accent); }
  .catalog-results button :is(strong, small) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .catalog-results strong { color: var(--text); font-size: .86rem; }
  .catalog-detail h3 { font-size: 1.22rem; }
  @media (max-width: 545px) {
    .catalog-browser { grid-template-columns: minmax(0, 1fr); }
    .catalog-sidebar { border-inline-end: none; border-bottom: 1px solid var(--line); }
    .catalog-results { max-height: 155px; }
  }
</style>

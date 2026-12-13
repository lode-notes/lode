<script lang="ts">
  import { onMount } from 'svelte';
  import { confirm } from '@tauri-apps/plugin-dialog';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import Check from '@lucide/svelte/icons/check';
  import Compass from '@lucide/svelte/icons/compass';
  import Download from '@lucide/svelte/icons/download';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Package from '@lucide/svelte/icons/package';
  import Puzzle from '@lucide/svelte/icons/puzzle';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Search from '@lucide/svelte/icons/search';
  import Shield from '@lucide/svelte/icons/shield';
  import Upload from '@lucide/svelte/icons/upload';
  import type { PluginSettingValue } from '@lode/plugin-sdk';
  import PluginCover from './PluginCover.svelte';
  import type { CommunityPlugins, InstalledPlugin, CatalogPlugin } from '../plugins/community.svelte';
  import { permissionLabels } from '../plugins/community.svelte';

  let { manager, project, projectName, official = false }: {
    manager: CommunityPlugins; project: string | null; projectName?: string; official?: boolean;
  } = $props();
  let page = $state<'installed' | 'browse'>();
  let fileInput = $state<HTMLInputElement>();
  let repository = $state('');
  let query = $state('');
  let selection = $state('');
  let busy = $state(false);
  let error = $state('');
  let status = $state('');
  let settingsId = $state<string | null>(null);
  let draft = $state<Record<string, PluginSettingValue>>({});
  const shownPage = $derived(page ?? (official ? 'installed' : 'browse'));
  const enabled = $derived(manager.enabledFor(official));
  const catalog = $derived(official ? manager.officialCatalog : manager.catalog);
  const catalogRepository = $derived(official ? manager.officialRepository : manager.catalogRepository);
  const installedPlugins = $derived(manager.plugins.filter((plugin) => !!plugin.official === official));
  const settingsPlugin = $derived(installedPlugins.find((plugin) => plugin.manifest.id === settingsId));
  const results = $derived(catalog?.plugins.filter((item) => `${item.id} ${item.name} ${item.author} ${item.description}`.toLowerCase().includes(query.trim().toLowerCase())) ?? []);
  const listing = $derived(results.find((item) => item.id === selection) ?? results[0]);

  onMount(() => {
    void act(async () => {
      await manager.initialize();
      await manager.reload();
      repository = manager.repository;
      if (shownPage === 'browse' && !catalog && repository) await loadCatalog();
    });
  });

  async function act(work: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = status = '';
    try { await work(); }
    catch (problem) { error = problem instanceof Error ? problem.message : String(problem); }
    finally { busy = false; }
  }

  async function browse() {
    page = 'browse';
    if (!catalog && (official ? manager.officialRepository : repository)) await act(loadCatalog);
  }

  async function loadCatalog() {
    if (official) {
      await manager.browseOfficial();
    } else {
      await manager.browse(repository || manager.repository);
      repository = manager.repository;
    }
    status = catalog?.stale ? 'Using the last saved catalog. GitHub could not be refreshed.' : 'Plugin catalog refreshed.';
  }

  function importFile(file?: File) {
    if (!file || !manager.enabled) return;
    return act(async () => {
      const plugin = await manager.installFile(file);
      page = 'installed';
      status = `${plugin.manifest.name} ${plugin.manifest.version} is installed. Review its access below before enabling it.`;
    });
  }

  function install(item: CatalogPlugin) {
    return act(async () => {
      const plugin = await manager.installListing(item, official);
      status = `${plugin.manifest.name} ${plugin.manifest.version} installed. ${project ? 'Use the switch to enable it for this project.' : 'Open a project to enable it.'}`;
    });
  }

  function toggle(plugin: InstalledPlugin, allowed: boolean) {
    const current = project;
    if (!current) return;
    return act(async () => {
      if (allowed) {
        const access = [plugin.manifest.pasteTransform && 'Transform text you paste', ...plugin.manifest.permissions.map((key) => permissionLabels[key])].filter(Boolean);
        if (access.length && !await confirm(`Allow ${plugin.manifest.name} in “${projectName}”?\n\n${access.map((item) => `• ${item}`).join('\n')}`,
          { title: 'Enable plugin', kind: 'info', okLabel: 'Enable', cancelLabel: 'Cancel' })) return;
      }
      if (current === project) manager.grant(plugin, current, allowed);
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

  function openSettings(plugin: InstalledPlugin) {
    draft = Object.fromEntries((plugin.manifest.settings ?? []).map((field) => [field.id, plugin.settings[field.id] ?? field.default]));
    settingsId = plugin.manifest.id;
    error = status = '';
  }

  function saveSettings(event: SubmitEvent) {
    event.preventDefault();
    const plugin = settingsPlugin;
    if (!plugin) return;
    void act(async () => {
      await manager.savePluginSettings(plugin, { ...draft });
      status = 'Plugin settings saved.';
    });
  }
</script>

{#snippet installedActions(plugin: InstalledPlugin)}
  <div class="actions">
    {#if plugin.manifest.settings?.length}
      <button class="secondary" disabled={busy} aria-label={`Settings for ${plugin.manifest.name}`} onclick={() => openSettings(plugin)}>Settings</button>
    {/if}
    {#if plugin.previousVersion}<button class="secondary" disabled={busy} onclick={() => manage(plugin, 'rollback')}>Switch to {plugin.previousVersion}</button>{/if}
    <button class="secondary" disabled={busy} onclick={() => manage(plugin, 'remove')}>Remove</button>
  </div>
{/snippet}

{#snippet access(plugin: InstalledPlugin)}
  <div class="access">
    <div class="access-title"><Shield size={15} aria-hidden="true" /><strong>Project access</strong></div>
    {#if plugin.manifest.pasteTransform || plugin.manifest.permissions.length}
      <ul>{#if plugin.manifest.pasteTransform}<li>Transforms text you paste</li>{/if}{#each plugin.manifest.permissions as key}<li>{permissionLabels[key]}</li>{/each}</ul>
    {:else}<p class="muted">No note or clipboard access requested.</p>{/if}
  </div>
  {#if plugin.blocked}<p class="notice warning" role="status">This version was blocked by its catalog.</p>{/if}
{/snippet}

{#snippet projectSwitch(plugin: InstalledPlugin)}
  {@const active = manager.active(plugin, project)}
  <label class="project-switch">
    <span>Enable for this project</span>
    <input type="checkbox" role="switch" class="settings-switch" checked={active} aria-label={`Enable ${plugin.manifest.name} for this project`}
      disabled={!enabled || !project || plugin.blocked || busy} onchange={(event) => {
        event.currentTarget.checked = active;
        void toggle(plugin, !active);
      }} />
  </label>
{/snippet}

<div class="community-plugins">
  {#if !settingsPlugin}
    {#if !official}
      <div class="trust-panel">
        <span class="settings-feature-icon"><Shield size={19} aria-hidden="true" /></span>
        <div>
          <label for="community-opt-in">Turn on community plugins</label>
          <p class="muted" id="community-trust">Plugins run third-party code. Listings aren’t code audits, and source code may be private. Enable only plugins you trust.</p>
          {#if manager.settings?.safeMode}<p class="warning">Safe mode is on. Restart without <code>--safe-mode</code> to use community plugins.</p>{/if}
        </div>
        <input id="community-opt-in" type="checkbox" class="settings-switch" role="switch" aria-describedby="community-trust"
          checked={manager.enabled} disabled={!manager.settings || manager.settings.safeMode || busy}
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
        <button aria-pressed={shownPage === 'installed'} disabled={busy} onclick={() => page = 'installed'}><Package size={15} aria-hidden="true" /> Installed <span>{installedPlugins.length}</span></button>
        <button aria-pressed={shownPage === 'browse'} disabled={busy} onclick={browse}><Compass size={15} aria-hidden="true" /> {official ? 'Browse official' : 'Browse community'}</button>
      </div>
      {#if !official}
        <button class="secondary" disabled={!enabled || busy} onclick={() => fileInput?.click()}><Upload size={15} aria-hidden="true" /> Install from file</button>
        <input type="file" hidden bind:this={fileInput} accept=".lode-plugin" onchange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void importFile(file);
        }} />
      {/if}
    </div>
  {/if}
  {#if error}<p class="notice warning" role="alert">{error}</p>{/if}
  {#if status || busy}<p class="notice muted" role="status">{busy ? 'Working…' : status}</p>{/if}
  {#if !settingsPlugin && enabled && !project && installedPlugins.length}<p class="notice muted">Open a project to enable plugins.</p>{/if}

  {#if settingsPlugin}
    {@const fields = settingsPlugin.manifest.settings ?? []}
    <button class="secondary back-button" disabled={busy} onclick={() => { settingsId = null; error = status = ''; }}><ArrowLeft size={15} aria-hidden="true" /> Back to plugins</button>
    <form class="plugin-settings" onsubmit={saveSettings}>
      <fieldset class="palette-group" disabled={busy}>
        <legend>{settingsPlugin.manifest.name} settings</legend>
        <p class="muted">Applies to all projects using this plugin in this profile.</p>
        {#each fields as field (field.id)}
          <label class="setting-field settings-row">
            <span>{field.label}{#if field.description}<small class="muted">{field.description}</small>{/if}</span>
            {#if field.type === 'toggle'}
              <input type="checkbox" class="settings-switch" role="switch" checked={draft[field.id] === true} onchange={(event) => { draft[field.id] = event.currentTarget.checked; }} />
            {:else if field.type === 'select'}
              <select value={draft[field.id]} onchange={(event) => { draft[field.id] = event.currentTarget.value; }}>
                {#each field.options as option (option)}<option value={option}>{option}</option>{/each}
              </select>
            {:else}
              <input type="text" maxlength="256" value={draft[field.id]} oninput={(event) => { draft[field.id] = event.currentTarget.value; }} />
            {/if}
          </label>
        {/each}
        <div class="actions">
          <button class="primary" type="submit">Save settings</button>
          <button class="secondary" type="button" onclick={() => { draft = Object.fromEntries(fields.map((field) => [field.id, field.default])); error = status = ''; }}>Reset to defaults</button>
        </div>
      </fieldset>
    </form>
  {:else if shownPage === 'installed'}
    <div class="installed-list">
      {#each installedPlugins as plugin (plugin.manifest.id)}
        {@const { manifest } = plugin}
        <article class="installed-row">
          <div class="plugin-heading">
            <span class="settings-feature-icon"><Puzzle size={19} aria-hidden="true" /></span>
            <div><h3>{manifest.name}</h3><p class="muted">v{manifest.version} · {manifest.author} · {official ? 'Official catalog' : plugin.repository ? 'Community catalog' : 'Unlisted file'}</p></div>
            {@render projectSwitch(plugin)}
          </div>
          <p class="description">{manifest.description}</p>
          {@render access(plugin)}
          {@render installedActions(plugin)}
        </article>
      {:else}
        {#if !busy}
          <div class="plugin-empty">
            <span class="settings-feature-icon"><Package size={20} aria-hidden="true" /></span>
            <h3>No {official ? 'official downloads' : 'community plugins'} installed</h3>
            <p class="muted">{official ? 'Browse plugins published by Lode.' : 'Browse the catalog or install a local package.'}</p>
            <button class="secondary" onclick={browse}><Compass size={15} aria-hidden="true" /> Browse plugins</button>
          </div>
        {/if}
      {/each}
    </div>
    {#if !official && enabled}
      <div class="drop-area" role="region" aria-label="Plugin package drop area" ondragover={(event) => event.preventDefault()}
        ondrop={(event) => { event.preventDefault(); void importFile(event.dataTransfer?.files[0]); }}><Upload size={15} aria-hidden="true" /> <span>Drop a <code>.lode-plugin</code> package here</span></div>
    {/if}
  {:else}
    <div class="actions">
      <button class="secondary" disabled={busy || !(official ? manager.officialRepository : repository.trim())} onclick={() => act(loadCatalog)}><RefreshCw size={14} aria-hidden="true" /> Refresh catalog</button>
      {#if !official && manager.settings?.defaultRepository}
        <button class="secondary" disabled={busy} onclick={() => act(() => openUrl(`https://github.com/${manager.settings?.defaultRepository}#submit-a-plugin`))}>Submit a plugin <ExternalLink size={13} aria-hidden="true" /></button>
      {/if}
    </div>
    {#if !official}
      <details class="catalog-source" open={!catalog && !busy && !error}>
        <summary>Catalog source{#if catalogRepository}<span class="muted">{catalogRepository}</span>{/if}</summary>
        <form class="catalog-form" onsubmit={(event) => { event.preventDefault(); void act(loadCatalog); }}>
          <label for="community-repository">Catalog repository</label>
          <div class="actions">
            <input id="community-repository" placeholder="owner/repository" maxlength="140" bind:value={repository} required />
            <button class="secondary" type="submit" disabled={busy || !repository.trim()}>Load source</button>
          </div>
          <p class="muted">Use the catalog’s public GitHub repository.</p>
          {#if catalog}<button class="secondary back-button" type="button" disabled={busy} onclick={() => act(() => openUrl(`https://github.com/${catalogRepository}/issues`))}>Report a catalog listing <ExternalLink size={13} aria-hidden="true" /></button>{/if}
        </form>
      </details>
    {/if}
    {#if catalog}
      {#if catalog.stale}<p class="notice muted">Showing the saved catalog for {catalogRepository}.</p>{/if}
      <div class="catalog-browser">
        <div class="catalog-sidebar">
          <label class="search-field">
            <Search size={16} aria-hidden="true" />
            <input aria-label={official ? 'Search official plugins' : 'Search community plugins'} type="search" placeholder="Search plugins…" bind:value={query} />
          </label>
          <div class="catalog-count" role="status">{results.length} {results.length === 1 ? 'plugin' : 'plugins'}{query.trim() ? ' found' : ''}</div>
          <ul class="catalog-results" aria-label={official ? 'Official catalog results' : 'Community catalog results'}>
            {#each results as item (item.id)}
              <li><button aria-current={listing?.id === item.id ? 'true' : undefined} onclick={() => selection = item.id}>
                <Puzzle size={16} aria-hidden="true" /><span><strong>{item.name}</strong><small>{item.author}</small></span>
              </button></li>
            {/each}
          </ul>
        </div>
        {#if listing}
          {@const installed = manager.plugins.find((plugin) => plugin.manifest.id === listing.id)}
          {@const differentSource = !!installed && (installed.repository !== listing.repository || !!installed.official !== official)}
          {@const sameRelease = !differentSource && installed?.sha256 === listing.sha256 && !installed.blocked}
          <article class="catalog-detail" aria-labelledby="catalog-plugin-title">
            <div class="plugin-heading">
              <span class="settings-feature-icon"><Puzzle size={22} aria-hidden="true" /></span>
              <div><h3 id="catalog-plugin-title">{listing.name}</h3><p class="muted">By {listing.author} · v{listing.version}</p></div>
              {#if sameRelease}<span class="settings-badge"><Check size={13} aria-hidden="true" /> Installed</span>{/if}
            </div>
            <div class="actions">
              {#if installed && !differentSource}
                {@render projectSwitch(installed)}
              {/if}
              {#if !sameRelease}
                <button class="primary" disabled={!enabled || busy || listing.apiVersion !== 1 || differentSource} onclick={() => install(listing)}>
                  <Download size={15} aria-hidden="true" /> {listing.apiVersion !== 1 ? 'Incompatible' : differentSource ? 'Different source installed' : installed ? 'Install listed version' : 'Install'}
                </button>
              {/if}
              <button class="secondary" disabled={busy} onclick={() => act(() => openUrl(`https://github.com/${listing.repository}`))}>View on GitHub <ExternalLink size={13} aria-hidden="true" /></button>
            </div>
            {#if differentSource}
              <p class="muted setting-description">Remove the copy from {installed?.official ? 'Official' : 'Community'} plugins → Installed before switching sources.</p>
            {:else if !official && !enabled && !sameRelease}
              <p class="muted setting-description">Turn on community plugins to install.</p>
            {/if}
            <p class="description">{listing.description}</p>
            {#if listing.image}<PluginCover item={listing} catalog={catalogRepository} />{/if}
            {#if installed && !differentSource}
              {@render access(installed)}
              {@render installedActions(installed)}
            {/if}
          </article>
        {:else}
          <div class="plugin-empty catalog-detail">
            <span class="settings-feature-icon"><Search size={20} aria-hidden="true" /></span>
            <h3>{query.trim() ? 'No matching plugins' : official ? 'No official downloads yet' : 'No community listings yet'}</h3>
            {#if query.trim()}<p class="muted">Try another name, author, or keyword.</p>{/if}
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .community-plugins, .installed-list { display: grid; gap: 12px; }
  .installed-list:empty { display: none; }
  p, h3 { margin: 0; }
  .actions, .plugin-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .plugin-toolbar { justify-content: space-between; }
  .plugin-views { padding: 3px; border: 1px solid var(--line); border-radius: var(--lode-panel-radius); background: var(--field); }
  .plugin-views button { padding-inline: 9px; text-align: center; }
  .plugin-views button[aria-pressed='true'] { border-color: var(--line); color: var(--text); background: var(--surface); }
  .plugin-views button span { color: var(--muted); font-size: .74rem; }
  .trust-panel, .plugin-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
  .trust-panel, .installed-row, .catalog-source, .catalog-browser, .plugin-empty {
    border: 1px solid var(--line); border-radius: var(--lode-panel-radius); background: var(--settings-card);
  }
  .trust-panel { padding: 12px; }
  .trust-panel > div, .plugin-heading > div { flex: 1 1 135px; min-width: 0; overflow-wrap: anywhere; }
  .trust-panel label { font-weight: 650; cursor: pointer; }
  .trust-panel p, .plugin-heading p { margin-top: 3px; font-size: .84rem; line-height: 1.45; }
  .project-switch { display: inline-flex; align-items: center; gap: 7px; color: var(--muted); font-size: .83rem; }
  .notice { padding: 8px 11px; border-inline-start: 2px solid var(--line); background: var(--settings-card); font-size: .86rem; overflow-wrap: anywhere; }
  .warning { color: var(--warning); }
  .notice.warning { border-color: var(--warning); }
  .back-button { justify-self: start; }
  .plugin-empty { display: grid; justify-items: center; align-content: center; gap: 8px; padding: 27px 14px; text-align: center; }
  .plugin-empty button { margin-top: 4px; }
  .drop-area { display: flex; justify-content: center; align-items: center; gap: 8px; padding: 12px; text-align: center; color: var(--muted); border: 1px dashed var(--line); border-radius: var(--lode-panel-radius); }
  .installed-row, .catalog-detail { display: grid; align-content: start; gap: 12px; min-width: 0; padding: 15px; overflow-wrap: anywhere; }
  .description { line-height: 1.55; white-space: pre-wrap; }
  .access { display: grid; gap: 4px; padding: 9px 10px; background: var(--field); border-radius: var(--lode-control-radius); font-size: .86rem; }
  .access ul { margin: 0; padding-inline-start: 1.4rem; }
  .access-title { display: flex; align-items: center; gap: 6px; }
  .access-title :global(svg) { color: var(--accent); }
  .plugin-settings .setting-field { padding-block: 7px; }
  .setting-field small { display: block; }
  .setting-field :is(select, input[type='text']), .catalog-form input { min-width: 0; max-width: 100%; padding: 7px 9px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); }
  .catalog-source summary { padding: 10px 12px; cursor: pointer; font-weight: 600; }
  .catalog-source summary span { margin-inline-start: 8px; font-size: .82rem; font-weight: 400; overflow-wrap: anywhere; }
  .catalog-form { display: grid; gap: 7px; padding: 0 12px 12px; }
  .catalog-form label, .catalog-form p { font-size: .86rem; }
  .catalog-form input { flex: 1 1 12rem; }
  .catalog-browser { display: grid; grid-template-columns: minmax(155px, 32%) minmax(0, 1fr); }
  .catalog-sidebar { min-width: 0; padding: 9px; border-inline-end: 1px solid var(--line); }
  .search-field { display: flex; align-items: center; gap: 7px; padding: 0 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); background: var(--field); color: var(--muted); }
  .search-field:focus-within { border-color: var(--accent); }
  .search-field :global(svg) { flex: none; }
  .search-field input { min-width: 0; width: 100%; min-height: 33px; padding: 0; border: none; outline: none; background: transparent; color: var(--text); }
  .catalog-count { padding: 8px 4px 4px; color: var(--muted); font-size: .78rem; }
  .catalog-results { display: grid; gap: 2px; max-height: min(39dvh, 380px); list-style: none; margin: 0; padding: 2px; overflow: auto; }
  .catalog-results button { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px; min-height: 42px; border-radius: var(--lode-control-radius); text-align: start; color: var(--muted); }
  .catalog-results button :global(svg) { flex: none; }
  .catalog-results button:hover { background: var(--highlight); }
  .catalog-results button[aria-current='true'] { background: var(--settings-tint); color: var(--accent); }
  .catalog-results button span { min-width: 0; }
  .catalog-results button :is(strong, small) { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .catalog-results strong { color: var(--text); font-size: .86rem; }
  .catalog-detail { background: var(--surface); border-radius: inherit; border: none; }
  .catalog-detail h3 { font-size: 1.22rem; }
  @media (max-width: 545px) {
    .catalog-browser { grid-template-columns: minmax(0, 1fr); }
    .catalog-sidebar { border-inline-end: none; border-bottom: 1px solid var(--line); }
    .catalog-results { max-height: 155px; }
  }
</style>

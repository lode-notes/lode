<script lang="ts">
  import { onMount } from 'svelte';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { browseStyleCatalog, compareStyleVersions, downloadStyle } from '../lib/style-library';
  import type { CatalogEntry, CatalogView, ThemeTier } from '../lib/style-library';
  import type { StyleManager } from '../lib/style-manager.svelte';
  import SettingsBackButton from './SettingsBackButton.svelte';
  import { t } from '../lib/i18n.svelte';

  let { manager, onback }: { manager: StyleManager; onback: () => void } = $props();
  const repoKey = 'lode.theme-catalog';
  function savedRepo() {
    try { return localStorage.getItem(repoKey) ?? ''; } catch { return ''; }
  }
  const initialSource = savedRepo();
  let source = $state(initialSource);
  let sourceInput = $state(initialSource);
  let searchInput: HTMLInputElement;
  let catalog = $state.raw<CatalogView>();
  let search = $state('');
  let tier = $state<ThemeTier>('sanitized');
  let refreshing = $state(false);
  let error = $state('');
  const matches = $derived((catalog?.themes ?? [])
    .filter((entry) => entry.tier === tier && `${entry.name} ${entry.author} ${entry.description}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name)));

  onMount(() => {
    searchInput.focus();
    void refresh(source);
  });

  async function refresh(repository: string) {
    if (refreshing || manager.busy) return;
    refreshing = true;
    error = '';
    if (repository !== source) catalog = undefined;
    try {
      catalog = await browseStyleCatalog(repository);
      source = repository ? catalog.repository : '';
      sourceInput = source;
      if (!catalog.themes.some((entry) => entry.tier === tier) && catalog.themes.length) tier = catalog.themes[0].tier;
      try {
        if (source) localStorage.setItem(repoKey, source);
        else localStorage.removeItem(repoKey);
      } catch { /* The catalog remains available in this session. */ }
    } catch (problem) {
      error = problem instanceof Error ? problem.message : String(problem);
    } finally {
      refreshing = false;
    }
  }

  function listingAction(repository: string, entry: CatalogEntry) {
    const installed = manager.library.installed.find(({ current }) => current.theme.id === entry.id)?.current;
    if (!installed) return { label: t('Download theme'), disabled: false };
    const origin = installed.origin;
    if (origin?.repository !== repository || origin.source !== entry.repository) {
      return { label: t('Installed from another source'), disabled: true };
    }
    const version = compareStyleVersions(entry.version, installed.theme.version);
    if (version > 0) return { label: t('Update to {version}', { version: entry.version }), disabled: false };
    if (version === 0 && (origin.sha256 !== entry.sha256 || (origin.tier ?? 'advanced') !== entry.tier)) {
      return { label: t('Reinstall {version}', { version: entry.version }), disabled: false };
    }
  return { label: t('Installed'), disabled: true };
  }

  async function install(repository: string, entry: CatalogEntry) {
    const release = await downloadStyle(repository, entry);
    if (release) await manager.install(release);
  }
</script>

<section class="theme-store" aria-label={t('Community themes')}>
  <SettingsBackButton label={t('Back to themes')} onclick={onback} />
  <div class="store-heading">
    <h3>{t('Community themes')}</h3>
    <button class="secondary" disabled={refreshing || manager.busy} onclick={() => refresh(source)}>{t('Refresh catalog')}</button>
  </div>
  <div class="store-controls">
    <label>{t('Search themes')}<input type="search" bind:this={searchInput} bind:value={search} /></label>
    <div class="store-filters" role="group" aria-label={t('Theme permissions')}>
      <button class="secondary" aria-pressed={tier === 'sanitized'} onclick={() => tier = 'sanitized'}>{t('Sanitized')}</button>
      <button class="secondary" aria-pressed={tier === 'advanced'} onclick={() => tier = 'advanced'}>{t('Advanced')}</button>
    </div>
  </div>
  <p class="muted">{tier === 'sanitized' ? t('Palette themes change Lode’s colors.') : t('Advanced themes can restyle the entire interface. Each release asks for your permission.')}</p>
  {#if refreshing}<p class="muted" role="status">{t('Loading theme catalog…')}</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if catalog}
    {#if catalog.stale}<p class="muted" role="status">{t('Showing the saved catalog for {repository}.', { repository: catalog.repository })}</p>{/if}
    <p class="muted" role="status">{t('{count} {themes}', { count: matches.length, themes: matches.length === 1 ? t('theme') : t('themes') })}</p>
    {#if matches.length}
      <ul class="store-results" role="list" aria-label={tier === 'advanced' ? t('Advanced themes') : t('Sanitized themes')}>
        {#each matches as entry (entry.id)}
          {@const repository = catalog.repository}
          {@const action = listingAction(repository, entry)}
          <li class="store-card">
            <div>
              <h4>{entry.name}</h4>
              <p class="muted">{entry.author} {t("· v")}{entry.version}</p>
            </div>
            <p>{entry.description}</p>
            <button class="secondary" disabled={!manager.ready || manager.safe || manager.busy || refreshing || action.disabled}
              onclick={() => manager.action(() => install(repository, entry))}>{action.label}</button>
          </li>
        {/each}
      </ul>
    {:else}<p class="muted">{search.trim() ? t('No themes match your search.') : t('No themes in this section yet.')}</p>{/if}
  {/if}
  <details>
    <summary>{t('Catalog source')}</summary>
    <form class="source-form" onsubmit={(event) => { event.preventDefault(); void refresh(sourceInput.trim()); }}>
      <label>{t('GitHub repository')}<input bind:value={sourceInput} maxlength="140" placeholder={catalog?.repository ?? 'owner/repository'} /></label>
      <div class="store-filters">
        <button class="secondary" disabled={refreshing || manager.busy}>{t('Open catalog')}</button>
        <button class="secondary" type="button" disabled={refreshing || manager.busy} onclick={() => refresh('')}>{t('Use default catalog')}</button>
      </div>
    </form>
  </details>
  <button class="secondary" onclick={() => manager.action(() => openUrl('https://github.com/lode-notes/community-themes'))}>{t('Submit a theme on GitHub')}</button>
</section>

<style>
  .theme-store, .store-card, .source-form { display: grid; gap: .65rem; }
  .theme-store > button, .store-card button { justify-self: start; }
  .theme-store :is(h3, h4, p) { margin: 0; overflow-wrap: anywhere; }
  .store-heading, .store-controls, .store-filters { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
  .store-heading { justify-content: space-between; }
  .store-controls { align-items: end; }
  .store-controls label { flex: 1 1 180px; }
  .theme-store label { display: grid; gap: .25rem; }
  .store-filters button[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
  .store-results { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: .65rem; list-style: none; margin: 0; padding: 0; }
  .store-card { grid-template-rows: auto 1fr auto; min-width: 0; padding: .75rem; border: 1px solid var(--line); border-radius: var(--lode-panel-radius); }
  .theme-store details { border-top: 1px solid var(--line); padding-top: .55rem; }
  .theme-store summary { cursor: pointer; }
  .source-form { margin-block-start: .6rem; }
</style>

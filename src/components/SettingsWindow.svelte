<script module lang="ts">
  import { t } from '../lib/i18n.svelte';

  const pages = {
    settings: { title: () => t('General'), guide: '/settings/general/' },
    'editor-settings': { title: () => t('Editor'), guide: '/settings/general/#editor-and-menus' },
    appearance: { title: () => t('Appearance'), guide: '/settings/appearance-and-layout/' },
    layout: { title: () => t('Layout'), guide: '/settings/appearance-and-layout/#arrange-the-editor-and-sidebars' },
    keyboard: { title: () => t('Keyboard shortcuts'), guide: '/settings/keyboard-shortcuts/' },
    'project-files': { title: () => t('Project files'), guide: '/settings/general/#links-and-project-files' },
    advanced: { title: () => t('Backups'), guide: '/notes/file-recovery/' },
    'lode-sync': { title: () => t('Lode Sync'), guide: '/settings/sync/' },
    plugins: { title: () => t('Official plugins'), guide: '/settings/plugins/' },
    'community-plugins': { title: () => t('Community plugins'), guide: '/settings/plugins/#install-and-enable-a-community-plugin' },
    about: { title: () => t('About'), guide: null },
  } as const;

  export type SettingsPage = keyof typeof pages;

  export function isSettingsPage(value: string | null): value is SettingsPage {
    return value !== null && Object.hasOwn(pages, value);
  }
</script>

<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import Search from '@lucide/svelte/icons/search';
  import type { Snippet } from 'svelte';
  import { matchSettings, type SettingsSearchResult } from '../lib/settings-search';
  import DocsLink from './DocsLink.svelte';
  import SettingsBackButton from './SettingsBackButton.svelte';

  let { page, showCommunity, showSync, disabled, children, entries, onresult, onpage, onclose }: {
    page: SettingsPage;
    showCommunity: boolean;
    showSync: boolean;
    disabled: boolean;
    children: Snippet;
    entries: readonly SettingsSearchResult[];
    onresult: (result: SettingsSearchResult) => void;
    onpage: (page: SettingsPage) => void;
    onclose: () => void;
  } = $props();

  const preferences = ['settings', 'editor-settings', 'appearance', 'layout', 'keyboard'] as const;
  const extensions = $derived<SettingsPage[]>(showCommunity ? ['plugins', 'community-plugins'] : ['plugins']);
  const active = $derived(pages[page]);
  let query = $state('');
  let searchInput: HTMLInputElement;
  const searching = $derived(query.trim().length > 0);
  const availablePages = $derived<SettingsPage[]>([
    ...preferences, 'project-files', 'advanced', ...(showSync ? ['lode-sync'] as const : []), ...extensions, 'about',
  ]);
  const results = $derived(matchSettings(query, [
    ...availablePages.map((page) => ({ page, label: pages[page].title() })),
    ...entries.filter((entry) => availablePages.includes(entry.page)).map((entry) => ({
      ...entry, group: entry.group ?? pages[entry.page].title(),
    })),
  ]));

  function navigate(id: SettingsPage) {
    query = '';
    if (id !== page) onpage(id);
  }

  function choose(result: SettingsSearchResult) {
    query = '';
    onresult(result);
  }

  function clearSearch(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !searching) return;
    event.preventDefault();
    query = '';
    searchInput.focus();
  }
</script>

{#snippet navItem(id: SettingsPage)}
  <button class="settings-nav-item" aria-current={id === page && !searching ? 'page' : undefined} {disabled} onclick={() => navigate(id)}>
    {pages[id].title()}
  </button>
{/snippet}

<div class="settings-window">
  <header class="settings-titlebar">
    {#if page === 'settings'}
      <span>{t('Settings')}</span>
    {:else}
      <SettingsBackButton {disabled} onclick={() => navigate('settings')} />
    {/if}
    <form class="settings-search" role="search" aria-label={t('Search settings')} onsubmit={(event) => {
      event.preventDefault();
      if (!disabled && results[0]) choose(results[0]);
    }}>
      <label class="settings-search-field">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label={t('Search settings')} placeholder={t('Search settings')} autocomplete="off"
          bind:this={searchInput} bind:value={query} onkeydown={clearSearch} {disabled} />
      </label>
    </form>
    <button class="icon-button" aria-label={t('Close dialog')} title={t('Close settings')} {disabled} onclick={onclose}><X size={19} /></button>
  </header>
  <nav class="settings-nav" aria-label={t('Settings sections')}>
    <div class="settings-nav-group" role="group" aria-label={t('Preferences')}>
      <span class="settings-nav-label" aria-hidden="true">{t('Preferences')}</span>
      {#each preferences as id (id)}{@render navItem(id)}{/each}
    </div>
    <div class="settings-nav-group" role="group" aria-label={t('Projects')}>
      <span class="settings-nav-label" aria-hidden="true">{t('Projects')}</span>
      {@render navItem('project-files')}
      {@render navItem('advanced')}
      {#if showSync}{@render navItem('lode-sync')}{/if}
    </div>
    <div class="settings-nav-group" role="group" aria-label={t('Extensions')}>
      <span class="settings-nav-label" aria-hidden="true">{t('Extensions')}</span>
      {#each extensions as id (id)}{@render navItem(id)}{/each}
    </div>
    <div class="settings-nav-group">
      {@render navItem('about')}
    </div>
  </nav>
  {#if searching}
    <section class="settings-scroll" aria-labelledby="modal-title">
      <div class="settings-page">
        <header class="settings-page-header">
          <h2 id="modal-title">{t('Search results')}</h2>
        </header>
        {#if results.length}
          <ul class="settings-search-results">
            {#each results as result}
              <li><button type="button" {disabled} onkeydown={clearSearch} onclick={() => choose(result)}>
                <strong>{result.label}</strong>
                {#if result.group}<small>{result.group}</small>{/if}
              </button></li>
            {/each}
          </ul>
        {:else}
          <p class="muted" role="status">{t('No matching settings')}</p>
        {/if}
      </div>
    </section>
  {/if}
  {#key page}
    <section class="settings-scroll" hidden={searching} aria-labelledby={searching ? undefined : 'modal-title'}>
      <div class="settings-page">
        <header class="settings-page-header">
          <h2 id={searching ? undefined : 'modal-title'} tabindex="-1">{active.title()}</h2>
        </header>
        {@render children()}
        {#if active.guide}
          <footer class="settings-page-footer">
            <DocsLink path={active.guide}>{t('{section} guide', { section: active.title() })}</DocsLink>
          </footer>
        {/if}
      </div>
    </section>
  {/key}
</div>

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
  import type { Snippet } from 'svelte';
  import DocsLink from './DocsLink.svelte';
  import SettingsBackButton from './SettingsBackButton.svelte';

  let { page, showCommunity, showSync, disabled, children, onpage, onclose }: {
    page: SettingsPage;
    showCommunity: boolean;
    showSync: boolean;
    disabled: boolean;
    children: Snippet;
    onpage: (page: SettingsPage) => void;
    onclose: () => void;
  } = $props();

  const preferences = ['settings', 'editor-settings', 'appearance', 'layout', 'keyboard'] as const;
  const extensions = $derived<SettingsPage[]>(showCommunity ? ['plugins', 'community-plugins'] : ['plugins']);
  const active = $derived(pages[page]);
</script>

{#snippet navItem(id: SettingsPage)}
  <button class="settings-nav-item" aria-current={id === page ? 'page' : undefined} {disabled} onclick={() => { if (id !== page) onpage(id); }}>
    {pages[id].title()}
  </button>
{/snippet}

<div class="settings-window">
  <header class="settings-titlebar">
    {#if page === 'settings'}
      <span>{t('Settings')}</span>
    {:else}
      <SettingsBackButton {disabled} onclick={() => onpage('settings')} />
    {/if}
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
  {#key page}
    <section class="settings-scroll" aria-labelledby="modal-title">
      <div class="settings-page">
        <header class="settings-page-header">
          <h2 id="modal-title" tabindex="-1">{active.title()}</h2>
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

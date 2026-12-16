<script module lang="ts">
  const pages = {
    settings: { title: 'General', description: 'Editor, project files, and performance', guide: '/settings/general/' },
    appearance: { title: 'Appearance', description: 'Themes, colors, and fonts', guide: '/settings/appearance-and-layout/' },
    layout: { title: 'Layout', description: 'Toolbars, sidebars, and note panes', guide: '/settings/appearance-and-layout/#arrange-the-editor-and-sidebars' },
    keyboard: { title: 'Keyboard shortcuts', description: 'Key bindings, tab switching, and Vim mode', guide: '/settings/keyboard-shortcuts/' },
    advanced: { title: 'Backups', description: 'Backup frequency and copy limits', guide: '/notes/file-recovery/' },
    'lode-sync': { title: 'Lode Sync (beta)', description: 'Account, subscription, and projects', guide: '/settings/sync/' },
    plugins: { title: 'Official plugins', description: 'Bundled tools and downloads maintained by Lode', guide: '/settings/plugins/' },
    'community-plugins': { title: 'Community plugins', description: 'Browse and manage third-party plugins', guide: '/settings/plugins/#install-and-enable-a-community-plugin' },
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

  let { page, showCommunity, showSync, disabled, children, onpage, onclose }: {
    page: SettingsPage;
    showCommunity: boolean;
    showSync: boolean;
    disabled: boolean;
    children: Snippet;
    onpage: (page: SettingsPage) => void;
    onclose: () => void;
  } = $props();

  const workspace = ['settings', 'appearance', 'layout', 'keyboard', 'advanced'] as const;
  const extensions = $derived<SettingsPage[]>(showCommunity ? ['plugins', 'community-plugins'] : ['plugins']);
  const active = $derived(pages[page]);
</script>

{#snippet navItem(id: SettingsPage)}
  <button class="settings-nav-item" aria-current={id === page ? 'page' : undefined} {disabled} onclick={() => { if (id !== page) onpage(id); }}>
    {pages[id].title}
  </button>
{/snippet}

<div class="settings-window">
  <header class="settings-titlebar">
    <span>Settings</span>
    <button class="icon-button" aria-label="Close dialog" title="Close settings" {disabled} onclick={onclose}><X size={19} /></button>
  </header>
  <nav class="settings-nav" aria-label="Settings sections">
    <div class="settings-nav-group" role="group" aria-label="Preferences">
      <span class="settings-nav-label" aria-hidden="true">Preferences</span>
      {#each workspace as id (id)}{@render navItem(id)}{/each}
      {#if showSync}{@render navItem('lode-sync')}{/if}
    </div>
    <div class="settings-nav-group" role="group" aria-label="Extensions">
      <span class="settings-nav-label" aria-hidden="true">Extensions</span>
      {#each extensions as id (id)}{@render navItem(id)}{/each}
    </div>
  </nav>
  {#key page}
    <section class="settings-scroll" aria-labelledby="modal-title">
      <div class="settings-page">
        <header class="settings-page-header">
          <h2 id="modal-title" tabindex="-1">{active.title}</h2>
          <p>{active.description}</p>
          <p><DocsLink path={active.guide}>{active.title} guide</DocsLink></p>
        </header>
        {@render children()}
      </div>
    </section>
  {/key}
</div>

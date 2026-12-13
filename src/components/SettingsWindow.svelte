<script module lang="ts">
  import Settings from '@lucide/svelte/icons/settings';
  import Palette from '@lucide/svelte/icons/palette';
  import PanelsTopLeft from '@lucide/svelte/icons/panels-top-left';
  import Keyboard from '@lucide/svelte/icons/keyboard';
  import History from '@lucide/svelte/icons/history';
  import Puzzle from '@lucide/svelte/icons/puzzle';
  import Compass from '@lucide/svelte/icons/compass';
  import Cloud from '@lucide/svelte/icons/cloud';

  const pages = {
    settings: { title: 'General', icon: Settings, description: 'Editor, project files, and performance' },
    appearance: { title: 'Appearance', icon: Palette, description: 'Themes, colors, and fonts' },
    layout: { title: 'Layout', icon: PanelsTopLeft, description: 'Toolbars, sidebars, and note panes' },
    keyboard: { title: 'Keyboard shortcuts', icon: Keyboard, description: 'Key bindings, tab switching, and Vim mode' },
    advanced: { title: 'Backups', icon: History, description: 'Backup frequency and copy limits' },
    'lode-sync': { title: 'Lode Sync (beta)', icon: Cloud, description: 'Account, subscription, and projects' },
    plugins: { title: 'Official plugins', icon: Puzzle, description: 'Bundled tools and downloads maintained by Lode' },
    'community-plugins': { title: 'Community plugins', icon: Compass, description: 'Browse the community store and manage third-party plugins' },
  } as const;

  export type SettingsPage = keyof typeof pages;

  export function isSettingsPage(value: string | null): value is SettingsPage {
    return value !== null && Object.hasOwn(pages, value);
  }
</script>

<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import type { Snippet } from 'svelte';

  let { page, desktop, showSync, disabled, children, onpage, onclose }: {
    page: SettingsPage;
    desktop: boolean;
    showSync: boolean;
    disabled: boolean;
    children: Snippet;
    onpage: (page: SettingsPage) => void;
    onclose: () => void;
  } = $props();

  const workspace = ['settings', 'appearance', 'layout', 'keyboard', 'advanced'] as const;
  const extensions = $derived<SettingsPage[]>(desktop ? ['plugins', 'community-plugins'] : ['plugins']);
  const active = $derived(pages[page]);
</script>

{#snippet navItem(id: SettingsPage)}
  {@const item = pages[id]}
  <button class="settings-nav-item" aria-current={id === page ? 'page' : undefined} {disabled} onclick={() => { if (id !== page) onpage(id); }}>
    <item.icon size={16} aria-hidden="true" /><span>{item.title}</span>
  </button>
{/snippet}

<div class="settings-window">
  <header class="settings-titlebar">
    <div><span class="settings-title-icon"><Settings size={16} aria-hidden="true" /></span><span>Settings</span></div>
    <button class="icon-button" aria-label="Close dialog" title="Close settings" {disabled} onclick={onclose}><X size={19} /></button>
  </header>
  <nav class="settings-nav" aria-label="Settings sections">
    <div class="settings-nav-group" role="group" aria-label="Preferences">
      <span class="settings-eyebrow" aria-hidden="true">Preferences</span>
      {#each workspace as id (id)}{@render navItem(id)}{/each}
      {#if showSync}{@render navItem('lode-sync')}{/if}
    </div>
    <div class="settings-nav-group" role="group" aria-label="Extensions">
      <span class="settings-eyebrow" aria-hidden="true">Extensions</span>
      {#each extensions as id (id)}{@render navItem(id)}{/each}
    </div>
  </nav>
  {#key page}
    <section class="settings-scroll" aria-labelledby="modal-title">
      <div class="settings-page">
        <header class="settings-page-header">
          <h2 id="modal-title" tabindex="-1">{active.title}</h2>
          <p>{active.description}</p>
        </header>
        {@render children()}
      </div>
    </section>
  {/key}
</div>

<script lang="ts">
  import { isTauri } from '@tauri-apps/api/core';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import type { Snippet } from 'svelte';
  import { t } from '../lib/i18n.svelte';

  let { path, children }: { path: `/${string}`; children: Snippet } = $props();
  const desktop = isTauri();
  const href = $derived(`https://docs.lodenotes.com${path}`);

  async function openInBrowser(event: MouseEvent) {
    if (!desktop || (event.type === 'auxclick' && event.button !== 1)) return;
    event.preventDefault();
    try { await openUrl(href); }
    catch (error) { console.error(t('Could not open the Lode documentation.'), error); }
  }
</script>

<a {href} target="_blank" rel="noopener noreferrer" onclick={openInBrowser} onauxclick={openInBrowser}>{@render children()}</a>

<style>
  a { color: var(--link, var(--accent)); text-decoration: underline; text-underline-offset: .15em; }
</style>

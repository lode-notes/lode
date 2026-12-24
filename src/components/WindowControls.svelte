<script lang="ts">
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import Copy from '@lucide/svelte/icons/copy';
  import Minus from '@lucide/svelte/icons/minus';
  import Square from '@lucide/svelte/icons/square';
  import X from '@lucide/svelte/icons/x';
  import { t } from '../lib/i18n.svelte';

  let { onerror }: { onerror: (error: unknown) => void } = $props();
  const appWindow = getCurrentWindow();
  let maximized = $state(false);
  const maximizeLabel = $derived(maximized ? t('Restore window') : t('Maximize window'));

  async function updateMaximized() {
    try { maximized = await appWindow.isMaximized(); }
    catch (error) { onerror(error); }
  }

  $effect(() => { void updateMaximized(); });
</script>

<svelte:window onresize={updateMaximized} />

<div class="window-controls" role="group" aria-label={t('Window controls')}>
  <button type="button" aria-label={t('Minimize window')} title={t('Minimize window')} onclick={() => appWindow.minimize().catch(onerror)}>
    <Minus size={15} />
  </button>
  <button type="button" aria-label={maximizeLabel} title={maximizeLabel} onclick={() => appWindow.toggleMaximize().then(updateMaximized, onerror)}>
    {#if maximized}<Copy size={13} />{:else}<Square size={12} />{/if}
  </button>
  <button type="button" class="close-window" aria-label={t('Close window')} title={t('Close window')} onclick={() => appWindow.close().catch(onerror)}>
    <X size={15} />
  </button>
</div>

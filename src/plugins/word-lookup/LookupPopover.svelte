<script lang="ts">import { t } from '../../lib/i18n.svelte';

  import { onMount, type Snippet } from 'svelte';
  import X from '@lucide/svelte/icons/x';

  let { anchor, title, label, onclose, actions, children }: {
    anchor: { x: number; y: number };
    title: string;
    label: string;
    onclose: (restoreFocus: boolean) => void;
    actions?: Snippet;
    children: Snippet;
  } = $props();

  let surface: HTMLElement;
  let closeButton: HTMLButtonElement;
  let width = $state(window.innerWidth);
  let height = $state(window.innerHeight);
  const above = $derived(anchor.y > height / 2);

  onMount(() => { closeButton.focus({ preventScroll: true }); });

  function dismissOutside(event: Event) {
    if (event.target instanceof Node && !surface.contains(event.target)) onclose(false);
  }
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height}
  onpointerdowncapture={dismissOutside} onscrollcapture={dismissOutside} />

<div class="lookup-popup" role="dialog" aria-label={label} bind:this={surface}
  style:left={`${Math.max(8, Math.min(anchor.x, width - 368))}px`}
  style:top={!above ? `${Math.max(8, anchor.y + 4)}px` : undefined}
  style:bottom={above ? `${Math.max(8, height - anchor.y + 4)}px` : undefined}
  style:max-height={`min(430px, ${Math.max(80, (above ? anchor.y : height - anchor.y) - 12)}px)`}>
  <header>
    <h2>{title}</h2>
    {@render actions?.()}
    <button class="icon-button small" type="button" aria-label={t("Close lookup")} title={t("Close lookup")}
      bind:this={closeButton} onclick={() => onclose(true)}><X size={16} /></button>
  </header>
  {@render children()}
</div>

<style>
  .lookup-popup { position: fixed; z-index: 5; width: min(360px, calc(100vw - 16px)); overflow: auto;
    color: var(--text); background: var(--surface); border: 1px solid var(--line);
    border-radius: var(--lode-panel-radius); box-shadow: var(--lode-menu-shadow); overflow-wrap: anywhere; }
  header { display: flex; align-items: center; gap: 6px; padding: 10px 10px 0; }
  h2 { flex: 1; margin: 0; padding-inline: 3px; font-size: 1.05rem; }
</style>

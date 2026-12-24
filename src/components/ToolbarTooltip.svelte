<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { t } from '../lib/i18n.svelte';

  const id = 'workspace-toolbar-tooltip';
  const margin = 6;
  let anchor: HTMLElement | undefined;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let label = $state<string>();
  let position = $state.raw<{ left: number; top: number }>();
  let tooltip = $state<HTMLDivElement>();

  function dismiss() {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (anchor?.getAttribute('aria-describedby') === id) anchor.removeAttribute('aria-describedby');
    anchor = undefined;
    label = position = undefined;
  }

  async function show(target: HTMLElement) {
    if (target !== anchor || !target.dataset.tooltip || !target.getClientRects().length) return;
    label = target.dataset.tooltip;
    await tick();
    if (target !== anchor || !tooltip || !target.getClientRects().length) return;

    const rect = target.getBoundingClientRect();
    const { width, height } = tooltip.getBoundingClientRect();
    const rail = target.closest('.rail');
    const right = (rail?.getBoundingClientRect().right ?? rect.right) + margin;
    const below = rect.bottom + margin;
    const beside = rail && right + width <= window.innerWidth - margin;
    const vertical = below + height <= window.innerHeight - margin ? below : rect.top - height - margin;
    const top = beside ? rect.top + (rect.height - height) / 2 : vertical;
    position = {
      left: Math.max(margin, Math.min(beside ? right : rect.left, window.innerWidth - width - margin)),
      top: Math.max(margin, Math.min(top, window.innerHeight - height - margin)),
    };
    if (!target.hasAttribute('aria-describedby')) target.setAttribute('aria-describedby', id);
  }

  function request(target: HTMLElement, delay: number) {
    if (anchor === target) {
      clearTimeout(hideTimer);
      return;
    }
    dismiss();
    anchor = target;
    showTimer = setTimeout(() => void show(target), delay);
  }

  function pointerOver(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.buttons || !(event.target instanceof Element)) return;
    const target = event.target.closest<HTMLElement>('[data-tooltip]');
    if (target) request(target, 400);
  }

  function pointerOut(event: PointerEvent) {
    if (!(event.target instanceof Node) || !anchor?.contains(event.target)) return;
    const next = event.relatedTarget;
    if (next instanceof Node && (anchor.contains(next) || tooltip?.contains(next))) return;
    if (anchor.matches(':focus-visible')) return;
    if (position) hideTimer = setTimeout(dismiss, 150);
    else dismiss();
  }

  onMount(() => {
    const events = new AbortController();
    const capture = { signal: events.signal, capture: true };
    window.addEventListener('pointerover', pointerOver, capture);
    window.addEventListener('pointerout', pointerOut, capture);
    window.addEventListener('pointerdown', dismiss, capture);
    window.addEventListener('scroll', dismiss, capture);
    window.addEventListener('resize', dismiss, capture);
    window.addEventListener('focusin', (event) => {
      if (event.target instanceof HTMLElement && event.target.matches('[data-tooltip]:focus-visible')) request(event.target, 0);
    }, capture);
    window.addEventListener('blur', (event) => {
      if (event.target === anchor || event.target === window) dismiss();
    }, capture);
    window.addEventListener('keydown', (event) => { if (event.key === 'Escape') dismiss(); }, capture);
    return () => { events.abort(); dismiss(); };
  });
</script>

{#if label}
  <div {id} role="tooltip" bind:this={tooltip} style:left={`${position?.left ?? 0}px`} style:top={`${position?.top ?? 0}px`}
    style:visibility={position ? 'visible' : 'hidden'} onpointerenter={() => clearTimeout(hideTimer)}
    onpointerleave={(event) => {
      if (!anchor?.matches(':focus-visible') && !(event.relatedTarget instanceof Node && anchor?.contains(event.relatedTarget))) dismiss();
    }}>{label}</div>
{/if}

<style>
  [role='tooltip'] {
    position: fixed;
    z-index: 6;
    width: max-content;
    max-width: min(22rem, calc(100vw - 12px));
    padding: 5px 9px;
    border: 1px solid var(--line);
    border-radius: var(--lode-control-radius);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--lode-menu-shadow);
    font: .86rem var(--lode-meta-font);
    overflow-wrap: anywhere;
  }
</style>

<script lang="ts">
  import { onMount } from 'svelte';
  import type { ContextAction, ContextMenuRequest } from '../lib/context-menu';

  let { request, onclose, onchoose }: {
    request: ContextMenuRequest;
    onclose: () => void;
    onchoose: (action: ContextAction) => void;
  } = $props();

  let menu: HTMLDivElement;
  let left = $state(0);
  let top = $state(0);

  function items() {
    return Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'));
  }

  onMount(() => {
    const { width, height } = menu.getBoundingClientRect();
    const inset = 6;
    const { x, y } = request;
    const fit = (anchor: number, size: number, available: number) => {
      const start = anchor + size + inset > available && anchor - size >= inset ? anchor - size : anchor;
      return Math.max(inset, Math.min(start, available - size - inset));
    };
    left = fit(x, width, window.innerWidth);
    top = fit(y, height, window.innerHeight);
    (items()[0] ?? menu).focus({ preventScroll: true });
  });

  function pointerdown(event: PointerEvent) {
    if (!menu.contains(event.target as Node)) onclose();
  }

  function scroll(event: Event) {
    if (!menu.contains(event.target as Node)) onclose();
  }

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.stopPropagation();
      if (event.key === 'Escape') event.preventDefault();
      const { restoreFocus } = request;
      onclose();
      restoreFocus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = items();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }
</script>

<svelte:window onpointerdowncapture={pointerdown} onscrollcapture={scroll} onblur={onclose} onresize={onclose} />

<div class="context-menu" data-lode-part="context-menu" role="menu" aria-label="Context menu" tabindex="-1" bind:this={menu}
  style:left={`${left}px`} style:top={`${top}px`} onkeydown={keydown} oncontextmenu={(event) => event.preventDefault()}>
  {#each request.groups as group, index (index)}
    {#if group.length}
      {#if index > 0}<div class="context-separator" role="separator"></div>{/if}
      {#each group as action (action.label)}
        <button role="menuitem" tabindex="-1" disabled={action.disabled} onclick={() => onchoose(action)}>
          <span>{action.label}</span>
          {#if action.shortcut}<kbd>{action.shortcut}</kbd>{/if}
        </button>
      {/each}
    {/if}
  {/each}
</div>

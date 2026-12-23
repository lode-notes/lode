<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Check from '@lucide/svelte/icons/check';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import type { ContextAction, ContextMenuRequest, ContextSubmenu } from '../lib/context-menu';
  import { language, t } from '../lib/i18n.svelte';

  let { request, onclose, onchoose }: {
    request: ContextMenuRequest;
    onclose: () => void;
    onchoose: (action: ContextAction) => void;
  } = $props();

  let menu: HTMLDivElement;
  let left = $state(0);
  let top = $state(0);
  let submenu = $state.raw<ContextSubmenu>();
  let openerIndex = 0;
  const groups = $derived(submenu ? [submenu.actions] : request.groups);

  function items() {
    return Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'));
  }

  function positionMenu() {
    const { width, height } = menu.getBoundingClientRect();
    const inset = 6;
    const { x, y } = request;
    const fit = (anchor: number, size: number, available: number) => {
      const start = anchor + size + inset > available && anchor - size >= inset ? anchor - size : anchor;
      return Math.max(inset, Math.min(start, available - size - inset));
    };
    left = language.rtl ? window.innerWidth - fit(window.innerWidth - x, width, window.innerWidth) - width : fit(x, width, window.innerWidth);
    top = fit(y, height, window.innerHeight);
  }

  onMount(() => {
    positionMenu();
    const buttons = items();
    (buttons.find((button) => button.matches('[role="menuitemradio"][aria-checked="true"]')) ?? buttons[0] ?? menu)
      .focus({ preventScroll: true });
  });

  async function changeSubmenu(next?: ContextSubmenu, opener?: HTMLButtonElement) {
    if (opener) openerIndex = items().indexOf(opener);
    submenu = next;
    await tick();
    if (!menu.isConnected) return;
    positionMenu();
    const buttons = items();
    const target = next ? buttons[1] ?? buttons[0] : buttons[openerIndex];
    (target ?? menu).focus();
  }

  function pointerdown(event: PointerEvent) {
    const target = event.target as Node;
    if (!menu.contains(target) && !request.trigger?.contains(target)) onclose();
  }

  function scroll(event: Event) {
    if (!menu.contains(event.target as Node)) onclose();
  }

  function keydown(event: KeyboardEvent) {
    if (!event.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const action = groups.flat().find((item): item is ContextAction => 'run' in item && !item.disabled && item.key === event.key);
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        onchoose(action);
        return;
      }
    }
    if (submenu && (event.key === (language.rtl ? 'ArrowRight' : 'ArrowLeft') || event.key === 'Escape')) {
      event.preventDefault();
      event.stopPropagation();
      void changeSubmenu();
      return;
    }
    const focused = document.activeElement;
    if (event.key === (language.rtl ? 'ArrowLeft' : 'ArrowRight') && focused instanceof HTMLButtonElement && focused.getAttribute('aria-haspopup') === 'menu') {
      event.preventDefault();
      event.stopPropagation();
      focused.click();
      return;
    }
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
    const next = event.key === 'Home' || (index < 0 && event.key === 'ArrowDown') ? 0
      : event.key === 'End' || index < 0 ? buttons.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }
</script>

<svelte:window onpointerdowncapture={pointerdown} onscrollcapture={scroll} onblur={onclose} onresize={onclose} />

<div class="context-menu" data-lode-part="context-menu" role="menu" aria-label={submenu?.label ?? request.label ?? t('Context menu')} tabindex="-1" bind:this={menu}
  style:left={`${left}px`} style:top={`${top}px`} onkeydown={keydown} oncontextmenu={(event) => event.preventDefault()}>
  {#if submenu}
    <button role="menuitem" tabindex="-1" onclick={() => changeSubmenu()}>{t('Back')}</button>
    <div class="context-separator" role="separator"></div>
  {/if}
  {#each groups as group, index (index)}
    {#if group.length}
      {#if index > 0}<div class="context-separator" role="separator"></div>{/if}
      {#each group as action (action)}
        {@const checked = 'checked' in action ? action.checked : undefined}
        {@const Icon = 'icon' in action ? action.icon : undefined}
        <button role={checked === undefined ? 'menuitem' : 'checkbox' in action && action.checkbox ? 'menuitemcheckbox' : 'menuitemradio'} aria-checked={checked}
          aria-keyshortcuts={'key' in action ? action.key : undefined}
          tabindex="-1" disabled={action.disabled} aria-haspopup={'actions' in action ? 'menu' : undefined}
          onclick={(event) => 'actions' in action ? changeSubmenu(action, event.currentTarget) : onchoose(action)}>
          <span class:menu-label={Icon}>{#if Icon}<Icon size={16} aria-hidden="true" />{/if}{action.label}</span>
          {#if 'actions' in action}<ChevronRight size={14} class="mirror-in-rtl" aria-hidden="true" />
          {:else if action.key}
            <span class="menu-key" aria-hidden="true"><kbd>{action.key}</kbd>
              {#if checked}<Check size={14} />{:else}<span class="menu-check-space"></span>{/if}
            </span>
          {:else if checked}<Check size={14} aria-hidden="true" />
          {:else if action.swatch}<span class="swatch" style:background-color={action.swatch} aria-hidden="true"></span>
          {:else if action.shortcut}<kbd>{action.shortcut}</kbd>{/if}
        </button>
      {/each}
    {/if}
  {/each}
</div>

<style>
  .menu-label, .menu-key { display: flex; align-items: center; gap: 8px; }
  .menu-check-space { width: 14px; }
  .swatch { width: 1rem; height: 1rem; border: 1px solid var(--line); border-radius: 50%; }
</style>

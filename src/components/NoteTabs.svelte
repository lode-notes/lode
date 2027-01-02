<script lang="ts">
  import { t } from '../lib/i18n.svelte';

  import { tick } from 'svelte';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Check from '@lucide/svelte/icons/check';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import History from '@lucide/svelte/icons/history';
  import Pin from '@lucide/svelte/icons/pin';
  import Plus from '@lucide/svelte/icons/plus';
  import X from '@lucide/svelte/icons/x';
  import { visibilityLabels, type Side, type Visibility } from '../lib/layout';
  import { isMarkdown, fileName, noteTitle } from '../lib/paths';
  import type { NotePane, NoteTab } from '../lib/note-tabs';
  import ProjectIcon from './ProjectIcon.svelte';
  import type { ProjectIcon as Icon } from '../lib/project-icons';
  import type { PluginFileTreeBadge } from '@lode/plugin-sdk';

  let { pane, id, label, paneNumber, emptyLabel, focused, disabled, customTitle, iconFor, badges = [], onpickfile, onopen, onclose, onpin, onstep, onreopen, ondetach, oncontextmenu, onsidebar, onmovetab, onclosepane }: {
    pane: NotePane;
    id: string;
    label: string;
    paneNumber?: number;
    emptyLabel: string;
    focused: boolean;
    disabled: boolean;
    customTitle?: (path: string) => string | undefined;
    iconFor?: (path: string) => Icon | undefined;
    badges?: readonly (PluginFileTreeBadge & { path: string })[];
    onpickfile?: () => void;
    onopen: (path: string) => void;
    onclose: (path: string) => Promise<boolean>;
    onpin: (path: string) => void;
    onstep: (direction: -1 | 1) => void;
    onreopen: () => void;
    ondetach?: (path: string) => void;
    oncontextmenu: (event: MouseEvent, tab: NoteTab) => void;
    onsidebar: (side: Side, mode: Visibility) => void;
    onmovetab: (trigger: HTMLButtonElement, path: string) => void;
    onclosepane?: () => void;
  } = $props();

  const sides = ['left', 'right'] as const;
  const modes = ['shown', 'hidden', 'auto'] as const;

  let strip = $state<HTMLDivElement>();
  let trigger: HTMLButtonElement;
  let menu: HTMLDivElement;
  let menuOpen = $state(false);
  const titleFor = (path: string) => customTitle?.(path) ?? (isMarkdown(path) ? noteTitle(path) : fileName(path));

  $effect(() => {
    if (pane.active) revealActiveTab();
  });

  function revealActiveTab() {
    const tab = strip?.querySelector('.note-tab-item:has([aria-selected="true"])');
    if (!tab || !strip) return;
    const view = strip.getBoundingClientRect();
    const item = tab.getBoundingClientRect();
    if (item.left < view.left) strip.scrollBy({ left: item.left - view.left });
    else if (item.right > view.right) strip.scrollBy({ left: item.right - view.right });
  }

  async function closeFromTab(path: string, button: HTMLButtonElement) {
    if (!(await onclose(path))) return;
    await tick();
    if (document.activeElement === button || (!button.isConnected && document.activeElement === document.body)) {
      const selected = pane.tabs.findIndex((tab) => tab.path === pane.active);
      (document.getElementById(`${id}-tab-${selected}`) ?? trigger)?.focus();
    }
  }

  function tabKeys(event: KeyboardEvent, index: number) {
    const count = pane.tabs.length;
    const positions: Record<string, number> = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 };
    const position = positions[event.key];
    if (position === undefined) return;
    event.preventDefault();
    strip?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[position]?.focus();
  }

  function toggleMenu() {
    if (menuOpen) { menuOpen = false; return; }
    const { top, bottom, right } = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - bottom;
    const above = spaceBelow < 340 && top > spaceBelow;
    menu.style.top = above ? 'auto' : `${bottom + 4}px`;
    menu.style.bottom = above ? `${window.innerHeight - top + 4}px` : 'auto';
    menu.style.setProperty('--note-menu-right', `${window.innerWidth - right}px`);
    menu.style.maxHeight = `${(above ? top : spaceBelow) - 12}px`;
    menuOpen = true;
  }

  function dismissMenu(event: PointerEvent) {
    if (menuOpen && event.target instanceof Node && !menu.contains(event.target) && !trigger.contains(event.target)) menuOpen = false;
  }

  function closeMenu(action?: () => void) {
    menuOpen = false;
    trigger.focus();
    action?.();
  }
</script>

{#snippet tabIcon(path: string)}
  {@const icon = iconFor?.(path)}
  {#if icon}<ProjectIcon {icon} size={14} />{/if}
{/snippet}

<svelte:window onpointerdown={dismissMenu} onresize={() => { menuOpen = false; revealActiveTab(); }}
  onkeydowncapture={(event) => {
    if (menuOpen && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    }
  }} />

<div class="note-tabs" id={`${id}-tabs`} data-lode-part="note-tabs" data-active={focused ? '' : undefined}
  role="group" aria-label={pane.tabs.length ? undefined : label}
  onfocusout={(event) => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) menuOpen = false;
  }}>
  {#if paneNumber}
    <span class="note-pane-number" title={t('Pane {number}', { number: paneNumber })} aria-hidden="true">{paneNumber}</span>
  {/if}
  <div class="note-tab-strip" role={pane.tabs.length ? 'tablist' : undefined} aria-label={pane.tabs.length ? label : undefined} bind:this={strip}>
    {#each pane.tabs as tab, index (tab.path)}
      {@const title = titleFor(tab.path)}
      {@const tabBadges = badges.filter(({ path }) => path === tab.path)}
      <div class="note-tab-item" role="presentation">
        <button class="note-tab" data-lode-part="note-tab" data-pinned={tab.pinned ? '' : undefined} role="tab" aria-selected={pane.active === tab.path} aria-controls={`${id}-content`}
          aria-describedby={tabBadges.length ? `${id}-tab-${index}-badges` : undefined}
          id={`${id}-tab-${index}`} tabindex={pane.active === tab.path || (!pane.active && index === 0) ? 0 : -1} title={tab.path} {disabled}
          onclick={() => onopen(tab.path)} onkeydown={(event) => tabKeys(event, index)} oncontextmenu={(event) => oncontextmenu(event, tab)}>
          {#if tab.pinned}<Pin size={12} aria-hidden="true" />{/if}{@render tabIcon(tab.path)}<span>{title}</span>
          {#each tabBadges as badge (badge)}
            <span class="tab-badge" class:accent={badge.tone === 'accent'} title={badge.tooltip} aria-hidden="true">{badge.text}</span>
          {/each}
        </button>
        {#if tabBadges.length}
          <span hidden id={`${id}-tab-${index}-badges`}>{tabBadges.map(({ text, tooltip }) => tooltip ?? text).join(' · ')}</span>
        {/if}
          <button class="icon-button note-tab-close" type="button" aria-label={t('Close tab: {title}', { title })} title={t('Close tab')} {disabled}
          tabindex={pane.active === tab.path ? 0 : -1}
          onclick={(event) => closeFromTab(tab.path, event.currentTarget)}><X size={13} /></button>
      </div>
    {:else}
      <span class="note-tabs-empty" title={emptyLabel}>{emptyLabel}</span>
    {/each}
  </div>
  {#if onpickfile}
    <button class="icon-button small note-tabs-add" type="button" aria-label={t('New tab')} title={t('Open file')} {disabled}
      onclick={onpickfile}><Plus size={17} /></button>
  {/if}
  <button class="icon-button small note-tabs-trigger" aria-label={t('Open files and tab actions')} title={t('Open files, tab actions, and pane sidebars')}
    aria-expanded={menuOpen} aria-controls={`${id}-tabs-menu`} bind:this={trigger} onclick={toggleMenu}
    {disabled}>
    <ChevronDown size={17} />
  </button>
  <div class="note-tabs-menu" id={`${id}-tabs-menu`} hidden={!menuOpen} role="group" aria-label={t('Open files and tab actions')} bind:this={menu}>
    {#if pane.tabs.length}
      <ul class="note-menu-files" aria-label={t('Open files')}>
        {#each pane.tabs as tab (tab.path)}
          {@const title = titleFor(tab.path)}
          <li class="note-menu-row">
            <button class="note-menu-file" aria-current={pane.active === tab.path ? 'true' : undefined}
              title={tab.path} {disabled} onclick={() => closeMenu(() => onopen(tab.path))}>
              <Check size={14} aria-hidden="true" />{@render tabIcon(tab.path)}<span>{title}</span>
            </button>
            <button class="icon-button small" aria-label={t('{action} {name}', { action: tab.pinned ? t('Unpin') : t('Pin'), name: title })} aria-pressed={tab.pinned}
              title={tab.pinned ? t('Unpin tab') : t('Pin tab')} {disabled} onclick={() => onpin(tab.path)}><Pin size={14} /></button>
            {#if ondetach && !customTitle?.(tab.path)}
              <button class="icon-button small" aria-label={t('Move {title} to new window', { title })} title={t('Move tab to new window')} {disabled}
                onclick={() => closeMenu(() => ondetach?.(tab.path))}><ExternalLink size={14} /></button>
            {/if}
            <button class="icon-button small" aria-label={t('Close {title}', { title })} title={t('Close tab')} {disabled}
              onclick={() => closeMenu(() => onclose(tab.path))}><X size={15} /></button>
          </li>
        {/each}
      </ul>
    {/if}
    <div class="note-menu-history" role="group" aria-label={t('Tab actions')}>
      {#if onpickfile}
        <button type="button" {disabled} onclick={() => closeMenu(onpickfile)}><FolderOpen size={15} /> {t('Open file')}</button>
      {/if}
      {#if pane.active}
        <button {disabled} onclick={() => closeMenu(() => onmovetab(trigger, pane.active))}><ArrowLeftRight size={15} /> {t("Move current tab")}</button>
      {/if}
      <button disabled={disabled || pane.position <= 0} onclick={() => closeMenu(() => onstep(-1))}><ArrowLeft size={15} /> {t("Previous file")}</button>
      <button disabled={disabled || pane.position >= pane.history.length - 1} onclick={() => closeMenu(() => onstep(1))}><ArrowRight size={15} /> {t("Next file")}</button>
      <button disabled={disabled || !pane.closed.length} onclick={() => closeMenu(onreopen)}><History size={15} /> {t("Reopen closed file")}</button>
    </div>
    <div class="note-menu-sidebars" role="group" aria-label={t('Pane sidebars')}>
      {#each sides as side}
        <label>{side === 'left' ? t('Left sidebar (Files)') : t('Right sidebar (Outline)')}
          <select value={pane.sidebars?.[side] ?? 'hidden'} {disabled}
            onchange={(event) => onsidebar(side, event.currentTarget.value as Visibility)}>
            {#each modes as mode}<option value={mode}>{visibilityLabels[mode]}</option>{/each}
          </select>
        </label>
      {/each}
    </div>
  </div>
  {#if onclosepane}
    <button class="icon-button small note-pane-close" type="button" aria-label={t('Close pane')} title={t('Close pane and keep its tabs')} {disabled}
      onclick={onclosepane}><X size={16} /></button>
  {/if}
</div>

<style>
  .note-tab > .tab-badge { flex: 0 0 auto; max-width: 6em; padding: 0 4px; border: 1px solid var(--line); border-radius: 4px; font-size: .75em; }
  .tab-badge.accent { color: var(--accent); }
  .note-menu-sidebars { display: grid; gap: 4px; margin-top: 4px; padding: 4px 7px; border-top: 1px solid var(--line); font-size: .86rem; }
  .note-menu-sidebars label { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
</style>

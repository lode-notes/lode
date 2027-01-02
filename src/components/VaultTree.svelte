<script lang="ts">
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import FileText from '@lucide/svelte/icons/file-text';
  import Folder from '@lucide/svelte/icons/folder';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import { onDestroy, tick } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { fileName, noteTitle, parentPath } from '../lib/paths';
  import type { VaultEntry } from '../lib/vault';
  import { folderContains, sortTreeChildren } from '../lib/vault-organization';
  import type { FolderSorting, TreeSort } from '../lib/vault-organization';
  import { t } from '../lib/i18n.svelte';
  import type { PluginFileTreeBadge, PluginFileTreeDropTarget, PluginFileTreeItem } from '@lode/plugin-sdk';
  import ProjectIcon from './ProjectIcon.svelte';
  import type { ProjectIcon as Icon } from '../lib/project-icons';
  import type { GitFileChange } from '../lib/plugin-project-git';

  let { entries, active, rootName, rootPath, contextPath, disabled, touch = false, selectedFiles, sort, folderSorting, hiddenFolders, folderNotes, reveal = { path: '' },
    badges, gitChanges, iconFor, pluginDropTarget, checkboxes = false, onselection, onselect, onfolder, oncontextmenu, onrootmenu, onmove, onreorder }: {
    entries: readonly VaultEntry[];
    active: string;
    rootName?: string;
    rootPath?: string;
    contextPath?: string;
    disabled: boolean;
    touch?: boolean;
    selectedFiles?: ReadonlySet<string>;
    sort: TreeSort;
    folderSorting: ReadonlyMap<string, FolderSorting>;
    hiddenFolders: ReadonlySet<string>;
    folderNotes?: ReadonlyMap<string, VaultEntry>;
    reveal?: { path: string; target?: string };
    badges?: ReadonlyMap<string, readonly PluginFileTreeBadge[]>;
    gitChanges?: ReadonlyMap<string, GitFileChange>;
    iconFor?: (path: string, kind: VaultEntry['kind']) => Icon | undefined;
    pluginDropTarget?: (path: string, source: PluginFileTreeItem) => PluginFileTreeDropTarget | undefined;
    checkboxes?: boolean;
    onselection?: (paths?: ReadonlySet<string>) => void;
    onselect: (entry: VaultEntry) => void;
    onfolder?: (path: string) => void;
    oncontextmenu?: (event: MouseEvent, entry: VaultEntry, folder?: { open: boolean; toggle: () => void }) => void;
    onrootmenu?: (event: MouseEvent) => void;
    onmove?: (entry: VaultEntry, folder: string) => void;
    onreorder?: (source: string, target: string, after: boolean) => void;
  } = $props();

  const canDrag = $derived(Boolean(onmove || onreorder || pluginDropTarget) && !touch && !disabled && !selectedFiles);
  let tree: HTMLElement;
  let drag: { entry: VaultEntry; pointer: number; x: number; y: number } | undefined;
  let dragging = $state.raw<VaultEntry>();
  let dragPoint = $state.raw({ x: 0, y: 0 });
  let dropFolder = $state<string>();
  let dropPlugin = $state.raw<PluginFileTreeDropTarget>();
  let dropOrder = $state.raw<{ path: string; after: boolean }>();
  let folderNoteClick: ReturnType<typeof setTimeout> | undefined;
  let selectionAnchor = '';
  const rowsPerBatch = 32;
  const expanded = new SvelteSet(['Writing']);
  const byParent = $derived.by(() => {
    const tree = new Map<string, VaultEntry[]>();
    for (const entry of entries) {
      const parent = parentPath(entry.path);
      const children = tree.get(parent) ?? [];
      children.push(entry);
      tree.set(parent, children);
    }
    for (const [parent, children] of tree) {
      const preference = folderSorting.get(parent);
      sortTreeChildren(children, preference?.sort ?? sort, preference?.order);
    }
    return tree;
  });
  const activeIsFolderNote = $derived(folderNote(parentPath(active))?.path === active);

  $effect(() => {
    let parent = parentPath(active);
    if (activeIsFolderNote) parent = parentPath(parent);
    for (; parent; parent = parentPath(parent)) expanded.add(parent);
  });

  $effect(() => {
    for (let folder = reveal.path; folder; folder = parentPath(folder)) expanded.add(folder);
    const target = reveal.target;
    if (target) void tick().then(() => {
      if (reveal.target !== target) return;
      tree.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(target)}"]`)?.scrollIntoView({ block: 'nearest' });
    });
  });

  function folderNote(path: string) {
    return checkboxes ? undefined : folderNotes?.get(path);
  }

  function hideNoteRow(entry: VaultEntry) {
    return entry.kind === 'note' && reveal.target !== entry.path
      && folderNote(parentPath(entry.path))?.path === entry.path;
  }

  function rowBatches(children: readonly VaultEntry[]) {
    const batches: { key: string | number; entries: VaultEntry[] }[] = [];
    let files: VaultEntry[] = [];
    let batchIndex = 0;
    for (const entry of children) {
      if (hideNoteRow(entry)) continue;
      if (entry.kind === 'folder') {
        files = [];
        batches.push({ key: entry.path, entries: [entry] });
      } else {
        if (files.length === rowsPerBatch) files = [];
        if (!files.length) batches.push({ key: batchIndex++, entries: files });
        files.push(entry);
      }
    }
    return batches;
  }

  function gitChangeLabel({ staged, unstaged }: GitFileChange) {
    const labels = {
      A: t('Added'), D: t('Deleted'), M: t('Modified'), '?': t('Untracked'), U: t('Conflicted'),
    };
    if (unstaged === 'U' || (unstaged === '?' && !staged)) return labels[unstaged];
    if (staged && unstaged) return t('Staged: {staged}; working tree: {unstaged}', { staged: labels[staged], unstaged: labels[unstaged] });
    if (staged) return t('Staged: {change}', { change: labels[staged] });
    return unstaged ? t('Working tree: {change}', { change: labels[unstaged] }) : '';
  }

  function toggleFolder(path: string) {
    if (expanded.has(path)) expanded.delete(path);
    else expanded.add(path);
  }

  function browseFolder(path: string) {
    toggleFolder(path);
    onfolder?.(path);
  }

  onDestroy(() => clearTimeout(folderNoteClick));

  function toggleSelection(path: string) {
    const next = new Set(selectedFiles);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    selectionAnchor = path;
    onselection?.(next);
  }

  function clickRow(event: MouseEvent, path: string, open: () => void) {
    const additive = event.ctrlKey || event.metaKey;
    if (onselection && event.shiftKey) {
      const visible = [...tree.querySelectorAll<HTMLElement>('[data-tree-path]')].map((row) => row.dataset.treePath!);
      const end = visible.indexOf(path);
      const start = visible.indexOf(selectionAnchor);
      if (start < 0) selectionAnchor = path;
      const edge = start < 0 ? end : start;
      const range = visible.slice(Math.min(edge, end), Math.max(edge, end) + 1);
      onselection(new Set(additive ? [...selectedFiles ?? [], ...range] : range));
    } else if (onselection && additive) toggleSelection(path);
    else {
      selectionAnchor = path;
      if (selectedFiles && !checkboxes) onselection?.();
      open();
    }
  }

  function clickFolderNote(event: MouseEvent, path: string, note: VaultEntry) {
    if (event.detail === 0) onselect(note);
    else if (event.detail === 1) {
      // Give a second click time to toggle the folder without opening the note.
      folderNoteClick = setTimeout(() => {
        const current = folderNote(path);
        if (!disabled && current?.path === note.path) onselect(current);
      }, 500);
    }
  }

  function startDrag(event: PointerEvent, entry: VaultEntry) {
    if (!canDrag || drag || !event.isPrimary || event.button !== 0 || event.pointerType === 'touch'
      || event.ctrlKey || event.metaKey || event.shiftKey) return;
    drag = { entry, pointer: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function endDrag() {
    drag = undefined;
    dragging = undefined;
    dropFolder = undefined;
    dropPlugin = undefined;
    dropOrder = undefined;
  }

  function treeDrop(event: PointerEvent, entry: VaultEntry) {
    if (!canDrag) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!target || !tree.contains(target)) return;
    const row = target.closest<HTMLElement>('[data-tree-path], .tree-root');
    const path = row?.dataset.treePath ?? '';
    const kind: PluginFileTreeItem['kind'] = row?.dataset.fileKind === 'note' ? 'note'
      : row?.dataset.fileKind === 'attachment' ? 'attachment' : 'folder';
    const parent = parentPath(entry.path);
    if (row && path !== entry.path) {
      let reorder: typeof dropOrder;
      if (onreorder && path && parentPath(path) === parent && folderSorting.get(parent)?.sort === 'manual') {
        const { top, height } = row.getBoundingClientRect();
        const position = (event.clientY - top) / height;
        reorder = { path, after: position >= 0.5 };
        // Keep the middle of a folder or plugin target available for dropping into it.
        if (position < 0.25 || position > 0.75) return { reorder };
      }
      const plugin = pluginDropTarget?.(path, { path: entry.path, kind: entry.kind });
      if (plugin) return { plugin, target: { path, kind } };
      if (reorder && kind !== 'folder') return { reorder };
    }
    const folder = !row || kind === 'folder' ? path : undefined;
    if (folder === undefined || folder === parent || entry.kind === 'folder' && folderContains(entry.path, folder)) return;
    return { folder };
  }

  function trackDrag(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!canDrag || !(event.buttons & 1)) { endDrag(); return; }
    if (!dragging) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      // Capture on the tree so releasing a drag doesn't click either row.
      tree.setPointerCapture(event.pointerId);
      dragging = drag.entry;
    }
    dragPoint = { x: event.clientX, y: event.clientY };
    const destination = treeDrop(event, dragging);
    dropFolder = destination?.folder;
    dropPlugin = destination?.plugin;
    dropOrder = destination?.reorder;
  }

  function cancelPointer(event: PointerEvent) {
    if (drag?.pointer === event.pointerId) endDrag();
  }

  function drop(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    const entry = dragging;
    const destination = entry && treeDrop(event, entry);
    const previousPlugin = dropPlugin;
    endDrag();
    if (!entry || !destination || (previousPlugin && destination.plugin !== previousPlugin)) return;
    if (destination.plugin) {
      if (entries.some(({ path, kind }) => path === entry.path && kind === entry.kind)) {
        void destination.plugin.onDrop({ source: { path: entry.path, kind: entry.kind }, target: destination.target });
      }
    } else if (destination.reorder) {
      onreorder?.(entry.path, destination.reorder.path, destination.reorder.after);
    } else if (destination.folder !== undefined) onmove?.(entry, destination.folder);
  }
</script>

<svelte:window onpointermove={trackDrag} onpointerup={drop} onpointercancel={cancelPointer} onlostpointercapture={cancelPointer}
  onblur={endDrag} onkeydowncapture={(event) => {
    if (event.key !== 'Escape') return;
    if (dragging) { event.preventDefault(); endDrag(); }
    else if (selectedFiles && event.target instanceof Node && tree?.contains(event.target)
      && !document.querySelector('[role="menu"], dialog[open]')) {
      event.preventDefault();
      event.stopPropagation();
      onselection?.();
    }
  }} />

{#snippet folderLabel(path: string, open: boolean, notePath?: string)}
  {@const icon = iconFor?.(path, 'folder') ?? (notePath ? iconFor?.(notePath, 'note') : undefined)}
  {#if icon}<ProjectIcon {icon} />{:else if open}<FolderOpen size={16} />{:else}<Folder size={16} />{/if}
  <span>{fileName(path)}</span>
  {#if hiddenFolders.has(path)}<EyeOff size={13} aria-label={t('Hidden folder')} />{/if}
  {@render rowBadges(path)}
  {#if notePath && reveal.target !== notePath}{@render gitBadge(notePath)}{/if}
{/snippet}

{#snippet gitBadge(path: string)}
  {@const change = gitChanges?.get(path)}
  {#if change}
    {@const label = gitChangeLabel(change)}
    <span class="tree-plugin-badge accent" role="img" aria-label={label} title={label}>{change.staged}{change.unstaged}</span>
  {/if}
{/snippet}

{#snippet rowBadges(path: string, availableOffline?: boolean)}
  {#if availableOffline !== undefined}
    <span class="tree-plugin-badge">{availableOffline ? t('Available offline') : t('Needs internet')}</span>
  {/if}
  {#each badges?.get(path) ?? [] as badge}
    <span class="tree-plugin-badge" class:accent={badge.tone === 'accent'} title={badge.tooltip}>{badge.text}</span>
  {/each}
  {@render gitBadge(path)}
  {#if dropPlugin?.path === path}
    <span class="tree-plugin-badge accent" title={dropPlugin.label}>{dropPlugin.label}</span>
  {/if}
{/snippet}

{#snippet rowActions(path: string, menu: (event: MouseEvent) => void, row: import('svelte').Snippet)}
  {#if touch && !checkboxes && oncontextmenu}
    <div class="touch-tree-row">
      {@render row()}
      <button class="icon-button" aria-label={t('Actions for {name}', { name: fileName(path) })} aria-haspopup="menu" {disabled} onclick={menu}><Ellipsis size={18} /></button>
    </div>
  {:else}
    {@render row()}
  {/if}
{/snippet}

{#snippet selectionCheckbox(path: string, selected: boolean)}
  <input type="checkbox" checked={selected} {disabled} onclick={(event) => {
    clickRow(event, path, () => toggleSelection(path));
    if (event.shiftKey) event.currentTarget.checked = true;
  }} />
{/snippet}

{#snippet row(entry: VaultEntry, depth: number)}
    {@const contextTarget = entry.path === contextPath ? '' : undefined}
    {@const revealed = entry.path === reveal.target ? '' : undefined}
    {@const dragSource = entry.path === dragging?.path ? '' : undefined}
    {@const dropPosition = entry.path === dropOrder?.path ? dropOrder.after ? 'after' : 'before' : undefined}
    {@const selected = selectedFiles?.has(entry.path) ?? false}
    {#if entry.kind === 'folder'}
      {@const open = expanded.has(entry.path)}
      {@const note = folderNote(entry.path)}
      {@const toggle = () => toggleFolder(entry.path)}
      {@const menu = (event: MouseEvent) => oncontextmenu?.(event, entry, { open, toggle })}
      {@const dropTarget = entry.path === dropFolder || entry.path === dropPlugin?.path ? '' : undefined}
      {#snippet folderRow()}
      {#if note || checkboxes}
        {@const current = !!note && note.path === active && (!open || hideNoteRow(note))}
        <div class="tree-row tree-folder-note" data-lode-part="tree-row" data-kind="folder" data-tree-path={entry.path} data-context-target={contextTarget}
          data-drag-source={dragSource} data-drop-target={dropTarget} data-drop-position={dropPosition} data-revealed={revealed} data-selected={selected ? '' : undefined}
          data-active={current ? '' : undefined} class:current style:--depth={depth}>
          <button class="tree-folder-toggle" aria-expanded={open} aria-label={t('{action} {name}', { action: open ? t('Collapse') : t('Expand'), name: fileName(entry.path) })}
             {disabled} onclick={(event) => checkboxes ? toggle() : clickRow(event, entry.path, () => browseFolder(entry.path))} oncontextmenu={menu}>
            {#if open}<ChevronDown size={12} />{:else}<ChevronRight size={12} />{/if}
          </button>
          {#if note}
            <button class="tree-folder-label" aria-current={current ? 'page' : undefined} title={note.path}
              aria-pressed={selectedFiles ? selected : undefined}
              {disabled} onpointerdown={(event) => startDrag(event, entry)}
              onclick={(event) => {
                clearTimeout(folderNoteClick);
                clickRow(event, entry.path, () => clickFolderNote(event, entry.path, note));
              }}
               ondblclick={(event) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) browseFolder(entry.path); }} oncontextmenu={menu}>
              {@render folderLabel(entry.path, open, note.path)}
            </button>
          {:else}
            <label class="tree-folder-label tree-folder-selection">
              {@render selectionCheckbox(entry.path, selected)}
              {@render folderLabel(entry.path, open)}
            </label>
          {/if}
        </div>
      {:else}
        <button class="tree-row" data-lode-part="tree-row" data-kind="folder" data-tree-path={entry.path} data-context-target={contextTarget} style:--depth={depth} aria-expanded={open} title={entry.path} {disabled}
          data-drag-source={dragSource} data-drop-target={dropTarget} data-drop-position={dropPosition} data-revealed={revealed} onpointerdown={(event) => startDrag(event, entry)}
          data-selected={selected ? '' : undefined} aria-pressed={selectedFiles ? selected : undefined}
           onclick={(event) => clickRow(event, entry.path, () => browseFolder(entry.path))} oncontextmenu={menu}>
          {#if open}<ChevronDown size={12} />{:else}<ChevronRight size={12} />{/if}
          {@render folderLabel(entry.path, open)}
        </button>
      {/if}
      {/snippet}
      {@render rowActions(entry.path, menu, folderRow)}
      {#if open}
        <div class="tree-branch vault-tree-branch" style:--branch-depth={depth}>
          {@render level(entry.path, depth + 1)}
        </div>
      {/if}
    {:else}
      {@const icon = iconFor?.(entry.path, entry.kind)}
      {#if checkboxes}
        <label class="tree-row tree-file" data-lode-part="tree-row" data-kind="file" data-tree-path={entry.path} data-revealed={revealed} data-selected={selected ? '' : undefined} style:--depth={depth} title={entry.path}>
          {@render selectionCheckbox(entry.path, selected)}
          {#if icon}<ProjectIcon {icon} />{/if}
          <span>{entry.kind === 'note' ? noteTitle(entry.path) : fileName(entry.path)}</span>
          {#if hiddenFolders.has(entry.path)}<EyeOff size={13} aria-label={t('Hidden note')} />{/if}
          {@render rowBadges(entry.path, entry.availableOffline)}
        </label>
      {:else}
        {@const menu = (event: MouseEvent) => oncontextmenu?.(event, entry)}
        {#snippet fileRow()}
        <button class="tree-row tree-file" data-lode-part="tree-row" data-kind="file" data-tree-path={entry.path} data-context-target={contextTarget}
          data-file-kind={entry.kind} data-drop-target={dropPlugin?.path === entry.path ? '' : undefined} data-drop-position={dropPosition}
          data-drag-source={dragSource} data-revealed={revealed} onpointerdown={(event) => startDrag(event, entry)}
          data-active={entry.path === active ? '' : undefined} class:current={entry.path === active} style:--depth={depth}
          data-selected={selected ? '' : undefined} aria-pressed={selectedFiles ? selected : undefined}
          aria-current={entry.path === active ? 'page' : undefined} title={entry.path} {disabled}
          onclick={(event) => clickRow(event, entry.path, () => onselect(entry))} oncontextmenu={menu}>
          {#if icon}<ProjectIcon {icon} />{:else if entry.kind === 'note'}<FileText size={16} />{:else}<Paperclip size={16} />{/if}
          <span>{entry.kind === 'note' ? noteTitle(entry.path) : fileName(entry.path)}</span>
          {#if hiddenFolders.has(entry.path)}<EyeOff size={13} aria-label={t('Hidden note')} />{/if}
          {@render rowBadges(entry.path, entry.availableOffline)}
        </button>
        {/snippet}
        {@render rowActions(entry.path, menu, fileRow)}
      {/if}
    {/if}
{/snippet}

{#snippet level(parent: string, depth: number)}
  {#each rowBatches(byParent.get(parent) ?? []) as batch (batch.key)}
    {#if typeof batch.key === 'number'}
      <div class="tree-row-batch" class:defer-rendering={batch.entries.length === rowsPerBatch}
        class:touch-actions={touch && !checkboxes && !!oncontextmenu} style:--row-count={rowsPerBatch}>
        {#each batch.entries as entry (entry.path)}
          {@render row(entry, depth)}
        {/each}
      </div>
    {:else}
      {@render row(batch.entries[0], depth)}
    {/if}
  {/each}
{/snippet}

<nav class="vault-tree" data-lode-part="file-tree" aria-label={t('Project files')} bind:this={tree} data-dragging={dragging ? '' : undefined}
  oncontextmenu={(event) => {
    if (event.target instanceof Element && !event.target.closest('.tree-row')) onrootmenu?.(event);
  }}>
  {#if onrootmenu}
    <button class="tree-row tree-root" title={rootPath ?? rootName ?? t('Project root')} aria-haspopup="menu" {disabled} data-drop-target={dropFolder === '' || dropPlugin?.path === '' ? '' : undefined}
      data-context-target={contextPath === '' ? '' : undefined} onclick={onrootmenu} oncontextmenu={onrootmenu}>
      <span>{rootName ?? t('Project root')}</span>{@render rowBadges('')}<Ellipsis size={15} />
    </button>
  {/if}
  {@render level('', 0)}
  {#if !entries.length}<p class="muted tree-empty">{t('Empty folder.')}</p>{/if}
</nav>

{#if dragging}
  {@const Icon = dragging.kind === 'folder' ? Folder : dragging.kind === 'note' ? FileText : Paperclip}
  <div class="tree-drag-preview" aria-hidden="true" data-lode-part="file-drag-preview"
    style:left={`${dragPoint.x}px`} style:top={`${dragPoint.y}px`}
    class:show-left={window.innerWidth - dragPoint.x < 220} class:show-above={window.innerHeight - dragPoint.y < 48}>
    <Icon size={16} />
    <span>{dragging.kind === 'note' ? noteTitle(dragging.path) : fileName(dragging.path)}</span>
  </div>
{/if}

<style>
  /* Keep offscreen rows discoverable by Tab, reveal, and range selection. */
  .tree-row-batch {
    --estimated-row-height: max(calc(var(--lode-tree-row-height, 27px) * var(--lode-interface-scale, 1)), calc(26 * var(--lode-ui-unit)));
    --row-gap: var(--lode-tree-gap, 2px);
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--row-gap);
  }
  .tree-row-batch.defer-rendering {
    content-visibility: auto;
    contain-intrinsic-block-size: auto calc(var(--row-count) * (var(--estimated-row-height) + var(--row-gap)) - var(--row-gap));
    overflow-clip-margin: 4px;
  }
  :global(.mobile-workspace) .tree-row-batch {
    --estimated-row-height: max(40px, calc(40 * var(--lode-ui-unit)));
  }
  .tree-row-batch.touch-actions {
    --estimated-row-height: max(44px, calc(44 * var(--lode-ui-unit)));
  }
  .tree-row[data-drop-position='before'] { box-shadow: inset 0 2px var(--accent); }
  .tree-row[data-drop-position='after'] { box-shadow: inset 0 -2px var(--accent); }
  .tree-plugin-badge {
    max-width: 40%;
    padding: 0 0.35rem;
    border: 1px solid var(--line);
    border-radius: 0.3rem;
    color: var(--muted);
    font-size: 0.72rem;
  }
  .tree-plugin-badge.accent { color: var(--accent); }
</style>

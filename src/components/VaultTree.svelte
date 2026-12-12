<script lang="ts">
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import FileText from '@lucide/svelte/icons/file-text';
  import Folder from '@lucide/svelte/icons/folder';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import { SvelteSet } from 'svelte/reactivity';
  import { fileName, noteTitle, parentPath } from '../lib/paths';
  import type { VaultEntry } from '../lib/vault';
  import { folderContains } from '../lib/vault-organization';
  import type { TreeSort } from '../lib/vault-organization';

  let { entries, active, contextPath, disabled, writable, selectedFiles, sort, hiddenFolders, folderNotes, reveal, ontoggleselection, onselect, oncontextmenu, onrootmenu, onmove }: {
    entries: readonly VaultEntry[];
    active: string;
    contextPath?: string;
    disabled: boolean;
    writable: boolean;
    selectedFiles?: ReadonlySet<string>;
    sort: TreeSort;
    hiddenFolders: ReadonlySet<string>;
    folderNotes: boolean;
    reveal: { path: string };
    ontoggleselection: (path: string) => void;
    onselect: (entry: VaultEntry) => void;
    oncontextmenu: (event: MouseEvent, entry: VaultEntry, folder?: { open: boolean; toggle: () => void }) => void;
    onrootmenu: (event: MouseEvent) => void;
    onmove: (entry: VaultEntry, folder: string) => void;
  } = $props();

  const treeDragType = 'application/x-lode-vault-entry';
  const canDrag = $derived(writable && !disabled && !selectedFiles);
  let dragging = $state<VaultEntry>();
  let dropFolder = $state<string>();
  const expanded = new SvelteSet(['Writing']);
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const byParent = $derived.by(() => {
    const tree = new Map<string, VaultEntry[]>();
    for (const entry of entries) {
      const parent = parentPath(entry.path);
      const children = tree.get(parent) ?? [];
      children.push(entry);
      tree.set(parent, children);
    }
    for (const children of tree.values()) children.sort((a, b) => {
      if ((a.kind === 'folder') !== (b.kind === 'folder')) return (a.kind === 'folder' ? 1 : -1) * (sort === 'folders-first' ? -1 : 1);
      return collator.compare(fileName(a.path), fileName(b.path)) * (sort === 'name-desc' ? -1 : 1);
    });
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
  });

  function folderNote(path: string) {
    if (!folderNotes || selectedFiles || !path) return;
    const name = fileName(path);
    return byParent.get(path)?.find((entry) => entry.kind === 'note' && noteTitle(entry.path) === name);
  }

  function toggleFolder(path: string) {
    if (expanded.has(path)) expanded.delete(path);
    else expanded.add(path);
  }

  function startDrag(event: DragEvent, entry: VaultEntry) {
    const transfer = event.dataTransfer;
    if (!canDrag || !transfer) { event.preventDefault(); return; }
    transfer.setData(treeDragType, 'move');
    transfer.effectAllowed = 'move';
    dragging = entry;
  }

  function endDrag() {
    dragging = undefined;
    dropFolder = undefined;
  }

  function treeDropFolder(event: DragEvent) {
    if (!canDrag || !dragging) return;
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tree-path]') : null;
    const folder = row ? (row.dataset.kind === 'folder' ? row.dataset.treePath : undefined) : '';
    if (folder === undefined || folder === parentPath(dragging.path) || dragging.kind === 'folder' && folderContains(dragging.path, folder)) return;
    return folder;
  }

  function dragOver(event: DragEvent) {
    const transfer = event.dataTransfer;
    if (!dragging || !transfer?.types.includes(treeDragType)) return;
    event.preventDefault();
    dropFolder = treeDropFolder(event);
    transfer.dropEffect = dropFolder === undefined ? 'none' : 'move';
  }

  function dragLeave(event: DragEvent) {
    if (!(event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget))) dropFolder = undefined;
  }

  function drop(event: DragEvent) {
    if (!dragging || !event.dataTransfer?.types.includes(treeDragType)) return;
    event.preventDefault();
    const entry = dragging;
    const folder = treeDropFolder(event);
    endDrag();
    if (folder !== undefined) onmove(entry, folder);
  }
</script>

{#snippet folderLabel(path: string, open: boolean)}
  {#if open}<FolderOpen size={16} />{:else}<Folder size={16} />{/if}
  <span>{fileName(path)}</span>
  {#if hiddenFolders.has(path)}<EyeOff size={13} aria-label="Hidden folder" />{/if}
{/snippet}

{#snippet level(parent: string, depth: number)}
  {#each byParent.get(parent) ?? [] as entry (entry.path)}
    {@const contextTarget = entry.path === contextPath ? '' : undefined}
    {@const dragSource = entry.path === dragging?.path ? '' : undefined}
    {#if entry.kind === 'folder'}
      {@const open = expanded.has(entry.path)}
      {@const note = folderNote(entry.path)}
      {@const toggle = () => toggleFolder(entry.path)}
      {@const menu = (event: MouseEvent) => oncontextmenu(event, entry, { open, toggle })}
      {@const dropTarget = entry.path === dropFolder ? '' : undefined}
      {#if note}
        {@const current = !open && note.path === active}
        <div class="tree-row tree-folder-note" data-lode-part="tree-row" data-kind="folder" data-tree-path={entry.path} data-context-target={contextTarget}
          data-drag-source={dragSource} data-drop-target={dropTarget}
          data-active={current ? '' : undefined} class:current style:--depth={depth}>
          <button class="tree-folder-toggle" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${fileName(entry.path)}`}
            {disabled} onclick={toggle} oncontextmenu={menu}>
            {#if open}<ChevronDown size={12} />{:else}<ChevronRight size={12} />{/if}
          </button>
          <button class="tree-folder-label" aria-current={current ? 'page' : undefined} title={note.path}
            {disabled} draggable={canDrag} ondragstart={(event) => startDrag(event, entry)} onclick={() => onselect(note)} oncontextmenu={menu}>
            {@render folderLabel(entry.path, open)}
          </button>
        </div>
      {:else}
        <button class="tree-row" data-lode-part="tree-row" data-kind="folder" data-tree-path={entry.path} data-context-target={contextTarget} style:--depth={depth} aria-expanded={open} title={entry.path} {disabled}
          data-drag-source={dragSource} data-drop-target={dropTarget} draggable={canDrag} ondragstart={(event) => startDrag(event, entry)}
          onclick={toggle} oncontextmenu={menu}>
          {#if open}<ChevronDown size={12} />{:else}<ChevronRight size={12} />{/if}
          {@render folderLabel(entry.path, open)}
        </button>
      {/if}
      {#if open}{@render level(entry.path, depth + 1)}{/if}
    {:else}
      {#if selectedFiles}
        <label class="tree-row tree-file" data-lode-part="tree-row" data-kind="file" data-selected={selectedFiles.has(entry.path) ? '' : undefined} class:current={selectedFiles.has(entry.path)} style:--depth={depth} title={entry.path}>
          <input type="checkbox" checked={selectedFiles.has(entry.path)} {disabled} onchange={() => ontoggleselection(entry.path)} />
          <span>{entry.kind === 'note' ? noteTitle(entry.path) : fileName(entry.path)}</span>
        </label>
      {:else}
        <button class="tree-row tree-file" data-lode-part="tree-row" data-kind="file" data-tree-path={entry.path} data-context-target={contextTarget}
          data-drag-source={dragSource} draggable={canDrag} ondragstart={(event) => startDrag(event, entry)}
          data-active={entry.path === active ? '' : undefined} class:current={entry.path === active} style:--depth={depth}
          aria-current={entry.path === active ? 'page' : undefined} title={entry.path} {disabled}
          onclick={() => onselect(entry)} oncontextmenu={(event) => oncontextmenu(event, entry)}>
          {#if entry.kind === 'note'}<FileText size={16} />{:else}<Paperclip size={16} />{/if}
          <span>{entry.kind === 'note' ? noteTitle(entry.path) : fileName(entry.path)}</span>
        </button>
      {/if}
    {/if}
  {/each}
{/snippet}

<nav class="vault-tree" data-lode-part="file-tree" aria-label="Project files"
  ondragover={dragOver} ondragleave={dragLeave} ondrop={drop} ondragend={endDrag}
  oncontextmenu={(event) => {
    if (writable && !event.defaultPrevented && event.target instanceof Element && !event.target.closest('.tree-row')) onrootmenu(event);
  }}>
  {#if writable}
    <button class="tree-row tree-root" aria-haspopup="menu" {disabled} data-drop-target={dropFolder === '' ? '' : undefined}
      data-context-target={contextPath === '' ? '' : undefined} onclick={onrootmenu} oncontextmenu={onrootmenu}>
      <span>Project root</span><Ellipsis size={15} />
    </button>
  {/if}
  {@render level('', 0)}
  {#if !entries.length}<p class="muted tree-empty">Empty folder.</p>{/if}
</nav>

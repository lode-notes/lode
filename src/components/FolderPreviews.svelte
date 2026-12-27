<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import FolderNoteRow from './FolderNoteRow.svelte';
  import { t } from '../lib/i18n.svelte';
  import { fileName, parentPath } from '../lib/paths';
  import type { VaultEntry } from '../lib/vault';
  import { sortTreeChildren, type FolderSorting, type FolderSort } from '../lib/vault-organization';
  import type { Workspace } from '../lib/workspace.svelte';

  let { folder, rootName, entries, sort, order, model, active, disabled, onopen }: {
    folder: string;
    rootName: string;
    entries: readonly VaultEntry[];
    sort: FolderSort;
    order?: FolderSorting['order'];
    model: Workspace;
    active: string;
    disabled: boolean;
    onopen: (entry: VaultEntry) => void;
  } = $props();

  const notes = $derived.by(() => {
    const children = entries.filter(({ kind, path }) => kind === 'note' && parentPath(path) === folder);
    sortTreeChildren(children, sort, order);
    return children;
  });
  const visible = new SvelteSet<string>();
  const observer = new IntersectionObserver((rows) => {
    for (const row of rows) {
      if (!row.target.isConnected) continue;
      const path = (row.target as HTMLElement).dataset.previewPath!;
      if (row.isIntersecting) visible.add(path);
      else visible.delete(path);
    }
  });

  function observe(row: HTMLElement, path: string) {
    observer.observe(row);
    return { destroy() { observer.unobserve(row); visible.delete(path); } };
  }
</script>

<section id="folder-previews" aria-label={t('Folder previews')}>
  <h2 title={folder || rootName}>{folder ? fileName(folder) : rootName}</h2>
  <ul>
    {#each notes as entry (entry.path)}
      <li data-preview-path={entry.path} use:observe={entry.path}>
        <FolderNoteRow {entry} {model} visible={visible.has(entry.path)} active={entry.path === active} {disabled} {onopen} />
      </li>
    {:else}
      <li class="muted empty">{t('No notes in this folder.')}</li>
    {/each}
  </ul>
</section>

<style>
  section { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  h2 { margin: 0; padding: 7px 8px; border-block-end: 1px solid var(--line); font-size: .85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ul { min-height: 0; margin: 0; padding: 0; overflow: auto; list-style: none; }
  .empty { padding: 8px; font-size: .85rem; }
</style>

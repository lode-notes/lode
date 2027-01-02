<script lang="ts" module>
  export type SyncEntry = { path: string; kind: 'note' | 'folder' | 'attachment'; bytes: number };
</script>

<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  let { entries, disabled, query = $bindable(''), folders = $bindable(), excludedNotes = $bindable(),
    attachments = $bindable(), automaticAttachments = $bindable(), followAttachmentChanges = $bindable() }: {
    entries: SyncEntry[]; disabled: boolean; query: string; folders: string[]; excludedNotes: string[];
    attachments: boolean; automaticAttachments: boolean; followAttachmentChanges: boolean;
  } = $props();

  type Folder = {
    path: string; name: string; children: Folder[]; files: SyncEntry[];
    notes: number; attachments: number;
  };
  type VisibleFolder = { folder: Folder; children: VisibleFolder[]; files: SyncEntry[] };

  function makeFolder(path: string): Folder {
    return { path, name: path.split('/').at(-1)!, children: [], files: [], notes: 0, attachments: 0 };
  }

  function parentPath(path: string) {
    const separator = path.lastIndexOf('/');
    return separator < 0 ? '.' : path.slice(0, separator);
  }

  function makeTree(entries: SyncEntry[]) {
    const root = makeFolder('.');
    const byPath = new Map([[root.path, root]]);
    for (const entry of entries) {
      if (entry.kind === 'folder') byPath.set(entry.path, makeFolder(entry.path));
    }
    for (const folder of byPath.values()) {
      if (folder !== root) byPath.get(parentPath(folder.path))?.children.push(folder);
    }
    for (const entry of entries) {
      if (entry.kind !== 'folder') byPath.get(parentPath(entry.path))?.files.push(entry);
    }
    function count(folder: Folder) {
      folder.notes = folder.files.filter((file) => file.kind === 'note').length;
      folder.attachments = folder.files.length - folder.notes;
      for (const child of folder.children) {
        count(child);
        folder.notes += child.notes;
        folder.attachments += child.attachments;
      }
    }
    count(root);
    return { root, byPath };
  }

  function filterTree(folder: Folder, term: string): VisibleFolder | null {
    const children = folder.children.map((child) => filterTree(child, term)).filter((child) => child !== null);
    const files = folder.files.filter((file) => file.path.toLocaleLowerCase().includes(term));
    return !term || files.length || children.length || (folder.path !== '.' && folder.path.toLocaleLowerCase().includes(term))
      ? { folder, children, files } : null;
  }

  const presets = $derived([
    { id: 'notes', label: t('Notes only'), attachments: false, automatic: false, changes: false,
      detail: t('Attachments on this device stay here.') },
    { id: 'new', label: t('Notes and new attachments'), attachments: true, automatic: true, changes: false,
      detail: t('Upload new attachments from the selected folders automatically. Changes to attachments already in Sync stay on this device.') },
    { id: 'changes', label: t('Also sync attachment moves and deletions'), attachments: true, automatic: true, changes: true,
      detail: t('Upload new attachments automatically. Also send replacements, moves, and moves to Trash for attachments already in Sync.') },
    { id: 'manual', label: t('Choose attachments one at a time'), attachments: true, automatic: false, changes: false,
      detail: t('Use Attachment uploads to choose which attachments to send.') },
    { id: 'manual-changes', label: t('Choose attachments one at a time and sync their changes'), attachments: true, automatic: false, changes: true,
      detail: t('Use Attachment uploads to choose what to send. Also sync replacements, moves, and moves to Trash for attachments already in Sync.') },
  ]);
  let preset = $derived(presets.find((option) => option.attachments === attachments
    && (!attachments || (option.automatic === automaticAttachments && option.changes === followAttachmentChanges))) ?? presets[0]);
  let tree = $derived(makeTree(entries));
  let term = $derived(query.trim().toLocaleLowerCase());
  let visible = $derived(filterTree(tree.root, term));
  let expanded = $state<string[]>([]);
  let selected = $derived(new Set(folders));
  let excluded = $derived(new Set(excludedNotes));
  let notePaths = $derived(new Set(entries.filter((entry) => entry.kind === 'note').map((entry) => entry.path)));
  let missingFolders = $derived(folders.filter((path) => !tree.byPath.has(path)));

  function includesFile(path: string) {
    for (let parent = parentPath(path); parent !== '.'; parent = parentPath(parent)) {
      if (selected.has(parent)) return true;
    }
    return selected.has('.');
  }

  function toggleFolder(path: string, enabled: boolean) {
    folders = path === '.' ? (enabled ? ['.'] : []) : enabled ? [...folders, path] : folders.filter((folder) => folder !== path);
  }

  function toggleExclusion(path: string, keepLocal: boolean) {
    excludedNotes = keepLocal ? [...excludedNotes, path] : excludedNotes.filter((note) => note !== path);
  }
</script>

{#snippet folderCounts(folder: Folder)}
  <span class="muted counts">{folder.notes} {folder.notes === 1 ? 'note' : 'notes'} · {folder.attachments} {folder.attachments === 1 ? 'attachment' : 'attachments'}</span>
{/snippet}

{#snippet contents(branch: VisibleFolder, inherited: boolean)}
  <ul class="folder-tree">
    {#each branch.children as child (child.folder.path)}
      {@const folder = child.folder}
      {@const included = inherited || selected.has(folder.path)}
      {@const open = !!term || expanded.includes(folder.path)}
      {@const hasContents = !!(child.children.length || child.files.length)}
      <li>
        <div class="folder-row">
          {#if hasContents && !term}
            <button class="disclosure" type="button" aria-expanded={open}
              aria-label={t('{action} {name}', { action: open ? t('Collapse') : t('Expand'), name: folder.path })}
              onclick={() => { expanded = open ? expanded.filter((path) => path !== folder.path) : [...expanded, folder.path]; }}>
              <span aria-hidden="true">{open ? '▾' : '▸'}</span>
            </button>
          {:else}
            <span class="disclosure"></span>
          {/if}
          <label class="check" title={folder.path}>
            <input type="checkbox" checked={included} disabled={inherited} onchange={(event) => toggleFolder(folder.path, event.currentTarget.checked)} />
            <span>{folder.name} {@render folderCounts(folder)}</span>
          </label>
        </div>
        {#if hasContents && open}{@render contents(child, included)}{/if}
      </li>
    {/each}
    {#each branch.files as file (file.path)}
      <li class="file-row" title={file.path}>
        {#if file.kind === 'note' && inherited}
          <label class="check">
            <input type="checkbox" checked={excluded.has(file.path)} onchange={(event) => toggleExclusion(file.path, event.currentTarget.checked)} />
            <span>{file.path.split('/').at(-1)} <span class="muted">· {t('Keep on this device')}</span></span>
          </label>
        {:else}
          {file.path.split('/').at(-1)}
          <span class="muted">· {file.kind === 'note'
            ? (inherited ? t('Note') : t('Note outside selected folders'))
            : (inherited ? t('Attachment') : t('Attachment outside selected folders'))}</span>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<label>{t("Search folders and files")}
  <input type="search" placeholder={t('Search by name or path')} bind:value={query} {disabled}
    onkeydown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} />
</label>
<fieldset {disabled}>
  <legend>{t('Folders to sync')}</legend>
  <p class="muted">{t('Selecting a folder includes its subfolders. Choose Entire project to include files outside folders. Counts include all files Lode found in each folder.')}</p>
  <label class="check">
    <input type="checkbox" checked={selected.has('.')} onchange={(event) => toggleFolder('.', event.currentTarget.checked)} />
    <span>{t("Entire project")} {@render folderCounts(tree.root)}</span>
  </label>
  <div class="folder-scroll">
    {#if visible && (visible.children.length || visible.files.length)}
      {@render contents(visible, selected.has('.'))}
    {:else if term}
      <p class="muted" role="status">{t('No folders or files match your search.')}</p>
    {/if}
  </div>
  {#each missingFolders as path (path)}
    <label class="check"><input type="checkbox" checked onchange={() => toggleFolder(path, false)} /> {path}{t("/ (not found)")}</label>
  {/each}
</fieldset>

<fieldset {disabled}>
  <legend>{t("Excluded notes (")}{excludedNotes.length})</legend>
  {#if excludedNotes.length}
    <ul class="exclusions" aria-label={t('Excluded notes')}>
      {#each excludedNotes as path (path)}
        <li>
          <span>{path}{!notePaths.has(path) ? ' (not found)' : includesFile(path) ? '' : ' (outside selected folders)'}</span>
          <button class="secondary" type="button" aria-label={t('Remove exclusion for {path}', { path })} onclick={() => toggleExclusion(path, false)}>{t('Remove exclusion')}</button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">{t('No notes excluded. To keep a note out of Sync, find it above and check “Keep on this device.”')}</p>
  {/if}
</fieldset>

<label>{t("Attachment preset")}
  <select value={preset.id} {disabled} onchange={(event) => {
    const option = presets.find((option) => option.id === event.currentTarget.value);
    if (!option) return;
    attachments = option.attachments;
    automaticAttachments = option.automatic;
    followAttachmentChanges = option.changes;
  }}>
    {#each presets as option (option.id)}
      <option value={option.id}>{option.label}</option>
    {/each}
  </select>
</label>
<p class="muted">{preset.detail}</p>

<style>
  fieldset { min-width: 0; margin: 0; overflow-wrap: anywhere; }
  p { margin: 0.35rem 0; }
  .check { display: flex; align-items: baseline; gap: 0.5rem; }
  .check input { width: auto; min-width: 0; }
  .folder-scroll, .exclusions { max-height: 14rem; overflow: auto; }
  .counts { margin-inline-start: 0.35rem; font-size: 0.85em; }
  .folder-tree { margin: 0; padding-inline-start: 1rem; list-style: none; }
  .folder-row, .exclusions li { display: flex; align-items: baseline; gap: 0.5rem; }
  .disclosure { flex: 0 0 1.5rem; }
  button.disclosure { padding: 0; }
  .file-row { padding-inline-start: 2rem; }
  .exclusions { margin: 0; padding: 0; list-style: none; }
  .exclusions li { justify-content: space-between; margin-block: 0.3rem; }
  .exclusions button { flex-shrink: 0; }
</style>

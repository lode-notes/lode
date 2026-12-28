<script lang="ts">
  import { tick } from 'svelte';
  import ListTree from '@lucide/svelte/icons/list-tree';
  import { t } from '../lib/i18n.svelte';
  import { rankPaletteEntries } from '../lib/commands';
  import type { PaletteEntry } from '../lib/commands';
  import { headingLinkFragments, noteBlocks, noteOutline } from '../lib/markdown';
  import type { ProjectLinkChoice, ProjectLinkFormat } from '../lib/note-insertions';

  let { files, attachments, initialLabel, readNote, oninsert, searchLabelOverride }: {
    files: PaletteEntry[];
    attachments: boolean;
    initialLabel: string;
    readNote: (path: string) => string | undefined | Promise<string | undefined>;
    oninsert: (choice: ProjectLinkChoice) => void;
    searchLabelOverride?: string;
  } = $props();

  let file = $state.raw<PaletteEntry>();
  let location = $state.raw<PaletteEntry>();
  let target = $state<'note' | 'heading' | 'block'>('note');
  let format = $state<ProjectLinkFormat>('markdown');
  let label = $state('');
  let query = $state('');
  let index = $state(0);
  let source = $state<string>();
  let loading = $state(false);
  let loadError = $state('');
  let input: HTMLInputElement | undefined = $state();
  let targetSelect: HTMLSelectElement | undefined = $state();
  let formatSelect: HTMLSelectElement | undefined = $state();

  $effect(() => { label = initialLabel; });

  $effect(() => {
    const path = file?.id;
    const kind = target;
    source = undefined;
    loadError = '';
    loading = Boolean(path && kind !== 'note');
    if (!path || kind === 'note') return;
    let stale = false;
    void Promise.resolve().then(() => readNote(path)).then((markdown) => {
      if (!stale) {
        source = markdown;
        if (markdown === undefined) loadError = t('This note is unavailable.');
      }
    }).catch(() => { if (!stale) loadError = t('Could not read this note.'); })
      .finally(() => { if (!stale) loading = false; });
    return () => { stale = true; };
  });

  const showSearch = $derived(!file || (target !== 'note' && !location));
  const labelPlaceholder = $derived(location?.title || file?.title || '');
  const searchLabel = $derived(!file ? searchLabelOverride ?? (attachments ? t('Search project attachments') : t('Search project notes'))
    : target === 'heading' ? t('Search headings in this note') : t('Search blocks in this note'));
  const entries = $derived.by((): PaletteEntry[] => {
    if (!file) return files;
    if (source === undefined) return [];
    if (target === 'heading') {
      const headings = noteOutline(source);
      const fragments = headingLinkFragments(headings);
      return headings.map(({ level, title }, index) => ({ id: fragments[index], title,
        detail: `H${level} · #${fragments[index]}`, icon: ListTree, run: () => {} }));
    }
    return noteBlocks(source).map(({ id, text }) => ({ id: `^${id}`, title: text || id,
      detail: `^${id}`, icon: ListTree, run: () => {} }));
  });
  const results = $derived(showSearch ? rankPaletteEntries(entries, query).slice(0, 30) : []);
  const highlighted = $derived(Math.min(index, Math.max(results.length - 1, 0)));

  async function choose(entry: PaletteEntry) {
    if (!file && attachments) {
      oninsert({ path: entry.id, format: 'markdown', label: entry.title });
      return;
    }
    if (!file) file = entry;
    else location = entry;
    query = '';
    index = 0;
    await tick();
    if (location) formatSelect?.focus();
    else if (target === 'note') targetSelect?.focus();
    else input?.focus();
  }

  async function changeFile() {
    file = location = undefined;
    query = '';
    index = 0;
    await tick();
    input?.focus();
  }

  async function changeTarget(event: Event & { currentTarget: HTMLSelectElement }) {
    target = event.currentTarget.value as typeof target;
    location = undefined;
    query = '';
    index = 0;
    if (target !== 'note') { await tick(); input?.focus(); }
  }

  function keys(event: KeyboardEvent) {
    if (event.isComposing || !results.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void choose(results[highlighted]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      index = (highlighted + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      void tick().then(() => document.getElementById(`link-target-${index}`)?.scrollIntoView({ block: 'nearest' }));
    }
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (file && (target === 'note' || location)) {
      oninsert({ path: file.id, fragment: location?.id, format, label: label.trim() || labelPlaceholder, customLabel: Boolean(label.trim()) });
    }
  }
</script>

<form class="modal-form" onsubmit={submit}>
  {#if file}
    <div class="target-file">
      <span>{file.id}</span>
      <button type="button" class="secondary" onclick={changeFile}>{t('Change note')}</button>
    </div>
    <label for="project-link-target">{t('Link target')}</label>
    <select id="project-link-target" bind:this={targetSelect} value={target} onchange={changeTarget}>
      <option value="note">{t('Whole note')}</option>
      <option value="heading">{t('Heading')}</option>
      <option value="block">{t('Block')}</option>
    </select>
    {#if location}
      <div class="target-file">
        <span>{location.title} <span class="muted">{location.detail}</span></span>
        <button type="button" class="secondary" onclick={async () => { location = undefined; await tick(); input?.focus(); }}>{target === 'heading' ? t('Change heading') : t('Change block')}</button>
      </div>
    {/if}
  {/if}
  {#if showSearch}
    <input data-link-picker-focus bind:this={input} bind:value={query} oninput={() => index = 0} onkeydown={keys}
      role="combobox" aria-label={searchLabel} placeholder={searchLabel} aria-autocomplete="list" aria-controls="link-target-results"
      aria-expanded="true" aria-activedescendant={results.length ? `link-target-${highlighted}` : undefined} autocomplete="off" />
    <div id="link-target-results" role="listbox" aria-label={searchLabel} class="target-results">
      {#each results as entry, position (entry.id)}
        <button type="button" role="option" tabindex="-1" aria-selected={position === highlighted} id={`link-target-${position}`} onclick={() => choose(entry)}>
          <span>{entry.title}</span><small class="muted">{entry.detail}</small>
        </button>
      {/each}
    </div>
    {#if loadError}<p class="modal-error" role="alert">{loadError}</p>
    {:else if loading}<p role="status">{t('Reading note…')}</p>
    {:else if !results.length && file && target === 'block' && !query}
      <p role="status">{t('This note has no named blocks. Add a block ID such as')} <code>^summary</code> {t('to link to it.')}</p>
    {:else if !results.length}<p role="status">{t('No matches.')}</p>{/if}
  {:else}
    <label for="project-link-format">{t('Format')}</label>
    <select id="project-link-format" bind:this={formatSelect} bind:value={format}>
      <option value="markdown">{t('Markdown link')}</option>
      <option value="wiki">{t('Wiki link')}</option>
      <option value="embed">{t('Wiki embed')}</option>
    </select>
    <label for="project-link-label">{t('Display text')}</label>
    <input id="project-link-label" bind:value={label} placeholder={labelPlaceholder} autocomplete="off" />
    <button type="submit" class="primary">{format === 'embed' ? t('Insert embed') : t('Insert link')}</button>
  {/if}
</form>

<style>
  .target-file { display: flex; align-items: center; justify-content: space-between; gap: 8px; overflow-wrap: anywhere; }
  .target-file button { flex-shrink: 0; }
  .target-results { display: grid; max-height: min(40vh, 240px); overflow: auto; }
  .target-results:empty { display: none; }
  .target-results button { text-align: left; display: grid; width: 100%; gap: 2px; padding: 6px 8px; overflow-wrap: anywhere; }
  .target-results button[aria-selected='true'], .target-results button:hover { background: var(--highlight); }
</style>

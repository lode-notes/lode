<script lang="ts">
  import { t } from '../lib/i18n.svelte';

  import { onDestroy, untrack } from 'svelte';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import Link from '@lucide/svelte/icons/link';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import { encodePath } from '../lib/markdown-file-link';
  import { fileName, noteTitle, parentPath } from '../lib/paths';
  import type { VaultLink } from '../lib/paths';
  import { message } from '../lib/workspace.svelte';
  import type { Workspace } from '../lib/workspace.svelte';
  import type { NoteOccurrence, OccurrenceScan, OutgoingOccurrence } from '../lib/note-links';
  import type { ContextAction } from '../lib/context-menu';

  let { model, disabled, path, mode, block, mentionsRequested = false, onmentionsrequesthandled, contextRow, onjump, onnavigate, onlocalgraph, oncontextmenu }: {
    model: Workspace;
    disabled: boolean;
    path: string;
    mode: 'backlinks' | 'outgoing';
    block?: string;
    mentionsRequested?: boolean;
    onmentionsrequesthandled?: () => void;
    contextRow?: string;
    onjump: (entry: NoteOccurrence) => void;
    onnavigate: (link: VaultLink) => void;
    onlocalgraph?: () => void;
    oncontextmenu: (event: MouseEvent, actions: ContextAction[], entry?: NoteOccurrence | OutgoingOccurrence) => void;
  } = $props();

  const pageSize = 30;
  let limits = $state({ incoming: pageSize, canvases: pageSize, outgoing: pageSize, unresolved: pageSize, mentions: pageSize });
  let refresh = $state(0);
  let loading = $state(true);
  let error = $state('');
  let incoming = $state.raw<Awaited<ReturnType<Workspace['incomingLinks']>>>({ results: [], canvases: [], skipped: 0 });
  let outgoing = $state.raw<OutgoingOccurrence[]>([]);
  const resolved = $derived(outgoing.filter(({ destination, external, project }) => destination || external || project));
  const unresolved = $derived(outgoing.filter(({ destination, external, project }) => !destination && !external && !project));
  let mentionResult = $state.raw<OccurrenceScan<NoteOccurrence>>();
  let searching = $state(false);
  let mentionError = $state('');
  let converting = $state(false);
  let mentionRun: AbortController | undefined;
  const mentionsLabel = $derived(searching ? t('Cancel mention search') : mentionResult ? t('Find mentions again') : t('Find unlinked mentions'));
  const mentionsDisabled = $derived(converting || !searching && (disabled || model.indexing));
  const refreshDisabled = $derived(disabled || loading);

  $effect(() => {
    refresh;
    const selected = path;
    const view = mode;
    if (view === 'backlinks') model.entries;
    const fragment = block;
    loading = true;
    error = '';
    if (model.indexing) return;
    const run = new AbortController();
    untrack(() => { void loadLinks(selected, view, run.signal, fragment); });
    return () => run.abort();
  });

  async function loadLinks(selected: string, view: typeof mode, signal: AbortSignal, fragment?: string) {
    try {
      if (view === 'backlinks') {
        const result = await model.incomingLinks(selected, signal, fragment);
        if (!signal.aborted) incoming = result;
      } else {
        const result = await model.outgoingLinks(selected, signal);
        if (!signal.aborted) outgoing = result;
      }
    } catch (failure) {
      if (!signal.aborted) error = message(failure);
    } finally {
      if (!signal.aborted) loading = false;
    }
  }

  $effect(() => {
    if (mode !== 'backlinks' || block !== undefined || !mentionsRequested || model.busy || model.indexing || converting) return;
    untrack(() => {
      onmentionsrequesthandled?.();
      void findMentions();
    });
  });

  function toggleMentions() {
    if (searching) { mentionRun?.abort(); return; }
    return findMentions();
  }

  async function findMentions() {
    if (searching || model.busy || model.indexing) return;
    const run = new AbortController();
    mentionRun = run;
    searching = true;
    mentionError = '';
    try {
      const result = await model.unlinkedMentions(path, run.signal);
      if (!run.signal.aborted) {
        limits.mentions = pageSize;
        mentionResult = result;
      }
    } catch (failure) {
      if (!run.signal.aborted) mentionError = message(failure);
    } finally { searching = false; }
  }

  function refreshLinks() {
    refresh++;
  }

  async function convert(entry: NoteOccurrence) {
    if (converting || searching || model.busy) return;
    converting = true;
    mentionError = '';
    try {
      await model.convertMention(path, entry);
      mentionResult = mentionResult && { ...mentionResult, results: mentionResult.results.filter((result) => result !== entry) };
      refreshLinks();
      await findMentions();
    } catch (failure) { mentionError = message(failure); }
    finally { converting = false; }
  }

  function openContextMenu(event: MouseEvent, entry?: NoteOccurrence | OutgoingOccurrence) {
    const actions: ContextAction[] = [{ label: t('Refresh links'), disabled: refreshDisabled, run: refreshLinks }];
    if (onlocalgraph) actions.push({ label: t('Open local graph'), disabled: model.busy, run: onlocalgraph });
    if (mode === 'backlinks' && block === undefined) actions.unshift({ label: mentionsLabel, disabled: mentionsDisabled, run: toggleMentions });
    oncontextmenu(event, actions, entry);
  }

  onDestroy(() => mentionRun?.abort());
</script>

{#snippet rows(entries: readonly (NoteOccurrence | OutgoingOccurrence)[], group: keyof typeof limits)}
  <div class="backlink-list">
    {#each entries.slice(0, limits[group]) as entry (JSON.stringify([entry.path, entry.from]))}
      {@const target = 'external' in entry ? entry : undefined}
      {@const title = target ? target.link.target : noteTitle(entry.path)}
      <div class="link-result" data-context-target={contextRow === JSON.stringify([entry.path, entry.from]) ? '' : undefined}>
        <button class="backlink link-occurrence" {disabled} title={t('Jump to occurrence in {path}', { path: entry.path })} onclick={() => onjump(entry)}
          oncontextmenu={(event) => openContextMenu(event, entry)}>
          <span>
            <strong>{title}</strong>
            {#if !target}<small>{parentPath(entry.path) || t('Project root')}</small>
            {:else if target.external}<small>{t("External link")}</small>
            {:else if target.project}<small>{t("Project ·")} {target.project}</small>
            {:else if target.destination}<small>{target.destination}</small>{/if}
            <span class="occurrence-excerpt">{entry.before}<mark>{entry.match}</mark>{entry.after}</span>
          </span>
        </button>
        {#if group === 'mentions'}
          <button class="icon-button small" disabled={disabled || converting || searching} aria-label={t('Link mention in {path}', { path: entry.path })}
            title={t('Link mention')} onclick={() => convert(entry)}><Link size={15} /></button>
        {:else if target && (target.destination || target.external || target.project)}
          <button class="icon-button small" {disabled} aria-label={t('Open {title}', { title: target.destination ? fileName(target.destination) : title })}
            title={t('Open link target')} onclick={() => onnavigate({ ...target.link, from: entry.path })}
            oncontextmenu={(event) => openContextMenu(event, entry)}><ArrowRight size={15} /></button>
        {/if}
      </div>
    {/each}
    {#if entries.length > limits[group]}
      <button class="secondary link-more" onclick={() => limits[group] += pageSize}>{t("Show more (")}{entries.length - limits[group]})</button>
    {/if}
  </div>
{/snippet}

<div class="note-links-toolbar" role="group" aria-label={t('Link actions')} oncontextmenu={(event) => openContextMenu(event)}>
  {#if mode === 'backlinks' && block === undefined}
    <button class="secondary" disabled={mentionsDisabled} onclick={toggleMentions}>
      {mentionsLabel}
    </button>
  {:else if onlocalgraph}
    <button class="secondary" onclick={onlocalgraph}>{t("Local graph")}</button>
  {/if}
  <button class="icon-button small" aria-label={t('Refresh links')} title={t('Refresh links')} disabled={refreshDisabled} onclick={refreshLinks}><RefreshCw size={15} /></button>
</div>
{#if searching}<p class="panel-empty" role="status">{t("Looking for mentions…")}</p>{/if}
{#if mentionError}<p class="panel-empty" role="alert">{mentionError}</p>{/if}
{#if mentionResult}
  <h3 class="link-group-title">{t('Unlinked mentions')}</h3>
  {#if mentionResult.results.length}{@render rows(mentionResult.results, 'mentions')}
  {:else}<p class="panel-empty">{t("No unlinked mentions.")}</p>{/if}
  {#if mentionResult.skipped}<p class="panel-empty">{t("Some project items could not be searched.")}</p>{/if}
{/if}
{#if loading}
  <p class="panel-empty" role="status">{model.indexing ? t('Indexing project…') : t('Loading links…')}</p>
{:else if error}
  <p class="panel-empty" role="alert">{error}</p>
{:else if mode === 'backlinks'}
  {#if mentionResult}<h3 class="link-group-title">{t("Backlinks")}</h3>{/if}
  {#if incoming.results.length}{@render rows(incoming.results, 'incoming')}
  {:else if !incoming.canvases.length}<p class="panel-empty">{t("No backlinks.")}</p>{/if}
  {#if incoming.canvases.length}
    <h3 class="link-group-title">{t('Canvas backlinks')}</h3>
    <div class="backlink-list">
      {#each incoming.canvases.slice(0, limits.canvases) as canvas (canvas)}
        <div class="link-result">
          <button class="backlink link-occurrence" {disabled} title={canvas}
            onclick={() => onnavigate({ target: '/' + encodePath(canvas), wiki: false })}
            oncontextmenu={(event) => openContextMenu(event)}>
            <span><strong>{fileName(canvas)}</strong><small>{parentPath(canvas) || t('Project root')}</small></span>
          </button>
        </div>
      {/each}
      {#if incoming.canvases.length > limits.canvases}
        <button class="secondary link-more" onclick={() => limits.canvases += pageSize}>{t("Show more (")}{incoming.canvases.length - limits.canvases})</button>
      {/if}
    </div>
  {/if}
  {#if incoming.skipped}<p class="panel-empty">{t("Some project items could not be checked.")}</p>{/if}
{:else}
  <h3 class="link-group-title">{t('Outgoing links')}</h3>
  {#if resolved.length}{@render rows(resolved, 'outgoing')}
  {:else}<p class="panel-empty">{t("No resolved links.")}</p>{/if}
  <h3 class="link-group-title">{t('Unresolved links')}</h3>
  {#if unresolved.length}{@render rows(unresolved, 'unresolved')}
  {:else}<p class="panel-empty">{t("No unresolved links.")}</p>{/if}
{/if}

<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { findPattern, textMatchContext, textMatches } from '../lib/find-replace';
  import type { TextReplacement } from '../lib/find-replace';
  import { parentPath } from '../lib/paths';
  import type { SearchMatch } from '../lib/vault-search';
  import { message } from '../lib/workspace.svelte';
  import type { NoteDocument, Workspace } from '../lib/workspace.svelte';
  import type { VaultChange } from '../lib/vault-change';
  import VaultChangeReview from './VaultChangeReview.svelte';
  import { t } from '../lib/i18n.svelte';

  let { model, note, initialText, startAt, onopen, onreplace, onapply }: {
    model: Workspace;
    note?: NoteDocument;
    initialText: string;
    startAt: number;
    onopen: (path: string, match: SearchMatch) => void;
    onreplace: (source: string, edits: TextReplacement[]) => Promise<void>;
    onapply: (change: VaultChange) => void;
  } = $props();

  type Scope = 'note' | 'folder' | 'project';
  let scope = $state<Scope>('project');
  let folder = $state('');
  let subfolders = $state(true);
  let find = $state('');
  let replacement = $state('');
  let matchCase = $state(true);
  let wholeWord = $state(false);
  let regex = $state(false);
  let include = $state('');
  let exclude = $state('');
  let activeFrom = $state(0);
  let result = $state.raw<Awaited<ReturnType<Workspace['findProjectText']>>>();
  let excluded = $state.raw(new Set<string>());
  let working = $state(false);
  let status = $state('');
  let error = $state('');
  let findField: HTMLInputElement;
  let task: AbortController | undefined;

  const folders = $derived(model.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => path).sort());
  const options = $derived({ text: find, matchCase, wholeWord, regex });
  const invalidPattern = $derived.by(() => {
    if (!regex || !find) return false;
    try { findPattern(options); return false; }
    catch { return true; }
  });
  const localMatches = $derived(scope === 'note' && note && !invalidPattern ? [...textMatches(note.draft, options, replacement)] : []);
  const activeIndex = $derived(Math.max(0, localMatches.findIndex(({ from }) => from >= activeFrom)));
  const activeMatch = $derived(note && localMatches.length ? textMatchContext(note.draft, localMatches[activeIndex]) : undefined);
  const plan = $derived(result?.change);
  const chosen = $derived(plan?.updates.filter(({ path }) => !excluded.has(path)) ?? []);
  const total = $derived(result?.matches.reduce((count, item) => count + item.count, 0) ?? 0);
  const disabled = $derived(working || model.busy);
  const canSearch = $derived(!!find && !invalidPattern && !disabled && (scope !== 'folder' || !!folder));

  onMount(() => {
    scope = note ? 'note' : 'project';
    const parent = note ? parentPath(note.active) : '';
    folder = folders.includes(parent) ? parent : (folders[0] ?? '');
    find = initialText;
    activeFrom = startAt;
    findField.focus();
    findField.select();
  });
  onDestroy(() => task?.abort());

  function invalidate() {
    result = undefined;
    status = '';
    error = '';
  }

  function step(direction: number) {
    if (!localMatches.length) return;
    activeFrom = localMatches[(activeIndex + direction + localMatches.length) % localMatches.length].from;
  }

  async function search(preview: boolean) {
    if (!canSearch || scope === 'note') return;
    invalidate();
    excluded = new Set();
    const controller = task = new AbortController();
    working = true;
    try {
      const found = await model.findProjectText({ ...options, include, exclude }, scope === 'folder' ? { folder, subfolders } : undefined,
        controller.signal, preview ? replacement : undefined);
      if (!controller.signal.aborted) result = found;
    } catch (failure) {
      if (!controller.signal.aborted) error = message(failure);
    } finally { working = false; }
  }

  async function replaceNote(all: boolean) {
    if (!note || !activeMatch || disabled) return;
    const source = note.draft;
    const edits = (all ? localMatches : [localMatches[activeIndex]]).filter(({ from, to, insert }) => source.slice(from, to) !== insert);
    if (!edits.length) { status = t('No text would change.'); return; }
    invalidate();
    working = true;
    try {
      await onreplace(source, edits);
      activeFrom = edits[0].from + edits[0].insert.length;
      status = t('Replaced {count} {matches}.', { count: edits.length, matches: edits.length === 1 ? t('match') : t('matches') });
    } catch (failure) { error = message(failure); }
    finally { working = false; }
  }

  async function apply() {
    if (!plan || !chosen.length || disabled) return;
    const change = { ...plan, updates: chosen };
    working = true;
    try {
      await model.applyProjectReplacement(change);
      onapply(change);
    } catch (failure) {
      result = undefined;
      error = message(failure);
    } finally { working = false; }
  }
</script>

<div class="modal-form">
  <form onsubmit={(event) => { event.preventDefault(); if (scope === 'note') step(1); else void search(false); }}>
    <div class="find-fields">
      <label>{t('Find text')}<input bind:this={findField} data-find-replace-query bind:value={find} oninput={invalidate} autocomplete="off" disabled={disabled} aria-invalid={invalidPattern} /></label>
      <label>{t('Replace with')}<input bind:value={replacement} oninput={invalidate} autocomplete="off" disabled={disabled} /></label>
      <label>{t('Look in')}<select aria-label={t('Look in')} bind:value={scope} onchange={invalidate} disabled={disabled}>
        <option value="note" disabled={!note}>{t('Current note')}</option>
        <option value="project">{t('Entire project')}</option>
        <option value="folder" disabled={!folders.length}>{t('Folder')}</option>
      </select></label>
      {#if scope === 'folder'}
        <label>{t('Folder')}<select aria-label={t('Folder')} bind:value={folder} onchange={invalidate} disabled={disabled}>
          {#each folders as path (path)}<option value={path}>{path}</option>{/each}
        </select></label>
      {/if}
    </div>
    <div class="find-options">
      <label><input type="checkbox" bind:checked={matchCase} onchange={invalidate} disabled={disabled} /> {t('Match case')}</label>
      <label><input type="checkbox" bind:checked={wholeWord} onchange={invalidate} disabled={disabled} /> {t('Whole words')}</label>
      <label><input type="checkbox" bind:checked={regex} onchange={invalidate} disabled={disabled} /> {t('Regular expression')}</label>
      {#if scope === 'folder'}
        <label><input type="checkbox" bind:checked={subfolders} onchange={invalidate} disabled={disabled} /> {t('Include subfolders')}</label>
      {/if}
    </div>
    {#if regex}<small class="muted">{t('Capture groups in replacements: $1 or $<name>. Use $$ for a literal dollar sign.')}</small>{/if}
    {#if scope !== 'note'}
      <div class="find-fields">
        <label>{t('Include globs')}<input bind:value={include} oninput={invalidate} placeholder="**/*.md" autocomplete="off" disabled={disabled} /></label>
        <label>{t('Exclude globs')}<input bind:value={exclude} oninput={invalidate} placeholder="Archive/**" autocomplete="off" disabled={disabled} /></label>
      </div>
      <small class="muted">{t('Use comma-separated patterns relative to the project root.')}</small>
    {/if}
    <div class="find-actions">
      {#if scope === 'note'}
        <button type="submit" class="secondary" disabled={disabled || !activeMatch}>{t('Find next')}</button>
        <button type="button" class="secondary" disabled={disabled || !activeMatch} onclick={() => step(-1)}>{t('Find previous')}</button>
        <button type="button" class="secondary" disabled={disabled || !activeMatch} onclick={() => replaceNote(false)}>{t('Replace')}</button>
        <button type="button" class="primary" disabled={disabled || !activeMatch} onclick={() => replaceNote(true)}>{t('Replace all in note')}</button>
      {:else}
        <button type="submit" class="secondary" disabled={!canSearch}>{t('Find all')}</button>
        {#if model.vault}<button type="button" class="primary" disabled={!canSearch} onclick={() => search(true)}>{t('Preview changes')}</button>{/if}
      {/if}
    </div>
  </form>
  {#if invalidPattern || error}<p class="modal-error" role="alert">{invalidPattern ? t('Invalid regular expression.') : error}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if working && scope !== 'note' && !result}<p role="status">{t('Searching notes…')}</p>{/if}
  {#if scope === 'note' && find && !invalidPattern}
    {#if note && activeMatch}
      <p class="muted" role="status">{t("Match")} {activeIndex + 1} {t("of")} {localMatches.length} {t("· Line")} {activeMatch.line}</p>
      <button type="button" class="match" aria-label={t('Go to match')} disabled={disabled} onclick={() => onopen(note.active, activeMatch)}>
        <span>{activeMatch.before}<mark>{activeMatch.text}</mark>{activeMatch.after}</span>
        <small class="muted">{t('Go to match')}</small>
      </button>
    {:else}<p role="status">{t("No matches in this note.")}</p>{/if}
  {:else if plan}
    {#if plan.updates.length}
      <VaultChangeReview change={plan} />
      <fieldset disabled={disabled}>
        <legend>{t('Notes to change')}</legend>
        <div class="find-actions">
          <button class="secondary" onclick={() => excluded = new Set()}>{t('Select all')}</button>
          <button class="secondary" onclick={() => excluded = new Set(plan.updates.map(({ path }) => path))}>{t('Clear selection')}</button>
        </div>
        {#each plan.updates as { path } (path)}
          <label class="choice"><input type="checkbox" checked={!excluded.has(path)} onchange={(event) => {
            const next = new Set(excluded);
            if (event.currentTarget.checked) next.delete(path);
            else next.add(path);
            excluded = next;
          }} />{path}</label>
        {/each}
      </fieldset>
      <button class="primary" disabled={!chosen.length || disabled} onclick={apply}>{t("Apply to")} {chosen.length} {chosen.length === 1 ? 'note' : 'notes'}</button>
    {:else}<p role="status">{t('No notes would change.')}</p>{/if}
  {:else if result}
    <p role="status">{total} {total === 1 ? 'match' : 'matches'} {t("in")} {result.matches.length} {result.matches.length === 1 ? 'note' : 'notes'}.</p>
    {#if result.skipped}<p class="muted">{result.skipped === 1 ? t('1 unreadable folder skipped.') : t('{count} unreadable folders skipped.', { count: result.skipped })}</p>{/if}
    {#if result.matches.length}
      <ul class="match-list" aria-label={t("Matching notes")}>
        {#each result.matches as { path, first, count } (path)}
          <li><button type="button" class="match" disabled={disabled} onclick={() => onopen(path, first)}>
            <strong>{path} <small class="muted">{count} {count === 1 ? 'match' : 'matches'}</small></strong>
            <span>{first.before}<mark>{first.text}</mark>{first.after}</span>
          </button></li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  form, label, fieldset { display: grid; gap: 6px; min-width: 0; }
  .find-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: 10px; }
  .find-fields :is(input, select) { min-width: 0; width: 100%; }
  .find-options, .find-actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .find-options { column-gap: 14px; margin-block: 4px; }
  .find-options label, .choice { display: flex; align-items: baseline; overflow-wrap: anywhere; }
  fieldset, .match-list { max-height: 12rem; overflow: auto; }
  .match-list { display: grid; gap: 4px; list-style: none; margin: 0; padding: 0; }
  .match { display: grid; gap: 2px; padding: 6px 8px; width: 100%; border: 1px solid var(--lode-divider); text-align: start; overflow-wrap: anywhere; }
  .match:hover { background: var(--surface); }
  .match strong { display: flex; gap: 8px; justify-content: space-between; }
  .match small { white-space: nowrap; }
  .match mark { background: color-mix(in srgb, var(--accent) 27%, var(--paper)); color: inherit; }
</style>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import { message } from '../lib/workspace.svelte';
  import type { MarkdownFormatPreview, Workspace } from '../lib/workspace.svelte';
  import type { MarkdownFormatOptions } from '../lib/markdown-quality';

  let { model, paths }: { model: Workspace; paths: readonly string[] } = $props();
  let bullet = $state<MarkdownFormatOptions['bullet']>('-');
  let trimTrailing = $state(true);
  let preview = $state.raw<MarkdownFormatPreview>();
  let reading = $state(false);
  let error = $state('');
  let status = $state('');
  let request: AbortController | undefined;
  const unavailable = $derived(reading || model.busy);

  onDestroy(() => request?.abort());

  function clearPreview() {
    preview = undefined;
    error = status = '';
  }

  async function loadPreview(event: SubmitEvent) {
    event.preventDefault();
    if (unavailable || (!bullet && !trimTrailing)) return;
    clearPreview();
    const task = new AbortController();
    request = task;
    reading = true;
    try {
      const result = await model.previewMarkdownFormatting(paths, { bullet, trimTrailing }, task.signal);
      if (!task.signal.aborted) preview = result;
    } catch (failure) {
      if (!task.signal.aborted) error = message(failure);
    } finally {
      request = undefined;
      if (!task.signal.aborted) reading = false;
    }
  }

  async function apply() {
    if (unavailable || !preview?.updates.length) return;
    error = '';
    try {
      const count = await model.applyMarkdownFormatting(preview);
      status = `Formatted ${count} ${count === 1 ? 'note' : 'notes'}.`;
    } catch (failure) { error = message(failure); }
    finally { preview = undefined; }
  }

  function showWhitespace(source: string) {
    return source.replace(/[ \t]+$/u, (suffix) => suffix.replaceAll(' ', '·').replaceAll('\t', '→'));
  }
</script>

<div class="modal-form markdown-formatting">
  <p class="muted">{paths.length} Markdown {paths.length === 1 ? 'note' : 'notes'} selected.</p>
  <form onsubmit={loadPreview}>
    <fieldset disabled={unavailable}>
      <legend>Formatting</legend>
      <label>Bullet marker
        <select bind:value={bullet} onchange={clearPreview}>
          <option value="-">Dash (-)</option>
          <option value="*">Asterisk (*)</option>
          <option value="+">Plus (+)</option>
          <option value="">Keep current markers</option>
        </select>
      </label>
      <label class="trim"><input type="checkbox" bind:checked={trimTrailing} onchange={clearPreview} /> Remove trailing whitespace</label>
    </fieldset>
    <button type="submit" class="secondary" disabled={unavailable || (!bullet && !trimTrailing)}>Preview changes</button>
  </form>
  {#if reading}<p class="muted" role="status">Checking selected notes…</p>{/if}
  {#if error}<p class="format-error" role="alert">{error}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if preview}
    {@const count = preview.updates.length}
    <p role="status">{count ? `${count} ${count === 1 ? 'note would' : 'notes would'} change.` : 'No formatting changes found.'}</p>
    {#if count}
      <p class="muted">Dots mark trailing spaces; arrows mark tabs. Hard breaks stay.</p>
      <div class="format-diffs">
        {#each preview.updates as update, index (update.path)}
          <details open={index === 0}>
            <summary><strong>{update.path}</strong> <span class="muted">· {update.lines.length} {update.lines.length === 1 ? 'line' : 'lines'}</span></summary>
            <ol>
              {#each update.lines as { line, before, after } (line)}
                <li>
                  <span class="muted">Line {line}</span>
                  <code class="before"><span aria-hidden="true">− </span><span class="visually-hidden">Before </span>{showWhitespace(before)}</code>
                  <code class="after"><span aria-hidden="true">+ </span><span class="visually-hidden">After </span>{showWhitespace(after)}</code>
                </li>
              {/each}
            </ol>
          </details>
        {/each}
      </div>
      <button type="button" class="primary" disabled={unavailable} onclick={apply}>
        {model.busy ? 'Applying changes…' : `Apply to ${count} ${count === 1 ? 'note' : 'notes'}`}
      </button>
    {/if}
  {/if}
</div>

<style>
  form, fieldset { display: grid; gap: .6rem; }
  fieldset label:not(.trim) { display: grid; gap: .25rem; }
  .trim { display: flex; align-items: center; gap: .5rem; }
  .format-diffs { display: grid; gap: .4rem; min-width: 0; }
  details { border: 1px solid var(--line); border-radius: var(--lode-control-radius); overflow-wrap: anywhere; }
  summary { padding: .5rem .65rem; cursor: pointer; }
  ol { display: grid; gap: .6rem; margin: 0; padding: 0 .65rem .65rem; list-style: none; }
  code { display: block; padding-inline: .45rem; white-space: pre-wrap; background: var(--field); }
  .before, .format-error { color: var(--warning); }
  .after { color: var(--accent); }
</style>

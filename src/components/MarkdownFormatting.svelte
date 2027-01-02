<script lang="ts">import { t } from '../lib/i18n.svelte';

  import { onDestroy } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { message } from '../lib/workspace.svelte';
  import type { MarkdownFormatPreview, Workspace } from '../lib/workspace.svelte';
  import { fenceLanguagePattern, markdownFormatRules, type MarkdownFormatOptions } from '../lib/markdown-format-options';

  let { model, paths, options, onOptions }: {
    model: Workspace; paths: readonly string[]; options: MarkdownFormatOptions;
    onOptions: (options: MarkdownFormatOptions) => void;
  } = $props();
  let preview = $state.raw<MarkdownFormatPreview>();
  let reading = $state(false);
  let error = $state('');
  let status = $state('');
  let request: AbortController | undefined;
  const excluded = new SvelteSet<string>();
  const unavailable = $derived(reading || model.busy);
  const hasRules = $derived(!!(options.bullet || options.fenceLanguage) || markdownFormatRules.some(([rule]) => options[rule]));
  const invalidLanguage = $derived(!!options.fenceLanguage && !fenceLanguagePattern.test(options.fenceLanguage));
  const selected = $derived(preview?.updates.filter(({ path }) => !excluded.has(path)) ?? []);

  onDestroy(() => request?.abort());

  function clearPreview(next?: MarkdownFormatOptions) {
    preview = undefined;
    excluded.clear();
    error = status = '';
    if (next) onOptions(next);
  }

  async function loadPreview(event: SubmitEvent) {
    event.preventDefault();
    if (unavailable || !hasRules || invalidLanguage) return;
    clearPreview();
    const task = new AbortController();
    request = task;
    reading = true;
    try {
      const result = await model.previewMarkdownFormatting(paths, options, task.signal);
      if (!task.signal.aborted) preview = result;
    } catch (failure) {
      if (!task.signal.aborted) error = message(failure);
    } finally {
      request = undefined;
      if (!task.signal.aborted) reading = false;
    }
  }

  async function apply() {
    if (unavailable || !preview || !selected.length) return;
    error = '';
    try {
      const count = await model.applyMarkdownFormatting({ vault: preview.vault, updates: selected });
      status = count === 1 ? t('Formatted 1 note.') : t('Formatted {count} notes.', { count });
    } catch (failure) { error = message(failure); }
    finally { preview = undefined; }
  }

  function showWhitespace(source: string) {
    return source.replace(/[ \t]+$/u, (suffix) => suffix.replaceAll(' ', '·').replaceAll('\t', '→'));
  }
</script>

<div class="modal-form markdown-formatting">
  <p class="muted">{paths.length} {t("Markdown")} {paths.length === 1 ? 'note' : 'notes'} {t("selected.")}</p>
  <form onsubmit={loadPreview}>
    <fieldset disabled={unavailable}>
      <legend>{t('Formatting')}</legend>
      <label>{t("Bullet marker")}
        <select value={options.bullet} onchange={(event) => clearPreview({
          ...options, bullet: event.currentTarget.value as MarkdownFormatOptions['bullet'],
        })}>
          <option value="-">{t('Dash (-)')}</option>
          <option value="*">{t('Asterisk (*)')}</option>
          <option value="+">{t('Plus (+)')}</option>
          <option value="">{t('Keep current markers')}</option>
        </select>
      </label>
      {#each markdownFormatRules as [rule, label] (rule)}
        <label class="rule"><input type="checkbox" checked={!!options[rule]}
          onchange={(event) => clearPreview({ ...options, [rule]: event.currentTarget.checked })} /> {label}</label>
      {/each}
      <label>{t("Default code fence language")}
        <input type="text" value={options.fenceLanguage ?? ''} placeholder={t('Keep unlabeled fences')} maxlength="32"
          aria-invalid={invalidLanguage} oninput={(event) => clearPreview({ ...options, fenceLanguage: event.currentTarget.value })} />
      </label>
      {#if invalidLanguage}<p class="format-error">{t("Use letters, numbers, or the symbols _ + . # - and start with a letter or number.")}</p>{/if}
    </fieldset>
    <button type="submit" class="secondary" disabled={unavailable || !hasRules || invalidLanguage}>{t("Preview changes")}</button>
  </form>
  {#if reading}<p class="muted" role="status">{t("Checking selected notes…")}</p>{/if}
  {#if error}<p class="format-error" role="alert">{error}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if preview}
    {@const count = preview.updates.length}
    <p role="status">{count ? count === 1 ? t('1 note would change.') : t('{count} notes would change.', { count }) : t('No formatting changes found.')}</p>
    {#if count}
      <p class="muted">{t('Dots mark trailing spaces and arrows mark trailing tabs.')}</p>
      <div class="format-diffs">
        {#each preview.updates as update, index (update.path)}
          <details open={index === 0}>
            <summary><strong>{update.path}</strong> <span class="muted">· {update.lines.length} {update.lines.length === 1 ? 'change' : 'changes'}</span></summary>
            {#if count > 1}
              <label class="rule include"><input type="checkbox" checked={!excluded.has(update.path)} disabled={unavailable}
                onchange={(event) => event.currentTarget.checked ? excluded.delete(update.path) : excluded.add(update.path)} /> {t("Apply to")} {update.path}</label>
            {/if}
            <ol>
              {#each update.lines as change}
                <li>
                  <span class="muted">{t("Line")} {change.line}</span>
                  {#if change.finalNewline}
                    <code class="after">{t('Add final newline')}</code>
                  {:else}
                    {#if change.before !== undefined}
                      <code class="before"><span aria-hidden="true">− </span><span class="visually-hidden">{t('Before')} </span>{showWhitespace(change.before) || t('(blank line)')}</code>
                    {/if}
                    {#if change.after !== undefined}
                      <code class="after"><span aria-hidden="true">+ </span><span class="visually-hidden">{t('After')} </span>{showWhitespace(change.after) || t('(blank line)')}</code>
                    {/if}
                  {/if}
                </li>
              {/each}
            </ol>
          </details>
        {/each}
      </div>
      <button type="button" class="primary" disabled={unavailable || !selected.length} onclick={apply}>
        {model.busy ? t('Applying changes…') : selected.length === 1 ? t('Apply to 1 note') : t('Apply to {count} notes', { count: selected.length })}
      </button>
    {/if}
  {/if}
</div>

<style>
  form, fieldset { display: grid; gap: .6rem; }
  fieldset label:not(.rule) { display: grid; gap: .25rem; }
  .rule { display: flex; align-items: center; gap: .5rem; }
  .include { padding: 0 .65rem .6rem; }
  .format-diffs { display: grid; gap: .4rem; min-width: 0; }
  details { border: 1px solid var(--line); border-radius: var(--lode-control-radius); overflow-wrap: anywhere; }
  summary { padding: .5rem .65rem; cursor: pointer; }
  ol { display: grid; gap: .6rem; margin: 0; padding: 0 .65rem .65rem; list-style: none; }
  code { display: block; padding-inline: .45rem; white-space: pre-wrap; background: var(--field); }
  .before, .format-error { color: var(--warning); }
  .after { color: var(--accent); }
</style>

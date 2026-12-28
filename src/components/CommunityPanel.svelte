<script lang="ts">
  import { onMount, tick } from 'svelte';
  import DOMPurify from 'dompurify';
  import type { PluginPanelValue, PluginPanelValues, PluginPanelView } from '@lode/plugin-sdk';
  import { message } from '../lib/workspace.svelte';
  import { t } from '../lib/i18n.svelte';

  let { run, onrender }: {
    run: (action: string | null, state: string | null, values: PluginPanelValues, request: AbortController) => Promise<PluginPanelView | null>;
    onrender?: (started: number) => void;
  } = $props();

  let view = $state.raw<PluginPanelView>();
  const frameDocument = $derived.by(() => {
    if (!view?.document) return;
    const { html, css } = view.document;
    const body = DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true, svg: true, mathMl: true },
      FORBID_TAGS: ['style', 'meta', 'form', 'iframe', 'audio', 'video'],
      FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset', 'action', 'formaction', 'ping', 'poster', 'background'],
    });
    const style = (css ?? '').replace(/<\/style/giu, '\\3c /style');
    return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><style>${style}</style>${body}`;
  });
  let pending = $state.raw<AbortController>();
  let values = $state.raw<PluginPanelValues>({});
  let error = $state('');
  let content: HTMLDivElement;

  onMount(() => {
    void activate(null);
    return () => { pending?.abort(); pending = undefined; };
  });

  async function activate(action: string | null) {
    if (pending) return;
    const submitted = action === null ? {} : values;
    const encoder = new TextEncoder();
    if (Object.values(submitted).some((value) => typeof value === 'string' && encoder.encode(value).byteLength > 1024)) {
      error = t('Shorten the text in the panel before submitting (1 KiB per field).');
      return;
    }
    const request = new AbortController();
    pending = request;
    error = '';
    const started = performance.now();
    try {
      const next = await run(action, view?.state ?? null, submitted, request);
      if (pending !== request) return;
      if (!next) throw new Error(t('The panel stopped or timed out.'));
      view = next;
      const initial = new Map<string, PluginPanelValue>();
      for (const block of next.blocks) {
        if (block.type === 'input') initial.set(block.id, block.value ?? '');
        else if (block.type === 'checkbox') initial.set(block.id, block.value ?? false);
        else if (block.type === 'select') initial.set(block.id, block.value ?? block.options[0]);
      }
      values = Object.fromEntries(initial);
      await tick();
      if (pending !== request) return;
      if (action === null) onrender?.(started);
      else content.focus({ preventScroll: true });
    } catch (problem) {
      if (pending === request) error = message(problem);
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  function setValue(id: string, value: PluginPanelValue) {
    values = { ...values, [id]: value };
  }
</script>

<div class="modal-form community-panel" bind:this={content} tabindex="-1">
  {#if pending}
    <p class="muted" role="status">{view ? t('Updating panel…') : t('Opening panel…')}</p>
  {/if}
  {#if error}
    <p class="panel-error" role="alert">{error}</p>
    {#if !view}<button type="button" class="secondary" onclick={() => activate(null)}>{t('Retry')}</button>{/if}
  {/if}
  {#if view}
    {#if frameDocument !== undefined}
      <iframe title={t('Plugin view')} sandbox="" srcdoc={frameDocument}></iframe>
    {/if}
    {#each view.blocks as block}
      {#if block.type === 'heading'}
        <h3>{block.text}</h3>
      {:else if block.type === 'text'}
        <p class="panel-text">{block.text}</p>
      {:else if block.type === 'button'}
        <button type="button" class="secondary" aria-disabled={!!pending} onclick={() => activate(block.action)}>{block.label}</button>
      {:else if block.type === 'list'}
        <ul>{#each block.items as item}<li>{item}</li>{/each}</ul>
      {:else if block.type === 'input'}
        <label>
          {block.label}
          <input type="text" maxlength="1024" disabled={!!pending} value={values[block.id] as string}
            oninput={(event) => setValue(block.id, event.currentTarget.value)} />
        </label>
      {:else if block.type === 'checkbox'}
        <label class="panel-checkbox">
          <input type="checkbox" disabled={!!pending} checked={values[block.id] === true}
            onchange={(event) => setValue(block.id, event.currentTarget.checked)} />
          {block.label}
        </label>
      {:else if block.type === 'select'}
        <label>
          {block.label}
          <select disabled={!!pending} value={values[block.id] as string}
            onchange={(event) => setValue(block.id, event.currentTarget.value)}>
            {#each block.options as option}<option value={option}>{option}</option>{/each}
          </select>
        </label>
      {/if}
    {:else}
      {#if frameDocument === undefined}<p class="muted">{t('Empty panel.')}</p>{/if}
    {/each}
  {/if}
</div>

<style>
  .community-panel { gap: 12px; overflow-wrap: anywhere; }
  h3 { margin: 0; font-size: 1.1rem; }
  .panel-text { white-space: pre-wrap; }
  ul { margin: 0; padding-inline-start: 24px; }
  .panel-checkbox { display: flex; align-items: center; flex-direction: row; gap: 8px; }
  .panel-error { color: var(--danger); }
  iframe { width: 100%; min-height: 16rem; border: 0; background: var(--paper); }
  button[aria-disabled='true'] { opacity: .55; cursor: default; }
</style>

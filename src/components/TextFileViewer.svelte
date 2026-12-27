<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { DelimitedPreview, DelimitedPreviewReply } from '../lib/delimited-preview-worker';
  import { textFileExtension } from '../lib/text-preview';
  import TextSourceViewer from './TextSourceViewer.svelte';
  import WorksheetGrid from './WorksheetGrid.svelte';

  let { name, text }: { name: string; text: string } = $props();
  const extension = $derived(textFileExtension(name));
  const separator = $derived(extension === 'csv' ? ',' : extension === 'tsv' ? '\t' : undefined);
  const sourceText = $derived(text.replace(/^\ufeff/, ''));
  let source = $state(false);
  let table = $state.raw<DelimitedPreview>();
  let unavailable = $state(false);

  $effect(() => {
    const contents = sourceText;
    const delimiter = separator;
    table = undefined;
    unavailable = false;
    if (!delimiter || !contents) return;
    let reader: Worker;
    try {
      reader = new Worker(new URL('../lib/delimited-preview-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      unavailable = true;
      return;
    }
    reader.onmessage = ({ data }: MessageEvent<DelimitedPreviewReply>) => {
      if ('unavailable' in data) unavailable = true;
      else table = data;
      reader.terminate();
    };
    reader.onerror = () => { unavailable = true; reader.terminate(); };
    reader.postMessage({ text: contents, separator: delimiter });
    return () => reader.terminate();
  });
</script>

<section class="text-file-viewer" aria-label={name}>
  {#if separator}
    <div class="text-file-toolbar" role="group" aria-label={t('File view')}>
      <button class="secondary" aria-pressed={!source && !unavailable} disabled={unavailable} onclick={() => source = false}>{t('Grid')}</button>
      <button class="secondary" aria-pressed={source || unavailable} onclick={() => source = true}>{t('Source')}</button>
    </div>
    {#if unavailable}<p role="status">{t('The grid could not be displayed. Showing the source.')}</p>{/if}
  {/if}
  {#if !separator || source || unavailable}
    <TextSourceViewer label={name} text={sourceText} {extension} />
  {:else if !sourceText}
    <p>{t('This file is empty.')}</p>
  {:else if table}
    <WorksheetGrid label={name} {...table} />
  {:else}
    <p role="status">{t('Reading table…')}</p>
  {/if}
</section>

<style>
  .text-file-viewer { display: flex; flex: 1; flex-direction: column; gap: .5rem; min-height: 0; min-width: 0; }
  .text-file-toolbar { display: flex; gap: .5rem; flex-wrap: wrap; }
  button[aria-pressed="true"] { border-color: var(--accent); }
  p { margin: 0; }
</style>

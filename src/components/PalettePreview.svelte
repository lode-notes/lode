<script lang="ts">
  import type { ResultFile, ResultPreview } from '../lib/commands';
  import { mediaTimeCopy } from '../lib/media-time-copy';
  import { fileName } from '../lib/paths';
  import { t } from '../lib/i18n.svelte';

  let { file, query, previewFor }: {
    file: ResultFile;
    query: string;
    previewFor: (file: ResultFile, query: string, signal: AbortSignal) => Promise<ResultPreview | undefined>;
  } = $props();

  let preview = $state<ResultPreview>();
  let loading = $state(false);
  let error = $state('');

  $effect(() => {
    const result = file;
    const term = query;
    const request = new AbortController();
    const { signal } = request;
    let url: string | undefined;
    preview = undefined;
    loading = true;
    error = '';
    const timer = setTimeout(() => {
      void previewFor(result, term, signal).then((value) => {
        url = value && 'url' in value && value.url.startsWith('blob:') ? value.url : undefined;
        if (signal.aborted && url) URL.revokeObjectURL(url);
        if (!signal.aborted) preview = value;
      }).catch((failure) => {
        if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
      }).finally(() => { if (!signal.aborted) loading = false; });
    }, 120);
    return () => {
      clearTimeout(timer);
      request.abort();
      if (url) URL.revokeObjectURL(url);
    };
  });
</script>

<aside class="palette-preview" aria-label={t('Result preview')} aria-busy={loading}>
  <p class="palette-preview-path">{file.path}</p>
  {#if loading}<p>{t('Loading preview…')}</p>
  {:else if error}<p>{error}</p>
  {:else if preview?.kind === 'text'}<p class="palette-excerpt">{preview.text}</p>
  {:else if preview?.kind === 'image'}
    <img alt={fileName(file.path)} src={preview.url} onerror={() => error = t('Could not display the image.')} />
  {:else if preview?.kind === 'audio'}
    <audio use:mediaTimeCopy={file.path} controls preload="metadata" aria-label={fileName(file.path)} src={preview.url}
      onerror={() => error = t('Could not play the audio.')}></audio>
  {:else if preview?.kind === 'video'}
    <!-- svelte-ignore a11y_media_has_caption (Project videos may provide their own embedded captions.) -->
    <video use:mediaTimeCopy={file.path} controls playsinline preload="metadata" aria-label={fileName(file.path)} src={preview.url}
      onerror={() => error = t('Could not play the video.')}></video>
  {:else}<p>{t('No preview available.')}</p>{/if}
</aside>

<style>
  aside { min-width: 0; overflow: auto; padding: 10px 12px; border-inline-start: 1px solid var(--line); color: var(--text); font-size: .82rem; }
  p { margin: 0 0 8px; overflow-wrap: anywhere; }
  .palette-preview-path { color: var(--muted); font-size: .75rem; }
  .palette-excerpt { white-space: pre-wrap; }
  img, video { display: block; max-width: 100%; max-height: 180px; object-fit: contain; }
  audio { width: 100%; }
  @media (max-width: 620px) {
    aside { border-inline-start: 0; border-top: 1px solid var(--line); }
  }
</style>

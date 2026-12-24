<script lang="ts">
  import type { PdfProgress } from '../lib/pdf-file';
  import { t } from '../lib/i18n.svelte';

  let { progress }: { progress: PdfProgress } = $props();
</script>

<label class="pdf-progress">
  {#if progress.phase === 'ocr-setup' || progress.phase === 'ocr'}
    <span>{progress.phase === 'ocr-setup' ? t('Preparing OCR for') : t('Recognizing text on')} {t('page {page} of {total}…', { page: progress.page, total: progress.total })}</span>
    <progress value={progress.page - 1} max={progress.total}></progress>
  {:else if progress.phase === 'extract'}
    <span>{t('Extracting PDF text: {completed} of {total} pages', { completed: progress.completed, total: progress.total })}</span>
    <progress value={progress.completed} max={progress.total}></progress>
  {:else if progress.phase === 'read' && progress.total > 0}
    <span>{t('Reading PDF…')}</span>
    <progress value={progress.loaded} max={progress.total}></progress>
  {:else if progress.phase === 'setup'}
    <span>{t('Preparing the PDF engine…')}</span>
    <progress></progress>
  {:else}
    <span>{t('Opening PDF…')}</span>
    <progress></progress>
  {/if}
</label>

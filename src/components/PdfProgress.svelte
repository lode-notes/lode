<script lang="ts">
  import type { PdfProgress } from '../lib/pdf-file';

  let { progress }: { progress: PdfProgress } = $props();
</script>

<label class="pdf-progress">
  {#if progress.phase === 'ocr-setup' || progress.phase === 'ocr'}
    <span>{progress.phase === 'ocr-setup' ? 'Preparing OCR for' : 'Recognizing text on'} page {progress.page} of {progress.total}…</span>
    <progress value={progress.page - 1} max={progress.total}></progress>
  {:else if progress.phase === 'extract'}
    <span>Extracting PDF text: {progress.completed} of {progress.total} pages</span>
    <progress value={progress.completed} max={progress.total}></progress>
  {:else if progress.phase === 'read' && progress.total > 0}
    <span>Reading PDF…</span>
    <progress value={progress.loaded} max={progress.total}></progress>
  {:else if progress.phase === 'setup'}
    <span>Preparing the PDF engine…</span>
    <progress></progress>
  {:else}
    <span>Opening PDF…</span>
    <progress></progress>
  {/if}
</label>

<script lang="ts">
  import { preparePdfEngine, withPdfDocument } from '../lib/pdf-engine';
  import { pdfByteLimit } from '../lib/pdf-file';
  import type { DesktopVault } from '../lib/vault';

  let { vault, path, number }: { vault: DesktopVault; path: string; number: number } = $props();
  let canvas = $state<HTMLCanvasElement>();
  let pending = $state(true);
  let error = $state('');

  $effect(() => {
    const target = canvas;
    const file = path;
    const pageNumber = number;
    const project = vault;
    if (!target) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending = true;
    error = '';
    void (async () => {
      const engine = await preparePdfEngine(signal, () => {});
      const bytes = await project.readAttachmentWithin(file, pdfByteLimit, signal);
      await withPdfDocument(engine, bytes, signal, async (pdf, stopped, lifetime) => {
        const page = await Promise.race([pdf.getPage(pageNumber), stopped]);
        const size = page.getViewport({ scale: 1 });
        const scale = Math.min(2, 1600 / Math.max(size.width, size.height));
        const viewport = page.getViewport({ scale });
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        const task = page.render({ canvas: target, viewport, background: '#fff' });
        const cancel = () => task.cancel();
        lifetime.addEventListener('abort', cancel, { once: true });
        try { await task.promise; }
        finally { lifetime.removeEventListener('abort', cancel); }
      });
    })().catch((failure) => {
      if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    }).finally(() => {
      if (!signal.aborted) pending = false;
    });
    return () => controller.abort();
  });
</script>

{#if pending}<p role="status">Opening page {number}…</p>{/if}
{#if error}<p role="alert">{error}</p>{/if}
<canvas bind:this={canvas} hidden={pending || Boolean(error)} aria-label={`PDF page ${number}`}></canvas>

<style>
  canvas { max-width: 100%; height: auto; }
</style>

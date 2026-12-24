<script lang="ts">
  import type { PDFDocumentProxy, RenderTask, TextLayer } from 'pdfjs-dist';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import { tick } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import { preparePdfEngine, withPdfDocument } from '../lib/pdf-engine';
  import { pdfByteLimit } from '../lib/pdf-file';
  import { pdfHighlightLimit, pdfHighlightMarkdown, pdfRectangle } from '../lib/pdf-highlight';
  import type { PdfDestination, PdfRectangle } from '../lib/pdf-highlight';
  import type { DesktopVault } from '../lib/vault';

  let { vault, path, destination, scrollPane, oncopy }: {
    vault: DesktopVault;
    path: string;
    destination?: PdfDestination;
    scrollPane?: HTMLDivElement;
    oncopy: (markdown: string) => Promise<void>;
  } = $props();

  type DocumentSession = { pdf: PDFDocumentProxy; TextLayer: typeof TextLayer; lifetime: AbortSignal };
  type Highlight = { rectangles: PdfRectangle[]; quote?: string };
  let session = $state.raw<DocumentSession>();
  let number = $state(1);
  let pageInput = $state<number>();
  let surface = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let textLayer = $state<HTMLDivElement>();
  let size = $state.raw<{ width: number; height: number }>();
  let readyPage = $state(0);
  let documentError = $state('');
  let pageError = $state('');
  let status = $state('');
  let regionMode = $state(false);
  let drag = $state.raw<{ pointer: number; x: number; y: number; rectangle?: PdfRectangle }>();
  let selected = $state.raw<Highlight>();
  let copied = $state.raw<Highlight>();
  const rectangles = $derived(drag?.rectangle ? [drag.rectangle] :
    (regionMode ? selected?.rectangles : undefined) ?? copied?.rectangles ??
    (destination?.page === number ? destination.rectangles : undefined) ?? []);
  const pageCount = $derived(session?.pdf.numPages ?? 0);
  const pageReady = $derived(readyPage === number && !documentError && !pageError);
  const unavailablePage = $derived(Boolean(pageCount && number > pageCount));

  const message = (error: unknown) => error instanceof Error ? error.message : String(error);

  $effect(() => {
    const project = vault;
    const file = path;
    const controller = new AbortController();
    const { signal } = controller;
    session = undefined;
    documentError = '';
    void (async () => {
      const engine = await preparePdfEngine(signal, () => {});
      const bytes = await project.readAttachmentWithin(file, pdfByteLimit, signal);
      await withPdfDocument(engine, bytes, signal, (pdf, _stopped, lifetime) => {
        session = { pdf, TextLayer: engine.pdfjs.TextLayer, lifetime };
        // Keep the PDF worker alive while the viewer is open so page changes reuse the document.
        return new Promise<void>((resolve) => lifetime.addEventListener('abort', () => resolve(), { once: true }));
      });
    })().catch((failure) => {
      if (!signal.aborted) {
        session = undefined;
        documentError = message(failure);
      }
    });
    return () => controller.abort();
  });

  function goToPage(next: number) {
    number = next;
    pageInput = next;
    drag = undefined;
    selected = copied = undefined;
    status = '';
  }

  $effect(() => { goToPage(destination?.page ?? 1); });

  $effect(() => {
    const active = session;
    const pageNumber = number;
    const target = canvas;
    const layer = textLayer;
    const pageSurface = surface;
    if (!active || !target || !layer || !pageSurface) return;
    readyPage = 0;
    pageError = '';
    if (pageNumber > active.pdf.numPages) return;
    let cancelled = false;
    let render: RenderTask | undefined;
    let text: TextLayer | undefined;
    let observer: ResizeObserver | undefined;
    const cancel = () => {
      cancelled = true;
      render?.cancel();
      text?.cancel();
      observer?.disconnect();
    };
    active.lifetime.addEventListener('abort', cancel, { once: true });
    void (async () => {
      const page = await active.pdf.getPage(pageNumber);
      if (cancelled) return;
      const original = page.getViewport({ scale: 1 });
      const scale = Math.min(2, 1600 / Math.max(original.width, original.height));
      const viewport = page.getViewport({ scale });
      size = { width: viewport.width, height: viewport.height };
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);

      const sideways = viewport.rotation % 180 !== 0;
      const updateScale = ([entry]: ResizeObserverEntry[]) => {
        const { width, height } = entry.contentRect;
        layer.style.width = `${sideways ? height : width}px`;
        layer.style.height = `${sideways ? width : height}px`;
        layer.style.setProperty('--total-scale-factor', String(width / viewport.width * scale * viewport.userUnit));
      };
      observer = new ResizeObserver(updateScale);
      observer.observe(pageSurface);
      render = page.render({ canvas: target, viewport, background: '#fff' });
      text = new active.TextLayer({ container: layer, viewport, textContentSource: page.streamTextContent() });
      const [, textAvailable] = await Promise.all([render.promise, text.render().then(() => true, () => false)]);
      if (!cancelled) {
        if (!textAvailable) status = t('Could not load selectable text. You can still select a region.');
        readyPage = pageNumber;
      }
    })().catch((failure) => { if (!cancelled) pageError = message(failure); });
    return () => {
      active.lifetime.removeEventListener('abort', cancel);
      cancel();
    };
  });

  $effect(() => {
    const target = destination;
    const page = number;
    const element = surface;
    const pane = scrollPane;
    if (!element || !pane || !pageReady) return;
    let stale = false;
    void tick().then(() => {
      if (stale) return;
      const mark = target?.page === page && target.rectangles?.length && element.querySelector('.pdf-highlight');
      if (mark) {
        const bounds = mark.getBoundingClientRect();
        pane.scrollTop += bounds.top - pane.getBoundingClientRect().top + (bounds.height - pane.clientHeight) / 2;
      } else pane.scrollTop = 0;
    });
    return () => { stale = true; };
  });

  function readSelection() {
    if (!pageReady || regionMode || !textLayer || !surface) return;
    const selection = document.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!textLayer.contains(range.startContainer) || !textLayer.contains(range.endContainer)) return;
    const quote = selection.toString().replace(/\s+/gu, ' ').trim();
    if (!quote) return;

    const bounds = surface.getBoundingClientRect();
    const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
    const part = document.createRange();
    const rectangles: PdfRectangle[] = [];
    let node: Node | null = walker.currentNode;
    do {
      if (node instanceof Text && range.intersectsNode(node)) {
        const start = node === range.startContainer ? range.startOffset : 0;
        const end = node === range.endContainer ? range.endOffset : node.length;
        if (start === end) continue;
        part.setStart(node, start);
        part.setEnd(node, end);
        for (const { left, top, right, bottom } of part.getClientRects()) {
          const rect = pdfRectangle(bounds, left, top, right, bottom);
          if (rect) rectangles.push(rect);
        }
        if (rectangles.length > pdfHighlightLimit) {
          selected = undefined;
      status = t('Select a shorter passage to copy a highlight.');
          return;
        }
      }
    } while ((node = walker.nextNode()));
    if (rectangles.length) {
      selected = { rectangles, quote };
      status = '';
    }
  }

  function startRegion(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    selected = undefined;
    status = '';
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function moveRegion(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId || !surface) return;
    const { x, y } = drag;
    const { clientX, clientY } = event;
    const rectangle = pdfRectangle(surface.getBoundingClientRect(), Math.min(x, clientX), Math.min(y, clientY),
      Math.max(x, clientX), Math.max(y, clientY));
    drag = { ...drag, rectangle };
  }

  function finishRegion(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    moveRegion(event);
    const rectangle = drag.rectangle;
    if (rectangle) selected = { rectangles: [rectangle] };
    drag = undefined;
  }

  function toggleRegion() {
    const selection = document.getSelection();
    if (selection?.anchorNode && textLayer?.contains(selection.anchorNode)) selection.removeAllRanges();
    regionMode = !regionMode;
    drag = selected = undefined;
    status = regionMode ? t('Drag on the page to select a region.') : '';
  }

  async function copyHighlight() {
    const highlight = selected;
    const page = number;
    if (!pageReady || !highlight) return;
    try {
      await oncopy(pdfHighlightMarkdown(path, page, highlight.rectangles, highlight.quote));
      if (number === page && selected === highlight) {
        copied = highlight;
        status = t('Highlight copied');
      }
    } catch (failure) {
      if (number === page && selected === highlight) status = t('Could not copy highlight. {error}', { error: message(failure) });
    }
  }

  function submitPage(event: SubmitEvent) {
    event.preventDefault();
    openPageInput();
  }

  function openPageInput() {
    if (pageInput !== undefined && Number.isInteger(pageInput) && pageInput >= 1 && pageInput <= pageCount && pageInput !== number) {
      goToPage(pageInput);
    }
  }
</script>

<svelte:document onselectionchange={readSelection} />

<div class="pdf-viewer">
  <div class="pdf-toolbar">
    <form class="pdf-controls" onsubmit={submitPage}>
      <button class="secondary" type="button" aria-label={t('Previous page')} disabled={!pageCount || number <= 1}
        onclick={() => goToPage(Math.min(number - 1, pageCount))}><ChevronLeft size={16} /></button>
      <label>{t('Page')} <input type="number" min="1" max={pageCount || undefined} bind:value={pageInput} disabled={!pageCount}
        onchange={openPageInput} /></label>
      {#if pageCount}<span>{t('of {count}', { count: pageCount })}</span>{/if}
      <button class="secondary" type="button" aria-label={t('Next page')} disabled={!pageCount || number >= pageCount}
        onclick={() => goToPage(number + 1)}><ChevronRight size={16} /></button>
    </form>
    <div class="pdf-controls">
      <button class="secondary" type="button" aria-pressed={regionMode} disabled={!pageReady} onclick={toggleRegion}>{t('Select region')}</button>
      <button class="primary" type="button" disabled={!pageReady || !selected} onclick={copyHighlight}>{t('Copy highlight')}</button>
    </div>
    {#if status}<span class="pdf-status" role="status">{status}</span>{/if}
  </div>
  {#if documentError || pageError}<p role="alert">{documentError || pageError}</p>
  {:else if unavailablePage}<p role="alert">{t('Page {page} is unavailable in this PDF.', { page: number })}</p>
  {:else if !pageReady}<p role="status">{t('Opening page {page}…', { page: number })}</p>{/if}
  {#key number}
    <div class="pdf-page" bind:this={surface} hidden={!pageReady}
      style:--page-width={size ? size.width + 'px' : undefined} style:--page-ratio={size ? size.width / size.height : undefined}>
      <canvas bind:this={canvas} aria-label={t('PDF page {page}', { page: number })}></canvas>
      {#each rectangles as [left, top, right, bottom]}
        <span class="pdf-highlight" aria-hidden="true"
          style:left={left / 100 + '%'} style:top={top / 100 + '%'}
          style:width={(right - left) / 100 + '%'} style:height={(bottom - top) / 100 + '%'}></span>
      {/each}
      <div class="text-layer" bind:this={textLayer} onpointerdown={(event) => {
        if (event.button === 0) selected = undefined;
      }} role="presentation"></div>
      {#if regionMode}
        <div class="region-selector" role="presentation" onpointerdown={startRegion} onpointermove={moveRegion}
          onpointerup={finishRegion} onlostpointercapture={() => { drag = undefined; }}></div>
      {/if}
    </div>
  {/key}
</div>

<style>
  .pdf-viewer { width: 100%; min-width: 0; display: grid; justify-items: center; gap: 12px; }
  .pdf-toolbar {
    position: sticky; top: 0; z-index: 2; align-self: start; justify-self: stretch;
    display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px 14px;
    padding: 6px; background: var(--surface); border-bottom: 1px solid var(--line);
  }
  .pdf-controls { display: flex; align-items: center; gap: 6px; }
  .pdf-controls label { display: flex; align-items: center; gap: 5px; }
  .pdf-controls input { width: 4.5rem; padding: 4px; }
  .pdf-controls [aria-pressed="true"] { background: var(--highlight); color: var(--accent); }
  .pdf-status { text-align: center; }
  .pdf-page {
    position: relative; width: min(100%, var(--page-width)); aspect-ratio: var(--page-ratio);
    overflow: hidden; background: white;
    user-select: none;
  }
  canvas { display: block; width: 100%; height: 100%; position: absolute; inset: 0; }
  .pdf-highlight {
    position: absolute; pointer-events: none; background: rgb(255 204 0 / 38%);
    outline: 1px solid rgb(155 95 0 / 65%);
  }
  .region-selector { position: absolute; inset: 0; cursor: crosshair; touch-action: none; }
  .text-layer {
    position: absolute; inset: 0; transform-origin: 0 0; text-align: initial;
    line-height: 1; letter-spacing: normal; word-spacing: normal;
    -webkit-text-size-adjust: none; text-size-adjust: none; user-select: text;
    --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
  }
  .text-layer:global([data-main-rotation="90"]) { transform: rotate(90deg) translateY(-100%); }
  .text-layer:global([data-main-rotation="180"]) { transform: rotate(180deg) translate(-100%, -100%); }
  .text-layer:global([data-main-rotation="270"]) { transform: rotate(270deg) translateX(-100%); }
  .text-layer :global(:is(span, br)) {
    position: absolute; color: transparent; white-space: pre; cursor: text; transform-origin: 0 0;
    font-size: calc(var(--text-scale-factor) * var(--font-height, 0));
    transform: rotate(var(--rotate, 0deg)) scaleX(var(--scale-x, 1)) scale(calc(1 / var(--min-font-size)));
  }
  .text-layer :global(::selection) { color: transparent; background: rgb(50 119 235 / 32%); }
</style>

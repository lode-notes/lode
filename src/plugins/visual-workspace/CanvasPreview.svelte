<script lang="ts">
  import { renderMarkdown } from '../../lib/markdown';
  import { fileName, isMarkdown, noteTitle, safeRelative } from '../../lib/paths';
  import type { VaultLink } from '../../lib/paths';
  import { imageType } from '../../lib/vault';
  import type { DesktopVault, VaultEntry } from '../../lib/vault';
  import { canvasByteLimit, parseCanvas } from './scene';
  import { canvasEmbedLink } from './canvas-document';
  import SpatialView from './SpatialView.svelte';

  let { path, vault, entries, onopen, onnavigate, onedit, oncopy, embedded = false, fileRevision = 0, onLayout }: {
    path: string; vault: DesktopVault; entries: readonly VaultEntry[];
    onopen: (path: string, subpath?: string) => void; onnavigate: (link: VaultLink) => void;
    onedit?: () => void; oncopy?: (text: string) => void;
    embedded?: boolean; fileRevision?: number; onLayout?: () => void;
  } = $props();

  let canvas = $state.raw<ReturnType<typeof parseCanvas>>();
  let error = $state('');
  let revision = $state(0);
  let exportError = $state('');
  let root = $state<HTMLDivElement>();
  let imagePath = $state('');
  let imageUrl = $state('');
  let imageError = $state('');
  const files = $derived(new Set(entries.flatMap(({ kind, path }) => kind === 'folder' ? [] : [path])));
  const cards = $derived(new Map(canvas?.nodes.map((node) => [node.id, node] as const)));

  $effect(() => {
    const file = path;
    void revision;
    void fileRevision;
    const controller = new AbortController();
    canvas = undefined;
    error = '';
    exportError = '';
    imagePath = '';
    void vault.readCanvas(file, canvasByteLimit, controller.signal).then((source) => {
      if (!controller.signal.aborted) canvas = parseCanvas(source);
    }).catch((failure) => {
      if (!controller.signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    });
    return () => controller.abort();
  });

  $effect(() => { void canvas; void error; onLayout?.(); });

  $effect(() => {
    const source = imagePath;
    const type = imageType(source);
    imageUrl = imageError = '';
    if (!type || !files.has(source)) return;
    let stale = false;
    let url = '';
    void vault.readAttachmentWithin(source, 12 * 1024 * 1024).then((bytes) => {
      if (!stale) imageUrl = url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type }));
    }).catch(() => { if (!stale) imageError = 'Image preview unavailable'; });
    return () => {
      stale = true;
      if (url) URL.revokeObjectURL(url);
    };
  });

  function webLink(value: string) {
    try { return /^https?:$/.test(new URL(value).protocol) && /^https?:\/\//i.test(value); }
    catch { return false; }
  }

  function formatCard(text: string) {
    try { return renderMarkdown(text); }
    catch { return undefined; }
  }

  async function saveCopy() {
    exportError = '';
    try { await vault.exportAttachment(path); }
    catch (failure) { exportError = failure instanceof Error ? failure.message : String(failure); }
  }

  $effect(() => {
    const surface = root;
    if (!surface) return;
    function follow(event: MouseEvent) {
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('.canvas-markdown a') : null;
      if (!anchor) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'auxclick') return;
      const { kind, target } = anchor.dataset;
      if (target && (kind === 'wiki' || kind === 'link')) onnavigate({ wiki: kind === 'wiki', from: path, target });
    }
    surface.addEventListener('click', follow);
    surface.addEventListener('auxclick', follow);
    return () => {
      surface.removeEventListener('click', follow);
      surface.removeEventListener('auxclick', follow);
    };
  });
</script>

<div class="preview" class:embedded bind:this={root}>
  <header>
    <h2>{fileName(path)}</h2>
    {#if embedded}
      <button class="secondary" onclick={() => onopen(path)}>Open canvas</button>
    {:else}
      {#if canvas}<span class="muted">{canvas.nodes.length} cards</span>{/if}
      {#if onedit && canvas}<button class="primary" onclick={onedit}>Edit canvas</button>{/if}
      {#if oncopy}<button class="secondary" onclick={() => oncopy?.(canvasEmbedLink(path))}>Copy embed link</button>{/if}
      <button class="secondary" onclick={() => revision++}>Reload canvas</button>
      <button class="secondary" onclick={saveCopy}>Save a copy</button>
    {/if}
  </header>
  {#if exportError}<p role="alert">{exportError}</p>{/if}
  {#if error}
    <p role="alert">Could not preview canvas. {error}</p>
  {:else if !canvas}
    <p class="muted" role="status">Loading canvas…</p>
  {:else}
    {#if canvas.skipped}<p class="muted" role="status">{canvas.skipped} skipped (invalid or unsupported).</p>{/if}
    {#if canvas.nodes.length}
      <SpatialView label={`${fileName(path)} preview`} nodes={canvas.nodes} edges={canvas.edges} wheelZoom={!embedded}>
        {#snippet card(id)}
          {@const node = cards.get(id)}
          {#if node}
            <div class="canvas-card" class:group={node.type === 'group'} style:--card-color={node.color ?? 'var(--line)'}>
              {#if node.type === 'group'}
                <strong>{node.text || 'Group'}</strong>
              {:else if node.type === 'text'}
                {@const html = formatCard(node.text)}
                <div class="canvas-markdown">{#if html === undefined}{node.text}{:else}{@html html}{/if}</div>
              {:else if node.type === 'file'}
                {@const found = safeRelative(node.text) && files.has(node.text)}
                <small>Project file</small>
                <strong>{isMarkdown(node.text) ? noteTitle(node.text) : fileName(node.text)}{node.subpath ?? ''}</strong>
                {#if found}
                  <div class="actions">
                    <button class="secondary" title={node.text} onclick={() => onopen(node.text, node.subpath)}>Open file</button>
                    {#if imageType(node.text)}
                      <button class="secondary" onclick={() => imagePath = imagePath === node.text ? '' : node.text}>
                        {imagePath === node.text ? 'Hide image' : 'Show image'}
                      </button>
                    {/if}
                  </div>
                  {#if imagePath === node.text}
                    {#if imageUrl}<img src={imageUrl} alt={fileName(node.text)} onerror={() => { imageUrl = ''; imageError = 'Image preview unavailable'; }} />
                    {:else}<small>{imageError || 'Loading image…'}</small>{/if}
                  {/if}
                {:else}<small>File not found in this project</small>{/if}
              {:else}
                <small>Web link</small>
                <strong>{node.text}</strong>
                {#if webLink(node.text)}<button class="secondary" onclick={() => onnavigate({ target: node.text, wiki: false })}>Open link</button>{/if}
              {/if}
            </div>
          {/if}
        {/snippet}
      </SpatialView>
    {:else}<p class="muted">No cards to show.</p>{/if}
  {/if}
</div>

<style>
  .preview { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 12px; }
  .embedded { height: clamp(255px, 39vh, 385px); overflow: hidden; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; }
  .embedded h2 { padding: 0; border: 0; }
  .embedded header button { min-height: 28px; }
  header, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
  header h2 { font-size: 1.05rem; overflow-wrap: anywhere; }
  header h2, p { margin: 0; }
  header button:first-of-type { margin-left: auto; }
  .canvas-card { position: relative; z-index: 2; width: 100%; height: 100%; overflow: hidden; display: flex; flex-direction: column; align-items: flex-start; gap: 6px;
    border: 2px solid var(--card-color); border-radius: 9px; background: var(--surface); padding: 10px; overflow-wrap: anywhere; }
  .canvas-card.group { z-index: 0; background: color-mix(in srgb, var(--card-color) 14%, transparent); }
  .canvas-card strong { max-width: 100%; }
  .canvas-card small { color: var(--muted); }
  .canvas-card img { min-height: 0; max-width: 100%; object-fit: contain; }
  .canvas-markdown { max-width: 100%; }
  .canvas-markdown :global(:first-child) { margin-top: 0; }
</style>

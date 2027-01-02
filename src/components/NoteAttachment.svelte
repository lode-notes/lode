<script lang="ts">
  import { isTauri } from '@tauri-apps/api/core';
  import { t } from '../lib/i18n.svelte';
  import ArrowDownToLine from '@lucide/svelte/icons/arrow-down-to-line';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import { mediaKind } from '../lib/attachments';
  import type { ContextAction } from '../lib/context-menu';
  import { docxByteLimit, isDocx } from '../lib/docx-file';
  import { supportsExternalAttachment } from '../lib/external-attachments';
  import { seekMedia } from '../lib/media-time';
  import { mediaTimeCopy } from '../lib/media-time-copy';
  import { fileName } from '../lib/paths';
  import { pdfByteLimit } from '../lib/pdf-file';
  import type { PdfDestination } from '../lib/pdf-highlight';
  import { decodePreviewText, isTextPreview, textPreviewByteLimit } from '../lib/text-preview';
  import { imageType, isPdf } from '../lib/vault';
  import type { DesktopVault } from '../lib/vault';
  import { searchMatchLabel } from '../lib/vault-search';
  import type { SearchMatch } from '../lib/vault-search';
  import { message } from '../lib/workspace.svelte';
  import { mobileApp } from '../lib/mobile';

  let { path, vault, match, pdfLink, mediaTime, imageRevision, imageActions, onaction, oncopy, onedit, oncontextmenu }: {
    path: string;
    vault: DesktopVault;
    match?: SearchMatch;
    pdfLink?: PdfDestination;
    mediaTime?: { seconds: number };
    imageRevision?: number;
    imageActions?: ContextAction[];
    onaction?: (action: ContextAction) => void;
    oncopy: (markdown: string) => Promise<void>;
    onedit?: (vault: DesktopVault, path: string, text: string, refresh: () => void) => void;
    oncontextmenu: (event: MouseEvent, actions: ContextAction[]) => void;
  } = $props();
  let url = $state('');
  let error = $state('');
  let actionError = $state('');
  let loading = $state(false);
  let text = $state<string>();
  let textLoading = $state(false);
  let textError = $state('');
  let textVersion = $state(0);
  let exportStatus = $state('');
  let pane = $state<HTMLDivElement>();
  let player = $state<HTMLMediaElement>();
  const media = $derived(mediaKind(path));
  const pdf = $derived(isPdf(path));
  const docx = $derived(isDocx(path));
  const spreadsheet = $derived(/\.xlsx$/i.test(path));
  const textPreview = $derived(isTextPreview(path));
  const canOpenExternally = $derived(isTauri() && !mobileApp && !vault.synced && supportsExternalAttachment(path));
  const pdfTarget = $derived(pdfLink ?? (match?.location?.kind === 'pdf' ? { page: match.location.page } : undefined));
  const loadPdf = $derived.by(() => {
    const project = vault;
    const file = path;
    return (signal: AbortSignal) => project.readAttachmentWithin(file, pdfByteLimit, signal);
  });
  const loadDocx = $derived.by(() => {
    const project = vault;
    const file = path;
    return (signal: AbortSignal) => project.readAttachmentWithin(file, docxByteLimit, signal);
  });

  async function openDefaultApp() {
    actionError = '';
    try { await vault.openAttachmentExternally(path); }
    catch (failure) { actionError = message(failure); }
  }

  async function saveCopy() {
    actionError = exportStatus = '';
    try { exportStatus = await vault.exportAttachment(path) ?? ''; }
    catch (failure) { actionError = message(failure); }
  }

  function attachmentContextMenu(event: MouseEvent) {
    oncontextmenu(event, [...(url && !media ? imageActions ?? [] : []), { label: t('Save a copy'), run: saveCopy }]);
  }

  function seek(element: HTMLMediaElement) {
    seekMedia(element, mediaTime?.seconds ?? (match?.location?.kind === 'transcript' ? match.location.seconds : undefined));
  }

  $effect(() => { if (player) seek(player); });

  $effect(() => {
    void textVersion;
    text = undefined;
    textError = '';
    textLoading = textPreview;
    if (!textPreview) return;
    const controller = new AbortController();
    const { signal } = controller;
    void vault.readAttachmentWithin(path, textPreviewByteLimit, signal).then((bytes) => {
      if (signal.aborted) return;
      text = decodePreviewText(bytes);
      if (text === undefined) textError = t('This file is not UTF-8 text.');
    }).catch((failure) => {
      if (!signal.aborted) textError = message(failure);
    }).finally(() => {
      if (!signal.aborted) textLoading = false;
    });
    return () => controller.abort();
  });

  $effect(() => {
    const file = path;
    const playable = media;
    const image = imageType(file);
    if (image) void imageRevision;
    const load = playable ? vault.media(file) : image ? vault.image(file) : undefined;
    url = '';
    error = '';
    actionError = '';
    exportStatus = '';
    loading = Boolean(load);
    if (!load) return;
    let stale = false;
    let objectUrl = '';
    void load.then((value) => {
      if (value.startsWith('blob:')) objectUrl = value;
      if (stale && objectUrl) URL.revokeObjectURL(objectUrl);
      if (!stale) url = value;
    }).catch((failure) => {
      if (!stale) error = message(failure);
    }).finally(() => {
      if (!stale) loading = false;
    });
    return () => {
      stale = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  });
</script>

<div class="attachment-pane" class:pdf-attachment={pdf} class:spreadsheet-attachment={spreadsheet} class:text-attachment={textPreview || docx}
  bind:this={pane} role="presentation" tabindex="-1" oncontextmenu={attachmentContextMenu}>
  {#if match?.location}
    <p class="search-passage"><strong>{searchMatchLabel(match, t)}</strong> {match.before}<mark>{match.text}</mark>{match.after}</p>
  {/if}
  {#if pdf}
    {#await import('./PdfViewer.svelte')}
      <p role="status">{t('Opening PDF…')}</p>
    {:then { default: PdfViewer }}
      <PdfViewer {path} loadBytes={loadPdf} destination={pdfTarget} scrollPane={pane} {oncopy} />
    {:catch}
      <p role="alert">{t('Could not load the PDF viewer.')}</p>
    {/await}
  {:else if docx}
    {#await import('./DocxViewer.svelte')}
      <p role="status">{t('Opening Word document…')}</p>
    {:then { default: DocxViewer }}
      <DocxViewer name={fileName(path)} loadBytes={loadDocx} />
    {:catch}
      <p role="alert">{t('Could not load the Word document viewer.')}</p>
    {/await}
  {:else if spreadsheet}
    {#await import('./SpreadsheetViewer.svelte')}
      <p role="status">{t('Opening workbook…')}</p>
    {:then { default: SpreadsheetViewer }}
      <SpreadsheetViewer {vault} {path} />
    {:catch}
      <p role="alert">{t('Could not load the spreadsheet viewer.')}</p>
    {/await}
  {:else if textPreview}
    {#if textLoading}
      <p role="status">{t('Opening text preview…')}</p>
    {:else if text !== undefined}
      {#await import('./TextFileViewer.svelte')}
        <p role="status">{t('Opening text preview…')}</p>
      {:then { default: TextFileViewer }}
        {#key path}<TextFileViewer name={fileName(path)} {text} />{/key}
      {:catch}
        <p role="alert">{t('Could not load the text viewer.')}</p>
      {/await}
    {:else if textError}
      <div class="empty-state"><Paperclip size={30} /><h1>{fileName(path)}</h1><p role="alert">{textError}</p></div>
    {/if}
  {:else if url && media}
    <div class="empty-state"><h1>{fileName(path)}</h1></div>
    {#if media === 'audio'}
      <audio bind:this={player} use:mediaTimeCopy={path} controls preload="metadata" src={url} aria-label={fileName(path)}
        onloadedmetadata={(event) => seek(event.currentTarget)} onerror={() => { error = t('Could not play audio.'); }}></audio>
    {:else}
      <!-- svelte-ignore a11y_media_has_caption (The vault supplies the video and any embedded captions.) -->
      <video bind:this={player} use:mediaTimeCopy={path} controls playsinline preload="metadata" src={url} aria-label={fileName(path)}
        onloadedmetadata={(event) => {
          event.currentTarget.classList.toggle('audio-only', event.currentTarget.videoWidth === 0);
          seek(event.currentTarget);
        }}
        onerror={() => { error = t('Could not play video.'); }}></video>
    {/if}
  {:else if url}<img src={url} alt={fileName(path)} />
  {:else}<div class="empty-state"><Paperclip size={30} /><h1>{fileName(path)}</h1><p>{loading ? t('Loading attachment…') : t('Project attachment')}</p></div>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if actionError}<p role="alert">{actionError}</p>{/if}
  {#if exportStatus}<p role="status">{exportStatus}</p>{/if}
  <div class="recovery-actions">
    {#if onedit && textPreview && text !== undefined && !textLoading && !vault.synced}
      {@const source = text}
      <button class="primary" onclick={() => onedit?.(vault, path, source, () => { textVersion += 1; })}>{t('Edit source')}</button>
    {/if}
    {#if canOpenExternally}
      <button class={pdf ? 'primary' : 'secondary'} onclick={openDefaultApp}><ExternalLink size={16} /> {t('Open in default app')}</button>
    {/if}
    {#if url && !media}
      {#each imageActions ?? [] as action}
        <button class="secondary" disabled={action.disabled} onclick={() => onaction?.(action)}>{action.label}</button>
      {/each}
    {/if}
    <button class="secondary" onclick={saveCopy}><ArrowDownToLine size={16} /> {t('Save a copy')}</button>
  </div>
</div>

<style>
  .text-attachment { display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
  .text-attachment .recovery-actions { align-self: center; }
  .search-passage { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .search-passage strong { margin-inline-end: .4em; }
  mark { background: var(--highlight-mark, #e9b84e70); color: var(--text); }
</style>

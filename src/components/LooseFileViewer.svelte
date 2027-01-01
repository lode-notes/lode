<script module lang="ts">
  export interface ProjectDocument { root: string; relative: string }
  export interface OpenProjectWindow { root: string; label: string; name: string }
  export interface FilePickerState { recent: string[]; projects: OpenProjectWindow[] }
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import DOMPurify from 'dompurify';
  import { confirm } from '../lib/confirm-dialog';
  import { docxByteLimit, isDocx } from '../lib/docx-file';
  import { t } from '../lib/i18n.svelte';
  import { renderMarkdownMarkup } from '../lib/markdown';
  import { fileName, portableProjectPath } from '../lib/paths';
  import { pdfByteLimit } from '../lib/pdf-file';
  import { emptyMarkdownSyntax, withMarkdownSyntax } from '../lib/plugin-markdown';
  import { decodePreviewText, isTextPreview, textFileExtension, textPreviewByteLimit } from '../lib/text-preview';
  import { OutsideEdit, type DesktopVault } from '../lib/vault';
  import { diskText, editorText, message, type Workspace } from '../lib/workspace.svelte';
  import type TextSourceViewer from './TextSourceViewer.svelte';

  type LooseFile = { path?: string; name: string } & (
    { kind: 'markdown' | 'text'; text: string } | { kind: 'image'; url: string } |
    { kind: 'pdf'; source?: File } | { kind: 'docx'; source?: File } | { kind: 'external' }
  );
  type OpenResult = LooseFile | { project: ProjectDocument } | { forwarded: true };
  type OpenRequest = { action: 'pick'; title: string } | { action: 'recent'; path: string } | { action: 'launch' | 'reload' };
  let { model, openProject, routeProject, onopen, mobile = false, standalone = false, systemPdfViewer = false }: {
    model?: Workspace;
    openProject?: () => Promise<void>;
    routeProject?: (project: ProjectDocument) => Promise<boolean>;
    onopen?: () => void;
    mobile?: boolean;
    standalone?: boolean;
    systemPdfViewer?: boolean;
  } = $props();
  const skipConfirmationKey = 'lode.loose-file.skip-edit-confirmation';
  const widthKey = 'lode.loose-file.full-width';
  const sizeKey = 'lode.loose-file.text-size';
  const sizes = ['14px', '16px', '18px', '20px', '24px', '28px'];
  let fullWidth = $state(localStorage.getItem(widthKey) !== 'false');
  let textSize = $state(sizes.find(size => size === localStorage.getItem(sizeKey)) ?? '');
  let skipConfirmation = $state(false);
  let dialog: HTMLDialogElement;
  let picker = $state<HTMLInputElement>();
  let imageUrl: string | undefined;
  let content = $state<HTMLElement>();
  let file = $state.raw<LooseFile>();
  let draft = $state('');
  let textEditor = $state<TextSourceViewer>();
  let textDirty = $state(false);
  let sourceVersion = $state(0);
  let projectText = $state.raw<{ vault: DesktopVault; path: string; refresh: () => void }>();
  let editing = $state(false);
  let confirming = $state(false);
  let remember = $state(false);
  let importing = $state(false);
  let folder = $state('');
  let name = $state('');
  let error = $state('');
  let status = $state('');
  let busy = $state(false);
  let changedOutside = $state(false);
  let launchPending = false;
  let startup: Promise<unknown> = Promise.resolve();
  const original = $derived(file?.kind === 'text' || file?.kind === 'markdown' ? file.text : undefined);
  const dirty = $derived(file?.kind === 'text' ? textDirty : original !== undefined && draft !== editorText(original));
  const folders = $derived(model?.entries.filter(({ kind, path }) => kind === 'folder' && portableProjectPath(path))
    .map(({ path }) => path).sort((a, b) => a.localeCompare(b)) ?? []);
  const preview = $derived(file?.kind === 'markdown' && !editing ? renderPreview(file.text) : '');

  function renderPreview(text: string) {
    const markup = withMarkdownSyntax(emptyMarkdownSyntax, () => renderMarkdownMarkup(editorText(text)));
    return DOMPurify.sanitize(markup, {
      ALLOWED_TAGS: ['b', 'blockquote', 'br', 'code', 'dd', 'del', 'div', 'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4',
        'h5', 'h6', 'hr', 'i', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 's', 'small', 'span', 'strong', 'sub', 'sup',
        'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul'],
      ALLOWED_ATTR: ['colspan', 'rowspan', 'start'],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
    });
  }

  onMount(() => {
    if (mobile) return releaseImage;
    skipConfirmation = localStorage.getItem(skipConfirmationKey) === 'true';
    let disposed = false;
    let stop: (() => void) | undefined;
    const window = getCurrentWindow();
    const listeners: (() => void)[] = [];
    if (standalone) {
      for (const listener of [
        window.onCloseRequested((event) => { event.preventDefault(); void close(); }),
        window.listen('tray-quit-requested', () => { void close(); }),
      ]) {
        void listener.then((unlisten) => {
          if (disposed) unlisten();
          else listeners.push(unlisten);
        }).catch(() => {});
      }
      startup = load({ action: 'launch' });
    } else {
      const requested = () => {
        if (disposed) return;
        launchPending = true;
        return checkLaunch();
      };
      startup = window.listen('loose-file-requested', requested).then((unlisten) => {
        if (disposed) unlisten();
        else {
          stop = unlisten;
          return requested();
        }
      }).catch(() => {});
    }
    return () => {
      disposed = true;
      stop?.();
      for (const unlisten of listeners) unlisten();
    };
  });

  function checkLaunch() {
    if (!model?.busy && !busy && !dialog.open && launchPending) {
      launchPending = false;
      return load({ action: 'launch' });
    }
  }

  $effect(() => {
    if (!model?.busy && launchPending) queueMicrotask(checkLaunch);
  });

  export function openQueuedFiles() {
    launchPending = true;
    return checkLaunch();
  }

  export async function openedAtStartup() {
    await startup;
    return dialog.open;
  }

  export function pick() {
    if (mobile) {
      if (!busy && !dialog.open) picker?.click();
      return;
    }
    return load({ action: 'pick', title: t('Open file') });
  }

  export function openRecent(path: string) {
    return load({ action: 'recent', path });
  }

  export function editProjectText(vault: DesktopVault, path: string, text: string, refresh: () => void) {
    if (busy || dialog.open || model?.busy || vault.synced || !isTextPreview(path)) return;
    projectText = { vault, path, refresh };
    editing = true;
    error = '';
    showFile({ kind: 'text', name: fileName(path), path, text });
  }

  function releaseImage() {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = undefined;
  }

  async function readPickedFile(event: Event & { currentTarget: HTMLInputElement }) {
    const selected = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!selected || busy || dialog.open) return;
    busy = true;
    error = '';
    try {
      showFile(await mobilePreview(selected));
    } catch (issue) {
      error = message(issue);
      dialog.showModal();
    } finally {
      busy = false;
    }
  }

  async function mobilePreview(selected: File): Promise<LooseFile> {
    const name = selected.name;
    const unsupported: LooseFile = { name, kind: 'external' };
    if (/\.pdf$/i.test(name) || selected.type === 'application/pdf') return { name, kind: 'pdf', source: selected };
    if (isDocx(name)) return { name, kind: 'docx', source: selected };
    const markdown = /\.(md|markdown)$/i.test(name);
    if (markdown || isTextPreview(name)) {
      if (selected.size > textPreviewByteLimit) return unsupported;
      const text = decodePreviewText(await selected.arrayBuffer());
      return text === undefined ? unsupported : { name, kind: markdown ? 'markdown' : 'text', text };
    }
    if (selected.size > 16 * 1024 * 1024 || !/\.(jpe?g|png|webp|gif)$/i.test(name)) return unsupported;
    const bytes = await selected.arrayBuffer();
    const header = String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength)));
    let mime: string;
    if (header.startsWith('\xff\xd8\xff')) mime = 'image/jpeg';
    else if (header.startsWith('\x89PNG\r\n\x1a\n')) mime = 'image/png';
    else if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) mime = 'image/gif';
    else if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') mime = 'image/webp';
    else return unsupported;
    imageUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
    return { name, kind: 'image', url: imageUrl };
  }

  function pdfLoader(pdf: LooseFile & { kind: 'pdf' }) {
    return async (signal: AbortSignal) => {
      signal.throwIfAborted();
      if (pdf.source && pdf.source.size > pdfByteLimit) throw new Error(t('Choose a PDF no larger than 100 MiB.'));
      const bytes = pdf.source ? await pdf.source.arrayBuffer()
        : await invoke<ArrayBuffer | number[]>('read_loose_pdf', { path: pdf.path });
      signal.throwIfAborted();
      return Array.isArray(bytes) ? Uint8Array.from(bytes) : bytes;
    };
  }

  function docxLoader(docx: LooseFile & { kind: 'docx' }) {
    return async (signal: AbortSignal) => {
      signal.throwIfAborted();
      if (docx.source && docx.source.size > docxByteLimit) throw new Error(t('Choose a Word document no larger than 25 MiB.'));
      const bytes = docx.source ? await docx.source.arrayBuffer()
        : await invoke<ArrayBuffer | number[]>('read_loose_docx', { path: docx.path });
      signal.throwIfAborted();
      return Array.isArray(bytes) ? Uint8Array.from(bytes) : bytes;
    };
  }

  async function discard() {
    return !dirty || await confirm(projectText ? t('Discard the unsaved changes to this attachment?') : t('Discard the unsaved changes to this loose file?'), {
      title: t('Unsaved changes'), kind: 'warning', okLabel: t('Discard changes'), cancelLabel: t('Cancel'),
    });
  }

  export async function canCloseWindow() {
    if (busy) return false;
    busy = true;
    try { return await discard(); }
    finally { busy = false; }
  }

  function showFile(next: LooseFile, reloading = false) {
    file = next;
    draft = next.kind === 'text' || next.kind === 'markdown' ? editorText(next.text) : '';
    textDirty = false;
    sourceVersion += 1;
    if (next.kind !== 'text' && next.kind !== 'markdown') editing = false;
    name = next.name.replace(/\.(?:md|markdown)$/i, '');
    if (!portableProjectPath(`${name}.md`)) name = t('Imported note');
    if (!reloading) folder = '';
    changedOutside = confirming = importing = false;
    status = '';
    if (standalone) void getCurrentWindow().setTitle(`${next.name} — Lode`).catch(() => {});
    if (!dialog.open) dialog.showModal();
  }

  async function load(request: OpenRequest) {
    const { action } = request;
    if (busy || (action !== 'reload' && dialog.open)) return false;
    busy = true;
    try {
      if (action === 'reload' && !await discard()) return false;
      error = '';
      if (action === 'reload' && projectText && file?.kind === 'text') {
        const { vault, path, refresh } = projectText;
        const text = decodePreviewText(await vault.readAttachmentWithin(path, textPreviewByteLimit));
        if (text === undefined) throw new Error(t('This file is not UTF-8 text.'));
        showFile({ ...file, text }, true);
        refresh();
        return true;
      }
      let next = await invoke<OpenResult | null>('loose_file', { request });
      if (!next) return false;
      if (action === 'launch' && !standalone) launchPending = true; // Check for the next queued file after closing.
      if ('forwarded' in next) {
        onopen?.();
        return true;
      }
      if ('project' in next) {
        if (await routeProject?.(next.project)) {
          await invoke('loose_file', { request: { action: 'close' } });
          return true;
        }
        next = await invoke<LooseFile | null>('loose_file', { request: { action: 'preview' } });
        if (!next) return false;
      }
      if (action !== 'reload') {
        await invoke('loose_file', { request: { action: 'remember' } }).catch(() => {});
        onopen?.();
        if (next.kind === 'pdf' && systemPdfViewer) {
          try {
            await invoke('loose_file', { request: { action: 'openDefault' } });
            await invoke('loose_file', { request: { action: 'close' } }).catch(() => {});
            return true;
          } catch (issue) { error = message(issue); }
        }
      }
      showFile(next, action === 'reload');
      return true;
    } catch (issue) {
      error = message(issue);
      if (!dialog.open) dialog.showModal();
      if (action === 'launch' && !standalone) launchPending = true;
      return false;
    } finally {
      busy = false;
      checkLaunch();
    }
  }

  async function close() {
    if (busy) return;
    busy = true;
    try {
      if (!await discard()) return;
      if (standalone) {
        await getCurrentWindow().destroy();
        return;
      }
      if (!mobile && !projectText) await invoke('loose_file', { request: { action: 'close' } });
      dialog.close();
      releaseImage();
      file = undefined;
      projectText = undefined;
      draft = status = error = '';
      editing = confirming = remember = importing = changedOutside = textDirty = false;
    } catch (issue) { error = message(issue); }
    finally { busy = false; checkLaunch(); }
  }

  function enableEditing() {
    if (remember) {
      localStorage.setItem(skipConfirmationKey, 'true');
      skipConfirmation = true;
    }
    if (file?.kind === 'text') draft = editorText(file.text);
    confirming = remember = false;
    editing = true;
  }

  async function backToPreview() {
    if (busy) return;
    if (changedOutside) {
      if (await load({ action: 'reload' })) editing = false;
      return;
    }
    busy = true;
    try {
      if (await discard()) editing = textDirty = false;
    } finally { busy = false; }
  }

  function showSaveConflict() {
    changedOutside = true;
    error = t('The original changed outside Lode. Copy your draft before reloading if you want to keep it.');
  }

  async function save() {
    if (!file || (file.kind !== 'text' && file.kind !== 'markdown') || !editing || !dirty || busy || changedOutside) return;
    const contents = file.kind === 'text' ? textEditor?.getText() : draft;
    if (contents === undefined) return;
    status = error = '';
    const text = diskText(contents, file.text).replace(/[\uD800-\uDFFF]/gu, '\uFFFD');
    if (file.kind === 'text' && (text.includes('\0') || new TextEncoder().encode(text).byteLength > textPreviewByteLimit)) {
      error = t('Save as UTF-8 text without NUL characters, up to 2 MiB.');
      return;
    }
    busy = true;
    try {
      if (projectText) {
        await projectText.vault.saveChangeText(projectText.path, file.text, text);
        projectText.refresh();
      } else if (!await invoke<boolean>('save_loose_file', { previous: file.text, text })) {
        showSaveConflict();
        return;
      }
      file = { ...file, text };
      if (file.kind === 'text') textEditor?.markSaved(editorText(text));
      else draft = editorText(text);
      status = t('Saved to the original file.');
    } catch (issue) {
      if (issue instanceof OutsideEdit) showSaveConflict();
      else error = message(issue);
    }
    finally { busy = false; }
  }

  async function importCopy(event: SubmitEvent) {
    event.preventDefault();
    if (file?.kind !== 'markdown' || !model?.vault || busy || model.busy) return;
    busy = true;
    status = error = '';
    try {
      const { path } = await model.importLooseMarkdown(model.vault, folder, name, file.text);
      importing = false;
      status = t('Imported a copy to {path}.', { path });
    } catch (issue) { error = message(issue); }
    finally { busy = false; }
  }

  async function openDefault() {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await invoke('loose_file', { request: { action: 'openDefault' } });
    } catch (issue) { error = message(issue); }
    finally { busy = false; }
  }

  async function detach() {
    if (busy || dirty) return;
    busy = true;
    error = '';
    try {
      await invoke('loose_file', { request: { action: 'detach' } });
    } catch (issue) {
      error = message(issue);
      return;
    } finally { busy = false; }
    await close();
  }
</script>

{#if mobile}
  <!-- Let providers show Markdown files even if they report a generic MIME type. -->
  <input type="file" hidden bind:this={picker} onchange={readPickedFile} />
{/if}
<dialog class="loose-file-viewer" class:standalone class:markdown={file?.kind === 'markdown'}
  data-lode-part="dialog" aria-labelledby="loose-file-title" bind:this={dialog}
  oncancel={(event) => { event.preventDefault(); void close(); }}
  onkeydown={(event) => {
    if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void save();
    }
  }}>
  <header>
    {#if file?.kind === 'markdown'}
      <div class="view-options">
        <label><input type="checkbox" bind:checked={fullWidth}
          onchange={event => localStorage.setItem(widthKey, String(event.currentTarget.checked))} /> {t('Full width')}</label>
        <label>{t('Note text size')}
          <select bind:value={textSize} onchange={event => localStorage.setItem(sizeKey, event.currentTarget.value)}>
            <option value="">{t('Default')}</option>
            {#each sizes as size}<option value={size}>{size}</option>{/each}
          </select>
        </label>
      </div>
    {/if}
    <h2 id="loose-file-title">{file?.name ?? t('Open file')}</h2>
    {#if file}
      {#if file.path}<p class="muted" dir="auto">{file.path}</p>{/if}
      <p class="muted">{editing ? t('Editing the original file') : t('Read-only · Outside the project')}</p>
    {/if}
  </header>
  {#if file}
    <section class="loose-file-content" class:text-preview={file.kind === 'text' || file.kind === 'docx'}
      class:compact={file.kind === 'markdown' && !fullWidth}
      style:--loose-size={file.kind === 'markdown' && textSize ? textSize : null} bind:this={content}>
      {#if editing && file.kind === 'text'}
        {#await import('./TextSourceViewer.svelte')}
          <p role="status">{t('Opening text editor…')}</p>
        {:then { default: SourceEditor }}
          {#key sourceVersion}
            <SourceEditor bind:this={textEditor} label={t('File contents')} text={draft} extension={textFileExtension(file.name)}
              editable locked={busy} onchange={(dirty) => textDirty = dirty} />
          {/key}
        {:catch}
          <p role="alert">{t('Could not load the text editor.')}</p>
        {/await}
      {:else if editing}
        <textarea aria-label={t('File contents')} bind:value={draft} readonly={busy} spellcheck="false" dir="auto"></textarea>
      {:else if file.kind === 'markdown'}
        <article class="markdown-body" data-lode-part="markdown" dir="auto">{@html preview}</article>
      {:else if file.kind === 'text'}
        {#await import('./TextFileViewer.svelte')}
          <p role="status">{t('Opening text preview…')}</p>
        {:then { default: TextFileViewer }}
          {#key file}<TextFileViewer name={file.name} text={file.text} />{/key}
        {:catch}
          <pre dir="auto">{editorText(file.text)}</pre>
        {/await}
      {:else if file.kind === 'image'}
        <img src={file.url} alt={file.name} onerror={() => error = t('This image could not be previewed.')} />
      {:else if file.kind === 'pdf'}
        {@const loadBytes = pdfLoader(file)}
        {#await import('./PdfViewer.svelte')}
          <p role="status">{t('Opening PDF…')}</p>
        {:then { default: PdfViewer }}
          <PdfViewer path={file.name} {loadBytes} scrollPane={content} />
        {:catch}
          <p role="alert">{t('Could not load the PDF viewer.')}</p>
        {/await}
      {:else if file.kind === 'docx'}
        {@const loadBytes = docxLoader(file)}
        {#await import('./DocxViewer.svelte')}
          <p role="status">{t('Opening Word document…')}</p>
        {:then { default: DocxViewer }}
          <DocxViewer name={file.name} {loadBytes} />
        {:catch}
          <p role="alert">{t('Could not load the Word document viewer.')}</p>
        {/await}
      {:else}
        <p>{t('A preview is unavailable for this file.')}</p>
      {/if}
    </section>
    {#if confirming}
      <fieldset disabled={busy}>
        <legend>{t('Edit the original file?')}</legend>
        <label><input type="checkbox" bind:checked={remember} /> {t('Do not ask again for loose files')}</label>
        <button class="primary" onclick={enableEditing}>{t('Enable editing')}</button>
        <button class="secondary" onclick={() => { confirming = remember = false; }}>{t('Cancel')}</button>
      </fieldset>
    {/if}
    {#if importing && model?.vault}
      <form onsubmit={importCopy}>
        <label>{t('Folder in {project}', { project: model.vault.name })}
          <select bind:value={folder} disabled={busy}>
            <option value="">{t('Project root')}</option>
            {#each folders as path (path)}<option value={path}>{path}</option>{/each}
          </select>
        </label>
        <label>{t('Note name')} <input bind:value={name} required disabled={busy} /></label>
        {#if dirty}<p class="muted">{t('Import copies the last saved version of the file.')}</p>{/if}
        <button type="submit" class="primary" disabled={busy || model.busy}>{t('Import copy')}</button>
        <button type="button" class="secondary" disabled={busy} onclick={() => importing = false}>{t('Cancel')}</button>
      </form>
    {/if}
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
  <footer>
    {#if file}
      {#if editing}
        <button class="primary" disabled={busy || !dirty || changedOutside} onclick={save}>{t('Save original')}</button>
        <button class="secondary" disabled={busy} onclick={() => load({ action: 'reload' })}>{t('Reload from disk')}</button>
        {#if file.kind === 'text' && !projectText}
          <button class="secondary" disabled={busy} onclick={backToPreview}>{t('Back to preview')}</button>
        {/if}
      {:else if !mobile && original !== undefined && !confirming}
        <button class="secondary" disabled={busy} onclick={() => skipConfirmation ? enableEditing() : confirming = true}>{t('Edit original')}</button>
      {/if}
      {#if file.kind === 'markdown' && !importing && model}
        {#if model.vault}
          <button class="secondary" disabled={busy || model.busy} onclick={() => { folder = ''; importing = true; }}>{t('Import into project')}</button>
        {:else}
          <button class="secondary" disabled={busy || model.busy} onclick={openProject}>{t('Open a project to import')}</button>
        {/if}
      {/if}
      {#if !mobile && !editing}
        <button class={file.kind === 'external' ? 'primary' : 'secondary'} disabled={busy} onclick={openDefault}>{t('Open in default app')}</button>
      {/if}
      {#if !mobile && !standalone && !projectText}
        <button class="secondary" disabled={busy || dirty} onclick={detach}>{t('Open in new window')}</button>
      {/if}
      {#if !mobile && skipConfirmation && original !== undefined && !projectText}
        <button class="secondary" disabled={busy} onclick={() => {
          localStorage.removeItem(skipConfirmationKey);
          skipConfirmation = false;
        }}>{t('Ask before editing again')}</button>
      {/if}
    {/if}
    <button class="secondary" disabled={busy} onclick={close}>{t('Close')}</button>
  </footer>
</dialog>

<style>
  dialog.loose-file-viewer[open] {
    display: flex; flex-direction: column; gap: .75rem;
    width: min(900px, calc(100vw - 36px)); max-height: calc(100dvh - 36px); margin: auto; padding: 1rem;
  }
  dialog.loose-file-viewer.markdown[open] {
    width: calc(100vw - 36px); height: calc(100dvh - 36px); max-width: none;
  }
  .view-options, .view-options label { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  .view-options { float: inline-end; margin-inline-start: 1rem; gap: 1rem; }
  @media (max-width: 700px) {
    .view-options { float: none; margin: 0 0 .5rem; gap: .5rem; }
  }
  .compact { width: min(100%, 900px); margin-inline: auto; }
  .markdown article { font-size: var(--loose-size, var(--reading-size, 16px)); }
  .markdown textarea { font-size: var(--loose-size, inherit); }
  dialog.loose-file-viewer.standalone[open] {
    width: 100%; height: 100%; max-height: none; max-width: none;
    border: 0; border-radius: 0; box-shadow: none;
  }
  .standalone .loose-file-content, .markdown .loose-file-content { flex: 1; }
  .standalone textarea, .markdown textarea { height: 100%; resize: none; }
  h2, p, pre { margin: 0; overflow-wrap: anywhere; }
  .loose-file-content { min-height: 8rem; overflow: auto; }
  .loose-file-content.text-preview { display: flex; flex-direction: column; height: min(55dvh, 38rem); }
  img { display: block; max-width: 100%; max-height: 58vh; object-fit: contain; margin-inline: auto; }
  pre { white-space: pre-wrap; }
  textarea { display: block; width: 100%; height: min(50vh, 34rem); font: inherit; font-family: monospace; resize: vertical; }
  footer, form, fieldset { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
</style>

<script lang="ts">
  import { onMount } from 'svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import DOMPurify from 'dompurify';
  import { confirm } from '../lib/confirm-dialog';
  import { t } from '../lib/i18n.svelte';
  import { renderMarkdownMarkup } from '../lib/markdown';
  import { portableProjectPath } from '../lib/paths';
  import { emptyMarkdownSyntax, withMarkdownSyntax } from '../lib/plugin-markdown';
  import { decodePreviewText, isEditableLooseText, isTextPreview, textPreviewByteLimit } from '../lib/text-preview';
  import { diskText, editorText, message, type Workspace } from '../lib/workspace.svelte';

  type LooseFile = { path?: string; name: string } & (
    { kind: 'markdown' | 'text'; text: string } | { kind: 'image'; url: string } | { kind: 'external' }
  );
  let { model, openProject, mobile = false }: { model: Workspace; openProject: () => Promise<void>; mobile?: boolean } = $props();
  const skipConfirmationKey = 'lode.loose-file.skip-edit-confirmation';
  let skipConfirmation = $state(false);
  let dialog: HTMLDialogElement;
  let picker = $state<HTMLInputElement>();
  let imageUrl: string | undefined;
  let file = $state.raw<LooseFile>();
  let draft = $state('');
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
  const canEdit = $derived(file?.kind === 'markdown' || (file?.kind === 'text' && isEditableLooseText(file.name)));
  const dirty = $derived(original !== undefined && draft !== editorText(original));
  const folders = $derived(model.entries.filter(({ kind, path }) => kind === 'folder' && portableProjectPath(path))
    .map(({ path }) => path).sort((a, b) => a.localeCompare(b)));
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
    const requested = () => {
      if (disposed) return;
      launchPending = true;
      return checkLaunch();
    };
    startup = getCurrentWindow().listen('loose-file-requested', requested).then((unlisten) => {
      if (disposed) unlisten();
      else {
        stop = unlisten;
        return requested();
      }
    }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  });

  function checkLaunch() {
    if (!busy && !dialog.open && launchPending) {
      launchPending = false;
      return load('launch');
    }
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
    return load('pick');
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

  async function discard() {
    return !dirty || await confirm(t('Discard the unsaved changes to this loose file?'), {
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
    if (next.kind !== 'text' && next.kind !== 'markdown') editing = false;
    name = next.name.replace(/\.(?:md|markdown)$/i, '');
    if (!portableProjectPath(`${name}.md`)) name = t('Imported note');
    if (!reloading) folder = '';
    changedOutside = confirming = importing = false;
    status = '';
    if (!dialog.open) dialog.showModal();
  }

  async function load(action: 'pick' | 'launch' | 'reload') {
    if (busy || (action !== 'reload' && dialog.open)) return false;
    busy = true;
    try {
      if (action === 'reload' && !await discard()) return false;
      error = '';
      const request = action === 'pick' ? { action, title: t('Open file') } : { action };
      const next = await invoke<LooseFile | null>('loose_file', { request });
      if (!next) return false;
      showFile(next, action === 'reload');
      if (action === 'launch') launchPending = true; // Check for the next queued file after closing.
      return true;
    } catch (issue) {
      error = message(issue);
      if (!dialog.open) dialog.showModal();
      if (action === 'launch') launchPending = true;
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
      if (!mobile) await invoke('loose_file', { request: { action: 'close' } });
      dialog.close();
      releaseImage();
      file = undefined;
      draft = status = error = '';
      editing = confirming = remember = importing = changedOutside = false;
    } catch (issue) { error = message(issue); }
    finally { busy = false; checkLaunch(); }
  }

  function enableEditing() {
    if (remember) {
      localStorage.setItem(skipConfirmationKey, 'true');
      skipConfirmation = true;
    }
    confirming = remember = false;
    editing = true;
  }

  async function save() {
    if (!file || (file.kind !== 'text' && file.kind !== 'markdown') || !editing || !dirty || busy || changedOutside) return;
    busy = true;
    status = error = '';
    const text = diskText(draft, file.text).replace(/[\uD800-\uDFFF]/gu, '\uFFFD');
    try {
      if (await invoke<boolean>('save_loose_file', { previous: file.text, text })) {
        file = { ...file, text };
        draft = editorText(text);
        status = t('Saved to the original file.');
      } else {
        changedOutside = true;
        error = t('The original changed outside Lode. Copy your draft before reloading if you want to keep it.');
      }
    } catch (issue) { error = message(issue); }
    finally { busy = false; }
  }

  async function importCopy(event: SubmitEvent) {
    event.preventDefault();
    if (file?.kind !== 'markdown' || !model.vault || busy || model.busy) return;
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
</script>

{#if mobile}
  <!-- Let providers show Markdown files even if they report a generic MIME type. -->
  <input type="file" hidden bind:this={picker} onchange={readPickedFile} />
{/if}
<dialog class="loose-file-viewer" data-lode-part="dialog" aria-labelledby="loose-file-title" bind:this={dialog}
  oncancel={(event) => { event.preventDefault(); void close(); }}
  onkeydown={(event) => {
    if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void save();
    }
  }}>
  <header>
    <h2 id="loose-file-title">{file?.name ?? t('Open file')}</h2>
    {#if file}
      {#if file.path}<p class="muted" dir="auto">{file.path}</p>{/if}
      <p class="muted">{editing ? t('Editing the original file') : t('Read-only · Outside the project')}</p>
    {/if}
  </header>
  {#if file}
    <section class="loose-file-content" class:text-preview={file.kind === 'text' && !editing}>
      {#if editing}
        <textarea aria-label={t('File contents')} bind:value={draft} readonly={busy} spellcheck="false" dir="auto"></textarea>
      {:else if file.kind === 'markdown'}
        <article class="markdown-body" data-lode-part="markdown" dir="auto">{@html preview}</article>
      {:else if file.kind === 'text'}
        {#await import('./TextFileViewer.svelte')}
          <p role="status">{t('Opening text preview…')}</p>
        {:then { default: TextFileViewer }}
          {#key file}<TextFileViewer name={file.name} text={file.text} />{/key}
        {:catch}
          <pre dir="auto">{draft}</pre>
        {/await}
      {:else if file.kind === 'image'}
        <img src={file.url} alt={file.name} onerror={() => error = t('This image could not be previewed.')} />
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
    {#if importing && model.vault}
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
        <button class="secondary" disabled={busy} onclick={() => load('reload')}>{t('Reload from disk')}</button>
      {:else if !mobile && canEdit && !confirming}
        <button class="secondary" disabled={busy} onclick={() => skipConfirmation ? enableEditing() : confirming = true}>{t('Edit original')}</button>
      {/if}
      {#if file.kind === 'markdown' && !importing}
        {#if model.vault}
          <button class="secondary" disabled={busy || model.busy} onclick={() => { folder = ''; importing = true; }}>{t('Import into project')}</button>
        {:else}
          <button class="secondary" disabled={busy || model.busy} onclick={openProject}>{t('Open a project to import')}</button>
        {/if}
      {/if}
      {#if !mobile && !editing}
        <button class={file.kind === 'external' ? 'primary' : 'secondary'} disabled={busy} onclick={openDefault}>{t('Open in default app')}</button>
      {/if}
      {#if !mobile && skipConfirmation && canEdit}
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
  h2, p, pre { margin: 0; overflow-wrap: anywhere; }
  .loose-file-content { min-height: 8rem; overflow: auto; }
  .loose-file-content.text-preview { display: flex; flex-direction: column; height: min(55dvh, 38rem); }
  img { display: block; max-width: 100%; max-height: 58vh; object-fit: contain; margin-inline: auto; }
  pre { white-space: pre-wrap; }
  textarea { display: block; width: 100%; height: min(50vh, 34rem); font: inherit; font-family: monospace; resize: vertical; }
  footer, form, fieldset { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
</style>

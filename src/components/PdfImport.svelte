<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import FileText from '@lucide/svelte/icons/file-text';
  import PdfProgressIndicator from './PdfProgress.svelte';
  import { installOcr } from '../lib/ocr-assets';
  import { ocrLanguages } from '../lib/ocr-settings';
  import type { OcrLanguage, PdfOcrOptions } from '../lib/ocr-settings';
  import { importPdfFile, isPdfFile, noPdfText } from '../lib/pdf-file';
  import type { PdfImportDetails, PdfProgress } from '../lib/pdf-file';
  import { newNotePath, noteTitle } from '../lib/paths';
  import { message } from '../lib/workspace.svelte';
  import { t } from '../lib/i18n.svelte';

  let { folder, taken, configuredOcr, busy, onsave }: {
    folder: string;
    taken: ReadonlySet<string>;
    configuredOcr?: PdfOcrOptions;
    busy: boolean;
    onsave: (path: string, markdown: string, details: PdfImportDetails) => Promise<void>;
  } = $props();

  let picker: HTMLInputElement;
  let file = $state.raw<File>();
  let title = $state('');
  let forceOcr = $state(false);
  let language = $state<OcrLanguage>(untrack(() => configuredOcr?.mode === 'best' ? configuredOcr.language : 'eng'));
  let progress = $state.raw<PdfProgress>();
  let saving = $state(false);
  let status = $state('');
  let error = $state('');
  let job: AbortController | undefined;
  const locked = $derived(busy || !!progress || saving);

  onDestroy(() => job?.abort());

  function chooseFile({ currentTarget }: Event & { currentTarget: HTMLInputElement }) {
    const selected = currentTarget.files?.[0];
    currentTarget.value = '';
    if (!selected) return;
    error = '';
    status = '';
    if (!isPdfFile(selected)) {
      file = undefined;
      title = '';
      error = t('Choose a PDF.');
      return;
    }
    file = selected;
    let base = 'Imported PDF';
    try { base = noteTitle(newNotePath(selected.name.replace(/\.pdf$/i, ''))); } catch { /* Use a portable file name. */ }
    title = base;
    for (let copy = 2; taken.has(newNotePath(title, folder).toLowerCase()); copy++) title = `${base} (${copy})`;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!file || locked || job) return;
    error = '';
    status = '';
    const run = new AbortController();
    job = run;
    const engine: PdfOcrOptions = configuredOcr?.mode === 'native' ? configuredOcr : { mode: 'best', language };
    try {
      const path = newNotePath(title, folder);
      if (taken.has(path.toLowerCase())) throw new Error(t('A file with this name already exists. Choose another note name.'));
      progress = { phase: 'open' };
      const { text, ...details } = await importPdfFile(file, run.signal, (value) => { progress = value; }, {
        forceOcr,
        ocr: engine.mode === 'native' ? engine : async (signal) => {
          try { await installOcr(engine.language, signal); }
          catch (failure) { throw new Error(t('Could not prepare OCR. Check your connection and try again. {error}', { error: message(failure) })); }
          return engine;
        },
      });
      run.signal.throwIfAborted();
      if (!text) throw new Error(noPdfText(engine));
      progress = undefined;
      saving = true;
      await onsave(path, text + '\n', details);
    } catch (failure) {
      if (run.signal.aborted) status = t('PDF import cancelled.');
      else error = saving ? t('Could not save Markdown. {error}', { error: message(failure) }) : message(failure);
    } finally {
      job = undefined;
      progress = undefined;
      saving = false;
    }
  }
</script>

<form class="modal-form" onsubmit={submit}>
  <p class="muted">{t('Save Markdown in {folder}. OCR reads pages without selectable text. The PDF stays on this device.', { folder: folder || t('the project root') })}</p>
  <input type="file" accept=".pdf,application/pdf" hidden bind:this={picker} onchange={chooseFile} />
  <div class="recovery-actions">
    <button class="secondary" type="button" data-pdf-focus disabled={locked} onclick={() => picker.click()}><FileText size={16} /> {t('Choose PDF')}</button>
    {#if file}<span class="muted">{file.name}</span>{/if}
  </div>
  <label for="pdf-note-name">{t('Note name')}</label>
  <input id="pdf-note-name" bind:value={title} disabled={locked || !file} required autocomplete="off" />
  <label class="check-label"><input type="checkbox" bind:checked={forceOcr} disabled={locked} /> {t('Re-OCR all pages (ignore embedded text)')}</label>
  {#if configuredOcr?.mode === 'native'}
    <p class="muted">{t('Using installed Tesseract ({language}).', { language: configuredOcr.language })}</p>
  {:else}
    <label for="pdf-ocr-language">{t('OCR language')}</label>
    <select id="pdf-ocr-language" bind:value={language} disabled={locked}>
      {#each Object.entries(ocrLanguages) as [code, name] (code)}<option value={code}>{name}</option>{/each}
    </select>
    <p class="muted">{t('OCR may need a one-time download. It then works offline.')}</p>
  {/if}
  {#if progress}<PdfProgressIndicator {progress} />{/if}
  {#if saving || status}<p class="muted" role="status">{saving ? t('Saving Markdown…') : status}</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if progress}
    <button class="secondary" type="button" onclick={() => job?.abort()}>{t('Cancel import')}</button>
  {:else}
    <button class="primary" type="submit" disabled={!file || !title.trim() || locked}>{t('Import as Markdown')}</button>
  {/if}
</form>

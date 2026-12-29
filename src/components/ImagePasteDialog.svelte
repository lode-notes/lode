<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { attachmentName, type AttachmentInput } from '../lib/attachments';
  import { language, t } from '../lib/i18n.svelte';

  let { image, folder, onchoose }: {
    image: AttachmentInput;
    folder: string;
    onchoose: (name?: string) => void;
  } = $props();

  const bytes = $derived(new Intl.NumberFormat(language.current, { style: 'unit', unit: 'byte' }));
  const extension = $derived(image.name.slice(image.name.lastIndexOf('.')));
  let stem = $state(untrack(() => image.name.slice(0, image.name.lastIndexOf('.'))));
  const filename = $derived(stem.trim() + extension);
  const valid = $derived(Boolean(stem.trim()) && attachmentName(filename) === filename);
  let preview = $state('');
  let dialog: HTMLDialogElement;
  let input: HTMLInputElement;
  let chosen: string | undefined;

  onMount(() => {
    const url = URL.createObjectURL(image.file);
    preview = url;
    dialog.showModal();
    input.focus();
    input.select();
    return () => {
      URL.revokeObjectURL(url);
      onchoose();
    };
  });
</script>

<dialog class="image-paste-dialog" bind:this={dialog} aria-label={t('Name pasted image')} onclose={() => onchoose(chosen)}>
  <header class="modal-heading"><h2>{t('Name pasted image')}</h2></header>
  <form class="modal-form" onsubmit={(event) => {
    event.preventDefault();
    if (valid) { chosen = filename; dialog.close(); }
  }}>
    {#if preview}
      <img src={preview} alt={t('Pasted image preview')} onerror={() => { preview = ''; }} />
    {:else}
      <p class="muted">{t('Image preview unavailable.')}</p>
    {/if}
    <p>{t('File size: {size}', { size: bytes.format(image.file.size) })}</p>
    <p>{t('Save to: {folder}', { folder: folder || t('Project root') })}</p>
    <label>{t('File name ({extension})', { extension })}<input bind:this={input} bind:value={stem} dir="auto" required /></label>
    {#if !valid}<p class="muted">{t('Enter a valid file name without path separators or reserved characters.')}</p>{/if}
    <div class="modal-actions">
      <button type="button" class="secondary" onclick={() => dialog.close()}>{t('Cancel')}</button>
      <button class="primary" disabled={!valid}>{t('Save image')}</button>
    </div>
  </form>
</dialog>

<style>
  dialog { width: min(480px, calc(100vw - 36px)); }
  img { max-width: 100%; max-height: 32vh; object-fit: contain; justify-self: center; }
  p { margin: 0; overflow-wrap: anywhere; }
</style>

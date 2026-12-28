<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { previewDocx } from '../lib/docx-preview';
  import { message } from '../lib/workspace.svelte';

  let { name, loadBytes }: {
    name: string;
    loadBytes: (signal: AbortSignal) => Promise<ArrayBuffer | Uint8Array<ArrayBuffer>>;
  } = $props();

  let html = $state('');
  let error = $state('');
  $effect(() => {
    const load = loadBytes;
    const controller = new AbortController();
    const { signal } = controller;
    html = error = '';
    void load(signal).then((bytes) => previewDocx(bytes, signal)).then((result) => {
      if (!signal.aborted) html = result;
    }).catch((failure) => {
      if (!signal.aborted) error = message(failure);
    });
    return () => controller.abort();
  });
</script>

{#if html}
  <iframe title={name} sandbox="" srcdoc={html}></iframe>
{:else if error}
  <p role="alert">{t('Could not preview this Word document.')} {error}</p>
{:else}
  <p role="status">{t('Opening Word document…')}</p>
{/if}

<style>
  iframe { flex: 1; align-self: stretch; width: 100%; min-height: 0; border: 0; border-radius: 6px; background: white; }
  p { padding: 1rem; }
</style>

<script lang="ts">
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import { imageType, type DesktopVault } from '../lib/vault';

  let { vault, path, size }: { vault: DesktopVault; path: string; size: number } = $props();
  const maxBytes = 32 * 1024 * 1024;
  const maxEdge = 512;
  let tile = $state<HTMLDivElement>();
  let src = $state('');

  async function thumbnail(vault: DesktopVault, path: string, type: string, signal: AbortSignal) {
    const bytes = await vault.readAttachmentWithin(path, maxBytes, signal);
    signal.throwIfAborted();
    const original = URL.createObjectURL(new Blob([bytes.slice().buffer], { type }));
    try {
      const image = new Image();
      image.src = original;
      await image.decode();
      signal.throwIfAborted();
      const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) return null;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
    } finally {
      URL.revokeObjectURL(original);
    }
  }

  $effect(() => {
    const element = tile;
    const project = vault;
    const file = path;
    const type = imageType(file);
    src = '';
    if (!element || !type || size > maxBytes) return;
    const job = new AbortController();
    let preview = '';
    const observer = new IntersectionObserver((entries) => {
      if (job.signal.aborted || !entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void thumbnail(project, file, type, job.signal).then((blob) => {
        if (!blob || job.signal.aborted) return;
        preview = URL.createObjectURL(blob);
        src = preview;
      }).catch(() => { /* Keep the attachment icon when a preview is unavailable. */ });
    });
    observer.observe(element);
    return () => {
      job.abort();
      observer.disconnect();
      if (preview) URL.revokeObjectURL(preview);
    };
  });
</script>

<div class="thumbnail" bind:this={tile} aria-hidden="true">
  {#if src}<img {src} alt="" />{:else}<Paperclip size={24} />{/if}
</div>

<style>
  .thumbnail { aspect-ratio: 1; display: grid; place-items: center; background: var(--panel); color: var(--muted); overflow: hidden; }
  img { width: 100%; height: 100%; object-fit: contain; min-height: 0; }
</style>

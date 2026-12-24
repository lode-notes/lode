<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import Puzzle from '@lucide/svelte/icons/puzzle';
  import type { CatalogPlugin } from '../plugins/community.svelte';
  import { t } from '../lib/i18n.svelte';

  let { item, catalog }: { item: CatalogPlugin; catalog: string } = $props();
  let box: HTMLDivElement;
  let url = $state('');

  $effect(() => {
    const { id, sha256, image } = item;
    const repositoryName = catalog;
    if (!image || !repositoryName) return;
    let cancelled = false;
    let objectUrl = '';
    const observer = new IntersectionObserver(([entry]) => {
      if (cancelled || !entry?.isIntersecting) return;
      observer.disconnect();
      const type = image.endsWith('.png') ? 'image/png' : image.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      void invoke<ArrayBuffer | number[]>('community_plugin_image', { repositoryName, id, sha256 }).then((bytes) => {
        if (!cancelled) url = objectUrl = URL.createObjectURL(new Blob([Array.isArray(bytes) ? Uint8Array.from(bytes) : bytes], { type }));
      }).catch(() => { /* Keep the placeholder if GitHub is unavailable. */ });
    }, { rootMargin: '100px' });
    observer.observe(box);
    return () => {
      cancelled = true;
      observer.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      url = '';
    };
  });
</script>

<div class="cover" bind:this={box}>
  {#if url}
    <img src={url} alt={t('Preview of {name}', { name: item.name })} decoding="async" onerror={() => { url = ''; }} />
  {:else}
    <Puzzle size={32} aria-hidden="true" />
  {/if}
</div>

<style>
  .cover { position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; background: var(--field); color: var(--muted); border-bottom: 1px solid var(--line); }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
</style>

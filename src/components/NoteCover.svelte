<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { NoteCoverPosition } from '../lib/frontmatter';
  import type { DesktopVault } from '../lib/vault';

  let { vault, path, position, disabled, onchoose, onposition, onremove }: {
    vault: DesktopVault; path?: string; position: NoteCoverPosition; disabled: boolean;
    onchoose: () => void; onposition: (position: NoteCoverPosition) => boolean; onremove: () => void;
  } = $props();

  let src = $state('');
  let failed = $state(false);
  let crop = $state<NoteCoverPosition>();
  const preview = $derived(crop ?? position);

  $effect(() => {
    const file = path;
    const project = vault;
    let stale = false;
    let url = '';
    src = '';
    failed = !file;
    crop = undefined;
    if (file) void project.image(file).then((next) => {
      if (stale) URL.revokeObjectURL(next);
      else {
        src = url = next;
        failed = !next;
      }
    }).catch(() => { if (!stale) failed = true; });
    return () => { stale = true; if (url) URL.revokeObjectURL(url); };
  });
</script>

<div class="note-cover" data-lode-part="note-cover" contenteditable="false">
  {#if failed}
    <p class="muted">{t('Cover image unavailable.')}</p>
  {:else}
    <div class="cover-image">
      {#if src}
        <img {src} alt="" draggable="false" style:object-position={`${preview.x}% ${preview.y}%`}
          onerror={() => failed = true} />
      {/if}
    </div>
  {/if}
  <div class="cover-actions" role="group" aria-label={t('Note cover')}>
    <button type="button" class="secondary" {disabled} onclick={onchoose}>{t('Change cover')}</button>
    <button type="button" class="secondary" disabled={disabled || !src || failed} aria-expanded={!!crop}
      onclick={() => crop = crop ? undefined : { x: position.x, y: position.y }}>{t('Reposition cover')}</button>
    <button type="button" class="secondary" {disabled} onclick={onremove}>{t('Remove cover')}</button>
  </div>
  {#if crop}
    <div class="crop-controls">
      <label>{t('Horizontal position')} <input type="range" min="0" max="100" {disabled} bind:value={crop.x} /></label>
      <label>{t('Vertical position')} <input type="range" min="0" max="100" {disabled} bind:value={crop.y} /></label>
      <button type="button" class="primary" {disabled}
        onclick={() => { if (crop && onposition(crop)) crop = undefined; }}>{t('Save position')}</button>
      <button type="button" class="secondary" onclick={() => crop = undefined}>{t('Cancel')}</button>
    </div>
  {/if}
</div>

<style>
  .note-cover { margin-block-end: 1rem; white-space: normal; }
  .cover-image { height: clamp(8rem, 20vh, 14rem); border-radius: var(--lode-control-radius); overflow: hidden; background: var(--panel); }
  .cover-image img { display: block; width: 100%; height: 100%; max-height: none; margin: 0; object-fit: cover; }
  .cover-actions, .crop-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
  .crop-controls label { display: grid; gap: 4px; }
</style>

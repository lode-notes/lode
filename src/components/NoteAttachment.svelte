<script lang="ts">
  import ArrowDownToLine from '@lucide/svelte/icons/arrow-down-to-line';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import { mediaKind } from '../lib/attachments';
  import { fileName } from '../lib/paths';
  import { imageType, isPdf } from '../lib/vault';
  import type { DesktopVault } from '../lib/vault';
  import { searchMatchLabel } from '../lib/vault-search';
  import type { SearchMatch } from '../lib/vault-search';
  import { message } from '../lib/workspace.svelte';

  let { path, vault, match }: { path: string; vault: DesktopVault; match?: SearchMatch } = $props();
  let url = $state('');
  let error = $state('');
  let loading = $state(false);
  let player = $state<HTMLMediaElement>();
  const media = $derived(mediaKind(path));

  function seek(element: HTMLMediaElement) {
    if (match?.location?.kind === 'transcript' && element.readyState >= 1) {
      element.currentTime = Math.min(match.location.seconds, element.duration || Infinity);
    }
  }

  $effect(() => { if (player) seek(player); });

  $effect(() => {
    const file = path;
    const playable = media;
    const load = playable ? vault.media(file) : imageType(file) ? vault.image(file) : undefined;
    url = '';
    error = '';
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

<div class="attachment-pane">
  {#if match?.location}
    <p class="search-passage"><strong>{searchMatchLabel(match)}</strong> {match.before}<mark>{match.text}</mark>{match.after}</p>
  {/if}
  {#if match?.location?.kind === 'pdf'}
    {@const number = match.location.page}
    {#key match}
      {#await import('./PdfSearchPage.svelte')}
        <p role="status">Opening page {number}…</p>
      {:then { default: PdfSearchPage }}
        <PdfSearchPage {vault} {path} {number} />
      {:catch}
        <p role="alert">Could not load PDF preview.</p>
      {/await}
    {/key}
  {:else if url && media}
    <div class="empty-state"><h1>{fileName(path)}</h1></div>
    {#if media === 'audio'}
      <audio bind:this={player} controls preload="metadata" src={url} aria-label={fileName(path)}
        onloadedmetadata={(event) => seek(event.currentTarget)} onerror={() => { error = 'Could not play audio.'; }}></audio>
    {:else}
      <!-- svelte-ignore a11y_media_has_caption (The vault supplies the video and any embedded captions.) -->
      <video bind:this={player} controls playsinline preload="metadata" src={url} aria-label={fileName(path)}
        onloadedmetadata={(event) => {
          event.currentTarget.classList.toggle('audio-only', event.currentTarget.videoWidth === 0);
          seek(event.currentTarget);
        }}
        onerror={() => { error = 'Could not play video.'; }}></video>
    {/if}
  {:else if url}<img src={url} alt={fileName(path)} />
  {:else}<div class="empty-state"><Paperclip size={30} /><h1>{fileName(path)}</h1><p>{loading ? 'Loading attachment…' : 'Project attachment'}</p></div>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  <div class="recovery-actions">
    {#if isPdf(path)}
      <button class="primary" onclick={() => vault.openPdfAttachment(path).catch((failure) => { error = message(failure); })}><ExternalLink size={16} /> Open in system viewer</button>
    {/if}
    <button class="secondary" onclick={() => vault.exportAttachment(path).catch((failure) => { error = message(failure); })}><ArrowDownToLine size={16} /> Save a copy</button>
  </div>
</div>

<style>
  .search-passage { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .search-passage strong { margin-inline-end: .4em; }
  mark { background: var(--highlight-mark, #e9b84e70); color: var(--text); }
</style>

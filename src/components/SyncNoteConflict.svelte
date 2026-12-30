<script lang="ts">
  import { onMount } from 'svelte';
  import SyncNoteDiff from './SyncNoteDiff.svelte';
  import { t } from '../lib/i18n.svelte';
  import { syncedNoteTooLarge } from '../lib/mobile-sync';
  import type { ConflictChoice, SyncNoteConflict } from '../lib/sync-note-conflicts';
  import { message } from '../lib/workspace.svelte';

  let { load, apply, onresolved, onbusy }: {
    load: () => Promise<SyncNoteConflict | null>;
    apply: (review: SyncNoteConflict, choice: ConflictChoice) => Promise<void>;
    onresolved: () => void;
    onbusy: (busy: boolean) => void;
  } = $props();

  let review = $state.raw<SyncNoteConflict | null>();
  let copyIndex = $state(0);
  let view = $state<'diff' | 'preview' | 'merge'>('diff');
  let selected = $state<'original' | 'copy'>('original');
  let merged = $state('');
  let busy = $state(false);
  let error = $state('');
  let reloadRequired = $state(false);
  let copy = $derived(review?.copies[copyIndex]);

  async function reload() {
    busy = true;
    error = '';
    try {
      review = await load();
      copyIndex = 0;
      selected = 'original';
      if (!review || !reloadRequired) merged = review?.original.text ?? '';
      reloadRequired = false;
    } catch (failure) {
      error = message(failure);
    } finally { busy = false; }
  }

  async function resolve(choice: ConflictChoice) {
    if (!review || busy || reloadRequired) return;
    busy = true;
    onbusy(true);
    error = '';
    let resolved = false;
    try {
      await apply(review, choice);
      resolved = true;
    } catch (failure) {
      error = message(failure);
      reloadRequired = true;
    } finally {
      busy = false;
      onbusy(false);
    }
    if (resolved) onresolved();
  }

  onMount(() => { void reload(); });
</script>

<div class="modal-form">
  {#if error}<p role="alert" class="modal-error">{error}</p>{/if}
  {#if (reloadRequired || error) && !busy}
    <button type="button" class="secondary" onclick={reload}>{t('Reload versions')}</button>
  {/if}
  {#if !review && busy}<p role="status">{t('Loading versions…')}</p>{/if}
  {#if review === null}<p>{t('This note has no saved conflicts to resolve.')}</p>{/if}
  {#if review && copy}
    <p><strong>{review.original.path}</strong></p>
    <label>{t('Saved conflict copy')}
      <select bind:value={copyIndex} disabled={busy}>
        {#each review.copies as version, index (version.path)}
          <option value={index}>{version.path}</option>
        {/each}
      </select>
    </label>
    <div class="actions">
      <button type="button" class="secondary" aria-pressed={view === 'diff'} onclick={() => { view = 'diff'; }}>{t('Diff')}</button>
      <button type="button" class="secondary" aria-pressed={view === 'preview'} onclick={() => { view = 'preview'; }}>{t('Preview')}</button>
      {#if !review.separatePathsOnly}
        <button type="button" class="secondary" aria-pressed={view === 'merge'} onclick={() => { view = 'merge'; }}>{t('Edit merged version')}</button>
      {/if}
    </div>
    {#if view === 'diff'}
      {#key copy}
        <SyncNoteDiff before={review.original.text} after={copy.text} beforeLabel={t('Original note')} afterLabel={t('Saved conflict copy')} />
      {/key}
    {:else if view === 'preview'}
      <div class="versions">
        <label>{t('Original note')}<textarea readonly rows="8" value={review.original.text}></textarea></label>
        <label>{t('Saved conflict copy')}<textarea readonly rows="8" value={copy.text}></textarea></label>
      </div>
    {:else}
      <label>{t('Merged note text')}<textarea rows="10" bind:value={merged} disabled={busy}></textarea></label>
      {#if syncedNoteTooLarge(merged)}<p>{t('A synced note can contain up to 360 KiB of text.')}</p>{/if}
    {/if}
    {#if review.separatePathsOnly}
      <p>{t('These are separate synced notes with the same path. Keep both to sync them at separate paths.')}</p>
      {#if review.blocked}<p>{t('Sync must be active, uploads approved for both paths, and pending changes finished before keeping both notes.')}</p>{/if}
    {:else}
      {#if view !== 'merge'}
        <label>{t('Version to keep')}
          <select bind:value={selected} disabled={busy}>
            <option value="original">{t('Original note')}</option>
            <option value="copy">{t('Saved conflict copy')}</option>
          </select>
        </label>
      {/if}
      <p>{t('The kept or merged text stays in the original note. Discarded versions go to Lode Trash on this device.')}</p>
    {/if}
    <div class="actions">
      {#if !review.separatePathsOnly && view !== 'merge'}
        <button type="button" class="primary" disabled={busy || reloadRequired}
          onclick={() => resolve({ keepBoth: false, text: selected === 'original' ? review!.original.text : copy!.text })}>{t('Keep this version')}</button>
      {/if}
      <button type="button" class="secondary" disabled={busy || reloadRequired || review.blocked} onclick={() => resolve({ keepBoth: true })}>
        {review.copies.length === 1 ? t('Keep both') : t('Keep all versions')}
      </button>
      {#if !review.separatePathsOnly && view === 'merge'}
        <button type="button" class="primary" disabled={busy || reloadRequired || syncedNoteTooLarge(merged)}
          onclick={() => resolve({ keepBoth: false, text: merged })}>{t('Save a merged version')}</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .versions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); gap: 0.75rem; }
  textarea { width: 100%; font-family: var(--mono, monospace); }
  strong { overflow-wrap: anywhere; }
</style>

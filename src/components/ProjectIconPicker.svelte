<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { untrack } from 'svelte';
  import ProjectIcon from './ProjectIcon.svelte';
  import { iconChoices, iconGlyph } from '../lib/project-icons';
  import type { IconAssignment } from '../lib/project-icons';

  let { path, folder, initial, onsave }: {
    path: string; folder: boolean; initial?: IconAssignment; onsave: (icon: IconAssignment | undefined) => void;
  } = $props();

  let query = $state('');
  let glyph = $state(untrack(() => initial?.glyph ?? ''));
  let color = $state(untrack(() => initial?.color ?? '#5789c8'));
  let colored = $state(untrack(() => Boolean(initial?.color)));
  let descendants = $state(untrack(() => Boolean(initial?.descendants)));
  const validGlyph = $derived(iconGlyph(glyph));
  const outline = $derived(Boolean(validGlyph && Object.hasOwn(iconChoices, validGlyph)));
  const matches = $derived(Object.entries(iconChoices).filter(([id, name]) =>
    (id + ' ' + name).toLowerCase().includes(query.trim().toLowerCase())));
</script>

<form class="modal-form" onsubmit={(event) => {
  event.preventDefault();
  if (validGlyph) onsave({ glyph: validGlyph, color: outline && colored ? color : undefined, descendants: folder && descendants });
}}>
  <p class="muted">{path}</p>
  <label for="project-icon-search">{t('Search icons')}</label>
  <input id="project-icon-search" data-project-icon-focus bind:value={query} type="search" />
  <div class="icon-choices" role="group" aria-label={t('Outline icons')}>
    {#each matches as [id, label] (id)}
      <button type="button" class="secondary" title={label} aria-label={label} aria-pressed={glyph === id} onclick={() => glyph = id}>
        <ProjectIcon icon={{ glyph: id }} />
      </button>
    {/each}
  </div>
  <label for="project-icon-value">{t('Icon name or emoji')}</label>
  <input id="project-icon-value" bind:value={glyph} maxlength="32" autocomplete="off" />
  {#if validGlyph}
    <div class="icon-options">
      <ProjectIcon icon={{ glyph: validGlyph, color: outline && colored ? color : undefined }} size={24} />
      {#if outline}
        <label><input type="checkbox" bind:checked={colored} /> {t('Custom color')}</label>
        {#if colored}<input type="color" aria-label={t('Icon color')} bind:value={color} />{/if}
      {/if}
    </div>
  {/if}
  {#if folder}<label><input type="checkbox" bind:checked={descendants} /> {t('Use as the default for items inside this folder')}</label>{/if}
  <div class="modal-actions">
    {#if initial}<button class="secondary" type="button" onclick={() => onsave(undefined)}>{t('Remove assignment')}</button>{/if}
    <button class="primary" type="submit" disabled={!validGlyph}>{t('Save icon')}</button>
  </div>
</form>

<style>
  .icon-choices, .icon-options { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; }
  .icon-choices button { min-inline-size: 2.25rem; padding: .4rem; }
  .icon-choices button[aria-pressed="true"] { outline: 2px solid var(--accent); }
</style>

<script lang="ts">
  import { workspaceStyleSource, workspaceStylePresetLimit } from '../lib/workspace-style';
  import type { ThemePreferences } from '../lib/theme';
  import StyleOptions from './StyleOptions.svelte';
  import { t } from '../lib/i18n.svelte';

  let { theme, onchange }: { theme: ThemePreferences; onchange: (theme: ThemePreferences) => void } = $props();
  let selected = $state('');
  let name = $state('');
  let status = $state('');
  const preset = $derived(theme.workspaceStylePresets.find(({ id }) => id === selected));
  const source = $derived(workspaceStyleSource());

  function save() {
    const title = name.trim();
    if (!title || theme.workspaceStylePresets.length >= workspaceStylePresetLimit) return;
    selected = crypto.randomUUID();
    onchange({ ...theme, workspaceStylePresets: [
      ...theme.workspaceStylePresets, { id: selected, name: title, values: { ...theme.workspaceStyle } },
    ] });
    name = '';
    status = t('Style preset saved.');
  }

  function update() {
    if (!preset) return;
    onchange({ ...theme, workspaceStylePresets: theme.workspaceStylePresets.map((item) =>
      item.id === selected ? { ...item, values: { ...theme.workspaceStyle } } : item) });
    status = t('Style preset updated.');
  }

  function remove() {
    onchange({ ...theme, workspaceStylePresets: theme.workspaceStylePresets.filter(({ id }) => id !== selected) });
    selected = '';
    status = t('Style preset deleted.');
  }
</script>

<fieldset class="palette-group">
  <legend id="settings-saved-styles" tabindex="-1">{t('Saved styles')}</legend>
  <p class="muted">{t('These settings apply across themes and color modes. Save combinations to reuse them later.')}</p>
  <form class="preset-actions" onsubmit={(event) => { event.preventDefault(); save(); }}>
    <label>{t('Preset name')}<input bind:value={name} maxlength="80" /></label>
    <button class="secondary" disabled={!name.trim() || theme.workspaceStylePresets.length >= workspaceStylePresetLimit}>{t('Save new preset')}</button>
  </form>
  {#if theme.workspaceStylePresets.length}
    <div class="preset-actions">
      <label>{t('Saved preset')}
        <select bind:value={selected}>
          <option value="">{t('Choose a preset')}</option>
          {#each theme.workspaceStylePresets as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
        </select>
      </label>
      <button class="secondary" disabled={!preset} onclick={() => {
        if (preset) {
          onchange({ ...theme, workspaceStyle: { ...preset.values } });
          status = t('Style preset applied.');
        }
      }}>{t('Apply preset')}</button>
      <button class="secondary" disabled={!preset} onclick={update}>{t('Update preset')}</button>
      <button class="secondary" disabled={!preset} onclick={remove}>{t('Delete preset')}</button>
    </div>
  {/if}
  {#if status}<p role="status" class="muted">{status}</p>{/if}
</fieldset>

<StyleOptions {source} mode={theme.mode} values={theme.workspaceStyle} shared
  onchange={(workspaceStyle) => { status = ''; onchange({ ...theme, workspaceStyle }); }} />

<style>
  .preset-actions { display: flex; flex-wrap: wrap; gap: .5rem; align-items: end; margin-block: .65rem; }
  .preset-actions label { display: grid; gap: .25rem; flex: 1 1 12rem; min-width: 0; }
  .preset-actions :is(input, select) { width: 100%; min-width: 0; padding: 7px 9px; border: 1px solid var(--line); border-radius: 6px; background: var(--field); }
</style>

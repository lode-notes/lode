<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { CaretPreferences } from '../lib/editor-caret';

  let { settings, onchange }: { settings: CaretPreferences; onchange: (changes: Partial<CaretPreferences>) => void } = $props();

  const colors = $derived([
    { key: 'color', label: t('Caret color'), reset: t('Reset caret color'), fallback: t('Theme default'), swatch: '#808080' },
    { key: 'vimColor', label: t('Vim caret color'), reset: t('Reset Vim caret color'), fallback: t('Follows caret color'), swatch: settings.color ?? '#808080' },
  ] as const);
</script>

<fieldset class="palette-group">
  <legend>{t('Editor')} {t("caret")}</legend>
  <div class="layout-controls">
    <label>{t('Insert caret')}<select id="settings-caret-shape" value={settings.shape}
      onchange={(event) => onchange({ shape: event.currentTarget.value as CaretPreferences['shape'] })}>
      <option value="bar">{t('Bar')}</option>
      <option value="block">{t('Block')}</option>
      <option value="underline">{t('Underline')}</option>
    </select></label>
    <label>{t('Typing mode')}<select id="settings-caret-mode" value={settings.overwrite ? 'overwrite' : 'insert'}
      onchange={(event) => onchange({ overwrite: event.currentTarget.value === 'overwrite' })}>
      <option value="insert">{t('Insert')}</option>
      <option value="overwrite">{t('Overwrite')}</option>
    </select></label>
    <label class="check-label"><input id="settings-caret-blink" type="checkbox" class="settings-switch" checked={settings.blink}
      onchange={(event) => onchange({ blink: event.currentTarget.checked })} /> {t("Blink caret")}</label>
  </div>
  <div class="palette-colors">
    {#each colors as { key, label, reset, fallback, swatch } (key)}
      <div class="palette-color">
        <input id={`settings-caret-${key}`} type="color" aria-label={label} value={settings[key] ?? swatch}
          oninput={(event) => onchange({ [key]: event.currentTarget.value })} />
        <span>{label}<small>{settings[key]?.toUpperCase() ?? fallback}</small></span>
        {#if settings[key]}
          <button type="button" class="icon-button small" aria-label={reset} title={reset}
            onclick={() => onchange({ [key]: undefined })}>↶</button>
        {/if}
      </div>
    {/each}
  </div>
  <p class="muted setting-description">{t('Overwrite')} {t("uses a block caret. Blinking also requires Interface animations to be active.")}</p>
</fieldset>

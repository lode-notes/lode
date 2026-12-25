<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { CaretPreferences } from '../lib/editor-caret';

  let { settings, onchange }: { settings: CaretPreferences; onchange: (changes: Partial<CaretPreferences>) => void } = $props();
</script>

<fieldset class="palette-group">
  <legend>{t('Editor')} {t("caret")}</legend>
  <div class="layout-controls">
    <label>{t('Insert caret')}<select value={settings.shape}
      onchange={(event) => onchange({ shape: event.currentTarget.value as CaretPreferences['shape'] })}>
      <option value="bar">{t('Bar')}</option>
      <option value="block">{t('Block')}</option>
      <option value="underline">{t('Underline')}</option>
    </select></label>
    <label>{t('Typing mode')}<select value={settings.overwrite ? 'overwrite' : 'insert'}
      onchange={(event) => onchange({ overwrite: event.currentTarget.value === 'overwrite' })}>
      <option value="insert">{t('Insert')}</option>
      <option value="overwrite">{t('Overwrite')}</option>
    </select></label>
    <label class="check-label"><input type="checkbox" class="settings-switch" checked={settings.blink}
      onchange={(event) => onchange({ blink: event.currentTarget.checked })} /> {t("Blink caret")}</label>
  </div>
  <p class="muted setting-description">{t('Overwrite')} {t("uses a block caret. Blinking also requires Interface animations to be active.")}</p>
</fieldset>

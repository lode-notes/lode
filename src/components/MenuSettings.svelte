<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { ContextMenuMode } from '../lib/context-menu';

  let { mode, onchange }: { mode: ContextMenuMode; onchange: (mode: ContextMenuMode) => void } = $props();
</script>

<fieldset class="palette-group">
  <legend>{t('Menus')}</legend>
  <div class="layout-controls">
    <label>{t('Right-click menu')}<select id="settings-context-menu" value={mode} onchange={(event) => onchange(event.currentTarget.value === 'advanced' ? 'advanced' : 'simple')}>
      <option value="simple">{t('Simple')}</option>
      <option value="advanced">{t('Advanced')}</option>
    </select></label>
  </div>
  <p class="muted setting-description">{t('Advanced')} {t("adds formatting, note search, and link and file actions.")}</p>
</fieldset>

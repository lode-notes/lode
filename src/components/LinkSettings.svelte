<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { LinkSettings } from '../lib/link-settings';
  import { settingsSwitch } from './SettingsSwitch.svelte';

  let { settings, onchange }: { settings: LinkSettings; onchange: (settings: LinkSettings) => void } = $props();
</script>

<fieldset class="palette-group">
  <legend>{t('Links')}</legend>
  <div class="layout-controls">
    <label>{t('New wiki link paths')}<select id="settings-wiki-link-paths" value={settings.wikiPathStyle} aria-describedby="wiki-path-description"
      onchange={(event) => onchange({ ...settings,
        wikiPathStyle: event.currentTarget.value === 'project' ? 'project' : 'shortest' })}>
      <option value="shortest">{t('Shortest unique path')}</option>
      <option value="project">{t('Full project path')}</option>
    </select></label>
  </div>
  <p id="wiki-path-description" class="muted setting-description">{t('Applies to wiki link suggestions and the project link picker.')}</p>
  {@render settingsSwitch({
    id: 'update-file-links', label: t('Update links after file changes'), groupRow: true, checked: settings.updateLinks,
    description: t('Keep links in notes pointing to the same files when you move or rename a file, or create a note with a matching name.'),
    onchange: (updateLinks) => onchange({ ...settings, updateLinks }),
  })}
</fieldset>

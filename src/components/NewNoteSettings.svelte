<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { parseNewNoteFields, type NewNoteFrontmatter } from '../lib/new-note-frontmatter';
  import { settingsSwitch } from './SettingsSwitch.svelte';

  let { settings, onchange }: { settings: NewNoteFrontmatter; onchange: (settings: NewNoteFrontmatter) => void } = $props();
</script>

<fieldset class="palette-group">
  <legend>{t('New notes')}</legend>
  {@render settingsSwitch({
    id: 'new-note-frontmatter', label: t('Add YAML frontmatter'), groupRow: true, checked: settings.enabled,
    description: t('Add the creation date and blank fields to new Markdown notes. Templates override these defaults.'),
    onchange: (enabled) => onchange({ ...settings, enabled }),
  })}
  {#if settings.enabled}
    <div class="layout-controls">
      <label for="new-note-fields">{t('Frontmatter fields')}
        <textarea id="new-note-fields" rows="3" value={settings.fields.join('\n')}
          aria-describedby="new-note-fields-description" spellcheck="false"
          onchange={(event) => onchange({ ...settings, fields: parseNewNoteFields(event.currentTarget.value) })}></textarea>
      </label>
    </div>
    <p id="new-note-fields-description" class="muted setting-description">{t('Enter one field name per line.')} {t('The {field} field is included automatically.', { field: 'created' })}</p>
  {/if}
</fieldset>

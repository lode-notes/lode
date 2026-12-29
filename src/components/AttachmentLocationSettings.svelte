<script lang="ts">
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import { t } from '../lib/i18n.svelte';
  import { attachmentFolder, type AttachmentLocation } from '../lib/attachments';
  import { settingsSwitch } from './SettingsSwitch.svelte';

  let { projectName, location, defaultSharedFolder, attachmentFolders, activePath, busy, onchange, oninspect }: {
    projectName: string;
    location: AttachmentLocation;
    defaultSharedFolder: string;
    attachmentFolders: string[];
    activePath: string | undefined;
    busy: boolean;
    onchange: (location: AttachmentLocation) => void;
    oninspect: (trigger: HTMLButtonElement) => void;
  } = $props();
  const destination = $derived(activePath ? attachmentFolder(activePath, location) : undefined);
</script>

<fieldset class="palette-group">
  <legend>{t('Attachments in {project}', { project: projectName })}</legend>
  <div class="layout-controls">
    <label for="attachment-location">{t('Save new attachments')}<select id="attachment-location" value={location.mode} onchange={(event) => {
      const mode = event.currentTarget.value;
      const perNote = location.perNote;
      if (mode === 'shared') onchange({ mode, folder: defaultSharedFolder, perNote });
      else if (mode === 'note' || mode === 'subfolder') onchange({ mode, perNote });
    }}>
      <option value="note">{t('Beside the note')}</option>
      <option value="subfolder">{t('In an Attachments subfolder beside the note')}</option>
      <option value="shared">{t('In one shared project folder')}</option>
    </select></label>
    {#if location.mode === 'shared'}
      <label>{t('Shared folder')}<select value={location.folder} onchange={(event) => onchange({ ...location, mode: 'shared', folder: event.currentTarget.value })}>
        {#each attachmentFolders as folder (folder)}<option value={folder}>{folder}</option>{/each}
      </select></label>
    {/if}
  </div>
  {@render settingsSwitch({
    id: 'attachment-per-note', label: t('Use a subfolder for each note'), groupRow: true,
    description: t('Append {token} to the selected location using the note’s filename without .md.', { token: '{note-name}' }),
    checked: location.perNote === true,
    onchange: (perNote) => onchange({ ...location, perNote }),
  })}
  {#if activePath}
    <p class="muted setting-description">{destination
      ? t('Save new attachments to {folder}.', { folder: destination })
      : t('Save new attachments to the project root.')}</p>
  {/if}
  <button id="open-attachment-inspector" class="secondary" disabled={busy}
    onclick={(event) => oninspect(event.currentTarget)}><Paperclip size={15} /> {t("Attachment inspector")}</button>
</fieldset>

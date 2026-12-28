<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { TreePreferences } from '../lib/vault-organization';
  import { settingsSwitch } from './SettingsSwitch.svelte';

  let { projectName, settings, onchange, gitSyncStatus, onGitSyncStatus }: {
    projectName: string;
    settings: TreePreferences;
    onchange: (settings: TreePreferences) => void;
    gitSyncStatus?: boolean;
    onGitSyncStatus: (enabled: boolean) => void;
  } = $props();
</script>

<fieldset class="palette-group">
  <legend>{t('File tree in {project}', { project: projectName })}</legend>
  {@render settingsSwitch({
    id: 'folder-notes', label: t('Folder notes'), groupRow: true, checked: settings.folderNotes,
    description: t('Click a folder name to open its matching note. Use the arrow or double-click the name to expand or collapse the folder.'),
    onchange: (folderNotes) => onchange({ ...settings, folderNotes }),
  })}
  {@render settingsSwitch({
    id: 'create-folder-notes', label: t('Automatically create folder notes'), groupRow: true, checked: settings.createFolderNotes,
    description: t('Add a blank Markdown note with the same name when you create a folder.'),
    onchange: (createFolderNotes) => onchange({ ...settings, createFolderNotes }),
  })}
</fieldset>
{#if gitSyncStatus !== undefined}
  {@render settingsSwitch({
    id: 'git-sync-status', label: t('Show Git sync status in Files'), checked: gitSyncStatus,
    description: t('On this device, show the last known upstream status for projects with Project Git enabled.'),
    onchange: onGitSyncStatus,
  })}
{/if}

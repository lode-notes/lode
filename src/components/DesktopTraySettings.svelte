<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { settingsSwitch } from './SettingsSwitch.svelte';

  let { closeToTray, minimizeToTray, onclosechange, onminimizechange }: {
    closeToTray: boolean;
    minimizeToTray: boolean;
    onclosechange: (checked: boolean) => void;
    onminimizechange: (checked: boolean) => void;
  } = $props();
</script>

<fieldset class="palette-group">
  <legend>{t('Desktop')}</legend>
  {@render settingsSwitch({
    id: 'close-to-tray', label: t('Close to tray'), checked: closeToTray,
    description: t('Show the tray icon while Lode is running and hide the last window when you close it. Choose Quit Lode from the tray to exit.'),
    onchange: onclosechange,
  })}
  {@render settingsSwitch({
    id: 'minimize-to-tray', label: t('Minimize to tray'), checked: minimizeToTray,
    description: t('Hide minimized windows in the system tray. Choose Open Lode from the tray to restore them.'),
    onchange: onminimizechange,
  })}
</fieldset>

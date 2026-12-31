<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { settingsSwitch } from './SettingsSwitch.svelte';

  let {
    offline, checkingAppUpdates, checkingAppUpdatesManually, downloadingAppUpdate, appUpdateError, appUpdateResult, appUpdaterAvailable,
    autoInstallAppUpdates, autoCheckAppUpdates, oncheck, oninstall, onrelease, onautoinstall, onautocheck,
  }: {
    offline: boolean;
    checkingAppUpdates: boolean;
    checkingAppUpdatesManually: boolean;
    downloadingAppUpdate: boolean;
    appUpdateError: string;
    appUpdateResult: { tag: string | null; downloaded?: boolean; manual?: boolean } | undefined;
    appUpdaterAvailable: boolean;
    autoInstallAppUpdates: boolean;
    autoCheckAppUpdates: boolean;
    oncheck: () => void;
    oninstall: () => void;
    onrelease: (tag: string) => void;
    onautoinstall: (checked: boolean) => void;
    onautocheck: (checked: boolean) => void;
  } = $props();
</script>

<fieldset class="palette-group">
  <legend>{t('Updates')}</legend>
  <div class="settings-row settings-group-row">
    <div>
      <strong>{t('Lode updates')}</strong>
      <p class="muted setting-description" role="status">
        {#if downloadingAppUpdate}{t('Downloading or installing the update…')}
        {:else if checkingAppUpdatesManually}{t('Checking for updates…')}
        {:else if appUpdateError}{appUpdateError}
        {:else if !appUpdateResult}{t('Check for a new Lode release.')}
        {:else if appUpdateResult.downloaded && appUpdateResult.tag}{t('Lode {version} is ready to install.', { version: appUpdateResult.tag })}
        {:else if appUpdateResult.tag}{t('Lode {version} is available.', { version: appUpdateResult.tag })}
        {:else}{t("Lode is up to date.")}{/if}
      </p>
    </div>
    <button class="secondary" disabled={offline || checkingAppUpdates || downloadingAppUpdate} onclick={oncheck}>{t('Check for updates')}</button>
  </div>
  {#if !checkingAppUpdatesManually && appUpdateResult?.tag}
    {@const tag = appUpdateResult.tag}
    {#if appUpdaterAvailable && !appUpdateResult.manual}
      <button class="primary" disabled={checkingAppUpdates || downloadingAppUpdate || (offline && !appUpdateResult.downloaded)} onclick={oninstall}>
        {appUpdateResult.downloaded ? t('Restart and update') : t('Download and update')}
      </button>
    {:else}
      <button class="secondary" onclick={() => onrelease(tag)}>{t('View release on GitHub')}</button>
    {/if}
  {/if}
  {#if appUpdaterAvailable}
    {@render settingsSwitch({
      id: 'auto-install-app-updates', label: t('Automatically install updates'), checked: autoInstallAppUpdates,
      description: t('Check daily, download in the background, and install when you quit Lode.'),
      onchange: onautoinstall,
    })}
  {/if}
  {@render settingsSwitch({
    id: 'auto-check-app-updates', label: t('Automatically check for updates'),
    description: t('Check once a day while Lode is running.'),
    checked: autoCheckAppUpdates || (appUpdaterAvailable && autoInstallAppUpdates),
    disabled: appUpdaterAvailable && autoInstallAppUpdates,
    onchange: onautocheck,
  })}
</fieldset>

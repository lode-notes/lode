<script lang="ts">
  import { t } from '../lib/i18n.svelte';

  let {
    offline, checkingAppUpdates, checkingAppUpdatesManually, downloadingAppUpdate, appUpdateError, appUpdateResult, appUpdaterAvailable,
    autoInstallAppUpdates, autoCheckAppUpdates, oncheck, oninstall, onrelease, onmode,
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
    onrelease: (url: string) => void;
    onmode: (mode: string) => void;
  } = $props();
  const mode = $derived(appUpdaterAvailable && autoInstallAppUpdates ? 'install' : autoCheckAppUpdates ? 'check' : 'off');
  const install = $derived(appUpdaterAvailable && appUpdateResult?.tag && !appUpdateResult.manual && !checkingAppUpdatesManually);
  const release = $derived('https://github.com/lode-notes/lode/releases/' + (appUpdateResult?.tag ? `tag/${encodeURIComponent(appUpdateResult.tag)}` : 'latest'));
</script>

<fieldset class="palette-group">
  <legend>{t('Updates')}</legend>
  <div class="settings-row settings-group-row">
    <div>
      <strong>{t('Lode updates')}</strong>
      <p class="muted setting-description" role="status">
        {#if downloadingAppUpdate}{t('Downloading or installing the update…')}
        {:else if offline && !appUpdateResult?.downloaded}{t('Turn off Offline mode to check for updates.')}
        {:else if checkingAppUpdatesManually}{t('Checking for updates…')}
        {:else if appUpdateError}{appUpdateError}
        {:else if !appUpdateResult}{t('Check for a new Lode release.')}
        {:else if appUpdateResult.downloaded && appUpdateResult.tag}{t('Lode {version} is ready to install.', { version: appUpdateResult.tag })}
        {:else if appUpdateResult.tag}{t('Lode {version} is available.', { version: appUpdateResult.tag })}
        {:else}{t("Lode is up to date.")}{/if}
      </p>
    </div>
    {#if install}
      <button class="primary" disabled={checkingAppUpdates || downloadingAppUpdate || (offline && !appUpdateResult?.downloaded)} onclick={oninstall}>
        {appUpdateResult?.downloaded ? t('Restart and update') : t('Download and update')}
      </button>
    {:else}
      <button class="secondary" disabled={offline || checkingAppUpdates || downloadingAppUpdate} onclick={oncheck}>{t('Check for updates')}</button>
    {/if}
  </div>
  <div class="settings-row">
    <div>
      <label for="update-mode">{t('Automatic updates')}</label>
      {#if mode !== 'off'}
        <p class="muted setting-description">{mode === 'install' ? t('Check daily, download in the background, and install when you quit Lode.') : t('Check once a day while Lode is running.')}</p>
      {/if}
    </div>
    <select id="update-mode" value={mode} onchange={(event) => onmode(event.currentTarget.value)}>
      {#if appUpdaterAvailable}<option value="install">{t('Automatically install updates')}</option>{/if}
      <option value="check">{t('Automatically check for updates')}</option>
      <option value="off">{t('Off')}</option>
    </select>
  </div>
  <a href={release} onclick={(event) => { event.preventDefault(); onrelease(release); }}>{t('Download manually from GitHub')}</a>
</fieldset>

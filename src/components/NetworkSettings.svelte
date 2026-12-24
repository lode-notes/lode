<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { networkSettings, setOfflineMode, setRemoteMedia } from '../lib/network-settings.svelte';
  import { message } from '../lib/workspace.svelte';

  let saving = $state(false);
  let error = $state('');

  async function changeOffline(input: HTMLInputElement) {
    saving = true;
    error = '';
    try {
      await setOfflineMode(input.checked);
    } catch (problem) {
      input.checked = networkSettings.offline;
      error = message(problem);
    } finally {
      saving = false;
    }
  }

  function changeRemoteMedia(input: HTMLInputElement) {
    error = '';
    try {
      setRemoteMedia(input.checked);
    } catch (problem) {
      input.checked = networkSettings.remoteMedia;
      error = message(problem);
    }
  }
</script>

<fieldset class="palette-group">
  <legend>{t('Network')}</legend>
  <div class="settings-row settings-group-row">
    <div>
      <label for="offline-mode">{t('Offline mode')}</label>
      <p id="offline-mode-description" class="muted setting-description">
        {t('Pause Lode network activity, including Sync, catalogs, update checks, and plugin requests.')}
      </p>
    </div>
    <input id="offline-mode" type="checkbox" role="switch" class="settings-switch"
      checked={networkSettings.offline} disabled={saving} aria-describedby="offline-mode-description"
      onchange={(event) => changeOffline(event.currentTarget)} />
  </div>
  <div class="settings-row">
    <div>
      <label for="remote-media">{t('Allow remote media')}</label>
      <p id="remote-media-description" class="muted setting-description">
        {t('Load external images, audio, and video embedded in notes while online. Local previews remain available.')}
      </p>
    </div>
    <input id="remote-media" type="checkbox" role="switch" class="settings-switch"
      checked={networkSettings.remoteMedia} aria-describedby="remote-media-description"
      onchange={(event) => changeRemoteMedia(event.currentTarget)} />
  </div>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
</fieldset>

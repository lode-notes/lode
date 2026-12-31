import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { t } from './i18n.svelte';

const offlineKey = 'lode.offline-mode';
const mediaKey = 'lode.remote-media';
const changes = new EventTarget();
let network = new AbortController();

export const networkSettings = $state({ offline: true, remoteMedia: false });

function saved(key: string) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

function apply(offline: boolean, remoteMedia: boolean) {
  if (offline === networkSettings.offline && remoteMedia === networkSettings.remoteMedia) return;
  if (offline !== networkSettings.offline) {
    if (offline) network.abort(new Error(t('Network activity is paused in Offline mode.')));
    else network = new AbortController();
  }
  networkSettings.offline = offline;
  networkSettings.remoteMedia = remoteMedia;
  changes.dispatchEvent(new Event('change'));
}

export async function initializeNetworkSettings() {
  const native = isTauri();
  window.addEventListener('storage', ({ key }) => {
    if (key === mediaKey || key === offlineKey || key === null) {
      apply(native ? networkSettings.offline : saved(offlineKey) !== 'false', saved(mediaKey) === 'true');
    }
  });
  if (native) {
    let changed = false;
    await listen<boolean>('offline-mode-changed', ({ payload }) => {
      changed = true;
      apply(payload, saved(mediaKey) === 'true');
    });
    const offline = await invoke<boolean>('offline_mode');
    if (!changed) apply(offline, saved(mediaKey) === 'true');
  } else {
    apply(saved(offlineKey) !== 'false', saved(mediaKey) === 'true');
  }
}

export async function setOfflineMode(enabled: boolean) {
  if (isTauri()) enabled = await invoke<boolean>('offline_mode', { enabled });
  else localStorage.setItem(offlineKey, String(enabled));
  apply(enabled, networkSettings.remoteMedia);
}

export function setRemoteMedia(enabled: boolean) {
  localStorage.setItem(mediaKey, String(enabled));
  apply(networkSettings.offline, enabled);
}

export function onNetworkSettingsChange(update: () => void, signal: AbortSignal) {
  changes.addEventListener('change', update, { signal });
}

export function onlineSignal() {
  if (networkSettings.offline) throw new Error(t('Network activity is paused in Offline mode.'));
  return network.signal;
}

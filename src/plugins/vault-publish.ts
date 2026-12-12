const key = 'lode.plugin.vault-publish.v1';

export const loadVaultPublish = () => import('./vault-publish/VaultPublish.svelte');

export function vaultPublishInstalled() {
  try { return localStorage.getItem(key) === 'installed'; }
  catch { return false; }
}

export function setVaultPublishInstalled(installed: boolean) {
  if (installed) localStorage.setItem(key, 'installed');
  else localStorage.removeItem(key);
}

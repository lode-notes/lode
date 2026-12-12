const key = 'lode.plugin.vault-git.v1';

export const loadVaultGit = () => import('./vault-git/VaultGit.svelte');

export function vaultGitInstalled() {
  try { return localStorage.getItem(key) === 'installed'; }
  catch { return false; }
}

export function setVaultGitInstalled(installed: boolean) {
  if (installed) localStorage.setItem(key, 'installed');
  else localStorage.removeItem(key);
}

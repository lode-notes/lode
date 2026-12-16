const key = 'lode.plugin.frontmatter-migrations.v1';

export function frontmatterMigrationsInstalled() {
  try { return localStorage.getItem(key) === 'installed'; }
  catch { return false; }
}

export function setFrontmatterMigrationsInstalled(installed: boolean) {
  if (installed) localStorage.setItem(key, 'installed');
  else localStorage.removeItem(key);
}

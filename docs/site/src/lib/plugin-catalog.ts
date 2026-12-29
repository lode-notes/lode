export const catalogSources = [
  { id: 'official', name: 'Official', repo: 'lode-notes/official-plugins', file: 'catalog-v1.6.json' },
  { id: 'community', name: 'Community', repo: 'lode-notes/community-plugins', file: 'catalog.json' },
] as const;

type Plugin = {
  name: string;
  author: string;
  description: string;
  version: string;
  apiVersion: number;
  release: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function latestPlugins(catalog: unknown) {
  if (!isRecord(catalog) || (catalog.format !== 1 && catalog.format !== 2) || !Array.isArray(catalog.plugins)) {
    throw new Error('Unrecognized plugin catalog');
  }
  const blocked = new Set(Array.isArray(catalog.blocked) ? catalog.blocked : []);
  const latest = new Map<string, Plugin>();
  const byVersion = new Intl.Collator('en', { numeric: true });

  for (const entry of catalog.plugins) {
    if (!isRecord(entry)) continue;
    const { id, name, author, description, version, apiVersion, repository, tag, sha256 } = entry;
    if (typeof id !== 'string' || !id || typeof name !== 'string' || !name ||
        typeof author !== 'string' || typeof description !== 'string' ||
        typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) ||
        typeof apiVersion !== 'number' || !Number.isSafeInteger(apiVersion) || apiVersion < 1 ||
        typeof repository !== 'string' || !/^[\w-]+\/[\w.-]+$/.test(repository) || repository.endsWith('/.') || repository.endsWith('/..') ||
        typeof tag !== 'string' || !tag || tag === '.' || tag === '..' ||
        typeof sha256 !== 'string' || blocked.has(sha256)) continue;

    const previous = latest.get(id);
    if (previous && byVersion.compare(previous.version, version) >= 0) continue;
    latest.set(id, { name, author, description, version, apiVersion, release: `https://github.com/${repository}/releases/tag/${encodeURIComponent(tag)}` });
  }

  return [...latest.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

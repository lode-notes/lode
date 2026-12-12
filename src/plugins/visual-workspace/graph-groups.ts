import type { VaultSearchClient } from '../../lib/search-client';
import type { SearchDocument } from '../../lib/vault-search';

export interface ColorGroup { query: string; color: string }
export const colorGroupLimit = 12;
const groupKey = (project: string | null) => 'lode.graph-colors.v1.' + JSON.stringify(project);

export function readColorGroups(project: string | null): ColorGroup[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(groupKey(project)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((group): group is ColorGroup => Boolean(group && typeof group.query === 'string' &&
      group.query.trim() && group.query.length <= 1_000 && typeof group.color === 'string' && /^#[\da-f]{6}$/iu.test(group.color))).slice(0, colorGroupLimit) : [];
  } catch { return []; }
}

export function writeColorGroups(project: string | null, groups: readonly ColorGroup[]) {
  localStorage.setItem(groupKey(project), JSON.stringify(groups));
}

export async function graphColors(search: Pick<VaultSearchClient, 'run'>, documents: readonly SearchDocument[], groups: readonly ColorGroup[], signal: AbortSignal) {
  const colors = new Map<string, string>();
  const errors: string[] = [];
  for (const { query, color } of groups) {
    signal.throwIfAborted();
    try {
      const { paths } = await search.run(documents, { query, matchCase: false, limit: 0, offset: 0, sort: 'path', excludedFolders: [] }, signal);
      for (const path of paths) if (!colors.has(path)) colors.set(path, color);
    } catch (error) {
      signal.throwIfAborted();
      errors.push(`${query} · ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  signal.throwIfAborted();
  return { colors, errors };
}

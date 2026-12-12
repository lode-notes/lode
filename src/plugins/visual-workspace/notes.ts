import type { noteProperties } from '../../lib/frontmatter';
import { noteTitle } from '../../lib/paths';

export interface BoardRow { path: string; fields: ReturnType<typeof noteProperties>['fields'] }

export function boardColumns(rows: readonly BoardRow[], property: string, query: string) {
  const columns = new Map<string | null, BoardRow[]>();
  const search = query.trim().toLowerCase();
  for (const row of rows) {
    if (!row.path.toLowerCase().includes(search)) continue;
    const value = row.fields.find(({ name }) => name === property)?.value;
    const label = value && value.type !== 'list' && value.input.trim() || null;
    const cards = columns.get(label);
    if (cards) cards.push(row);
    else columns.set(label, [row]);
  }
  return [...columns].sort(([a], [b]) => a === b ? 0 : a === null ? 1 : b === null ? -1 : a.localeCompare(b));
}

export const compareNotes = (a: string, b: string) => noteTitle(a).localeCompare(noteTitle(b)) || a.localeCompare(b);

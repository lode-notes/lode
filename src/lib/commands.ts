import type Search from '@lucide/svelte/icons/search';

export type PaletteScope = 'all' | 'commands' | 'notes' | 'headings' | 'bookmarks';

export interface PaletteEntry {
  id: string;
  title: string;
  detail: string;
  icon: typeof Search;
  run: () => void | Promise<void>;
  shortcut?: string;
  keywords?: string;
}

function matchWord(text: string, word: string) {
  const start = text.indexOf(word);
  if (start >= 0) return start === 0 ? 60 : 45 - Math.min(start, 16);

  let position = 0;
  let gaps = 0;
  for (const letter of word) {
    const next = text.indexOf(letter, position);
    if (next === -1) return -1;
    gaps += next - position;
    position = next + 1;
  }
  return Math.max(1, 18 - gaps);
}

export function rankEntries<Entry extends Pick<PaletteEntry, 'title' | 'detail' | 'keywords'>>(entries: readonly Entry[], term: string) {
  const words = term.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [...entries];
  return entries.flatMap((entry) => {
    const title = entry.title.toLocaleLowerCase();
    const context = `${entry.detail} ${entry.keywords ?? ''}`.toLocaleLowerCase();
    let score = 0;
    for (const word of words) {
      const match = matchWord(title, word);
      if (match < 0 && !context.includes(word)) return [];
      score += match < 0 ? 1 : match;
    }
    return [{ entry, score }];
  }).sort((a, b) => b.score - a.score).map(({ entry }) => entry);
}

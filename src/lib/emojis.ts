import catalog from './emoji-data.tsv?raw';

export interface Emoji {
  glyph: string;
  title: string;
}

function searchText(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[:_\u2010-\u2015-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Unicode emoji-test.txt and CLDR annotations. See docs/licenses/unicode-emoji.txt.
const entries = catalog.trimEnd().split(/\r?\n/).map((row) => {
  const [glyph, title, keywords = ''] = row.split('\t');
  const name = searchText(title);
  return { emoji: { glyph, title }, name, keywords: searchText(keywords) };
});

const glyphKey = (glyph: string) => glyph.replace(/[\uFE0E\uFE0F]/g, '');
const byGlyph = new Map(entries.map(({ emoji }) => [glyphKey(emoji.glyph), emoji]));

export function emojiForGlyph(glyph: string): Emoji | undefined {
  return byGlyph.get(glyphKey(glyph));
}

export function searchEmojis(query: string): Emoji[] {
  const exactGlyph = emojiForGlyph(query.trim());
  if (exactGlyph) return [exactGlyph];
  const text = searchText(query);
  if (!text) return [];
  const words = text.split(' ');
  return entries.flatMap(({ emoji, name, keywords }) => {
    if (!words.every((word) => name.includes(word) || keywords.includes(word))) return [];
    const rank = name === text ? 0 : name.startsWith(text) ? 1 : name.includes(text) ? 2
      : words.every((word) => name.includes(word)) ? 3 : 4;
    return [{ emoji, rank }];
  }).sort((a, b) => a.rank - b.rank).slice(0, 60).map(({ emoji }) => emoji);
}

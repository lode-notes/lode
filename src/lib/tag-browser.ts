import { tagInBranch, tagKey, tagName } from './note-tags';

export type TagSort = 'name' | 'usage' | 'recent';
export type TagColor = keyof typeof tagColors;
export const tagColors = {
  red: '#e34b58', orange: '#d57925', yellow: '#bd920a', green: '#34a063',
  blue: '#4387e6', purple: '#9364e3', pink: '#d45d9e', gray: '#8b92a0',
};
export type TagMove = { from: string; to: string };

const colorKey = (project: string | null) => `lode.tag-colors.v1:${JSON.stringify(project)}`;

export function loadTagColors(project: string | null) {
  const colors = new Map<string, TagColor>();
  try {
    for (const [key, color] of Object.entries(JSON.parse(localStorage.getItem(colorKey(project)) ?? '{}'))) {
      if (tagName(key) && typeof color === 'string' && Object.hasOwn(tagColors, color)) colors.set(tagKey(key), color as TagColor);
    }
  } catch { /* The browser may block local storage. */ }
  return colors;
}

export function saveTagColors(project: string | null, colors: ReadonlyMap<string, TagColor>) {
  try { localStorage.setItem(colorKey(project), JSON.stringify(Object.fromEntries(colors))); }
  catch { /* Keep session colors available. */ }
}

export function planTagMoves(names: readonly string[], input: string): TagMove[] | undefined {
  const parent = input.trim() ? tagName(input) : '';
  if (parent === undefined) return;
  const selected = new Set(names.map(tagKey));
  if (parent && [...selected].some((key) => tagInBranch(tagKey(parent), key))) return;
  return names.filter((name) => {
    const parts = tagKey(name).split('/');
    parts.pop();
    return !parts.some((_, index) => selected.has(parts.slice(0, index + 1).join('/')));
  }).map((from) => {
    const leaf = from.slice(from.lastIndexOf('/') + 1);
    return { from, to: parent ? `${parent}/${leaf}` : leaf };
  }).filter(({ from, to }) => tagKey(from) !== tagKey(to));
}

export function tagMover(moves: readonly TagMove[]) {
  const roots = new Map(moves.map(({ from, to }) => [tagKey(from), to]));
  return (name: string) => {
    const parts = name.normalize('NFC').split('/');
    for (let depth = parts.length; depth > 0; depth--) {
      const destination = roots.get(tagKey(parts.slice(0, depth).join('/')));
      if (destination !== undefined) return [destination, ...parts.slice(depth)].join('/');
    }
  };
}

export function moveTagColors(colors: ReadonlyMap<string, TagColor>, moves: readonly TagMove[]) {
  const move = tagMover(moves);
  const next = new Map(colors);
  const relocated = new Map<string, TagColor>();
  for (const [key, color] of colors) {
    const name = move(key);
    if (name === undefined) continue;
    next.delete(key);
    const target = tagKey(name);
    if (!relocated.has(target)) relocated.set(target, color);
  }
  for (const [key, color] of relocated) if (!next.has(key)) next.set(key, color);
  return next;
}

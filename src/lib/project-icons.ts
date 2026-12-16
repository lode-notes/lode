import { noteProperties } from './frontmatter';
import { parentPath, safeRelative } from './paths';

export interface ProjectIcon { glyph: string; color?: string }
export interface IconAssignment extends ProjectIcon { descendants?: boolean }

export const iconChoices = {
  book: 'Book', calendar: 'Calendar', check: 'Checklist', code: 'Code', flag: 'Flag',
  folder: 'Folder', heart: 'Heart', image: 'Image', idea: 'Idea', link: 'Link',
  music: 'Music', pin: 'Pin', rocket: 'Rocket', star: 'Star', tag: 'Tag', target: 'Target',
} as const;

const emoji = /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?)*)$/u;

export function iconGlyph(value: string) {
  const glyph = value.trim();
  return Object.hasOwn(iconChoices, glyph) || (glyph.length <= 32 && emoji.test(glyph)) ? glyph : undefined;
}

export function iconColor(value: unknown) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/iu.test(value) ? value : undefined;
}

export function frontmatterIcon(source: string | undefined): ProjectIcon | undefined {
  if (!source) return;
  const { fields } = noteProperties(source);
  const value = fields.find(({ name }) => name === 'icon')?.data;
  const glyph = typeof value === 'string' ? iconGlyph(value) : undefined;
  if (glyph) return { glyph, color: iconColor(fields.find(({ name }) => name === 'icon-color')?.data) };
}

export function resolveProjectIcon(icons: ReadonlyMap<string, IconAssignment>, path: string, property?: ProjectIcon) {
  const direct = icons.get(path) ?? property;
  if (direct) return direct;
  for (let item = path; item;) {
    item = parentPath(item);
    const inherited = icons.get(item);
    if (inherited?.descendants) return inherited;
  }
}

export const projectIconKey = (root: string | null) => 'lode.project.icons.v1.' + JSON.stringify(root);
export const projectIconsInstalledKey = 'lode.plugin.project-icons.v1';

export function projectIconsInstalled() {
  try { return localStorage.getItem(projectIconsInstalledKey) === 'installed'; }
  catch { return false; }
}

export function loadProjectIcons(root: string | null) {
  const icons = new Map<string, IconAssignment>();
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(projectIconKey(root)) ?? 'null');
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return icons;
    for (const [path, value] of Object.entries(entries)) {
      if (!safeRelative(path) || !value || typeof value.glyph !== 'string') continue;
      const glyph = iconGlyph(value.glyph);
      if (glyph) icons.set(path, { glyph, color: iconColor(value.color), descendants: value.descendants === true });
    }
  } catch { /* Project icons can be unavailable in profiles without local storage. */ }
  return icons;
}

export function saveProjectIcons(root: string | null, icons: ReadonlyMap<string, IconAssignment>) {
  localStorage.setItem(projectIconKey(root), JSON.stringify(Object.fromEntries(icons)));
}

import { Document, YAMLMap } from 'yaml';
import { frontmatter } from './frontmatter';
import { formatLocalDate } from './local-date';

export interface NewNoteFrontmatter {
  enabled: boolean;
  fields: string[];
}

export const newNoteFrontmatterKey = 'lode.new-note-frontmatter.v1';

export function parseNewNoteFields(text: string) {
  return [...new Set(text.split(/\r\n?|\n/u).map((field) => field.trim())
    .filter((field) => field && field !== 'created'))];
}

export function normalizeNewNoteFrontmatter(value: unknown): NewNoteFrontmatter {
  const settings = value as Partial<NewNoteFrontmatter> | null | undefined;
  const fields = Array.isArray(settings?.fields) ? settings.fields.filter((field) => typeof field === 'string') : [];
  return { enabled: settings?.enabled === true, fields: parseNewNoteFields(fields.join('\n')) };
}

export function loadNewNoteFrontmatter() {
  try { return normalizeNewNoteFrontmatter(JSON.parse(localStorage.getItem(newNoteFrontmatterKey) ?? 'null')); }
  catch { return normalizeNewNoteFrontmatter(null); }
}

export function addNewNoteFrontmatter(markdown: string, settings: NewNoteFrontmatter, now: Date) {
  if (!settings.enabled || frontmatter(markdown)) return markdown;
  const yaml = new Document(new YAMLMap());
  yaml.set('created', formatLocalDate(now, 'YYYY-MM-DD'));
  for (const field of settings.fields) yaml.set(field, null);
  const newline = /\r?\n/u.exec(markdown)?.[0] ?? '\n';
  const header = `---\n${yaml.toString({ nullStr: '', lineWidth: 0 })}---\n\n`.replace(/\n/g, newline);
  const bom = markdown.startsWith('\uFEFF') ? 1 : 0;
  return markdown.slice(0, bom) + header + markdown.slice(bom);
}

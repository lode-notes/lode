import { formatLocalDate } from './local-date';
import { isMarkdown, noteTitle, parentPath, pathInFolder, safeRelative } from './paths';
import type { VaultEntry } from './vault';

export const templatesFolder = 'Templates';

const placeholder = /{{[ \t]*(?:(title|path|folder|selection|cursor)|(date(?:[+-]\d{1,6}[dw]?)?|time)(?:[ \t]*:[ \t]*([^{}\r\n]*?))?|prompt:[ \t]*([^{}\r\n]*?))[ \t]*}}/g;
const include = /{{[ \t]*include:[ \t]*([^{}\r\n]*?)[ \t]*}}/g;
const dateFormat = 'YYYY-MM-DD';

export function templateFolderPath(entries: readonly VaultEntry[]) {
  const folders = entries.filter(({ path, kind }) => kind === 'folder' && path.toLowerCase() === templatesFolder.toLowerCase());
  return folders.find(({ path }) => path === templatesFolder)?.path ?? folders[0]?.path ?? templatesFolder;
}

export function templatePaths(entries: readonly VaultEntry[], folder: string) {
  return entries.filter(({ path, kind }) => kind === 'note' && pathInFolder(path, folder))
    .map(({ path }) => path).sort((a, b) => a.localeCompare(b));
}

export function templateDate(now: Date) {
  return formatLocalDate(now, dateFormat);
}

export function folderTemplatePath(paths: readonly string[], templateFolder: string, folder: string) {
  if (folder === templateFolder || pathInFolder(folder, templateFolder)) return;
  const defaults = `${templateFolder}/_defaults`;
  for (let current = folder; ; current = parentPath(current)) {
    const expected = `${defaults}/${current ? `${current}/` : ''}Default.md`;
    if (paths.includes(expected)) return expected;
    if (!current) return;
  }
}

export async function expandTemplate(path: string, read: (path: string) => Promise<string>, paths: readonly string[], folder: string) {
  const sources = new Map<string, string>();
  let remainingIncludes = 100;
  let remainingText = 2_000_000;

  async function expand(path: string, stack: readonly string[]): Promise<string> {
    if (stack.includes(path)) throw new Error(`Circular template include: ${[...stack, path].join(' → ')}.`);
    if (stack.length > 16 || (stack.length && --remainingIncludes < 0)) throw new Error('Too many nested template includes.');
    let source = sources.get(path);
    if (source === undefined) {
      source = (await read(path)).replace(/^\uFEFF/, '');
      sources.set(path, source);
    }
    if (stack.length && (remainingText -= source.length) < 0) throw new Error('The included templates are too large.');
    let output = '';
    let start = 0;
    for (const match of source.matchAll(include)) {
      const [token, reference] = match;
      const relative = reference.trim();
      const target = `${folder}/${isMarkdown(relative) ? relative : `${relative}.md`}`;
      if (!safeRelative(relative) || !paths.includes(target)) throw new Error(`Template include “${relative}” is unavailable.`);
      output += source.slice(start, match.index) + await expand(target, [...stack, path]);
      start = match.index + token.length;
    }
    return output + source.slice(start);
  }

  return expand(path, []);
}

export function templateFields(markdown: string) {
  const fields = new Set<string>();
  for (const [, , , , prompt] of markdown.matchAll(placeholder)) {
    const label = prompt?.trim();
    if (label) fields.add(label);
  }
  return [...fields];
}

export interface RenderedTemplate {
  markdown: string;
  cursor?: number;
}

export function renderTemplate(markdown: string, path: string, answers: ReadonlyMap<string, string>,
  { now = new Date(), date = now, selection = '' }: { now?: Date; date?: Date; selection?: string } = {},
): RenderedTemplate {
  const values = {
    title: noteTitle(path), path, folder: parentPath(path), selection,
  };
  const source = markdown.replace(/^\uFEFF/, '');
  let output = '';
  let start = 0;
  let cursor: number | undefined;
  for (const match of source.matchAll(placeholder)) {
    const [token, key, clock, pattern, prompt] = match;
    output += source.slice(start, match.index);
    start = match.index + token.length;
    if (key === 'cursor') cursor ??= output.replace(/\r\n?/g, '\n').length;
    else if (key) output += values[key as keyof typeof values];
    else if (clock === 'time') output += formatLocalDate(now, pattern?.trim() || 'HH:mm');
    else if (clock) {
      const days = Number(clock.slice(4).replace(/[dw]$/, '')) * (clock.endsWith('w') ? 7 : 1);
      const day = new Date(date);
      if (days) day.setDate(day.getDate() + days);
      output += day.getFullYear() >= 1 && day.getFullYear() <= 9999 ? formatLocalDate(day, pattern?.trim() || dateFormat) : token;
    } else output += answers.get(prompt?.trim() ?? '') ?? token;
  }
  return { markdown: output + source.slice(start), cursor };
}

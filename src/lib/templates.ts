import { importedDate, readImportedCommand } from './imported-template';
import { formatLocalDate } from './local-date';
import { fileName, isMarkdown, noteTitle, parentPath, pathInFolder, safeRelative } from './paths';
import type { VaultEntry } from './vault';

export const templatesFolder = 'Templates';

const directive = /(?<imported><%[\s\S]*?(?:%>|$))|{{[ \t]*(?:(?<key>title|path|folder|selection|cursor)|(?<clock>date(?:[+-]\d{1,6}[dw]?)?|time)(?:[ \t]*:[ \t]*(?<pattern>[^{}\r\n]*?))?|(?<action>prompt|include):[ \t]*(?<input>[^{}\r\n]*?))[ \t]*}}/g;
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

function importedInclude(path: string, paths: readonly string[], folder: string) {
  const relative = (/^!?\[\[(.+)\]\]$/.exec(path)?.[1] ?? path).trim();
  if (!safeRelative(relative) || /[\[\]#|]/.test(relative)) return;
  const note = isMarkdown(relative) ? relative : `${relative}.md`;
  const exact = pathInFolder(note, folder) ? note : `${folder}/${note}`;
  if (paths.includes(exact)) return exact;
  if (note.includes('/')) return;
  const matches = paths.filter((path) => pathInFolder(path, folder) && fileName(path) === note);
  if (matches.length === 1) return matches[0];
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
    for (const match of source.matchAll(directive)) {
      const { imported, action, input } = match.groups!;
      let target: string | undefined;
      if (imported) {
        const command = readImportedCommand(imported);
        if (command?.kind !== 'include') continue;
        target = importedInclude(command.path, paths, folder);
        if (!target) continue;
      } else if (action === 'include') {
        const relative = input.trim();
        target = `${folder}/${isMarkdown(relative) ? relative : `${relative}.md`}`;
        if (!safeRelative(relative) || !paths.includes(target)) throw new Error(`Template include “${relative}” is unavailable.`);
      } else continue;
      output += source.slice(start, match.index) + await expand(target, [...stack, path]);
      start = match.index + match[0].length;
    }
    return output + source.slice(start);
  }

  return expand(path, []);
}

export function templateFields(markdown: string) {
  const fields = new Map<string, string | undefined>();
  for (const match of markdown.matchAll(directive)) {
    const { imported, action, input } = match.groups!;
    const command = imported ? readImportedCommand(imported) : undefined;
    const label = command?.kind === 'prompt' ? command.label : action === 'prompt' ? input.trim() : undefined;
    if (label && !fields.has(label)) fields.set(label, command?.kind === 'prompt' ? command.defaultValue : undefined);
  }
  return [...fields].map(([label, defaultValue]) => ({ label, defaultValue }));
}

export interface RenderedTemplate {
  markdown: string;
  cursor?: number;
  preservedCommands?: number;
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
  let preservedCommands = 0;
  for (const match of source.matchAll(directive)) {
    const [token] = match;
    const { imported, key, clock, pattern, action, input } = match.groups!;
    output += source.slice(start, match.index);
    start = match.index + token.length;
    if (imported) {
      const command = readImportedCommand(imported);
      if (command?.kind === 'cursor') cursor ??= output.replace(/\r\n?/g, '\n').length;
      else {
        const text = command?.kind === 'title' ? values.title : command?.kind === 'selection' ? selection
          : command?.kind === 'date' ? importedDate(now, command.format, command.offset)
          : command?.kind === 'prompt' ? answers.get(command.label) : undefined;
        if (text === undefined) preservedCommands++;
        output += text ?? token;
      }
    } else if (key === 'cursor') cursor ??= output.replace(/\r\n?/g, '\n').length;
    else if (key) output += values[key as keyof typeof values];
    else if (clock === 'time') output += formatLocalDate(now, pattern?.trim() || 'HH:mm');
    else if (clock) {
      const days = Number(clock.slice(4).replace(/[dw]$/, '')) * (clock.endsWith('w') ? 7 : 1);
      const day = new Date(date);
      if (days) day.setDate(day.getDate() + days);
      output += day.getFullYear() >= 1 && day.getFullYear() <= 9999 ? formatLocalDate(day, pattern?.trim() || dateFormat) : token;
    } else output += (action === 'prompt' ? answers.get(input.trim()) : undefined) ?? token;
  }
  return { markdown: output + source.slice(start), cursor, ...(preservedCommands ? { preservedCommands } : {}) };
}

import { t } from './i18n.svelte';
import { importedDate, readImportedCommand } from './imported-template';
import { frontmatter } from './frontmatter';
import { formatLocalDate } from './local-date';
import { fileName, isMarkdown, noteTitle, parentPath, pathInFolder, safeRelative } from './paths';
import type { VaultEntry } from './vault';

export const templatesFolder = 'Templates';

export function slashTemplate(source: string) {
  const header = frontmatter(source);
  if (!header) return;
  const field = /^slash:[ \t]+(["']?)(\/[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*)\1[ \t]*(?:#[^\r\n]*)?\r?$/mu.exec(header.text);
  if (!field) return;
  const remaining = header.text.replace(field[0] + '\n', '');
  return {
    shortcut: field[2],
    markdown: remaining.trim() ? source.slice(0, header.start) + remaining + source.slice(header.start + header.text.length)
      : source.slice(header.end),
  };
}

const sectionDirective = /(?<![^\r\n])[ \t]*{{[ \t]*(?:#if:[ \t]*(?<condition>[^{}\r\n]+?)|(?<endCondition>\/if))[ \t]*}}[ \t]*(?:\r\n|[\r\n]|$)/;
const valueDirective = /(?<imported><%[\s\S]*?(?:%>|$))|{{[ \t]*(?:(?<key>title|path|folder|selection|cursor)|(?<clock>date(?:[+-]\d{1,6}[dw]?)?|time)(?:[ \t]*:[ \t]*(?<pattern>[^{}\r\n]*?))?|(?<action>prompt|include):[ \t]*(?<input>[^{}\r\n]*?))[ \t]*}}/;
const directive = new RegExp(`${sectionDirective.source}|${valueDirective.source}`, 'g');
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
    if (stack.includes(path)) throw new Error(t('Circular template include: {paths}.', { paths: [...stack, path].join(' → ') }));
    if (stack.length > 16 || (stack.length && --remainingIncludes < 0)) throw new Error(t('Too many nested template includes.'));
    let source = sources.get(path);
    if (source === undefined) {
      source = (await read(path)).replace(/^\uFEFF/, '');
      source = slashTemplate(source)?.markdown ?? source;
      sources.set(path, source);
    }
    if (stack.length && (remainingText -= source.length) < 0) throw new Error(t('The included templates are too large.'));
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
        if (!safeRelative(relative) || !paths.includes(target)) throw new Error(t('Template include “{path}” is unavailable.', { path: relative }));
      } else continue;
      output += source.slice(start, match.index) + await expand(target, [...stack, path]);
      start = match.index + match[0].length;
    }
    return output + source.slice(start);
  }

  return expand(path, []);
}

function templateDirectives(source: string) {
  const matches = [...source.matchAll(directive)];
  const sectionEnds = new Map<RegExpMatchArray, number>();
  const open: RegExpMatchArray[] = [];
  for (const match of matches) {
    const { condition, endCondition } = match.groups!;
    if (condition !== undefined) open.push(match);
    else if (endCondition) {
      const start = open.pop();
      if (!start?.groups?.condition.trim()) continue;
      const end = match.index! + match[0].length;
      sectionEnds.set(start, end);
      sectionEnds.set(match, end);
    }
  }
  return { matches, sectionEnds };
}

export function templateFields(markdown: string) {
  const { matches, sectionEnds } = templateDirectives(markdown.replace(/^\uFEFF/, ''));
  const fields = new Map<string, { label: string; defaultValue?: string; checkbox?: true }>();
  for (const match of matches) {
    const { imported, action, input, condition } = match.groups!;
    const command = imported ? readImportedCommand(imported) : undefined;
    const label = command?.kind === 'prompt' ? command.label : action === 'prompt' ? input.trim() : undefined;
    const sectionLabel = condition?.trim();
    if (label && (!fields.has(label) || fields.get(label)?.checkbox)) {
      fields.set(label, { label, defaultValue: command?.kind === 'prompt' ? command.defaultValue : undefined });
    } else if (sectionLabel && sectionEnds.has(match) && !fields.has(sectionLabel)) {
      fields.set(sectionLabel, { label: sectionLabel, checkbox: true });
    }
  }
  return [...fields.values()];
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
  const { matches, sectionEnds } = templateDirectives(source);
  let output = '';
  let start = 0;
  let cursor: number | undefined;
  let preservedCommands = 0;
  for (const match of matches) {
    const [token] = match;
    const index = match.index!;
    if (index < start) continue;
    const { imported, key, clock, pattern, action, input, condition } = match.groups!;
    output += source.slice(start, index);
    start = index + token.length;
    const sectionEnd = sectionEnds.get(match);
    if (sectionEnd !== undefined) {
      if (condition && !answers.get(condition.trim())?.trim()) start = sectionEnd;
    } else if (imported) {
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

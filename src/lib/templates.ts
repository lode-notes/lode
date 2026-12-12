import { pathInFolder } from './paths';
import type { VaultEntry } from './vault';

export const templatesFolder = 'Templates';

const placeholder = /{{[ \t]*(?:(title|date|time)|prompt:[ \t]*([^{}\r\n]*?))[ \t]*}}/g;
const twoDigits = (value: number) => String(value).padStart(2, '0');

export function templateFolderPath(entries: readonly VaultEntry[]) {
  const folders = entries.filter(({ path, kind }) => kind === 'folder' && path.toLowerCase() === templatesFolder.toLowerCase());
  return folders.find(({ path }) => path === templatesFolder)?.path ?? folders[0]?.path ?? templatesFolder;
}

export function templatePaths(entries: readonly VaultEntry[], folder: string) {
  return entries.filter(({ path, kind }) => kind === 'note' && pathInFolder(path, folder))
    .map(({ path }) => path).sort((a, b) => a.localeCompare(b));
}

export function templateDate(now: Date) {
  return `${String(now.getFullYear()).padStart(4, '0')}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`;
}

export function templateFields(markdown: string) {
  const fields = new Set<string>();
  for (const [, , prompt] of markdown.matchAll(placeholder)) {
    const label = prompt?.trim();
    if (label) fields.add(label);
  }
  return [...fields];
}

export function renderTemplate(markdown: string, title: string, now: Date, answers: ReadonlyMap<string, string>, date = now) {
  const values = {
    title,
    date: templateDate(date),
    time: `${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}`,
  };
  return markdown.replace(/^\uFEFF/, '').replace(placeholder, (token, key: keyof typeof values | undefined, prompt: string | undefined) =>
    key ? values[key] : answers.get(prompt?.trim() ?? '') ?? token,
  );
}

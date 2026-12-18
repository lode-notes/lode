import { parentPath } from './paths';

export function relativePath(source: string, target: string) {
  const folder = parentPath(source);
  const directories = folder ? folder.split('/') : [];
  const segments = target.split('/');
  let shared = 0;
  while (shared < directories.length && directories[shared] === segments[shared]) shared++;
  return [...Array<string>(directories.length - shared).fill('..'), ...segments.slice(shared)].join('/');
}

export function encodePath(path: string) {
  return path.split('/').map((part) => encodeURIComponent(part).replace(/[!'()*]/g,
    (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase())).join('/');
}

export function markdownFileLink(from: string, to: string, label: string) {
  return '[' + escapeMarkdownLabel(label) + '](' + encodePath(relativePath(from, to)) + ')';
}

export const escapeMarkdownLabel = (label: string) => label.replace(/\s*[\r\n]+\s*/g, ' ')
  .replace(/[\\\[\]_*\x60<>&~=$%|^]/g, '\\$&');

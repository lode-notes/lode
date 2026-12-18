import type { MarkdownConfig } from '@lezer/markdown';
import { parentPath, pathInFolder } from './paths';

export type TagScope = 'project' | 'note' | 'folder';
export interface TagBranch { name: string; paths: Set<string>; pages: string[]; parent?: string; children: string[] }

export function scopeTagBranches(tags: ReadonlyMap<string, TagBranch>, scope: TagScope, activePath: string) {
  const folder = parentPath(activePath);
  if (scope === 'project' || !activePath || (scope === 'folder' && !folder)) return tags;

  const matches = (path: string) => scope === 'note' ? path === activePath : pathInFolder(path, folder);
  const scoped = new Map<string, TagBranch>();
  for (const [key, tag] of tags) {
    const paths = scope === 'note'
      ? new Set(tag.paths.has(activePath) ? [activePath] : [])
      : new Set([...tag.paths].filter(matches));
    const pages = tag.pages.filter(matches);
    if (!paths.size && !pages.length) continue;
    scoped.set(key, { ...tag, paths, pages });

    // A matching tag page can be the only entry under its branch.
    let parent = tag.parent;
    while (parent && !scoped.has(parent)) {
      const ancestor = tags.get(parent)!;
      scoped.set(parent, { ...ancestor, paths: new Set(), pages: [] });
      parent = ancestor.parent;
    }
  }
  for (const tag of scoped.values()) {
    tag.children = tag.children.filter((child) => scoped.has(child));
  }
  return scoped;
}

const tagPath = /[\p{L}\p{M}\p{N}_-]+(?:\/[\p{L}\p{M}\p{N}_-]+)*/u.source;
const fullTag = new RegExp(`^${tagPath}$`, 'u');
const inlineTag = new RegExp(`^#(${tagPath})(?![\\p{L}\\p{M}\\p{N}_/-])`, 'u');

export function tagName(input: string) {
  const name = input.trim().replace(/^#/, '').normalize('NFC');
  if (fullTag.test(name) && /\p{L}/u.test(name)) return name;
}

export function tagKey(name: string) {
  return name.normalize('NFC').toLowerCase();
}

export function tagInBranch(key: string, branch: string) {
  return key === branch || key.startsWith(branch + '/');
}

export function tagAlias(value: string) {
  const alias = value.trim();
  if (alias.startsWith('#')) return tagName(alias);
}

export const tagDragType = 'application/x-lode-tag';

export function dragTag(event: DragEvent, name: string) {
  if (!event.dataTransfer) return;
  event.dataTransfer.setData(tagDragType, name);
  event.dataTransfer.setData('text/plain', `#${name}`);
  event.dataTransfer.effectAllowed = 'copyMove';
}

export function inlineTagAt(source: string, previous: string | undefined) {
  if (previous && !/[\s([{\u2018\u201c'",;!?*~>]/u.test(previous)) return;
  const match = inlineTag.exec(source);
  if (match && /\p{L}/u.test(match[1])) return { raw: match[0], name: match[1].normalize('NFC') };
}

export function nextInlineTag(source: string) {
  for (const { index } of source.matchAll(/#/g)) {
    if (inlineTagAt(source.slice(index), source[index - 1])) return index;
  }
  return -1;
}
export const noteTagSyntax = {
  defineNodes: ['NoteTag'],
  parseInline: [{
    name: 'NoteTag',
    parse(context, next, from) {
      if (next !== 35 || context.hasOpenLink) return -1;
      const tag = inlineTagAt(context.slice(from, context.end), context.slice(Math.max(context.offset, from - 1), from));
      return tag ? context.addElement(context.elt('NoteTag', from, from + tag.raw.length)) : -1;
    },
  }],
} satisfies MarkdownConfig;

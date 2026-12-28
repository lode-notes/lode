import type { PluginLinkDestination, PluginNoteMetadata } from '@lode/plugin-sdk';
import { frontmatter, noteProperties, propertyTypes, removeNoteProperty, setNoteProperty } from './frontmatter';
import { noteBlockRanges, noteHeadings, noteMetadata } from './markdown';
import { isMarkdown, linkFragment, type LinkResolver } from './paths';
import { quoteSearchTerm } from './search-query';

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object.');
  return value as Record<string, unknown>;
}

function string(value: unknown, limit: number) {
  if (typeof value !== 'string' || value.length > limit) throw new Error(`Expected text up to ${limit} characters.`);
  return value;
}

function list(value: unknown, limit: number): unknown[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error(`Expected a list of up to ${limit} entries.`);
  return value;
}

export function pluginSearchOptions(input: unknown) {
  const { query = '', offset = 0, limit = 20, matchCase = false, tags = [], properties = [] } = object(input);
  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset > 0xffffffff
    || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50 || typeof matchCase !== 'boolean') {
    throw new Error('Invalid search offset, page size (1–50), or case option.');
  }
  const text = string(query, 2000).trim();
  const filters = list(tags, 16).map((tag) => {
    const name = string(tag, 128).trim().replace(/^#/, '');
    if (!name) throw new Error('A search tag cannot be empty.');
    return `tag:${quoteSearchTerm(name)}`;
  });
  for (const item of list(properties, 16)) {
    const { name, value } = object(item);
    const key = string(name, 128).trim();
    if (!key) throw new Error('A search property name cannot be empty.');
    filters.push(`[${quoteSearchTerm(key)}${value === undefined ? '' : ':' + quoteSearchTerm(string(value, 256))}]`);
  }
  return { query: [text && `(${text})`, ...filters].filter(Boolean).join(' ') || 'path:/./', offset, limit, matchCase };
}

export function pluginBatchEdits(input: unknown) {
  const seen = new Set<string>();
  return list(input, 32).map((item) => {
    const { path, expected, markdown, properties } = object(item);
    const name = string(path, 1024);
    // Reject aliases on case-insensitive volumes before giving the changes to the undo journal.
    if (seen.has(name.toLowerCase())) throw new Error('A batch may edit each note only once.');
    seen.add(name.toLowerCase());
    if ((markdown === undefined) === (properties === undefined)) throw new Error('Provide Markdown or property edits for each note.');
    const changes = properties === undefined ? undefined : list(properties, 32).map((property) => {
      const { name, value } = object(property);
      const key = string(name, 128);
      if (key.trim() !== key || !key) throw new Error('Use a nonempty property name with no surrounding spaces.');
      if (value === null) return { name: key, value: null };
      const { type, input } = object(value);
      const propertyType = propertyTypes.find((candidate) => candidate === type);
      if (!propertyType) throw new Error('Unknown property type.');
      return { name: key, value: { type: propertyType, input: string(input, 16 * 1024) } };
    });
    return { path: name, expected: string(expected, 256 * 1024), markdown: markdown === undefined ? undefined : string(markdown, 256 * 1024), changes };
  });
}

export function applyPluginProperties(raw: string, changes: NonNullable<ReturnType<typeof pluginBatchEdits>[number]['changes']>) {
  for (const { name, value } of changes) {
    const properties = noteProperties(raw);
    if (properties.error) throw new Error(properties.error);
    const field = properties.fields.find((item) => item.name === name);
    if (field && !field.value) throw new Error(`Edit the unsupported property “${name}” in the note’s source.`);
    if (value) raw = setNoteProperty(raw, name, value, Boolean(field));
    else if (field) raw = removeNoteProperty(raw, name);
  }
  return raw;
}

export function pluginLinkDestination(resolver: LinkResolver, sourcePath: string, target: string, wiki: boolean): PluginLinkDestination | null {
  const path = resolver.resolve(sourcePath, { target, wiki });
  return path ? { path, kind: isMarkdown(path) ? 'note' : 'attachment', fragment: linkFragment(target) } : null;
}

export function pluginNoteMetadata(source: string) {
  const { tags, aliases, headings } = noteMetadata(source);
  const { fields, error } = noteProperties(source);
  const properties = fields.flatMap(({ name, value }) => value ? [{ name, ...value }] : []);
  return { tags, aliases, headings, properties, propertyError: error || undefined };
}

export async function pluginLinkPositions(source: string, path: string, resolver: LinkResolver) {
  const { noteLinkRanges } = await import('./note-links');
  return noteLinkRanges(source).map(({ from, to, link: { target, wiki }, embed, label }) =>
    ({ from, to, target, wiki, label, embed, destination: pluginLinkDestination(resolver, path, target, wiki) }));
}

export async function pluginMetadataPositions(source: string, path: string, resolver: LinkResolver): Promise<PluginNoteMetadata['positions']> {
  const header = frontmatter(source);
  const headings = noteHeadings(source).map(({ from, end, title, level }) => ({ from, to: end, title, level }));
  const blocks = noteBlockRanges(source).sort((a, b) => a.from - b.from);
  const links: PluginNoteMetadata['positions']['links'][number][] = [];
  const embeds: typeof links = [];
  for (const { embed, ...link } of await pluginLinkPositions(source, path, resolver)) {
    (embed ? embeds : links).push(link);
  }
  return { frontmatter: header ? { from: 0, to: header.end } : null, headings, blocks, links, embeds };
}

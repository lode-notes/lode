import { Document, isMap, isScalar, isSeq, parseDocument, Scalar, YAMLMap } from 'yaml';
import type { Node } from 'yaml';
import type { PluginFrontmatter, PluginFrontmatterValue } from '@lode/plugin-sdk';
import { tagAlias, tagKey, tagName } from './note-tags';

export const frontmatterOpening = /^\uFEFF?---[ \t]*\r?\n/;
export const frontmatterClosing = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m;

export function frontmatter(source: string) {
  const open = frontmatterOpening.exec(source);
  if (!open) return;
  const start = open[0].length;
  const close = frontmatterClosing.exec(source.slice(start));
  if (!close) return;
  const text = source.slice(start, start + close.index);
  // A slide deck can also start with a horizontal rule.
  if (text.trim() && !/^[ \t]*\{/m.test(text) && !/^[ \t]*(?:"(?:\\.|[^"\\\r\n])+"|'(?:''|[^'\r\n])+'|[\p{L}\p{N}_-][^:\r\n]*):(?:[ \t]|\r?$)/mu.test(text)) {
    const doc = parseDocument(text, { logLevel: 'silent' });
    if (doc.errors.length || !isMap(doc.contents)) return;
  }
  return { text, start, end: start + close.index + close[0].length };
}

function readMapping(header: string, keepSourceTokens = false) {
  const doc = readMappingDocument(header, keepSourceTokens);
  return isMap(doc.contents) ? doc.contents : undefined;
}

function readMappingDocument(header: string, keepSourceTokens = false) {
  const doc = parseDocument(header, { keepSourceTokens, logLevel: 'silent' });
  if (doc.errors.length || (doc.contents && !isMap(doc.contents) && !(isScalar(doc.contents) && doc.contents.value === null))) {
    throw new Error('Fix the YAML frontmatter in the source editor to edit its properties.');
  }
  return doc;
}

const structuredYamlError = 'Use a YAML mapping with string keys and JSON-compatible values, up to 64 levels deep.';

function structuredYamlValue(node: unknown, depth: number): PluginFrontmatterValue {
  if (depth > 64) throw new Error(structuredYamlError);
  if (node === null) return null;
  if (isMap(node) && !node.tag && !node.anchor) {
    return Object.fromEntries(node.items.map(({ key, value }) => {
      if (!isScalar(key) || key.tag || key.anchor || typeof key.value !== 'string') throw new Error(structuredYamlError);
      return [key.value, structuredYamlValue(value, depth + 1)];
    }));
  }
  if (isSeq(node) && !node.tag && !node.anchor) return node.items.map((item) => structuredYamlValue(item, depth + 1));
  if (isScalar(node) && !node.tag && !node.anchor) {
    const { value } = node;
    if (value === null || typeof value === 'string' || typeof value === 'boolean'
      || (typeof value === 'number' && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)))) return value;
  }
  throw new Error(structuredYamlError);
}

function parseStructuredFrontmatter(source: string) {
  const header = frontmatter(source);
  const doc = readMappingDocument(header?.text ?? '');
  if (doc.warnings.length) throw new Error(structuredYamlError);
  const data = structuredYamlValue(doc.contents, 0) as PluginFrontmatter | null;
  return { header, doc, data: data ?? {} };
}

export function readStructuredFrontmatter(source: string) {
  return parseStructuredFrontmatter(source).data;
}

const coverKey = 'lode-cover';
export interface NoteCoverPosition { x: number; y: number }

export function noteCover(header: string) {
  if (!header.includes(coverKey)) return;
  try {
    const cover = readMapping(header)?.get(coverKey, true);
    if (!isMap(cover) || cover.tag || cover.anchor) return;
    const image = cover.get('image', true);
    if (!plainString(image) || !/^\/(?!\/)(?:[\w./~-]|%[\da-f]{2})+$/iu.test(image.value)) return;
    const position = (axis: 'x' | 'y') => {
      const value = cover.get(axis);
      return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 50;
    };
    return { target: image.value, range: image.range, x: position('x'), y: position('y') };
  } catch { /* Broken YAML should not prevent opening the note. */ }
}

export function writeNoteCover(source: string, cover: ({ image: string } & NoteCoverPosition) | null) {
  const header = frontmatter(source);
  const doc = readMappingDocument(header?.text ?? '');
  if (cover) {
    const entry = doc.get(coverKey, true);
    if (isMap(entry) && !entry.tag && !entry.anchor) {
      for (const key of ['image', 'x', 'y'] as const) doc.setIn([coverKey, key], cover[key]);
    } else doc.set(coverKey, cover);
  } else if (!doc.delete(coverKey)) return source;
  return replaceFrontmatter(source, header, doc);
}

function replaceFrontmatter(source: string, header: ReturnType<typeof frontmatter>, doc: Document) {
  const newline = /\r?\n/.exec(source)?.[0] ?? '\n';
  const text = doc.toString().replace(/\n/g, newline);
  if (header) return source.slice(0, header.start) + text + source.slice(header.start + header.text.length);
  const bom = source.startsWith('\ufeff') ? 1 : 0;
  return source.slice(0, bom) + '---' + newline + text + '---' + newline + newline + source.slice(bom);
}

export function updateStructuredFrontmatter(source: string, input: PluginFrontmatter) {
  const { header, doc, data } = parseStructuredFrontmatter(source);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(structuredYamlError);
  // A parsed copy gives new values YAML nodes while letting existing nodes retain style and comments.
  const replacement = doc.createNode(input, { aliasDuplicateObjects: false });
  structuredYamlValue(replacement, 0);
  if (JSON.stringify(data) === JSON.stringify(input)) return source;

  function merge(current: Node | null, next: Node | null): Node | null {
    if (isMap(current) && isMap(next)) {
      const added = new Map(next.items.map((pair) => [(pair.key as Scalar<string>).value, pair]));
      current.items = current.items.filter((pair) => {
        const name = (pair.key as Scalar<string>).value;
        const changed = added.get(name);
        if (!changed) return false;
        pair.value = merge(pair.value as Node | null, changed.value as Node | null);
        added.delete(name);
        return true;
      });
      current.items.push(...added.values());
      return current;
    }
    if (isSeq(current) && isSeq(next)) {
      current.items = next.items.map((value, index) => merge((current.items[index] ?? null) as Node | null, value as Node | null));
      return current;
    }
    if (isScalar(current) && isScalar(next) && current.value === next.value) return current;
    if (current && next) {
      next.comment = current.comment;
      next.commentBefore = current.commentBefore;
      next.spaceBefore = current.spaceBefore;
    }
    return next;
  }
  const output: Document = doc;
  output.contents = merge(doc.contents, replacement);
  return replaceFrontmatter(source, header, output);
}

type StringNode = Scalar.Parsed & { value: string };

function plainString(node: unknown): node is StringNode {
  return isScalar(node) && !node.tag && !node.anchor && typeof node.value === 'string' && Boolean(node.range);
}

function stringNodes(node: unknown) {
  if (plainString(node)) return [node];
  return isSeq(node) && !node.tag ? node.items.filter(plainString) : [];
}

const tagProperties = ['tags', 'tag'];
const aliasProperties = ['aliases', 'alias'];
export const tagSchemaProperty = 'lode-tag-schema';

function matchingStrings(map: ReturnType<typeof readMapping>, keys: readonly string[]) {
  return map?.items.flatMap(({ key, value }) => plainString(key) && keys.includes(key.value) ? stringNodes(value) : []) ?? [];
}

function mappingTags(map: ReturnType<typeof readMapping>) {
  return matchingStrings(map, tagProperties).flatMap(({ value }) => tagName(value) ?? []);
}

export function frontmatterMetadata(header: string) {
  try {
    const map = readMapping(header);
    const aliasNodes = matchingStrings(map, aliasProperties);
    const aliases = aliasNodes.map(({ value }) => value.trim())
      .filter((alias) => alias && !/[\[\]#|\r\n]/.test(alias));
    const tagAliases = aliasNodes.flatMap(({ value }) => tagAlias(value) ?? []);
    return { aliases: [...new Set(aliases)], tags: mappingTags(map), tagAliases };
  } catch { return { aliases: [], tags: [], tagAliases: [] }; }
}

export function renameFrontmatterTags(header: string, rename: (tag: string) => string | undefined) {
  const map = readMapping(header);
  const edits: { start: number; end: number; value: string }[] = [];
  const tags = matchingStrings(map, tagProperties);
  const aliases = matchingStrings(map, aliasProperties).filter(({ value }) => tagAlias(value));
  const schema = propertyPair(map, tagSchemaProperty)?.value;
  const parents = isMap(schema) ? stringNodes(schema.get('extends', true)) : [];
  for (const node of [...tags, ...aliases, ...parents]) {
    const name = tagName(node.value);
    if (!name) continue;
    const prefix = node.value.trim().startsWith('#') ? '#' : '';
    const renamed = rename(name);
    if (!renamed || renamed === name) continue;
    const [start, end] = node.range;
    const raw = header.slice(start, end);
    if (node.type === Scalar.BLOCK_FOLDED || node.type === Scalar.BLOCK_LITERAL) {
      const contentStart = raw.indexOf('\n') + 1;
      const content = raw.slice(contentStart);
      const tagStart = content.length - content.trimStart().length;
      if (contentStart && tagName(content) === name) {
        edits.push({ start: start + contentStart + tagStart, end: start + contentStart + content.trimEnd().length, value: prefix + renamed });
        continue;
      }
    }
    const scalar = !prefix && node.type === Scalar.PLAIN ? parseDocument(renamed).contents : undefined;
    const value = isScalar(scalar) && scalar.value === renamed ? renamed
      : node.type === Scalar.QUOTE_SINGLE ? `'${prefix}${renamed}'` : JSON.stringify(prefix + renamed);
    const newline = /\r?\n$/.exec(raw)?.[0] ?? '';
    edits.push({ start, end, value: value + newline });
  }
  let next = header;
  // Replacing scalar ranges keeps spacing, comments, and unrelated keys in the original YAML.
  for (const { start, end, value } of edits.sort((a, b) => b.start - a.start)) next = next.slice(0, start) + value + next.slice(end);
  return next;
}

export const propertyTypes = ['text', 'number', 'checkbox', 'date', 'list'] as const;
export type PropertyType = typeof propertyTypes[number];
export interface PropertyValue { type: PropertyType; input: string }
export type PropertyChangeRequest = { name: string } & ({ to: string } | { type: PropertyType });
export interface TagSchemaField { type: PropertyType; choices?: string[] }

export function readTagSchema(source: string) {
  const header = frontmatter(source);
  if (!header) return;
  const pair = propertyPair(readMapping(header.text), tagSchemaProperty);
  if (!pair) return;
  const schema = pair.value;
  if (!isMap(schema)) throw new Error('Use a mapping for the tag schema.');
  const parents = schema.get('extends', true);
  const extendsTags = stringNodes(parents).flatMap(({ value }) => tagName(value) ?? []);
  if (schema.has('extends') && (!isSeq(parents) || extendsTags.length !== parents.items.length)) {
    throw new Error('List parent tags under “extends”.');
  }
  const fields = new Map<string, TagSchemaField>();
  const definitions = schema.get('fields', true);
  if (schema.has('fields') && !isMap(definitions)) throw new Error('Use a mapping for “fields”.');
  for (const { key, value } of isMap(definitions) ? definitions.items : []) {
    if (!plainString(key) || !key.value || key.value !== key.value.trim() || /[\r\n]/u.test(key.value)
      || [...tagProperties, ...aliasProperties, tagSchemaProperty, 'lode-footnotes'].includes(key.value)) {
      throw new Error('Use a non-reserved property name for each field.');
    }
    const type = propertyTypes.find((type) => plainString(value) && type === value.value);
    if (type) fields.set(key.value, { type });
    else {
      const choices = stringNodes(value).map(({ value }) => value);
      if (!isSeq(value) || !choices.length || choices.length !== value.items.length
        || choices.some((choice) => !choice.trim() || /[\r\n]/u.test(choice))) {
        throw new Error(`Choose text, number, checkbox, date, list, or a list of choices for “${key.value}”.`);
      }
      fields.set(key.value, { type: 'text', choices: [...new Set(choices)] });
    }
  }
  return { extendsTags, fields };
}

const date = /^\d{4}-\d{2}-\d{2}$/;

function propertyValue(value: Node | null): PropertyValue | undefined {
  if (!value) return;
  if (value.tag || ('anchor' in value && value.anchor)) return;
  if (isSeq(value)) {
    const items = value.items.filter(plainString);
    if (items.length === value.items.length && items.every(({ value }) => value && !/[\r\n]/.test(value))) {
      return { type: 'list', input: items.map((item) => item.value).join('\n') };
    }
  }
  if (!isScalar(value)) return;
  if (typeof value.value === 'boolean') return { type: 'checkbox', input: String(value.value) };
  if (typeof value.value === 'number' && Number.isFinite(value.value)) return { type: 'number', input: value.source ?? String(value.value) };
  if (typeof value.value === 'string') return { type: value.type === Scalar.PLAIN && date.test(value.value) ? 'date' : 'text', input: value.value };
  if (value.value === null) return { type: 'text', input: '' };
}

export type SearchProperty = string | number | boolean | null;

function scalarProperty(node: unknown): SearchProperty[] {
  if (node === null) return [null];
  if (!isScalar(node) || node.tag) return [];
  const value = node.value;
  return value === null || typeof value === 'string' || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value)) ? [value] : [];
}

export function noteProperties(source: string, includeNested = false) {
  type Field = { name: string; parents?: string[]; value?: PropertyValue; data: SearchProperty | SearchProperty[] };
  function fieldsIn(map: YAMLMap | undefined, parents: string[]): Field[] {
    return map?.items.flatMap(({ key, value }) => {
      if (!plainString(key)) return [];
      if (includeNested && parents.length < 64 && key.value !== tagSchemaProperty && isMap(value) && !value.tag && !value.anchor) {
        const nested = fieldsIn(value, [...parents, key.value]);
        if (nested.length) return nested;
      }
      return [{ name: key.value, ...(parents.length ? { parents } : {}), value: propertyValue(value as Node | null),
        data: isSeq(value) ? value.items.flatMap(scalarProperty) : scalarProperty(value)[0] ?? null }];
    }) ?? [];
  }
  const header = frontmatter(source);
  try {
    const map = header ? readMapping(header.text) : undefined;
    return { fields: fieldsIn(map, []), tags: mappingTags(map), error: '' };
  } catch (error) {
    return { fields: [], tags: [], error: error instanceof Error ? error.message : String(error) };
  }
}

export function searchProperties(source: string) {
  const fields = new Map<string, SearchProperty[]>();
  const header = frontmatter(source);
  if (!header) return fields;
  try {
    const map = readMapping(header.text);
    for (const { key, value } of map?.items ?? []) {
      if (!plainString(key)) continue;
      const nodes = isSeq(value) ? value.items : [value];
      fields.set(key.value, nodes.flatMap(scalarProperty));
    }
  } catch { /* Malformed frontmatter can still be searched as note text. */ }
  return fields;
}

export function renameNoteProperty(source: string, from: string, to: string) {
  const header = frontmatter(source);
  if (!header || from === to) return { source, invalid: false, conflict: false };
  let map: ReturnType<typeof readMapping>;
  try { map = readMapping(header.text); }
  catch { return { source, invalid: true, conflict: false }; }
  const key = map?.items.find(({ key }) => plainString(key) && key.value === from)?.key;
  if (!plainString(key)) return { source, invalid: false, conflict: false };
  if (map?.items.some(({ key }) => isScalar(key) && key.value === to)) return { source, invalid: false, conflict: true };
  const [start, end] = key.range;
  const plain = /^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u.test(to) && parseDocument(to).toJS() === to;
  const replacement = key.type === Scalar.QUOTE_SINGLE ? "'" + to.replace(/'/g, "''") + "'"
    : key.type === Scalar.PLAIN && plain ? to : JSON.stringify(to);
  const next = header.text.slice(0, start) + replacement + header.text.slice(end);
  readMapping(next);
  return { source: source.slice(0, header.start) + next + source.slice(header.start + header.text.length), invalid: false, conflict: false };
}

const decimalNumber = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i;

function decimalValue(input: string) {
  const match = decimalNumber.exec(input);
  if (!match) return;
  const [, sign, whole, fraction = '', exponent = '0'] = match;
  if (!whole && !fraction) return;
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant = digits.replace(/0+$/, '');
  const scale = Number(exponent) - fraction.length + digits.length - significant.length;
  return `${sign === '-' ? '-' : ''}${significant}e${scale}`;
}

function encodeProperty({ type, input }: PropertyValue) {
  if (type === 'number') {
    const decimal = decimalValue(input.trim());
    const number = Number(input);
    if (decimal === undefined || !Number.isFinite(number)) throw new Error('Enter a valid finite decimal number.');
    const encoded = Object.is(number, -0) ? '-0' : String(number);
    if (decimal !== decimalValue(encoded) || Number.isInteger(number) && !Number.isSafeInteger(number)) {
      throw new Error('This number would lose precision. Use a number with fewer digits or store it as text.');
    }
    return encoded;
  }
  if (type === 'date') {
    const time = Date.parse(input);
    if (!date.test(input) || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== input) throw new Error('Enter a valid date.');
    return input;
  }
  if (type === 'checkbox') return input === 'true' ? 'true' : 'false';
  if (type === 'list') return JSON.stringify(input.split(/\r?\n/).map((item) => item.trim()).filter(Boolean));
  return JSON.stringify(input);
}

function propertyPair(map: ReturnType<typeof readMapping>, name: string) {
  return map?.items.find((item): item is typeof item & { key: StringNode } => plainString(item.key) && item.key.value === name);
}

function propertyMap(map: ReturnType<typeof readMapping>, parents: readonly string[]) {
  for (const parent of parents) {
    const value = propertyPair(map, parent)?.value;
    if (!isMap(value) || value.tag || value.anchor) throw new Error('This property has changed.');
    map = value as NonNullable<typeof map>;
  }
  return map;
}

export function addNoteMetadata(source: string, kind: 'alias' | 'tag', input: string) {
  const value = kind === 'tag' ? tagName(input) : input.trim();
  if (!value || (kind === 'alias' && /[\[\]#|\r\n]/u.test(value))) {
    throw new Error(kind === 'tag' ? 'Enter a valid tag, such as projects/active.' : 'Enter an alias without brackets, #, or |.');
  }
  const header = frontmatter(source);
  const map = header && readMapping(header.text);
  const names = [kind === 'alias' ? 'aliases' : 'tags', kind];
  const key = kind === 'tag' ? tagKey(value) : value.normalize('NFC').toLowerCase();
  if (matchingStrings(map, names).some(({ value: existing }) => kind === 'tag'
    ? tagKey(tagName(existing) ?? '') === key : existing.trim().normalize('NFC').toLowerCase() === key)) return source;
  const name = names.find((name) => propertyPair(map, name)) ?? names[0];
  const item = propertyPair(map, name);
  const previous = item && propertyValue(item.value);
  if (item && (!previous || !['text', 'list', 'date'].includes(previous.type) || previous.type !== 'list' && /[\r\n]/u.test(previous.input))) {
    throw new Error(`Edit the ${name} property in Source view.`);
  }
  return setNoteProperty(source, name, { type: 'list', input: [previous?.input, value].filter(Boolean).join('\n') }, Boolean(item));
}

export function copyNoteProperties(source: string, destination: string) {
  const from = frontmatter(source);
  const to = frontmatter(destination);
  const original = from && readMapping(from.text);
  const target = to && readMapping(to.text, true);
  const missing = original?.items.filter(({ key }) => plainString(key) && !propertyPair(target, key.value)) ?? [];
  if (!missing.length) return { source: destination, count: 0 };

  const properties = new YAMLMap();
  properties.items = missing.map((pair) => pair.clone());
  const doc = new Document(properties);
  const newline = /\r?\n/.exec(destination)?.[0] ?? '\n';
  let text: string;
  try {
    if (target?.flow && target.range && to) {
      const at = target.range[0] + 1;
      const fields = doc.toString({ collectionStyle: 'flow' }).trimEnd().slice(1, -1);
      text = to.text.slice(0, at) + fields.replace(/\n/g, newline) + (target.items.length ? ', ' : '') + to.text.slice(at);
    } else {
      const indent = target?.srcToken?.type === 'block-map' ? target.srcToken.indent : 0;
      const fields = doc.toString().replace(/^(?=.)/gm, ' '.repeat(indent)).replace(/\n/g, newline);
      text = (to?.text ?? '') + fields;
    }
  } catch {
    throw new Error('Copy these properties in Source view because they reference YAML anchors outside the copied fields.');
  }
  readMapping(text);
  const bom = destination.startsWith('\ufeff') ? 1 : 0;
  const next = to ? destination.slice(0, to.start) + text + destination.slice(to.start + to.text.length)
    : destination.slice(0, bom) + '---' + newline + text + '---' + newline + newline + destination.slice(bom);
  return { source: next, count: missing.length };
}

export function setNoteProperty(source: string, name: string, property: PropertyValue, editing = false, parents: readonly string[] = []) {
  if (parents.length && !editing) throw new Error('Add nested properties in the source editor.');
  if (!editing) name = name.trim();
  if (!name || /[\r\n]/.test(name)) throw new Error('Enter a property name.');
  const header = frontmatter(source);
  const newline = /\r?\n/.exec(source)?.[0] ?? '\n';
  const map = propertyMap(header ? readMapping(header.text, true) : undefined, parents);
  const item = propertyPair(map, name);
  if (editing !== Boolean(item)) throw new Error(item ? 'A property with that name already exists.' : 'This property has changed.');
  const current = item && propertyValue(item.value);
  if (property.type === 'number' && current?.type === 'number' && property.input.trim() === current.input) return source;
  const encoded = encodeProperty(property);
  const field = `${JSON.stringify(name)}: ${encoded}`;
  if (!header) {
    const bom = source.startsWith('\ufeff') ? 1 : 0;
    return source.slice(0, bom) + ['---', field, '---', '', ''].join(newline) + source.slice(bom);
  }

  const text = header.text;
  let next: string;
  if (item) {
    const { key, value: entry } = item;
    const range = entry?.range;
    if (!current || !range) throw new Error('Edit this property in the source editor.');
    const [from, to] = range;
    const keyLine = text.lastIndexOf('\n', key.range[0] - 1) + 1;
    const valueLine = text.lastIndexOf('\n', from - 1) + 1;
    const indent = key.range[0] - keyLine;
    const padding = !map?.flow && valueLine > keyLine ? ' '.repeat(Math.max(0, indent + 2 - (from - valueLine))) : '';
    const space = text[from - 1] === ':' ? ' ' : '';
    const trailing = from === to && text[from] === '#' ? ' ' : from < to && text[to - 1] === '\n' ? newline : '';
    next = text.slice(0, from) + space + padding + encoded + trailing + text.slice(to);
  } else if (map?.flow && map.range) {
    const at = map.range[0] + 1;
    next = text.slice(0, at) + field + (map.items.length ? ', ' : '') + text.slice(at);
  } else {
    const indent = map?.srcToken?.type === 'block-map' ? map.srcToken.indent : 0;
    next = text + ' '.repeat(indent) + field + newline;
  }
  readMapping(next);
  return source.slice(0, header.start) + next + source.slice(header.start + text.length);
}

export function convertNoteProperty(source: string, name: string, type: PropertyType) {
  const { fields, error } = noteProperties(source);
  if (error) return { source, invalid: true, conflict: false };
  const field = fields.find((field) => field.name === name);
  if (!field || field.value?.type === type && field.data !== null) return { source, invalid: false, conflict: false };
  const incompatible = { source, invalid: false, conflict: true };
  if (!field.value || field.data === null) return incompatible;
  if (field.value.type === 'list' && type !== 'text') return incompatible;
  let input = field.value.input;
  if (type === 'checkbox') {
    input = input.trim().toLowerCase();
    if (input !== 'true' && input !== 'false') return incompatible;
  } else if (type === 'date') input = input.trim();
  if (type === 'list' && input.split(/\r?\n/u).some((line) => !line.trim())) return incompatible;
  try { return { source: setNoteProperty(source, name, { type, input }, true), invalid: false, conflict: false }; }
  catch { return incompatible; }
}

export function migrateNoteProperties(source: string, steps: readonly PropertyChangeRequest[]) {
  let markdown = source;
  for (const [step, request] of steps.entries()) {
    const change = 'to' in request ? renameNoteProperty(markdown, request.name, request.to)
      : convertNoteProperty(markdown, request.name, request.type);
    if (change.invalid) return { source, invalid: true };
    if (change.conflict) return { source, conflict: step };
    markdown = change.source;
  }
  return { source: markdown };
}

export function removeNoteProperty(source: string, name: string, parents: readonly string[] = []) {
  const header = frontmatter(source);
  const map = propertyMap(header ? readMapping(header.text, true) : undefined, parents);
  const item = map && propertyPair(map, name);
  if (!header || !map || !item || !propertyValue(item.value) || !item.value?.range) throw new Error('Edit this property in the source editor.');
  const { text } = header;
  const [keyStart] = item.key.range;
  const [, valueEnd, nodeEnd] = item.value.range;
  let next: string;
  if (map.flow) {
    const index = map.items.indexOf(item);
    const following = map.items[index + 1];
    const comma = item.srcToken?.start.find(({ type }) => type === 'comma')
      ?? following?.srcToken?.start.find(({ type }) => type === 'comma');
    const position = comma?.offset ?? (text.slice(valueEnd).match(/^\s*,/) ? text.indexOf(',', valueEnd) : -1);
    next = position < 0 ? text.slice(0, keyStart) + text.slice(valueEnd)
      : position < keyStart ? text.slice(0, position) + text.slice(position + 1, keyStart) + text.slice(valueEnd)
      : text.slice(0, keyStart) + text.slice(valueEnd, position) + text.slice(position + 1);
  } else {
    const start = text.lastIndexOf('\n', keyStart - 1) + 1;
    if (text.slice(start, keyStart).trim()) throw new Error('Edit this property in the source editor.');
    const emptyMap = text.includes('\r\n') ? '{}\r\n' : '{}\n';
    if (map.items.length === 1 && parents.length) {
      next = text.slice(0, keyStart) + emptyMap + text.slice(nodeEnd);
    } else {
      next = text.slice(0, start) + text.slice(nodeEnd);
      if (map.items.length === 1 && next.trim()) next += emptyMap;
    }
  }
  readMapping(next);
  return source.slice(0, header.start) + next + source.slice(header.start + text.length);
}

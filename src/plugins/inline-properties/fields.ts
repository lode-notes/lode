import type { PluginFrontmatter, PluginFrontmatterValue } from '@lode/plugin-sdk';
import { escape } from '../../lib/markdown-obsidian';
import type { MarkdownSerializer, MarkdownSyntaxRule } from '../../lib/plugin-markdown';

const prefix = 'lode.properties';
const kinds = ['input', 'value', 'progress', 'button'] as const;
type Kind = typeof kinds[number];
type Scalar = string | number | boolean | null;
type Bounds = { min: number; max: number };
export type Target = { note?: string; keys: string[]; label: string };
type Input = { type: 'text' | 'number' | 'date' | 'checkbox' }
  | { type: 'select'; options: string[] }
  | ({ type: 'slider' } & Bounds);
export type Field = { target: Target } & (
  | { kind: 'input'; input: Input }
  | { kind: 'value' }
  | { kind: 'progress'; max: number }
  | { kind: 'button'; label: string; value: Scalar }
);

export const inlinePropertySyntax: readonly MarkdownSyntaxRule[] = kinds.map((kind) => ({ name: `${prefix}/${kind}`, style: 'muted' }));
export const inlinePropertySerializers: readonly MarkdownSerializer[] = kinds.map((kind) => ({
  kind: 'inline', name: `${prefix}/${kind}`,
  serialize: ({ text }) => `<span data-lode-property="${kind}" data-lode-property-source="${escape(text)}">${escape(text)}</span>`,
}));

export const inlinePropertyExample = [
  `Status: :${prefix}/input[status; select; Planned; In progress; Done]`,
  `Current status: :${prefix}/value[status]`,
  `:${prefix}/button[status; Mark done; Done]`,
].join('\n\n');

const numericLiteral = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu;

export function validPropertyNumber(value: number) {
  return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
}

function number(value: string | undefined) {
  if (!value || !numericLiteral.test(value)) return;
  const result = Number(value);
  if (validPropertyNumber(result)) return result;
}

function scalar(value: string): Scalar {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (value.startsWith('"')) {
    const text: unknown = JSON.parse(value);
    if (typeof text === 'string') return text;
    throw new Error('Use a quoted string for this button.');
  }
  if (!numericLiteral.test(value)) return value;
  const result = number(value);
  if (result === undefined) throw new Error('Use a finite button value within the supported number range.');
  return result;
}

function parseTarget(text: string): Target {
  const separator = text.indexOf('::');
  const note = separator < 0 ? undefined : text.slice(0, separator).trim();
  const property = text.slice(separator < 0 ? 0 : separator + 2).trim();
  const keys = property.startsWith('/') ? property.slice(1).split('/').map((key) => {
    if (/~(?![01])/u.test(key)) throw new Error('Use ~0 for a tilde and ~1 for a slash in a property path.');
    return key.replaceAll('~1', '/').replaceAll('~0', '~');
  }) : [property];
  if (note === '' || note?.includes('#') || keys.length > 64 || keys.some((key) => !key || key.includes('\0'))) {
    throw new Error('Enter a property name or a path such as /review/status.');
  }
  return { note, keys, label: keys.join(' › ') };
}

export function parseField(kind: string, text: string): Field {
  const [property, ...args] = text.split(';').map((part) => part.trim());
  const target = parseTarget(property);
  if (kind === 'value' && !args.length) return { kind, target };
  if (kind === 'progress' && args.length <= 1) {
    const max = args.length ? number(args[0]) : 100;
    if (max !== undefined && max > 0) return { kind, target, max };
    throw new Error('Use a positive progress maximum.');
  }
  if (kind === 'button' && args.length === 2 && args.every(Boolean)) {
    return { kind, target, label: args[0], value: scalar(args[1]) };
  }
  if (kind === 'input') {
    const [type, ...options] = args;
    if ((type === 'text' || type === 'number' || type === 'date' || type === 'checkbox') && !options.length) {
      return { kind, target, input: { type } };
    }
    if (type === 'select' && options.length && options.every(Boolean)) return { kind, target, input: { type, options: [...new Set(options)] } };
    if (type === 'slider' && options.length === 2) {
      const min = number(options[0]);
      const max = number(options[1]);
      if (min !== undefined && max !== undefined && min < max) return { kind, target, input: { type, min, max } };
      throw new Error('Use a slider minimum below its maximum.');
    }
  }
  throw new Error('Check the inline property syntax.');
}

function mapping(value: PluginFrontmatterValue | undefined): value is PluginFrontmatter {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function own(data: PluginFrontmatter, key: string) {
  return Object.hasOwn(data, key) ? data[key] : undefined;
}

export function fieldValue(data: PluginFrontmatter, keys: readonly string[]) {
  let value: PluginFrontmatterValue | undefined = data;
  for (const key of keys) {
    if (value != null && !mapping(value)) throw new Error('This property path crosses a value that is not a mapping.');
    value = value == null ? undefined : own(value, key);
  }
  return value ?? null;
}

export function setFieldValue(data: PluginFrontmatter, keys: readonly string[], value: Scalar): PluginFrontmatter {
  const [key, ...rest] = keys;
  if (!rest.length) return { ...data, [key]: value };
  const child = own(data, key);
  if (child != null && !mapping(child)) throw new Error('This property path crosses a value that is not a mapping.');
  return { ...data, [key]: setFieldValue(child ?? {}, rest, value) };
}

export function compatible(field: Field, value: PluginFrontmatterValue) {
  if (field.kind === 'value' || value === null) return true;
  if (field.kind === 'button') return typeof value !== 'object' && (field.value === null || typeof value === typeof field.value);
  if (field.kind === 'progress') return typeof value === 'number';
  const { input } = field;
  if (input.type === 'checkbox') return typeof value === 'boolean';
  if (input.type === 'number' || input.type === 'slider') return typeof value === 'number';
  if (input.type === 'date') return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value);
  return typeof value === 'string';
}

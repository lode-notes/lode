import parse from 'postcss/lib/parse';
import type { ThemeMode } from './theme';

type Value = string | number | boolean;
export type StyleValues = Record<string, Value>;
type Choice = { label: string; value: string };
type Control =
  | { type: 'toggle'; flag: string }
  | { type: 'variant'; options: Choice[] }
  | { type: 'select'; property: string; options: Choice[] }
  | { type: 'number' | 'range'; property: string; min: number; max: number; step: number; unit: string }
  | { type: 'text' | 'color'; property: string };
export type StyleOption = Control & {
  id: string; label: string; description?: string; default: Value | Record<ThemeMode, Value>;
};
type Group = { title: string; collapsed: boolean; settings: StyleOption[] };
type Stylesheet = { id: string; name: string; css: string };
export type StyleSettingsSource = Stylesheet & { key: string; groups: Group[]; invalid: boolean };

const marker = '@lode-settings';
const identifier = /^[a-z][a-z0-9-]{0,63}$/;
const propertyName = /^--style-[a-z][a-z0-9-]{0,79}$/;
const valueKey = /^[a-z][a-z0-9-]{0,63}(?:\.(?:dark|light))?$/;
const sourceKey = /^(?:theme|snippet):[a-z0-9][a-z0-9.-]{0,121}$/;
const literal = /^(?:"[\p{L}\p{M}\p{N} _.,%#+/-]*"|'[\p{L}\p{M}\p{N} _.,%#+/-]*'|[\p{L}\p{M}\p{N} _.,%#+/-])*$/u;
const maxText = 200;
const maxSettings = 64;
export const maxStylePresetBytes = 256 * 1024;
const maxPresetLength = 64 * 1024;
const cache = new WeakMap<Stylesheet, Pick<StyleSettingsSource, 'groups' | 'invalid'>>();

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function label(value: unknown, limit = 80): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= limit && !/[\u0000-\u001f\u007f]/.test(value);
}

export function acceptsStyleValue(control: Control, value: unknown): value is Value {
  switch (control.type) {
    case 'toggle': return typeof value === 'boolean';
    case 'select':
    case 'variant': return control.options.some((option) => option.value === value);
    case 'color': return typeof value === 'string' && /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(value);
    case 'text': return typeof value === 'string' && value.length <= maxText && literal.test(value);
    case 'number':
    case 'range': {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < control.min || value > control.max) return false;
      const steps = (value - control.min) / control.step;
      return Math.abs(steps - Math.round(steps)) < 1e-6;
    }
  }
}

function choices(input: unknown, variant: boolean): Choice[] | undefined {
  if (!Array.isArray(input) || !input.length || input.length > 24) return;
  const options: Choice[] = [];
  for (const item of input) {
    if (!record(item) || !label(item.label) || typeof item.value !== 'string' || item.value.length > maxText ||
      !(variant ? item.value === '' || identifier.test(item.value) : literal.test(item.value)) ||
      options.some(({ value }) => value === item.value)) return;
    options.push({ label: item.label, value: item.value });
  }
  return options;
}

function readControl(input: Record<string, unknown>): Control | undefined {
  const { type, flag, property, min, max, step, unit = '' } = input;
  if (type === 'toggle') {
    if (typeof flag === 'string' && identifier.test(flag)) return { type, flag };
    return;
  }
  if (type === 'variant') {
    const options = choices(input.options, true);
    if (options) return { type, options };
    return;
  }
  if (typeof property !== 'string' || !propertyName.test(property)) return;
  if (type === 'text' || type === 'color') return { type, property };
  if (type === 'select') {
    const options = choices(input.options, false);
    if (options) return { type, property, options };
  }
  if ((type === 'number' || type === 'range') && typeof min === 'number' && typeof max === 'number' && typeof step === 'number' &&
    min >= -1e6 && max <= 1e6 && min < max && step >= .001 && step <= max - min && typeof unit === 'string' && /^(?:[a-z]{1,8}|%)?$/.test(unit)) {
    return { type, property, min, max, step, unit };
  }
}

function readOption(input: unknown): StyleOption | undefined {
  if (!record(input)) return;
  const { id, label: name, description, default: fallback } = input;
  if (typeof id !== 'string' || !identifier.test(id) || !label(name) || (description !== undefined && !label(description, 360))) return;
  const control = readControl(input);
  if (!control) return;
  if (record(fallback) && acceptsStyleValue(control, fallback.dark) && acceptsStyleValue(control, fallback.light)) {
    return { ...control, id, label: name, description, default: { dark: fallback.dark, light: fallback.light } };
  }
  if (acceptsStyleValue(control, fallback)) return { ...control, id, label: name, description, default: fallback };
}

function readGroups(css: string) {
  const groups: Group[] = [];
  const ids = new Set<string>();
  let invalid = false;
  if (!css.includes(marker)) return { groups, invalid };
  try {
    parse(css, { from: undefined }).walkComments(({ text }) => {
      if (!/^@lode-settings(?:\s|$)/.test(text)) return;
      try {
        if (text.length > maxPresetLength) throw new Error();
        const group: unknown = JSON.parse(text.slice(marker.length));
        if (!record(group) || !label(group.title) || !Array.isArray(group.settings) || !group.settings.length ||
          group.settings.length > maxSettings || (group.collapsed !== undefined && typeof group.collapsed !== 'boolean')) throw new Error();
        const settings: StyleOption[] = [];
        for (const item of group.settings) {
          const option = readOption(item);
          if (!option || ids.has(option.id) || ids.size >= maxSettings) { invalid = true; continue; }
          ids.add(option.id);
          settings.push(option);
        }
        if (settings.length) groups.push({ title: group.title, collapsed: group.collapsed === true, settings });
      } catch { invalid = true; }
    });
  } catch { invalid = true; }
  return { groups, invalid };
}

export function styleSettingsSource(kind: 'theme' | 'snippet', sheet: Stylesheet): StyleSettingsSource {
  let settings = cache.get(sheet);
  if (!settings) {
    settings = readGroups(sheet.css);
    cache.set(sheet, settings);
  }
  return { ...sheet, key: `${kind}:${sheet.id}`, ...settings };
}

export function styleValueKey(option: StyleOption, mode: ThemeMode) {
  return typeof option.default === 'object' ? `${option.id}.${mode}` : option.id;
}

export function styleValue(option: StyleOption, values: StyleValues, mode: ThemeMode): Value {
  const value = values[styleValueKey(option, mode)];
  if (acceptsStyleValue(option, value)) return value;
  return typeof option.default === 'object' ? option.default[mode] : option.default;
}

export function styleOptionRules(source: StyleSettingsSource, values: StyleValues, mode: ThemeMode, flags: Set<string>, overridesOnly = false) {
  const rules: string[] = [];
  for (const { settings } of source.groups) for (const option of settings) {
    if (overridesOnly && !acceptsStyleValue(option, values[styleValueKey(option, mode)])) continue;
    const value = styleValue(option, values, mode);
    if (option.type === 'toggle') {
      if (value === true) flags.add(option.flag);
    } else if (option.type === 'variant') {
      if (value) flags.add(String(value));
    } else {
      const unit = 'unit' in option ? option.unit : '';
      // Property names and values are restricted to literal declarations.
      rules.push(`${option.property}: ${value}${unit};`);
    }
  }
  return rules.length ? `:root { ${rules.join(' ')} }` : '';
}

export function normalizeStyleSettings(input: unknown): Record<string, StyleValues> {
  const settings: Record<string, StyleValues> = {};
  if (record(input)) for (const [key, values] of Object.entries(input)) {
    if (!sourceKey.test(key) || !record(values)) continue;
    const saved: StyleValues = {};
    for (const [id, value] of Object.entries(values)) {
      if (valueKey.test(id) && (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) ||
        (typeof value === 'string' && value.length <= maxText))) saved[id] = value;
    }
    if (Object.keys(saved).length) settings[key] = saved;
  }
  return settings;
}

function presetOptions(source: StyleSettingsSource) {
  return source.groups.flatMap(({ settings }) => settings.flatMap((option) =>
    (typeof option.default === 'object' ? ['dark', 'light'] as const : ['dark'] as const).map((mode) => ({ option, mode, key: styleValueKey(option, mode) }))));
}

export function encodeStylePreset(source: StyleSettingsSource, values: StyleValues) {
  const preset = Object.fromEntries(presetOptions(source).map(({ option, mode, key }) => [key, styleValue(option, values, mode)]));
  return JSON.stringify({ format: 'lode-style-preset', version: 1, values: preset }, null, 2) + '\n';
}

export function decodeStylePreset(source: StyleSettingsSource, text: string): StyleValues {
  if (text.length > maxPresetLength) throw new Error('The style preset is too large.');
  let preset: unknown;
  try { preset = JSON.parse(text); }
  catch { throw new Error('The style preset is not valid JSON.'); }
  if (!record(preset) || preset.format !== 'lode-style-preset' || preset.version !== 1 || !record(preset.values)) {
    throw new Error('Choose a Lode style preset file.');
  }
  const { values } = preset;
  const changes: StyleValues = {};
  let matched = false;
  for (const { option, mode, key } of presetOptions(source)) {
    if (!Object.hasOwn(values, key)) continue;
    matched = true;
    if (!acceptsStyleValue(option, values[key])) throw new Error(`The preset has an invalid value for ${option.label}.`);
    const fallback = typeof option.default === 'object' ? option.default[mode] : option.default;
    if (values[key] !== fallback) changes[key] = values[key];
  }
  if (!matched) throw new Error('The preset has no settings for this stylesheet.');
  return changes;
}

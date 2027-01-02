import { t } from './i18n.svelte';
import type { PluginBaseViewOption, PluginLiveBaseView } from '@lode/plugin-sdk';
import { record } from './bases/model';
import type { BaseValue, RawConfig } from './bases/model';

export type LiveBaseView = PluginLiveBaseView & { type: string; report: (error: unknown) => void };

// Keep the original options key when a saved map uses the retired provider.
export function findBaseView<T extends { type: string }>(views: readonly T[] | undefined, type: string) {
  return views?.find(view => view.type === type)
    ?? (type === 'lode-tools.bases-map:map'
      ? views?.find(view => view.type === 'lode-tools.visual-workspace:map')
      : undefined);
}

export function baseViewOptions(config: RawConfig, type: string) {
  return record(record(config.pluginOptions)[type]);
}

export function baseViewOptionValue(option: PluginBaseViewOption, value: unknown) {
  if (typeof value === typeof option.default && (typeof value !== 'number' || Number.isFinite(value))) {
    return value as typeof option.default;
  }
  return option.default;
}

export function validateBaseViewOptions(options: readonly PluginBaseViewOption[] = []) {
  const ids = new Set<string>();
  for (const option of options) {
    const valueType = { text: 'string', number: 'number', checkbox: 'boolean' }[option.type];
    if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(option.id) || ids.has(option.id) || !option.label.trim()
      || !valueType || typeof option.default !== valueType
      || (option.type === 'number' && !Number.isFinite(option.default))) {
      throw new Error(t('Use unique option IDs, labels, and defaults that match the option types.'));
    }
    ids.add(option.id);
  }
  return options.map((option) => ({ ...option }));
}

export function pluginFormulaResult(result: unknown): BaseValue {
  let remaining = 10_000;
  function copy(value: unknown, depth: number): BaseValue {
    if (--remaining < 0 || depth > 24) throw new Error(t('The plugin formula returned too many values.'));
    if (value === null || typeof value === 'boolean'
      || (typeof value === 'number' && Number.isFinite(value))
      || (typeof value === 'string' && value.length <= 50_000)) return value;
    if (Array.isArray(value) && value.length <= remaining) return Array.from(value, (item) => copy(item, depth + 1));
    throw new Error(t('Plugin formulas must return finite numbers, text, booleans, null, or lists of those values synchronously.'));
  }
  return copy(result, 0);
}

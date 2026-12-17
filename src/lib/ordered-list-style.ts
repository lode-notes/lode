export type OrderedListMarker = 'I' | 'A' | '1' | 'a' | 'i';
type OrderedListMode = 'outline' | 'classic' | 'custom';

export interface OrderedListSettings {
  mode: OrderedListMode;
  custom: readonly OrderedListMarker[];
}

export const orderedListStorageKey = 'lode.ordered-list-style.v1';
export const outlinePattern: readonly OrderedListMarker[] = ['I', 'A', '1', 'a', 'i'];
const classicPattern: readonly OrderedListMarker[] = ['1'];

function isMarker(value: unknown): value is OrderedListMarker {
  return typeof value === 'string' && /^[IA1ai]$/.test(value);
}

export function parseOrderedListPattern(value: string) {
  const markers = value.split(',').map((marker) => marker.trim().replace(/\.$/, ''));
  return markers.every(isMarker) ? markers : undefined;
}

export function orderedListPattern({ mode, custom }: OrderedListSettings) {
  return mode === 'custom' ? custom : mode === 'classic' ? classicPattern : outlinePattern;
}

export function normalizeOrderedListSettings(value: unknown): OrderedListSettings {
  const settings = value as Partial<OrderedListSettings> | null | undefined;
  const { mode, custom } = settings ?? {};
  return {
    mode: mode === 'classic' || mode === 'custom' ? mode : 'outline',
    custom: Array.isArray(custom) && custom.length && custom.every(isMarker) ? custom : outlinePattern,
  };
}

export function loadOrderedListSettings() {
  try { return normalizeOrderedListSettings(JSON.parse(localStorage.getItem(orderedListStorageKey) ?? 'null')); }
  catch { return normalizeOrderedListSettings(null); }
}

export function saveOrderedListSettings(settings: OrderedListSettings) {
  try { localStorage.setItem(orderedListStorageKey, JSON.stringify(settings)); }
  catch { /* Keep the choices for this session. */ }
}

const romanDigits = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'],
  [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
] as const;

// Store the style beside a standard Markdown list so it survives saving and reopening.
export function orderedListDirective(marker: OrderedListMarker) {
  return `<!-- lode-list:${marker} -->`;
}

export const orderedListSeparator = '<!-- lode-list:auto -->';

export function isOrderedListDirective(text: string) {
  return text.trim() === orderedListSeparator || orderedListDirectiveMarker(text) !== undefined;
}

export function orderedListDirectiveMarker(text: string): OrderedListMarker | undefined {
  const marker = /^<!-- lode-list:([IA1ai]) -->$/.exec(text.trim())?.[1];
  if (isMarker(marker)) return marker;
}

export function typedOrderedListMarker(label: string): { marker: OrderedListMarker; ordinal: number } | undefined {
  if (/^\d{1,9}$/.test(label)) return { marker: '1', ordinal: Number(label) };
  const upper = label.toUpperCase();
  if (upper === 'I' || (/^[IVXLCDM]{2,9}$/.test(upper) && (label === upper || label === upper.toLowerCase()))) {
    const marker = label === upper ? 'I' : 'i';
    let ordinal = 0;
    let index = 0;
    for (const [value, digits] of romanDigits) {
      while (upper.startsWith(digits, index)) {
        ordinal += value;
        index += digits.length;
      }
    }
    if (orderedListLabel(marker, ordinal) === label) return { marker, ordinal };
  }
  if (/^[A-Z]$/i.test(label)) return { marker: label === upper ? 'A' : 'a', ordinal: upper.charCodeAt(0) - 64 };
}

export function orderedListLabel(marker: OrderedListMarker, number: number) {
  if (marker === '1' || number < 1) return String(number);
  let label = '';
  if (marker === 'A' || marker === 'a') {
    while (number > 0) {
      number--;
      label = String.fromCharCode(65 + number % 26) + label;
      number = Math.floor(number / 26);
    }
  } else {
    if (number > 3999) return String(number);
    for (const [value, digits] of romanDigits) {
      const count = Math.floor(number / value);
      label += digits.repeat(count);
      number -= count * value;
    }
  }
  return marker === 'a' || marker === 'i' ? label.toLowerCase() : label;
}

import type { SettingsPage } from '../components/SettingsWindow.svelte';

export type SettingsSearchResult = {
  page: SettingsPage;
  label: string;
  description?: string;
  group?: string;
  target?: string;
  appearance?: 'colors' | 'typography' | 'themes' | 'styles';
  plugin?: { id: string; field?: string; panel?: string; trustedPanel?: string };
};

function normalize(value: string) {
  return value.toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

export function matchSettings(query: string, entries: readonly SettingsSearchResult[]) {
  const phrase = normalize(query.trim());
  if (!phrase) return [];
  const words = phrase.split(/\s+/);
  return entries.flatMap((entry) => {
    const label = normalize(entry.label);
    const context = normalize([entry.group, entry.description].join(' '));
    if (!words.every((word) => label.includes(word) || context.includes(word))) return [];
    const rank = label === phrase ? 0 : label.startsWith(phrase) ? 1
      : label.includes(phrase) ? 2 : words.every((word) => label.includes(word)) ? 3 : 4;
    return [{ entry, rank }];
  }).sort((a, b) => a.rank - b.rank).map(({ entry }) => entry);
}

export function revealSetting(target: HTMLElement | null | undefined) {
  if (!target) return;
  const row = target.closest<HTMLElement>('.settings-row, .palette-color, label') ?? target;
  const previous = target.closest('.settings-scroll')?.querySelector('[data-settings-highlight]');
  previous?.removeAttribute('data-settings-highlight');
  row.setAttribute('data-settings-highlight', '');
  const focus = target.matches('button, input, select, textarea, summary, [tabindex]')
    ? target : target.querySelector<HTMLElement>('button:enabled, input:enabled, select:enabled, textarea:enabled, summary') ?? target;
  const destination = focus.matches(':disabled') ? (row === focus ? focus.parentElement ?? row : row) : focus;
  if (destination.tabIndex < 0 && !destination.hasAttribute('tabindex')) destination.tabIndex = -1;
  if (destination !== focus && row !== destination) {
    row.removeAttribute('data-settings-highlight');
    destination.setAttribute('data-settings-highlight', '');
  }
  destination.focus({ preventScroll: true });
  row.scrollIntoView({ block: 'center' });
}

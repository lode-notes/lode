import type { WikiPathStyle } from './paths';

export interface LinkSettings {
  wikiPathStyle: WikiPathStyle;
  updateLinks: boolean;
}

export const linkSettingsKey = 'lode.link-settings.v1';

export function normalizeLinkSettings(value: unknown): LinkSettings {
  const settings = value as Partial<LinkSettings> | null | undefined;
  return {
    wikiPathStyle: settings?.wikiPathStyle === 'project' ? 'project' : 'shortest',
    updateLinks: settings?.updateLinks !== false,
  };
}

export function loadLinkSettings() {
  try { return normalizeLinkSettings(JSON.parse(localStorage.getItem(linkSettingsKey) ?? 'null')); }
  catch { return normalizeLinkSettings(null); }
}

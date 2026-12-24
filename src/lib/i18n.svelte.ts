import arabic from './locales/ar.json';

export const languagePreferenceKey = 'lode.interface-language.v1';
export const interfaceLanguages = [
  { code: 'en', name: 'English', direction: 'ltr', messages: {} },
  { code: 'ar', name: 'العربية', direction: 'rtl', messages: arabic },
] as const;

type InterfaceLanguage = typeof interfaceLanguages[number]['code'];
export type LanguagePreference = 'system' | InterfaceLanguage;
const firstStrongIsolate = String.fromCodePoint(0x2068);
const popDirectionalIsolate = String.fromCodePoint(0x2069);

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === 'system' || interfaceLanguages.some(({ code }) => code === value);
}

export const language = $state<{ preference: LanguagePreference; current: InterfaceLanguage; rtl: boolean }>({
  preference: 'system', current: 'en', rtl: false,
});

export function savedInterfaceLanguage(): LanguagePreference | undefined {
  let preference: string | null = null;
  try { preference = localStorage.getItem(languagePreferenceKey); }
  catch { /* System language is available without storage. */ }
  return isLanguagePreference(preference) ? preference : undefined;
}

export function loadInterfaceLanguage() {
  applyLanguage(savedInterfaceLanguage() ?? 'system');
}

export function setInterfaceLanguage(preference: string) {
  applyLanguage(preference);
  try { localStorage.setItem(languagePreferenceKey, language.preference); }
  catch { /* The selection still applies in this window. */ }
}

function applyLanguage(value: string) {
  const selected = interfaceLanguages.find(({ code }) => code === value);
  const system = navigator.languages.map((locale) => locale.toLowerCase().split('-')[0]);
  const active = selected ?? system.map((code) => interfaceLanguages.find((entry) => entry.code === code)).find(Boolean)
    ?? interfaceLanguages[0];
  language.preference = selected?.code ?? 'system';
  language.current = active.code;
  language.rtl = active.direction === 'rtl';
  document.documentElement.lang = active.code;
  document.documentElement.dir = active.direction;
}

export function t(source: string, values?: Record<string, string | number>) {
  const { messages } = interfaceLanguages.find(({ code }) => code === language.current) ?? interfaceLanguages[0];
  const message = Object.hasOwn(messages, source) ? (messages as Record<string, string>)[source] : source;
  return values ? message.replace(/\{([a-zA-Z][\w]*)\}/g, (placeholder, name: string) => {
    if (!Object.hasOwn(values, name)) return placeholder;
    return language.rtl ? firstStrongIsolate + values[name] + popDirectionalIsolate : String(values[name]);
  }) : message;
}

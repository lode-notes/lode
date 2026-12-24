import arabic from './locales/ar.json';
import bengali from './locales/bn.json';
import german from './locales/de.json';
import spanish from './locales/es.json';
import french from './locales/fr.json';
import hindi from './locales/hi.json';
import indonesian from './locales/id.json';
import italian from './locales/it.json';
import japanese from './locales/ja.json';
import korean from './locales/ko.json';
import dutch from './locales/nl.json';
import polish from './locales/pl.json';
import portuguese from './locales/pt.json';
import russian from './locales/ru.json';
import thai from './locales/th.json';
import ukrainian from './locales/uk.json';
import vietnamese from './locales/vi.json';
import simplifiedChinese from './locales/zh-CN.json';
import traditionalChinese from './locales/zh-TW.json';

export const languagePreferenceKey = 'lode.interface-language.v1';
const localeCatalogs = [
  { code: 'en', name: 'English', direction: 'ltr', messages: {} },
  { code: 'ar', name: 'العربية', direction: 'rtl', messages: arabic },
  { code: 'bn', name: 'বাংলা', direction: 'ltr', messages: bengali },
  { code: 'de', name: 'Deutsch', direction: 'ltr', messages: german },
  { code: 'es', name: 'Español', direction: 'ltr', messages: spanish },
  { code: 'fr', name: 'Français', direction: 'ltr', messages: french },
  { code: 'hi', name: 'हिन्दी', direction: 'ltr', messages: hindi },
  { code: 'id', name: 'Bahasa Indonesia', direction: 'ltr', messages: indonesian },
  { code: 'it', name: 'Italiano', direction: 'ltr', messages: italian },
  { code: 'ja', name: '日本語', direction: 'ltr', messages: japanese },
  { code: 'ko', name: '한국어', direction: 'ltr', messages: korean },
  { code: 'nl', name: 'Nederlands', direction: 'ltr', messages: dutch },
  { code: 'pl', name: 'Polski', direction: 'ltr', messages: polish },
  { code: 'pt', name: 'Português', direction: 'ltr', messages: portuguese },
  { code: 'ru', name: 'Русский', direction: 'ltr', messages: russian },
  { code: 'th', name: 'ไทย', direction: 'ltr', messages: thai },
  { code: 'uk', name: 'Українська', direction: 'ltr', messages: ukrainian },
  { code: 'vi', name: 'Tiếng Việt', direction: 'ltr', messages: vietnamese },
  { code: 'zh-CN', name: '简体中文', direction: 'ltr', messages: simplifiedChinese },
  { code: 'zh-TW', name: '繁體中文', direction: 'ltr', messages: traditionalChinese },
] as const;

export const interfaceLanguages = localeCatalogs.filter(({ code, messages }) => code === 'en' || Object.keys(messages).length > 0);

type InterfaceLanguage = typeof localeCatalogs[number]['code'];
export type LanguagePreference = 'system' | InterfaceLanguage;
const firstStrongIsolate = String.fromCodePoint(0x2068);
const popDirectionalIsolate = String.fromCodePoint(0x2069);

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === 'system' || interfaceLanguages.some(({ code }) => code === value);
}

export const language = $state<{ preference: LanguagePreference; current: InterfaceLanguage; system: InterfaceLanguage; rtl: boolean }>({
  preference: 'system', current: 'en', system: 'en', rtl: false,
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
  const system = navigator.languages.map((tag) => {
    try {
      const locale = new Intl.Locale(tag);
      if (locale.language === 'zh') return locale.maximize().script === 'Hant' ? 'zh-TW' : 'zh-CN';
      return locale.language;
    } catch {
      return undefined;
    }
  })
    .map((code) => interfaceLanguages.find((entry) => entry.code === code)).find(Boolean)
    ?? localeCatalogs[0];
  const active = selected ?? system;
  language.preference = selected?.code ?? 'system';
  language.current = active.code;
  language.system = system.code;
  language.rtl = active.direction === 'rtl';
  document.documentElement.lang = active.code;
  document.documentElement.dir = active.direction;
}

export function systemLanguageOption() {
  const { code, direction } = interfaceLanguages.find((entry) => entry.code === language.system) ?? interfaceLanguages[0];
  return { code, direction, label: code === 'en' ? 'System language' : t('System', undefined, code) };
}

export function t(source: string, values?: Record<string, string | number>, locale = language.current) {
  const { messages, direction } = interfaceLanguages.find(({ code }) => code === locale) ?? interfaceLanguages[0];
  const message = Object.hasOwn(messages, source) ? (messages as Record<string, string>)[source] : source;
  return values ? message.replace(/\{([a-zA-Z][\w]*)\}/g, (placeholder, name: string) => {
    if (!Object.hasOwn(values, name)) return placeholder;
    return direction === 'rtl' ? firstStrongIsolate + values[name] + popDirectionalIsolate : String(values[name]);
  }) : message;
}

import spanish from './locales/es.json';

const catalogs: Record<string, Record<string, string>> = { es: spanish };

export function translator(language: unknown) {
  const messages = typeof language === 'string' ? catalogs[language] : undefined;
  return (source: string) => messages && Object.prototype.hasOwnProperty.call(messages, source)
    ? messages[source] || source : source;
}

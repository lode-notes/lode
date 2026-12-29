import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const catalogDir = new URL('../src/lib/locales/', import.meta.url);
const nativeSource = new URL('../src-tauri/src/terminal.rs', import.meta.url);

export function nativeInterfaceMessages() {
  const source = readFileSync(nativeSource, 'utf8');
  return [...new Set(Array.from(source.matchAll(/\bt\(("(?:\\.|[^"\\])*")\)/gu), ([, literal]) => JSON.parse(literal)))];
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const messages = nativeInterfaceMessages();
  const catalogs = readdirSync(catalogDir).filter((name) => name.endsWith('.json')).map((name) => {
    const catalog = JSON.parse(readFileSync(new URL(name, catalogDir), 'utf8'));
    return [name.slice(0, -5), Object.fromEntries(messages.filter((message) => Object.hasOwn(catalog, message))
      .map((message) => [message, catalog[message]]))];
  });
  process.stdout.write(JSON.stringify(Object.fromEntries(catalogs)));
}

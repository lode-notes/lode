import { normalizeLookupTerm } from '../word-lookup';

export interface DictionaryInfo {
  id: string;
  label: string;
  language: string;
  version: string;
  license: string;
}

export type DictionarySense = [partOfSpeech: string, definition: string, synonyms: string[]];

export interface Dictionary {
  terms: Record<string, number[]>;
  senses: DictionarySense[];
}

export const bundledDictionary: DictionaryInfo = {
  id: 'bundled-english', label: 'English (bundled)', language: 'en', version: '2025',
  license: 'CC BY 4.0',
};

const maxDictionaryBytes = 96 * 1024 * 1024;

export async function readDictionaryText(stream: ReadableStream<Uint8Array<ArrayBuffer>>, gzip: boolean) {
  const reader = (gzip ? stream.pipeThrough(new DecompressionStream('gzip')) : stream).getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const chunks: string[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxDictionaryBytes) throw new Error('The unpacked dictionary exceeds 96 MB.');
      chunks.push(decoder.decode(value, { stream: true }));
    }
    return chunks.join('') + decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

let english: Promise<Dictionary> | undefined;
export function loadBundledDictionary() {
  return english ??= (async () => {
    const { default: compressed } = await import('virtual:word-lookup-english');
    const binary = atob(compressed);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return JSON.parse(await readDictionaryText(new Blob([bytes]).stream(), true)) as Dictionary;
  })().catch((error) => {
    english = undefined;
    throw error;
  });
}

// WordNet's explicit spelling forms take priority. These rules cover regular
// English plurals, conjugations and comparatives when a form is absent.
const englishEndings = [
  ['ies', 'y', 'nv'], ['ves', 'f', 'n'], ['ves', 'fe', 'n'], ['s', '', 'nv'], ['es', '', 'nv'],
  ['ed', '', 'v'], ['ed', 'e', 'v'], ['ing', '', 'v'], ['ing', 'e', 'v'],
  ['er', '', 'as'], ['er', 'e', 'as'], ['est', '', 'as'], ['est', 'e', 'as'],
] as const;

export function findSenses(dictionary: Dictionary, query: string, language: string) {
  const word = normalizeLookupTerm(query);
  const indices = (term: string) => Object.hasOwn(dictionary.terms, term) ? dictionary.terms[term] : [];
  let matches = indices(word);
  if (!matches.length && language === 'en') {
    matches = [...new Set(englishEndings.flatMap(([suffix, replacement, parts]) => {
      if (!word.endsWith(suffix) || word.length < suffix.length + 2) return [];
      const stem = word.slice(0, -suffix.length);
      const candidates = [stem + replacement];
      if (!replacement && /([^aeiou])\1$/u.test(stem)) candidates.push(stem.slice(0, -1));
      return candidates.flatMap((candidate) => indices(candidate).filter((index) => parts.includes(dictionary.senses[index][0])));
    }))];
  }
  return matches.map((index) => {
    const [part, definition, words] = dictionary.senses[index];
    const seen = new Set([word]);
    const synonyms = words.filter((synonym) => {
      const key = normalizeLookupTerm(synonym);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return { part, definition, synonyms };
  });
}

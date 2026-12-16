import { normalizeLookupTerm } from '../word-lookup';
import { readDictionaryText, type Dictionary, type DictionaryInfo } from './dictionary';

export async function importWordNet(file: File): Promise<{ info: DictionaryInfo; data: Dictionary }> {
  if (file.size > 96 * 1024 * 1024) throw new Error('Choose a dictionary under 96 MB.');
  const signature = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const text = await readDictionaryText(file.stream(), signature[0] === 0x1f && signature[1] === 0x8b);
  // The XML is only data. Remove the upstream external DTD declaration before
  // parsing and reject internal declarations or entities from imported files.
  const xml = text.replace(/<!DOCTYPE\s+LexicalResource\s+SYSTEM\s+(?:"[^"]*"|'[^']*')\s*>/u, '');
  if (/<!DOCTYPE|<!ENTITY/u.test(xml)) throw new Error('Unsupported declaration in the dictionary XML.');
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.documentElement.localName !== 'LexicalResource' || document.querySelector('parsererror')) {
    throw new Error('Choose a WordNet WN-LMF XML or XML.GZ file.');
  }
  const lexicons = document.documentElement.querySelectorAll(':scope > Lexicon');
  if (lexicons.length !== 1) throw new Error('Choose a WordNet file containing one lexicon.');
  const lexicon = lexicons[0];
  const id = lexicon.getAttribute('id') ?? '';
  const language = (lexicon.getAttribute('language') ?? '').trim().toLowerCase();
  const label = lexicon.getAttribute('label')?.trim() || id;
  if (!/^[a-z0-9._-]{1,80}$/iu.test(id) || !/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/u.test(language) || language.length > 35) {
    throw new Error('The dictionary is missing a valid ID or language.');
  }

  const senses: Dictionary['senses'] = [];
  const offsets = new Map<string, number>();
  for (const synset of lexicon.getElementsByTagName('Synset')) {
    const key = synset.getAttribute('id');
    if (!key || offsets.has(key)) continue;
    const definition = [...synset.getElementsByTagName('Definition')].map((node) => node.textContent?.trim()).filter(Boolean).join(' ');
    offsets.set(key, senses.length);
    senses.push([synset.getAttribute('partOfSpeech') ?? '', definition, []]);
  }

  const terms: Dictionary['terms'] = Object.create(null);
  for (const entry of lexicon.getElementsByTagName('LexicalEntry')) {
    const word = entry.getElementsByTagName('Lemma')[0]?.getAttribute('writtenForm')?.trim();
    if (!word) continue;
    const indices = [...entry.getElementsByTagName('Sense')].flatMap((sense) => {
      const index = offsets.get(sense.getAttribute('synset') ?? '');
      return index === undefined ? [] : [index];
    });
    if (!indices.length) continue;
    for (const index of indices) senses[index][2].push(word);
    const forms = [...entry.getElementsByTagName('Form')].map((form) => form.getAttribute('writtenForm') ?? '');
    for (const form of [word, ...forms]) {
      const normalized = normalizeLookupTerm(form);
      if (!normalized) continue;
      const matches = terms[normalized] ??= [];
      for (const index of indices) if (!matches.includes(index)) matches.push(index);
    }
  }
  if (!Object.keys(terms).length) throw new Error('This dictionary contains no searchable entries.');
  return {
    info: {
      id: `${language}:${id}`, language, label: label.slice(0, 160),
      version: (lexicon.getAttribute('version') ?? '').slice(0, 40),
      license: (lexicon.getAttribute('license') ?? '').slice(0, 240),
    },
    data: { terms, senses },
  };
}

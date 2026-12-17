const key = 'lode.plugin.word-lookup.v1';

export interface WordLookupSettings {
  installed: boolean;
  panel: boolean;
  contextMenuDestination: 'popup' | 'sidebar';
}

export type LookupMode = 'dictionary' | 'thesaurus';

export interface LookupQuery {
  word: string;
  mode: LookupMode;
}

export function loadWordLookupSettings(): WordLookupSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    return {
      installed: saved?.installed === true,
      panel: saved?.panel === true,
      contextMenuDestination: saved?.contextMenuDestination === 'sidebar' ? 'sidebar' : 'popup',
    };
  } catch {
    return { installed: false, panel: false, contextMenuDestination: 'popup' };
  }
}

export function saveWordLookupSettings(settings: WordLookupSettings) {
  localStorage.setItem(key, JSON.stringify(settings));
}

export function normalizeLookupTerm(text: string) {
  return text.normalize('NFKC').replace(/’/gu, "'").replace(/[‐‑]/gu, '-').toLowerCase().trim().replace(/\s+/gu, ' ');
}

export function selectedLookupWord(text: string) {
  const word = text.trim().replace(/^[\p{Ps}\p{Pi}"“„]+|[\p{Pe}\p{Pf},.!?:;"”]+$/gu, '');
  if (word.length <= 80 && /^['’]?(?:\p{L}\p{M}*)+(?:['’\p{Pd}](?:\p{L}\p{M}*)+)*$/u.test(word)) return word;
}

export function wikipediaSearchTerm(text: string) {
  const term = text.trim().replace(/\s+/gu, ' ');
  if (term.length <= 120 && /[\p{L}\p{N}]/u.test(term)) return term;
}

import { characterCount } from './backup-settings';

export const readingWordsPerMinute = 225;

export function countWords(text: string) {
  return text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[’'-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu)?.length ?? 0;
}

export function selectionCounts(text: string | string[]) {
  let words = 0;
  let characters = 0;
  for (const part of typeof text === 'string' ? [text] : text) {
    words += countWords(part);
    characters += characterCount(part);
  }
  if (characters) return { words, characters };
}

import { characterCount } from './backup-settings';

export const readingWordsPerMinute = 225;

export function countWords(text: string) {
  return text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[’'-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu)?.length ?? 0;
}

export function writingMetrics(text: string, detailed: boolean) {
  const words = countWords(text);
  if (!detailed) return { words };
  let characters = 0;
  let lines = 1;
  for (const character of text) {
    characters++;
    if (character === '\n') lines++;
  }
  return { words, size: { characters, lines } };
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

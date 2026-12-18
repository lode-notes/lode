import { characterCount } from './backup-settings';
import type { Section } from './outline';

export const readingWordsPerMinute = 225;

const words = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[’'-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu;
const wordCharacter = /[\p{L}\p{N}]/u;
const dictionaryScripts = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;
const wordSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : undefined;
const sentenceSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : undefined;

export function countWords(text: string) {
  const matches = text.match(words);
  if (!matches) return 0;
  if (!wordSegmenter || !dictionaryScripts.test(text)) return matches.length;
  let count = 0;
  for (const match of matches) {
    if (!dictionaryScripts.test(match)) count++;
    else for (const segment of wordSegmenter.segment(match)) if (segment.isWordLike) count++;
  }
  return count;
}

function countSentences(text: string) {
  let count = 0;
  for (const paragraph of text.replace(/\r\n?/g, '\n').split(/\n[^\S\n]*\n/)) {
    if (!wordCharacter.test(paragraph)) continue;
    const prose = paragraph.replace(/\n/g, ' ');
    if (sentenceSegmenter) {
      for (const { segment } of sentenceSegmenter.segment(prose)) if (wordCharacter.test(segment)) count++;
    } else {
      for (const segment of prose.split(/\p{Sentence_Terminal}+/u)) if (wordCharacter.test(segment)) count++;
    }
  }
  return count;
}

export function writingMetrics(text: string, detailed: boolean) {
  const words = countWords(text);
  if (!detailed) return { words };
  let characters = 0;
  let lines = 1;
  let previous = '';
  for (const character of text) {
    characters++;
    if (character === '\r' || (character === '\n' && previous !== '\r')) lines++;
    previous = character;
  }
  return { words, size: { characters, lines, sentences: countSentences(text) } };
}

export function sectionWordCounts(text: string, sections: readonly Section[]) {
  const counts = new Map<number, number>();
  let end = text.length;
  for (let index = sections.length - 1; index >= 0; index--) {
    const { from, parent } = sections[index];
    const words = (counts.get(from) ?? 0) + countWords(text.slice(from, end));
    counts.set(from, words);
    if (parent !== null) counts.set(parent, (counts.get(parent) ?? 0) + words);
    end = from;
  }
  return counts;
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

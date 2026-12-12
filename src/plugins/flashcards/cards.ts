import { frontmatter } from '../../lib/frontmatter';
import { markdownEditor } from '../../lib/markdown-syntax';
import { isMarkdown } from '../../lib/paths';
import type { SearchDocument } from '../../lib/vault-search';
import type { SyntaxNode, Tree } from '@lezer/common';

const separator = ' :: ';
const escapedSeparator = ' \\:\\: ';
const marker = /[ \t]+<!-- lode-card:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}) -->$/u;
const prefixPattern = /^[\t ]*(?:>[\t ]?)*[\t ]*(?:(?:[-+*]|\d{1,9}[.)])[\t ]+(?:\[[ xX]\][\t ]+)?|#{1,6}[\t ]+)?/u;
const excluded = new Set(['FencedCode', 'CodeBlock', 'Table', 'HTMLBlock', 'CommentBlock', 'Comment',
  'ObsidianBlockComment', 'ObsidianInlineComment', 'DisplayMath', 'LinkReference', 'HorizontalRule']);
export const flashcardFieldLimit = 1_000;

export interface FlashcardText { question: string; answer: string }
export interface Flashcard extends FlashcardText { id: string; path: string; from: number; line: string }
export interface FlashcardDraft extends FlashcardText { id?: string; from: number; to: number; prefix: string; suffix: string }

function splitLine(line: string) {
  const prefix = prefixPattern.exec(line)![0];
  const heading = /#{1,6}[\t ]+$/u.test(prefix);
  const suffix = (heading ? /(?:[\t ]+#+)?[\t ]*$/u : /(?:[\t ]+\^[\w-]+)?[\t ]*$/u).exec(line.slice(prefix.length))![0];
  const text = line.slice(prefix.length, line.length - suffix.length);
  const encoded = marker.exec(text);
  const body = encoded ? text.slice(0, encoded.index) : text;
  const divide = body.indexOf(separator);
  const [question, answer] = divide >= 0 ? [body.slice(0, divide).replaceAll(escapedSeparator, separator).trim(), body.slice(divide + separator.length).trim()]
    : body.trimEnd().endsWith('?') ? [body.trim(), ''] : ['', body.trim()];
  return { prefix, suffix, id: encoded?.[1], question, answer };
}

function allowedPosition(tree: Tree, position: number, atMarker = false) {
  for (let node: SyntaxNode | null = tree.resolveInner(position, atMarker ? -1 : 1); node; node = node.parent) {
    if (excluded.has(node.name) || atMarker && node.name === 'InlineCode') return false;
  }
  return true;
}

export function prepareFlashcard(source: string, selection: { from: number; to: number }): FlashcardDraft {
  const start = selection.from > 0 ? source.lastIndexOf('\n', selection.from - 1) + 1 : 0;
  const newline = source.indexOf('\n', selection.from);
  const end = newline < 0 ? source.length : newline;
  if (selection.to > end && selection.to !== end + 1) throw new Error('Select a single line to make a flashcard.');
  const line = source.slice(start, end);
  const parsed = splitLine(line);
  if (!parsed.question && !parsed.answer) throw new Error('Choose a line with text to make a flashcard.');
  const body = frontmatter(source)?.end ?? 0;
  if (start < body || !allowedPosition(markdownEditor.language.parser.parse(source.slice(body)), start + parsed.prefix.length - body)) {
    throw new Error('Choose a text line outside frontmatter, code, tables, or comments.');
  }
  return { ...parsed, from: start, to: end };
}

export function flashcardEdit(draft: FlashcardDraft, fields: FlashcardText) {
  const question = fields.question.trim();
  const answer = fields.answer.trim();
  if ([question, answer].some((field) => !field || field.length > flashcardFieldLimit || /[\r\n\0]|<!--\s*lode-card:/u.test(field))) {
    throw new Error(`Enter a single-line question and answer, each up to ${flashcardFieldLimit} characters.`);
  }
  const id = draft.id ?? crypto.randomUUID();
  const insert = `${draft.prefix}${question.replaceAll(separator, escapedSeparator)}${separator}${answer} <!-- lode-card:${id} -->${draft.suffix}`;
  return { from: draft.from, to: draft.to, insert, anchor: draft.from + insert.length };
}

function noteCards(path: string, source: string) {
  const cards: Flashcard[] = [];
  if (!source.includes('<!-- lode-card:')) return cards;
  const body = frontmatter(source)?.end ?? 0;
  const markdown = source.slice(body);
  const tree = markdownEditor.language.parser.parse(markdown);
  for (const match of markdown.matchAll(/^[^\r\n]*<!-- lode-card:[^\r\n]*$/gmu)) {
    const line = match[0];
    const { prefix, id, question, answer } = splitLine(line);
    const markerStart = match.index + line.lastIndexOf('<!-- lode-card:');
    if (id && question && answer && allowedPosition(tree, match.index + prefix.length) && allowedPosition(tree, markerStart, true)) {
      cards.push({ id, path, question, answer, line, from: body + match.index });
    }
  }
  return cards;
}

export class FlashcardIndex {
  private notes = new Map<string, { source: string; cards: Flashcard[] }>();

  read(documents: readonly SearchDocument[]) {
    const notes = new Map<string, { source: string; cards: Flashcard[] }>();
    const cards = new Map<string, Flashcard>();
    const conflicts = new Set<string>();
    for (const { path, source } of documents) {
      if (!isMarkdown(path) || source === undefined) continue;
      const cached = this.notes.get(path);
      const entry = cached?.source === source ? cached : { source, cards: noteCards(path, source) };
      notes.set(path, entry);
      for (const card of entry.cards) {
        const previous = cards.get(card.id);
        if (!previous) cards.set(card.id, card);
        else if (previous.question !== card.question || previous.answer !== card.answer) conflicts.add(card.id);
      }
    }
    this.notes = notes;
    for (const id of conflicts) cards.delete(id);
    return { cards: [...cards.values()], conflicts: conflicts.size };
  }
}

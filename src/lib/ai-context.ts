import type { AiScope } from '@lode/plugin-sdk';

export type SelectedAiScope = Exclude<AiScope, 'auto'>;
export type AiSource = { path?: string; label?: string; markdown: string };
export const aiNoteLimit = 5;
export const aiContextBytes = 48 * 1024;
export const aiQuestionBytes = 8192;

const encoder = new TextEncoder();
export const utf8Size = (text: string) => encoder.encode(text).byteLength;

export function resolveAiScope(scope: AiScope, note: string, selection: string): SelectedAiScope {
  if (scope === 'auto') return selection.trim() ? 'selection' : note ? 'note' : 'selected-notes';
  return scope;
}

export function aiExcerpt(markdown: string, term: string) {
  const index = markdown.toLowerCase().indexOf(term.trim().toLowerCase());
  let from = Math.max(0, index - 400);
  let to = Math.min(markdown.length, from + 1800);
  if (/[\uDC00-\uDFFF]/.test(markdown[from] ?? '')) from--;
  if (/[\uDC00-\uDFFF]/.test(markdown[to] ?? '')) to++;
  return `${from ? '…\n' : ''}${markdown.slice(from, to)}${to < markdown.length ? '\n…' : ''}`;
}

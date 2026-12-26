import { parseCanvas } from './json-canvas';
import { analyzeNote, noteFootnotes, noteMetadata, renderMarkdownMarkup } from './markdown';
import { encodePath } from './markdown-file-link';
import { safeRelative } from './paths';
import type { VaultLink } from './paths';
import { emptyMarkdownSyntax, withMarkdownSyntax } from './plugin-markdown';
import type { MarkdownSyntaxRule } from './plugin-markdown';
import type { OrderedListMarker } from './ordered-list-style';
import { writingMetrics } from './writing-metrics';

export type NoteJob = { kind: 'analyze'; source: string; syntax?: readonly MarkdownSyntaxRule[] }
  | { kind: 'canvas'; source: string; syntax?: readonly MarkdownSyntaxRule[] }
  | { kind: 'footnotes'; source: string; syntax: readonly MarkdownSyntaxRule[] }
  | { kind: 'measure'; source: string; detailed: boolean }
  | { kind: 'render'; source: string; interactiveTasks: boolean; syntax?: readonly MarkdownSyntaxRule[]; listPattern?: readonly OrderedListMarker[] };

function analyzeCanvas(raw: string) {
  const { nodes, edges } = parseCanvas(raw);
  const source = [...nodes.map(({ text }) => text), ...edges.map(({ label }) => label)]
    .filter(Boolean).join('\n\n').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const links: VaultLink[] = [];
  for (const { type, text, subpath } of nodes) {
    // Parse each card independently: a fence or reference definition belongs to its own card.
    if (type === 'text' && text.includes('[')) links.push(...noteMetadata(text).links);
    if (type === 'file' && safeRelative(text)) {
      links.push({ target: '/' + encodePath(text) + (subpath ?? ''), wiki: false });
    }
  }
  return { source, tags: noteMetadata(source).tags, links, aliases: [] };
}

export function runNoteJob(job: NoteJob) {
  switch (job.kind) {
    case 'analyze': return { kind: job.kind, analysis: withMarkdownSyntax(job.syntax ?? emptyMarkdownSyntax, () => analyzeNote(job.source)) };
    case 'canvas': return { kind: job.kind, analysis: withMarkdownSyntax(job.syntax ?? emptyMarkdownSyntax, () => analyzeCanvas(job.source)) };
    case 'footnotes': return { kind: job.kind, notes: withMarkdownSyntax(job.syntax, () => noteFootnotes(job.source)) };
    case 'measure': return { kind: job.kind, metrics: writingMetrics(job.source, job.detailed) };
    case 'render': return { kind: job.kind, markup: withMarkdownSyntax(job.syntax ?? emptyMarkdownSyntax, () => renderMarkdownMarkup(job.source, job)) };
  }
}

export type NoteJobResult = ReturnType<typeof runNoteJob>;
export type NoteJobRequest = { id: number; job: NoteJob };
export type NoteJobResponse = { id: number } & ({ result: NoteJobResult } | { error: string });

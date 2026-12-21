import { analyzeNote, noteFootnotes, renderMarkdownMarkup } from './markdown';
import { emptyMarkdownSyntax, withMarkdownSyntax } from './plugin-markdown';
import type { MarkdownSyntaxRule } from './plugin-markdown';
import type { OrderedListMarker } from './ordered-list-style';
import { writingMetrics } from './writing-metrics';

export type NoteJob = { kind: 'analyze'; source: string; syntax?: readonly MarkdownSyntaxRule[] }
  | { kind: 'footnotes'; source: string; syntax: readonly MarkdownSyntaxRule[] }
  | { kind: 'measure'; source: string; detailed: boolean }
  | { kind: 'render'; source: string; interactiveTasks: boolean; syntax?: readonly MarkdownSyntaxRule[]; listPattern?: readonly OrderedListMarker[] };

export function runNoteJob(job: NoteJob) {
  switch (job.kind) {
    case 'analyze': return { kind: job.kind, analysis: withMarkdownSyntax(job.syntax ?? emptyMarkdownSyntax, () => analyzeNote(job.source)) };
    case 'footnotes': return { kind: job.kind, notes: withMarkdownSyntax(job.syntax, () => noteFootnotes(job.source)) };
    case 'measure': return { kind: job.kind, metrics: writingMetrics(job.source, job.detailed) };
    case 'render': return { kind: job.kind, markup: withMarkdownSyntax(job.syntax ?? emptyMarkdownSyntax, () => renderMarkdownMarkup(job.source, job)) };
  }
}

export type NoteJobResult = ReturnType<typeof runNoteJob>;
export type NoteJobRequest = { id: number; job: NoteJob };
export type NoteJobResponse = { id: number } & ({ result: NoteJobResult } | { error: string });

import { mediaKind } from './attachments';
import type { SearchPassage } from './vault-search';

export const isSearchTranscript = (path: string) => /\.(?:vtt|srt)$/iu.test(path);

const timestamp = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/u;

function cueTime(value: string) {
  const parsed = timestamp.exec(value);
  if (!parsed) return NaN;
  const [, hours = '0', minutes, seconds, milliseconds] = parsed;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(milliseconds) / 1000;
}

const cueEntities: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '\u200e', rlm: '\u200f' };

export function transcriptPassages(source: string): SearchPassage[] {
  const blocks = source.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').split(/\n[\t ]*\n/u);
  const passages: SearchPassage[] = [];
  for (const block of blocks) {
    const lines = block.trim().split('\n');
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/u.test(lines[0])) continue;
    const timing = lines[0].includes('-->') ? 0 : 1;
    const row = /^\s*(\S+)\s+-->\s+(\S+)(?:\s.*)?$/u.exec(lines[timing] ?? '');
    if (!row) continue;
    const seconds = cueTime(row[1]);
    const end = cueTime(row[2]);
    if (!Number.isFinite(seconds) || !Number.isSafeInteger(Math.round(end * 1000)) || end <= seconds) continue;
    const text = lines.slice(timing + 1).join('\n').replace(/<[^>\n]*>/gu, '')
      .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/gu, (_, entity: string) => cueEntities[entity]).trim();
    if (text) passages.push({ text, location: { kind: 'transcript', seconds } });
  }
  return passages;
}

export function transcriptMedia(path: string, attachments: readonly string[]) {
  const stem = path.replace(/\.(?:vtt|srt)$/iu, '');
  if (mediaKind(stem) && attachments.includes(stem)) return stem;
  const matches = attachments.filter((candidate) => mediaKind(candidate) && candidate.replace(/\.[^./]+$/u, '') === stem);
  if (matches.length === 1) return matches[0];
}

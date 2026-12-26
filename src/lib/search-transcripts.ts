import { mediaKind } from './attachments';
import type { SearchPassage } from './vault-search';

export const isSearchTranscript = (path: string) => /\.(?:vtt|srt)$/iu.test(path);

// Web Clipper saves caption cues as ordinary Markdown links, so the whole clip is one file.
export function clippedCaptionAt(source: string, lineStart: number, from: number, to: number) {
  if (!source.startsWith('- [', lineStart)) return;
  const prefix = /^- \[(\d+):([0-5]\d)\]\(<(https?:\/\/[^\s<>]+)> "Lode caption"\) /u
    .exec(source.slice(lineStart, from));
  if (!prefix || /[\r\n]/u.test(source.slice(lineStart + prefix[0].length, to))) return;
  const seconds = Number(prefix[1]) * 60 + Number(prefix[2]);
  if (!Number.isSafeInteger(seconds)) return;
  try {
    const url = new URL(prefix[3]);
    if (!url.username && !url.password) return { seconds, url: url.href, textStart: lineStart + prefix[0].length };
  } catch { /* Leave invalid links as regular search matches. */ }
}

const timestamp = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/u;
const cueMarkup = /<\/?(?:b|i|u|s|c|v|lang|ruby|rt|font|br)(?=[\t .>]|\/>)[^<>\n]*>|<(?:(?:\d{2,}):)?[0-5]\d:[0-5]\d\.\d{3}>/giu;

function cueTime(value: string) {
  const parsed = timestamp.exec(value);
  if (!parsed) return NaN;
  const [, hours = '0', minutes, seconds, milliseconds] = parsed;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(milliseconds) / 1000;
}

const cueEntities: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '\u200e', rlm: '\u200f' };

export function transcriptPassages(source: string): SearchPassage[] {
  const text = source.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  const webvtt = /^WEBVTT(?:[\t ]|\n|$)/u.test(text);
  const blocks = text.split(/\n[\t ]*\n/u);
  const passages: SearchPassage[] = [];
  for (const [index, block] of blocks.entries()) {
    const lines = block.trim().split('\n');
    if (webvtt && (index === 0 || /^NOTE(?:[\t ]|$)|^(?:STYLE|REGION)$/u.test(lines[0]))) continue;
    const timing = lines[0].includes('-->') ? 0 : 1;
    const row = /^\s*(\S+)\s+-->\s+(\S+)(?:\s.*)?$/u.exec(lines[timing] ?? '');
    if (!row) continue;
    const seconds = cueTime(row[1]);
    const end = cueTime(row[2]);
    if (!Number.isFinite(seconds) || !Number.isSafeInteger(Math.round(end * 1000)) || end <= seconds) continue;
    const text = lines.slice(timing + 1).join('\n').replace(cueMarkup, '')
      .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/gu, (_, entity: string) => cueEntities[entity]).trim();
    if (text) passages.push({ text, location: { kind: 'transcript', seconds } });
  }
  return passages;
}

export function transcriptMedia(path: string, attachments: readonly string[]) {
  const stem = path.replace(/\.(?:vtt|srt)$/iu, '');
  const normalize = (name: string) => name.normalize('NFC').toLowerCase();
  const key = normalize(stem);
  const media = attachments.filter(mediaKind);
  if (media.includes(stem)) return stem;
  const fullMatches = media.filter((candidate) => normalize(candidate) === key);
  if (fullMatches.length) return fullMatches.length === 1 ? fullMatches[0] : undefined;
  const matches = media.filter((candidate) => normalize(candidate.replace(/\.[^./]+$/u, '')) === key);
  if (matches.length === 1) return matches[0];
}

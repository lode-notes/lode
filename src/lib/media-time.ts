import { encodePath, escapeMarkdownLabel } from './markdown-file-link';
import { fileName } from './paths';

export function mediaTimeDestination(fragment: string) {
  const match = /^t=(\d+(?:\.\d+)?)$/u.exec(fragment);
  if (!match) return;
  const seconds = Number(match[1]);
  if (Number.isFinite(seconds)) return { seconds };
}

export function seekMedia(player: HTMLMediaElement, seconds: number | undefined) {
  if (seconds !== undefined && player.readyState >= 1) {
    player.currentTime = Math.min(seconds, player.duration || Infinity);
  }
}

export function mediaTimeLabel(time: number) {
  const milliseconds = Math.round(time * 1000);
  const total = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(total / 60);
  const fraction = milliseconds % 1000;
  const seconds = String(total % 60).padStart(2, '0') + (fraction ? '.' + String(fraction).padStart(3, '0') : '');
  return minutes < 60 ? `${minutes}:${seconds}`
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${seconds}`;
}

export function mediaTimeMarkdown(path: string, seconds: number) {
  const label = escapeMarkdownLabel(`${fileName(path)} · ${mediaTimeLabel(seconds)}`);
  return `[${label}](/${encodePath(path)}#t=${Math.round(seconds * 1000) / 1000})`;
}

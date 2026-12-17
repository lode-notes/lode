import type { Flashcard } from './cards';
import type { FlashcardSettings } from '../../lib/built-in-settings';

export const ratings = ['Again', 'Hard', 'Good', 'Easy'] as const;
export type Rating = typeof ratings[number];

export interface Review {
  dueAt: number;
  interval: number;
  reviews: number;
}

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

export function reviewInterval(rating: Rating, previous = 0, preset: FlashcardSettings['preset'] = 'balanced') {
  if (rating === 'Again') return 10 * minute;
  const factor = { frequent: 0.75, balanced: 1, relaxed: 1.25 }[preset];
  if (rating === 'Hard') return Math.max(12 * hour * factor, Math.round(previous * 0.6 * factor / minute) * minute);
  if (rating === 'Good') return Math.min(365 * day, Math.max(day, previous * 2) * factor);
  return Math.min(365 * day, Math.max(4 * day, previous * 3) * factor);
}

export function scheduleReview(rating: Rating, prior: Review | undefined, now: number, preset?: FlashcardSettings['preset']): Review {
  const interval = reviewInterval(rating, prior?.interval, preset);
  return { dueAt: now + interval, interval, reviews: (prior?.reviews ?? 0) + 1 };
}

export function dueFlashcards(cards: readonly Flashcard[], reviews: ReadonlyMap<string, Review>, now: number) {
  const due = (id: string) => reviews.get(id)?.dueAt ?? now;
  return cards.filter(({ id }) => due(id) <= now).sort((a, b) => due(a.id) - due(b.id) || a.path.localeCompare(b.path) || a.from - b.from);
}

export function intervalLabel(interval: number) {
  if (interval < hour) return `${Math.round(interval / minute)} min`;
  if (interval < day) return `${Math.round(interval / hour)} hr`;
  return `${Number((interval / day).toFixed(1))} d`;
}

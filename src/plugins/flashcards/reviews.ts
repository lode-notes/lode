import { scheduleReview } from './schedule';
import type { Rating, Review } from './schedule';
import { defaultFlashcards } from '../../lib/built-in-settings';
import type { FlashcardSettings } from '../../lib/built-in-settings';
import { templateDate } from '../../lib/templates';

interface StoredReview extends Review { project: string; id: string }
interface Activity { fresh: number; repeat: number }
const emptyActivity: Activity = { fresh: 0, repeat: 0 };
let opening: Promise<IDBDatabase> | undefined;

function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('lode-flashcard-review', 2);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (!oldVersion) request.result.createObjectStore('reviews', { keyPath: ['project', 'id'] }).createIndex('project', 'project');
      request.result.createObjectStore('activity', { keyPath: ['project', 'day'] });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); opening = undefined; };
      resolve(db);
    };
  }).catch((error) => { opening = undefined; throw error; });
}

export async function loadReviews(vault: string | null) {
  const db = await database();
  return new Promise<Map<string, Review>>((resolve, reject) => {
    const request = db.transaction('reviews').objectStore('reviews').index('project').getAll(JSON.stringify(vault));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(new Map((request.result as StoredReview[]).map(({ id, dueAt, interval, reviews }) => [id, { dueAt, interval, reviews }])));
  });
}

export async function reviewActivity(vault: string | null, day: string): Promise<Activity> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction('activity').objectStore('activity').get([JSON.stringify(vault), day]);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const { fresh, repeat } = request.result ?? emptyActivity;
      resolve({ fresh, repeat });
    };
  });
}

export async function recordReview(vault: string | null, id: string, expected: number, rating: Rating, now: number, settings = defaultFlashcards) {
  const project = JSON.stringify(vault);
  const day = templateDate(new Date(now));
  const db = await database();
  return new Promise<{ review?: Review; saved: boolean; limited: boolean; activity: Activity; day: string }>((resolve, reject) => {
    const transaction = db.transaction(['reviews', 'activity'], 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore('reviews');
    const counts = transaction.objectStore('activity');
    const request = store.get([project, id]);
    let review: Review | undefined;
    let saved = false;
    let limited = false;
    let activity = emptyActivity;
    transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => resolve({ review, saved, limited, activity, day });
    request.onsuccess = () => {
      const prior: StoredReview | undefined = request.result;
      const count = counts.get([project, day]);
      count.onsuccess = () => {
        activity = count.result ?? emptyActivity;
        review = prior;
        if ((prior?.reviews ?? 0) !== expected || (prior?.dueAt ?? now) > now) return;
        const category = prior ? 'repeat' : 'fresh';
        const limit = prior ? settings.reviewLimit : settings.newLimit;
        limited = limit > 0 && activity[category] >= limit;
        if (limited) return;
        review = scheduleReview(rating, prior, now, settings.preset);
        activity = { ...activity, [category]: activity[category] + 1 };
        saved = true;
        store.put({ project, id, ...review });
        counts.put({ project, day, fresh: activity.fresh, repeat: activity.repeat });
      };
    };
  });
}

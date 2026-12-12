import { scheduleReview } from './schedule';
import type { Rating, Review } from './schedule';

interface StoredReview extends Review { project: string; id: string }
let opening: Promise<IDBDatabase> | undefined;

function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('lode-flashcard-review', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('reviews', { keyPath: ['project', 'id'] }).createIndex('project', 'project');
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

export async function recordReview(vault: string | null, id: string, expected: number, rating: Rating, now: number) {
  const project = JSON.stringify(vault);
  const db = await database();
  return new Promise<{ review?: Review; saved: boolean }>((resolve, reject) => {
    const transaction = db.transaction('reviews', 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore('reviews');
    const request = store.get([project, id]);
    let review: Review | undefined;
    let saved = false;
    transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => resolve({ review, saved });
    request.onsuccess = () => {
      const prior: StoredReview | undefined = request.result;
      if ((prior?.reviews ?? 0) !== expected || (prior?.dueAt ?? now) > now) {
        review = prior;
        return;
      }
      review = scheduleReview(rating, prior, now);
      saved = true;
      store.put({ project, id, ...review });
    };
  });
}

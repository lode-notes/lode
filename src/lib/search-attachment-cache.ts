import type { AttachmentText } from './search-attachments';

export type CachedAttachment = AttachmentText & { key: string };

export class SearchAttachmentCache {
  private opening?: Promise<IDBDatabase>;

  private database() {
    return this.opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('lode-search-attachments', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('attachments');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); this.opening = undefined; };
        resolve(db);
      };
    }).catch((error) => { this.opening = undefined; throw error; });
  }

  private async request<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
    try {
      const db = await this.database();
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction('attachments', mode);
        const request = run(transaction.objectStore('attachments'));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } catch { /* Search can rebuild when this local cache is unavailable. */ }
  }

  read(project: string, path: string) {
    return this.request<CachedAttachment | undefined>('readonly', (store) => store.get([project, path]));
  }

  write(project: string, path: string, value: CachedAttachment) {
    return this.request('readwrite', (store) => store.put(value, [project, path]));
  }

  async prune(project: string, paths: ReadonlySet<string>, signal: AbortSignal) {
    const keys = await this.request('readonly', (store) => store.getAllKeys(IDBKeyRange.bound([project], [project, []])));
    if (!keys) return;
    const stale = keys.filter((key) => Array.isArray(key) && typeof key[1] === 'string' && !paths.has(key[1]));
    for (const key of stale) {
      if (signal.aborted) break;
      await this.request('readwrite', (store) => store.delete(key));
    }
  }
}

const maxEntries = 8_192; // At most 128 MiB of vectors with the native 4,096-dimension limit.
const encoder = new TextEncoder();

export class SearchEmbeddingCache {
  private opening?: Promise<IDBDatabase>;

  async keys(project: string, digest: string, texts: readonly string[]) {
    try {
      return await Promise.all(texts.map(async (text) => {
        const hash = await crypto.subtle.digest('SHA-256', encoder.encode(text));
        const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
        return [project, digest, hex];
      }));
    } catch { return []; }
  }

  private async transaction(mode: IDBTransactionMode, run: (store: IDBObjectStore) => void) {
    try {
      const db = await (this.opening ??= new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('lode-search-embeddings', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('vectors').createIndex('saved', 'saved');
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Embedding cache is blocked.'));
        request.onsuccess = () => resolve(request.result);
      }));
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('vectors', mode);
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
        run(transaction.objectStore('vectors'));
      });
    } catch { /* Search can continue without a disk cache. */ }
  }

  async read(keys: readonly string[][], width: number) {
    const vectors: (Float32Array | undefined)[] = [];
    if (keys.length) await this.transaction('readonly', (store) => {
      keys.forEach((key, index) => {
        const request = store.get(key);
        request.onsuccess = () => {
          const vector: unknown = request.result?.vector;
          if (vector instanceof Float32Array && vector.length === width && vector.every(Number.isFinite)) vectors[index] = vector;
        };
      });
    });
    return vectors;
  }

  async write(entries: readonly { key: string[]; vector: Float32Array }[]) {
    if (!entries.length) return;
    await this.transaction('readwrite', (store) => {
      const saved = Date.now();
      for (const { key, vector } of entries) store.put({ saved, vector }, key);
      const count = store.count();
      count.onsuccess = () => {
        let excess = count.result - maxEntries;
        if (excess <= 0) return;
        const oldest = store.index('saved').openKeyCursor();
        oldest.onsuccess = () => {
          const cursor = oldest.result;
          if (!cursor) return;
          store.delete(cursor.primaryKey);
          if (--excess > 0) cursor.continue();
        };
      };
    });
  }
}

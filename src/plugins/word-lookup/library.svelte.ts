import { bundledDictionary, loadBundledDictionary, type Dictionary, type DictionaryInfo } from './dictionary';

const preferredKey = 'lode.word-lookup.dictionary.v1';
let database: Promise<IDBDatabase> | undefined;

function openLibrary() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('lode-word-lookup', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('dictionaries');
      request.result.createObjectStore('info', { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); database = undefined; };
      resolve(request.result);
    };
  }).catch((error) => { database = undefined; throw error; });
}

function preferredDictionary() {
  try { return localStorage.getItem(preferredKey) ?? bundledDictionary.id; }
  catch { return bundledDictionary.id; }
}

export class DictionaryLibrary {
  packs = $state.raw<DictionaryInfo[]>([bundledDictionary]);
  selectedId = $state(preferredDictionary());
  selected = $derived(this.packs.find(({ id }) => id === this.selectedId) ?? bundledDictionary);
  private initialization?: Promise<void>;
  private cached?: { id: string; data: Promise<Dictionary> };

  initialize() {
    return this.initialization ??= this.refresh().catch((error) => {
      this.initialization = undefined;
      throw error;
    });
  }

  private async refresh() {
    const db = await openLibrary();
    const dictionaries = await new Promise<DictionaryInfo[]>((resolve, reject) => {
      const request = db.transaction('info').objectStore('info').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    this.packs = [bundledDictionary, ...dictionaries.sort((a, b) => a.label.localeCompare(b.label))];
  }

  select(id: string) {
    this.selectedId = id;
    try { localStorage.setItem(preferredKey, id); }
    catch { /* Use this dictionary for the current session. */ }
  }

  load(info: DictionaryInfo) {
    if (info === bundledDictionary) return loadBundledDictionary();
    if (this.cached?.id === info.id) return this.cached.data;
    const data = openLibrary().then((db) => new Promise<Dictionary>((resolve, reject) => {
      const request = db.transaction('dictionaries').objectStore('dictionaries').get(info.id);
      request.onsuccess = () => {
        if (request.result) resolve(request.result);
        else reject(new Error('This dictionary is no longer installed.'));
      };
      request.onerror = () => reject(request.error);
    }));
    this.cached = { id: info.id, data };
    void data.catch(() => { if (this.cached?.data === data) this.cached = undefined; });
    return data;
  }

  async install(file: File) {
    const { importWordNet } = await import('./wordnet');
    const { info, data } = await importWordNet(file);
    await this.write(info.id, { info, data });
    this.select(info.id);
    return info;
  }

  async remove(id: string) {
    await this.write(id);
    if (this.selectedId === id) this.select(bundledDictionary.id);
  }

  private async write(id: string, pack?: { info: DictionaryInfo; data: Dictionary }) {
    const db = await openLibrary();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['info', 'dictionaries'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Could not save the dictionary library.'));
      if (pack) {
        tx.objectStore('info').put(pack.info);
        tx.objectStore('dictionaries').put(pack.data, id);
      } else {
        tx.objectStore('info').delete(id);
        tx.objectStore('dictionaries').delete(id);
      }
    });
    if (this.cached?.id === id) this.cached = undefined;
    await this.refresh();
  }
}

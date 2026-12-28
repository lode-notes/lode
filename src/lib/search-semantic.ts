import { invoke } from '@tauri-apps/api/core';
import type { SearchPage } from './search-client';
import { SearchEmbeddingCache } from './search-embedding-cache';
import { IndexedSearchDocument } from './vault-search';
import type { SearchDocument } from './vault-search';

type Chunk = { text: string; from: number; to: number; vector?: Float32Array };
type Entry = { document: SearchDocument; chunks: Chunk[] };
type Embed = (model: string, inputs: string[]) => Promise<{ digest: string; embeddings: number[][] }>;

const batchSize = 16;
const maxResults = 100;
const cache = new SearchEmbeddingCache();

function normalized(vector: number[]) {
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (!norm || !Number.isFinite(norm)) throw new Error('Ollama returned an invalid embedding vector.');
  return Float32Array.from(vector, (value) => value / norm);
}

function similarity(left: Float32Array, right: Float32Array) {
  if (left.length !== right.length) throw new Error('The embedding dimensions changed. Restart local search and try again.');
  let score = 0;
  for (let i = 0; i < left.length; i++) score += left[i] * right[i];
  return score;
}

export class SemanticVaultSearch {
  private identity?: string;
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly embed: Embed = (model, inputs) => invoke('search_embeddings', { model, inputs })) {}

  async run(documents: Iterable<SearchDocument>, model: string, query: string, limit: number,
    excludedFolders: readonly string[], signal: AbortSignal, onprogress: (completed: number, total: number) => void,
    project?: string): Promise<SearchPage> {
    signal.throwIfAborted();
    const { digest, embeddings } = await this.embed(model, [query]);
    signal.throwIfAborted();
    const needle = normalized(embeddings[0]);
    const identity = JSON.stringify([project, digest, needle.length]);
    if (this.identity !== identity) {
      this.entries.clear();
      this.identity = identity;
    }
    const paths = new Set<string>();
    const entries: Entry[] = [];
    const missing = new Map<string, Chunk[]>();
    let sliceStarted = performance.now();
    async function yieldIfNeeded() {
      if (performance.now() - sliceStarted <= 12) return;
      await new Promise((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      sliceStarted = performance.now();
    }
    for (const document of documents) {
      if (excludedFolders.some((folder) => document.path.startsWith(folder + '/'))) continue;
      paths.add(document.path);
      let entry = this.entries.get(document.path);
      if (!entry || entry.document.source !== document.source || entry.document.passages !== document.passages) {
        const previous = new Map(entry?.chunks.map(({ text, vector }) => [text, vector] as const));
        const chunks = Array.from(new IndexedSearchDocument(document).semanticChunks(),
          (chunk) => ({ ...chunk, vector: previous.get(chunk.text) }));
        entry = { document, chunks };
        this.entries.set(document.path, entry);
      }
      for (const chunk of entry.chunks) {
        if (chunk.vector) continue;
        const copies = missing.get(chunk.text);
        if (copies) copies.push(chunk);
        else missing.set(chunk.text, [chunk]);
      }
      entries.push(entry);
      if (performance.now() - sliceStarted > 12) await yieldIfNeeded();
    }
    for (const path of this.entries.keys()) if (!paths.has(path)) this.entries.delete(path);

    const texts = [...missing.keys()];
    const uncached: { text: string; key?: string[] }[] = [];
    const assign = (text: string, vector: Float32Array) => {
      for (const chunk of missing.get(text)!) chunk.vector = vector;
    };
    // Read all hits before writing new vectors, which can evict entries from the bounded cache.
    for (let offset = 0; offset < texts.length; offset += 128) {
      const batch = texts.slice(offset, offset + 128);
      const keys = project ? await cache.keys(project, digest, batch) : [];
      const vectors = await cache.read(keys, needle.length);
      signal.throwIfAborted();
      batch.forEach((text, index) => {
        const vector = vectors[index];
        if (vector) assign(text, vector);
        else uncached.push({ text, key: keys[index] });
      });
    }
    for (let offset = 0; offset < uncached.length; offset += batchSize) {
      onprogress(offset, uncached.length);
      const batch = uncached.slice(offset, offset + batchSize);
      const result = await this.embed(model, batch.map(({ text }) => text));
      signal.throwIfAborted();
      if (result.digest !== digest || result.embeddings.some((vector) => vector.length !== needle.length)) {
        throw new Error('The local model changed during search. Try again.');
      }
      const vectors = result.embeddings.map(normalized);
      await cache.write(batch.flatMap(({ key }, index) => key ? [{ key, vector: vectors[index] }] : []));
      signal.throwIfAborted();
      batch.forEach(({ text }, index) => assign(text, vectors[index]));
    }

    const found: { entry: Entry; hits: { chunk: Chunk; score: number }[] }[] = [];
    for (const entry of entries) {
      const hits = entry.chunks.map((chunk) => ({ chunk, score: similarity(needle, chunk.vector!) }))
        .filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 4);
      if (hits.length) found.push({ entry, hits });
      if (performance.now() - sliceStarted > 12) await yieldIfNeeded();
    }
    found.sort((a, b) => b.hits[0].score - a.hits[0].score || a.entry.document.path.localeCompare(b.entry.document.path));
    return {
      paths: found.slice(0, maxResults).map(({ entry }) => entry.document.path),
      results: found.slice(0, Math.min(limit, maxResults)).map(({ entry, hits }) => new IndexedSearchDocument(entry.document)
        .result({ score: hits[0].score, ranges: hits.map(({ chunk }) => ({ from: chunk.from, to: chunk.to })) })),
    };
  }
}

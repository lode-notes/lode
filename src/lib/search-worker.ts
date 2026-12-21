import { parseSearch } from './search-query';
import type { SearchTerm } from './search-query';
import { IndexedSearchDocument, matchesSearchPath } from './vault-search';
import type { ScoredMatch, VaultSearchResult } from './vault-search';
import type { SearchRequest, SearchResponse } from './search-client';
import { fileName, LinkResolver } from './paths';
import type { VaultLink } from './paths';

const documents = new Map<string, IndexedSearchDocument>();
const running = new Set<number>();
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byPath = (a: string, b: string) => byName.compare(a, b) || (a < b ? -1 : Number(a > b));
type RankedHit = { document: IndexedSearchDocument; hit: ScoredMatch };
type Ranking = { id: number; paths: string[]; hits: RankedHit[] };
const rankings = new Map<string, Ranking>();
let indexRevision = 0;

function send(response: SearchResponse) { globalThis.postMessage(response); }

function sendPage(id: number, ranking: Ranking | undefined, offset: number, limit: number, includePaths: boolean) {
  try {
    send({ id, type: 'result', page: {
      ranking: ranking?.id,
      paths: includePaths ? ranking?.paths ?? [] : [],
      results: ranking?.hits.slice(offset, offset + limit).map(({ document, hit }) => document.result(hit)) ?? [],
    } });
  } catch (error) {
    send({ id, type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
}

async function search(request: Extract<SearchRequest, { type: 'search' }>) {
  const { id, query, matchCase, limit, offset, sort, excludedFolders, excludePath, mode } = request;
  const revision = indexRevision;
  const key = JSON.stringify([query, matchCase, sort, excludedFolders, excludePath]);
  running.add(id);
  try {
    const cached = mode !== 'blocks' && rankings.get(key);
    if (cached) {
      rankings.delete(key);
      rankings.set(key, cached);
      sendPage(id, cached, offset, limit, true);
      return;
    }
    const expression = parseSearch(query);
    if (!expression) {
      send({ id, type: 'result', page: { paths: [], results: [] } });
      return;
    }
    const hits: RankedHit[] = [];
    const index = [...documents.values()];
    const blockPaths: string[] = [];
    const blockResults: VaultSearchResult[] = [];
    let totalBlocks = 0;
    let resolver: LinkResolver | undefined;
    const caseSensitiveTargets = new Map<SearchTerm, Set<string>>();
    const caseInsensitiveTargets = new Map<SearchTerm, Set<string>>();
    const links = {
      resolve(from: string, link: VaultLink) {
        resolver ??= new LinkResolver(index.map(({ document }) => document.path),
          index.flatMap(({ document: { path, aliases } }) => aliases ? [[path, aliases] as const] : []));
        return resolver.resolve(from, link);
      },
      from(term: SearchTerm, matchCase: boolean) {
        const cache = matchCase ? caseSensitiveTargets : caseInsensitiveTargets;
        const cached = cache.get(term);
        if (cached) return cached;
        const targets = new Set<string>();
        for (const { document: { path, links: outgoing } } of index) {
          if (!outgoing?.length || !matchesSearchPath(path, term, matchCase)) continue;
          for (const link of outgoing) {
            const target = links.resolve(path, link);
            if (target && target !== path) targets.add(target);
          }
        }
        cache.set(term, targets);
        return targets;
      },
    };
    let sliceStarted = performance.now();
    const candidates = mode === 'blocks' ? index.slice().sort((a, b) => byPath(a.document.path, b.document.path)) : index;
    for (const document of candidates) {
      const { path } = document.document;
      if (path !== excludePath && !excludedFolders.some((folder) => path.startsWith(folder + '/'))) {
        if (mode === 'blocks') {
          const { count, matches } = document.blockResults(expression, matchCase,
            Math.max(0, offset - totalBlocks), Math.max(0, Math.min(limit, offset + limit - totalBlocks)), links);
          totalBlocks += count;
          if (count) blockPaths.push(path);
          if (matches.length) blockResults.push({ path, matches, score: 0, moreMatches: count > matches.length });
        } else {
          const hit = document.search(expression, matchCase, links);
          if (hit) hits.push({ document, hit });
        }
      }
      if (performance.now() - sliceStarted > 14) {
        send({ id, type: 'progress' });
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (!running.has(id)) return;
        sliceStarted = performance.now();
      }
    }
    if (mode === 'blocks') {
      send({ id, type: 'result', page: { paths: blockPaths, results: blockResults, totalBlocks } });
      return;
    }
    hits.sort((left, right) => {
      const a = left.document.document.path;
      const b = right.document.document.path;
      const name = byName.compare(fileName(a), fileName(b));
      const path = byPath(a, b);
      if (sort === 'name-desc') return -name || path;
      if (sort === 'name') return name || path;
      if (sort === 'path') return path;
      if (sort === 'matches') return right.hit.ranges.length - left.hit.ranges.length || name || path;
      if (sort.startsWith('modified-') || sort.startsWith('created-')) {
        const field = sort.startsWith('modified-') ? 'modifiedAt' : 'createdAt';
        const first = left.document.document[field];
        const second = right.document.document[field];
        if (first === undefined || second === undefined) return Number(first === undefined) - Number(second === undefined) || name || path;
        return (first - second) * (sort.endsWith('-new') ? -1 : 1) || name || path;
      }
      return right.hit.score - left.hit.score || name || path;
    });
    const ranking = { id, paths: hits.map(({ document }) => document.document.path), hits };
    // A search can yield while the client publishes a newer index.
    if (revision === indexRevision) {
      rankings.delete(key);
      rankings.set(key, ranking);
      if (rankings.size > 3) rankings.delete(rankings.keys().next().value!);
    }
    sendPage(id, ranking, offset, limit, true);
  } catch (error) {
    send({ id, type: 'error', message: error instanceof Error ? error.message : String(error) });
  } finally {
    running.delete(id);
  }
}

globalThis.addEventListener('message', (event: MessageEvent<SearchRequest>) => {
  const request = event.data;
  if (request.type === 'sync') {
    indexRevision++;
    rankings.clear();
    for (const path of request.remove) documents.delete(path);
    for (const document of request.upsert) documents.set(document.path, new IndexedSearchDocument(document));
  } else if (request.type === 'cancel') {
    running.delete(request.id);
  } else if (request.type === 'page') {
    const ranking = [...rankings.values()].find(({ id }) => id === request.ranking);
    sendPage(request.id, ranking, request.offset, request.limit, false);
  } else void search(request);
});

import type { SearchDocument, VaultSearchResult } from './vault-search';
import type { SemanticVaultSearch } from './search-semantic';
import type { SavedSearch } from './search-query';
import { t } from './i18n.svelte';

export type SearchSort = 'relevance' | 'name' | 'name-desc' | 'path' | 'matches' |
  'modified-new' | 'modified-old' | 'created-new' | 'created-old';

export const dateSearchSort = (sort: SearchSort) => sort.startsWith('modified-') || sort.startsWith('created-');

// Search parsing and the worker report English diagnostics. Translate them in
// the UI process, which owns the current language.
export function searchErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  switch (message) {
    case 'Use a query of 2,000 characters or fewer.': return t('Use a query of 2,000 characters or fewer.');
    case 'Close the quoted phrase with a double quote.': return t('Close the quoted phrase with a double quote.');
    case 'Close the regular expression with a slash.': return t('Close the regular expression with a slash.');
    case 'Enter a saved search name in quotes.': return t('Enter a saved search name in quotes.');
    case 'Put the subquery in parentheses.': return t('Put the subquery in parentheses.');
    case 'Use fewer nested groups or operators.': return t('Use fewer nested groups or operators.');
    case 'Close the search group with a parenthesis.': return t('Close the search group with a parenthesis.');
    case 'Enter a property name inside the brackets.': return t('Enter a property name inside the brackets.');
    case 'Close the property filter with a bracket.': return t('Close the property filter with a bracket.');
    case 'Enter a value after the comparison operator.': return t('Enter a value after the comparison operator.');
    case 'Enter a phrase inside the quotes.': return t('Enter a phrase inside the quotes.');
    case 'Supported regular expression flags are i, m, s, and u.': return t('Supported regular expression flags are i, m, s, and u.');
    case 'Invalid regular expression.': return t('Invalid regular expression.');
    case 'Expected a search term after the operator or inside the group.': return t('Expected a search term after the operator or inside the group.');
    case 'Use fewer subqueries in one search.': return t('Use fewer subqueries in one search.');
    case 'Use fewer levels of saved search references.': return t('Use fewer levels of saved search references.');
    case 'The local model changed during search. Try again.': return t('The local model changed during search. Try again.');
  }
  const saved = /^Saved search not found: ([\s\S]*)$/u.exec(message);
  if (saved) return t('Saved search not found: {name}', { name: saved[1] });
  const circular = /^Circular saved search reference: ([\s\S]*)$/u.exec(message);
  if (circular) return t('Circular saved search reference: {name}', { name: circular[1] });
  const empty = /^Saved search has no query: ([\s\S]*)$/u.exec(message);
  if (empty) return t('Saved search has no query: {name}', { name: empty[1] });
  const unknownOperator = /^Unknown search operator (.+)$/u.exec(message);
  if (unknownOperator) return t('Unknown search operator {operator}', { operator: unknownOperator[1] });
  const unexpected = /^Unexpected "([\s\S]*)" in the search\.$/u.exec(message);
  if (unexpected) return t('Unexpected "{character}" in the search.', { character: unexpected[1] });
  return message;
}

interface SearchOptions {
  query: string;
  matchCase: boolean;
  limit: number;
  offset: number;
  sort: SearchSort;
  excludedFolders: readonly string[];
  excludePath?: string;
  mode?: 'blocks';
  dates?: readonly (readonly [string, number])[];
  savedSearches?: readonly SavedSearch[];
}

export interface SearchPage {
  paths: string[];
  results: VaultSearchResult[];
  totalBlocks?: number;
  ranking?: number;
}

export function fuseSearchPaths(keywords: readonly string[], meaning: readonly string[]) {
  const scores = new Map<string, number>();
  // Give each list the same influence without comparing keyword scores to cosine similarity.
  for (const paths of [keywords, meaning]) paths.forEach((path, index) => {
    scores.set(path, (scores.get(path) ?? 0) + 1 / (61 + index));
  });
  return [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)!);
}

type SearchJob = ({ type: 'search' } & SearchOptions) | { type: 'page'; ranking: number; offset: number; limit: number };
export type SearchRequest = { type: 'sync'; remove: string[]; upsert: SearchDocument[] }
  | { type: 'cancel'; id: number }
  | (SearchJob & { id: number });
export type SearchResponse = { id: number; type: 'progress' }
  | { id: number; type: 'result'; page: SearchPage }
  | { id: number; type: 'error'; message: string };

interface PendingSearch {
  finish: (error: unknown, page?: SearchPage) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class VaultSearchClient {
  private worker?: Worker;
  private documents = new Map<string, SearchDocument>();
  private publishedCorpus?: readonly SearchDocument[];
  private pending = new Map<number, PendingSearch>();
  private serial = 0;
  private semantic?: SemanticVaultSearch;

  constructor(private readonly onWorkerStart?: () => void) {}

  private start() {
    const worker = new Worker(new URL('./search-worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data }: MessageEvent<SearchResponse>) => {
      if (worker !== this.worker) return;
      const job = this.pending.get(data.id);
      if (!job) return;
      if (data.type === 'progress') {
        clearTimeout(job.timer);
        job.timer = this.watchdog();
      } else if (data.type === 'result') job.finish(undefined, data.page);
      else job.finish(new Error(searchErrorMessage(data.message)));
    });
    worker.addEventListener('error', (event) => {
      if (worker === this.worker) this.reset(new Error(event.message || t('The project search worker could not start.')));
    });
    worker.addEventListener('messageerror', () => {
      if (worker === this.worker) this.reset(new Error(t('The project search worker returned an unreadable response.')));
    });
    this.worker = worker;
    this.onWorkerStart?.();
    return worker;
  }

  private watchdog() {
    return setTimeout(() => this.reset(new Error(t('Search stopped taking too long. Narrow the query or simplify its regular expression.'))), 4_000);
  }

  private reset(error: Error) {
    this.worker?.terminate();
    this.worker = undefined;
    this.documents.clear();
    for (const job of this.pending.values()) job.finish(error);
  }

  destroy() {
    this.reset(new DOMException('Search closed', 'AbortError'));
    this.publishedCorpus = undefined;
    this.semantic = undefined;
  }

  async runSemantic(documents: Iterable<SearchDocument>, project: string, model: string, query: string,
    excludedFolders: readonly string[], signal: AbortSignal, onprogress: (completed: number, total: number) => void) {
    const { SemanticVaultSearch } = await import('./search-semantic');
    signal.throwIfAborted();
    return (this.semantic ??= new SemanticVaultSearch()).run(documents, model, query, Infinity, excludedFolders, signal, onprogress, project);
  }

  updateCorpus(documents: readonly SearchDocument[]) {
    if (documents === this.publishedCorpus) return;
    this.publishedCorpus = documents;
    if (!this.worker) return;
    try {
      this.sync(this.worker, documents);
    } catch (error) { this.reset(error instanceof Error ? error : new Error(String(error))); }
  }

  private sync(worker: Worker, documents: Iterable<SearchDocument>) {
    const next = new Map<string, SearchDocument>();
    const upsert: SearchDocument[] = [];
    for (const document of documents) {
      next.set(document.path, document);
      const previous = this.documents.get(document.path);
      if (!previous || previous.source !== document.source || previous.passages !== document.passages || previous.canvas !== document.canvas ||
        previous.markdownSyntax !== document.markdownSyntax || previous.tags !== document.tags ||
        previous.aliases !== document.aliases || previous.links !== document.links ||
        previous.modifiedAt !== document.modifiedAt || previous.createdAt !== document.createdAt) upsert.push(document);
    }
    const remove = [...this.documents.keys()].filter((path) => !next.has(path));
    if (remove.length || upsert.length) {
      worker.postMessage({ type: 'sync', remove, upsert } satisfies SearchRequest);
      this.documents = next;
    }
  }

  async run(documents: Iterable<SearchDocument>, options: SearchOptions, signal: AbortSignal): Promise<SearchPage> {
    signal.throwIfAborted();
    const current = this.worker;
    const worker = current ?? this.start();
    if (!current || documents !== this.publishedCorpus) this.sync(worker, documents);
    if (documents !== this.publishedCorpus) this.publishedCorpus = undefined;
    return this.request(worker, { type: 'search', ...options }, signal);
  }

  async nextPage(ranking: number, offset: number, limit: number, signal: AbortSignal) {
    signal.throwIfAborted();
    if (!this.worker) return;
    const page = await this.request(this.worker, { type: 'page', ranking, offset, limit }, signal);
    return page.ranking === ranking ? page.results : undefined;
  }

  private request(worker: Worker, request: SearchJob, signal: AbortSignal): Promise<SearchPage> {
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      const abort = () => {
        worker.postMessage({ type: 'cancel', id } satisfies SearchRequest);
        const job = this.pending.get(id);
        if (!job) return;
        this.pending.delete(id);
        clearTimeout(job.timer);
        reject(signal.reason);
      };
      const finish = (error: unknown, page?: SearchPage) => {
        const job = this.pending.get(id);
        if (!job) return;
        this.pending.delete(id);
        signal.removeEventListener('abort', abort);
        clearTimeout(job.timer);
        if (page) resolve(page);
        else reject(error);
      };
      signal.addEventListener('abort', abort, { once: true });
      this.pending.set(id, { finish, timer: this.watchdog() });
      try { worker.postMessage({ ...request, id } satisfies SearchRequest); }
      catch (error) { finish(error); }
    });
  }
}

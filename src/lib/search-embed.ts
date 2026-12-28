import { mount, unmount } from 'svelte';
import SearchEmbed from '../components/SearchEmbed.svelte';
import type { SearchPage, VaultSearchClient } from './search-client';
import type { SavedSearch } from './search-query';
import type { SearchDocument, SearchMatch } from './vault-search';

export interface SearchEmbedContext {
  client: VaultSearchClient;
  corpus: () => readonly SearchDocument[];
  indexAttachments: () => void;
  excludedFolders: () => readonly string[];
  savedSearches: () => readonly SavedSearch[];
  notes: () => readonly { path: string }[];
  open: (path: string, match?: SearchMatch) => void;
  showSearch: (query: string) => void;
  openTab: (query: string, blocks: boolean, origin: string) => void;
}

export interface SearchTab {
  query: string;
  matchCase: boolean;
  blocks: boolean;
  origin?: string;
  page?: SearchPage;
}

const hydrated = new WeakMap<HTMLElement, () => void>();
const queryFences = 'pre > code.language-query, pre > code.language-query-blocks';

export function hydrateSearchEmbeds(root: HTMLElement, path: string, context: SearchEmbedContext | undefined,
  signal: AbortSignal, onresize?: () => void) {
  if (!context || signal.aborted) return;
  for (const code of root.querySelectorAll<HTMLElement>(queryFences)) {
    const pre = code.parentElement!;
    if (hydrated.has(pre)) continue;
    const query = code.textContent?.trim();
    const blocks = code.classList.contains('language-query-blocks');
    if (!query && !blocks) continue;
    const origin = code.closest<HTMLElement>('[data-embed-path]')?.dataset.embedPath ?? path;
    const target = document.createElement('div');
    target.className = 'query-output';
    pre.after(target);
    pre.hidden = true;
    const component = mount(SearchEmbed, { target, props: { context, origin, query: query ?? '', blocks, onresize } });
    const cleanup = () => {
      hydrated.delete(pre);
      signal.removeEventListener('abort', cleanup);
      void unmount(component);
      target.remove();
      pre.hidden = false;
    };
    hydrated.set(pre, cleanup);
    signal.addEventListener('abort', cleanup, { once: true });
  }
}

export function destroySearchEmbeds(root: HTMLElement) {
  for (const code of root.querySelectorAll<HTMLElement>(queryFences)) {
    if (code.parentElement) hydrated.get(code.parentElement)?.();
  }
}

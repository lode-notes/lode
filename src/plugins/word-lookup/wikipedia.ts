import { onlineSignal } from '../../lib/network-settings.svelte';

interface WikipediaPage {
  pageid: number;
  index?: number;
  title: string;
  extract?: string;
  pageprops?: { disambiguation?: string };
}

export async function searchWikipedia(term: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const network = onlineSignal();
  const request = new AbortController();
  const cancel = () => request.abort(signal.reason);
  const pause = () => request.abort(network.reason);
  signal.addEventListener('abort', cancel, { once: true });
  network.addEventListener('abort', pause, { once: true });
  try {
    return await lookup(term, request.signal);
  } finally {
    signal.removeEventListener('abort', cancel);
    network.removeEventListener('abort', pause);
  }
}

async function lookup(term: string, signal: AbortSignal) {
  const limit = '5';
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    generator: 'search', gsrsearch: term, gsrnamespace: '0', gsrlimit: limit,
    prop: 'extracts|pageprops', ppprop: 'disambiguation',
    exintro: '1', explaintext: '1', exlimit: limit, exchars: '650',
  });
  let response: Response;
  try {
    response = await fetch(`https://en.wikipedia.org/w/api.php?${params}`, {
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', signal,
      headers: { 'Api-User-Agent': 'Lode-WikipediaLookup/1.0 (https://github.com/lode-notes/lode)' },
    });
  } catch (error) {
    signal.throwIfAborted();
    throw new Error('Could not reach Wikipedia. Check your connection and try again.', { cause: error });
  }
  if (!response.ok) throw new Error('Wikipedia is unavailable right now. Try again in a moment.');
  const data: { error?: unknown; query?: { pages?: WikipediaPage[] } } = await response.json();
  if (!data || data.error) throw new Error('Wikipedia could not complete this lookup.');
  const pages = Array.isArray(data.query?.pages) ? data.query.pages : [];
  return pages
    .filter((page) => page && Number.isSafeInteger(page.pageid) && page.pageid > 0 &&
      typeof page.title === 'string' && typeof page.extract === 'string' && page.extract.trim())
    .sort((a, b) => Number(a.pageprops?.disambiguation !== undefined) - Number(b.pageprops?.disambiguation !== undefined) ||
      (a.index ?? Infinity) - (b.index ?? Infinity))
    .map((page) => ({
      id: page.pageid, title: page.title, extract: page.extract!.trim(),
      source: `https://en.wikipedia.org/?curid=${page.pageid}`,
    }));
}

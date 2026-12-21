import { headingId, prepareMarkdownNote } from './markdown';
import { isMarkdown, linkFragment } from './paths';
import type { LinkResolver } from './paths';
import { markdownSerializers, markdownSyntax, withMarkdownSerializers, withMarkdownSyntax } from './plugin-markdown';
import type { MarkdownSerializer, MarkdownSyntaxRule } from './plugin-markdown';
import type { OrderedListMarker } from './ordered-list-style';

export type ReadMarkdownNote = (path: string) => string | undefined | Promise<string | undefined>;
type Cleanup = () => void;
export type WatchMarkdownNote = (path: string, update: (source: string | undefined) => void) => Cleanup;
export type MarkdownEmbedLocation = { path: string; fragment: string; depth: number };
type EmbedContent = (root: HTMLElement, source: string, location: MarkdownEmbedLocation,
  title: HTMLAnchorElement, blockSource?: string) => void | Cleanup;
type PreparedNote = { source: string; note: ReturnType<typeof prepareMarkdownNote> };

const maxDepth = 3;
const maxEmbeds = 24;
const maxSourceLength = 200_000;
const maxMarkupLength = 600_000;

export class MarkdownEmbeds {
  private readonly notes = new Map<string, { source?: string; pending: Promise<PreparedNote | 'large' | undefined> }>();
  private readonly roots = new WeakMap<HTMLElement, Promise<void>>();
  private expanded = 0;
  private markupLength = 0;

  constructor(
    private readonly path: string,
    private readonly resolver: LinkResolver,
    private readonly readNote?: ReadMarkdownNote,
    private readonly signal?: AbortSignal,
    private readonly postprocess?: (path: string, html: string, signal: AbortSignal) => Promise<string>,
    private readonly syntax: readonly MarkdownSyntaxRule[] = markdownSyntax(),
    private readonly serializers: readonly MarkdownSerializer[] = markdownSerializers(),
    private readonly listPattern?: readonly OrderedListMarker[],
    private readonly watchNote?: WatchMarkdownNote,
  ) {}

  expand(root: HTMLElement, onContent?: EmbedContent, lifetime?: AbortSignal) {
    if (lifetime?.aborted) return Promise.resolve();
    let pending = this.roots.get(root);
    if (!pending) {
      const cleanups: Cleanup[] = [];
      const undo = (cleanup: Cleanup) => {
        if (lifetime?.aborted) cleanup();
        else cleanups.push(cleanup);
      };
      lifetime?.addEventListener('abort', () => {
        this.roots.delete(root);
        for (const cleanup of cleanups.reverse()) cleanup();
        cleanups.length = 0;
      }, { once: true });
      pending = this.expandLevel(root, this.path, [`${this.path}#`], onContent, lifetime ?? this.signal, lifetime ? undo : undefined);
      this.roots.set(root, pending);
    }
    return pending;
  }

  private note(path: string, source?: string) {
    let cached = this.notes.get(path);
    if (!cached || cached.source !== source) {
      const pending = Promise.resolve().then(() => {
        if (!this.signal?.aborted) return source ?? this.readNote?.(path);
      }).then((source) => {
        if (source === undefined || this.signal?.aborted) return;
        if (source.length > maxSourceLength) return 'large' as const;
        return { source, note: withMarkdownSyntax(this.syntax, () => prepareMarkdownNote(source, this.listPattern)) };
      }).catch(() => undefined);
      cached = { source, pending };
    }
    // Live Preview can scroll through many targets over one editor session.
    this.notes.delete(path);
    this.notes.set(path, cached);
    if (this.notes.size > maxEmbeds) {
      const oldest = this.notes.keys().next();
      if (!oldest.done) this.notes.delete(oldest.value);
    }
    return cached.pending;
  }

  private async expandLevel(root: HTMLElement, from: string, trail: readonly string[], onContent?: EmbedContent,
    signal?: AbortSignal, undo?: (cleanup: Cleanup) => void) {
    const scope = root.closest('[data-embed-path]');
    for (const element of root.querySelectorAll<HTMLElement>('[data-kind="wiki-embed"][data-target]')) {
      if (signal?.aborted) return;
      if (element.closest('[data-embed-path]') !== scope) continue;
      const target = element.dataset.target ?? '';
      const path = this.resolver.resolve(from, { target, wiki: true });
      if (path && !isMarkdown(path)) continue;

      const label = element.textContent ?? target;
      if (undo) {
        const originalClass = element.getAttribute('class');
        const original = [...element.childNodes];
        undo(() => {
          if (originalClass === null) element.removeAttribute('class');
          else element.setAttribute('class', originalClass);
          element.replaceChildren(...original);
        });
      }
      element.className = 'note-embed';
      const link = document.createElement('a');
      link.className = 'note-embed-title';
      link.href = '#';
      link.dataset.target = target;
      link.dataset.kind = 'wiki';
      link.textContent = label;
      element.replaceChildren(link);

      const status = (message: string) => {
        const detail = document.createElement('span');
        detail.className = 'note-embed-status';
        detail.textContent = message;
        element.append(detail);
      };
      if (!path) {
        status('Note unavailable');
        continue;
      }
      const fragment = linkFragment(target);
      const fragmentKey = fragment.startsWith('^') ? fragment : fragment.split('#').map(headingId).join('#');
      const key = `${path}#${fragmentKey}`;
      if (trail.includes(key)) {
        status('Circular embed');
        continue;
      }
      if (trail.length > maxDepth || this.expanded >= maxEmbeds) {
        status('Embed preview limit reached');
        continue;
      }
      this.expanded++;
      undo?.(() => { this.expanded--; });
      let revision = 0;
      let output: { markup?: string; blockSource?: string; message?: string } | undefined;
      let disposeContent: Cleanup | undefined;
      const render = async (source?: string) => {
        const attempt = ++revision;
        const current = () => attempt === revision && !signal?.aborted && root.contains(element);
        const note = await this.note(path, source);
        if (!current()) return;
        let markup = note && note !== 'large'
          ? withMarkdownSerializers(this.serializers, () => note.note.render(fragment)) : undefined;
        const blockSource = note && note !== 'large' && fragment.startsWith('^')
          ? note.note.blockSource(fragment.slice(1)) : undefined;
        if (markup !== undefined && this.postprocess && signal) {
          markup = await this.postprocess(path, markup, signal);
          if (!current()) return;
        }
        // A note edit can leave this fragment unchanged. Keep its nested widgets and form state.
        if (markup !== undefined && output?.markup === markup && output.blockSource === blockSource) return;
        let message: string | undefined;
        if (note === 'large') message = 'Note exceeds the embed preview size limit';
        else if (!note) message = 'Note unavailable';
        else if (markup === undefined) message = fragment.startsWith('^') ? 'Block unavailable' : 'Section unavailable';
        if (message && output?.message === message) return;

        disposeContent?.();
        disposeContent = undefined;
        element.replaceChildren(link);
        if (markup !== undefined && this.markupLength + markup.length > maxMarkupLength) {
          message = 'Embed preview limit reached';
          markup = undefined;
        }
        output = { markup, blockSource, message };
        if (markup === undefined || !note || note === 'large') {
          if (message) status(message);
          return;
        }

        const length = markup.length;
        this.markupLength += length;
        const content = document.createElement('div');
        content.className = 'note-embed-content';
        content.dataset.embedPath = path;
        content.innerHTML = markup;
        element.append(content);
        const child = undo ? new AbortController() : undefined;
        const cleanups: Cleanup[] = [];
        const cleanup = onContent?.(content, note.source, { path, fragment, depth: trail.length }, link, blockSource);
        disposeContent = () => {
          child?.abort();
          for (const cleanup of cleanups.reverse()) cleanup();
          cleanup?.();
          this.markupLength -= length;
        };
        if (!current()) { disposeContent(); disposeContent = undefined; return; }
        if (root.contains(content)) await this.expandLevel(content, path, [...trail, key], onContent, child?.signal ?? signal,
          child ? (cleanup) => cleanups.push(cleanup) : undefined);
      };
      if (this.watchNote && undo) {
        let pending: Promise<void> | undefined;
        const stop = this.watchNote(path, (source) => { pending = render(source); });
        undo(() => { stop(); disposeContent?.(); });
        await pending;
      } else {
        undo?.(() => disposeContent?.());
        await render();
      }
    }
  }
}

import { headingId, prepareMarkdownNote } from './markdown';
import { isMarkdown, linkFragment } from './paths';
import type { LinkResolver } from './paths';
import { markdownSerializers, markdownSyntax, withMarkdownSerializers, withMarkdownSyntax } from './plugin-markdown';
import type { MarkdownSerializer, MarkdownSyntaxRule } from './plugin-markdown';
import type { OrderedListMarker } from './ordered-list-style';

export type ReadMarkdownNote = (path: string) => string | undefined | Promise<string | undefined>;
type Cleanup = () => void;
export type MarkdownEmbedLocation = { path: string; fragment: string; depth: number };
type EmbedContent = (root: HTMLElement, source: string, location: MarkdownEmbedLocation,
  title: HTMLAnchorElement, blockSource?: string) => void | Cleanup;

const maxDepth = 3;
const maxEmbeds = 24;
const maxSourceLength = 200_000;
const maxMarkupLength = 600_000;

export class MarkdownEmbeds {
  private readonly notes = new Map<string, Promise<{ source: string; note: ReturnType<typeof prepareMarkdownNote> } | 'large' | undefined>>();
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

  private note(path: string) {
    let pending = this.notes.get(path);
    if (!pending) {
      pending = Promise.resolve().then(() => this.readNote?.(path)).then((source) => {
        if (source === undefined || this.signal?.aborted) return;
        if (source.length > maxSourceLength) return 'large' as const;
        return { source, note: withMarkdownSyntax(this.syntax, () => prepareMarkdownNote(source, this.listPattern)) };
      }).catch(() => undefined);
      this.notes.set(path, pending);
    }
    return pending;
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
      const note = await this.note(path);
      if (signal?.aborted) return;
      if (!root.contains(element)) continue;
      if (!note || note === 'large') {
        status(note === 'large' ? 'Note exceeds the embed preview size limit' : 'Note unavailable');
        continue;
      }
      let markup = withMarkdownSerializers(this.serializers, () => note.note.render(fragment));
      if (markup === undefined) {
        status(fragment.startsWith('^') ? 'Block unavailable' : 'Section unavailable');
        continue;
      }
      if (this.postprocess && signal) {
        markup = await this.postprocess(path, markup, signal);
        if (signal.aborted) return;
        if (!root.contains(element)) continue;
      }
      if (this.markupLength + markup.length > maxMarkupLength) {
        status('Embed preview limit reached');
        continue;
      }
      const length = markup.length;
      this.markupLength += length;
      undo?.(() => { this.markupLength -= length; });
      const content = document.createElement('div');
      content.className = 'note-embed-content';
      content.dataset.embedPath = path;
      content.innerHTML = markup;
      element.append(content);
      const cleanup = onContent?.(content, note.source, { path, fragment, depth: trail.length }, link,
        fragment.startsWith('^') ? note.note.blockSource(fragment.slice(1)) : undefined);
      if (cleanup) undo?.(cleanup);
      if (root.contains(content)) await this.expandLevel(content, path, [...trail, key], onContent, signal, undo);
    }
  }
}

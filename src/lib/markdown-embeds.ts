import { headingId, prepareMarkdownNote } from './markdown';
import { isMarkdown, linkFragment } from './paths';
import type { LinkResolver } from './paths';

export type ReadMarkdownNote = (path: string) => string | undefined | Promise<string | undefined>;
type EmbedContent = (root: HTMLElement, source: string) => void;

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
  ) {}

  expand(root: HTMLElement, onContent?: EmbedContent) {
    let pending = this.roots.get(root);
    if (!pending) {
      pending = this.expandLevel(root, this.path, [`${this.path}#`], onContent);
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
        return { source, note: prepareMarkdownNote(source) };
      }).catch(() => undefined);
      this.notes.set(path, pending);
    }
    return pending;
  }

  private async expandLevel(root: HTMLElement, from: string, trail: readonly string[], onContent?: EmbedContent) {
    const scope = root.closest('[data-embed-path]');
    for (const element of root.querySelectorAll<HTMLElement>('[data-kind="wiki-embed"][data-target]')) {
      if (this.signal?.aborted) return;
      if (element.closest('[data-embed-path]') !== scope) continue;
      const target = element.dataset.target ?? '';
      const path = this.resolver.resolve(from, { target, wiki: true });
      if (path && !isMarkdown(path)) continue;

      const label = element.dataset.embedLabel ?? element.textContent ?? target;
      element.dataset.embedLabel = label;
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
      const note = await this.note(path);
      if (this.signal?.aborted || !root.contains(element)) return;
      if (!note || note === 'large') {
        status(note === 'large' ? 'Note exceeds the embed preview size limit' : 'Note unavailable');
        continue;
      }
      const markup = note.note.render(fragment);
      if (markup === undefined) {
        status(fragment.startsWith('^') ? 'Block unavailable' : 'Section unavailable');
        continue;
      }
      if (this.markupLength + markup.length > maxMarkupLength) {
        status('Embed preview limit reached');
        continue;
      }
      this.markupLength += markup.length;
      const content = document.createElement('div');
      content.className = 'note-embed-content';
      content.dataset.embedPath = path;
      content.innerHTML = markup;
      element.append(content);
      onContent?.(content, note.source);
      await this.expandLevel(content, path, [...trail, key], onContent);
    }
  }
}

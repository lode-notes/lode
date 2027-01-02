import { t } from './i18n.svelte';
import { mount, unmount } from 'svelte';
import { isBase, linkFragment } from './paths';
import type { LinkResolver } from './paths';
import type { Workspace } from './workspace.svelte';
import type { BaseFunctions } from './bases/expression';
import type { LiveBaseView } from './plugin-bases';

export interface BaseEmbedContext {
  model: Workspace;
  open: (path: string, view?: string) => void;
  readonly liveViews?: readonly LiveBaseView[];
  readonly functions?: BaseFunctions;
}

const sessions = new WeakMap<HTMLElement, () => void>();
const selector = 'pre > code.language-base, pre > code.language-dataview, [data-kind="wiki-embed"][data-target], [data-kind="image"][data-target]';

export function hydrateBaseEmbeds(root: HTMLElement, path: string, resolver: LinkResolver, context: BaseEmbedContext | undefined,
  signal: AbortSignal, onLayout?: () => void) {
  if (!context || signal.aborted) return;
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    const code = element.matches('code');
    const fallback = code ? element.parentElement! : element;
    if (sessions.has(fallback)) continue;
    const origin = fallback.closest<HTMLElement>('[data-embed-path]')?.dataset.embedPath ?? path;
    const target = element.dataset.target ?? '';
    const file = code ? undefined : resolver.resolve(origin, { target, wiki: element.dataset.kind === 'wiki-embed' });
    if (!code && (!file || !isBase(file))) continue;
    const output = document.createElement('div');
    output.className = 'lode-base-embed';
    fallback.after(output);
    let disposed = false;
    let instance: Record<string, never> | undefined;
    const destroy = () => {
      if (disposed) return;
      disposed = true;
      sessions.delete(fallback);
      signal.removeEventListener('abort', destroy);
      if (instance) void unmount(instance);
      output.remove();
      fallback.hidden = false;
    };
    sessions.set(fallback, destroy);
    signal.addEventListener('abort', destroy, { once: true });
    void import('../components/EmbeddedBase.svelte').then(({ default: EmbeddedBase }) => {
      if (disposed || !fallback.isConnected) { destroy(); return; }
      fallback.hidden = true;
      instance = mount(EmbeddedBase, { target: output, props: {
        context, source: code ? element.textContent ?? '' : undefined,
        dataview: element.classList.contains('language-dataview'),
        file, embedPath: origin, viewName: linkFragment(target), onLayout,
      } });
      onLayout?.();
    }).catch(() => {
      if (!disposed) {
        output.textContent = t('Could not load this base.');
        onLayout?.();
      }
    });
  }
}

export function destroyBaseEmbeds(root: HTMLElement) {
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    const fallback = element.matches('code') ? element.parentElement : element;
    if (fallback) sessions.get(fallback)?.();
  }
}

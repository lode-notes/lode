import { isCanvas, linkFragment } from './paths';
import type { LinkResolver, VaultLink } from './paths';
import type { CanvasMount } from './plugin-visual-workspace';

export interface CanvasEmbedContext {
  mount: CanvasMount;
  open: (path: string, fragment?: string) => void;
  navigate: (link: VaultLink) => void;
}

const selector = '[data-kind="wiki-embed"][data-target], [data-kind="image"][data-target]';
const destroyers = new WeakMap<HTMLElement, () => void>();
const activeEmbeds = new WeakMap<AbortSignal, Set<HTMLElement>>();
const maxPreviews = 12;

export function hydrateCanvasEmbeds(root: HTMLElement, path: string, resolver: LinkResolver, context: CanvasEmbedContext | undefined,
  signal: AbortSignal, onLayout?: () => void) {
  if (!context || signal.aborted) return;
  let active = activeEmbeds.get(signal);
  if (!active) activeEmbeds.set(signal, active = new Set());

  for (const fallback of root.querySelectorAll<HTMLElement>(selector)) {
    if (active.size >= maxPreviews) return;
    if (destroyers.has(fallback) || fallback.closest('.lode-canvas-embed')) continue;
    const origin = fallback.closest<HTMLElement>('[data-embed-path]')?.dataset.embedPath ?? path;
    const file = resolver.resolve(origin, { target: fallback.dataset.target ?? '', wiki: fallback.dataset.kind === 'wiki-embed' });
    if (!file || !isCanvas(file)) continue;

    const output = document.createElement('div');
    output.className = 'lode-canvas-embed';
    output.dataset.embedPath = file;
    fallback.after(output);
    let unmount: (() => void) | void;
    const controller = new AbortController();
    let disposed = false;
    const previews = active;
    const destroy = () => {
      if (disposed) return;
      disposed = true;
      previews.delete(fallback);
      destroyers.delete(fallback);
      signal.removeEventListener('abort', destroy);
      controller.abort();
      unmount?.();
      output.remove();
      fallback.hidden = false;
    };
    active.add(fallback);
    destroyers.set(fallback, destroy);
    signal.addEventListener('abort', destroy, { once: true });
    queueMicrotask(() => {
      if (disposed || !fallback.isConnected) { destroy(); return; }
      const mounted = context.mount(output, {
        path: file, signal: controller.signal, embedded: true,
        open: (target, subpath) => context.open(target, linkFragment(subpath ?? '')),
        navigate: context.navigate, onLayout,
      });
      if (!mounted) { destroy(); return; }
      unmount = mounted;
      fallback.hidden = true;
      onLayout?.();
    });
  }
}

export function destroyCanvasEmbeds(root: HTMLElement) {
  for (const element of root.querySelectorAll<HTMLElement>(selector)) destroyers.get(element)?.();
}

import { mount, unmount } from 'svelte';
import type { PlannedTask } from '../plugins/tasks-planning/tasks';

export interface TaskQueryContext {
  tasks: () => readonly PlannedTask[];
  blocked: () => ReadonlyMap<PlannedTask, string>;
  busy: () => boolean;
  indexing: () => boolean;
  open: (task: PlannedTask) => Promise<void>;
  toggle: (task: PlannedTask, checked: boolean) => Promise<void>;
}

const active = new WeakSet<HTMLElement>();

export function hydrateTaskQueries(root: HTMLElement, origin: string, context: TaskQueryContext,
  signal: AbortSignal, onLayout?: () => void) {
  if (signal.aborted) return;
  for (const code of root.querySelectorAll<HTMLElement>('pre > code.language-tasks')) {
    const fallback = code.parentElement!;
    if (active.has(fallback)) continue;
    active.add(fallback);
    const source = code.textContent ?? '';
    const target = document.createElement('div');
    target.className = 'lode-task-query';
    let dispose: (() => void) | undefined;
    const cleanup = () => {
      active.delete(fallback);
      dispose?.();
      target.remove();
      fallback.hidden = false;
    };
    signal.addEventListener('abort', cleanup, { once: true });
    void import('../plugins/tasks-planning/TaskQuery.svelte').then(({ default: TaskQuery }) => {
      if (signal.aborted || !root.contains(fallback) || !fallback.isConnected) return;
      fallback.after(target);
      fallback.hidden = true;
      const component = mount(TaskQuery, { target, props: { context, origin, source, onLayout } });
      dispose = () => { void unmount(component); };
    }).catch(() => {
      if (signal.aborted || !fallback.isConnected) return;
      fallback.hidden = false;
      fallback.after(target);
      target.textContent = 'Could not load this task query.';
      onLayout?.();
    });
  }
}

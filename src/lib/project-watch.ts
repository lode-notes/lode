import { watch } from '@tauri-apps/plugin-fs';
import { projectIgnorePath, visibleVaultPath } from './vault';
import { projectSettingsPath } from './project-settings';

const pollInterval = 30_000;
const reconciliationInterval = 60_000;
const batchDelay = 150;
const maxBatchPaths = 256;

function watchPath(path: string) {
  return path.replaceAll('\\', '/').replace(/^\/\/\?\/UNC\//i, '//').replace(/^\/\/\?\//, '').replace(/\/$/, '');
}

export function watchProject(root: string, native: boolean,
  update: (paths: ReadonlySet<string>, reconcile: boolean, signal: AbortSignal) => Promise<boolean>) {
  const controller = new AbortController();
  const { signal } = controller;
  const base = watchPath(root);
  const windows = /^(?:[a-z]:|\/\/)/i.test(base);
  const compare = (path: string) => windows ? path.toLowerCase() : path;
  const rootKey = compare(base);
  const prefix = rootKey + '/';
  let pending = new Set<string>();
  let reconcile = false;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => void) | undefined;

  function schedule() {
    if (signal.aborted || document.hidden || running || timer !== undefined || (!reconcile && !pending.size)) return;
    timer = setTimeout(async () => {
      timer = undefined;
      if (document.hidden) return;
      const paths = pending;
      const full = reconcile;
      pending = new Set();
      reconcile = false;
      running = true;
      try {
        if (!await update(paths, full, signal) && !signal.aborted) queue(paths, full);
      } catch {
        // The next reconciliation can recover after a failed workspace update.
      } finally {
        running = false;
        schedule();
      }
    }, batchDelay);
  }

  function queue(paths: Iterable<string>, full = false) {
    if (signal.aborted) return;
    for (const path of paths) pending.add(path);
    reconcile ||= full;
    if (pending.size > maxBatchPaths) {
      pending.clear();
      reconcile = true;
    }
    schedule();
  }

  const requestReconciliation = () => queue([], true);
  const resume = () => { if (!document.hidden) requestReconciliation(); };
  document.addEventListener('visibilitychange', resume);
  let interval = setInterval(resume, pollInterval);
  if (native) {
    void watch(root, ({ type, paths, attrs }) => {
      if (typeof type === 'object' && ('access' in type ||
        ('modify' in type && type.modify.kind === 'metadata' && type.modify.mode === 'access-time'))) return;
      let full = !paths.length || (attrs as { flag?: string } | null)?.flag?.toLowerCase() === 'rescan';
      const relative: string[] = [];
      for (const raw of paths) {
        const path = watchPath(raw);
        const key = compare(path);
        if (key === rootKey) full = true;
        if (!key.startsWith(prefix)) continue;
        const local = path.slice(prefix.length);
        if (compare(local) === projectIgnorePath) full = true;
        else if (compare(local) === projectSettingsPath) relative.push(projectSettingsPath);
        else if (visibleVaultPath(local)) relative.push(local);
      }
      queue(relative, full);
    }, { recursive: true, delayMs: 100 }).then((unwatch) => {
      if (signal.aborted) { unwatch(); return; }
      stop = unwatch;
      clearInterval(interval);
      interval = setInterval(resume, reconciliationInterval);
      requestReconciliation();
    }).catch(() => { /* Keep polling when native watch setup fails. */ });
  }

  return () => {
    controller.abort();
    clearTimeout(timer);
    clearInterval(interval);
    document.removeEventListener('visibilitychange', resume);
    stop?.();
  };
}

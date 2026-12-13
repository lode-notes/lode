import { invoke } from '@tauri-apps/api/core';

type AndroidAction =
  | { type: 'local_projects' | 'cloud_projects' | 'tick' }
  | { type: 'unlock'; project: string; secret: string; recovery: boolean }
  | { type: 'notes'; project: string }
  | { type: 'read'; project: string; item: string }
  | { type: 'capture'; project: string; text: string };

export function androidSync<T>(action: AndroidAction) {
  return invoke<T>('lode_sync_android', { action });
}

type SyncRound = { changed: boolean; more: boolean; sessionEnded: boolean; issue: string | null };

export function startAndroidSync(update: (round: SyncRound) => void) {
  let stopped = false;
  let running = false;
  let requested = false;
  let timer: ReturnType<typeof setTimeout>;
  let backoff = 5_000;

  function wake() {
    clearTimeout(timer);
    if (stopped || document.hidden) return;
    if (!navigator.onLine) {
      update({ changed: false, more: false, sessionEnded: false, issue: 'Offline. Saved captures will upload when Lode is open and connected.' });
      timer = setTimeout(wake, 12_000);
      return;
    }
    if (running) requested = true;
    else timer = setTimeout(run, 0);
  }

  async function run() {
    if (stopped || document.hidden || !navigator.onLine) return;
    running = true;
    requested = false;
    let round: SyncRound;
    try {
      round = await androidSync<SyncRound>({ type: 'tick' });
    } catch (error) {
      const issue = typeof error === 'string' ? error : 'Could not sync. Saved captures will retry.';
      round = { changed: false, more: false, sessionEnded: false, issue };
    }
    running = false;
    if (stopped) return;
    update(round);
    backoff = round.issue ? Math.min(60_000, backoff * 2) : 5_000;
    if (requested || !navigator.onLine) wake();
    else if (!document.hidden) timer = setTimeout(run, round.issue ? backoff : round.more ? 250 : 12_000);
  }

  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  window.addEventListener('offline', wake);
  wake();
  return {
    wake,
    stop() {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', wake);
    },
  };
}

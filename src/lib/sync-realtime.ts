import { Channel, invoke } from '@tauri-apps/api/core';

// Serialize replacements even when switching workspace effects in one window.
let subscription = Promise.resolve();

// A socket only supplies a hint. The caller owns scheduling, retries of Sync
// itself, and all cursor reads and writes.
export function syncRealtime(wake: () => void) {
  let topics = '';
  let generation = 0;

  return (projectIds: string[]) => {
    const projects = Array.from(new Set(projectIds)).sort();
    const next = projects.join(',');
    if (topics === next) return;
    topics = next;
    const current = ++generation;
    subscription = subscription.then(async () => {
      if (current !== generation) return;
      const onChange = new Channel<null>(() => {
        if (current === generation) wake();
      });
      await invoke('lode_sync_realtime', { projects, onChange }).catch(() => {});
    });
  };
}

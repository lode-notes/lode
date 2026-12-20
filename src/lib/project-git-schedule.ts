import { confirm } from './confirm-dialog';
import { message } from './workspace.svelte';
import type { GitRequest, NativeGit } from './plugin-project-git';

const directions = { pullOnly: 'Pull only', pushOnly: 'Push only', twoWay: 'Two-way' } as const;
const intervals = [5, 15, 30, 60] as const;
type Direction = keyof typeof directions;
type Interval = typeof intervals[number];
type Target = Record<'branch' | 'upstream' | 'remote' | 'remoteRef' | 'trackingRef' | 'url', string>;
type Result = { status: 'complete' | 'skipped' | 'paused' | 'error'; message: string };
type Schedule = { target: Target; direction: Direction; minutes: Interval; last?: Result & { at: number } };
type State = { schedule?: Schedule; nextRun?: number; running: boolean };

function validTarget(target: Target | undefined): target is Target {
  return !!target && (['branch', 'upstream', 'remote', 'remoteRef', 'trackingRef', 'url'] as const)
    .every((field) => typeof target[field] === 'string' && !!target[field]);
}

export function projectGitSchedule(root: string, writable: boolean, signal: AbortSignal,
  check: (operation?: AbortSignal) => void, send: NativeGit,
  runProjectSync: (action: GitRequest, changesFiles: boolean) => Promise<unknown>, busy: () => boolean) {
  const key = `lode.project-git-schedule.v1:${root}`;
  const listeners = new Set<(state: State) => void>();
  let schedule: Schedule | undefined;
  let stored: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let nextRun: number | undefined;
  let running = false;

  function read() {
    try {
      stored = localStorage.getItem(key);
      const value: Schedule | null = JSON.parse(stored ?? 'null');
      schedule = value && validTarget(value.target) && Object.hasOwn(directions, value.direction)
        && intervals.includes(value.minutes) ? value : undefined;
    } catch { schedule = undefined; }
  }

  function save(value?: Schedule) {
    try {
      if (value) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
      read();
    } catch { throw new Error('Could not save the Git sync schedule on this device.'); }
  }

  function state(): State { return { schedule, nextRun, running }; }
  function notify() { for (const listen of listeners) listen(state()); }

  function arm() {
    clearTimeout(timer);
    nextRun = undefined;
    if (!signal.aborted && writable && !running && schedule && schedule.last?.status !== 'paused') {
      const delay = schedule.minutes * 60_000;
      nextRun = Date.now() + delay;
      timer = setTimeout(() => { void run(); }, delay);
    }
    notify();
  }

  function checkWritable(operation?: AbortSignal) {
    signal.throwIfAborted();
    check(operation);
    if (!writable) throw new Error('Allow project changes before scheduling Git sync.');
  }

  async function run() {
    if (!navigator.locks) return runScheduled();
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      if (lock) await runScheduled();
      else arm();
    });
  }

  async function runScheduled() {
    if (signal.aborted || running || !writable || !schedule || schedule.last?.status === 'paused') return;
    const current = schedule;
    const expected = stored;
    clearTimeout(timer);
    nextRun = undefined;
    running = true;
    notify();
    let result: Result;
    try {
      checkWritable();
      if (localStorage.getItem(key) !== expected) { read(); return; }
      result = busy()
        ? { status: 'skipped', message: 'Another project operation is in progress.' }
        : await runProjectSync({ kind: 'scheduledSync', target: current.target, direction: current.direction },
          current.direction !== 'pushOnly') as Result;
    } catch (failure) {
      result = { status: 'error', message: message(failure) };
    } finally {
      running = false;
      if (schedule !== current || signal.aborted) arm();
    }
    if (schedule !== current || signal.aborted) return;
    try {
      if (localStorage.getItem(key) === expected) save({ ...current, last: { ...result, at: Date.now() } });
      else read();
    } catch (failure) {
      schedule = { ...current, last: { status: 'paused', message: message(failure), at: Date.now() } };
    }
    arm();
  }

  function storageChanged(event: StorageEvent) {
    if (event.key !== key && event.key !== null) return;
    read();
    arm();
  }

  read();
  arm();
  window.addEventListener('storage', storageChanged, { signal });
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    listeners.clear();
  }, { once: true });

  return {
    intervals,
    watch(listen: (value: State) => void) {
      check();
      listeners.add(listen);
      listen(state());
      return () => { listeners.delete(listen); };
    },
    async enable(direction: Direction, minutes: Interval, operation: AbortSignal) {
      checkWritable(operation);
      if (!Object.hasOwn(directions, direction) || !intervals.includes(minutes)) throw new Error('Choose a Git sync direction and interval.');
      const target = await send({ kind: 'scheduleTarget' }) as Target;
      checkWritable(operation);
      if (!validTarget(target)) throw new Error('Could not read the Git sync destination.');
      if (!await confirm(
        `Run ${directions[direction].toLowerCase()} Git sync every ${minutes} minutes while this project is open? ${target.branch} will use ${target.upstream} at ${target.url}.`,
        { title: 'Schedule Git sync', kind: 'info', okLabel: 'Enable schedule' },
      )) return;
      checkWritable(operation);
      if (running) throw new Error('Wait for the current Git sync to finish.');
      save({ direction, minutes, target });
      arm();
    },
    disable() {
      check();
      if (running) throw new Error('Wait for the current Git sync to finish.');
      save();
      arm();
    },
    runNow: run,
  };
}

import { confirm } from './confirm-dialog';
import { t } from './i18n.svelte';
import { message } from './workspace.svelte';
import type { GitRequest, NativeGit } from './plugin-project-git';

const directions = { pullOnly: 'Pull only', pushOnly: 'Push only', twoWay: 'Two-way' } as const;
const intervals = [5, 15, 30, 60] as const;
type Direction = keyof typeof directions;
type Interval = typeof intervals[number];
type Target = Record<'branch' | 'upstream' | 'remote' | 'remoteRef' | 'trackingRef' | 'url', string>;
type Result = {
  status: 'complete' | 'skipped' | 'paused' | 'error'; message: string;
  remoteHead?: string; pushed?: boolean; changedFiles?: number; ahead?: number; behind?: number;
};
type Evidence = { at: number; commit: string };
type Attempt = Result & { at: number; branch?: string; trackingRef?: string };
type Schedule = { target: Target; direction: Direction; minutes: Interval; last?: Attempt; lastSuccess?: number; remoteChecked?: Evidence; lastPush?: Evidence };
type Observation = Evidence & { branch: string; upstream: string; url: string };
type Backup = { remoteChecked?: Observation; lastPush?: Observation; lastAttempt?: Attempt; lastSuccess?: number };
type State = { schedule?: Schedule; backup: Backup; nextRun?: number; running: boolean };

function validTarget(target: Target | undefined): target is Target {
  return !!target && (['branch', 'upstream', 'remote', 'remoteRef', 'trackingRef', 'url'] as const)
    .every((field) => typeof target[field] === 'string' && !!target[field]);
}

function isCommit(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(value);
}

function validEvidence(value: Evidence | undefined): value is Evidence {
  return !!value && Number.isSafeInteger(value.at) && value.at > 0 && isCommit(value.commit);
}

function validObservation(value: Observation | undefined): value is Observation {
  return !!value && validEvidence(value)
    && [value.branch, value.upstream, value.url].every((field) => typeof field === 'string' && !!field);
}

function validAttempt(value: Attempt | undefined): value is Attempt {
  return !!value && Number.isSafeInteger(value.at) && value.at > 0 && typeof value.message === 'string'
    && ['complete', 'skipped', 'paused', 'error'].includes(value.status);
}

const backupKeyFor = (root: string) => `lode.project-git-backup.v1:${root}`;
const scheduleKeyFor = (root: string) => `lode.project-git-schedule.v1:${root}`;

function scheduledAttempt(schedule?: Schedule) {
  if (validTarget(schedule?.target) && validAttempt(schedule?.last)) {
    const { branch, trackingRef } = schedule.target;
    return { ...schedule.last, branch, trackingRef };
  }
}

export function lastGitSyncIssue(root: string, branch: string, trackingRef: string) {
  try {
    const backup: Backup | null = JSON.parse(localStorage.getItem(backupKeyFor(root)) ?? 'null');
    const schedule: Schedule | undefined = JSON.parse(localStorage.getItem(scheduleKeyFor(root)) ?? 'null');
    const last = [backup?.lastAttempt, scheduledAttempt(schedule)]
      .filter((attempt): attempt is Attempt => validAttempt(attempt) && attempt.branch === branch && attempt.trackingRef === trackingRef)
      .sort((first, second) => second.at - first.at)[0];
    if (last?.status === 'error' || last?.status === 'paused') return last.status;
  } catch { /* Git status is still available without saved sync history. */ }
}

export function projectGitSchedule(root: string, writable: boolean, signal: AbortSignal,
  check: (operation?: AbortSignal) => void, send: NativeGit,
  runProjectSync: (action: GitRequest, changesFiles: boolean) => Promise<unknown>, busy: () => boolean) {
  const key = scheduleKeyFor(root);
  const backupKey = backupKeyFor(root);
  const listeners = new Set<(state: State) => void>();
  let schedule: Schedule | undefined;
  let backup: Backup = {};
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
    } catch { throw new Error(t('Could not save the Git sync schedule on this device.')); }
  }

  function observation(evidence: Evidence, target: Target): Observation {
    return { ...evidence, branch: target.branch, upstream: target.upstream, url: target.url };
  }

  function readBackup(): Backup {
    let saved: Backup = {};
    try { saved = JSON.parse(localStorage.getItem(backupKey) ?? '{}') ?? {}; }
    catch { /* Retain session and scheduled evidence. */ }
    const newer = (first?: Observation, second?: Observation) => {
      if (!validObservation(second)) return first;
      return !first || second.at >= first.at ? second : first;
    };
    const lastPush = schedule && validEvidence(schedule.lastPush) ? observation(schedule.lastPush, schedule.target) : undefined;
    const remoteChecked = schedule && validEvidence(schedule.remoteChecked) ? observation(schedule.remoteChecked, schedule.target) : undefined;
    const lastAttempt = [scheduledAttempt(schedule), backup.lastAttempt, saved.lastAttempt]
      .filter(validAttempt).sort((first, second) => second.at - first.at)[0];
    const lastSuccess = Math.max(...[backup.lastSuccess, saved.lastSuccess, schedule?.lastSuccess,
      lastAttempt?.status === 'complete' ? lastAttempt.at : undefined]
      .filter((at): at is number => typeof at === 'number' && Number.isSafeInteger(at) && at > 0), 0);
    return {
      lastPush: newer(newer(backup.lastPush, saved.lastPush), lastPush),
      remoteChecked: newer(newer(backup.remoteChecked, saved.remoteChecked), remoteChecked),
      lastAttempt,
      lastSuccess: lastSuccess || undefined,
    };
  }

  function persistBackup() {
    try { localStorage.setItem(backupKey, JSON.stringify(backup)); }
    catch { /* Keep evidence for this session. */ }
  }

  function remember(target: unknown, value: unknown, recordAttempt = false) {
    if (!validTarget(target as Target) || !value || typeof value !== 'object') return;
    const result = value as Result;
    const { branch, trackingRef } = target as Target;
    const at = Date.now();
    const attempt: Attempt = { ...result, at, branch, trackingRef };
    const checked = isCommit(result.remoteHead) ? observation({ at, commit: result.remoteHead }, target as Target) : undefined;
    if (!checked && !recordAttempt) return;
    backup = readBackup();
    if (checked) {
      backup.remoteChecked = checked;
      if (result.pushed === true) backup.lastPush = checked;
    }
    if (recordAttempt && validAttempt(attempt)) {
      backup.lastAttempt = attempt;
      if (attempt.status === 'complete') backup.lastSuccess = at;
    }
    persistBackup();
    notify();
  }

  function state(): State { return { schedule, backup, nextRun, running }; }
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
    if (!writable) throw new Error(t('Allow project changes before scheduling Git sync.'));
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
        ? { status: 'skipped', message: t('Another project operation is in progress.') }
        : await runProjectSync({ kind: 'scheduledSync', target: current.target, direction: current.direction },
          current.direction !== 'pushOnly') as Result;
    } catch (failure) {
      result = { status: 'error', message: message(failure) };
    } finally {
      running = false;
      if (schedule !== current || signal.aborted) arm();
    }
    remember(current.target, result);
    if (schedule !== current || signal.aborted) return;
    try {
      if (localStorage.getItem(key) === expected) {
        const at = Date.now();
        const next = { ...current, last: { ...result, at } };
        if (result.status === 'complete') next.lastSuccess = at;
        if (isCommit(result.remoteHead)) {
          next.remoteChecked = { at, commit: result.remoteHead };
          if (result.pushed) next.lastPush = next.remoteChecked;
        }
        save(next);
        backup = readBackup();
        persistBackup();
      } else read();
    } catch (failure) {
      schedule = { ...current, last: { status: 'paused', message: message(failure), at: Date.now() } };
    }
    arm();
  }

  function storageChanged(event: StorageEvent) {
    if (event.key === backupKey) {
      backup = readBackup();
      notify();
      return;
    }
    if (event.key !== key && event.key !== null) return;
    read();
    backup = readBackup();
    arm();
  }

  read();
  backup = readBackup();
  arm();
  window.addEventListener('storage', storageChanged, { signal });
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    listeners.clear();
  }, { once: true });

  return {
    intervals,
    remember,
    watch(listen: (value: State) => void) {
      check();
      listeners.add(listen);
      listen(state());
      return () => { listeners.delete(listen); };
    },
    async enable(direction: Direction, minutes: Interval, operation: AbortSignal) {
      checkWritable(operation);
      if (!Object.hasOwn(directions, direction) || !intervals.includes(minutes)) throw new Error(t('Choose a Git sync direction and interval.'));
      const target = await send({ kind: 'scheduleTarget' }) as Target;
      checkWritable(operation);
      if (!validTarget(target)) throw new Error(t('Could not read the Git sync destination.'));
      if (!await confirm(
        t('Run {direction} Git sync every {minutes} minutes while this project is open? {branch} will use {upstream} at {url}.', {
          direction: direction === 'pullOnly' ? t('pull only') : direction === 'pushOnly' ? t('push only') : t('two-way'),
          minutes, branch: target.branch, upstream: target.upstream, url: target.url,
        }),
        { title: t('Schedule Git sync'), kind: 'info', okLabel: t('Enable schedule') },
      )) return;
      checkWritable(operation);
      if (running) throw new Error(t('Wait for the current Git sync to finish.'));
      const sameTarget = schedule && (Object.keys(target) as (keyof Target)[])
        .every((field) => schedule?.target[field] === target[field]);
      if (sameTarget && schedule?.last?.ahead && schedule.last.behind) {
        const { review } = await send({ kind: 'publishPreview' }) as { review: { local: unknown[]; upstream: unknown[] } };
        checkWritable(operation);
        if (review.local.length && review.upstream.length) throw new Error(t('The branches still diverge. Review them before resuming.'));
      }
      const evidence = sameTarget ? {
        lastSuccess: schedule?.lastSuccess, remoteChecked: schedule?.remoteChecked, lastPush: schedule?.lastPush,
      } : {};
      backup = readBackup();
      persistBackup();
      save({ direction, minutes, target, ...evidence });
      arm();
    },
    disable() {
      check();
      if (running) throw new Error(t('Wait for the current Git sync to finish.'));
      backup = readBackup();
      persistBackup();
      save();
      arm();
    },
    runNow: run,
  };
}

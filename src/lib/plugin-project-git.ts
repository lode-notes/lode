import { t } from './i18n.svelte';
import { invoke } from '@tauri-apps/api/core';
import type { PluginCleanup, PluginPermission } from '@lode/plugin-sdk';
import { confirm } from './confirm-dialog';
import { lastGitSyncIssue, projectGitSchedule } from './project-git-schedule';
import type { DesktopVault } from './vault';
import { message, type Workspace } from './workspace.svelte';

export const projectGitId = 'lode-tools.project-git';

type GitChangeCode = 'A' | 'D' | 'M' | '?' | 'U';
export type GitFileChange = { path: string; staged: GitChangeCode | null; unstaged: GitChangeCode | null };
export type GitBranchBadge = { label: string; detached: boolean };
type GitSync = { state: 'noUpstream' } | { state: 'synced' | 'unsynced'; upstream: string };
export type GitSyncState = GitSync['state'] | 'error' | 'paused' | 'unavailable';
type GitBadges = GitBranchBadge & { changes: GitFileChange[]; sync?: GitSync };

export async function readGitBranches(roots: string[]): Promise<ReadonlyMap<string, GitBranchBadge>> {
  const branches = new Map<string, GitBranchBadge>();
  for (let offset = 0; offset < roots.length; offset += 64) {
    const badges = await invoke<Record<string, GitBranchBadge>>('project_git_badges', { roots: roots.slice(offset, offset + 64), includeChanges: false });
    for (const [root, badge] of Object.entries(badges)) branches.set(root, badge);
  }
  return branches;
}

export function watchGitChanges(root: string, includeSync: boolean,
  publish: (changes: GitFileChange[] | undefined, sync?: GitSyncState) => void) {
  let stopped = false;
  let pending = false;
  let running = false;
  let timer: ReturnType<typeof setTimeout>;
  function schedule(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(read, delay);
  }
  function refresh() {
    pending = true;
    if (!document.hidden && !running) schedule(175);
  }
  async function read() {
    if (document.hidden || stopped) return;
    pending = false;
    running = true;
    try {
      const result = await invoke<Record<string, GitBadges>>('project_git_badges', { roots: [root], includeChanges: true, includeSync });
      const badge = result[root];
      const sync = badge?.sync;
      const issue = sync && 'upstream' in sync ? lastGitSyncIssue(root, badge.label, sync.upstream) : undefined;
      if (!stopped) publish(badge?.changes ?? [], issue ?? sync?.state);
    } catch {
      if (!stopped && includeSync) publish(undefined, 'unavailable');
    } finally {
      running = false;
      if (!stopped && !document.hidden) schedule(pending ? 175 : 15_000);
    }
  }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  refresh();
  return {
    refresh,
    dispose() {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    },
  };
}

export type GitRequest = { kind: string; [field: string]: unknown };
export type NativeGit = (action: GitRequest) => Promise<unknown>;
type GitAccess = { busy: boolean; writable: boolean };

export function projectGitAccess(model: Workspace, vault: DesktopVault, active: () => boolean,
  grants: readonly PluginPermission[], watch: <T>(read: () => T, listen: (value: T) => void) => PluginCleanup,
  prepareDiff: (path: string) => Promise<boolean>, reconcileTabs: () => Promise<void>) {
  const writable = (['vault:write', 'vault:modify', 'attachments:write', 'folders:write'] as const)
    .every((grant) => grants.includes(grant));
  const check = (operation?: AbortSignal) => {
    operation?.throwIfAborted();
    if (!active()) throw new Error(t('The Project Git session has ended.'));
  };

  let scheduler: ReturnType<typeof projectGitSchedule> | undefined;
  const autoCommitReady = () => ![...model.documents.values()].some(({ dirty, saving }) => dirty || saving);

  return {
    watchAccess: (listen: (access: GitAccess) => void) => watch(() => ({ busy: model.busy, writable }), listen),
    watchNoteSaves: !writable || vault.synced ? undefined : (listen: (path: string, raw: string) => void) => {
      const saved = (source: DesktopVault, path: string, raw: string) => {
        if (source === vault && active()) queueMicrotask(() => {
          if (active()) listen(path, raw);
        });
      };
      model.gitNoteSaves.add(saved);
      return () => { model.gitNoteSaves.delete(saved); };
    },
    createSchedule(send: NativeGit, signal: AbortSignal) {
      return scheduler ??= projectGitSchedule(vault.root, writable, signal, check, async (request) => {
        check(signal);
        return send(request);
      }, async (request, changesFiles) => {
        try {
          return await model.runProjectOperation(vault, () => {
            check(signal);
            return send(request);
          }, changesFiles);
        } finally {
          if (changesFiles && model.vault === vault) await reconcileTabs();
        }
      }, () => model.busy);
    },
    async prepareDiff(path: string) {
      check();
      const prepared = await prepareDiff(path);
      return active() && prepared;
    },
    async request(action: GitRequest, send: NativeGit, operation: AbortSignal) {
      check(operation);
      if (action.kind === 'scheduledSync' || action.kind === 'scheduleTarget') throw new Error(t('Use the Project Git schedule controls.'));
      const autoCommit = action.kind === 'autoCommit';
      if (!autoCommit && !['init', 'stage', 'unstage', 'commit', 'resolveConflict', 'commitMerge', 'sync', 'connectUpstream', 'publishPreview', 'publish', 'firstPublishPreview', 'firstPublish', 'mergeReviewed'].includes(action.kind)) return send(action);
      if (!writable) throw new Error(t('Allow project changes before using Git write operations.'));
      if (autoCommit && (model.busy || !autoCommitReady())) return { deferred: true };
      const sync = action.kind === 'sync';
      const resolve = action.kind === 'resolveConflict';
      const changesFiles = sync || resolve || action.kind === 'mergeReviewed';
      if (sync) {
        const target = await send({ kind: 'syncTarget' }) as { upstream: string; url: string };
        check(operation);
        if (!await confirm(
          t('Sync with {upstream} at {url}? Git will fetch the branch and either pull upstream changes or push your local commits.', target),
          { title: t('Sync Git branch'), kind: 'info', okLabel: t('Sync') },
        )) return null;
        check(operation);
        action = { kind: 'sync', target };
      }
      try {
        return await model.runProjectOperation(vault, async () => {
          check(operation);
          if (resolve) {
            const conflict = await send({ kind: 'conflict', path: action.path }) as { path: string; key: string; working: string | null };
            check(operation);
            if (conflict.key !== action.key) throw new Error(t('This conflict changed on disk or in Git. Reopen it to review the current versions.'));
            const resolution = action.resolution as { kind: string; markdown?: string } | undefined;
            if (conflict.working !== null && (resolution?.kind === 'delete' ||
              (resolution?.kind === 'text' && resolution.markdown !== conflict.working))) {
              await model.saveRecovery(vault, conflict.path, [{ kind: 'previous', text: conflict.working }]);
              check(operation);
            }
          }
          const reply = await send(action).catch((error) => {
            if (sync) scheduler?.remember(action.target, { status: 'error', message: message(error) }, true);
            throw error;
          });
          if (reply && typeof reply === 'object') {
            const result = reply as { target?: unknown; message?: string };
            if (sync || action.kind === 'publish' || action.kind === 'firstPublish' || action.kind === 'publishPreview') {
              scheduler?.remember(result.target ?? action.target, result, sync || action.kind === 'publish' || action.kind === 'firstPublish');
            }
            if (sync || action.kind === 'firstPublish') return result.message;
          }
          return reply;
        }, changesFiles);
      } finally {
        if (changesFiles && model.vault === vault) await reconcileTabs();
      }
    },
  };
}

export type ProjectGitAccess = ReturnType<typeof projectGitAccess>;

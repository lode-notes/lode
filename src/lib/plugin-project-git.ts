import type { PluginCleanup, PluginPermission } from '@lode/plugin-sdk';
import { confirm } from './confirm-dialog';
import { projectGitSchedule } from './project-git-schedule';
import type { DesktopVault } from './vault';
import type { Workspace } from './workspace.svelte';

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
    if (!active()) throw new Error('The Project Git session has ended.');
  };

  return {
    watchAccess: (listen: (access: GitAccess) => void) => watch(() => ({ busy: model.busy, writable }), listen),
    createSchedule(send: NativeGit, signal: AbortSignal) {
      return projectGitSchedule(vault.root, writable, signal, check, async (request) => {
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
      if (action.kind === 'scheduledSync' || action.kind === 'scheduleTarget') throw new Error('Use the Project Git schedule controls.');
      if (!['init', 'stage', 'unstage', 'commit', 'resolveConflict', 'commitMerge', 'sync'].includes(action.kind)) return send(action);
      if (!writable) throw new Error('Allow project changes before using Git write operations.');
      const sync = action.kind === 'sync';
      const resolve = action.kind === 'resolveConflict';
      if (sync) {
        const target = await send({ kind: 'syncTarget' }) as { upstream: string; url: string };
        check(operation);
        if (!await confirm(
          `Sync with ${target.upstream} at ${target.url}? Git will fetch the branch and either pull upstream changes or push your local commits.`,
          { title: 'Sync Git branch', kind: 'info', okLabel: 'Sync' },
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
            if (conflict.key !== action.key) throw new Error('This conflict changed on disk or in Git. Reopen it to review the current versions.');
            const resolution = action.resolution as { kind: string; markdown?: string } | undefined;
            if (conflict.working !== null && (resolution?.kind === 'delete' ||
              (resolution?.kind === 'text' && resolution.markdown !== conflict.working))) {
              await model.saveRecovery(vault, conflict.path, [{ kind: 'previous', text: conflict.working }]);
              check(operation);
            }
          }
          return send(action);
        }, sync || resolve);
      } finally {
        if ((sync || resolve) && model.vault === vault) await reconcileTabs();
      }
    },
  };
}

export type ProjectGitAccess = ReturnType<typeof projectGitAccess>;

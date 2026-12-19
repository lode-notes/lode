import type { PluginCleanup, PluginPermission } from '@lode/plugin-sdk';
import { confirm } from './confirm-dialog';
import type { DesktopVault } from './vault';
import type { Workspace } from './workspace.svelte';

export type GitRequest = { kind: string; [field: string]: unknown };
type NativeGit = (action: GitRequest) => Promise<unknown>;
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
    async prepareDiff(path: string) {
      check();
      const prepared = await prepareDiff(path);
      return active() && prepared;
    },
    async request(action: GitRequest, send: NativeGit, operation: AbortSignal) {
      check(operation);
      if (!['init', 'stage', 'unstage', 'commit', 'sync'].includes(action.kind)) return send(action);
      if (!writable) throw new Error('Allow project changes before using Git write operations.');
      const sync = action.kind === 'sync';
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
        return await model.runProjectOperation(vault, () => { check(operation); return send(action); }, sync);
      } finally {
        if (sync && model.vault === vault) await reconcileTabs();
      }
    },
  };
}

export type ProjectGitAccess = ReturnType<typeof projectGitAccess>;

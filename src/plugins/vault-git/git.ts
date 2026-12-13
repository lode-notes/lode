import { invoke } from '@tauri-apps/api/core';

export interface Change {
  path: string;
  index: string;
  worktree: string;
  conflict: boolean;
  submodule: boolean;
}

export interface GitStatus {
  branch: string;
  detached: boolean;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  inProgress: boolean;
  indexKey: string;
  changes: Change[];
}

export interface Commit {
  id: string;
  shortId: string;
  author: string;
  date: string;
  subject: string;
}

export interface CommitFile {
  path: string;
  status: string;
}

export type DiffSource = { kind: 'staged' | 'working' | 'untracked' } | { kind: 'commit'; id: string };
export interface Diff {
  text: string;
  truncated: boolean;
}

export interface SyncTarget {
  branch: string;
  upstream: string;
  remote: string;
  remoteRef: string;
  trackingRef: string;
  url: string;
}

function request<T>(root: string, action: Record<string, unknown>) {
  return invoke<T>('vault_git', { root, action });
}

export const git = {
  status: (root: string) => request<GitStatus | null>(root, { kind: 'status' }),
  init: (root: string) => request<null>(root, { kind: 'init' }),
  history: (root: string, skip: number, anchor?: string, path?: string) => request<Commit[]>(root, { kind: 'history', skip, anchor, path }),
  commitFiles: (root: string, id: string) => request<CommitFile[]>(root, { kind: 'commitFiles', id }),
  diff: (root: string, source: DiffSource, path: string) => request<Diff>(root, { kind: 'diff', source, path }),
  stage: (root: string, path: string, add: boolean) => request<null>(root, { kind: add ? 'stage' : 'unstage', path }),
  commit: (root: string, message: string, indexKey: string) => request<string>(root, { kind: 'commit', message, indexKey }),
  syncTarget: (root: string) => request<SyncTarget>(root, { kind: 'syncTarget' }),
  sync: (root: string, target: SyncTarget) => request<string>(root, { kind: 'sync', target }),
};

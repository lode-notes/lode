import { invoke } from '@tauri-apps/api/core';
import type { PluginCleanup, PluginOsJob, PluginPermission, TrustedPluginContextV15 } from '@lode/plugin-sdk';
import type { InstalledManifest } from '../plugins/community.svelte';
import { mobileApp } from './mobile';

type Registration<T> = (action: string, handler: (input: T) => void | Promise<void>) => PluginCleanup;
export type PluginExternalRequest = { type: 'cli'; owner: string; action: string; args: readonly string[] }
  | { type: 'protocol'; owner: string; action: string; url: URL };
type FolderEntry = { name: string; kind: 'folder' | 'file' };

const windows = !mobileApp && (import.meta.env?.TAURI_ENV_PLATFORM === 'windows' || /Windows/.test(navigator.userAgent));
const idPattern = '[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?';
const globalPath = new RegExp(`^/(${idPattern}(?:\\.${idPattern})+)/(${idPattern})$`);

export function supportsPluginPermissionOnPlatform(permission: PluginPermission) {
  switch (permission) {
    case 'jobs:os': return windows;
    case 'folders:external': return mobileApp;
    case 'cli:hook':
    case 'protocol:global': return !mobileApp;
    default: return true;
  }
}

export function pluginGlobalUrl(value: string): PluginExternalRequest | undefined {
  if (!value.startsWith('lode://plugin-global/') || value.length > 8192) return;
  try {
    const url = new URL(value);
    const match = url.pathname.match(globalPath);
    if (url.host === 'plugin-global' && !url.username && !url.password && match && match[1].length <= 96) {
      return { type: 'protocol', owner: match[1], action: match[2], url };
    }
  } catch { /* Invalid URL. */ }
}

export function pluginPlatform(manifest: InstalledManifest, token: string, grants: readonly PluginPermission[],
  active: () => boolean, dispose: (cleanup: PluginCleanup) => PluginCleanup, report: (error: unknown) => void,
  registerCli: Registration<readonly string[]>, registerProtocol: Registration<URL>,
  runJob: (callback: () => void | Promise<void>) => void | Promise<void>) {
  const allowed = (permission: PluginPermission) => supportsPluginPermissionOnPlatform(permission) && grants.includes(permission);
  const check = () => { if (!active()) throw new Error('This plugin session has ended.'); };
  const send = async <T>(type: string, details?: object) => {
    check();
    const reply = await invoke<T>('community_platform', { token, action: { type, ...details } });
    check();
    return reply;
  };
  const api: Pick<TrustedPluginContextV15, 'secrets' | 'externalFolders' | 'backgroundJobs' | 'cli' | 'protocol'> = {
    secrets: allowed('secrets:device') ? {
      get: (key) => send('secret-get', { key }),
      set: (key, value) => send('secret-set', { key, value }),
      remove: (key) => send('secret-remove', { key }),
    } : undefined,
    externalFolders: allowed('folders:external') ? {
      async request() {
        const choice = await send<{ id: string; name: string } | null>('folder-request');
        if (!choice) return null;
        const { id, name } = choice;
        return {
          name,
          async entries(path = '', offset = 0, limit = 100) {
            return (await send<{ entries: FolderEntry[] }>('folder-entries', { id, path, offset, limit })).entries;
          },
          async read(path) {
            const { data } = await send<{ data: string }>('folder-read', { id, path });
            return Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
          },
          close: () => send('folder-close', { id }),
        };
      },
    } : undefined,
    backgroundJobs: allowed('jobs:os') ? backgroundJobs() : undefined,
    cli: allowed('cli:hook') ? { register: registerCli } : undefined,
    protocol: allowed('protocol:global') ? { register: registerProtocol } : undefined,
  };
  return api;

  function backgroundJobs(): NonNullable<TrustedPluginContextV15['backgroundJobs']> {
    const handlers = new Map<string, (job: PluginOsJob) => void | Promise<void>>();
    const tasks = manifest.backgroundTasks ?? [];
    let polling = false;
    let lastError = '';
    const deliver = async () => {
      if (!active() || polling || !handlers.size) return;
      polling = true;
      try {
        for (const job of await send<PluginOsJob[]>('job-list')) {
          const handler = handlers.get(job.task);
          if (!active() || !handler || job.dueAt > Date.now()) continue;
          const claimed = await send<PluginOsJob | null>('job-take', { id: job.id });
          if (claimed && handlers.get(job.task) === handler) {
            try { await runJob(() => handler(claimed)); } catch (error) { report(error); }
          }
        }
        lastError = '';
      } catch (error) {
        if (active() && lastError !== String(error)) { lastError = String(error); report(error); }
      } finally { polling = false; }
    };
    const interval = setInterval(() => void deliver(), 3000);
    dispose(() => clearInterval(interval));
    return {
      register(task, handler) {
        check();
        if (!tasks.includes(task) || handlers.has(task) || typeof handler !== 'function') throw new Error('Register one callback for a declared background task.');
        handlers.set(task, handler);
        void deliver();
        return dispose(() => { handlers.delete(task); });
      },
      schedule: (task, data, dueAt) => send('job-schedule', { task, data, dueAt }),
      list: () => send('job-list'),
      cancel: (id) => send('job-cancel', { id }),
    };
  }
}

import { invoke } from '@tauri-apps/api/core';
import type { PluginCleanup, PluginSavedMountInfo, PluginSavedMounts } from '@lode/plugin-sdk';
import { pluginBase64 } from './workspace.svelte';

export function savedPluginMounts(token: string, active: () => boolean, dispose: (cleanup: PluginCleanup) => PluginCleanup): PluginSavedMounts {
  const call = async <T>(action: { type: string } & Record<string, unknown>) => {
    if (!active()) throw new Error('Saved mount access is no longer active.');
    const result = await invoke<T>('community_mount', { token, action });
    if (!active()) throw new Error('Saved mount access is no longer active.');
    return result;
  };
  const list = () => call<PluginSavedMountInfo[]>({ type: 'grants' });
  return {
    request(access = 'read', options) {
      if (access !== 'read' && access !== 'read-write') throw new Error('Choose read or read-write mount access.');
      return call({ type: 'request', write: access === 'read-write', outside_project: options?.outsideProject ?? false });
    },
    list,
    async open(id) {
      const mount = (await list()).find((entry) => entry.id === id);
      if (!mount) throw new Error('This saved mount is unavailable.');
      let open = true;
      const check = () => { if (!open) throw new Error('This mount handle is closed.'); };
      return {
        ...mount,
        async list(path = '', offset = 0, limit = 100) {
          check();
          return call({ type: 'entries', id, path, offset, limit });
        },
        async listFiles(offset = 0, limit = 100) {
          check();
          return call({ type: 'files', id, offset, limit });
        },
        async stat(path) {
          check();
          return call({ type: 'stat', id, path });
        },
        async read(path) {
          check();
          const bytes = await call<string>({ type: 'read', id, path });
          check();
          return Uint8Array.from(atob(bytes), (character) => character.charCodeAt(0));
        },
        async write(path, data) {
          check();
          if (mount.access !== 'read-write') throw new Error('This saved mount only has read access.');
          if (data.byteLength > 16 * 1024 * 1024) throw new Error('Mounted writes are limited to 16 MiB.');
          await call({ type: 'write', id, path, data: pluginBase64(data) });
        },
        close: dispose(() => { open = false; }),
      };
    },
  };
}

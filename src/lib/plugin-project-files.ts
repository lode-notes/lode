import type { PluginPermission, PluginProjectFiles } from '@lode/plugin-sdk';
import { attachmentName } from './attachments';
import { isMarkdown, portableFolder } from './paths';
import type { DesktopVault } from './vault';
import type { Workspace } from './workspace.svelte';
import { withPluginSignal } from './plugin-signal';

const fileLimit = 100 * 1024 * 1024;

export function pluginProjectFiles(model: Workspace, vault: DesktopVault, projectSignal: AbortSignal,
  check: (permission: PluginPermission) => void): PluginProjectFiles {
  const stat: PluginProjectFiles['stat'] = async (path) => {
    check('attachments:read');
    const kind = isMarkdown(path) ? 'note' : 'attachment';
    if (kind === 'note') check('vault:read');
    await vault.checkPluginPath(path, kind, 'exists', () => !projectSignal.aborted);
    return vault.fileStamp(path);
  };
  return {
    attachmentPaths: () => {
      check('attachments:read');
      return model.entries.filter(({ kind }) => kind === 'attachment').map(({ path }) => path);
    },
    list: async (folder, signal) => {
      check('attachments:read');
      return withPluginSignal(projectSignal, signal, (live) => vault.listRegularFiles(folder, live));
    },
    stat,
    read: (file, maxBytes, signal) => withPluginSignal(projectSignal, signal, async (live) => {
      if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > fileLimit) throw new Error('Set a file limit up to 100 MiB.');
      if ((await stat(file.path)).stamp !== file.stamp) throw new Error('The source file changed. Scan again before retrying.');
      const bytes = await vault.readAttachmentWithin(file.path, maxBytes, live);
      if (bytes.length !== file.size || (await stat(file.path)).stamp !== file.stamp) {
        throw new Error('The source file changed while reading. Scan again before retrying.');
      }
      live.throwIfAborted();
      return bytes;
    }),
    ensureFolder: async (folder) => {
      check('folders:write');
      const path = portableFolder(folder);
      return path ? model.preparePluginFolder(vault, path, () => !projectSignal.aborted) : '';
    },
    importFile: async (folder, file) => {
      check('attachments:write');
      const name = attachmentName(file.name);
      if (isMarkdown(name)) check('vault:write');
      if (file.size > fileLimit) throw new Error('Choose a file no larger than 100 MiB.');
      return model.importPluginFile(vault, folder, name, file, () => !projectSignal.aborted);
    },
    replace: (file, content, signal) => withPluginSignal(projectSignal, signal, async (live) => {
      check('attachments:write');
      check('attachments:read');
      if (isMarkdown(file.path)) throw new Error('Use the plugin notes API to replace a note.');
      if (content.size > fileLimit) throw new Error('Choose a file no larger than 100 MiB.');
      const active = () => !live.aborted && model.vault === vault;
      const replace = async () => {
        const version = await vault.pluginAttachmentVersion(file.path, active);
        const current = await stat(file.path);
        if (current.stamp !== file.stamp || current.size !== file.size) {
          throw new Error('The source file changed. Reopen it before saving over it.');
        }
        const stage = await vault.stagePluginAttachment(file.path, version, active);
        try {
          const chunkSize = 512 * 1024;
          for (let offset = 0; offset < content.size; offset += chunkSize) {
            live.throwIfAborted();
            await stage.write(new Uint8Array(await content.slice(offset, offset + chunkSize).arrayBuffer()));
          }
          await model.finishPluginAttachment(vault, stage, active);
          return vault.fileStamp(file.path);
        } finally { await stage.cancel(); }
      };
      return navigator.locks ? navigator.locks.request(`lode-vault-change:${vault.root.toLowerCase()}`, { signal: live }, replace) : replace();
    }),
  };
}

import type { CommunityPluginManifestV15, PluginModule } from '@lode/plugin-sdk';
import cleanPasteModule from './clean-paste';

interface BundledPlugin {
  manifest: Pick<CommunityPluginManifestV15, 'apiVersion' | 'id' | 'name' | 'version' | 'permissions' | 'commands' | 'pasteTransform'>;
  load: () => Promise<{ default: PluginModule }>;
}

export const dailyNote = {
  manifest: {
    apiVersion: 15, id: 'lode.daily-note', name: 'Daily Notes', version: '0.1.0',
    permissions: ['vault:read', 'vault:write'],
    commands: [{ id: 'today', title: 'Open today’s note' }],
  },
  load: () => import('./daily-note'),
} satisfies BundledPlugin;

export const cleanPaste = {
  manifest: {
    apiVersion: 15, id: 'lode.clean-paste', name: 'Clean Paste', version: '0.1.0',
    permissions: [], pasteTransform: true,
  },
  paste: cleanPasteModule.paste,
} as const;

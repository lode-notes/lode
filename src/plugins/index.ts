import type { PluginManifest, PluginModule } from '@lode/plugin-sdk';

interface BundledPlugin {
  manifest: Omit<PluginManifest, 'apiVersion'>;
  load: () => Promise<{ default: PluginModule }>;
}

export const dailyNote = {
  manifest: {
    id: 'lode.daily-note', name: 'Daily Notes', version: '0.1.0',
    permissions: ['vault:read', 'vault:write'],
    commands: [{ id: 'today', title: 'Open today’s note' }],
  },
  load: () => import('./daily-note'),
} satisfies BundledPlugin;

export const cleanPaste: BundledPlugin = {
  manifest: {
    id: 'lode.clean-paste', name: 'Clean Paste', version: '0.1.0',
    permissions: [], pasteTransform: true,
  },
  load: () => import('./clean-paste'),
};

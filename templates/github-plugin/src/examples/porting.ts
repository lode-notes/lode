import type { CommunityPluginManifestV7, CommunityPluginModuleV7 } from '../../sdk/index';
import { portApp } from '../../sdk/porting';

export const manifest = {
  id: 'example.porting', name: 'Porting example', author: 'Example', description: 'Inspect a project note.',
  version: '1.0.0', apiVersion: 7, platforms: ['desktop', 'mobile'],
  permissions: ['vault:read', 'editor:extensions'],
  commands: [{ id: 'inspect', title: 'Inspect note' }],
  panels: [{ id: 'inspect', title: 'Note information' }],
  menus: [{ command: 'inspect', surface: 'file-tree' }],
  markdownSyntax: [{ id: 'term', style: 'highlight' }],
} satisfies CommunityPluginManifestV7;

export default {
  commands: {
    async inspect(context) {
      const app = portApp(context);
      const { targetNote } = await context.workspace.getContext();
      if (!targetNote) return context.notice('Choose a Markdown note.');
      await app.workspace.openModal('inspect', targetNote);
    },
  },
  panels: {
    async inspect(context) {
      if (context.action === 'done') return { close: true, blocks: [] };
      if (!context.state) return { blocks: [{ type: 'text', text: 'Choose a note to inspect.' }] };
      const { state: path } = context;
      const metadata = await portApp(context).metadataCache.getFileCache({ path });
      return { state: path, blocks: [
        { type: 'heading', text: path.slice(-150) },
        { type: 'list', items: metadata.headings.slice(0, 20).map((heading) => heading.slice(0, 200)) },
        { type: 'button', action: 'done', label: 'Done' },
      ] };
    },
  },
} satisfies CommunityPluginModuleV7;

import { unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import { remarkDocsLinks } from './scripts/docs-links.mjs';

const site = process.env.LODE_DOCS_SITE || undefined;
const base = (process.env.LODE_DOCS_BASE || '/').replace(/\/+$/, '') + '/';
if (site && (!/^https:$/.test(new URL(site).protocol) || new URL(site).origin !== site.replace(/\/$/, ''))) {
  throw new Error('LODE_DOCS_SITE must be an HTTPS origin without a path. Set LODE_DOCS_BASE separately.');
}
if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base)) {
  throw new Error('LODE_DOCS_BASE must be a path such as /docs/ or /.');
}

const repo = 'https://github.com/lode-notes/lode';

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  markdown: { processor: unified({ remarkPlugins: [[remarkDocsLinks, base]] }) },
  integrations: [
    starlight({
      title: 'Lode Docs',
      description: 'Learn to write, link, search, and manage local Markdown notes in Lode.',
      logo: { src: './public/lode.svg' },
      favicon: '/lode.svg',
      customCss: ['./src/styles/brand.css'],
      editLink: { baseUrl: `${repo}/edit/main/docs/site/` },
      social: [{ icon: 'github', label: 'Lode on GitHub', href: repo }],
      // Local builds and previews without a public origin should not be indexed.
      head: site ? [] : [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' } }],
      sidebar: [
        { label: 'Start here', items: ['start/quick-start', 'start/install', 'start/projects', 'start/obsidian'] },
        { label: 'Write and organize', items: [
          'notes/editing', 'notes/links', 'notes/search', 'notes/templates-and-journal',
          'notes/properties-and-bases', 'notes/attachments', 'notes/file-recovery',
        ] },
        { label: 'Import and share', items: [
          'import-export/web-clipper', 'import-export/paste', 'import-export/pdf-and-ocr',
          'import-export/export', 'import-export/publish',
        ] },
        { label: 'Workflows', collapsed: true, items: [
          'workflows/tasks', 'workflows/visual-workspace', 'workflows/flashcards',
          'workflows/import-inbox', 'workflows/reading-highlights', 'workflows/charts', 'workflows/git',
        ] },
        { label: 'Settings and help', collapsed: true, items: [
          'settings/general', 'settings/appearance-and-layout', 'settings/keyboard-shortcuts', 'settings/plugins', 'settings/build-a-plugin',
          'settings/plugin-compatibility', 'settings/migrate-obsidian-plugin', 'settings/sync',
        ] },
      ],
    }),
  ],
});

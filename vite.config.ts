import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { atRule } from 'postcss';

const require = createRequire(import.meta.url);
const wordLookupModule = 'virtual:word-lookup-english';
const wordLookupFile = fileURLToPath(new URL('./src/plugins/word-lookup/english-wordnet-2025.json.gz', import.meta.url));
const classicScriptQuery = '?classic-script';

export default defineConfig({
  plugins: [svelte(), {
    name: 'classic-script-source',
    load(id) {
      if (!id.endsWith(`.ts${classicScriptQuery}`)) return;
      const file = id.slice(0, -classicScriptQuery.length);
      this.addWatchFile(file);
      const source = stripTypeScriptTypes(readFileSync(file, 'utf8'));
      return `export default ${JSON.stringify(source)};`;
    },
  }, {
    name: 'word-lookup-data',
    resolveId(id) {
      if (id === wordLookupModule) return `\0${id}`;
    },
    load(id) {
      // Serve the compressed data as a lazy app module under Tauri's script policy.
      if (id !== `\0${wordLookupModule}`) return;
      this.addWatchFile(wordLookupFile);
      return `export default "${readFileSync(wordLookupFile).toString('base64')}";`;
    },
  }, {
    name: 'on-demand-engines',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.fileName.includes('pdf.worker') || file.fileName === 'mermaid.min.js' || (file.type === 'chunk' &&
          Object.keys(file.modules).some((id) => /\/(?:pdfjs-dist|mermaid|@mermaid-js|elkjs)\//.test(id)))) {
          this.error(`An on-demand engine was bundled in ${file.fileName}.`);
        }
      }
      this.emitFile({ type: 'asset', fileName: 'licenses/pdfjs.txt', source: readFileSync(require.resolve('pdfjs-dist/LICENSE')) });
      this.emitFile({ type: 'asset', fileName: 'licenses/sheetjs.txt', source: readFileSync(new URL('./LICENSE', pathToFileURL(require.resolve('xlsx')))) });
      const docxEntry = require.resolve('docx-preview');
      const docxRequire = createRequire(docxEntry);
      const zipRequire = createRequire(docxRequire.resolve('jszip'));
      for (const [name, path] of [
        ['docx-preview', new URL('../LICENSE', pathToFileURL(docxEntry))],
        ['jszip', docxRequire.resolve('jszip/LICENSE.markdown')],
        ['pako', zipRequire.resolve('pako/LICENSE')],
      ]) this.emitFile({ type: 'asset', fileName: `licenses/${name}.txt`, source: readFileSync(path) });
      this.emitFile({ type: 'asset', fileName: 'licenses/mermaid.txt', source: readFileSync(new URL('./docs/licenses/mermaid.txt', import.meta.url)) });
      this.emitFile({ type: 'asset', fileName: 'licenses/temml.txt', source: readFileSync(require.resolve('temml/LICENSE')) });
      this.emitFile({ type: 'asset', fileName: 'licenses/noto-sans-math.txt', source: readFileSync(require.resolve('@fontsource/noto-sans-math/LICENSE')) });
      this.emitFile({ type: 'asset', fileName: 'licenses/xterm.txt', source: readFileSync(require.resolve('@xterm/xterm/LICENSE')) });
      this.emitFile({ type: 'asset', fileName: 'licenses/xterm-addon-fit.txt', source: readFileSync(require.resolve('@xterm/addon-fit/LICENSE')) });
      this.emitFile({ type: 'asset', fileName: 'licenses/lode-terminal.txt', source: readFileSync(new URL('./src/plugins/terminal/LICENSE', import.meta.url)) });
      this.emitFile({ type: 'asset', fileName: 'licenses/english-wordnet.txt', source: readFileSync(new URL('./src/plugins/word-lookup/LICENSE.txt', import.meta.url)) });
      this.emitFile({ type: 'asset', fileName: 'licenses/unicode-emoji.txt', source: readFileSync(new URL('./docs/licenses/unicode-emoji.txt', import.meta.url)) });
    },
  }],
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_ENV_PLATFORM'],
  optimizeDeps: { include: ['@lezer/markdown', 'docx-preview', 'xlsx/dist/xlsx.mini.min.js'] },
  css: { postcss: { plugins: [{
    postcssPlugin: 'lode-base-layer',
    OnceExit(root) {
      // Preserve top-level imports and namespaces; all ordinary app and Svelte CSS is themeable.
      const layer = atRule({ name: 'layer', params: 'lode-app' });
      for (const node of [...root.nodes]) {
        if (node.type === 'atrule' && /^(charset|import|namespace)$/i.test(node.name)) continue;
        layer.append(node);
      }
      if (layer.nodes?.length) root.append(layer);
    },
  }] } },
  server: {
    host: process.env.TAURI_DEV_HOST || '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/.local/**'] },
  },
  build: {
    // Markdown uses regular expression lookbehind, which WebKit added in Safari 16.4.
    target: ['chrome105', 'safari16.4'],
    assetsInlineLimit: (path) => path.endsWith('/Temml.woff2') || undefined,
    rollupOptions: { output: { manualChunks: (id) => id.includes('/temml/dist/temml.mjs') ? 'math-engine' : undefined } },
  },
});

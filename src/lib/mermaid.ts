import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import DOMPurify from 'dompurify';
import { t } from './i18n.svelte';
import { isMap, parseDocument } from 'yaml';
import { diagramExportControls } from './mermaid-export';

type Engine = {
  initialize: (config: Record<string, unknown>) => void;
  render: (id: string, source: string, container: HTMLElement) => Promise<{ svg: string }>;
};

let ready: Engine | undefined;
let checking: Promise<Engine | undefined> | undefined;
let installing: Promise<Engine | undefined> | undefined;
let missing = false;

async function loadEngine(download: boolean) {
  if (!await invoke<boolean>('prepare_mermaid_engine', { download })) {
    missing = true;
    return;
  }
  const script = document.createElement('script');
  script.src = convertFileSrc('mermaid.min.js', 'mermaid-engine');
  try {
    await new Promise<void>((resolve, reject) => {
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(t('Lode could not load the Mermaid renderer. Try again.')));
      document.head.append(script);
    });
    const engine = (globalThis as typeof globalThis & { mermaid?: Engine }).mermaid;
    if (!engine?.render) throw new Error(t('The Mermaid renderer did not start.'));
    engine.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
      htmlLabels: false, maxTextSize: 25_000, maxEdges: 400, theme: 'default' });
    missing = false;
    return ready = engine;
  } finally {
    script.remove();
  }
}

function getEngine(download = false): Promise<Engine | undefined> {
  if (!isTauri() || ready) return Promise.resolve(ready);
  if (installing) return installing;
  if (download) {
    return installing = (checking ?? Promise.resolve()).catch(() => undefined)
      .then((engine) => engine ?? loadEngine(true)).finally(() => { installing = undefined; });
  }
  if (missing) return Promise.resolve(undefined);
  return checking ??= loadEngine(false).finally(() => { checking = undefined; });
}

const layouts = new Set(['dagre', 'elk', 'elk.stress', 'elk.force', 'elk.mrtree', 'elk.sporeOverlap',
  'elk.box', 'elk.rectpacking', 'layered', 'grid', 'swimlane', 'cose-bilkent']);

// Only forward title and known layout names. Note text cannot override security, enable
// HTML labels, inject theme CSS, or choose a script to load.
export function prepareMermaidSource(raw: string) {
  if (raw.length > 25_000) throw new Error(t('This diagram is too long to render.'));
  let source = raw.replace(/\r\n?/g, '\n').trim();
  const header = /^---[ \t]*\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(source);
  let layout: unknown;
  let title: unknown;
  if (source.startsWith('---')) {
    if (header?.index !== 0) throw new Error(t('The Mermaid frontmatter is not closed.'));
    const doc = parseDocument(header[1], { logLevel: 'silent' });
    if (doc.errors.length) throw new Error(t('The Mermaid frontmatter is invalid.'));
    const config = doc.get('config', true);
    const flowchart = isMap(config) ? config.get('flowchart', true) : undefined;
    layout = isMap(config) ? config.get('layout') : undefined;
    if (!layout && isMap(flowchart) && flowchart.get('defaultRenderer') === 'elk') layout = 'elk';
    title = doc.get('title');
    source = source.slice(header[0].length);
  }
  source = source.replace(/%%\{[\s\S]*?\}%%/g, (directive) => {
    if (!layout && /^%%\{\s*(?:init|initialize)\s*:/i.test(directive)) {
      layout = /["']?layout["']?\s*:\s*["']([\w.-]+)["']/.exec(directive)?.[1];
      if (!layout && /["']?defaultRenderer["']?\s*:\s*["']elk["']/.test(directive)) layout = 'elk';
    }
    return '';
  }).trim();
  if (!source || source.startsWith('---') || source.includes('%%{')) throw new Error(t('The Mermaid diagram is empty or has invalid configuration.'));
  const config = [typeof title === 'string' && `title: ${JSON.stringify(title)}`,
    typeof layout === 'string' && layouts.has(layout) && `config:\n  layout: ${layout}`].filter(Boolean).join('\n');
  return config ? `---\n${config}\n---\n${source}` : source;
}

let nextId = 0;
async function renderSvg(engine: Engine, source: string) {
  const markup = prepareMermaidSource(source);
  const stage = document.createElement('div');
  stage.className = 'mermaid-stage';
  stage.setAttribute('aria-hidden', 'true');
  stage.inert = true;
  document.body.append(stage);
  try {
    const { svg } = await engine.render(`lode-mermaid-${++nextId}`, markup, stage);
    // An SVG image isolates diagram styles and does not run scripts or load external resources.
    const clean = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['a', 'image'] });
    if (!clean.startsWith('<svg')) throw new Error(t('Mermaid did not produce a diagram.'));
    return clean;
  } finally {
    stage.remove();
  }
}

const blocks = new WeakMap<HTMLElement, { retry?: () => void }>();

export function hydrateMermaid(root: HTMLElement, onLoaded?: () => void) {
  for (const block of root.querySelectorAll<HTMLElement>('.mermaid-block')) {
    if (blocks.has(block)) continue;
    const source = block.querySelector('code')?.textContent;
    if (source === undefined || source === null) continue;
    const state: { retry?: () => void } = {};
    blocks.set(block, state);
    const controls = document.createElement('div');
    controls.className = 'mermaid-controls';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = t('Download Mermaid');
    button.hidden = true;
    controls.append(button, status);
    block.prepend(controls);

    function setup(message: string) {
      status.textContent = message;
      button.hidden = !isTauri();
      state.retry = () => { void show(); };
      onLoaded?.();
    }

    async function show(download = false) {
      state.retry = undefined;
      button.hidden = true;
      status.textContent = download ? t('Downloading Mermaid…') : t('Loading Mermaid…');
      onLoaded?.();
      let engine: Engine | undefined;
      try { engine = await getEngine(download); }
      catch (error) {
        setup((error instanceof Error ? error.message : String(error)).slice(0, 300));
        return;
      }
      if (download && engine) {
        for (const waiting of document.querySelectorAll<HTMLElement>('.mermaid-block')) blocks.get(waiting)?.retry?.();
      }
      if (!block.isConnected) return;
      if (!engine) {
        setup(isTauri() ? t('One-time download (5.8 MB). Works offline afterward.') : t('Open Lode desktop to load Mermaid.'));
        return;
      }
      try {
        const svg = await renderSvg(engine, source!);
        if (!block.isConnected) return;
        const image = diagramImage(svg);
        const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        const release = () => { URL.revokeObjectURL(url); onLoaded?.(); };
        image.addEventListener('load', release, { once: true });
        image.addEventListener('error', release, { once: true });
        image.src = url;
        status.textContent = '';
        block.replaceChildren(image, diagramExportControls(svg, status));
      } catch (error) {
        status.textContent = t('Could not render Mermaid: {reason}', { reason: (error instanceof Error ? error.message : String(error)).slice(0, 220) });
        onLoaded?.();
      }
    }
    button.addEventListener('click', () => { void show(true); });
    void show();
  }
}

function diagramImage(svg: string) {
  const image = document.createElement('img');
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
  image.alt = parsed.querySelector('title')?.textContent || t('Mermaid diagram');
  return image;
}

export async function exportMermaid(root: HTMLElement) {
  const diagrams = root.querySelectorAll<HTMLElement>('.mermaid-block');
  if (!diagrams.length) return;
  const engine = await getEngine().catch(() => undefined);
  if (!engine) return;
  for (const diagram of diagrams) {
    const source = diagram.querySelector('code')?.textContent;
    if (!source) continue;
    try {
      const svg = await renderSvg(engine, source);
      const image = diagramImage(svg);
      image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      diagram.replaceChildren(image);
    } catch { /* Keep the source if the diagram cannot be rendered. */ }
  }
}

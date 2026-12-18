import { open, save } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import { isScalar, isSeq, parseDocument } from 'yaml';
import { frontmatter } from './frontmatter';
import { mobileApp, saveMobileExport } from './mobile';
import { headingId, renderMarkdown, renderMarkdownSlides } from './markdown';
import { MarkdownEmbeds } from './markdown-embeds';
import type { MarkdownEmbedLocation, ReadMarkdownNote } from './markdown-embeds';
import { markdownSerializers, markdownSyntax, withMarkdownSerializers, withMarkdownSyntax } from './plugin-markdown';
import type { MarkdownSerializer, MarkdownSyntaxRule } from './plugin-markdown';
import type { TrustedMarkdownHooks } from './plugin-render';
import { attachmentImage } from './markdown-attachments';
import { markdownEditor } from './markdown-syntax';
import { textAttributeAppearance, textAttributeSuffixAt } from './markdown-text-attributes';
import { exportMermaid } from './mermaid';
import temmlStylesheet from 'temml/dist/Temml-Local.css?inline';
import { externalUrl, isMarkdown, isReservedFileName, linkFragment } from './paths';
import type { LinkResolver } from './paths';
import type { DesktopVault } from './vault';
import type { OrderedListMarker } from './ordered-list-style';
import { normalizeLineEndings } from './text-cleanup';
import stylesheet from './document-export.css?raw';

export const exportStylesheet = stylesheet;

export interface ExportSource {
  title: string;
  path: string;
  markdown: string;
  vault: DesktopVault | null;
  resolver: LinkResolver;
  readNote?: ReadMarkdownNote;
  listPattern?: readonly OrderedListMarker[];
  pluginSyntax?: readonly MarkdownSyntaxRule[];
  pluginSerializers?: readonly MarkdownSerializer[];
  trustedMarkdown?: TrustedMarkdownHooks;
}

export type ExportLayout = 'note' | 'slides';

export interface PandocFormat {
  writer: string;
  label: string;
  extension: string;
  templateExtension?: string;
  tableOfContents?: boolean;
}

export interface PandocInfo {
  version: string;
  formats: PandocFormat[];
}

interface PandocMetadata {
  title?: string;
  subtitle?: string;
  author?: string[];
  date?: string;
}

interface ExportChapter {
  id: string;
  anchors?: Map<string, string>;
}

interface ExportCollection {
  chapters: Map<string, ExportChapter>;
  links: { link: HTMLAnchorElement; chapter: ExportChapter; fragment: string }[];
}

function encodeImage(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function exportFileName(title: string) {
  const name = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 160) || 'Note';
  return isReservedFileName(name) ? '_' + name : name;
}

export function pickPdfFolder() {
  return open({ title: 'Choose a folder for exported PDFs', directory: true });
}

async function prepareExportContent(source: ExportSource, layout: ExportLayout, standalone: boolean, addTitle = true, collection?: ExportCollection) {
  const content = document.createElement(collection ? 'section' : 'main');
  content.className = layout === 'slides' ? 'export-content slides' : 'export-content';
  const syntax = source.pluginSyntax ?? markdownSyntax();
  const serializers = source.pluginSerializers ?? markdownSerializers();
  withMarkdownSyntax(syntax, () => withMarkdownSerializers(serializers, () => {
    if (layout === 'slides') {
      for (const markup of renderMarkdownSlides(source.markdown, source.listPattern)) {
        const slide = document.createElement('section');
        slide.className = 'export-slide';
        slide.innerHTML = markup;
        content.append(slide);
      }
    } else {
      content.innerHTML = renderMarkdown(source.markdown, { listPattern: source.listPattern });
    }
  }));
  const embeds: { root: HTMLElement; location: MarkdownEmbedLocation }[] = [];
  await new MarkdownEmbeds(source.path, source.resolver, source.readNote ?? source.vault?.readNote.bind(source.vault),
    undefined, undefined, syntax, serializers, source.listPattern).expand(content, (root, _, location) => { embeds.push({ root, location }); });
  for (const span of content.querySelectorAll('[data-lode-text-style]')) span.removeAttribute('data-lode-text-style');
  const first = layout === 'slides' ? content.firstElementChild! : content;
  if (addTitle && !first.firstElementChild?.matches(layout === 'slides' ? 'h1, h2' : 'h1')) {
    const title = document.createElement('h1');
    title.textContent = source.title;
    first.prepend(title);
  }

  const anchors = new Map<HTMLElement, Map<string, string>>();
  const chapter = collection?.chapters.get(source.path);
  const prefix = chapter ? `${chapter.id}-` : '';
  if (chapter) {
    const originalIds = new Map<string, string>();
    for (const element of content.querySelectorAll<HTMLElement>('[id]')) {
      originalIds.set(element.id, `${prefix}${element.id}`);
      element.id = originalIds.get(element.id)!;
    }
    for (const link of content.querySelectorAll<HTMLAnchorElement>('a[href^="#"]:not([data-target])')) {
      const id = originalIds.get(link.hash.slice(1));
      if (id) link.setAttribute('href', `#${id}`);
    }
  }
  const ids = new Set([...content.querySelectorAll('[id]')].map((element) => element.id));
  for (const anchor of content.querySelectorAll<HTMLElement>('[data-heading], [data-block]')) {
    const scope = anchor.closest<HTMLElement>('[data-embed-path]') ?? content;
    const slug = anchor.dataset.block ? `^${anchor.dataset.block}` : anchor.dataset.heading || 'heading';
    let id = `${prefix}export-${slug}`;
    for (let suffix = 2; ids.has(id); suffix++) id = `${prefix}export-${slug}-${suffix}`;
    ids.add(id);
    if (!anchors.has(scope)) anchors.set(scope, new Map());
    const scopeAnchors = anchors.get(scope)!;
    if (!scopeAnchors.has(slug)) scopeAnchors.set(slug, id);
    anchor.id = id;
    anchor.removeAttribute('data-heading');
    anchor.removeAttribute('data-block');
  }
  if (chapter) chapter.anchors = anchors.get(content);
  for (const link of content.querySelectorAll<HTMLAnchorElement>('a[data-target]')) {
    const target = link.dataset.target ?? '';
    if (!externalUrl(target)) {
      const scope = link.closest<HTMLElement>('[data-embed-path]') ?? content;
      const origin = scope.dataset.embedPath ?? source.path;
      const destination = source.resolver.resolve(origin, { target, wiki: link.dataset.kind === 'wiki' });
      const fragment = linkFragment(target);
      const scopeAnchors = anchors.get(scope);
      const anchor = destination === origin ? scopeAnchors?.get(fragment) ?? scopeAnchors?.get(headingId(fragment)) : undefined;
      const otherChapter = destination ? collection?.chapters.get(destination) : undefined;
      if (anchor) link.setAttribute('href', `#${encodeURIComponent(anchor)}`);
      else if (collection && otherChapter) collection.links.push({ link, chapter: otherChapter, fragment });
      else if (link.classList.contains('note-embed-title')) {
        const title = document.createElement('span');
        title.className = link.className;
        title.replaceChildren(...link.childNodes);
        link.replaceWith(title);
        continue;
      } else { link.replaceWith(...link.childNodes); continue; }
    }
    link.removeAttribute('data-target');
    link.removeAttribute('data-kind');
  }

  const images = new Map<string, Promise<string | undefined>>();
  const urls: string[] = [];
  const load = async (path: string) => {
    const blob = await source.vault?.readImage(path);
    if (!blob) return;
    if (standalone) return encodeImage(blob);
    const url = URL.createObjectURL(blob);
    urls.push(url);
    return url;
  };
  await Promise.all([...content.querySelectorAll<HTMLElement>('[data-kind="image"], [data-kind="wiki-embed"]:not(.note-embed)')].map(async (placeholder) => {
    const origin = placeholder.closest<HTMLElement>('[data-embed-path]')?.dataset.embedPath ?? source.path;
    const path = source.resolver.resolve(origin, { target: placeholder.dataset.target ?? '', wiki: placeholder.dataset.kind === 'wiki-embed' });
    if (path && !isMarkdown(path) && !images.has(path)) images.set(path, load(path).catch(() => undefined));
    const url = path ? await images.get(path) : undefined;
    if (!path || !url) { placeholder.replaceWith(placeholder.textContent ?? ''); return; }
    placeholder.replaceWith(attachmentImage(placeholder, path, url));
  }));

  await exportMermaid(content);
  const trusted = new AbortController();
  source.trustedMarkdown?.legacy?.('export', content, source.path, trusted.signal);
  source.trustedMarkdown?.scoped?.(content, { surface: 'export', path: source.path, hostPath: source.path,
    scope: 'note', depth: 0, fragment: '', signal: trusted.signal });
  const children: AbortController[] = [];
  for (const { root, location } of embeds) {
    if (!source.trustedMarkdown?.scoped || !content.contains(root)) continue;
    const child = new AbortController();
    children.push(child);
    source.trustedMarkdown.scoped(root, { ...location, surface: 'export', hostPath: source.path, scope: 'embed', signal: child.signal });
  }
  const detach = () => {
    for (const child of children.reverse()) child.abort();
    trusted.abort();
  };
  return { content, detach, dispose: () => urls.forEach((url) => URL.revokeObjectURL(url)) };
}

export async function prepareExport(source: ExportSource, layout: ExportLayout, standalone: boolean) {
  const { content, detach, dispose } = await prepareExportContent(source, layout, standalone);
  try { return { markup: content.outerHTML, dispose }; }
  finally { detach(); }
}

export async function preparePrintExport(sources: readonly ExportSource[], layout: ExportLayout, standalone: boolean) {
  if (sources.length === 1) return prepareExport(sources[0], layout, standalone);
  const collection: ExportCollection = {
    chapters: new Map(sources.map(({ path }, index) => [path, { id: `export-chapter-${index + 1}` }])), links: [],
  };
  const documentContent = document.createElement('main');
  documentContent.className = 'export-content';
  const prepared: Awaited<ReturnType<typeof prepareExportContent>>[] = [];
  const dispose = () => prepared.forEach((chapter) => chapter.dispose());
  try {
    for (const source of sources) {
      const chapter = await prepareExportContent(source, 'note', standalone, true, collection);
      prepared.push(chapter);
      chapter.content.className = 'export-chapter';
      chapter.content.id = collection.chapters.get(source.path)!.id;
      documentContent.append(chapter.content);
    }
    for (const { link, chapter, fragment } of collection.links) {
      const id = fragment ? chapter.anchors?.get(fragment) ?? chapter.anchors?.get(headingId(fragment)) : chapter.id;
      if (id) link.setAttribute('href', `#${encodeURIComponent(id)}`);
      else link.replaceWith(...link.childNodes);
    }
    return { markup: documentContent.outerHTML, dispose };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    prepared.forEach((chapter) => chapter.detach());
  }
}

export function printDocumentTitle(source: ExportSource) {
  const header = frontmatter(source.markdown);
  if (header) {
    const properties = parseDocument(header.text, { logLevel: 'silent' });
    const title = properties.errors.length ? undefined : properties.get('title');
    if (typeof title === 'string' && title.trim()) return title.trim();
  }
  return source.title;
}

// Pandoc's HTML reader turns EPUB note markup into native footnotes.
function preparePandocFootnotes(content: HTMLElement) {
  const sections = [...content.querySelectorAll('section.footnotes')].reverse();
  for (const section of sections) {
    const notes = [...section.querySelectorAll(':scope > ol > li[id^="lode-fn-"]')];
    if (!notes.length) continue;
    section.replaceWith(...notes.map((note) => {
      const aside = document.createElement('aside');
      aside.id = note.id;
      aside.setAttribute('epub:type', 'footnote');
      note.querySelector(':scope > .footnote-backlinks')?.remove();
      aside.replaceChildren(...note.childNodes);
      return aside;
    }));
  }
  for (const link of content.querySelectorAll('a.footnote-ref[id^="lode-fn-"]')) {
    link.setAttribute('epub:type', 'noteref');
    const sup = link.parentElement;
    if (sup?.matches('sup') && sup.childNodes.length === 1) sup.replaceWith(link);
  }
}

export async function preparePandocHtml(source: ExportSource, writer: string, hasTitle = false) {
  const slides = writer === 'pptx';
  const { content, detach } = await prepareExportContent(source, slides ? 'slides' : 'note', true, slides || !hasTitle);
  try {
    for (const embed of content.querySelectorAll('.note-embed > .note-embed-content[data-embed-path]')) {
      embed.parentElement?.replaceWith(...embed.childNodes);
    }
    // Hand Pandoc exactly one level-one heading per Lode slide so only Lode slide breaks start slides.
    if (slides) {
      for (const slide of [...content.children]) {
        const first = slide.firstElementChild;
        const heading = document.createElement('h1');
        if (first?.matches('h1, h2, h3, h4, h5, h6')) {
          heading.id = first.id;
          heading.replaceChildren(...first.childNodes);
          first.remove();
        }
        for (const element of slide.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
          const paragraph = document.createElement('p');
          if (element.id) paragraph.id = element.id;
          const strong = document.createElement('strong');
          strong.replaceChildren(...element.childNodes);
          paragraph.append(strong);
          element.replaceWith(paragraph);
        }
        for (const rule of slide.querySelectorAll('hr')) rule.remove();
        slide.replaceWith(heading, ...slide.childNodes);
      }
    } else {
      preparePandocFootnotes(content);
    }
    const title = document.createElement('title');
    title.textContent = source.title;
    return `<!doctype html><html><head><meta charset="utf-8">${writer === 'epub3' && !hasTitle ? title.outerHTML : ''}</head><body>${content.innerHTML}</body></html>`;
  } finally {
    detach();
  }
}

function pandocMarkdown(markdown: string) {
  const source = normalizeLineEndings(markdown);
  const edits: { from: number; to: number; insert: string }[] = [];
  markdownEditor.language.parser.parse(source).iterate({ enter(ref) {
    if (ref.name !== 'TextAttributes') return;
    const node = ref.node;
    const suffix = node.getChild('TextAttributeSuffix');
    if (!suffix) return;
    const attributes = textAttributeSuffixAt(source, suffix.from)?.attributes;
    if (!attributes) return;

    const spec: string[] = [];
    if (attributes.smallCaps) spec.push('.smallcaps');
    if (attributes.underline) spec.push('.underline');
    const css = [textAttributeAppearance(attributes).style];
    if (attributes.bold) css.push('font-weight: bold');
    if (attributes.italic) css.push('font-style: italic');
    if (attributes.script) {
      css.push(`vertical-align: ${attributes.script === 'sup' ? 'super' : 'sub'}`);
      if (attributes.fontSize === undefined) css.push('font-size: smaller');
    }
    const style = css.filter(Boolean).join('; ');
    if (style) spec.push(`style="${style}"`);
    const pandocAttributes = `{${spec.join(' ')}}`;

    const link = node.getChild('Link');
    if (link) {
      // Put the span inside the link label so Pandoc styles its text, not the link element.
      const [open, close] = link.getChildren('LinkMark');
      if (!open || !close) return;
      edits.push({ from: open.to, to: open.to, insert: '[' });
      edits.push({ from: close.from, to: close.from, insert: `]${pandocAttributes}` });
    }
    edits.push({ from: suffix.from, to: suffix.to, insert: link ? '' : pandocAttributes });
  } });
  if (!edits.length) return markdown;
  edits.sort((left, right) => left.from - right.from);
  const chunks: string[] = [];
  let from = 0;
  for (const edit of edits) {
    chunks.push(source.slice(from, edit.from), edit.insert);
    from = edit.to;
  }
  chunks.push(source.slice(from));
  return chunks.join('');
}

export async function preparePandocSource(note: ExportSource, writer: string, citations: boolean) {
  const header = frontmatter(note.markdown);
  const metadata: PandocMetadata = {};
  if (header) {
    const properties = parseDocument(header.text, { logLevel: 'silent' });
    if (!properties.errors.length) {
      for (const key of ['title', 'subtitle', 'date'] as const) {
        const value = properties.get(key);
        if (typeof value === 'string' && value.trim()) metadata[key] = value.trim();
      }
      const author = properties.get('author', true);
      const authors = (isSeq(author) ? author.items : [author]).flatMap((item) =>
        isScalar(item) && typeof item.value === 'string' && item.value.trim() ? [item.value.trim()] : []);
      if (authors.length) metadata.author = authors;
    }
  }
  const source = citations ? pandocMarkdown(note.markdown.slice(header?.end ?? 0)) : await preparePandocHtml(note, writer, !!metadata.title);
  return { source, metadata };
}

export async function standaloneHtml(source: ExportSource, layout: ExportLayout) {
  const { markup } = await prepareExport(source, layout, true);
  return exportHtmlDocument(markup, source.title);
}

function exportHtmlDocument(markup: string, name: string) {
  const title = document.createElement('title');
  title.textContent = name;
  const mathStylesheet = markup.includes('<math') ? temmlStylesheet : '';
  return `<!doctype html>
<html lang="${navigator.language.replace(/[^\w-]/g, '') || 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
${title.outerHTML}<style>${stylesheet}\n${mathStylesheet}</style></head><body class="standalone-export">${markup}</body></html>`;
}

export async function saveStandaloneHtml(source: ExportSource, layout: ExportLayout, desktop: boolean) {
  const name = `${exportFileName(source.title)}.html`;
  const destination = desktop && !mobileApp ? await save({ title: 'Export HTML', defaultPath: name, filters: [{ name: 'HTML', extensions: ['html'] }] }) : null;
  if (desktop && !mobileApp && !destination) return false;
  const html = await standaloneHtml(source, layout);
  if (mobileApp) return saveMobileExport({ type: 'text', name, text: html });
  if (destination) await writeTextFile(destination, html);
  else {
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return true;
}

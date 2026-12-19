import { frontmatter, frontmatterMetadata, noteProperties } from '../../lib/frontmatter';
import { headingId, renderMarkdown } from '../../lib/markdown';
import { parseTextAttributes, textAttributeAppearance } from '../../lib/markdown-text-attributes';
import { attachmentImage } from '../../lib/markdown-attachments';
import { MarkdownEmbeds } from '../../lib/markdown-embeds';
import { escape } from '../../lib/markdown-obsidian';
import { externalUrl, fileName, isMarkdown, linkFragment, noteTitle, parentPath } from '../../lib/paths';
import type { LinkResolver } from '../../lib/paths';
import stylesheet from './site.css?raw';
import searchScript from './search.ts?classic-script';
import type { SearchIndexEntry } from './search';

export interface PublishSource {
  title: string;
  paths: readonly string[];
  resolver: LinkResolver;
  includeImages: boolean;
  readNote: (path: string) => Promise<string>;
  signal: AbortSignal;
}

interface Page {
  title: string;
  url: string;
  markdown: string;
  content: HTMLElement;
  anchors: Map<string, string>;
  aliases: string[];
  backlinks: Set<string>;
}

const imageExtension = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;

async function route(path: string) {
  const slug = fileName(path).replace(/\.[^.]+$/, '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .slice(0, 48).replace(/^-+|-+$/g, '') || 'file';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path));
  const key = Array.from(new Uint8Array(digest, 0, 10), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${slug}-${key}`;
}

function indexAnchors(content: HTMLElement) {
  const anchors = new Map<string, string>();
  const ids = new Set<string>();
  const headings: { depth: number; slug: string }[] = [];
  for (const element of content.querySelectorAll<HTMLElement>('[data-heading], [data-block]')) {
    const { block, heading } = element.dataset;
    const slug = block ? `^${block}` : heading || 'heading';
    const base = `section-${slug}`;
    let id = base;
    for (let suffix = 2; ids.has(id); suffix++) id = `${base}-${suffix}`;
    ids.add(id);
    element.id = id;
    if (!anchors.has(slug)) anchors.set(slug, element.id);
    if (block) continue;
    const depth = Number(element.dataset.level);
    while (headings.length && headings.at(-1)!.depth >= depth) headings.pop();
    headings.push({ depth, slug });
    for (let start = 0; start < headings.length - 1; start++) {
      const key = headings.slice(start).map((item) => item.slug).join('#');
      if (!anchors.has(key)) anchors.set(key, element.id);
    }
  }
  return anchors;
}

function documentHtml(title: string, heading: string, body: string, home: boolean) {
  const prefix = home ? './' : '../';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<title>${escape(home ? title : `${heading} · ${title}`)}</title>
<link rel="stylesheet" href="${prefix}site.css">
${home ? '<script defer src="./search-index.js"></script><script defer src="./search.js"></script>' : ''}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header"><div><a class="site-name" href="${prefix}index.html">${escape(title)}</a>${home ? '' : '<nav aria-label="Site"><a href="../index.html#search">Search &amp; notes</a></nav>'}</div></header>
<main id="main" tabindex="-1">${body}</main>
</body>
</html>`;
}

function plainText(content: HTMLElement) {
  return (content.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export async function buildSite({ title, paths, resolver, includeImages, readNote, signal }: PublishSource) {
  const pages = new Map<string, Page>();
  const excluded: string[] = [];
  const files = new Map<string, string>();
  const images = new Map<string, string>();
  const textStyles = new Map<string, string>();
  for (const path of [...new Set(paths)].sort((a, b) => a.localeCompare(b))) {
    signal.throwIfAborted();
    const markdown = (await readNote(path)).replace(/^\uFEFF/, '');
    const { fields, error } = noteProperties(markdown);
    if (error) throw new Error(`“${path}” has invalid frontmatter. Fix it before exporting this note.`);
    if (fields.some(({ name, data }) => name === 'publish' && data === false)) {
      excluded.push(path);
      continue;
    }
    const content = document.createElement('article');
    content.innerHTML = renderMarkdown(markdown);
    // Published pages load styles from site.css under their existing content security policy.
    for (const span of content.querySelectorAll('span[data-lode-text-style]')) {
      const attributes = parseTextAttributes(span.getAttribute('data-lode-text-style') ?? '');
      span.removeAttribute('data-lode-text-style');
      span.removeAttribute('style');
      if (!attributes) continue;
      const { style } = textAttributeAppearance(attributes);
      if (!style) continue;
      if (!textStyles.has(style)) textStyles.set(style, `lode-text-style-${textStyles.size + 1}`);
      span.classList.add(textStyles.get(style)!);
    }
    for (const span of content.querySelectorAll('span.smallcaps[style="font-variant: small-caps"]')) span.removeAttribute('style');
    const header = frontmatter(markdown);
    pages.set(path, {
      title: noteTitle(path), url: `notes/${await route(path)}.html`, markdown, content,
      anchors: indexAnchors(content), aliases: header ? frontmatterMetadata(header.text).aliases : [], backlinks: new Set(),
    });
  }
  if (!pages.size) throw new Error('Choose at least one note without publish: false.');

  const searchIndex: SearchIndexEntry[] = [];
  for (const [path, page] of pages) {
    signal.throwIfAborted();
    const { content } = page;
    await new MarkdownEmbeds(path, resolver, (target) => pages.get(target)?.markdown, signal).expand(content);
    signal.throwIfAborted();

    // Footnotes in transclusions need their own IDs on the host page.
    for (const [index, embed] of [...content.querySelectorAll<HTMLElement>('[data-embed-path]')].entries()) {
      const prefix = `embed-${index + 1}-`;
      for (const element of embed.querySelectorAll<HTMLElement>('[id], a[href^="#"]:not([data-target])')) {
        if (element.closest('[data-embed-path]') !== embed) continue;
        if (element.id) element.id = prefix + element.id;
        const href = element.getAttribute('href');
        if (href) element.setAttribute('href', '#' + prefix + href.slice(1));
      }
    }

    for (const element of content.querySelectorAll<HTMLElement>('[data-target]')) {
      const target = element.dataset.target ?? '';
      const kind = element.dataset.kind;
      const embed = element.closest<HTMLElement>('[data-embed-path]');
      const origin = embed?.dataset.embedPath ?? path;
      const destination = resolver.resolve(origin, { target, wiki: kind === 'wiki' || kind === 'wiki-embed', tag: kind === 'tag' ? true : undefined });
      const note = destination ? pages.get(destination) : undefined;
      const isLink = element instanceof HTMLAnchorElement;
      if (isLink && externalUrl(target)) {
        element.href = target;
        element.rel = 'noreferrer';
      } else if (isLink && note && destination) {
        const fragment = linkFragment(target);
        const key = fragment.startsWith('^') ? fragment : fragment.split('#').map(headingId).filter(Boolean).join('#');
        const anchor = note.anchors.get(key);
        element.setAttribute('href', (destination === path && anchor ? '' : `./${fileName(note.url)}`) +
          (anchor ? `#${encodeURIComponent(anchor)}` : ''));
        if (!embed && destination !== path) note.backlinks.add(path);
      } else if (includeImages && destination && !isMarkdown(destination) && imageExtension.test(destination)) {
        let url = images.get(destination);
        if (!url) {
          const extension = imageExtension.exec(destination)![1].toLowerCase();
          url = `images/${await route(destination)}.${extension}`;
          images.set(destination, url);
        }
        if (isLink) element.setAttribute('href', `../${url}`);
        else {
          const image = attachmentImage(element, destination, `../${url}`);
          image.loading = 'lazy';
          element.replaceWith(image);
        }
      } else {
        const label = document.createElement('span');
        label.className = kind === 'tag' ? 'tag' : 'unavailable';
        label.replaceChildren(...element.childNodes);
        element.replaceWith(label);
      }
      element.removeAttribute('data-target');
      element.removeAttribute('data-kind');
    }
    for (const element of content.querySelectorAll<HTMLElement>('[data-embed-path], [data-embed-label], [data-heading], [data-block]')) {
      for (const name of ['data-embed-path', 'data-embed-label', 'data-heading', 'data-block']) element.removeAttribute(name);
    }
    for (const input of content.querySelectorAll('input')) input.disabled = true;
    searchIndex.push({ title: page.title, url: page.url, folder: parentPath(path), aliases: page.aliases, text: plainText(content) });
  }

  const noteList = (items: Iterable<string>, prefix: string) => [...items].map((path) => {
    const page = pages.get(path)!;
    const folder = parentPath(path);
    return `<li><a href="${prefix}${page.url}">${escape(page.title)}</a>${folder ? `<span>${escape(folder)}</span>` : ''}</li>`;
  }).join('');
  for (const [path, page] of pages) {
    if (!page.content.firstElementChild?.matches('h1')) {
      const heading = document.createElement('h1');
      heading.textContent = page.title;
      page.content.prepend(heading);
    }
    const folder = parentPath(path);
    const location = folder ? `<p class="folder">${escape(folder)}</p>` : '';
    const backlinks = page.backlinks.size ? `<section class="backlinks" aria-labelledby="backlinks"><h2 id="backlinks">Linked from</h2><ul class="note-list">${noteList(page.backlinks, '../')}</ul></section>` : '';
    files.set(page.url, documentHtml(title, page.title, location + page.content.outerHTML + backlinks, false));
  }
  const textStyleRules = [...textStyles].map(([style, className]) => `.${className} { ${style}; }`);
  files.set('site.css', [stylesheet, ...textStyleRules].join('\n'));
  files.set('search.js', searchScript);
  files.set('search-index.js', 'globalThis.lodeSearchIndex = ' + JSON.stringify(searchIndex) + ';\n');
  files.set('index.html', documentHtml(title, title, `
<h1>${escape(title)}</h1>
<div id="search" role="search" hidden>
  <label for="query">Search notes</label>
  <input id="query" type="search" placeholder="Search titles and note text" autocomplete="off">
  <p id="search-status" role="status"></p>
</div>
<ul class="note-list" id="search-results" hidden></ul>
<section id="all-notes" aria-labelledby="notes"><h2 id="notes">All notes</h2>
<ul class="note-list">${noteList(pages.keys(), './')}</ul></section>`, true));
  return { files, images, excluded, notes: [...pages.keys()] };
}

export type PublishedSite = Awaited<ReturnType<typeof buildSite>>;

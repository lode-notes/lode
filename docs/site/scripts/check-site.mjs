import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';

const dist = new URL('../dist/', import.meta.url);
const site = process.env.LODE_DOCS_SITE;
const origin = site ? new URL(site).origin : 'https://preview.example.invalid';
const base = (process.env.LODE_DOCS_BASE || '/').replace(/\/+$/, '') + '/';
const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => relative(fileURLToPath(dist), join(entry.parentPath, entry.name)).split(sep).join('/'));

const output = new Set(files);
const pages = new Map();
const descriptions = new Set();
const titles = new Set();
const errors = [];

function check(condition, message) {
  if (!condition) errors.push(message);
}

function* elements(node) {
  if (node.tagName) yield [node, Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]))];
  for (const child of node.childNodes ?? []) yield* elements(child);
}

for (const file of files.filter((name) => name.endsWith('.html'))) {
  const route = base + file.replace(/(^|\/)index\.html$/, '$1');
  const ids = new Set();
  const links = new Set();
  const meta = new Map();
  let title;
  let canonical;
  let headings = 0;
  for (const [node, attrs] of elements(parse(await readFile(new URL(file, dist), 'utf8')))) {
    if (attrs.id) ids.add(attrs.id);
    if (node.tagName === 'h1') headings++;
    if (node.tagName === 'title') title = node.childNodes[0]?.value.trim();
    if (node.tagName === 'meta' && attrs.name) meta.set(attrs.name, attrs.content);
    if (node.tagName === 'link' && attrs.rel === 'canonical') canonical = attrs.href;
    else if (['a', 'link'].includes(node.tagName) && attrs.href) links.add(attrs.href);
    if (['img', 'script'].includes(node.tagName) && attrs.src) links.add(attrs.src);
  }
  pages.set(route, { ids, links });
  if (file === '404.html') continue;

  const description = meta.get('description')?.trim();
  check(headings === 1 && title && !titles.has(title), `${route}: expected one H1 and a unique page title`);
  check(description && !descriptions.has(description), `${route}: missing or duplicate meta description`);
  titles.add(title);
  descriptions.add(description);
  if (site) {
    check(canonical === origin + route, `${route}: incorrect canonical URL (${canonical})`);
    check(!meta.get('robots')?.includes('noindex'), `${route}: public page is marked noindex`);
  } else {
    check(meta.get('robots')?.includes('noindex'), `${route}: preview page is missing noindex`);
  }
}

for (const [route, { links }] of pages) {
  for (const link of links) {
    const url = new URL(link, origin + route);
    if (url.origin !== origin) continue;
    const path = decodeURIComponent(url.pathname);
    const target = pages.get(path);
    check(path.startsWith(base) && (target || output.has(path.slice(base.length))), `${route}: broken link ${link}`);
    if (target && url.hash) {
      check(target.ids.has(decodeURIComponent(url.hash.slice(1))), `${route}: missing anchor ${link}`);
    }
  }
}

check(pages.has(base), 'Missing docs home page');
const index = JSON.parse(await readFile(new URL('pagefind/pagefind-entry.json', dist), 'utf8'));
check(index.languages.en?.page_count === titles.size, 'Pagefind did not index every English docs page');

if (site) {
  const sitemapIndex = await readFile(new URL('sitemap-index.xml', dist), 'utf8');
  const entries = new Set();
  for (const [, href] of sitemapIndex.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const url = new URL(href);
    check(url.origin === origin && url.pathname.startsWith(base), `Incorrect sitemap URL: ${href}`);
    const sitemap = await readFile(new URL(url.pathname.slice(base.length), dist), 'utf8');
    for (const [, page] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) entries.add(page);
  }
  for (const route of pages.keys()) {
    check(entries.has(origin + route) === (route !== `${base}404.html`), `Incorrect sitemap entry for ${route}`);
  }
}

if (errors.length) {
  console.error([...new Set(errors)].join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Verified ${titles.size} docs pages, internal links, anchors, search index, and ${site ? 'canonical URLs and sitemap' : 'preview noindex'}.`);
}

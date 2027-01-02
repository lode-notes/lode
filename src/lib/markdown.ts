import { t } from './i18n.svelte';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import { Marked, Renderer, Tokenizer } from 'marked';
import type { MarkedExtension, Token, Tokens } from 'marked';
import { externalUrl, folderLinkTarget } from './paths';
import type { VaultLink } from './paths';
import { arrangeSections } from './outline';
import { isTableMetadataComment } from './markdown-table-formulas';
import { indexMarkdownBlocks, listItemBlock, obsidianBlocks } from './markdown-blocks';
import { positionTaskCheckboxes, taskPlanningComment } from './markdown-tasks';
import type { HeadingJump, Section, SectionChange } from './outline';
import { calloutHeader, calloutTitle, escape, footnoteDefinitions, obsidianFootnotes, obsidianFormatting, renderWithFootnotes } from './markdown-obsidian';
import type { Callout } from './markdown-obsidian';
import { frontmatter, frontmatterMetadata, noteCover, noteProperties } from './frontmatter';
import { footnotePlacement } from './footnote-placement';
import { inlineTagAt, nextInlineTag, tagKey } from './note-tags';
import { dateMention, formatLocalDate } from './local-date';
import { markdownMath } from './markdown-math';
import { markdownRuby } from './markdown-ruby';
import { renderTextAttributes, textAttributeLabelEnd, textAttributeSuffixAt } from './markdown-text-attributes';
import type { TextAttributes } from './markdown-text-attributes';
import { pluginRendererReference } from './plugin-render';
import { insidePluginBlock, isPluginBlockRule, markdownSerializers, markdownSyntax, pluginBlockClose, pluginBlockOpen, pluginInlineAt } from './plugin-markdown';
import { isOrderedListDirective, orderedListDirectiveMarker } from './ordered-list-style';
import type { OrderedListMarker } from './ordered-list-style';
import { imageAlignmentAt, type ImageAlignment } from './image-alignment';

export const codeLanguages = hljs.listLanguages().sort().map((name) => ({
  name,
  aliases: hljs.getLanguage(name)?.aliases ?? [],
}));

export function highlightCode(text: string, label?: string) {
  const language = label?.toLowerCase();
  return language && hljs.getLanguage(language)
    ? hljs.highlight(text, { language, ignoreIllegals: true }).value
    : escape(text);
}

interface ListRenderOptions {
  outline?: { pattern: readonly OrderedListMarker[]; depth: number };
}

type StyledList = Tokens.List & { explicitMarker?: OrderedListMarker };

function link(target: string, label: string, kind: string) {
  return `<a href="${externalUrl(target) ? escape(target) : '#'}" data-target="${escape(target)}" data-kind="${kind}">${label}</a>`;
}

function wikiEmbed(target: string, label: string, tag = 'span', attributes = '') {
  const plugin = pluginRendererReference(target);
  if (plugin) return `<${tag} data-plugin-renderer="${escape(plugin.id)}" data-plugin-kind="embed" data-plugin-argument="${escape(plugin.argument)}"><span>${escape(label)}</span></${tag}>`;
  return `<${tag} class="inline-image" data-target="${escape(target)}" data-kind="wiki-embed"${attributes}>${escape(label)}</${tag}>`;
}

function imagePlaceholder(target: string, label: string, tag = 'span', attributes = '') {
  return `<${tag} class="inline-image" data-target="${escape(target)}" data-kind="image"${attributes}>${escape(label || target)}</${tag}>`;
}

type ImageParagraph = Tokens.Paragraph & { imageOffset?: number };

function standaloneImage(paragraph: Tokens.Paragraph) {
  const [image, suffix, extra] = paragraph.tokens.filter((token) => token.type !== 'obsidianBlockAnchor');
  if (!image || (image.type !== 'image' && !(image.type === 'wiki' && image.embed)) || extra) return;
  if (!suffix) return { image, alignment: undefined };
  if (suffix.type !== 'text' || !suffix.raw.startsWith(suffix.text)) return;
  const attribute = imageAlignmentAt(suffix.text);
  if (!attribute || suffix.text.slice(attribute.length).trim()) return;
  return { image, alignment: attribute.alignment };
}

function imageAttributes(alignment: ImageAlignment | undefined, offset: number | undefined) {
  return (alignment ? ` data-image-alignment="${alignment}"` : '') +
    (offset === undefined ? '' : ` data-image-offset="${offset}"`);
}

export function headingId(value: string) {
  return value.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s+/g, '-');
}

export function headingLinkFragments(headings: readonly { title: string }[]) {
  const slugs = headings.map(({ title }) => headingId(title));
  const reserved = new Set(slugs);
  const used = new Set<string>();
  const counters = new Map<string, number>();
  return slugs.map((slug) => {
    let fragment = slug || 'section';
    if (used.has(fragment) || (!slug && reserved.has(fragment))) {
      let count = counters.get(fragment) ?? 0;
      const base = fragment;
      do { fragment = `${base}-${++count}`; } while (reserved.has(fragment) || used.has(fragment));
      counters.set(base, count);
    }
    used.add(fragment);
    return fragment;
  });
}

export const pageBreakMarker = '<!-- lode:page-break -->';
export const wikiSyntax = /^(!?)\[\[([^\]|\r\n]+?)(?:\\?\|([^\]\r\n]+))?\]\]/;

const wiki: MarkedExtension = {
  extensions: [{
    name: 'wiki',
    level: 'inline',
    start: (source) => source.search(/!?\[\[/),
    tokenizer(source) {
      const match = wikiSyntax.exec(source);
      if (!match || !match[2].trim()) return;
      const [, embed, target, label] = match;
      return { type: 'wiki', raw: match[0], target: target.trim(), text: label?.trim() || target.trim(), embed: Boolean(embed) };
    },
    renderer(token) {
      if (token.embed) return wikiEmbed(token.target, token.text);
      return link(token.target, escape(token.text), 'wiki');
    },
  }],
};

const tags: MarkedExtension = {
  extensions: [{
    name: 'dateMention',
    level: 'inline',
    start: source => source.indexOf('@'),
    tokenizer(source, tokens) {
      if (source[0] !== '@' || this.lexer.state.inLink || this.lexer.state.inRawBlock) return;
      const parsed = dateMention(source, tokens.at(-1)?.raw.at(-1));
      if (parsed) return { type: 'dateMention', raw: parsed.raw, text: parsed.raw, iso: formatLocalDate(parsed.date, 'YYYY-MM-DD') };
    },
    renderer(token) {
      return `<time class="date-mention" datetime="${token.iso}" title="${escape(token.raw)}">${token.iso}</time>`;
    },
  }, {
    name: 'noteTag',
    level: 'inline',
    start: nextInlineTag,
    tokenizer(source, tokens) {
      if (this.lexer.state.inLink || this.lexer.state.inRawBlock) return;
      const tag = inlineTagAt(source, tokens.at(-1)?.raw.at(-1));
      if (tag) return { type: 'noteTag', raw: tag.raw, name: tag.name, text: tag.raw };
    },
    renderer(token) {
      return `<a href="#" class="note-tag" data-kind="tag" data-target="${escape(token.name)}">${escape(token.raw)}</a>`;
    },
  }],
};

const pluginInline: MarkedExtension = { extensions: [{
  name: 'pluginInline', level: 'inline',
  start(source) {
    if (!markdownSyntax().length) return;
    const index = source.search(/:[a-z0-9.-]{1,96}\/[a-z0-9-]{1,48}\[/u);
    return index < 0 ? undefined : index;
  },
  tokenizer(source) {
    const token = pluginInlineAt(source);
    if (!token) return;
    return { ...token, type: 'pluginInline', ...(token.markdown ? { tokens: this.lexer.inlineTokens(token.text) } : {}) };
  },
  renderer(token) {
    const tag = token.style === 'highlight' ? 'mark' : token.style === 'underline' ? 'u' : 'small';
    const body = token.tokens ? this.parser.parseInline(token.tokens) : escape(token.text);
    const html = `<${tag}>${body}</${tag}>`;
    const serializer = markdownSerializers().find((entry) => entry.kind === 'inline' && entry.name === token.name);
    return (serializer?.kind === 'inline' ? serializer.serialize({ name: token.name, text: token.text, html }) : null) ?? html;
  },
}] };

const textAttributes: MarkedExtension = { hooks: {
  emStrongMask(source) {
    // A delimiter inside a label or an invalid attribute list belongs to that span.
    // Marked has already masked Markdown links, escapes, and code while preserving offsets.
    let masked = '';
    let cursor = 0;
    for (let from = source.indexOf('['); from >= 0; from = source.indexOf('[', from + 1)) {
      if (source.indexOf(']{', from) < 0) break;
      if (source[from - 1] === '!') continue;
      const tail = source.slice(from);
      const labelEnd = textAttributeLabelEnd(tail);
      if (labelEnd < 1 || wikiSyntax.exec(tail)?.[0].length === labelEnd + 1) continue;
      const suffix = textAttributeSuffixAt(tail, labelEnd + 1);
      if (!suffix) continue;
      masked += source.slice(cursor, from) + '[' + 'a'.repeat(suffix.to - 2) + ']';
      cursor = from + suffix.to;
      from = cursor - 1;
    }
    return masked + source.slice(cursor);
  },
}, extensions: [{
  name: 'textAttributes', level: 'inline',
  tokenizer(source, tokens) {
    if (source[0] !== '[' || this.lexer.state.inRawBlock || (!source.includes(']{') && !source.includes('){'))) return;
    const previous = tokens.at(-1);
    if (previous?.type === 'text' && previous.raw.endsWith('!')) return;
    const end = textAttributeLabelEnd(source);
    if (end < 1) return;
    if (wikiSyntax.exec(source)?.[0].length === end + 1) return;
    if (source[end + 1] === '(') {
      if (this.lexer.state.inLink || !source.includes('){', end + 1)) return;
      const token: AttributedLink | Tokens.Image | undefined = this.lexer.options.tokenizer?.link(source);
      if (!token || token.type !== 'link' || /[\r\n]/u.test(token.raw)) return;
      const suffix = textAttributeSuffixAt(source, token.raw.length);
      if (!suffix) return;
      const raw = source.slice(0, suffix.to);
      if (!suffix.attributes) return { type: 'textAttributes', raw, text: raw };
      token.textAttributes = suffix.attributes;
      return { type: 'textAttributes', raw, tokens: [token] };
    }
    const suffix = textAttributeSuffixAt(source, end + 1);
    if (!suffix) return;
    const raw = source.slice(0, suffix.to);
    if (!suffix.attributes) return { type: 'textAttributes', raw, text: raw };
    return { type: 'textAttributes', raw, attributes: suffix.attributes, tokens: this.lexer.inlineTokens(source.slice(1, end)) };
  },
  renderer(token) {
    if (!token.tokens) return escape(token.raw);
    const body = this.parser.parseInline(token.tokens);
    return token.attributes ? renderTextAttributes(body, token.attributes) : body;
  },
}] };

type AttributedLink = Tokens.Link & { textAttributes?: TextAttributes };

interface PluginBlockToken {
  type: 'pluginBlock';
  raw: string;
  name: string;
  argument: string;
  body: string;
  bodyOffset: number;
  closed: boolean;
  literal: boolean;
  tokens: Token[];
}

const pluginBlock: MarkedExtension = { extensions: [{
  name: 'pluginBlock', level: 'block',
  start(source) {
    if (!markdownSyntax().some(isPluginBlockRule)) return;
    for (const match of source.matchAll(/\n( {0,3}:{3,12}[ \t][^\n]*)/gu)) {
      if (pluginBlockOpen(match[1])) return match.index + 1;
    }
  },
  tokenizer(source) {
    if (!/^ {0,3}:::/u.test(source)) return;
    const openEnd = source.indexOf('\n');
    const open = pluginBlockOpen(openEnd < 0 ? source : source.slice(0, openEnd));
    if (!open) return;
    const bodyOffset = openEnd < 0 ? source.length : openEnd + 1;
    let end = bodyOffset;
    let bodyEnd = source.length;
    let closed = false;
    while (end < source.length) {
      const newline = source.indexOf('\n', end);
      const lineEnd = newline < 0 ? source.length : newline;
      const line = source.slice(end, lineEnd);
      const next = newline < 0 ? lineEnd : lineEnd + 1;
      if (pluginBlockClose(line, open.fence)) {
        bodyEnd = end;
        closed = true;
      }
      end = next;
      if (closed) break;
    }
    const body = source.slice(bodyOffset, bodyEnd).replace(/\n$/u, '');
    const previousTop = this.lexer.state.top;
    let tokens: Token[] = [];
    if (open.rule.body === 'markdown') {
      this.lexer.state.top = true;
      try { tokens = insidePluginBlock(open.fence, () => this.lexer.blockTokens(body)); }
      finally { this.lexer.state.top = previousTop; }
    }
    return { type: 'pluginBlock', raw: source.slice(0, end), name: open.rule.name, argument: open.argument,
      body, bodyOffset, closed, literal: open.rule.body === 'literal', tokens } satisfies PluginBlockToken;
  },
  renderer(token) {
    const { name, argument, body, closed, literal, tokens } = token as PluginBlockToken;
    const html = literal ? `<pre><code>${escape(body)}</code></pre>\n` : this.parser.parse(tokens);
    const serializer = markdownSerializers().find((entry) => entry.kind === 'block' && entry.name === name);
    return (serializer?.kind === 'block' ? serializer.serialize({ name, argument, body, closed, html }) : null) ?? html;
  },
}] };

const markdown = new Marked(wiki, tags, obsidianFormatting, obsidianFootnotes, obsidianBlocks, markdownMath, markdownRuby, pluginInline, pluginBlock, textAttributes, {
  tokenizer: {
    blockquote(source) {
      const header = calloutHeader.exec(source);
      if (!header) return false;
      const [, identifier, fold, customTitle] = header;
      // A blank quoted line lets Marked parse the body independently of the title.
      const quote = Tokenizer.prototype.blockquote.call(this, '>' + source.slice(header[0].length));
      if (!quote) return false;
      const type = identifier.toLowerCase();
      const title = customTitle.trim() || calloutTitle(type);
      const result: Callout = { ...quote, raw: source.slice(0, header[0].length + quote.raw.length - 1), callout: { type, fold } };
      result.tokens.unshift({ type: 'paragraph', raw: title, text: title, tokens: this.lexer.inline(title) });
      return result;
    },
  },
  renderer: {
    listitem(item: Tokens.ListItem & { blockOffset?: number }) {
      if (item.blockOffset === undefined) return false;
      return Renderer.prototype.listitem.call(this, item).replace(/^<li>/, `<li data-block-offset="${item.blockOffset}">`);
    },
    list(token) {
      const { outline } = this.options as ListRenderOptions;
      if (!token.ordered) return false;
      const explicit = (token as StyledList).explicitMarker;
      const depth = outline?.depth ?? 0;
      const marker = explicit ?? outline?.pattern[depth % outline.pattern.length];
      if (outline) {
        const level = explicit ? outline.pattern.indexOf(explicit) : -1;
        outline.depth = (level >= 0 ? level : depth) + 1;
      }
      try {
        const html = Renderer.prototype.list.call(this, token);
        return !marker || marker === '1' ? html : html.replace(/^<ol/, `<ol type="${marker}"`);
      } finally {
        if (outline) outline.depth = depth;
      }
    },
    html(token) {
      const marker = token.text.trim();
      if (!token.block && /^<br\s*\/?>$/i.test(marker)) return '<br>';
      if (token.block && marker === pageBreakMarker) return '<div class="note-page-break" role="separator"></div>\n';
      return liveContents.get(token) ?? (isOrderedListDirective(token.text) || isTableMetadataComment(token.text) ||
        taskPlanningComment.test(marker) || tocMarkers.includes(marker) || queryMarker.test(marker) ? '' : escape(token.text));
    },
    code({ lang, text }) {
      const plugin = lang && pluginRendererReference(lang.trim());
      if (plugin && !plugin.argument) return `<div data-plugin-renderer="${escape(plugin.id)}" data-plugin-kind="block"><pre><code>${escape(text)}</code></pre></div>\n`;
      if (lang?.trim().toLowerCase() === 'mermaid') return `<div class="mermaid-block"><pre><code class="language-mermaid">${escape(text)}</code></pre></div>\n`;
      const label = lang?.trim().split(/\s+/, 1)[0];
      const className = label ? ` class="language-${escape(label)}"` : '';
      return `<div class="markdown-code-block"><pre><code${className}>${highlightCode(text, label)}</code></pre></div>\n`;
    },
    checkbox(token) {
      if (!('taskOffset' in token) || typeof token.taskOffset !== 'number') return false;
      return `<input type="checkbox" aria-label="${escape(t('Task complete'))}" data-task-offset="${token.taskOffset}"${token.checked ? ' checked' : ''}> `;
    },
    paragraph(paragraph: ImageParagraph) {
      const standalone = standaloneImage(paragraph);
      if (!standalone) return false;
      const { image, alignment } = standalone;
      const attributes = imageAttributes(alignment, paragraph.imageOffset);
      const anchors = paragraph.tokens.filter((token) => token.type === 'obsidianBlockAnchor');
      const markup = image.type === 'wiki' && 'target' in image ? wikiEmbed(image.target, image.text, 'div', attributes)
        : imagePlaceholder(image.href, image.text, 'div', attributes);
      return (anchors.length ? this.parser.parseInline(anchors) : '') + markup + '\n';
    },
    heading({ depth, tokens }) {
      return `<h${depth} data-lode-part="note-heading" data-level="${depth}" data-heading="${escape(headingId(inlineText(tokens)))}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
    },
    blockquote(token) {
      const { callout } = token as Callout;
      if (!callout) return false;
      const [title, ...body] = token.tokens;
      const label = this.parser.parseInline('tokens' in title ? title.tokens ?? [] : []);
      const content = body.length ? `<div class="callout-content">${this.parser.parse(body)}</div>` : '';
      const attributes = `class="callout" data-lode-part="callout" data-callout="${escape(callout.type)}"`;
      return callout.fold
        ? `<details ${attributes}${callout.fold === '+' ? ' open' : ''}><summary class="callout-title">${label}</summary>${content}</details>\n`
        : `<aside ${attributes}><div class="callout-title">${label}</div>${content}</aside>\n`;
    },
    link({ href, tokens, textAttributes }: AttributedLink) {
      const body = this.parser.parseInline(tokens);
      return link(href, textAttributes ? renderTextAttributes(body, textAttributes) : body, 'link');
    },
    image({ href, text }) {
      return imagePlaceholder(href, text);
    },
  },
});

const walkTokens = markdown.walkTokens.bind(markdown);

interface MarkdownRenderOptions {
  interactiveTasks?: boolean;
  listPattern?: readonly OrderedListMarker[];
  imageOffsets?: boolean;
}

function noteRenderOptions(pattern?: readonly OrderedListMarker[]) {
  if (!pattern?.some((marker) => marker !== '1')) return markdown.defaults;
  return { ...markdown.defaults, outline: { pattern, depth: 0 } };
}

export function renderMarkdown(source: string, options?: MarkdownRenderOptions) {
  return sanitizeMarkdown(renderMarkdownMarkup(source, options));
}

// Workers generate markup without a DOM. Sanitize it on the UI thread before inserting it.
export function renderMarkdownMarkup(source: string, { interactiveTasks = false, listPattern, imageOffsets = interactiveTasks }: MarkdownRenderOptions = {}) {
  const note = interactiveTasks || imageOffsets ? noteSourceOffsets(source) : undefined;
  const tokens = note ? markdownBlockTokens(note.text) : lexNote(source);
  if (note && interactiveTasks) positionTaskCheckboxes(tokens, note.text, note.offset);
  indexMarkdownBlocks(tokens, note?.text, note && interactiveTasks ? ({ from, item }) => item.blockOffset = note.offset(from) : undefined,
    undefined, note && imageOffsets ? (token, positionAt) => {
      if (token.type !== 'paragraph') return;
      const paragraph = token as ImageParagraph;
      const standalone = standaloneImage(paragraph);
      if (!standalone) return;
      const raw = standalone.image.raw;
      const start = token.raw.indexOf(raw);
      if (start >= 0) paragraph.imageOffset = note.offset(positionAt(start + raw.length - 1) + 1);
    } : undefined);
  const placement = source.includes('^[') || source.includes('[^') ? footnotePlacement(noteProperties(source).fields) : undefined;
  if (source.includes(tocMarkers[0])) refreshRenderedContents(tokens);
  return renderWithFootnotes(tokens, footnoteDefinitions(tokens, walkTokens), noteRenderOptions(listPattern), placement);
}

export function renderMarkdownInline(source: string) {
  return sanitizeMarkdown(markdown.parseInline(source, { async: false }));
}

export function renderMarkdownSnapshot(source: string) {
  return sanitizeMarkdown(renderMarkdownMarkup(source), ['href', 'id', 'name']);
}

export function sanitizeMarkdown(html: string, forbidAttributes?: string[]) {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, mathMl: true },
    FORBID_ATTR: forbidAttributes,
  });
}

export function markdownSlideTokens(source: string) {
  const slides: Token[][] = [[]];
  const tokens = lexNote(source);
  indexMarkdownBlocks(tokens);
  for (const token of tokens) {
    if (token.type === 'hr' && /^ {0,3}---\s*$/.test(token.raw)) slides.push([]);
    else slides[slides.length - 1].push(token);
  }
  return slides;
}

export function renderMarkdownSlides(source: string, listPattern?: readonly OrderedListMarker[]) {
  const slides = markdownSlideTokens(source);
  const definitions = footnoteDefinitions(slides.flat(), walkTokens);
  const rendered = slides.map((tokens) => sanitizeMarkdown(renderWithFootnotes(tokens, definitions, noteRenderOptions(listPattern)))).filter((html) => html.trim());
  return rendered.length ? rendered : [''];
}

function noteBodyStart(source: string, header: ReturnType<typeof frontmatter>) {
  return header?.end ?? (source.startsWith('\ufeff') ? 1 : 0);
}

function lexNote(source: string) {
  return markdownBlockTokens(source.slice(noteBodyStart(source, frontmatter(source))));
}

export function markdownBlockTokens(body: string) {
  const tokens = markdown.lexer(body);
  function applyListStyles(blocks: Token[]) {
    let directive = false;
    let marker: OrderedListMarker | undefined;
    for (let index = 0; index < blocks.length; index++) {
      let token = blocks[index];
      // Marked treats an isolated marker with a trailing space as a paragraph.
      if (directive && (token.type === 'paragraph' || token.type === 'text') && /^ {0,3}\d{1,9}[.)][ \t]+\n?$/.test(token.raw)) {
        const [empty] = markdown.lexer(token.raw.trimEnd());
        if (empty?.type === 'list') {
          const list = empty as Tokens.List;
          list.items[0].raw = list.raw = token.raw;
          token = blocks[index] = list;
        }
      }
      if (token.type === 'list') {
        const list = token as StyledList;
        if (list.ordered && marker) list.explicitMarker = marker;
        for (const item of list.items) applyListStyles(item.tokens);
      } else if (token.type === 'blockquote') {
        applyListStyles((token as Tokens.Blockquote).tokens);
      } else if (token.type === 'pluginBlock' && Array.isArray(token.tokens)) {
        applyListStyles(token.tokens);
      }
      directive = token.type === 'html' && isOrderedListDirective(token.raw);
      marker = directive ? orderedListDirectiveMarker(token.raw) : undefined;
    }
  }
  applyListStyles(tokens);
  return tokens;
}

function tokenLink(token: Token): VaultLink | undefined {
  if (token.type === 'wiki' && typeof token.target === 'string') return { target: token.target, wiki: true };
  if ((token.type === 'link' || token.type === 'image') && typeof token.href === 'string') return { target: token.href, wiki: false };
}

export function noteAttachmentReferences(raw: string) {
  const source = raw.replace(/^\ufeff/, '');
  const header = frontmatter(source);
  const tokens = markdown.lexer(source.slice(header?.end ?? 0));
  const links: (VaultLink & { embed: boolean })[] = [];
  walkTokens(tokens, (token) => {
    const link = tokenLink(token);
    if (link && folderLinkTarget(link) === undefined) links.push({ ...link, embed: token.type === 'image' || (token.type === 'wiki' && token.embed === true) });
  });
  const blocks = new Set(indexMarkdownBlocks(tokens).keys());
  const headings = tokens.flatMap((token) => {
    const title = tokenHeading(token);
    return title !== undefined && token.type === 'heading' ? [{ title, level: token.depth }] : [];
  });
  const cover = header && noteCover(header.text);
  if (cover) links.push({ target: cover.target, wiki: false, embed: true });
  return {
    links, aliases: header ? frontmatterMetadata(header.text).aliases : [],
    hasFragment: (fragment: string) => fragment.startsWith('^') ? blocks.has(fragment.slice(1)) : findHeading(headings, fragment) !== -1,
  };
}

export function linkTokenKey(raw: string) {
  return raw.replace(/\\\|/g, '|').replace(/\n(?:[ \t]*>[ \t]?)*[ \t]*/g, ' ');
}

export function noteLinkTokens(source: string) {
  const links = new Map<string, VaultLink & { label: string; embed: boolean }>();
  walkTokens(lexNote(source), (token) => {
    const link = tokenLink(token);
    if (link) links.set(linkTokenKey(token.raw), { ...link,
      embed: token.type === 'image' || (token.type === 'wiki' && token.embed === true),
      label: 'tokens' in token && Array.isArray(token.tokens)
      ? inlineText(token.tokens) : 'text' in token && typeof token.text === 'string' ? token.text : link.target });
  });
  return links;
}

export function noteMetadata(source: string) {
  const header = frontmatter(source);
  const tokens = markdown.lexer(source.slice(noteBodyStart(source, header)));
  return metadataFromTokens(header, tokens);
}

function metadataFromTokens(header: ReturnType<typeof frontmatter>, tokens: Token[]) {
  const links: VaultLink[] = [];
  const metadata = header ? frontmatterMetadata(header.text) : { aliases: [], tags: [], tagAliases: [] };
  markdown.walkTokens(tokens, (token) => {
    if (token.type === 'wiki' && typeof token.target === 'string') {
      const link = { target: token.target, wiki: true };
      if (folderLinkTarget(link) === undefined) links.push(link);
    } else if (token.type === 'link' && typeof token.href === 'string' && !externalUrl(token.href)) {
      links.push({ target: token.href, wiki: false });
    } else if (token.type === 'noteTag' && typeof token.name === 'string') {
      metadata.tags.push(token.name);
    }
  });
  const headings = tokens.flatMap((token) => {
    const title = tokenHeading(token);
    return title === undefined ? [] : [title];
  });
  const tags = new Map<string, string>();
  for (const tag of metadata.tags) if (!tags.has(tagKey(tag))) tags.set(tagKey(tag), tag);
  return { links, headings, aliases: metadata.aliases, tags: [...tags.values()], tagAliases: metadata.tagAliases };
}

export function analyzeNote(source: string) {
  const header = frontmatter(source);
  const { text, offset } = noteSourceOffsets(source, noteBodyStart(source, header));
  const tokens = markdown.lexer(text);
  const metadata = metadataFromTokens(header, tokens);
  const headings = metadata.headings.length ? headingsInTokens(source, tokens, text, offset) : [];
  const blockIds = text.includes('^') ? [...indexMarkdownBlocks(tokens, text).keys()] : undefined;
  return { ...metadata, outline: outlineFromHeadings(source, headings), blockIds };
}

function inlineText(tokens: Token[], plain = false): string {
  return tokens.map((token) => {
    if (token.type === 'obsidianFootnoteReference' || token.type === 'obsidianBlockAnchor') return '';
    if (plain) {
      if (token.type === 'br') return '\n';
      if (token.type === 'checkbox' || token.type === 'html' && taskPlanningComment.test(token.raw.trim())) return '';
    }
    if ('tokens' in token && Array.isArray(token.tokens)) return inlineText(token.tokens, plain);
    if ('text' in token && typeof token.text === 'string') return token.text;
    return token.raw;
  }).join('');
}

function plainMarkdownBlock(token: Token): string {
  if (token.type === 'space') return token.raw;
  if (token.type === 'checkbox' || token.type === 'hr') return '';
  let value: string;
  if (token.type === 'list') {
    value = (token as Tokens.List).items.map(({ tokens }) => tokens.map(plainMarkdownBlock).join('').replace(/\n+$/, '')).join('\n');
  } else if (token.type === 'blockquote') {
    value = (token as Tokens.Blockquote).tokens.map(plainMarkdownBlock).join('');
  } else if (token.type === 'pluginBlock') {
    const block = token as PluginBlockToken;
    value = block.literal ? block.body : block.tokens.map(plainMarkdownBlock).join('');
  } else if (token.type === 'table') {
    const { header, rows } = token as Tokens.Table;
    value = [header, ...rows].map((row) => row.map(({ tokens }) => inlineText(tokens, true)).join('\t')).join('\n');
  } else {
    value = inlineText([token], true);
  }
  return value.replace(/\n+$/, '') + (token.raw.match(/\n+$/)?.[0] ?? '');
}

export function stripMarkdownFormatting(source: string) {
  return markdown.lexer(source).map(plainMarkdownBlock).join('');
}

function tokenHeading(token: Token) {
  if (token.type === 'heading' && Array.isArray(token.tokens) && typeof token.depth === 'number') {
    return inlineText(token.tokens).trim() || t('Untitled heading');
  }
}

export function findHeading(headings: readonly { title: string; level: number }[], fragment: string) {
  const target = fragment.split('#').map(headingId).filter(Boolean);
  if (!target.length) return -1;
  const headingsInPath: { level: number; id: string }[] = [];
  const index = headings.findIndex(({ title, level }) => {
    while (headingsInPath.length && headingsInPath.at(-1)!.level >= level) headingsInPath.pop();
    headingsInPath.push({ level, id: headingId(title) });
    const start = headingsInPath.length - target.length;
    return start >= 0 && target.every((id, index) => headingsInPath[start + index].id === id);
  });
  return index >= 0 || target.length !== 1 ? index : headingLinkFragments(headings).indexOf(target[0]);
}

export const hoverPreviewSourceLimit = 128 * 1024;
const hoverPreviewTextLimit = 320;

function previewBlockText(token: Token): string {
  if (token.type === 'heading' || token.type === 'html' || token.type === 'def' || token.type === 'space' ||
      token.type === 'obsidianBlockComment' || token.type === 'obsidianFootnoteDefinition') return '';
  if (token.type === 'list' && Array.isArray(token.items)) {
    return token.items.map((item: { tokens: Token[] }) => item.tokens.map(previewBlockText).join(' ')).join(' ');
  }
  if (token.type === 'blockquote' && Array.isArray(token.tokens)) return token.tokens.map(previewBlockText).join(' ');
  if ('tokens' in token && Array.isArray(token.tokens)) return inlineText(token.tokens);
  return 'text' in token && typeof token.text === 'string' ? token.text : '';
}

export function noteHoverExcerpt(source: string, fragment = '') {
  if (source.length > hoverPreviewSourceLimit) return;
  // Live drafts are BOM-free, while notes read from disk can include a BOM.
  const tokens = lexNote(source.replace(/^\ufeff/, ''));
  let content: readonly Token[] = tokens;
  let heading: string | undefined;
  if (fragment.startsWith('^')) {
    const block = indexMarkdownBlocks(tokens).get(fragment.slice(1));
    if (!block) return;
    content = [block.token];
  } else if (fragment) {
    const headings = tokens.flatMap((token, index) => {
      const title = tokenHeading(token);
      return title !== undefined && token.type === 'heading' ? [{ title, level: token.depth, index }] : [];
    });
    const selected = findHeading(headings, fragment);
    if (selected < 0) return;
    const section = headings[selected];
    heading = section.title;
    const next = headings.slice(selected + 1).find(({ level }) => level <= section.level);
    content = tokens.slice(section.index + 1, next?.index);
  }

  const paragraph = content.find((token) => token.type === 'paragraph');
  let text = paragraph && previewBlockText(paragraph);
  if (!text?.trim()) {
    for (const token of content) {
      text = previewBlockText(token);
      if (text.trim()) break;
    }
  }
  text = (text ?? '').replace(/\s+\^[a-z\d-]+\s*$/i, '').replace(/\s+/g, ' ').trim();
  if (text.length > hoverPreviewTextLimit) {
    const prefix = text.slice(0, hoverPreviewTextLimit - 1).replace(/[\uD800-\uDBFF]$/, '');
    text = prefix.trimEnd() + '…';
  }
  return { heading, text };
}

export function prepareMarkdownNote(source: string, listPattern?: readonly OrderedListMarker[]) {
  const { tokens, block } = indexedMarkdownNote(source);
  if (source.includes(tocMarkers[0])) refreshRenderedContents(tokens);
  const definitions = footnoteDefinitions(tokens, walkTokens);
  const placement = footnotePlacement(noteProperties(source).fields);
  const headings = tokens.flatMap((token, index) => {
    const title = tokenHeading(token);
    return title !== undefined && token.type === 'heading' ? [{ title, level: token.depth, index }] : [];
  });
  return {
    blockSource(id: string) {
      const range = block(id);
      if (range) return source.slice(range.from, range.to);
    },
    render(fragment = '') {
      let content: Token[] = tokens;
      if (fragment.startsWith('^')) {
        const range = block(fragment.slice(1));
        if (!range) return;
        content = [range.token];
      } else if (fragment) {
        const index = findHeading(headings, fragment);
        if (index === -1) return;
        const heading = headings[index];
        const next = headings.slice(index + 1).find(({ level }) => level <= heading.level);
        content = tokens.slice(heading.index, next?.index);
      }
      return sanitizeMarkdown(renderWithFootnotes(content, definitions, noteRenderOptions(listPattern), placement));
    },
  };
}

export function focusedMarkdownBlock(source: string, target: number | string, listPattern?: readonly OrderedListMarker[]) {
  const { text, offset } = noteSourceOffsets(source);
  const tokens = markdownBlockTokens(text);
  let selected: { from: number; to: number; token: Token } | undefined;
  const contains = (from: number, to: number) => typeof target === 'number'
    && target >= offset(from) && target <= offset(to);
  const blocks = indexMarkdownBlocks(tokens, text, ({ from, to, list, item, index }) => {
    item.blockOffset = offset(from);
    if (contains(from, to)) selected = { from, to, token: listItemBlock(list, item, index) };
  });
  let id: string | undefined;
  if (typeof target === 'string') {
    selected = blocks.get(target);
    id = target;
  } else {
    for (const [name, block] of blocks) {
      if (contains(block.from, block.to) && (!selected || block.from >= selected.from && block.to <= selected.to)) {
        selected = block;
        id = name;
      }
    }
    if (!selected) {
      let end = 0;
      for (const token of tokens) {
        if (!token.raw || token.type === 'obsidianBlockAnchor') continue;
        const from = text.indexOf(token.raw, end);
        if (from < 0) continue;
        end = from + token.raw.length;
        if (['space', 'def', 'html', 'obsidianBlockComment', 'obsidianFootnoteDefinition'].includes(token.type)) continue;
        const to = from + token.raw.trimEnd().length;
        if (contains(from, to)) { selected = { from, to, token }; break; }
      }
    }
  }
  if (!selected) return;
  const { from, to, token } = selected;
  return {
    from: offset(from), to: offset(to), id,
    render: () => sanitizeMarkdown(renderWithFootnotes([token], footnoteDefinitions(tokens, walkTokens), noteRenderOptions(listPattern))),
  };
}

function indexedMarkdownNote(source: string) {
  const { text, offset } = noteSourceOffsets(source);
  const tokens = markdownBlockTokens(text);
  const blocks = indexMarkdownBlocks(tokens, text);
  return {
    tokens,
    block(id: string) {
      const block = blocks.get(id);
      if (block) return { token: block.token, from: offset(block.from), to: offset(block.to) };
    },
  };
}

export function replaceEmbeddedBlock(source: string, id: string, expected: string, markdown: string) {
  const current = indexedMarkdownNote(source).block(id);
  if (!current || source.slice(current.from, current.to).replace(/\r\n?/g, '\n') !== expected.replace(/\r\n?/g, '\n')) {
    throw new Error(t('This block changed in the source note. Refresh the note before trying again.'));
  }
  const original = source.slice(current.from, current.to);
  const normalized = markdown.replace(/\r\n?/g, '\n').trimEnd();
  if (normalized === original.replace(/\r\n?/g, '\n')) return source;
  const newline = original.match(/\r\n?|\n/)?.[0] ?? source.match(/\r\n?|\n/)?.[0] ?? '\n';
  const replacement = normalized.replace(/\n/g, newline);
  const next = source.slice(0, current.from) + replacement + source.slice(current.to);
  const block = indexedMarkdownNote(next).block(id);
  if (!block || block.from !== current.from || block.to !== current.from + replacement.length) {
    throw new Error(t('Keep the Markdown in a single block with its children and preserve ^{id}.', { id }));
  }
  return next;
}

export function noteFragment(source: string, fragment: string): HeadingJump | undefined {
  if (fragment.startsWith('^')) {
    const block = fragment.slice(1);
    const { text, offset } = noteSourceOffsets(source);
    const location = indexMarkdownBlocks(markdown.lexer(text), text).get(block);
    return location ? { from: offset(location.from), block } : undefined;
  }
  const headings = noteHeadings(source);
  const index = findHeading(headings, fragment);
  return index >= 0 ? { from: headings[index].from, index } : undefined;
}

export interface NoteFootnote {
  id: string;
  label?: string;
  text?: string;
  definition?: { from: number; to: number };
  references: { from: number; to: number }[];
}

export function noteFootnotes(source: string): NoteFootnote[] {
  const { text, offset } = noteSourceOffsets(source);
  const entries = new Map<string, NoteFootnote>();
  const definitions = new Map<string, Pick<NoteFootnote, 'definition' | 'text'>>();
  let end = 0;
  for (const root of markdown.lexer(text)) {
    let cursor = text.indexOf(root.raw, end);
    if (cursor < 0) continue;
    end = cursor + root.raw.length;
    function visit(token: Token, limit: number) {
      const definition = token.type === 'obsidianFootnoteDefinition';
      const reference = token.type === 'obsidianFootnoteReference';
      const from = text.indexOf(token.raw, cursor);
      const found = from >= 0 && from + token.raw.length <= limit;
      const to = found ? from + token.raw.length : limit;
      if (!definition && !reference) {
        if (found) cursor = from;
        if (token.type === 'list') {
          for (const item of (token as Tokens.List).items) visit(item, to);
        } else if (token.type === 'table') {
          const { header, rows } = token as Tokens.Table;
          for (const row of [header, ...rows]) for (const cell of row) for (const child of cell.tokens) visit(child, to);
        } else if ('tokens' in token && Array.isArray(token.tokens)) {
          for (const child of token.tokens) visit(child, to);
        }
        if (found) cursor = to;
        return;
      }
      if (!found) return;
      cursor = to;
      const range = { from: offset(from), to: offset(cursor) };
      const label = typeof token.label === 'string' ? token.label : undefined;
      const id = label ? `named:${label}` : `inline:${range.from}`;
      if (definition) {
        if (!definitions.has(id)) definitions.set(id, { definition: range, text: token.text });
      } else {
        let entry = entries.get(id);
        if (!entry) {
          entry = { id, label, text: !label ? token.raw.slice(2, -1) : undefined, references: [] };
          entries.set(id, entry);
        }
        entry.references.push(range);
      }
    }
    visit(root, end);
  }
  for (const [id, definition] of definitions) {
    const entry = entries.get(id) ?? { id, label: id.slice('named:'.length), references: [] };
    entries.set(id, { ...entry, ...definition });
  }
  return [...entries.values()];
}

export function noteBlockAt(source: string, cursor: number, newId: () => string) {
  const { text, offset } = noteSourceOffsets(source);
  const tokens = markdown.lexer(text);
  let position = 0;
  for (const token of tokens) {
    const from = text.indexOf(token.raw, position);
    if (from < 0) continue;
    position = from + token.raw.length;
    const end = from + token.raw.trimEnd().length;
    const endOffset = offset(end);
    const adjacentBlank = cursor > endOffset && /^[ \t]*(?:\r\n?|\n)[ \t]*$/.test(source.slice(endOffset, cursor)) &&
      /^[ \t]*(?:\r\n?|\n|$)/.test(source.slice(cursor));
    if (cursor < offset(from) || cursor > endOffset && !adjacentBlank) continue;
    if (['space', 'def', 'html', 'obsidianBlockComment', 'obsidianFootnoteDefinition'].includes(token.type) ||
      !token.raw.trim() || /^\^[a-z\d-]+$/i.test(token.raw.trim())) return;

    let start = from;
    let to = end;
    let inline = token.type === 'paragraph' || token.type === 'text';
    const blocks = indexMarkdownBlocks(tokens, text, (item) => {
      if (item.from < from || item.to > end || cursor < offset(item.from) || cursor > offset(item.to) || item.inlineAt === undefined) return;
      start = item.from;
      to = item.inlineAt;
      inline = true;
    });
    const existing = [...blocks].find(([, block]) => block.from === start);
    const title = text.slice(start, to).split('\n', 1)[0].trim().replace(/\s+\^[a-z\d-]+$/i, '').slice(0, 80) || t('Bookmarked block');
    if (existing) return { block: existing[0], title };

    const block = newId();
    const at = offset(to);
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const insert = inline ? ` ^${block}` : `${newline}${newline}^${block}${source.slice(at).startsWith(newline + newline) || at === source.length ? '' : newline}`;
    const next = source.slice(0, at) + insert + source.slice(at);
    if (noteFragment(next, `^${block}`)?.from !== offset(start)) return;
    return { block, title, change: { from: at, to: at, insert, anchor: cursor } };
  }
}

export function noteBlocks(source: string) {
  return noteBlockRanges(source).map(({ id, from }) => ({
    id, text: source.slice(from).split(/\r\n?|\n/, 1)[0].trim().replace(/\s+\^[a-z\d-]+$/i, '').slice(0, 120),
  }));
}

export function selectedNoteListItems(source: string, range: { from: number; to: number }) {
  const selection = source.slice(range.from, range.to);
  if (!selection.trim()) return;
  const start = range.from + selection.length - selection.trimStart().length;
  const end = range.from + selection.trimEnd().length;
  const { text, offset } = noteSourceOffsets(source);
  const lists = new Map<Tokens.List, { from: number; to: number; prefix: string; body: string }[]>();
  indexMarkdownBlocks(markdown.lexer(text), text, ({ from, to, list, item }) => {
    from = offset(from);
    to = offset(to);
    if (from >= end || to <= start) return;
    const line = source.lastIndexOf('\n', from - 1) + 1;
    const marker = /^[ \t]*(?:[-+*]|\d{1,9}[.)])(?=[ \t\n]|$)/.exec(source.slice(line, to));
    const task = item.task && /^[ \t]+\[[ xX]\]/.exec(source.slice(line + (marker?.[0].length ?? 0), to));
    const prefix = marker && from <= line + marker[0].length - marker[0].trimStart().length &&
      marker[0].trimStart() === item.raw.trimStart().split(/\s/, 1)[0]
      ? marker[0].slice(from - line) + (task ? task[0] : '') + ' ' : '';
    const entry = { from, to, prefix, body: item.text };
    const items = lists.get(list);
    if (items) items.push(entry);
    else lists.set(list, [entry]);
  });
  for (const items of lists.values()) {
    let next = start;
    if (items.every(({ from, to, prefix, body }) => {
      const markerStart = from + (source.slice(from, to).match(/^[ \t]*/)?.[0].length ?? 0);
      if (!prefix || !body.trim() || markerStart < next || to > end || source.slice(next, markerStart).trim()) return false;
      next = to;
      return true;
    }) && next === end) return items;
  }
}

export function noteBlockRanges(source: string) {
  const { text, offset } = noteSourceOffsets(source);
  return [...indexMarkdownBlocks(markdown.lexer(text), text)].map(([id, { from, to }]) =>
    ({ id, from: offset(from), to: offset(to) }));
}

export function noteBlockAnchors(source: string) {
  const { text, offset } = noteSourceOffsets(source);
  const anchors: { id: string; from: number; idFrom: number }[] = [];
  indexMarkdownBlocks(markdown.lexer(text), text, undefined, (id, from, idFrom) => {
    anchors.push({ id, from: offset(from), idFrom: offset(idFrom) });
  });
  return anchors;
}

export const tocMarkers = ['<!-- lode:toc -->', '<!-- /lode:toc -->'];
export const queryMarker = /^<!-- (?:lode-query:([^\s<>]+)|\/lode-query) -->$/;

export function querySection(source: string, cursor: number) {
  const { text, offset } = noteSourceOffsets(source);
  let position = 0;
  let open: { from: number; encoded: string } | undefined;
  for (const token of markdown.lexer(text)) {
    const start = text.indexOf(token.raw, position);
    if (start < 0) continue;
    position = start + token.raw.length;
    if (token.type !== 'html' && token.type !== 'code') continue;
    const from = offset(start);
    const raw = token.raw.trimEnd();
    const to = offset(start + raw.length);
    if (token.type === 'code' && from <= cursor && cursor <= to) return { from, to, raw };
    const marker = queryMarker.exec(raw.trim());
    if (marker?.[1]) open = { from, encoded: marker[1] };
    else if (marker && open) {
      if (open.from <= cursor && cursor <= to) return { from: open.from, to, raw: decodeURIComponent(open.encoded) };
      open = undefined;
    }
  }
}

const liveContents = new WeakMap<Token, string>();

// Replace only the generated list, after indexing source positions for interactive tasks and images.
function refreshRenderedContents(tokens: Token[]) {
  const start = tokens.findIndex(token => token.type === 'html' && token.raw.trim() === tocMarkers[0]);
  if (start < 0) return;
  const end = tokens.findIndex((token, i) => i > start && token.type === 'html' && token.raw.trim() === tocMarkers[1]);
  if (end < 0 || tokens.slice(start + 1, end).some(token => !['space', 'list'].includes(token.type))) return;
  const headings = tokens.flatMap((token, from) => {
    const title = tokenHeading(token);
    return title && token.type === 'heading' ? [{ from, title, level: token.depth }] : [];
  });
  const fragments = headingLinkFragments(headings);
  const links = arrangeSections(headings, tokens.length).map(({ title, indent }, i) =>
    `<div style="padding-inline-start:${indent}em">${link(`#${encodeURIComponent(fragments[i])}`, escape(title), 'link')}</div>`);
  liveContents.set(tokens[start], links.length ? `<nav class="note-contents">${links.join('')}</nav>` : '');
  tokens.splice(start + 1, end - start);
}

export function noteTocRange(source: string) {
  const { text, offset } = noteSourceOffsets(source);
  let position = 0;
  let start: number | undefined;
  for (const token of markdown.lexer(text)) {
    const from = text.indexOf(token.raw, position);
    if (from < 0) continue;
    position = from + token.raw.length;
    if (token.type !== 'html') continue;
    const marker = token.raw.trim();
    if (marker === tocMarkers[0]) start = from;
    if (marker === tocMarkers[1] && start !== undefined) return { from: offset(start), to: offset(from + token.raw.trimEnd().length) };
  }
}

function noteSourceOffsets(source: string, start = noteBodyStart(source, frontmatter(source))) {
  const crlf: number[] = [];
  const text = source.slice(start).replace(/\r\n?/g, (newline, index: number) => {
    if (newline.length === 2) crlf.push(index - crlf.length);
    return '\n';
  });
  return {
    text,
    offset(position: number) {
      let low = 0;
      let high = crlf.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (crlf[mid] < position) low = mid + 1;
        else high = mid;
      }
      return start + position + low;
    },
  };
}

export function noteHeadings(source: string) {
  const { text, offset } = noteSourceOffsets(source);
  return headingsInTokens(source, markdown.lexer(text), text, offset);
}

function headingsInTokens(source: string, tokens: Token[], text: string, offset: (position: number) => number) {
  const headings: { from: number; end: number; level: number; title: string; markdown: string }[] = [];
  let position = 0;
  for (const token of tokens) {
    const from = text.indexOf(token.raw, position);
    if (from === -1) continue;
    position = from + token.raw.length;
    const title = tokenHeading(token);
    if (title !== undefined && token.type === 'heading') {
      const start = offset(from);
      const end = offset(from + token.raw.trimEnd().length);
      headings.push({ from: start, end, level: token.depth, title, markdown: source.slice(start, end) });
    }
  }
  return headings;
}

export function noteOutline(source: string) {
  return outlineFromHeadings(source, noteHeadings(source));
}

function outlineFromHeadings(source: string, headings: ReturnType<typeof noteHeadings>) {
  return arrangeSections(headings.map(({ from, level, title }) => ({ from, level, title })), source.length);
}

export function shiftSectionHeadingLevels(source: string, section: Section, shift: -1 | 1): SectionChange | undefined {
  const headings = noteHeadings(source);
  const subtree = headings.filter(({ from }) => from >= section.from && from < section.to);
  if (!subtree.length || subtree.some(({ level }) => level + shift < 1 || level + shift > 6)) return;

  let insert = '';
  let to = section.from;
  for (const heading of subtree) {
    const level = heading.level + shift;
    const atx = /^( {0,3})#{1,6}(?=[ \t]|$)/.exec(heading.markdown);
    insert += source.slice(to, heading.from);
    if (atx) {
      insert += atx[1] + '#'.repeat(level) + heading.markdown.slice(atx[0].length);
    } else if (level <= 2) {
      insert += heading.markdown.replace(/([=-]+)$/, (rule) => (level === 1 ? '=' : '-').repeat(rule.length));
    } else {
      // Setext headings only support levels 1 and 2. Preserve a literal trailing hash as title text.
      const title = heading.markdown.replace(/\r?\n {0,3}-+$/, '').trim().replace(/[ \t]*\r?\n[ \t]*/g, ' ');
      insert += `${'#'.repeat(level)} ${title}${/(^|\s)#+$/.test(title) ? ' ###' : ''}`;
    }
    to = heading.end;
  }

  const changed = noteHeadings(source.slice(0, section.from) + insert + source.slice(to));
  if (changed.length !== headings.length || changed.some(({ title, level }, index) => {
    const before = headings[index];
    const expected = before.level + (before.from >= section.from && before.from < section.to ? shift : 0);
    return level !== expected || title.replace(/\s+/g, ' ') !== before.title.replace(/\s+/g, ' ');
  })) return;
  return { from: section.from, to, insert, anchor: section.from };
}

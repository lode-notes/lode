import { t } from './i18n.svelte';
import { Parser } from 'marked';
import type { MarkedExtension, MarkedOptions, Token, Tokens } from 'marked';
import type { FootnotePlacement } from './footnote-placement';

export function escape(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

export const calloutHeader = /^ {0,3}>[ \t]?\[!([\w-]+)\]([+-]?)[ \t]*([^\n]*)/;
export const highlightSyntax = /^==(?=\S)((?:\\.|[^=\n\\]|=(?!=))+?)(?<=\S)==(?!=)/;
export const inlineCommentSyntax = /^%%[^\n]*?%%/;
export const blockCommentSyntax = /^ {0,3}%%[\s\S]*?(?:%%|$)/;

export const obsidianFormatting: MarkedExtension = {
  extensions: [
    {
      name: 'obsidianBlockComment',
      level: 'block',
      start: (source) => source.search(/\n {0,3}%%/),
      tokenizer(source) {
        const match = blockCommentSyntax.exec(source);
        if (match) return { type: 'obsidianBlockComment', raw: match[0], text: '' };
      },
      renderer: () => '',
    },
    {
      name: 'obsidianInlineComment',
      level: 'inline',
      start: (source) => source.indexOf('%%'),
      tokenizer(source) {
        const match = inlineCommentSyntax.exec(source);
        if (match) return { type: 'obsidianInlineComment', raw: match[0], text: '' };
      },
      renderer: () => '',
    },
    {
      name: 'obsidianHighlight',
      level: 'inline',
      start: (source) => source.indexOf('=='),
      tokenizer(source) {
        const match = highlightSyntax.exec(source);
        if (match) return { type: 'obsidianHighlight', raw: match[0], tokens: this.lexer.inlineTokens(match[1]) };
      },
      renderer(token) { return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`; },
    },
  ],
  hooks: {
    emStrongMask: (source) => source.replace(/%%[^\n]*?%%/g, (comment) => 'a'.repeat(comment.length)),
  },
};

export function calloutTitle(type: string) {
  return type.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

export interface Callout extends Tokens.Blockquote {
  callout: { type: string; fold: string };
}

const definitionStart = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*([^\n]*)/;
export const footnoteReferenceSyntax = /^\[\^([^\]\s]+)\]/;
function inlineFootnote(source: string, tokenizer: MarkedOptions['tokenizer']) {
  if (!source.startsWith('^[')) return;
  let depth = 1;
  for (let index = 2; index < source.length; index++) {
    const char = source[index];
    if (char === '\\' && source[index + 1] !== '\n') index++;
    else if (char === '`') {
      const code = tokenizer?.codespan(source.slice(index));
      if (code) index += code.raw.length - 1;
      else while (source[index + 1] === '`') index++;
    } else if (char === '[') depth++;
    else if (char === ']' && --depth === 0) {
      if (index > 2) return { raw: source.slice(0, index + 1), text: source.slice(2, index) };
      return;
    }
  }
}

interface FootnoteDefinition extends Tokens.Generic {
  type: 'obsidianFootnoteDefinition';
  label: string;
  text: string;
  tokens: Token[];
}

export const obsidianFootnotes: MarkedExtension = {
  extensions: [
    {
      name: 'obsidianFootnoteDefinition',
      level: 'block',
      start: (source) => source.search(/\n {0,3}\[\^[^\]\s]+\]:/),
      tokenizer(source): FootnoteDefinition | undefined {
        const match = definitionStart.exec(source);
        if (!match) return;
        const continuation = /^(?:\n(?:[ \t]*\n)*(?: {2,4}|\t)[^\n]+)*/.exec(source.slice(match[0].length))![0];
        const body = match[2] + continuation.replace(/\n(?: {2,4}|\t)/g, '\n');
        const top = this.lexer.state.top;
        this.lexer.state.top = true;
        const tokens = this.lexer.blockTokens(body);
        this.lexer.state.top = top;
        return { type: 'obsidianFootnoteDefinition', raw: match[0] + continuation, label: match[1].toLowerCase(), text: body, tokens };
      },
      renderer: () => '',
    },
    {
      name: 'obsidianFootnoteReference',
      level: 'inline',
      start: (source) => source.search(/\[\^|\^\[/),
      tokenizer(source) {
        const named = footnoteReferenceSyntax.exec(source);
        if (named) return { type: 'obsidianFootnoteReference', raw: named[0], label: named[1].toLowerCase() };
        const inline = inlineFootnote(source, this.lexer.options.tokenizer);
        if (inline) return { type: 'obsidianFootnoteReference', raw: inline.raw, tokens: this.lexer.inlineTokens(inline.text) };
      },
      renderer: (token) => escape(token.raw),
    },
  ],
};

export function footnoteDefinitions(tokens: Token[], walk: (tokens: Token[], visit: (token: Token) => void) => void) {
  const definitions = new Map<string, FootnoteDefinition>();
  walk(tokens, (token) => {
    if (token.type === 'obsidianFootnoteDefinition' && !definitions.has(token.label)) {
      definitions.set(token.label, token as FootnoteDefinition);
    }
  });
  return definitions;
}

let footnoteScope = 0;

export function followRenderedFootnote(event: MouseEvent, root: HTMLElement) {
  if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
    !(event.target instanceof Element)) return false;
  const link = event.target.closest<HTMLAnchorElement>('a.footnote-ref, .footnote-backlinks a');
  if (!link || !root.contains(link)) return false;
  const fragment = link.getAttribute('href');
  if (!fragment || !/^#lode-fn-\d+-\d+(?:-ref-\d+)?$/.test(fragment)) return false;
  const embed = link.closest('.note-embed-content');
  const target = [...(embed ?? root).querySelectorAll<HTMLElement>(fragment)]
    .find((candidate) => candidate.closest('.note-embed-content') === embed);
  if (!target) return false;
  event.preventDefault();
  for (let details = target.closest('details'); details && root.contains(details); details = details.parentElement?.closest('details') ?? null) {
    details.open = true;
  }
  if (target.tagName !== 'A') target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center' });
  return true;
}

interface RenderedFootnote {
  number: number;
  references: number;
  group: RenderedFootnote[];
  body?: string;
}

export function renderWithFootnotes(tokens: Token[], definitions: ReadonlyMap<string, FootnoteDefinition>, options: MarkedOptions, placement: FootnotePlacement = 'document') {
  const scope = `lode-fn-${++footnoteScope}`;
  const entries = new Map<FootnoteDefinition | Tokens.Generic, RenderedFootnote>();
  const endnotes: RenderedFootnote[] = [];
  const sections = [{ start: 0, notes: endnotes }];
  if (placement !== 'document') {
    const level = placement === 'heading' ? 6 : Number(placement[1]);
    tokens.forEach((token, start) => {
      if (token.type !== 'heading' || token.depth > level) return;
      const section = { start, notes: placement === 'heading' || token.depth === level ? [] : endnotes };
      if (start === 0) sections[0] = section;
      else sections.push(section);
    });
  }
  let group = endnotes;
  const extensions = options.extensions!;
  const parser = new Parser({
    ...options,
    extensions: {
      ...extensions,
      renderers: {
        ...extensions.renderers,
        obsidianFootnoteReference(token) {
          const definition = token.label === undefined ? token : definitions.get(token.label);
          if (!definition) return escape(token.raw);
          let entry = entries.get(definition);
          if (!entry) {
            entry = { number: entries.size + 1, references: 0, group };
            entries.set(definition, entry);
            group.push(entry);
          }
          const id = `${scope}-${entry.number}`;
          return `<sup><a class="footnote-ref" id="${id}-ref-${++entry.references}" href="#${id}" aria-label="${escape(t('Footnote {number}', { number: entry.number }))}">${entry.number}</a></sup>`;
        },
      },
    },
  });
  // Collect references from every section before writing the return links.
  const sectionsHtml = sections.map(({ start, notes }, index) => {
    group = notes;
    return parser.parse(sections.length === 1 ? tokens : tokens.slice(start, sections[index + 1]?.start));
  });
  for (const [definition, entry] of entries) {
    group = entry.group;
    const body = definition.tokens ?? [];
    entry.body = definition.type === 'obsidianFootnoteDefinition' ? parser.parse(body) : parser.parseInline(body);
  }

  function renderGroup(notes: RenderedFootnote[]) {
    if (!notes.length) return '';
    const items = notes.map(({ number, references, body }, index) => {
      const id = `${scope}-${number}`;
      const value = index && number !== notes[index - 1].number + 1 ? ` value="${number}"` : '';
      const links = Array.from({ length: references }, (_, index) =>
        `<a href="#${id}-ref-${index + 1}" aria-label="${escape(t('Back to reference {reference} for footnote {number}', { reference: index + 1, number }))}">↩${references > 1 ? index + 1 : ''}</a>`);
      return `<li id="${id}"${value}>${body} <span class="footnote-backlinks">${links.join(' ')}</span></li>`;
    });
    const start = notes[0].number === 1 ? '' : ` start="${notes[0].number}"`;
    const title = escape(t('Footnotes'));
    return `<section class="footnotes" aria-label="${title}"><div class="footnotes-title">${title}</div><ol${start}>${items.join('')}</ol></section>\n`;
  }

  const html = sections.map(({ notes }, index) => sectionsHtml[index] + (notes === endnotes ? '' : renderGroup(notes))).join('');
  return html + renderGroup(endnotes);
}

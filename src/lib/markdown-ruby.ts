import type { MarkedExtension } from 'marked';
import { escape } from './markdown-obsidian';

// Braces and pipes are delimiters unless escaped. Doubled closing braces
// leave template fields such as {{prompt:Word|default}} alone.
const rubySyntax = /\{((?:\\[^\r\n]|[^\\{}|\r\n])+)\|((?:\\[^\r\n]|[^\\{}|\r\n])+)\}(?!\})/u;
const rubyStart = new RegExp(`^${rubySyntax.source}`, 'u');
const rubySpans = new RegExp(rubySyntax.source, 'gu');
const unescapeRuby = (text: string) => text.trim().replace(/\\([\\{}|])/gu, '$1');

export function rubyAt(source: string) {
  const match = rubyStart.exec(source);
  if (!match) return;
  const [raw, base, annotation] = match;
  const text = unescapeRuby(base);
  const reading = unescapeRuby(annotation);
  if (text && reading) return { raw, text, reading };
}

export const markdownRuby: MarkedExtension = {
  hooks: {
    emStrongMask: (source) => source.replace(rubySpans, (raw) => `[${'a'.repeat(raw.length - 2)}]`),
  },
  extensions: [{
    name: 'ruby',
    level: 'inline',
    start: (source) => source.search(rubySyntax),
    tokenizer(source) {
      if (source[0] !== '{' || this.lexer.state.inRawBlock) return;
      const token = rubyAt(source);
      if (token) return { type: 'ruby', ...token };
    },
    renderer({ text, reading }) {
      return `<ruby><bdi>${escape(text)}</bdi><rp>(</rp><rt dir="auto">${escape(reading)}</rt><rp>)</rp></ruby>`;
    },
  }],
};

import temml from 'temml';
import type { MarkedExtension } from 'marked';
import { escape } from './markdown-obsidian';

export const equationTooLong = 'This equation is too long to render.';

export function inlineMathAt(source: string, previous = '') {
  if (previous === '$') return;
  const match = /^\$(?![\s$])((?:\\[^\r\n]|[^\\$\r\n])+?)\$(?![\d$])/.exec(source);
  if (match && !/\s$/.test(match[1]) && !/^\d[\d.,]*[,.;:!?]\s+\p{L}/u.test(match[1])) {
    return { raw: match[0], text: match[1] };
  }
}

export const displayMathDelimiter = /^ {0,3}\$\$[ \t]*$/;
export const singleLineMath = /^ {0,3}\$\$(?!\$)((?:\\[^\r\n]|[^\\$\r\n])+?)\$\$[ \t]*$/;

export function displayMathAt(source: string) {
  const opening = source.split('\n', 1)[0];
  const single = singleLineMath.exec(opening);
  if (single?.[1].trim()) return { raw: source.slice(0, opening.length + 1), text: single[1].trim() };
  if (!displayMathDelimiter.test(opening)) return;
  const body = source.slice(opening.length + 1);
  const closing = /^ {0,3}\$\$[ \t]*(?:\n|$)/m.exec(body);
  const text = closing && body.slice(0, closing.index).trim();
  if (closing && text) return { raw: source.slice(0, opening.length + 1 + closing.index + closing[0].length), text };
}

export function renderEquation(text: string, displayMode: boolean) {
  if (text.length > 12_000) throw new Error(equationTooLong);
  return temml.renderToString(text, {
    displayMode, trust: false, throwOnError: true, maxExpand: 500, maxSize: [20, 20],
  });
}

function mathMarkup(text: string, displayMode: boolean) {
  const delimiters = displayMode ? '$$' : '$';
  try {
    const math = renderEquation(text, displayMode);
    return displayMode ? `<div class="math-block">${math}</div>\n` : math;
  } catch (error) {
    const message = escape(String(error)).slice(0, 300);
    const tag = displayMode ? 'pre' : 'code';
    return `<${tag} class="math-error" title="${message}">${escape(delimiters + text + delimiters)}</${tag}>`;
  }
}

export const markdownMath: MarkedExtension = {
  extensions: [{
    name: 'displayMath',
    level: 'block',
    start: (source) => /(?:^|\n)( {0,3}\$\$(?!\$))/.exec(source)?.index,
    tokenizer(source) {
      const math = displayMathAt(source);
      if (math) return { type: 'displayMath', ...math };
    },
    renderer: (token) => mathMarkup(token.text, true),
  }, {
    name: 'inlineMath',
    level: 'inline',
    start: (source) => source.indexOf('$'),
    tokenizer(source, tokens) {
      if (this.lexer.state.inRawBlock) return;
      const math = inlineMathAt(source, tokens.at(-1)?.raw.at(-1));
      if (math) return { type: 'inlineMath', ...math };
    },
    renderer: (token) => mathMarkup(token.text, false),
  }],
};

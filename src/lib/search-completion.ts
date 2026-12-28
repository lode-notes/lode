import { quoteSearchTerm, searchNameKey } from './search-query';

const quoted = String.raw`"(?:\\[\s\S]|[^"\\])*"?`;
const regex = String.raw`\/(?:\\[\s\S]|\[(?:\\[\s\S]|[^\]\\])*\]|[^/\\])*\/?[a-z]*`;
const tokens = new RegExp([
  String.raw`(?<field>(?:(?:linksto|linksfrom):\s*)?saved|linksto|linksfrom):\s*(?<value>${quoted}|[^\s()[\]"/]*)`,
  quoted, regex, String.raw`[\[\]-]|[a-z][a-z-]*:(?!\/\/)|[^\s()[\]"]+`,
].join('|'), 'giu');

export function searchCompletion(query: string, caret: number) {
  // Consume quoted text, regexes and ordinary words as tokens so their contents
  // cannot start a completion. Property filters have their own value syntax.
  let property = false;
  for (const token of query.matchAll(tokens)) {
    if (token.index > caret) break;
    if (token[0] === '[') property = true;
    if (token[0] === ']') property = false;
    const { field, value } = token.groups!;
    if (!field || property || /^(?:query:|\/)/iu.test(value) || query[token.index + token[0].length] === '/') continue;
    const to = token.index + token[0].length;
    const from = to - value.length;
    if (caret < from || caret > to || (caret === to && /^"(?:\\[\s\S]|[^"\\])*"$/u.test(value))) continue;
    const fragment = query.slice(from, caret).replace(/^"/u, '').replace(/\\(["\\])/gu, '$1');
    return {
      from, to, needle: searchNameKey(fragment), saved: /saved$/iu.test(field),
      insert: (choice: string) => query.slice(0, from) + quoteSearchTerm(choice) + query.slice(to),
    };
  }
}

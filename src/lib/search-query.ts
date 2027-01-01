export const searchScopes = ['file', 'path', 'folder', 'ext', 'alias', 'content', 'tag', 'linksto', 'linksfrom', 'line', 'block', 'section', 'heading',
  'task', 'task-todo', 'task-done', 'syntax', 'match-case', 'ignore-case', 'lexical'] as const;
export type SearchScope = typeof searchScopes[number];

export type SearchTerm = { kind: 'word' | 'phrase'; value: string }
  | { kind: 'regex'; value: string; flags: string };

export type SearchExpression = { kind: 'term'; term: SearchTerm }
  | { kind: 'and' | 'or'; items: SearchExpression[] }
  | { kind: 'not'; child: SearchExpression }
  | { kind: 'scope'; scope: SearchScope; child: SearchExpression }
  | { kind: 'property'; name: string; child?: SearchExpression }
  | SearchSubquery
  | { kind: 'comparison'; operator: '<' | '>' | '<=' | '>=' | '=' | '!='; value: string; quoted: boolean };

export type SearchSubquery = { kind: 'subquery'; relation?: 'linksto' | 'linksfrom'; paths?: ReadonlySet<string> }
  & ({ name: string } | { query: SearchExpression });

export interface SavedSearch {
  name: string;
  query: string;
  matchCase: boolean;
}

export const searchNameKey = (name: string) => name.trim().normalize('NFC').toLowerCase();
export const mayReferenceSavedSearch = (query: string) => /\bsaved:/iu.test(query);

export function literalPattern(text: string) {
  return text.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
}

export function quoteSearchTerm(text: string) {
  return '"' + text.replace(/["\\]/gu, '\\$&') + '"';
}

type Group = 'and' | 'or';

export function parseSearch(query: string): SearchExpression | undefined {
  if (query.length > 2_000) throw new Error('Use a query of 2,000 characters or fewer.');
  let at = 0;
  let depth = 0;
  let inProperty = false;

  const space = () => { at += /^\s*/u.exec(query.slice(at))![0].length; };
  function take(text: string) {
    if (!query.startsWith(text, at)) return false;
    at += text.length;
    return true;
  }
  function keyword(word: string) {
    if (!query.startsWith(word, at) || !/^[\s()[\]]|^$/u.test(query.slice(at + word.length))) return false;
    at += word.length;
    return true;
  }
  function enclosed(delimiter: string) {
    if (!take(delimiter)) return;
    let value = '';
    let inClass = false;
    while (at < query.length) {
      const character = query[at++];
      if (character === delimiter && !inClass) return value;
      if (character === '\\' && at < query.length) {
        const next = query[at++];
        value += delimiter === '"' && (next === '"' || next === '\\') ? next : '\\' + next;
      } else {
        if (delimiter === '/' && character === '[') inClass = true;
        if (delimiter === '/' && character === ']') inClass = false;
        value += character;
      }
    }
    throw new Error(delimiter === '"' ? 'Close the quoted phrase with a double quote.' : 'Close the regular expression with a slash.');
  }

  function group(kind: Group): SearchExpression {
    const items = [kind === 'and' ? unary() : group('and')];
    while (true) {
      space();
      if (kind === 'or' ? !keyword('OR') : at === query.length || /^[)\]]/u.test(query[at]) ||
        /^OR(?=$|[\s()[\]])/u.test(query.slice(at))) break;
      if (kind === 'and') keyword('AND');
      items.push(kind === 'and' ? unary() : group('and'));
    }
    return items.length === 1 ? items[0] : { kind, items };
  }

  function subquery(relation?: SearchSubquery['relation']): SearchSubquery | undefined {
    if (/^saved:/iu.test(query.slice(at))) {
      at += 'saved:'.length;
      space();
      const name = enclosed('"')?.trim();
      if (!name) throw new Error('Enter a saved search name in quotes.');
      return { kind: 'subquery', relation, name };
    }
    if (!/^query:/iu.test(query.slice(at))) return;
    at += 'query:'.length;
    space();
    if (query[at] !== '(') throw new Error('Put the subquery in parentheses.');
    return { kind: 'subquery', relation, query: unary() };
  }

  function unary(): SearchExpression {
    if (++depth > 40) throw new Error('Use fewer nested groups or operators.');
    try {
      space();
      if (take('-') || keyword('NOT')) return { kind: 'not', child: unary() };
      if (take('(')) {
        const child = group('or');
        if (!take(')')) throw new Error('Close the search group with a parenthesis.');
        return child;
      }
      if (!inProperty && take('[')) {
        space();
        const quoted = enclosed('"');
        const bare = quoted === undefined ? /^[^:\]\n]+/u.exec(query.slice(at))?.[0] : undefined;
        const name = quoted ?? bare?.trim();
        if (!name) throw new Error('Enter a property name inside the brackets.');
        if (bare) at += bare.length;
        space();
        let child: SearchExpression | undefined;
        if (take(':')) {
          inProperty = true;
          child = group('or');
          inProperty = false;
        }
        if (!take(']')) throw new Error('Close the property filter with a bracket.');
        return { kind: 'property', name, child };
      }
      const comparison = inProperty && /^(?:<=|>=|!=|=|<|>)/u.exec(query.slice(at));
      if (comparison) {
        at += comparison[0].length;
        space();
        const quoted = enclosed('"');
        const bare = quoted === undefined ? /^[^\s()[\]]+/u.exec(query.slice(at))?.[0] : undefined;
        if (bare) at += bare.length;
        if (quoted === undefined && !bare) throw new Error('Enter a value after the comparison operator.');
        return { kind: 'comparison', operator: comparison[0] as Extract<SearchExpression, { kind: 'comparison' }>['operator'],
          value: quoted ?? bare ?? '', quoted: quoted !== undefined };
      }
      const nested = !inProperty && subquery();
      if (nested) return nested;
      const field = !inProperty && /^[a-z][a-z-]*:/iu.exec(query.slice(at));
      if (field && !/^https?:\/\//iu.test(query.slice(at))) {
        const scope = field[0].slice(0, -1).toLowerCase() as SearchScope;
        if (!searchScopes.includes(scope)) throw new Error('Unknown search operator ' + field[0]);
        at += field[0].length;
        if (scope === 'linksto' || scope === 'linksfrom') {
          space();
          const nested = subquery(scope);
          if (nested) return nested;
        }
        return { kind: 'scope', scope, child: unary() };
      }
      const phrase = enclosed('"');
      if (phrase !== undefined) {
        if (!phrase.length && !inProperty) throw new Error('Enter a phrase inside the quotes.');
        return { kind: 'term', term: { kind: 'phrase', value: phrase } };
      }
      const regex = enclosed('/');
      if (regex !== undefined) {
        const flags = /^[a-z]*/iu.exec(query.slice(at))![0];
        if (!/^[imsu]*$/u.test(flags) || new Set(flags).size !== flags.length) throw new Error('Supported regular expression flags are i, m, s, and u.');
        at += flags.length;
        try { new RegExp(regex, flags); }
        catch { throw new Error('Invalid regular expression.'); }
        return { kind: 'term', term: { kind: 'regex', value: regex, flags } };
      }
      const word = /^[^\s()[\]"]+/u.exec(query.slice(at))?.[0];
      if (!word || ['AND', 'OR', 'NOT'].includes(word)) throw new Error('Expected a search term after the operator or inside the group.');
      at += word.length;
      return { kind: 'term', term: { kind: 'word', value: word } };
    } finally {
      depth--;
    }
  }

  space();
  if (at === query.length) return;
  const expression = group('or');
  if (at !== query.length) throw new Error('Unexpected "' + query[at] + '" in the search.');
  return expression;
}

export function explainSearch(expression: SearchExpression): string {
  switch (expression.kind) {
    case 'term': return expression.term.kind === 'regex' ? '/' + expression.term.value + '/' + expression.term.flags
      : JSON.stringify(expression.term.value);
    case 'and': case 'or': return '(' + expression.items.map(explainSearch).join(' ' + expression.kind.toUpperCase() + ' ') + ')';
    case 'not': return 'exclude ' + explainSearch(expression.child);
    case 'scope': return expression.scope + ': ' + explainSearch(expression.child);
    case 'property': return 'property ' + JSON.stringify(expression.name) + (expression.child ? ': ' + explainSearch(expression.child) : ' exists');
    case 'subquery': return (expression.relation ? expression.relation + ': ' : '')
      + ('name' in expression ? 'saved: ' + quoteSearchTerm(expression.name) : 'query: (' + explainSearch(expression.query) + ')');
    case 'comparison': return expression.operator + ' ' + (expression.quoted ? JSON.stringify(expression.value) : expression.value);
  }
}

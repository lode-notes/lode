import type { BaseEmbedContext } from './base-embed';
import type { SearchEmbedContext } from './search-embed';
import { baseRows, columnTitle, parseBase } from './bases/model';
import { parseDataview } from './bases/dataview';
import { evaluateBase } from './bases/evaluate';
import { baseText } from './bases/expression';

import { noteAttachmentReferences, querySection } from './markdown';

const plain = (text: string) => text.replace(/\s+/g, ' ').replace(/[\\`*_{}[\]<>|~&!$#]/g, '\\$&');

async function render(kind: string, body: string, origin: string, search: SearchEmbedContext, context: BaseEmbedContext) {
  const signal = new AbortController().signal;
  if (kind.startsWith('query')) {
    const blocks = kind === 'query-blocks';
    if (!blocks) search.indexAttachments();
    const page = await search.client.run(search.corpus(), {
      query: body.trim(), matchCase: false, sort: 'relevance', offset: 0, limit: blocks ? Infinity : 1,
      mode: blocks ? 'blocks' : undefined, excludePath: origin, excludedFolders: search.excludedFolders(),
      savedSearches: search.savedSearches(),
    }, signal);
    const link = (path: string) => `- [${plain(path)}](${'../'.repeat(origin.split('/').length - 1)}${path.split('/').map(encodeURIComponent).join('/').replace(/[()]/g, '\\$&')})`;
    if (!blocks) return page.paths.map(link);
    return page.results.flatMap(({ path, matches }) => matches.map(m => `${link(path)}: ${plain(m.before + m.text + m.after)}`));
  }
  const { model, functions } = context;
  const base = kind === 'base' ? parseBase(body) : parseDataview(body);
  const view = base.views[0];
  if (!view?.order.length) return;
  const documents = /\b(?:ctime|mtime|cday|mday|size)\b/.test(body)
    ? await model.searchDatedCorpus(model.searchCorpus, signal) : model.searchCorpus;
  const rows = baseRows(documents, undefined, kind === 'dataview');
  const { groups } = evaluateBase(rows.values(), base, view, {
    origin, functions, resolve: (from, link) => model.resolver.resolve(from, link),
    embeds: path => noteAttachmentReferences(rows.get(path)?.document.source ?? '').links.filter(link => link.embed),
  });
  const values = groups.flatMap(group => group.rows.map(row => view.order.map(key => plain(baseText(row.get(key))))));
  if (view.type === 'list') return values.map(row => `- ${row.join(' — ')}`);
  const table = [view.order.map(key => plain(columnTitle(base, key))), view.order.map(() => '---'), ...values];
  return table.map(row => `| ${row.join(' | ')} |`);
}

export async function querySnapshot(note: string, cursor: number, path: string, search: SearchEmbedContext, context: BaseEmbedContext) {
  const target = querySection(note, cursor);
  if (!target) return;
  const { from, to, raw: source } = target;
  const query = /^ {0,3}(`{3,}|~{3,})[ \t]*(query(?:-blocks)?|base|dataview)[ \t]*\n([\s\S]*?)\n {0,3}\1[~`]*$/.exec(source);
  if (!query?.[3].trim()) return;
  const lines = await render(query[2], query[3], path, search, context);
  if (!lines) return;
  const marker = `<!-- lode-query:${encodeURIComponent(source).replaceAll('-', '%2D')} -->`;
  const insert = [marker, '', ...lines, '', '<!-- /lode-query -->'].join('\n');
  return { from, to, insert, anchor: from + marker.length + 2 };
}

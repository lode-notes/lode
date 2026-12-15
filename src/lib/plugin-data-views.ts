import type { PluginBasePage } from '@lode/plugin-sdk';
import type { Workspace } from './workspace.svelte';
import { baseRows, parseBase } from './bases/model';
import { evaluateBase } from './bases/evaluate';
import { isMarkdown } from './paths';
import type { BaseFunctions } from './bases/expression';

export async function queryPluginBase(model: Workspace, signal: AbortSignal, path: string, name: string | null,
  offset: number, limit: number, active: () => boolean, functions?: () => BaseFunctions): Promise<PluginBasePage> {
  const vault = model.vault!;
  await vault.checkPluginPath(path, 'attachment', 'exists', active);
  const base = parseBase(await vault.readBase(path));
  const view = name === null ? base.views[0] : base.views.find((view) => view.name === name);
  if (!view) throw new Error('Choose an existing Bases view.');
  const config = JSON.stringify([base.config, view.config]);
  const corpus = model.searchCorpus.filter(({ path }) => isMarkdown(path));
  const documents = /\bfile\.(?:ctime|mtime|cday|mday)\b/u.test(config)
    ? await model.searchDatedCorpus(corpus, signal) : corpus;
  if (!active()) throw new Error('Bases access is no longer active.');
  const result = evaluateBase(baseRows(documents, undefined, base.config.language === 'dataview').values(), base,
    { ...view, type: 'table' }, {
      links: (path) => model.indexedLinks(path), resolve: (path, link) => model.resolver.resolve(path, link), functions: functions?.(),
    });
  const columns = view.order.slice(0, 32);
  const rows = result.groups.flatMap((group) => group.rows).slice(offset, offset + limit).map((item) => ({
    path: item.row.path, values: columns.map((column) => item.get(column)),
  }));
  return { columns, rows, total: result.count, indexing: model.indexing };
}

export function pluginGraphPage(model: Workspace, offset: number, limit: number) {
  const resolver = model.resolver;
  const items = model.notes.slice(offset, offset + limit).map(({ path }) => {
    const outgoing = [...new Set(model.indexedLinks(path).map((link) => resolver.resolve(path, link))
      .filter((target): target is string => !!target && target !== path && isMarkdown(target)))];
    return { path, outgoing: outgoing.slice(0, 32), truncated: outgoing.length > 32 };
  });
  return { notes: items, total: model.notes.length, indexing: model.indexing };
}

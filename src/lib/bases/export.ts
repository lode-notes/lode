import { isTauri } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import { mobileApp, saveMobileExport } from '../mobile';
import { baseText } from './expression';
import type { EvaluatedGroup } from './evaluate';
import { columnTitle } from './model';
import type { BaseDefinition, BaseValue, BaseView } from './model';

export function baseExport(base: BaseDefinition, view: BaseView, groups: EvaluatedGroup[], csv: boolean) {
  const encode = (value: BaseValue) => {
    const text = baseText(value);
    if (!csv) return text.replace(/[\t\r\n]+/gu, ' ');
    const literal = typeof value !== 'number' && /^[\s\uFEFF]*[=+\-@]/u.test(text) ? "'" + text : text;
    return '"' + literal.replaceAll('"', '""') + '"';
  };
  const row = (values: BaseValue[]) => values.map(encode).join(csv ? ',' : '\t');
  return [row(view.order.map((column) => columnTitle(base, column))),
    ...groups.flatMap(({ rows }) => rows.map((item) => row(view.order.map((column) => item.get(column)))))].join(csv ? '\r\n' : '\n');
}

export async function downloadBaseCsv(viewName: string, text: string) {
  const name = (viewName.replace(/[<>:"/\\|?*\x00-\x1f]/gu, '_').slice(0, 120) || 'Base results') + '.csv';
  const content = '\uFEFF' + text;
  if (mobileApp) { await saveMobileExport({ type: 'text', name, text: content }); return; }
  if (isTauri()) {
    const target = await save({ title: 'Export Base results', defaultPath: name, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (target) await writeTextFile(target, content);
    return;
  }
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

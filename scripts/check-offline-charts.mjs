import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { chartDraft, chartPoints, csvDataset, indexedTables, parseChartConfig } = await server.ssrLoadModule('/src/plugins/offline-charts/data.ts');
const { watchCsv } = await server.ssrLoadModule('/src/plugins/offline-charts/csv.ts');

function apply(note, changes) {
  return changes.slice().reverse().reduce((value, { from, insert }) => value.slice(0, from) + insert + value.slice(from), note);
}

const block = (note) => parseChartConfig(/```lode-chart\n([^\n]+)/.exec(note)[1]);
const table = '| Week | **Spent** |\n| --- | --- |\n| Jun 1 | 42 |';

test('chart saved next to a selected table follows edits, recognizes formatted cells and keeps column identity', () => {
  const prefix = '---\ntags: [budget]\n---\n# Budget\n\n';
  const note = prefix + table + '\n\n<!-- TBLFM: @2$2=sum(@2$1) -->\n\nNext section.';
  const draft = chartDraft(note, { from: prefix.length, to: prefix.length + table.length + 1 });
  const [x, y] = draft.table.columns;
  const updated = apply(note, draft.insert({ type: 'line', x, y }));
  assert.ok(updated.startsWith(prefix));
  assert.ok(updated.indexOf('TBLFM') < updated.indexOf('```lode-chart'));
  const config = block(updated);
  assert.equal(config.source.kind, 'table');
  const edited = updated.replace(table, '| **Spent** | Week |\n| --- | --- |\n| **42** | Jun 1 |\n| 55.50 | Jun 8 |');
  const data = indexedTables(edited.replaceAll('\n', '\r\n'))(config.source.id);
  assert.deepEqual(chartPoints(config, data).points.map(({ label, y }) => [label, y]), [['Jun 1', 42], ['Jun 8', 55.5]]);
  const secondDraft = chartDraft(edited, { from: edited.indexOf('55.50'), to: edited.indexOf('55.50') });
  const twoCharts = apply(edited, secondDraft.insert({ type: 'bar', x, y }));
  assert.equal(twoCharts.match(/lode-chart-table:/g).length, 1);
  assert.equal(twoCharts.match(/```lode-chart/g).length, 2);
  assert.throws(() => indexedTables(edited.replace(/<!-- lode-chart-table: .*? -->/g, ''))(config.source.id), /missing/i);
});

test('linked CSV uses project-relative paths and inserts a portable fence without splitting a block', () => {
  const note = 'First paragraph.\nContinued.\n\nNext paragraph.';
  const draft = chartDraft(note, { from: 3, to: 5 });
  const [x, y] = csvDataset('Week,Spent\nMon,10').columns;
  const result = apply(note, draft.insert({ type: 'bar', x, y }, 'Budget/weekly.csv'));
  assert.ok(result.startsWith('First paragraph.\nContinued.\n\n```lode-chart'));
  const config = block(result);
  assert.deepEqual(config.source, { kind: 'csv', path: 'Budget/weekly.csv' });
  for (const path of ['../private.csv', 'C:/private.csv', '/private.csv', 'shared/.. /private.csv', 'data.txt', 'https://example.org/data.csv']) {
    assert.throws(() => parseChartConfig(JSON.stringify({ ...config, source: { kind: 'csv', path } })), /Invalid/);
  }
  const unfinished = '```text\nstill inside the fence';
  assert.throws(() => chartDraft(unfinished, { from: 11, to: 11 }).insert({ type: 'bar', x, y }, 'weekly.csv'), /unfinished/);
});

test('CSV handles BOM, commas, escaped quotes, multiline cells, duplicate headers, and invalid rows', () => {
  const data = csvDataset('\ufeffLabel,Amount,Amount\r\n"Market, ""local""",10,11\r\n"New\r\nline",12,13\r\nMissing,0,\r\n');
  const [x, , y] = data.columns;
  assert.deepEqual(y, { name: 'Amount', occurrence: 2 });
  const result = chartPoints({ x, y, type: 'bar' }, data);
  assert.deepEqual(result.points.map(({ label, y }) => [label, y]), [['Market, "local"', 11], ['New\nline', 13]]);
  assert.equal(result.skipped, 1);
  assert.throws(() => csvDataset('Week,Spent\n"unclosed,32'), /CSV/);
  assert.throws(() => chartPoints({ x, y, type: 'bar' }, csvDataset('Label,Cost\nMon,10')), /column is missing/);
});

test('visible CSV charts share reads, redraw when rows are added, and recover after file removal', async () => {
  let stamp = 'initial';
  let contents = 'Week,Spent\nJun 1,42';
  let alive = true;
  let received = 0;
  const vault = { async readChartCsv(path, previous) {
    assert.equal(path, 'Budget/weekly.csv');
    if (contents === null) throw new Error('Missing CSV');
    if (previous !== stamp) return { stamp, text: contents };
  } };
  await new Promise((resolve, reject) => {
    const fail = (error) => { alive = false; clearTimeout(timeout); reject(error); };
    const timeout = setTimeout(() => fail(new Error('CSV updates timed out')), 2000);
    const chart = (state) => {
      try {
        received++;
        if (received <= 2) {
          assert.equal(state.data.rows.length, 1);
          if (received === 2) { stamp = 'edited'; contents += '\nJun 8,55'; }
        } else if (received <= 4) {
          assert.equal(state.data.rows.length, 2);
          if (received === 4) contents = null;
        } else if (received <= 6) {
          assert.equal(state.error, 'Missing CSV');
          if (received === 6) { stamp = 'restored'; contents = 'Week,Spent\nJun 8,55'; }
        } else {
          assert.deepEqual(state.data.rows, [['Jun 8', '55']]);
          if (received === 8) { alive = false; clearTimeout(timeout); resolve(); }
        }
      } catch (error) { fail(error); }
    };
    watchCsv(vault, 'Budget/weekly.csv', () => alive, chart, 5);
    watchCsv(vault, 'Budget/weekly.csv', () => alive, chart, 5);
  });
});

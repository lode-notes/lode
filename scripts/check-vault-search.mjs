import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  plugins: [svelte()],
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { parseSearch } = await server.ssrLoadModule('/src/lib/search-query.ts');
const { IndexedSearchDocument, locateSearchMatch, matchesSearchPath, searchMatchLabel, searchResultLinks } = await server.ssrLoadModule('/src/lib/vault-search.ts');
const { VaultSearchClient } = await server.ssrLoadModule('/src/lib/search-client.ts');
const { LinkResolver } = await server.ssrLoadModule('/src/lib/paths.ts');
const { noteAttachmentReferences } = await server.ssrLoadModule('/src/lib/markdown.ts');
const { bookmarkId, normalizeBookmarks } = await server.ssrLoadModule('/src/lib/bookmarks.ts');
const { clippedCaptionAt, transcriptPassages, transcriptMedia } = await server.ssrLoadModule('/src/lib/search-transcripts.ts');
const { SemanticVaultSearch } = await server.ssrLoadModule('/src/lib/search-semantic.ts');
const { runNoteJob } = await server.ssrLoadModule('/src/lib/note-analysis-jobs.ts');
const { NoteAnalysisClient } = await server.ssrLoadModule('/src/lib/note-analysis-client.ts');

function search(query, documents, matchCase = false) {
  const parsed = parseSearch(query);
  return documents.flatMap((entry) => {
    const doc = new IndexedSearchDocument(entry);
    const hit = parsed && doc.search(parsed, matchCase);
    return hit ? [doc.result(hit)] : [];
  });
}

test('lexical terms expand regular plurals without changing neighboring literal terms', () => {
  const docs = [{ path: 'Travel.md', source: 'bike bikes motorbike bikeshare Cities city boxes box' }];
  const words = query => search(query, docs).flatMap(hit => hit.matches.map(match => match.text));
  assert.deepEqual(words('lexical:bikes'), ['bike', 'bikes']);
  assert.deepEqual(words('lexical:(bike OR city OR boxes)'), ['bike', 'bikes', 'Cities', 'city', 'boxes', 'box']);
  assert.deepEqual(words('match-case:lexical:city'), ['city']);
  assert.deepEqual(words('lexical:bike content:boxes'), ['bike', 'bikes', 'boxes']);
  assert.deepEqual(words('lexical:"bike"'), ['bike', 'bike', 'bike', 'bike']);
  assert.deepEqual(words('lexical:/bike[s]/'), ['bikes', 'bikes']);
});

test('Arabic lexical matching preserves the marked source and UTF-16 offsets', () => {
  const source = '🚲 أَحْـمَدُ احمد واحمد مدرسة مدرسه';
  const docs = [{ path: 'Names.md', source }];
  const [{ matches }] = search('lexical:إحْمَد', docs);
  assert.deepEqual(matches.map(m => m.text), ['أَحْـمَدُ', 'احمد']);
  for (const match of matches) assert.equal(source.slice(match.from, match.to), match.text);
  assert.equal(search('lexical:مدرسة', docs)[0].matches.length, 2);
  assert.equal(search('إحْمَد', docs).length, 0);
});

test('clipped caption matches keep note offsets and link to the cue for that video', () => {
  const url = 'https://www.youtube.com/watch?v=abcdefghijk&t=83s';
  const source = `# Lecture\r\n\r\n- [1:23](<${url}> "Lode caption") A red dwarf star\r\n` +
    '- [1:27](<https://example.com/talk.webm#t=87> "Lode caption") Another dwarf star\r\n';
  const [{ matches: [first, second] }] = search('dwarf', [{ path: 'Lecture.md', source }]);
  assert.deepEqual([searchMatchLabel(first), searchMatchLabel(second)], ['1:23', '1:27']);
  assert.equal(first.before, 'A red ');
  assert.equal(source.slice(first.from, first.to), 'dwarf');
  assert.equal(clippedCaptionAt(source, source.indexOf('- ['), first.from, first.to).url, url);
  const [links] = search('abcdefghijk', [{ path: 'Lecture.md', source }]);
  assert.equal(links.matches[0].location, undefined);
  const blocked = '- [0:15](<file:///private> "Lode caption") dwarf';
  assert.equal(clippedCaptionAt(blocked, 0, blocked.indexOf('dwarf'), blocked.length), undefined);
});

test('line searches inside a task use only the part of the line in the task', () => {
  const fixture = [{ path: 'Tasks.md', source: '- [ ] Send invoice\n\n- [x] Save receipt' }];
  assert.equal(search('task-todo:line:(Send invoice)', fixture).length, 1);
  assert.equal(search('task-todo:line:"[ ]"', fixture).length, 0);
  assert.equal(search('task-todo:line:receipt', fixture).length, 0);
});

test('line search recognizes CRLF and CR in attachment text and preserves match offsets', () => {
  const text = 'Heading\r\nFirst line\rSecond line\r\nFooter';
  const fixture = [{ path: 'Manual.pdf', passages: [{ text, location: { kind: 'pdf', page: 2 } }] }];
  const [hit] = search('line:/^(First|Second) line$/', fixture);
  assert.deepEqual(hit.matches.map(({ line, from, to, after, location }) =>
    [line, text.slice(from, to), after, location.page]), [[2, 'First line', '', 2], [3, 'Second line', '', 2]]);
  const [partial] = search('content:First', fixture);
  assert.equal(partial.matches[0].after, ' line');
});

test('a long match at the former end of a note survives appended text', () => {
  const source = 'Invoice ' + 'details '.repeat(24) + 'total';
  const [{ matches: [match] }] = search('content:/Invoice.*total/', [{ path: 'A.md', source }]);
  assert.deepEqual(locateSearchMatch(source + '\nNew paragraph', match), { from: 0, to: source.length });
});

test('search result excerpts do not split emoji at their display limits', () => {
  const hit = 'a'.repeat(159) + '😀end';
  const source = '😀' + 'x'.repeat(95) + hit + 'y'.repeat(95) + '😀';
  const [{ matches: [match] }] = search('content:"' + hit + '"', [{ path: 'A.md', source }]);
  assert.equal(match.before, '…' + 'x'.repeat(95));
  assert.equal(match.text, 'a'.repeat(159) + '…');
  assert.equal(match.after, 'y'.repeat(95) + '…');
  assert.deepEqual(locateSearchMatch(source, match), { from: 97, to: 97 + hit.length });
});

test('Chinese, Japanese, and Korean words outrank repeated substrings without changing highlights', () => {
  for (const [query, whole, partial] of [
    ['大学', '我在大学学习', '他是大学生'],
    ['カナ', 'カナで書く', 'ここはカタカナです'],
    ['한국', '한국 문화', '한국어 수업'],
  ]) {
    const source = '前置き。'.repeat(30) + '🦊𠮷。' + whole;
    const documents = [
      { path: 'Partial.md', source: (partial + '\n').repeat(12) },
      { path: 'Whole.md', source },
      { path: `${query}.md`, source: '' },
    ];
    const [substring, word, title] = search(query, documents);
    assert.ok(title.score > word.score && word.score > substring.score, query);
    assert.equal(substring.matches.length, 12, query);
    const [match] = word.matches;
    assert.equal(match.text, query);
    assert.equal(match.from, source.indexOf(query));
    assert.deepEqual(locateSearchMatch(source, match), { from: match.from, to: match.from + query.length });
    assert.equal(search(`/${query}/`, documents)[1].score, 1, query);
  }
  assert.equal(search('茶', [{ path: 'Note.md', source: '抹茶を飲む' }])[0].matches[0].text, '茶');
});

const docs = [
  { path: 'Projects/Atlas.md', aliases: ['Blue map'], tags: ['work/atlas'],
    source: '---\nstatus: Active\ndue: 2026-04-12\neffort: 4\nowner:\nslots: []\nlabels: [client, review]\n---\n# Plan\nReview the launch schedule.\n\n- [ ] Send invoice\n- [x] Call sponsor\n\n## Summary\nAtlas rocks. NASA data.\n' },
  { path: 'Projects/Draft.md', tags: ['workshop'],
    source: '# Draft\nLaunch notes from an old review.\n\nArchive plan.\n' },
  { path: 'Reference/Atlas notes.md', source: '# Atlas\nNew review for next month\n' },
  { path: 'Projects/Reference.pdf' },
];
const paths = (query, matchCase = false) => search(query, docs, matchCase).map(({ path }) => path);

test('quoted search keys preserve spaces in YAML property names', () => {
  const fixture = [{ path: 'Props.md', source: '---\n" status ": Ready\nstatus: Pending\n---\n' }];
  assert.equal(search('[" status ":Ready] [ status :Pending]', fixture).length, 1);
  assert.equal(search('[" status ":Pending]', fixture).length, 0);
});

test('project search rejects impossible calendar dates in ordered property comparisons', () => {
  const fixture = [
    { path: 'Invalid.md', source: '---\ndue: 2026-02-30\n---\n' },
    { path: 'Valid.md', source: '---\ndue: 2024-02-29T23:00:00-05:00\n---\n' },
  ];
  assert.deepEqual(search('[due:>=2024-02-29]', fixture).map(({ path }) => path), ['Valid.md']);
  assert.deepEqual(search('[due:<2024-02-30]', fixture), []);
  assert.deepEqual(search('[due:"2026-02-30"]', fixture).map(({ path }) => path), ['Invalid.md']);
});

test('search matches nested Unicode tags when case folding expands the parent name', () => {
  const source = '# Note\n\n#İ/next';
  const entry = { path: 'Note.md', source, tags: ['İ/next'] };
  assert.equal(search('tag:#i\u0307', [entry]).length, 1);
  assert.equal(search('tag:#i\u0307', [entry], true).length, 0);
  assert.equal(search('tag:"#i\u0307"', [entry]).length, 0);
  const blocks = new IndexedSearchDocument(entry);
  assert.equal(blocks.searchBlocks(parseSearch('#i\u0307'), false).length, 1);
});

test('transcript parsing distinguishes cue identifiers from format headers', () => {
  const vtt = 'WEBVTT\n\nNOTE comment\n00:00.000 --> 00:01.000\nSkip this\n\n' +
    'WEBVTT recording\n00:02.000 --> 00:03.000\nFirst cue\n\nSTYLE intro\n00:04.000 --> 00:05.000\nSecond cue';
  assert.deepEqual(transcriptPassages(vtt).map(({ text }) => text), ['First cue', 'Second cue']);
  const srt = 'NOTE\n00:00:02,000 --> 00:00:03,000\nThird cue';
  assert.deepEqual(transcriptPassages(srt).map(({ text }) => text), ['Third cue']);
});

test('transcript indexing preserves literal angle brackets and removes cue markup', () => {
  const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000\n<v Speaker><c.math>1 < 2 and 3 > 2</c> <00:01.500><i>yes</i>';
  assert.deepEqual(transcriptPassages(vtt).map(({ text }) => text), ['1 < 2 and 3 > 2 yes']);
  const srt = '1\n00:00:01,000 --> 00:00:02,000\n<font color="red">Keep <filename> <b>here</b></font>';
  assert.deepEqual(transcriptPassages(srt).map(({ text }) => text), ['Keep <filename> here']);
});

test('transcript pairing recognizes case and Unicode variants without guessing between recordings', () => {
  const recording = 'Audio/Café.MP4';
  assert.equal(transcriptMedia('audio/Cafe\u0301.mp4.vtt', [recording]), recording);
  assert.equal(transcriptMedia('Audio/café.srt', [recording]), recording);
  assert.equal(transcriptMedia('Audio/café.srt', [recording, 'Audio/Cafe\u0301.wav']), undefined);
  assert.equal(transcriptMedia('Audio/Café.MP4.srt', [recording, 'Audio/CAFÉ.mp4']), recording);
});

test('a transcript with a bare stem pairs only when it is unique across case and Unicode variants', () => {
  const wav = 'Audio/Café.wav';
  const mp4 = 'Audio/CAFE\u0301.mp4';
  assert.equal(transcriptMedia('Audio/Café.vtt', [wav, mp4]), undefined);
  assert.equal(transcriptMedia('Audio/Café.wav.vtt', [wav, mp4]), wav);
});

test('regular expressions with explicit flags preserve their case behavior', () => {
  assert.deepEqual(paths('content:/nasa/u'), []);
  assert.deepEqual(paths('content:/NASA/u'), ['Projects/Atlas.md']);
  assert.deepEqual(paths('content:/nasa/'), ['Projects/Atlas.md']);
  assert.deepEqual(paths('content:/nasa/iu', true), ['Projects/Atlas.md']);
});

test('scoped search keeps excerpts when another line matches only an exclusion', () => {
  const [result] = search('line:(launch OR -draft)', [{ path: 'Meeting.md', source: 'Metadata\nlaunch draft' }]);
  assert.deepEqual(result.matches.map(({ text, line }) => [text, line]), [['launch', 2]]);
});

test('the search client publishes corpus changes before another query and reuses the synced snapshot', async (t) => {
  const sent = [];
  class SearchWorker extends EventTarget {
    postMessage(request) {
      sent.push(request);
      if (request.type === 'search') {
        this.dispatchEvent(new MessageEvent('message', { data: { id: request.id, type: 'result', page: { paths: [], results: [] } } }));
      }
    }
    terminate() {}
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: SearchWorker });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'Worker', descriptor);
    else delete globalThis.Worker;
  });
  const client = new VaultSearchClient();
  const options = { query: 'Example', matchCase: false, limit: 10, offset: 0, sort: 'relevance', excludedFolders: [] };
  const initial = { path: 'Example.md', source: 'Example', tags: ['old'], aliases: ['Before'], links: [{ target: 'Old', wiki: true }] };
  const tagUpdate = { ...initial, tags: ['new'] };
  const aliasUpdate = { ...tagUpdate, aliases: ['After'] };
  const linkUpdate = { ...aliasUpdate, links: [{ target: 'New', wiki: true }] };
  const unchanged = { path: 'Unchanged.md', source: 'Elsewhere' };
  const removed = { path: 'Removed.md', source: 'Old text' };
  const signal = new AbortController().signal;
  const snapshot = [linkUpdate, unchanged];
  let scans = 0;
  snapshot[Symbol.iterator] = function () {
    scans++;
    return Array.prototype[Symbol.iterator].call(this);
  };
  await client.run([initial, unchanged, removed], options, signal);
  client.updateCorpus([tagUpdate, unchanged, removed]);
  client.updateCorpus([aliasUpdate, unchanged, removed]);
  client.updateCorpus(snapshot);
  assert.deepEqual(sent.filter(({ type }) => type === 'sync').map(({ remove, upsert }) => [remove, upsert]), [
    [[], [initial, unchanged, removed]], [[], [tagUpdate]], [[], [aliasUpdate]], [[removed.path], [linkUpdate]],
  ]);
  await client.run(snapshot, options, signal);
  await client.run(snapshot, { ...options, query: 'other' }, signal);
  assert.equal(scans, 1);
  assert.deepEqual(sent.slice(-2).map(({ type }) => type), ['search', 'search']);
});

test('the search worker pages cached rankings and invalidates them when the index changes', async (t) => {
  let receive;
  let respond;
  t.mock.method(IndexedSearchDocument.prototype, 'search');
  const searchBlocks = t.mock.method(IndexedSearchDocument.prototype, 'searchBlocks');
  const previousListener = Object.getOwnPropertyDescriptor(globalThis, 'addEventListener');
  const previousPost = Object.getOwnPropertyDescriptor(globalThis, 'postMessage');
  Object.defineProperty(globalThis, 'addEventListener', { configurable: true, value: (_, listener) => { receive = listener; } });
  Object.defineProperty(globalThis, 'postMessage', { configurable: true, value: (response) => {
    if (response.type !== 'progress') respond(response);
  } });
  t.after(() => {
    if (previousListener) Object.defineProperty(globalThis, 'addEventListener', previousListener);
    else delete globalThis.addEventListener;
    if (previousPost) Object.defineProperty(globalThis, 'postMessage', previousPost);
    else delete globalThis.postMessage;
  });
  await server.ssrLoadModule('/src/lib/search-worker.ts');
  const sync = (upsert) => receive({ data: { type: 'sync', remove: [], upsert } });
  const request = (data) => new Promise((resolve) => { respond = resolve; receive({ data }); });
  const query = { type: 'search', query: 'needle', matchCase: false, sort: 'name', excludedFolders: [], offset: 0, limit: 1 };
  sync(['A.md', 'B.md', 'C.md'].map((path) => ({ path, source: 'needle' })));
  const first = (await request({ ...query, id: 1 })).page;
  assert.deepEqual(first.paths, ['A.md', 'B.md', 'C.md']);
  assert.deepEqual(first.results.map(({ path }) => path), ['A.md']);
  const next = (await request({ type: 'page', id: 2, ranking: first.ranking, offset: 1, limit: 2 })).page;
  assert.deepEqual(next.paths, []);
  assert.deepEqual(next.results.map(({ path }) => path), ['B.md', 'C.md']);
  const cached = (await request({ ...query, id: 3, offset: 1, limit: 2 })).page;
  assert.equal(cached.ranking, first.ranking);
  assert.equal(IndexedSearchDocument.prototype.search.mock.callCount(), 3);

  sync([{ path: 'A.md', source: 'new text' }]);
  const expired = (await request({ type: 'page', id: 4, ranking: first.ranking, offset: 1, limit: 2 })).page;
  assert.equal(expired.ranking, undefined);
  const refreshed = (await request({ ...query, id: 5 })).page;
  assert.deepEqual(refreshed.paths, ['B.md', 'C.md']);
  assert.equal(IndexedSearchDocument.prototype.search.mock.callCount(), 6);
  const reversed = (await request({ ...query, id: 6, sort: 'name-desc' })).page;
  assert.deepEqual(reversed.paths, ['C.md', 'B.md']);

  sync([{ path: 'A.md', source: 'needle one\n\nneedle two' }]);
  const blockQuery = { ...query, mode: 'blocks' };
  const blocks = (await request({ ...blockQuery, id: 7 })).page;
  assert.equal(blocks.totalBlocks, 4);
  assert.deepEqual(blocks.paths, ['A.md', 'B.md', 'C.md']);
  assert.deepEqual(blocks.results.map(({ matches }) => matches[0].text), ['needle one']);
  const more = (await request({ type: 'page', id: 8, ranking: blocks.ranking, offset: 1, limit: 2 })).page;
  assert.equal(more.totalBlocks, 4);
  assert.deepEqual(more.results.map(({ path, matches }) => [path, matches[0].text]), [['A.md', 'needle two'], ['B.md', 'needle']]);
  const dated = { ...query, sort: 'created-new', dates: [['A.md', 1], ['C.md', 2]] };
  assert.deepEqual((await request({ ...dated, id: 9 })).page.paths, ['C.md', 'A.md', 'B.md']);
  assert.deepEqual((await request({ ...dated, id: 10, dates: [['A.md', 3], ['C.md', 2]] })).page.paths, ['A.md', 'C.md', 'B.md']);
  assert.equal((await request({ ...blockQuery, id: 11, limit: 4 })).page.ranking, blocks.ranking);
  assert.equal(searchBlocks.mock.callCount(), 3);

  receive({ data: { type: 'sync', remove: ['A.md'], upsert: [] } });
  assert.equal((await request({ type: 'page', id: 12, ranking: blocks.ranking, offset: 1, limit: 2 })).page.ranking, undefined);
  assert.equal((await request({ ...blockQuery, id: 13 })).page.totalBlocks, 2);

  sync([
    { path: 'Sources/A.md', source: 'Unread', links: [{ target: 'C', wiki: true }] },
    { path: 'Sources/B.md', source: 'unread' },
    { path: 'Hidden/Source.md', source: 'Unread' },
    { path: 'Ref.md', source: 'needle', links: [{ target: 'Sources/A', wiki: true }] },
    { path: 'Other ref.md', source: 'needle', links: [{ target: 'Hidden/Source', wiki: true }] },
  ]);
  const savedSearches = [
    { name: 'Unread Sources', query: 'content:Unread', matchCase: true },
    { name: 'Reading Dashboard', query: 'linksto:saved:"unread sources"', matchCase: false },
  ];
  let id = 13;
  const run = (text, options = {}) => request({ ...query, id: ++id, query: text, excludedFolders: ['Hidden'], savedSearches, ...options });
  assert.deepEqual((await run('saved:"Unread Sources"')).page.paths, ['Sources/A.md']);
  assert.deepEqual((await run('saved:"Reading Dashboard"')).page.paths, ['Ref.md']);
  assert.deepEqual((await run('linksfrom:saved:"Unread Sources"')).page.paths, ['C.md']);
  assert.deepEqual((await run('linksto:query:(path:Sources/ content:unread)')).page.paths, ['Ref.md']);
  assert.deepEqual((await run('linksto:query:(match-case:content:UNREAD)')).page.paths, []);
  assert.deepEqual((await run('saved:"Reading Dashboard" needle', { mode: 'blocks' })).page.paths, ['Ref.md']);
  assert.deepEqual((await run('linksfrom:saved:"Unread Sources"', { excludePath: 'Sources/A.md' })).page.paths, ['C.md']);
  assert.match((await run('-saved:"Missing"')).message, /Saved search not found: Missing/);
  const changed = [{ ...savedSearches[0], query: 'file:B.md' }, savedSearches[1]];
  assert.deepEqual((await run('saved:"Reading Dashboard"', { savedSearches: changed })).page.paths, []);
  const cyclic = [{ ...savedSearches[0], query: 'saved:"Reading Dashboard"' }, savedSearches[1]];
  assert.match((await run('saved:"Reading Dashboard"', { savedSearches: cyclic })).message, /Circular saved search/);
});

test('link and saved search completion replaces only the operand at the caret', async () => {
  const { searchCompletion } = await server.ssrLoadModule('/src/lib/search-completion.ts');
  const text = 'ext:md linksto:saved:"Unread" OR file:Index';
  const saved = searchCompletion(text, text.indexOf('Unread') + 3);
  assert.equal(saved.saved, true);
  assert.equal(saved.needle, 'unr');
  assert.equal(saved.insert('Unread "Articles"'), 'ext:md linksto:saved:"Unread \\"Articles\\"" OR file:Index');
  const path = searchCompletion('linksfrom:"Research/Re', 22);
  assert.equal(path.saved, false);
  assert.equal(path.insert('Research/Reading List.md'), 'linksfrom:"Research/Reading List.md"');
  for (const literal of ['"looking for saved:test', '[status:saved:test', 'content:/saved:test', 'https://example.com/saved:test']) {
    assert.equal(searchCompletion(literal, literal.length), undefined, literal);
  }
});

test('project search rejects an unreadable worker response and starts a fresh worker', async (t) => {
  const workers = [];
  class SearchWorker extends EventTarget {
    terminated = false;
    constructor() { super(); workers.push(this); }
    postMessage(request) {
      if (request.type === 'search' && workers.length > 1) {
        this.dispatchEvent(new MessageEvent('message', { data: { id: request.id, type: 'result', page: { paths: [], results: [] } } }));
      }
    }
    terminate() { this.terminated = true; }
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: SearchWorker });
  const client = new VaultSearchClient();
  t.after(() => {
    client.destroy();
    if (descriptor) Object.defineProperty(globalThis, 'Worker', descriptor);
    else delete globalThis.Worker;
  });
  const options = { query: 'Example', matchCase: false, limit: 10, offset: 0, sort: 'relevance', excludedFolders: [] };
  const run = () => client.run([], options, new AbortController().signal);
  const failure = assert.rejects(run(), /unreadable response/);
  workers[0].dispatchEvent(new MessageEvent('messageerror'));
  if (!workers[0].terminated) client.destroy();
  await failure;
  assert.deepEqual(await run(), { paths: [], results: [] });
  assert.equal(workers.length, 2);
});

test('closing a project cancels analysis queued for the workerless fallback', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: undefined });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'Worker', descriptor);
    else delete globalThis.Worker;
  });
  const client = new NoteAnalysisClient();
  const oldProject = client.analyze('# Old');
  client.stop();
  await assert.rejects(oldProject, { name: 'AbortError' });
  assert.deepEqual((await client.analyze('# New')).headings, ['New']);
});

test('copied search links resolve from another folder and support Markdown punctuation in filenames', () => {
  const results = ['Plan.md', 'Notes/Release #1.md', 'Notes/Agenda [Draft].md'];
  const from = 'Nested/Index.md';
  const resolver = new LinkResolver([...results, 'Nested/Plan.md', from]);
  const copied = searchResultLinks(results, resolver);
  assert.deepEqual(noteAttachmentReferences(copied).links.map((link) => resolver.resolve(from, link)), results);
});

test('combines Boolean expressions, phrases, glob and scope filters', () => {
  assert.deepEqual(paths('path:Projects/ file:*.md (launch OR "new review") -old'), ['Projects/Atlas.md']);
  assert.deepEqual(paths('path:Projects/ ext:pdf'), ['Projects/Reference.pdf']);
  assert.deepEqual(paths('tag:#work alias:"Blue map"'), ['Projects/Atlas.md']);
  assert.deepEqual(paths('tag:"#work"'), []);
  assert.deepEqual(paths('launch AND NOT (archive OR "new review")'), ['Projects/Atlas.md']);
  assert.deepEqual(paths('ignore-case:nasa', true), ['Projects/Atlas.md']);
  assert.deepEqual(paths('match-case:nasa'), []);
  assert.deepEqual(paths('content:/nasa/i', true), ['Projects/Atlas.md']);
});

test('exact folder and link filters match canonically equivalent Unicode paths', () => {
  const fixture = [{ path: 'Cafe\u0301/Notes.md' }];
  assert.equal(search('folder:"Café"', fixture, true).length, 1);
  assert.equal(search('folder:"CAFÉ"', fixture, true).length, 0);
  assert.equal(search('folder:"CAFÉ"', fixture).length, 1);
  assert.equal(matchesSearchPath(fixture[0].path, { kind: 'phrase', value: 'Café/Notes.md' }, true), true);
});

test('folder searches match the immediate parent, with a dot for the project root', () => {
  const files = ['Overview.md', 'Projects/Atlas.md', 'Projects/Active/Today.md'].map((path) => ({ path }));
  const result = (query) => search(query, files).map(({ path }) => path);
  assert.deepEqual(result('folder:projects'), ['Projects/Atlas.md']);
  assert.deepEqual(result('folder:"Projects/Active"'), ['Projects/Active/Today.md']);
  assert.deepEqual(result('folder:.'), ['Overview.md']);
});

test('scopes text to Markdown structure and ignores checkbox syntax inside code', () => {
  assert.deepEqual(paths('section:(launch invoice) task-todo:invoice -task-done:invoice'), ['Projects/Atlas.md']);
  assert.deepEqual(paths('section:(invoice NASA)'), []);
  assert.deepEqual(paths('line:(review launch)'), ['Projects/Atlas.md', 'Projects/Draft.md']);
  assert.deepEqual(paths('block:(launch archive)'), []);
  assert.deepEqual(paths('heading:Summary task-done:sponsor'), ['Projects/Atlas.md']);
  const source = '> - [ ] Real task\n>   second line\n\n    - [ ] Indented example\n\n~~~md\n- [ ] Fenced example\n~~~\n';
  const fixture = [{ path: 'Tasks.md', source }];
  assert.equal(search('task-todo:(Real second)', fixture)[0].matches.length, 2);
  assert.deepEqual(search('task-todo:example', fixture), []);
});

test('returns distinct Markdown blocks with inline tags and source ranges', () => {
  const source = [
    '---', 'tags: [decision]', 'status: Ready', '---', '# Meeting #Decision', '',
    '😀 Approve launch #decision #decision', 'on Tuesday.', '',
    '- Review agenda', '  - Schedule follow-up #decision/next', '  - [ ] Send launch plan #decision',
    '- Postpone launch #decisions', '', 'Use `#decision` in your notes.', '',
    '```query-blocks', '#decision', '```', '', '~~~query', '#decision', '~~~', '',
    '```md', '#decision', '```',
  ].join('\n');
  const doc = new IndexedSearchDocument({ path: 'Meetings/Launch.md', source });
  const run = (query, offset = 0, limit = 20) => {
    const ranges = doc.searchBlocks(parseSearch(query), false);
    return { count: ranges.length, matches: doc.result({ ranges: ranges.slice(offset, offset + limit), score: 0 }).matches };
  };
  const { count, matches } = run('path:Meetings/ [status:Ready] #decision');
  assert.equal(count, 4);
  assert.deepEqual(matches.map(({ text }) => text), [
    '# Meeting #Decision', '😀 Approve launch #decision #decision\non Tuesday.',
    'Schedule follow-up #decision/next', '[ ] Send launch plan #decision',
  ]);
  assert.deepEqual(run('tag:#decision', 1, 2).matches, matches.slice(1, 3));
  assert.deepEqual(run('#decision launch Tuesday').matches, matches.slice(1, 2));
  assert.deepEqual(run('task-todo:launch #decision').matches, matches.slice(3));
  assert.equal(run('#decision agenda').count, 0);
  assert.equal(run('content:#decision').count, 7);
  assert.equal(run('match-case:tag:"#decision"').count, 2);
  const match = matches[1];
  assert.deepEqual(locateSearchMatch('Intro\n' + source, match), { from: match.from + 6, to: match.to + 6 });
  const attachment = new IndexedSearchDocument({ path: 'Manual.pdf', source });
  assert.equal(attachment.searchBlocks(parseSearch('#decision'), false).length, 0);
});

test('plugin Markdown shares literal payloads and keeps search matches in source coordinates', () => {
  const markdownSyntax = [{ name: 'example.plugin/term', style: 'highlight' }];
  const source = '# :example.plugin/term[Active <term>]\n\n`:example.plugin/term[code]`\n\n:other.plugin/term[other]';
  const fixture = [{ path: 'Terms.md', source, markdownSyntax }];
  const { matches: [match] } = search('syntax:"Active <term>"', fixture)[0];
  assert.equal(source.slice(match.from, match.to), 'Active <term>');
  assert.deepEqual(search('syntax:(code OR other)', fixture), []);
  assert.deepEqual(search('syntax:Active', [{ path: 'Terms.md', source }]), []);
  const { markup } = runNoteJob({ kind: 'render', source, interactiveTasks: false, syntax: markdownSyntax });
  assert.match(markup, /<mark>Active &lt;term&gt;<\/mark>/);
  assert.match(markup, /<code>:example\.plugin\/term\[code\]<\/code>/);
  assert.equal(runNoteJob({ kind: 'analyze', source, syntax: markdownSyntax }).analysis.headings[0], 'Active <term>');
});

test('syntax search finds registered block bodies and skips their fence arguments', () => {
  const markdownSyntax = [{ name: 'example.plugin/raw', body: 'literal' }, { name: 'example.plugin/rich', body: 'markdown' }];
  const source = 'Outside payload\n\n:::: example.plugin/raw ignored argument\nLiteral payload\n::::\n\n' +
    '::: example.plugin/rich\n**Markdown payload**\n:::\n';
  const fixture = [{ path: 'Blocks.md', source, markdownSyntax }];
  const { matches } = search('syntax:payload', fixture)[0];
  assert.deepEqual(matches.map(({ line, text }) => [line, text]), [[4, 'payload'], [8, 'payload']]);
  assert.deepEqual(search('syntax:"ignored argument"', fixture), []);
});

test('looks up YAML presence, null, arrays, values and ordered comparisons', () => {
  assert.deepEqual(paths('[status:(Draft OR Active)] [effort:<5 >=4] [due:>=2026-01-01] [owner:null] [labels:client review]'), ['Projects/Atlas.md']);
  assert.deepEqual(paths('[owner:""] OR [slots:null] OR [missing:null]'), []);
  assert.deepEqual(paths('[slots] [status:!=Draft]'), ['Projects/Atlas.md']);
  assert.deepEqual(paths('[due:>5] OR [effort:<2026-01-01]'), []);
  const fixture = [{ path: 'Props.md', source: '---\n"due date": 2026-04-12\nmixed: [11, true, word]\n---\nBody\n' }];
  assert.equal(search('["due date":<2027-01-01] [mixed:11 true]', fixture).length, 1);
});

test('property comparisons distinguish quoted null from a missing YAML value', () => {
  const fixture = [
    { path: 'Unset.md', source: '---\nowner: null\n---\n' },
    { path: 'Text.md', source: '---\nowner: "null"\n---\n' },
  ];
  const results = (query) => search(query, fixture).map(({ path }) => path);
  assert.deepEqual(results('[owner:=null]'), ['Unset.md']);
  assert.deepEqual(results('[owner:="null"]'), ['Text.md']);
  assert.deepEqual(results('[owner:!="null"]'), ['Unset.md']);
});

test('case-insensitive property search considers every matching YAML key', () => {
  const fixture = [{ path: 'Owners.md', source: '---\nowner: Alex\nOwner: Jules\n---\n' }];
  assert.equal(search('[owner:Jules]', fixture).length, 1);
  assert.equal(search('[owner:Jules]', fixture, true).length, 0);
  assert.equal(search('[Owner:Jules]', fixture, true).length, 1);
});

test('returns Unicode editor offsets and verifies stale snippets before jumping', () => {
  const original = '😀 start\nA+B a+b, done.';
  const [hit] = search('a+b', [{ path: 'Book.md', source: original }]);
  assert.deepEqual(hit.matches.map(({ from, to, text, line }) => ({ from, to, text, line })), [
    { from: 9, to: 12, text: 'A+B', line: 2 },
    { from: 13, to: 16, text: 'a+b', line: 2 },
  ]);
  assert.deepEqual(locateSearchMatch('new\n' + original, hit.matches[0]), { from: 13, to: 16 });
  assert.equal(locateSearchMatch(original.replace('A+B', 'other'), hit.matches[0]), undefined);
});

test('search relocation uses the end of a long match to disambiguate repeated starts', () => {
  const start = 'same start '.repeat(25);
  const matchText = start + 'original ending '.repeat(3);
  const original = matchText + '\n' + 'same trailing context '.repeat(3);
  const [result] = search(`"${matchText}"`, [{ path: 'Book.md', source: original }]);
  const [match] = result.matches;
  const inserted = start + 'a different ending '.repeat(3) + '\n';
  assert.deepEqual(locateSearchMatch(inserted + original, match), { from: inserted.length, to: inserted.length + matchText.length });
  assert.equal(locateSearchMatch(inserted + original + original, match), undefined);
});

test('returns attachment matches on their original pages and respects passage boundaries', () => {
  const fixture = [{ path: 'Reference.pdf', passages: [
    { text: 'First page ends with river', location: { kind: 'pdf', page: 1 } },
    { text: 'delta begins the scanned page', location: { kind: 'pdf', page: 4 } },
  ] }];
  const [hit] = search('ext:pdf content:(river delta)', fixture);
  assert.deepEqual(hit.matches.map(({ location, text }) => [location.page, text]), [[1, 'river'], [4, 'delta']]);
  assert.equal(hit.matches[0].after, '');
  assert.deepEqual(search('content:/river\\s+delta/', fixture), []);
  assert.deepEqual(search('block:delta', fixture), []);
});

test('searches transcript cues with their precise timestamps and pairs only unambiguous recordings', () => {
  const vtt = '\uFEFFWEBVTT\r\n\r\nNOTE private marker\r\n\r\nsecond\r\n01:03.125 --> 01:05.000 align:start\r\n<v Speaker>Map &amp; compass\r\n';
  const srt = '1\n01:02:03,500 --> 01:02:06,000\n<i>Trail report</i>\n\n2\n01:03:07,000 --> 01:03:01,000\nInvalid cue';
  const entries = [{ path: 'Audio/Interview.vtt', passages: transcriptPassages(vtt) },
    { path: 'Trail.wav.srt', passages: transcriptPassages(srt) }];
  const [interview] = search('"map & compass"', entries);
  assert.equal(interview.matches[0].location.seconds, 63.125);
  assert.equal(searchMatchLabel(interview.matches[0]), '1:03.125');
  assert.equal(searchMatchLabel(search('report', entries)[0].matches[0]), '1:02:03.500');
  assert.deepEqual(search('content:(invalid OR speaker OR private)', entries), []);
  assert.equal(transcriptMedia('Audio/Interview.vtt', ['Interview.wav', 'Audio/Interview.m4a']), 'Audio/Interview.m4a');
  assert.equal(transcriptMedia('Trail.wav.srt', ['Trail.wav', 'Trail.ogg']), 'Trail.wav');
  assert.equal(transcriptMedia('Trail.srt', ['Trail.wav', 'Trail.ogg']), undefined);
});

test('search results keep plugin attachment offsets relative to the matched passage', () => {
  const location = { kind: 'plugin', owner: 'example.reader', label: 'Chapter two', locator: 'chapter-two' };
  const [result] = search('needle', [{ path: 'Guide.epub', passages: [
    { text: 'First chapter', location: { ...location, locator: 'chapter-one' } },
    { text: 'A needle here', location },
  ] }]);
  assert.deepEqual(result.matches[0].location, { ...location, from: 2, to: 8 });
});

test('semantic search ranks passages without exact keywords and reuses only current visible vectors', async () => {
  const calls = [];
  let digest = 'first';
  const client = new SemanticVaultSearch(async (model, inputs) => {
    calls.push({ model, inputs });
    return { digest, embeddings: inputs.map((text) => /expired|replace|elephant/u.test(text) ? [0, 1] : [1, 0]) };
  });
  const fixture = [{ path: 'Note.md', source: 'Old elephant notes.' }, { path: 'Manual.pdf', passages: [
    { text: 'Find the correct thread settings.', location: { kind: 'pdf', page: 6 } },
    { text: 'These notes are expired.', location: { kind: 'pdf', page: 9 } },
  ] }, { path: 'Hidden/Personal.md', source: 'Secret text' }];
  const run = (docs = fixture) => client.run(docs, 'local', 'configure sewing', 20, ['Hidden'], new AbortController().signal, () => {});
  const first = await run();
  assert.deepEqual(first.paths, ['Manual.pdf']);
  assert.equal(first.results[0].matches[0].location.page, 6);
  assert.equal(first.results[0].matches[0].text, 'Find the correct thread settings.');
  assert.deepEqual(calls.map(({ inputs }) => inputs), [['configure sewing'], [
    'Old elephant notes.', 'Find the correct thread settings.', 'These notes are expired.',
  ]]);
  assert.deepEqual(await run(), first);
  assert.equal(calls.length, 3);
  const edited = [{ ...fixture[0], source: 'Reference for needles.' }, ...fixture.slice(1)];
  assert.deepEqual((await run(edited)).paths, ['Manual.pdf', 'Note.md']);
  assert.deepEqual(calls.at(-1).inputs, ['Reference for needles.']);
  digest = 'second';
  await run(edited);
  assert.equal(calls.at(-1).inputs.length, 3);
});

test('editing one Markdown paragraph reuses the others and updates their result offsets', async () => {
  const calls = [];
  const client = new SemanticVaultSearch(async (_model, inputs) => {
    calls.push(inputs);
    return { digest: 'fixture', embeddings: inputs.map((text) => text.startsWith('First') ? [0, 1] : [1, 0]) };
  });
  const tail = 'Keep this together.\r\nStill the same paragraph.';
  const run = (source) => client.run([{ path: 'Note.md', source }], 'local', 'query', 20, [],
    new AbortController().signal, () => {});
  await run(`First paragraph.\r\n \r\n${tail}`);
  const updated = `First paragraph with a longer edit.\r\n \r\n${tail}`;
  const { results } = await run(updated);

  assert.deepEqual(calls, [['query'], ['First paragraph.', tail], ['query'], ['First paragraph with a longer edit.']]);
  const [{ from, to }] = results[0].matches;
  assert.equal(from, updated.indexOf(tail));
  assert.equal(updated.slice(from, to), tail);
});

test('diagnoses incomplete syntax and bounds zero-width or very broad regex results', () => {
  for (const query of ['alpha OR', '(alpha', '[status:]', '/[a-z/', '"alpha', 'power:atlas', 'one )']) {
    assert.throws(() => parseSearch(query), Error, query);
  }
  const [hit] = search('/(?=a)/', [{ path: 'Broad.md', source: 'a'.repeat(150) }]);
  assert.equal(hit.matches.length, 100);
  assert.equal(hit.moreMatches, true);
  assert.equal(hit.matches[1].from, 1);
});

test('advanced bookmarks preserve case without colliding with old quick-switcher bookmarks', () => {
  const old = { kind: 'search', query: 'NASA', vault: null };
  const advanced = { ...old, mode: 'vault', matchCase: true };
  assert.notEqual(bookmarkId(old), bookmarkId(advanced));
  assert.notEqual(bookmarkId(advanced), bookmarkId({ ...advanced, query: 'nasa' }));
  assert.deepEqual(normalizeBookmarks([old, advanced]), [old, advanced]);
});

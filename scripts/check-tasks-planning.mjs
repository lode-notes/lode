import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { TaskIndex, scanTasks, applyTaskEdits, changeTaskStatus, editTaskDetails } = await server.ssrLoadModule('/src/plugins/tasks-planning/tasks.ts');
const { nextOccurrence, parseRepeat } = await server.ssrLoadModule('/src/plugins/tasks-planning/recurrence.ts');
const { taskEvents } = await server.ssrLoadModule('/src/plugins/tasks-planning/timeline.ts');

test('indexes nested and quoted Markdown tasks and ignores frontmatter, examples, and attachments', () => {
  const fence = String.fromCharCode(96).repeat(3);
  const source = '---\nexample: |\n  - [ ] YAML example\n---\n# Meeting\n\n' +
    '- [ ] Parent\n  - [x] Child\n\n> [!note]\n> 1. [ ] Follow up\n\n' +
    fence + '\n- [ ] Fenced example\n' + fence + '\n\n    - [ ] Indented example\n';
  const notes = [{ path: 'Notes/Meeting.md', source }, { path: 'Example.canvas', source: '- [ ] Ignore' }];
  const index = new TaskIndex();
  const tasks = index.read(notes);
  assert.deepEqual(tasks.map(({ title, checked }) => [title, checked]), [
    ['Parent', false], ['Child', true], ['Follow up', false],
  ]);
  assert.equal(index.read(notes)[2], tasks[2]);
  assert.deepEqual(index.read([]), []);
});

test('inbox actions toggle the exact checkbox without altering unrelated text', () => {
  const source = '# Project\n\n- [ ] Same\n- [ ] Same\n';
  const [, second] = scanTasks('Project.md', source);
  assert.equal(applyTaskEdits(source, changeTaskStatus(second, 'done', '2026-12-09')), '# Project\n\n- [ ] Same\n- [x] Same ✅ 2026-12-09\n');
  assert.equal(scanTasks('Project.md', '- [ ]\n')[0].title, '');
});

test('scheduling edits preserve Markdown, legacy inline fields, literal tokens, and the block ID', () => {
  const source = '- [ ] Review *draft* ' + String.fromCharCode(96) + '📅 2026-12-03' + String.fromCharCode(96) +
    ' [due:: 2026-12-15] [priority:: high] ^review\n';
  const [task] = scanTasks('Project.md', source);
  assert.equal(task.due, '2026-12-15');
  assert.equal(task.priority, 'high');
  assert.match(task.title, /📅 2026-12-03/u);
  const edited = editTaskDetails(task, { title: task.title, due: '2026-12-18', priority: 'low' });
  assert.equal(applyTaskEdits(source, edited), source.replace('[due:: 2026-12-15]', '[due:: 2026-12-18]').replace('[priority:: high]', '[priority:: low]'));
  const planned = applyTaskEdits(source, editTaskDetails(task, { ...task, scheduled: '2026-12-12' }));
  assert.match(planned, /\[scheduled:: 2026-12-12\] \^review/u);
  assert.equal(scanTasks('Project.md', planned)[0].due, '2026-12-15');
});

test('calendar and agenda distinguish date kinds and combine dates on the same day', () => {
  const tasks = scanTasks('Notes.md', '- [ ] A 📅 2026-12-15 ⏳ 2026-12-15\n- [ ] B 🛫 2026-12-16\n- [ ] Undated');
  assert.deepEqual(taskEvents(tasks, 'all').get('2026-12-15').map(({ kinds }) => kinds), [['Due', 'Scheduled']]);
  assert.equal(taskEvents(tasks, 'all').get('2026-12-16')[0].task.title, 'B');
  assert.equal(taskEvents(tasks, 'due').size, 1);
});

test('recurring completion keeps the old task and subtree, appends one successor, and handles reopening', () => {
  const source = '> - [ ] Review 🔁 every week 📅 2026-12-11 ⏳ 2026-12-09 ^review\n>   - [x] Read first draft\n> - [ ] An unrelated task\n';
  const [task] = scanTasks('Project.md', source);
  const after = applyTaskEdits(source, changeTaskStatus(task, 'done', '2026-12-10'));
  assert.match(after, /> - \[x\] Review.*✅ 2026-12-10.*\^review\n>   - \[x\] Read first draft\n> - \[ \] Review 🔁 every week 📅 2026-12-18 ⏳ 2026-12-16\n> - \[ \] An unrelated task\n/u);
  const [historical] = scanTasks('Project.md', after);
  const reopened = applyTaskEdits(after, changeTaskStatus(historical, 'todo', '2026-12-10'));
  const [again] = scanTasks('Project.md', reopened);
  assert.equal(scanTasks('Project.md', applyTaskEdits(reopened, changeTaskStatus(again, 'done', '2026-12-11'))).length, 4);
});

test('supports calendar dates, timing from completion, weekdays, and month-end schedules', () => {
  assert.deepEqual(nextOccurrence({ due: '2024-01-31', scheduled: '2024-01-29' }, 'every month on the last day', '2024-01-31'),
    { due: '2024-02-29', scheduled: '2024-02-27', start: undefined });
  assert.equal(nextOccurrence({ due: '2026-12-02' }, 'every 2 weeks when done', '2026-12-09').due, '2026-12-23');
  assert.equal(nextOccurrence({ due: '2026-12-11' }, 'every weekday', '2026-12-11').due, '2026-12-14');
  assert.equal(nextOccurrence({ due: '2026-12-14' }, 'every week on Monday and Wednesday', '2026-12-14').due, '2026-12-16');
  assert.equal(parseRepeat('every 0 days'), undefined);
  assert.throws(() => nextOccurrence({}, 'at random', '2026-12-09'), /unsupported/);
});

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null } });
after(() => server.close());
const { FlashcardIndex, flashcardEdit, prepareFlashcard } = await server.ssrLoadModule('/src/plugins/flashcards/cards.ts');
const { dueFlashcards, scheduleReview } = await server.ssrLoadModule('/src/plugins/flashcards/schedule.ts');

test('converts one Markdown line, preserving list syntax, block IDs, and the stable card ID', () => {
  const source = '# Chemistry\n\n- [ ] Symbol for sodium :: Na ^sodium  \n\nAnother line';
  const index = new FlashcardIndex();
  const from = source.indexOf('sodium');
  const draft = prepareFlashcard(source, { from, to: from + 1 });
  assert.deepEqual([draft.question, draft.answer], ['Symbol for sodium', 'Na']);
  const { insert, to } = flashcardEdit(draft, { question: 'Sodium :: what is the symbol?', answer: 'Na' });
  const saved = source.slice(0, draft.from) + insert + source.slice(to);
  assert.match(saved, /- \[ \] Sodium.*<!-- lode-card:.* --> \^sodium  \n/u);
  const [card] = index.read([{ path: 'Chemistry.md', source: saved }]).cards;
  assert.equal(card.question, 'Sodium :: what is the symbol?');
  assert.equal(card.answer, 'Na');
  const next = prepareFlashcard(saved, { from: draft.from, to: draft.from });
  const edited = flashcardEdit(next, { question: 'What is sodium’s symbol?', answer: 'Na' });
  assert.ok(edited.insert.includes(card.id));
  assert.equal(index.read([{ path: 'Renamed.md', source: edited.insert }]).cards[0].id, card.id);
});

test('ignores code and frontmatter, rejects multiline capture, and flags copied IDs with different text', () => {
  const draft = prepareFlashcard('Term :: Meaning', { from: 0, to: 0 });
  const { insert } = flashcardEdit(draft, draft);
  const source = '---\nname: ' + insert + '\n---\n```md\n' + insert + '\n```\n\n' + insert;
  const index = new FlashcardIndex();
  assert.equal(index.read([{ path: 'Note.md', source }]).cards.length, 1);
  assert.throws(() => prepareFlashcard(source, { from: 6, to: 6 }), /outside frontmatter/u);
  const insideCode = source.indexOf('```md') + 6;
  assert.throws(() => prepareFlashcard(source, { from: insideCode, to: insideCode }), /outside frontmatter/u);
  assert.throws(() => prepareFlashcard('First\nSecond', { from: 0, to: 8 }), /single line/u);
  const copies = index.read([{ path: 'Note.md', source: insert }, { path: 'Copy.md', source: insert.replace('Meaning', 'Different') }]);
  assert.deepEqual(copies, { cards: [], conflicts: 1 });
});

test('accepts prose that begins with inline code while ignoring markers inside code spans', () => {
  const draft = prepareFlashcard('`Na` :: Sodium', { from: 0, to: 0 });
  const { insert } = flashcardEdit(draft, draft);
  const index = new FlashcardIndex();
  assert.equal(index.read([{ path: 'Elements.md', source: insert }]).cards[0].answer, 'Sodium');
  const prose = 'Inside a code span: ``\n' + insert + '\n``';
  assert.equal(index.read([{ path: 'Elements.md', source: prose }]).cards.length, 0);
});

test('schedules difficult cards earlier and lists cards only once due', () => {
  const now = 1_800_000_000_000;
  const prior = scheduleReview('Good', undefined, now);
  const next = ['Again', 'Hard', 'Good', 'Easy'].map((rating) => scheduleReview(rating, prior, prior.dueAt));
  assert.ok(next.every((review, i) => !i || review.dueAt > next[i - 1].dueAt));
  assert.equal(next[0].interval, 10 * 60_000);
  assert.ok(scheduleReview('Good', prior, now, 'frequent').interval < scheduleReview('Good', prior, now, 'balanced').interval);
  assert.ok(scheduleReview('Good', prior, now, 'relaxed').interval > scheduleReview('Good', prior, now, 'balanced').interval);
  assert.equal(next[3].reviews, 2);
  const cards = [{ id: 'due', path: 'B.md', from: 0 }, { id: 'new', path: 'A.md', from: 0 }, { id: 'later', path: 'A.md', from: 1 }];
  const progress = new Map([['due', { ...prior, dueAt: now - 1 }], ['later', prior]]);
  assert.deepEqual(dueFlashcards(cards, progress, now).map(({ id }) => id), ['due', 'new']);
  assert.equal(dueFlashcards(cards, progress, prior.dueAt).length, 3);
});

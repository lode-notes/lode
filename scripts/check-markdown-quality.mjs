import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { formatMarkdown, lintMarkdown } = await server.ssrLoadModule('/src/lib/markdown-quality.ts');

test('lint reports skipped headings, mixed bullets, and removable whitespace by source position', () => {
  const source = '# First\n\n### Skipped \n\n> # Quoted\n\nSecond\n======\n\n## Here\n\n+ first\n  * nested\n\n- last\n';
  const issues = lintMarkdown(source);
  assert.deepEqual(issues.map(({ from, to }) => source.slice(from, to)), ['###', ' ', '*', '-']);
  assert.match(issues[0].message, /H1 to H3/);
  assert.match(issues[2].message, /first bullet \(\+\)/);
});

test('format previews exact changed lines and preserves syntax and mixed line endings', () => {
  const source = '\uFEFF---\r\ntitle: Example  \r\n---\r\n# Heading \n\n' +
    '+ [ ] parent\r\n  * child\n\n> + quoted\r\n\n1. Ordered\n\n' +
    'First line  \r\nsecond line \n\n```md\n+ fenced  \n```\n\n    + indented  \n\n' +
    '%%\n+ comment  \n%%\n\n$$\n+ math  \n$$\n\n<div>\n+ html  \n</div>\n\n' +
    'inline `a  \nb`\n\n+ - -\n';
  const result = formatMarkdown(source, { bullet: '-', trimTrailing: true });
  assert.equal(result.markdown, source.replace('# Heading ', '# Heading').replace('+ [ ] parent', '- [ ] parent')
    .replace('* child', '- child').replace('> + quoted', '> - quoted').replace('second line ', 'second line'));
  assert.deepEqual(result.lines.map(({ line, before, after }) => [line, before, after]), [
    [4, '# Heading ', '# Heading'], [6, '+ [ ] parent', '- [ ] parent'], [7, '  * child', '  - child'],
    [9, '> + quoted', '> - quoted'], [14, 'second line ', 'second line'],
  ]);
  assert.deepEqual(formatMarkdown(result.markdown, { bullet: '-', trimTrailing: true }).lines, []);
});

test('format options work separately and preserve notes with classic Mac line endings', () => {
  const source = '+ First \r- Second\r';
  assert.equal(formatMarkdown(source, { bullet: '*', trimTrailing: false }).markdown, '* First \r* Second\r');
  assert.equal(formatMarkdown(source, { bullet: '', trimTrailing: true }).markdown, '+ First\r- Second\r');
});

test('bullet formatting avoids creating thematic breaks while keeping literal punctuation', () => {
  const source = '- + -\n\n+ Literal ---\n';
  assert.equal(formatMarkdown(source, { bullet: '-', trimTrailing: false }).markdown, '- + -\n\n- Literal ---\n');
});

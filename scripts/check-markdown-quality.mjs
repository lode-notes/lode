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
const { noteMetadata, renderMarkdownMarkup } = await server.ssrLoadModule('/src/lib/markdown.ts');
const { markdownWithPluginSyntax } = await server.ssrLoadModule('/src/lib/markdown-syntax.ts');
const { withMarkdownSerializers, withMarkdownSyntax } = await server.ssrLoadModule('/src/lib/plugin-markdown.ts');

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

test('plugin block grammar preserves literal bodies and renders nested Markdown tasks at source offsets', () => {
  const rules = [{ name: 'example.blocks/card', body: 'markdown' }, { name: 'other.blocks/query', body: 'literal' }];
  const source = ['Before', ':::: example.blocks/card', '+ [ ] Task', '', '::: other.blocks/query', '+ literal  ', ':::', '::::', 'After'].join('\n');
  const tree = markdownWithPluginSyntax(rules).language.parser.parse(source);
  const block = tree.topNode.getChild('PluginBlock');
  assert.equal(source.slice(block.from, block.to), source.slice(source.indexOf('::::'), source.lastIndexOf('\n')));
  assert.match(block.toString(), /PluginBlock\(PluginBlockFence,PluginBlockLiteral,PluginBlockFence\)/u);
  assert.equal(tree.topNode.lastChild.name, 'Paragraph');
  withMarkdownSyntax(rules, () => {
    const html = renderMarkdownMarkup(source, { interactiveTasks: true });
    assert.match(html, new RegExp(`data-task-offset="${source.indexOf('[ ]') + 1}"`, 'u'));
    assert.match(html, /<pre><code>\+ literal  <\/code><\/pre>/u);
    assert.match(html, /<p>After<\/p>/u);
    assert.equal(formatMarkdown(source, { bullet: '-', trimTrailing: true }).markdown, source.replace('+ [ ]', '- [ ]'));
    const fenced = '```markdown\n' + source + '\n```';
    assert.ok(!markdownWithPluginSyntax(rules).language.parser.parse(fenced).topNode.getChild('PluginBlock'));
    assert.match(renderMarkdownMarkup(fenced), /example\.blocks\/card/u);
  });
  assert.match(renderMarkdownMarkup(source), /example\.blocks\/card/u);
});

test('plugin inline Markdown preserves nested syntax and shares its range with CodeMirror', () => {
  const rules = [{ name: 'example.inline/rich', style: 'muted', body: 'markdown' }, { name: 'example.inline/old', style: 'highlight' }];
  const directive = String.raw`:example.inline/rich[**bold** and [link](target.md) \] :example.inline/old[*literal*]]`;
  const source = `Before ${directive} after.`;
  const parser = markdownWithPluginSyntax(rules).language.parser;
  const node = parser.parse(source).topNode.firstChild.getChild('PluginInline');
  assert.equal(source.slice(node.from, node.to), directive);
  assert.match(node.toString(), /StrongEmphasis.*Link.*PluginInline/u);
  assert.doesNotMatch(parser.parse('`' + directive + '`').toString(), /PluginInline/u);
  withMarkdownSyntax(rules, () => {
    const fallback = renderMarkdownMarkup(source);
    assert.match(fallback, /<small><strong>bold<\/strong> and <a [^>]*>link<\/a> \] <mark>\*literal\*<\/mark><\/small>/u);
    assert.deepEqual(noteMetadata(source).links, [{ target: 'target.md', wiki: false }]);
    const rendered = withMarkdownSerializers([{ kind: 'inline', name: rules[0].name, serialize: ({ text, html }) => {
      assert.equal(text, directive.slice(directive.indexOf('[') + 1, -1));
      return `<span class="custom-inline">${html}</span>`;
    } }], () => renderMarkdownMarkup(source));
    assert.match(rendered, /<span class="custom-inline"><small>/u);
    assert.equal(renderMarkdownMarkup(source), fallback);
    assert.match(renderMarkdownMarkup(':example.inline/rich[`]` and **bold**]'), /<small><code>\]<\/code> and <strong>bold<\/strong><\/small>/u);
    assert.doesNotMatch(renderMarkdownMarkup('`' + directive + '`'), /<small>/u);
    assert.doesNotMatch(renderMarkdownMarkup(':example.inline/rich[' + 'a'.repeat(1025) + ']'), /<small>/u);
  });
});

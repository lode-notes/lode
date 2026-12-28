import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { EditorState, Text } from '@codemirror/state';
import { EditorView, gutterLineClass } from '@codemirror/view';

const server = await createServer({
  configFile: false,
  plugins: [svelte({ configFile: false })],
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { formatMarkdown, lintMarkdown } = await server.ssrLoadModule('/src/lib/markdown-quality.ts');
const { noteMetadata, renderMarkdownMarkup, stripMarkdownFormatting } = await server.ssrLoadModule('/src/lib/markdown.ts');
const { markdownWithPluginSyntax } = await server.ssrLoadModule('/src/lib/markdown-syntax.ts');
const { livePreview, markdownEditor } = await server.ssrLoadModule('/src/lib/live-editor.ts');
const { withMarkdownSerializers, withMarkdownSyntax } = await server.ssrLoadModule('/src/lib/plugin-markdown.ts');
const { mentionOccurrences, mentionPattern, noteLinkRanges } = await server.ssrLoadModule('/src/lib/note-links.ts');

test('Live Preview reuses a frontmatter boundary for body edits and rechecks changed delimiters', (t) => {
  const snapshots = t.mock.method(Text.prototype, 'toString');
  const noop = () => {};
  const header = '\ufeff---\nkey: value\n# YAML comment\n...\n';
  let state = EditorState.create({ doc: header + '# Body\nText', extensions: [markdownEditor, livePreview(noop, noop, noop, noop, noop)] });
  const firstHeading = () => state.doc.lineAt(state.facet(gutterLineClass).find((set) => set.size).iter().from).text;
  assert.equal(firstHeading(), '# Body');

  state = state.update({ changes: { from: header.length, insert: 'Paragraph\n\n' } }).state;
  assert.equal(firstHeading(), '# Body');
  assert.equal(snapshots.mock.callCount(), 0);

  state = state.update({ changes: { from: header.length - 4, to: header.length } }).state;
  assert.equal(firstHeading(), '# YAML comment');
  state = state.update({ changes: { from: header.length - 4, insert: '---\n' } }).state;
  assert.equal(firstHeading(), '# Body');
});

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

test('layout rules preview inserted and removed lines while preserving protected blocks and original line endings', () => {
  const options = { bullet: '-', trimTrailing: true, spaceFrontmatter: true, spaceHeadings: true,
    spaceFences: true, collapseBlankLines: true, finalNewline: true };
  const source = '\ufeff---\r\ntitle: Layout  \r\n---\r\n# Heading \nBody\n\n\n' +
    '```\r\ncode  \r\n\r\n\r\nmore\r\n```\rBody[^note]\r\r' +
    '[^note]: Footnote\r\r\r  ## Footnote heading\r\r+ item';
  const expected = '\ufeff---\r\ntitle: Layout  \r\n---\r\n\r\n# Heading\n\nBody\n\n' +
    '```\r\ncode  \r\n\r\n\r\nmore\r\n```\r\rBody[^note]\r\r' +
    '[^note]: Footnote\r\r\r  ## Footnote heading\r\r- item\r';
  const result = formatMarkdown(source, options);
  assert.equal(result.markdown, expected);
  assert.deepEqual(result.lines, [
    { line: 4, after: '' }, { line: 4, before: '# Heading ', after: '# Heading' },
    { line: 5, after: '' }, { line: 7, before: '' }, { line: 14, after: '' },
    { line: 21, before: '+ item', after: '- item' }, { line: 21, finalNewline: true },
  ]);
  assert.deepEqual(formatMarkdown(expected, options).lines, []);
  assert.deepEqual(lintMarkdown(source.replace(/\r\n?/g, '\n'), options).map(({ message }) => message), [
    'Add a blank line after frontmatter.', 'Trailing whitespace.', 'Add a blank line next to this heading.',
    'Extra blank lines between Markdown blocks.', 'Add a blank line next to this fenced code block.',
    'Add a newline at the end of the note.',
  ]);
});

test('default fence language only labels untagged top-level fences and supports insertions at line ends', () => {
  const source = '```\r\ncode\n```\n\n~~~  \ncode\n~~~\n\n```mermaid\nx\n```\n\n> ```\n> code\n> ```\n\n```';
  const options = { bullet: '', trimTrailing: true, fenceLanguage: 'cpp', finalNewline: true };
  const expected = source.replace('```\r\n', '```cpp\r\n').replace('~~~  ', '~~~cpp  ') + 'cpp\n';
  assert.equal(formatMarkdown(source, options).markdown, expected);
  assert.equal(formatMarkdown(source, { ...options, fenceLanguage: 'foo\nbar', finalNewline: false }).markdown, source);
  assert.deepEqual(formatMarkdown(expected, options).lines, []);
  assert.deepEqual(formatMarkdown('\ufeff', options).lines, []);
  assert.equal(formatMarkdown('---\rtitle: Note\r---', options).markdown, '---\rtitle: Note\r---\r');
});

test('text attributes render inline Markdown and keep styled links in the project index', () => {
  const link = '[Next **note**](<Folder/Next note.md> "Continue"){#FF5733,u,SC}';
  const source = '# [Styled heading]{green}\n\n' +
    '[Hello]{ red, u, BG:yellow, size:18, sc }, [Important]{red,bold}, [Aside]{italic}, H[2]{sub}O, x[2]{sup,red}, ~~struck~~.\n\n' +
    link + '\n\n' + String.raw`[*Emphasis* and \] and \[ and ` + '`code]`]{darkslategrey}';
  const html = renderMarkdownMarkup(source);
  assert.match(html, /data-heading="styled-heading"/u);
  assert.match(html, /style="color: red; background-color: yellow; font-size: 18px"><u><span class="smallcaps"[^>]*>Hello<\/span><\/u>/u);
  assert.match(html, /<strong>Important<\/strong>.*<em>Aside<\/em>.*H<sub>2<\/sub>O.*color: red"><sup>2<\/sup>.*<del>struck<\/del>/u);
  assert.match(html, /data-target="Folder\/Next note.md"[^>]*><span [^>]*style="color: #ff5733"><u><span class="smallcaps"[^>]*>Next <strong>note<\/strong><\/span><\/u><\/span><\/a>/u);
  assert.match(html, /<em>Emphasis<\/em> and \] and \[ and <code>code\]<\/code>/u);
  assert.deepEqual(noteMetadata(source).links, [{ target: 'Folder/Next note.md', wiki: false }]);
  assert.deepEqual(noteLinkRanges(source).map(({ from, to }) => source.slice(from, to)), [link.slice(0, link.lastIndexOf('{'))]);
  assert.equal(mentionOccurrences('Example.md', '[red]{red}', mentionPattern(['red'])).length, 1);
  assert.equal(stripMarkdownFormatting(`[Hello]{green} ${link} ~~world~~`), 'Hello Next note world');

  const parser = markdownWithPluginSyntax().language.parser;
  assert.match(parser.parse(source).toString(), /TextAttributes\(Link\(LinkMark,StrongEmphasis/u);
  assert.match(parser.parse('~~[x]{red}~~').toString(), /Strikethrough\(StrikethroughMark,TextAttributes/u);
  assert.match(renderMarkdownMarkup('~~[x]{red}~~'), /<del><span [^>]+>x<\/span><\/del>/u);
  assert.match(renderMarkdownMarkup('*before [a*]{red} after*'), /<em>before <span [^>]+>a\*<\/span> after<\/em>/u);
  assert.match(renderMarkdownMarkup('*before [a*]{unknown} after*'), /<em>before \[a\*\]\{unknown\} after<\/em>/u);
  assert.match(renderMarkdownMarkup('[x]{green,red,size:1,size:512,sup,sub,bg:#abcd}'), /color: red; background-color: #abcd; font-size: 512px"><sub>x<\/sub>/u);
  assert.equal(renderMarkdownMarkup('[x]{red,smallcaps}'), renderMarkdownMarkup('[x]{red,sc}'));
});

test('unknown or unsafe text attributes remain literal and code, images, and wiki links retain their syntax', () => {
  const unsafe = '[<img src=x onerror=alert(1)>]{red,bg:url(evil)}';
  const source = [
    '[*keep me*]{red,unknown}', '[keep link](Next.md){u,custom}', '[keep size]{size:0}', '[keep color]{#12345}',
    '[keep comma]{red,}', unsafe, '`[keep code]{red}`', '```md\n[keep fence]{red}\n```', '![photo](a.png){pink}',
    '[[Next]]{red}', String.raw`\[escaped]{red}`, '[split\nlabel]{red}',
  ].join('\n\n');
  const html = renderMarkdownMarkup(source);
  assert.doesNotMatch(html, /data-lode-text-style|<em>|<img/u);
  assert.match(html, /\[\*keep me\*\]\{red,unknown\}/u);
  assert.match(html, /\[keep link\]\(Next\.md\)\{u,custom\}/u);
  assert.match(html, /\[&lt;img src=x onerror=alert\(1\)&gt;\]\{red,bg:url\(evil\)\}/u);
  assert.match(html, /<code>\[keep code\]\{red\}<\/code>/u);
  assert.match(html, /data-kind="image">photo<\/span>\{pink\}/u);
  assert.match(html, /data-kind="wiki">Next<\/a>\{red\}/u);
  assert.deepEqual(noteMetadata(source).links, [{ target: 'Next', wiki: true }]);
  const tree = markdownWithPluginSyntax().language.parser.parse(source).toString();
  assert.equal(tree.match(/LiteralTextAttributes/gu)?.length, 6);
  assert.doesNotMatch(tree, /\bTextAttributes\(/u);
});

test('ruby annotations share syntax across Markdown renderers and preserve the base text in headings', () => {
  const source = '# **{ 漢字 | かんじ }**\n\n{汉|hàn}{字|zì} {привет|privet} {مَرْحَبًا|marḥaban}\n\n' +
    String.raw`*before {A\|B*|<reading>} after*` + '\n\n| Reading |\n| --- |\n| {語\\|ご} |';
  const html = renderMarkdownMarkup(source);
  assert.match(html, /data-heading="漢字"><strong><ruby><bdi>漢字<\/bdi><rp>\(<\/rp><rt dir="auto">かんじ<\/rt>/u);
  assert.match(html, /<em>before <ruby><bdi>A\|B\*<\/bdi>.*&lt;reading&gt;.* after<\/em>/u);
  assert.match(html, /<td><ruby><bdi>語<\/bdi>.*<rt dir="auto">ご<\/rt>/u);
  assert.equal(html.match(/<ruby>/gu)?.length, 7);
  assert.equal(stripMarkdownFormatting('{привет|privet}'), 'привет');
  const tree = markdownEditor.language.parser.parse(source).toString();
  assert.match(tree, /StrongEmphasis\(EmphasisMark,Ruby,EmphasisMark\)/u);
  assert.match(tree, /Emphasis\(EmphasisMark,Ruby,EmphasisMark\)/u);
});

test('ruby syntax leaves code, escaped braces, empty fields, and template fields alone', () => {
  const source = [
    'Literal \\{漢字|かんじ}', '`{漢字|かんじ}`', '```text\n{漢字|かんじ}\n```',
    '{ |a} {b| } {a|b|c}', '{first\n|second}', '{{prompt:Word|default}}',
  ].join('\n\n');
  const html = renderMarkdownMarkup(source);
  assert.doesNotMatch(html, /<ruby>/u);
  assert.match(html, /<code>\{漢字\|かんじ\}<\/code>/u);
  assert.doesNotMatch(markdownEditor.language.parser.parse(source).toString(), /\bRuby\b/u);
});

test('standalone image alignment preserves image syntax and locates each occurrence', () => {
  const image = '![A photo](photo.png "Title")';
  const wiki = '![[photo.png|320x200]]';
  const source = ['---', 'title: Photos', '---', image, '', '> ' + image + '{align=left}', '',
    wiki + '{align=right}', '', 'Text ' + image + '{align=center}', '', image + '{align=invalid}'].join('\r\n');
  const html = renderMarkdownMarkup(source, { interactiveTasks: true });
  assert.deepEqual([...html.matchAll(/<div class="inline-image"[^>]*data-image-offset="(\d+)"[^>]*>/g)]
    .map((match) => [Number(match[1]), /data-image-alignment="(\w+)"/.exec(match[0])?.[1]]), [
    [source.indexOf(image) + image.length, undefined],
    [source.indexOf(image, source.indexOf(image) + 1) + image.length, 'left'],
    [source.indexOf(wiki) + wiki.length, 'right'],
  ]);
  assert.match(html, /data-image-alignment="right"[^>]*>320x200<\/div>/);
  assert.match(html, /<\/span>\{align=center\}/);
  assert.match(html, /<\/span>\{align=invalid\}/);
});

test('Live Preview renders an aligned image as a block', () => {
  const noop = () => {};
  const doc = '# Photos\n\n![[photo.png|320]]{align=center}\n';
  const state = EditorState.create({ doc, extensions: [markdownEditor, livePreview(noop, noop, noop, noop, noop)] });
  const blocks = state.facet(EditorView.decorations).filter((value) => typeof value !== 'function');
  const widgets = blocks.flatMap((block) => {
    const result = [];
    block.between(0, doc.length, (from, to, decoration) => {
      if (decoration.spec.block && decoration.spec.widget) result.push(doc.slice(from, to));
    });
    return result;
  });
  assert.ok(widgets.includes('![[photo.png|320]]{align=center}'));
});

test('export text-style ranges distinguish inline styles from literal Markdown', async () => {
  const { officialExportAccess } = await server.ssrLoadModule('/src/lib/plugin-export.ts');
  const { document } = officialExportAccess({}, {}, () => true, [], () => {}, () => {});

  const styles = [
    '[Small caps]{SC}, [Underline]{u}, and [Legacy]{smallcaps}.',
    '[Read *more* [@lode]]{u,sc,red,bg:yellow,size:18}.',
    '[Read **more**](<notes/example file.md> "Title"){u,sc}.',
    '[Outer [inner]{sc}]{u}.',
  ];
  const literal = [
    '', '`[Code]{sc}` and \\[Escaped]{u}.', '', '```md', '[Fenced]{sc}', '```', '', '    [Indented]{u}',
    '', '![Image](photo.png){u} [[Wiki]]{sc} [Unknown]{u,unknown} [Pandoc]{.underline}',
  ];
  const markdown = [...styles, ...literal].join('\r\n');
  const { source, ranges } = document.textStyleRanges(markdown);
  assert.equal(source, [...styles, ...literal].join('\n'));
  assert.deepEqual(ranges.map(({ from, to }) => source.slice(from, to)), [
    '{SC}', '{u}', '{smallcaps}', '{u,sc,red,bg:yellow,size:18}', '{u,sc}', '{u}', '{sc}',
  ]);
  const withLink = ranges.find(({ link }) => link);
  assert.equal(source.slice(withLink.link.from, withLink.link.to), 'Read **more**');
  assert.equal(ranges[3].appearance, 'color: red; background-color: yellow; font-size: 18px');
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

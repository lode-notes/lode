import type { MarkdownConfig } from '@lezer/markdown';
import { parser as commonmark } from '@lezer/markdown';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { wikiSyntax } from './markdown';
import { dateMention } from './local-date';
import { frontmatter } from './frontmatter';
import { displayMathDelimiter, inlineMathAt, singleLineMath } from './markdown-math';
import { highlightSyntax, inlineCommentSyntax } from './markdown-obsidian';
import { rubyAt } from './markdown-ruby';
import { noteTagSyntax } from './note-tags';
import { textAttributeLabelEnd, textAttributeSuffixAt } from './markdown-text-attributes';
import { emptyMarkdownSyntax, pluginMarkdownConfig } from './plugin-markdown';
import type { MarkdownSyntaxRule } from './plugin-markdown';

const lodeSyntax = {
    defineNodes: ['WikiLink', 'WikiImage', 'ObsidianHighlight', 'ObsidianInlineComment', 'InlineMath', 'Ruby', 'DateMention',
      'TextAttributes', 'TextAttributeLabel', 'TextAttributeSuffix', 'LiteralTextAttributes',
      { name: 'ObsidianBlockComment', block: true }, { name: 'DisplayMath', block: true }],
    parseBlock: [{
      name: 'ObsidianBlockComment',
      endLeaf: (context, line) => context.depth === 1 && line.indent < 4 && line.text.startsWith('%%', line.pos),
      parse(context, line) {
        if (context.depth !== 1 || line.indent >= 4 || !line.text.startsWith('%%', line.pos)) return false;
        const from = context.lineStart + line.pos;
        let closing = line.text.indexOf('%%', line.pos + 2);
        let end = context.lineStart + line.text.length;
        while (closing === -1 && context.nextLine()) {
          closing = line.text.indexOf('%%');
          end = context.lineStart + line.text.length;
        }
        if (closing !== -1) {
          const to = context.lineStart + closing + 2;
          const tail = line.text.slice(closing + 2);
          const tailNode = tail.trim() ? context.elt('Paragraph', to, end, context.parser.parseInline(tail, to)) : undefined;
          context.nextLine();
          context.addElement(context.elt('ObsidianBlockComment', from, to));
          if (tailNode) context.addElement(tailNode);
        } else {
          context.addElement(context.elt('ObsidianBlockComment', from, end));
        }
        return true;
      },
    }, {
      name: 'DisplayMath',
      endLeaf: (context, line) => context.depth === 1 && (displayMathDelimiter.test(line.text) || singleLineMath.test(line.text)),
      parse(context, line) {
        if (context.depth !== 1) return false;
        const single = singleLineMath.test(line.text);
        if (!single && !displayMathDelimiter.test(line.text)) return false;
        const from = context.lineStart + line.pos;
        let to = context.lineStart + line.text.length;
        if (!single) {
          while (context.nextLine()) {
            to = context.lineStart + line.text.length;
            if (displayMathDelimiter.test(line.text)) break;
          }
        }
        context.nextLine();
        context.addElement(context.elt('DisplayMath', from, to));
        return true;
      },
    }],
    parseInline: [{
      name: 'DateMention',
      parse(context, next, from) {
        if (next !== 64 || context.hasOpenLink) return -1;
        const date = dateMention(context.slice(from, Math.min(from + 64, context.end)), from ? context.slice(from - 1, from) : '');
        return date ? context.addElement(context.elt('DateMention', from, from + date.raw.length)) : -1;
      },
    }, {
      name: 'WikiLink', before: 'Link',
      parse(context, next, from) {
        const bracket = next === 33 ? from + 1 : from;
        if (context.char(bracket) !== 91 || context.char(bracket + 1) !== 91) return -1;
        const match = wikiSyntax.exec(context.slice(from, context.end));
        if (!match || !match[2].trim()) return -1;
        return context.addElement(context.elt(match[1] ? 'WikiImage' : 'WikiLink', from, from + match[0].length));
      },
    }, {
      name: 'TextAttributes', before: 'WikiLink',
      parse(context, next, from) {
        if (next !== 91) return -1;
        const source = context.slice(from, context.end);
        if (!source.includes(']{') && !source.includes('){')) return -1;
        const end = textAttributeLabelEnd(source);
        if (end < 1) return -1;
        if (wikiSyntax.exec(source)?.[0].length === end + 1) return -1;
        let suffixFrom = end + 1;
        const isLink = source[suffixFrom] === '(';
        if (isLink) {
          if (context.hasOpenLink || !source.includes('){', suffixFrom)) return -1;
          const line = source.split(/[\r\n]/u, 1)[0];
          const [link] = commonmark.parseInline(line, from);
          if (!link || link.from !== from || commonmark.nodeSet.types[link.type].name !== 'Link' || line[link.to - from - 1] !== ')') return -1;
          suffixFrom = link.to - from;
        }
        const suffix = textAttributeSuffixAt(source, suffixFrom);
        if (!suffix) return -1;
        const to = from + suffix.to;
        if (!suffix.attributes) return context.addElement(context.elt('LiteralTextAttributes', from, to));
        const children = isLink ? context.parser.parseInline(source.slice(0, suffixFrom), from)
          : [context.elt('TextAttributeLabel', from + 1, from + end, context.parser.parseInline(source.slice(1, end), from + 1))];
        children.push(context.elt('TextAttributeSuffix', from + suffixFrom, to));
        return context.addElement(context.elt('TextAttributes', from, to, children));
      },
    }, {
      name: 'ObsidianHighlight',
      parse(context, next, from) {
        if (next !== 61 || context.char(from + 1) !== 61) return -1;
        const match = highlightSyntax.exec(context.slice(from, context.end));
        return match ? context.addElement(context.elt('ObsidianHighlight', from, from + match[0].length, context.parser.parseInline(match[1], from + 2))) : -1;
      },
    }, {
      name: 'ObsidianInlineComment',
      parse(context, next, from) {
        if (next !== 37 || context.char(from + 1) !== 37) return -1;
        const match = inlineCommentSyntax.exec(context.slice(from, context.end));
        return match ? context.addElement(context.elt('ObsidianInlineComment', from, from + match[0].length)) : -1;
      },
    }, {
      name: 'Ruby',
      parse(context, next, from) {
        if (next !== 123) return -1;
        const ruby = rubyAt(context.slice(from, context.end));
        return ruby ? context.addElement(context.elt('Ruby', from, from + ruby.raw.length)) : -1;
      },
    }, {
      name: 'InlineMath',
      parse(context, next, from) {
        if (next !== 36) return -1;
        const expression = inlineMathAt(context.slice(from, context.end), context.slice(Math.max(context.offset, from - 1), from));
        return expression ? context.addElement(context.elt('InlineMath', from, from + expression.raw.length)) : -1;
      },
    }],
} satisfies MarkdownConfig;

export function markdownWithPluginSyntax(syntax: readonly MarkdownSyntaxRule[] = emptyMarkdownSyntax) {
  return markdown({ base: markdownLanguage, extensions: [lodeSyntax, noteTagSyntax, pluginMarkdownConfig(syntax)] });
}

export const markdownEditor = markdownWithPluginSyntax();

export function parseNoteMarkdown(source: string) {
  const bodyStart = frontmatter(source)?.end ?? 0;
  return { bodyStart, tree: markdownEditor.language.parser.parse(source.slice(bodyStart)) };
}

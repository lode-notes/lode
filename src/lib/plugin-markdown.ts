import type { MarkdownConfig } from '@lezer/markdown';
import type { PluginMarkdownBlock, PluginMarkdownBlockGrammar, PluginMarkdownInline, PluginMarkdownSyntax } from '@lode/plugin-sdk';

type InlineRule = Omit<PluginMarkdownSyntax, 'id'> & { name: string };
type BlockRule = Omit<PluginMarkdownBlockGrammar, 'id'> & { name: string };
export type MarkdownSyntaxRule = InlineRule | BlockRule;
export type MarkdownSerializer = { name: string } & (
  | { kind: 'block'; serialize: (block: PluginMarkdownBlock) => string | null }
  | { kind: 'inline'; serialize: (inline: PluginMarkdownInline) => string | null }
);
export const emptyMarkdownSyntax: readonly MarkdownSyntaxRule[] = [];
export const emptyMarkdownSerializers: readonly MarkdownSerializer[] = [];
export const planningBoardName = 'lode-tools.tasks-planning/board';
export const legacyKanbanBoardName = 'lode-tools.kanban/board';
let activeSyntax = emptyMarkdownSyntax;
let activeSerializers = emptyMarkdownSerializers;
let fenceLimit = 13;

export function markdownSyntax() { return activeSyntax; }
export function setMarkdownSyntax(rules: readonly MarkdownSyntaxRule[]) { activeSyntax = rules; }
export function markdownSerializers() { return activeSerializers; }
export function setMarkdownSerializers(serializers: readonly MarkdownSerializer[]) { activeSerializers = serializers; }

export function withMarkdownSyntax<T>(rules: readonly MarkdownSyntaxRule[], work: () => T) {
  const previous = activeSyntax;
  activeSyntax = rules;
  try { return work(); }
  finally { activeSyntax = previous; }
}

export function withMarkdownSerializers<T>(serializers: readonly MarkdownSerializer[], work: () => T) {
  const previous = activeSerializers;
  activeSerializers = serializers;
  try { return work(); }
  finally { activeSerializers = previous; }
}

export const isPluginBlockRule = (rule: MarkdownSyntaxRule): rule is BlockRule => !('style' in rule);

const blockOpening = /^ {0,3}(:{3,12})[ \t]+([a-z0-9.-]{1,96}\/[a-z0-9-]{1,48})(?:[ \t]+(.*))?$/u;

export function pluginBlockOpen(line: string, rules = activeSyntax) {
  const match = blockOpening.exec(line);
  if (!match || match[1].length >= fenceLimit) return;
  const [, fence, name, argument = ''] = match;
  const rule = rules.find((rule): rule is BlockRule => isPluginBlockRule(rule) && rule.name === name);
  if (rule) return { rule, fence, argument: argument.trim() };
}

export function pluginBlockClose(line: string, fence: string) {
  const indent = /^ {0,3}/u.exec(line)![0].length;
  return line.startsWith(fence, indent) && /^[ \t]*$/u.test(line.slice(indent + fence.length));
}

export function insidePluginBlock<T>(fence: string, work: () => T) {
  const previous = fenceLimit;
  fenceLimit = fence.length;
  try { return work(); }
  finally { fenceLimit = previous; }
}

const inlineOpening = /^:([a-z0-9.-]{1,96}\/[a-z0-9-]{1,48})\[/u;
const literalInlineBody = /^[^\[\]\r\n]{1,1024}(?=\])/u;
const inlineBodyLimit = 1024;

function inlineBodyEnd(source: string, start: number) {
  const body = source.slice(start, start + inlineBodyLimit + 1).split(/[\r\n]/u, 1)[0];
  let depth = 1;
  for (let index = 0; index < body.length; index++) {
    const char = body[index];
    if (char === '\\' && /[\\\[\]`]/u.test(body[index + 1] ?? '')) {
      index++;
      continue;
    }
    if (char === '`') {
      const opening = /^`+/u.exec(body.slice(index))![0];
      const after = index + opening.length;
      const closing = [...body.slice(after).matchAll(/`+/gu)].find((run) => run[0].length === opening.length);
      index = closing ? after + closing.index + opening.length - 1 : after - 1;
    }
    if (char === '[') depth++;
    if (char === ']' && --depth === 0) return start + index;
  }
  return -1;
}

export function pluginInlineAt(source: string, rules = activeSyntax) {
  if (!rules.length || source[0] !== ':') return;
  const match = inlineOpening.exec(source);
  if (!match) return;
  const [opening, name] = match;
  const rule = rules.find((rule): rule is InlineRule => !isPluginBlockRule(rule) && rule.name === name);
  if (!rule) return;
  const start = opening.length;
  const markdown = rule.body === 'markdown';
  const end = markdown ? inlineBodyEnd(source, start) : start + (literalInlineBody.exec(source.slice(start, start + inlineBodyLimit + 1))?.[0].length ?? 0);
  if (end > start) return { raw: source.slice(0, end + 1), name, start, text: source.slice(start, end), style: rule.style, markdown };
}

export function pluginMarkdownConfig(rules: readonly MarkdownSyntaxRule[]): MarkdownConfig {
  if (!rules.length) return {};
  const blocks = rules.filter(isPluginBlockRule);
  return {
    defineNodes: ['PluginInline', 'PluginInlineText', 'PluginBlockFence', 'PluginBlockBody', 'PluginBlockLiteral', { name: 'PluginBlock', block: true }],
    parseBlock: blocks.length ? [{
      name: 'PluginBlock',
      endLeaf: (context, line) => context.depth === 1 && !!pluginBlockOpen(line.text, blocks),
      parse(context, line) {
        if (context.depth !== 1) return false;
        const open = pluginBlockOpen(line.text, blocks);
        if (!open) return false;
        const from = context.lineStart + line.pos;
        let to = context.lineStart + line.text.length;
        const children = [context.elt('PluginBlockFence', from, to)];
        const bodyFrom = to + 1;
        const lines: string[] = [];
        let closeFrom: number | undefined;
        while (context.nextLine()) {
          to = context.lineStart + line.text.length;
          if (pluginBlockClose(line.text, open.fence)) {
            closeFrom = context.lineStart + line.pos;
            context.nextLine();
            break;
          }
          lines.push(line.text);
        }
        const body = lines.join('\n');
        if (body.length) {
          if (open.rule.body === 'markdown') {
            const tree = insidePluginBlock(open.fence, () => context.elt(context.parser.parse(body), bodyFrom));
            children.push(context.elt('PluginBlockBody', bodyFrom, bodyFrom + body.length, [tree]));
          } else children.push(context.elt('PluginBlockLiteral', bodyFrom, bodyFrom + body.length));
        }
        if (closeFrom !== undefined) children.push(context.elt('PluginBlockFence', closeFrom, to));
        context.addElement(context.elt('PluginBlock', from, to, children));
        return true;
      },
    }] : [],
    parseInline: [{
      name: 'PluginInline',
      before: 'Link',
      parse(context, next, from) {
        if (next !== 58) return -1;
        const token = pluginInlineAt(context.slice(from, Math.min(context.end, from + 1174)), rules);
        if (!token) return -1;
        const to = from + token.raw.length;
        const start = from + token.start;
        const children = token.markdown ? context.parser.parseInline(token.text, start) : [];
        return context.addElement(context.elt('PluginInline', from, to, [context.elt('PluginInlineText', start, to - 1, children)]));
      },
    }],
  };
}

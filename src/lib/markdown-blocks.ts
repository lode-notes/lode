import type { MarkedExtension, Token, Tokens } from 'marked';

const blockSuffix = /[ \t\n]+\^([a-z\d-]+)[ \t]*$/i;
const standaloneBlock = /^\^([a-z\d-]+)$/i;

type Block = { from: number; to: number; token: Token };

export const obsidianBlocks: MarkedExtension = {
  extensions: [{
    name: 'obsidianBlockAnchor',
    renderer: (token) => `<span class="block-anchor" data-block="${token.id}"></span>`,
  }],
};

function anchor(id: string): Token {
  return { type: 'obsidianBlockAnchor', raw: '', id };
}

function stripBlockId(token: Token | undefined) {
  if (!token || (token.type !== 'paragraph' && token.type !== 'text') || !Array.isArray(token.tokens)) return;
  const last = token.tokens.at(-1);
  if (last?.type !== 'text' || typeof last.text !== 'string') return;
  const suffix = blockSuffix.exec(last.raw);
  if (!suffix || !last.text.endsWith(suffix[0])) return;
  last.text = last.text.slice(0, -suffix[0].length);
  return { id: suffix[1], tokens: token.tokens };
}

// Marked removes list markers, indentation, and quote prefixes from child source.
function contentPosition(raw: string, content: string, position: (index: number) => number) {
  const outer = raw.split('\n');
  const inner = content.split('\n');
  let rawOffset = 0;
  let contentOffset = 0;
  const lines = inner.map((line, index) => {
    const original = outer[index] ?? '';
    const prefix = original.endsWith(line) ? original.length - line.length : Math.max(0, original.lastIndexOf(line));
    const row = { from: contentOffset, raw: rawOffset + prefix };
    rawOffset += original.length + 1;
    contentOffset += line.length + 1;
    return row;
  });
  return (index: number) => {
    let low = 0;
    let high = lines.length;
    while (low + 1 < high) {
      const middle = (low + high) >>> 1;
      if (lines[middle].from <= index) low = middle;
      else high = middle;
    }
    return position(lines[low].raw + index - lines[low].from);
  };
}

interface ListBlock {
  from: number;
  to: number;
  inlineAt?: number;
  item: Tokens.ListItem & { blockOffset?: number };
  list: Tokens.List;
  index: number;
}

export function listItemBlock(list: Tokens.List, item: Tokens.ListItem, index: number): Tokens.List {
  return { ...list, items: [item], start: list.ordered ? Number(list.start) + index : '' };
}

export function indexMarkdownBlocks(tokens: Token[], source?: string, onListItem?: (item: ListBlock) => void,
  onAnchor?: (id: string, from: number, idFrom: number) => void, onBlock?: (token: Token, positionAt: (index: number) => number) => void) {
  const blocks = new Map<string, Block>();
  function add(id: string, block: Block, idFrom?: number) {
    if (idFrom !== undefined) onAnchor?.(id, block.from, idFrom);
    if (blocks.has(id)) return false;
    blocks.set(id, block);
    return true;
  }
  function visit(children: Token[], positionAt: (position: number) => number, content?: string, hasCalloutTitle = false) {
    let offset = 0;
    let previous: (Block & { index: number }) | undefined;
    const rendered = hasCalloutTitle ? [children[0]] : [];
    for (let index = rendered.length; index < children.length; index++) {
      const token = children[index];
      // Marked removes the checkbox marker from the list item's child source.
      if (token.type === 'checkbox') {
        rendered.push(token);
        continue;
      }
      const match = content?.indexOf(token.raw, offset) ?? offset;
      const position = match < 0 ? offset : match;
      const tokenPosition = (index: number) => positionAt(position + index);
      const tokenFrom = tokenPosition(0);
      const length = token.raw.trimEnd().length;
      const block = { from: tokenFrom, to: length ? tokenPosition(length - 1) + 1 : tokenFrom, token };
      if (match !== -1) offset = position + token.raw.length;
      if (token.type === 'space' || token.type === 'def' || token.type === 'obsidianBlockComment') {
        rendered.push(token);
        continue;
      }
      const standalone = token.type === 'paragraph' ? standaloneBlock.exec(token.raw.trim()) : undefined;
      if (standalone && previous) {
        if (add(standalone[1], previous, tokenPosition(length - standalone[1].length))) {
          rendered.splice(previous.index++, 0, anchor(standalone[1]));
        }
        continue;
      }
      const suffix = stripBlockId(token);
      if (suffix && add(suffix.id, block, tokenPosition(length - suffix.id.length))) suffix.tokens.unshift(anchor(suffix.id));
      onBlock?.(token, tokenPosition);
      if (token.type === 'blockquote' && Array.isArray(token.tokens)) {
        visit(token.tokens, contentPosition(token.raw, token.text, tokenPosition), token.text, 'callout' in token);
      }
      if (token.type === 'pluginBlock' && Array.isArray(token.tokens)) {
        visit(token.tokens, (index) => tokenPosition(token.bodyOffset + index), token.body);
      }
      if (token.type === 'list' && Array.isArray(token.items)) {
        const list = token as Tokens.List;
        let itemOffset = 0;
        for (const [itemIndex, item] of list.items.entries()) {
          const position = list.raw.indexOf(item.raw, itemOffset);
          const itemStart = position < 0 ? itemOffset : position;
          const itemPosition = (index: number) => tokenPosition(itemStart + index);
          const itemFrom = itemPosition(0);
          if (position !== -1) itemOffset = position + item.raw.length;
          const bodyPosition = contentPosition(item.raw, item.text, itemPosition);
          const first = item.tokens.find((child) => child.type !== 'checkbox');
          const inline = (first?.type === 'paragraph' || first?.type === 'text') && first.raw.trimEnd();
          const bodyStart = inline ? item.text.indexOf(inline) : -1;
          const itemTo = itemPosition(item.raw.trimEnd().length - 1) + 1;
          onListItem?.({ from: itemFrom, to: itemTo, item, list, index: itemIndex,
            inlineAt: inline && bodyStart >= 0 ? bodyPosition(bodyStart + inline.length) : undefined });
          const suffix = stripBlockId(first);
          if (suffix && add(suffix.id, {
            from: itemFrom, to: itemTo,
            token: listItemBlock(list, item, itemIndex),
          }, inline && bodyStart >= 0 ? bodyPosition(bodyStart + inline.length - suffix.id.length) : undefined)) {
            suffix.tokens.unshift(anchor(suffix.id));
          }
          visit(item.tokens, bodyPosition, item.text);
        }
      }
      previous = token.type === 'obsidianFootnoteDefinition' ? undefined : { ...block, index: rendered.length };
      rendered.push(token);
    }
    children.length = 0;
    for (const token of rendered) children.push(token);
  }
  visit(tokens, (position) => position, source);
  return blocks;
}

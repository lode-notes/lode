import type { Token, Tokens } from 'marked';

type PositionedCheckbox = Tokens.Checkbox & { taskOffset?: number };

const taskPrefix = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[[ xX]\]/;
export const taskPlanningComment = /^<!--\s*lode-(?:task:doing|repeat)\s*-->$/u;

export function taskMarkerChange(marker: string, offset: number, checked: boolean) {
  if (!/^\[[ xX]\]$/.test(marker) || (marker[1] !== ' ') === checked) return;
  return { from: offset, to: offset + 1, insert: checked ? 'x' : ' ' };
}

export function positionTaskCheckboxes(tokens: Token[], source: string, sourceOffset: (position: number) => number) {
  const lines = source.split('\n');
  const lineOffsets: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineOffsets.push(offset);
    offset += line.length + 1;
  }

  function checkboxFor(item: Tokens.ListItem, checkbox: PositionedCheckbox, line: number) {
    const firstLine = item.raw.split('\n', 1)[0];
    const marker = taskPrefix.exec(firstLine);
    if (!marker) return;
    const tail = firstLine.slice(marker[0].length - 2).trimEnd().replace(/\t/g, '    ');
    const original = lines[line]?.trimEnd();
    if (!original) return;
    const expanded = original.replace(/\t/g, '    ');
    if (!expanded.endsWith(tail)) return;
    let column = 0;
    for (let rest = expanded.length - tail.length; rest > 0 && column < original.length; column++) {
      rest -= original[column] === '\t' ? 4 : 1;
      if (rest < 0) return;
    }
    const value = original.slice(column - 1, column + 2);
    if (/^\[[ xX]\]$/.test(value)) {
      checkbox.taskOffset = sourceOffset(lineOffsets[line] + column);
    }
  }

  function newlineCount(text: string) {
    return text.split('\n').length - 1;
  }

  function visit(children: Token[], text: string, firstLine: number, omittedPrefix = '') {
    let line = firstLine;
    let cursor = 0;
    for (const [index, token] of children.entries()) {
      if (token.type === 'checkbox') continue;
      const raw = index === 0 && omittedPrefix && token.raw.startsWith(omittedPrefix)
        ? token.raw.slice(omittedPrefix.length) : token.raw;
      if (!raw) continue;
      const start = text.indexOf(raw, cursor);
      if (start === -1 || /\S/.test(text.slice(cursor, start))) return;
      line += newlineCount(text.slice(cursor, start));
      if (token.type === 'list' && Array.isArray(token.items)) {
        let itemLine = line;
        for (const item of (token as Tokens.List).items) {
          const first = item.tokens[0];
          const inline = (first?.type === 'paragraph' || first?.type === 'text') && Array.isArray(first.tokens) && first.tokens[0]?.type === 'checkbox'
            ? first.tokens[0] as PositionedCheckbox : undefined;
          const checkbox = first?.type === 'checkbox' ? first as PositionedCheckbox : inline;
          if (item.task && checkbox) checkboxFor(item, checkbox, itemLine);
          visit(item.tokens, item.text, itemLine, inline?.raw);
          itemLine += newlineCount(item.raw);
        }
      } else if ((token.type === 'blockquote' || token.type === 'obsidianFootnoteDefinition') && Array.isArray(token.tokens)) {
        const content = 'callout' in token ? token.tokens.slice(1) : token.tokens;
        visit(content, token.text, line);
      }
      line += newlineCount(raw);
      cursor = start + raw.length;
    }
  }

  visit(tokens, source, 0);
}

export function taskCheckboxOffset(input: EventTarget | null) {
  if (!(input instanceof HTMLInputElement) || input.type !== 'checkbox' || input.dataset.taskOffset === undefined) return;
  const offset = Number(input.dataset.taskOffset);
  if (Number.isInteger(offset) && offset > 0) return offset;
}

import { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { Token, Tokens } from 'marked';
import { frontmatter } from './frontmatter';

type PositionedCheckbox = Tokens.Checkbox & { taskOffset?: number };

const taskPrefix = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[[ xX]\]/;
export const taskPlanningComment = /^<!--\s*lode-(?:task:doing|repeat)\s*-->$/u;
export const doingTaskComment = '<!-- lode-task:doing -->';
export type TaskStatus = 'todo' | 'doing' | 'done';

export function nextTaskStatus(status: TaskStatus): TaskStatus {
  return status === 'todo' ? 'doing' : status === 'doing' ? 'done' : 'todo';
}

export function taskMarkerChange(marker: string, offset: number, checked: boolean, custom = false) {
  const valid = custom ? /^\[([^\s\[\]\\]| )\]$/u.test(marker) && marker.length === 3 : /^\[[ xX]\]$/.test(marker);
  if (!valid || (checked ? /^[xX]$/u.test(marker[1]) : marker[1] === ' ')) return;
  return { from: offset, to: offset + 1, insert: checked ? 'x' : ' ' };
}

export function editorTaskTarget(state: EditorState, position = state.selection.main.head) {
  const line = state.doc.lineAt(position);
  if (!/^[\s>]*(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/.test(line.text)) return;
  if (/^\uFEFF?---[ \t]*$/.test(state.doc.line(1).text) && line.from < (frontmatter(state.doc.toString())?.end ?? 0)) return;
  const tree = ensureSyntaxTree(state, line.to, 20);
  let item = tree?.resolveInner(line.to, -1);
  while (item && item.name !== 'ListItem') item = item.parent ?? undefined;
  const mark = item?.getChild('ListMark');
  if (!mark || mark.from < line.from) return;

  const content = mark.to + (/^[ \t]+/.exec(state.sliceDoc(mark.to, line.to))?.[0].length ?? 0);
  const task = item?.getChild('Task');
  const marker = task?.getChild('TaskMarker');
  const checkbox = marker?.from === content || /^\[[ xX]\][ \t]*$/.test(state.sliceDoc(content, line.to));
  const doing = task?.getChildren('Comment').find(({ from, to }) => to <= line.to && /^<!--\s*lode-task:doing\s*-->$/u.test(state.sliceDoc(from, to)));
  const checked = checkbox && state.sliceDoc(content + 1, content + 2) !== ' ';
  const status: TaskStatus = checked ? 'done' : doing ? 'doing' : 'todo';
  return { line, content, checkbox, status, doing, hasListSpacing: content > mark.to };
}

export function editBasicTaskStatus(state: EditorState, target: NonNullable<ReturnType<typeof editorTaskTarget>>, status: TaskStatus) {
  const { line, content, doing } = target;
  const marker = taskMarkerChange(state.sliceDoc(content, content + 3), content + 1, status === 'done');
  const changes = marker ? [marker] : [];
  if (status === 'doing' && !doing) {
    const blockId = /[ \t]+\^[\w-]+[ \t]*$/.exec(line.text);
    const end = line.from + (blockId?.index ?? line.text.trimEnd().length);
    changes.push({ from: end, to: end, insert: ` ${doingTaskComment}` });
  } else if (status !== 'doing' && doing) {
    const before = state.sliceDoc(content + 3, doing.from);
    const from = content + 3 + before.trimEnd().length;
    // Keep a space between the checkbox and any text after a leading status comment.
    const insert = (from < doing.from || from === content + 3) && /^\S/.test(state.sliceDoc(doing.to, line.to)) ? ' ' : '';
    changes.push({ from, to: doing.to, insert });
  }
  return changes;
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
      } else if (token.type === 'pluginBlock' && Array.isArray(token.tokens)) {
        visit(token.tokens, token.body, line + 1);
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

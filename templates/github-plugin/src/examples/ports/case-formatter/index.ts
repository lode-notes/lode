import type { CommunityCommandContextV12, CommunityPluginModuleV12 } from '../../../../sdk/index';
import { portEditor, type PortEditorPosition } from '../../../../sdk/porting';
import { formatText, type CaseMode } from './format';

// Adapted from Case Formatter by Dario Castellano. See LICENSE.
function positionAt(text: string, offset: number): PortEditorPosition {
  const before = text.slice(0, offset);
  return { line: before.split('\n').length - 1, ch: offset - before.lastIndexOf('\n') - 1 };
}

async function applyCase(editor: NonNullable<Awaited<ReturnType<typeof portEditor>>>, mode: CaseMode) {
  const original = editor.getValue();
  const ranges = editor.listSelections().map(({ anchor, head }) => {
    const fromOffset = editor.posToOffset(anchor);
    const toOffset = editor.posToOffset(head);
    const from = Math.min(fromOffset, toOffset);
    const to = Math.max(fromOffset, toOffset);
    const source = original.slice(from, to);
    return { from, to, backwards: fromOffset > toOffset, source, text: formatText(source, mode) };
  });
  const changed = ranges.filter(({ source, text }) => source !== text);
  if (!changed.length) return;

  let result = '';
  let cursor = 0;
  const selections = ranges.map((range) => {
    result += original.slice(cursor, range.from);
    const from = positionAt(result, result.length);
    result += range.text;
    const to = positionAt(result, result.length);
    cursor = range.to;
    return range.backwards ? { from: to, to: from } : { from, to };
  });
  await editor.transaction({
    changes: changed.map(({ from, to, text }) => ({ from: editor.offsetToPos(from), to: editor.offsetToPos(to), text })),
    selections,
    mainIndex: editor.mainIndex,
  });
}

const command = (mode: CaseMode) => async ({ editor }: CommunityCommandContextV12) => {
  const snapshot = await portEditor(editor);
  if (snapshot) await applyCase(snapshot, mode);
};

export default {
  commands: {
    uppercase: command('upper'),
    lowercase: command('lower'),
    'sentence-case': command('sentence'),
    'capitalize-each-word': command('words'),
  },
} satisfies CommunityPluginModuleV12;

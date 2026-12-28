import { foldEffect, foldedRanges } from '@codemirror/language';
import type { EditorState, Text } from '@codemirror/state';
import type { ViewUpdate } from '@codemirror/view';

function revision(doc: Text) {
  let hash = 2166136261;
  for (const part of doc.iter()) {
    for (let i = 0; i < part.length; i++) hash = Math.imul(hash ^ part.charCodeAt(i), 16777619);
  }
  return `${doc.length}:${hash >>> 0}`;
}

export function editorFoldMemory(noteKey: () => string | undefined) {
  let pending: { key: string; state: EditorState } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush() {
    clearTimeout(timer);
    const saved = pending;
    pending = undefined;
    if (!saved || saved.key !== noteKey()) return;
    const { state, key } = saved;
    const ranges: [number, number][] = [];
    foldedRanges(state).between(0, state.doc.length, (from, to) => { ranges.push([from, to]); });
    try {
      if (ranges.length) localStorage.setItem(key, JSON.stringify({ revision: revision(state.doc), ranges }));
      else localStorage.removeItem(key);
    } catch { /* Storage unavailable */ }
  }

  return {
    restore(state: EditorState) {
      const key = noteKey();
      if (!key) return state;
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return state;
        const saved = JSON.parse(raw);
        // Offsets from a different revision can hide unrelated content.
        if (!Array.isArray(saved?.ranges) || saved.revision !== revision(state.doc)) return state;
        const effects = saved.ranges.flatMap((range: unknown) => {
          if (!Array.isArray(range)) return [];
          const [from, to] = range;
          return Number.isInteger(from) && Number.isInteger(to) && 0 <= from && from < to && to <= state.doc.length
            ? [foldEffect.of({ from, to })] : [];
        });
        return effects.length ? state.update({ effects }).state : state;
      } catch { return state; }
    },
    update({ startState, state, docChanged }: ViewUpdate) {
      const before = foldedRanges(startState);
      const after = foldedRanges(state);
      if (!(before.size || after.size) || (!docChanged && before === after)) return;
      const key = noteKey();
      if (!key) return;
      pending = { key, state };
      if (docChanged && after.size) {
        clearTimeout(timer);
        timer = setTimeout(flush, 250);
      } else flush();
    },
    flush,
  };
}

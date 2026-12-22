import { Text } from '@codemirror/state';

const snapshots = new WeakMap<Text, string>();

export function markdownText(source: string) {
  const doc = Text.of(source.split('\n'));
  snapshots.set(doc, source);
  return doc;
}

export function markdownSnapshot(doc: Text) {
  let source = snapshots.get(doc);
  if (source === undefined) {
    source = doc.toString();
    snapshots.set(doc, source);
  }
  return source;
}

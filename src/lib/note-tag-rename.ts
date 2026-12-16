import { frontmatter, renameFrontmatterTags } from './frontmatter';
import { markdownEditor } from './live-editor';
import { tagInBranch, tagKey } from './note-tags';

export function tagRename(from: string, to: string) {
  const key = tagKey(from);
  const target = tagKey(to);
  const depth = from.split('/').length;
  const moves = new Map<string, string>();
  const existing = new Set<string>();
  if (key !== target && tagInBranch(target, key)) throw new Error('Choose a destination outside this tag branch.');

  function rename(name: string) {
    const current = tagKey(name);
    if (tagInBranch(current, key)) {
      const next = [to, ...name.normalize('NFC').split('/').slice(depth)].join('/');
      moves.set(current, tagKey(next));
      return next;
    }
    if (tagInBranch(current, target)) existing.add(current);
  }

  function update(source: string) {
    const header = frontmatter(source);
    const bodyStart = header?.end ?? 0;
    const body = source.slice(bodyStart);
    const normalized = tagKey(body);
    let markdown = source;
    let skippedHeader = false;

    if (normalized.includes(`#${key}`) || normalized.includes(`#${target}`)) {
      const edits: { from: number; to: number; insert: string }[] = [];
      markdownEditor.language.parser.parse(body).iterate({ enter(node) {
        if (node.name !== 'NoteTag') return;
        const name = body.slice(node.from + 1, node.to);
        const insert = rename(name);
        if (insert && insert !== name) edits.push({ from: bodyStart + node.from + 1, to: bodyStart + node.to, insert });
      } });
      for (const edit of edits.reverse()) markdown = markdown.slice(0, edit.from) + edit.insert + markdown.slice(edit.to);
    }

    if (header) {
      try {
        const updated = renameFrontmatterTags(header.text, rename);
        markdown = markdown.slice(0, header.start) + updated + markdown.slice(header.start + header.text.length);
      } catch { skippedHeader = true; }
    }
    return { markdown, skippedHeader };
  }

  return { update, collisions: () => [...new Set(moves.values())].filter((name) => existing.has(name)).sort() };
}

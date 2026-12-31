import { frontmatter, renameFrontmatterTags } from './frontmatter';
import { markdownEditor } from './live-editor';
import { t } from './i18n.svelte';
import { tagInBranch, tagKey } from './note-tags';
import { tagMover, type TagMove } from './tag-browser';

export function tagRename(from: string, to: string) {
  return renameTagBranches([{ from, to }]);
}

export function renameTagBranches(moves: readonly TagMove[]) {
  const sources = moves.map(({ from }) => tagKey(from));
  const targets = moves.map(({ to }) => tagKey(to));
  if (targets.some((target, index) => sources.some((source) => target !== sources[index] && tagInBranch(target, source)))) {
    throw new Error(t('Choose a destination outside this tag branch.'));
  }
  const move = tagMover(moves);
  const needles = [...new Set([...sources, ...targets])].map((name) => `#${name}`);
  const destinations = new Map<string, string>();
  const merged = new Set<string>();
  const existing = new Set<string>();

  function rename(name: string) {
    const current = tagKey(name);
    const next = move(name);
    if (next !== undefined) {
      const target = tagKey(next);
      const first = destinations.get(target);
      if (first !== undefined && first !== current) merged.add(target);
      destinations.set(target, current);
      return next;
    }
    if (targets.some((target) => tagInBranch(current, target))) existing.add(current);
  }

  function update(source: string) {
    const header = frontmatter(source);
    const bodyStart = header?.end ?? 0;
    const body = source.slice(bodyStart);
    const normalized = tagKey(body);
    let markdown = source;
    let skippedHeader = false;

    if (needles.some((needle) => normalized.includes(needle))) {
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

  return { update, move, collisions: () => [...destinations.keys()].filter((name) => merged.has(name) || existing.has(name)).sort() };
}

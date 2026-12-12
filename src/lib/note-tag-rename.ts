import { frontmatter, renameFrontmatterTag } from './frontmatter';
import { markdownEditor } from './live-editor';
import { tagKey } from './note-tags';

export function renameNoteTag(source: string, from: string, to: string) {
  const header = frontmatter(source);
  const bodyStart = header?.end ?? 0;
  const body = source.slice(bodyStart);
  let markdown = source;
  let skippedHeader = false;

  if (tagKey(body).includes(`#${from}`)) {
    const edits: { from: number; to: number }[] = [];
    markdownEditor.language.parser.parse(body).iterate({ enter(node) {
      if (node.name === 'NoteTag' && tagKey(body.slice(node.from + 1, node.to)) === from && body.slice(node.from + 1, node.to) !== to) {
        edits.push({ from: bodyStart + node.from + 1, to: bodyStart + node.to });
      }
    } });
    for (const edit of edits.reverse()) markdown = markdown.slice(0, edit.from) + to + markdown.slice(edit.to);
  }

  if (header) {
    try {
      const updated = renameFrontmatterTag(header.text, from, to);
      markdown = markdown.slice(0, header.start) + updated + markdown.slice(header.start + header.text.length);
    } catch { skippedHeader = true; }
  }
  return { markdown, skippedHeader };
}

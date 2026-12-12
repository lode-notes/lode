import type { CommandContext, NoteOperations, PluginModule } from '@lode/plugin-sdk';
import { journalNote } from '../lib/journal';
import type { JournalKind } from '../lib/journal';

type JournalTemplate = (read: NoteOperations['read'], title: string, date: Date) => Promise<string | undefined>;

export async function openJournalNote({ notes }: CommandContext, kind: JournalKind, day: Date, template?: JournalTemplate) {
  const { path, title, date, markdown } = journalNote(kind, day);
  const find = async () => (await notes.list()).find((note) => note.path === path);
  let existing = await find();
  if (!existing) {
    const content = template ? await template(notes.read.bind(notes), title, date) : markdown;
    if (content === undefined) return false;
    if (template) existing = await find();
    if (!existing) await notes.create(path, content);
  }
  await notes.open(existing?.path ?? path);
  return true;
}

export default {
  commands: {
    async today(context) {
      await openJournalNote(context, 'daily', new Date());
    },
  },
} satisfies PluginModule;

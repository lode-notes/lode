import type { CommandContext, NoteOperations, PluginModule } from '@lode/plugin-sdk';
import { journalNote } from '../lib/journal';
import type { JournalKind } from '../lib/journal';
import type { JournalLocation } from '../lib/built-in-settings';

type JournalTemplate = (read: NoteOperations['read'], title: string, date: Date) => Promise<string | undefined>;

export async function prepareJournalNote(notes: NoteOperations, kind: JournalKind, day: Date, template?: JournalTemplate, location?: JournalLocation) {
  const { path, title, date, markdown } = journalNote(kind, day, location);
  const find = async () => {
    const entries = await notes.list();
    return entries.find((note) => note.path === path) ?? entries.find((note) => note.path.toLowerCase() === path.toLowerCase());
  };
  let existing = await find();
  if (existing) return { path: existing.path };
  const content = template ? await template(notes.read.bind(notes), title, date) : markdown;
  if (content === undefined) return;
  if (template) existing = await find();
  return existing ? { path: existing.path } : { path, markdown: content };
}

export async function openJournalNote({ notes }: CommandContext, kind: JournalKind, day: Date, template?: JournalTemplate) {
  const target = await prepareJournalNote(notes, kind, day, template);
  if (!target) return false;
  if (target.markdown !== undefined) await notes.create(target.path, target.markdown);
  await notes.open(target.path);
  return true;
}

export default {
  commands: {
    async today(context) {
      await openJournalNote(context, 'daily', new Date());
    },
  },
} satisfies PluginModule;

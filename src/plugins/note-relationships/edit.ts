import { noteProperties, setNoteProperty } from '../../lib/frontmatter';
import { markdownFileLink } from '../../lib/markdown-file-link';
import { t } from '../../lib/i18n.svelte';
import { noteTitle } from '../../lib/paths';
import type { RelationshipFields } from '../../lib/built-in-settings';

export type EditableRelationship = keyof RelationshipFields | 'relationship.references';

export function addRelationship(source: string, from: string, to: string, field: EditableRelationship, fields: RelationshipFields) {
  const name = field === 'relationship.references' ? field : fields[field].trim();
  const key = name.toLowerCase();
  if (field === 'relationship.references' && Object.values(fields).some((alias) => alias.trim().toLowerCase() === key)) {
    throw new Error(t('The reference property is already assigned to another relationship.'));
  }
  const link = markdownFileLink(from, to, noteTitle(to));
  const { fields: properties, error } = noteProperties(source);
  if (error) throw new Error(error);
  const existing = properties.find((property) => property.name.trim().toLowerCase() === key);
  const value = existing?.value;
  if (!existing) return setNoteProperty(source, name, { type: 'text', input: link });
  if (!value || (value.type !== 'list' && (value.type !== 'text' || /[\r\n]/u.test(value.input)))) {
    throw new Error(t('Edit this relationship property in Source view.'));
  }
  if (value.input.split('\n').some((item) => item.trim() === link)) return source;
  return setNoteProperty(source, existing.name, { type: 'list', input: [value.input, link].filter(Boolean).join('\n') }, true);
}

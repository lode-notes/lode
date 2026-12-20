import { readTagSchema, tagSchemaProperty } from './frontmatter';
import type { TagSchemaField } from './frontmatter';
import { tagKey } from './note-tags';
import type { TagBranch } from './note-tags';

export const tagSchemaExample = `---
${tagSchemaProperty}:
  fields:
    Status: [Planned, In progress, Done]
    Finished Date: date
---
`;

type TagSchema = NonNullable<ReturnType<typeof readTagSchema>>;

export function collectTagSchemas(branches: ReadonlyMap<string, TagBranch>, read: (path: string) => string | undefined) {
  const schemas = new Map<string, TagSchema | string>();
  for (const [tag, { pages }] of branches) {
    for (const path of pages) {
      const source = read(path);
      if (!source?.includes(tagSchemaProperty)) continue;
      try {
        const schema = readTagSchema(source);
        if (!schema) continue;
        schemas.set(tag, schemas.has(tag) ? `More than one page defines a schema for #${tag}.` : schema);
      } catch (error) { schemas.set(tag, `#${tag} in ${path}: ${error instanceof Error ? error.message : String(error)}`); }
    }
  }
  return schemas;
}

export function resolveTagFields(tags: readonly string[], schemas: ReadonlyMap<string, TagSchema | string>) {
  const fields = new Map<string, TagSchemaField>();
  const conflicts = new Set<string>();
  const warnings = new Set<string>();
  for (const tag of tags.map(tagKey)) {
    if (!schemas.has(tag)) continue;
    const inherited = new Map<string, TagSchemaField>();
    const visited = new Set<string>();
    const active = new Set<string>();
    const pending = [{ tag, leaving: false }];
    while (pending.length) {
      const { tag, leaving } = pending.pop()!;
      if (leaving) { active.delete(tag); continue; }
      if (active.has(tag)) { warnings.add(`Tag schema inheritance for #${tag} contains a cycle.`); continue; }
      if (visited.has(tag)) continue;
      visited.add(tag);
      const schema = schemas.get(tag);
      if (typeof schema === 'string' || !schema) { warnings.add(schema ?? `No schema is defined for #${tag}.`); continue; }
      for (const [name, field] of schema.fields) if (!inherited.has(name)) inherited.set(name, field);
      active.add(tag);
      pending.push({ tag, leaving: true });
      for (const parent of [...schema.extendsTags].reverse()) pending.push({ tag: tagKey(parent), leaving: false });
    }
    for (const [name, field] of inherited) {
      const previous = fields.get(name);
      if (!previous) fields.set(name, field);
      else if (previous.type !== field.type || JSON.stringify(previous.choices) !== JSON.stringify(field.choices)) conflicts.add(name);
    }
  }
  for (const name of conflicts) {
    fields.delete(name);
    warnings.add(`The applied tag schemas disagree on “${name}”.`);
  }
  return { fields, warnings };
}

export function checkTagFieldInput(field: TagSchemaField | undefined, input: string) {
  if (field?.choices && !field.choices.includes(input)) throw new Error('Choose a value from the list.');
  if (field?.type === 'checkbox' && input && input !== 'true' && input !== 'false') throw new Error('Set the checkbox to update this value.');
}

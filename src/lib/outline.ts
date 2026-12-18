export interface Section {
  from: number;
  to: number;
  level: number;
  title: string;
  id: string;
  parent: number | null;
  indent: number;
}

export interface HeadingJump {
  text?: string;
  index?: number;
  block?: string;
  from: number;
  to?: number;
}

export interface SectionChange {
  from: number;
  to: number;
  insert: string;
  anchor: number;
}

export function arrangeSections(headings: Pick<Section, 'from' | 'level' | 'title'>[], length: number): Section[] {
  const stack: Section[] = [];
  const occurrences = new Map<string, number>();
  return headings.map((heading) => {
    while (stack.length && stack[stack.length - 1].level >= heading.level) {
      stack.pop()!.to = heading.from;
    }
    const key = heading.title.normalize('NFC');
    const count = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, count);
    const section = { ...heading, to: length, id: JSON.stringify([key, count]),
      parent: stack.at(-1)?.from ?? null, indent: stack.length };
    stack.push(section);
    return section;
  });
}

export function moveSection(source: string, sections: Section[], from: Section, to: Section, side: 'before' | 'after'): SectionChange | undefined {
  if (from.from === to.from || from.parent !== to.parent || from.level !== to.level) return;
  const siblings = sections.filter(({ parent, level }) => parent === from.parent && level === from.level);
  const start = siblings.findIndex((section) => section.from === from.from);
  const end = siblings.findIndex((section) => section.from === to.from);
  if (start < 0 || end < 0) return;
  const first = Math.min(start, end);
  const last = Math.max(start, end);
  const position = end + (side === 'after' ? 1 : 0) - (start < end ? 1 : 0);
  if (position === start) return;

  const blocks = siblings.slice(first, last + 1).map((section) => {
    const value = source.slice(section.from, section.to);
    const separator = value.match(/(?:\r?\n[ \t]*)*\r?\n$/)?.[0] ?? '';
    return { body: value.slice(0, value.length - separator.length), separator };
  });
  const order = blocks.map(({ body }) => body);
  const [moved] = order.splice(start - first, 1);
  order.splice(position - first, 0, moved);
  const changeTo = siblings[last].to;
  const lines = order.map((body, index) => {
    const { separator } = blocks[index];
    const next = order[index + 1] ?? source.slice(changeTo, changeTo + 10);
    // A Setext heading can absorb a paragraph directly above its title.
    const singleBreakBeforeSetext = next && !/^ {0,3}#{1,6}(?:[ \t\r\n]|$)/.test(next) && /^\r?\n$/.test(separator);
    return body + (singleBreakBeforeSetext ? separator.repeat(2) : separator);
  });
  const changeFrom = siblings[first].from;
  const anchor = changeFrom + lines.slice(0, position - first).join('').length;
  return { from: changeFrom, to: changeTo, insert: lines.join(''), anchor };
}

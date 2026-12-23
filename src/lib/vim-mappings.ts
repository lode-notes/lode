const mappingModes = { n: 'normal', i: 'insert', v: 'visual', o: 'operatorPending' } as const;

const namedKeys = 'Esc|CR|BS|Del|Ins|Tab|Space|Left|Right|Up|Down|Home|End|PageUp|PageDown|F(?:[1-9]|1[0-2])';
const namedKey = new RegExp(`<(?:([CSMA]-)+[\\x21-\\x7e]|(?:[CSMA]-)*(?:${namedKeys}))>`, 'y');

function validKeys(sequence: string) {
  for (let index = 0; index < sequence.length;) {
    namedKey.lastIndex = index;
    if (namedKey.test(sequence)) index = namedKey.lastIndex;
    else if (/^(?:<\w{2,}>|<[CSMA]-)/.test(sequence.slice(index))) return false;
    else index++;
  }
  return true;
}

export function parseVimMappings(value: unknown) {
  if (typeof value !== 'string') return { text: '', mappings: [] };
  const lines = value.split(/\r?\n/);
  const seen = new Set<string>();
  const mappings: { mode: (typeof mappingModes)[keyof typeof mappingModes]; from: string; to: string }[] = [];
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    const match = /^([nivo])noremap\s+(\S+)\s+(\S+)$/.exec(line.trim());
    if (!match) return { error: `Line ${index + 1} needs a mapping such as inoremap jk <Esc>.` };
    const [, prefix, from, to] = match;
    const mode = mappingModes[prefix as keyof typeof mappingModes];
    if ((from.startsWith(':') && from !== ':') || /^([1-9]|<Esc>)/.test(from) || !validKeys(from) || (to !== '<Nop>' && !validKeys(to))) {
      return { error: `Line ${index + 1} contains an unsupported Vim key sequence.` };
    }
    const id = `${mode} ${from}`;
    if (seen.has(id)) return { error: `Line ${index + 1} repeats a mapping for ${from}.` };
    seen.add(id);
    mappings.push({ mode, from, to: to === '<Nop>' ? '' : to });
  }
  return { text: value.trim(), mappings };
}

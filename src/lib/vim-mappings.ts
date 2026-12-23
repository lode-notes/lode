const mappingModes = { n: 'normal', i: 'insert', v: 'visual', o: 'operatorPending' } as const;

const namedKeys = 'Esc|CR|BS|Del|Ins|Tab|Space|Left|Right|Up|Down|Home|End|PageUp|PageDown|F(?:[1-9]|1[0-2])';
const namedKey = new RegExp(`<((?:[CAMS]-)*)(${namedKeys}|[\\x21-\\x7e])>`, 'y');

function normalizeKeys(sequence: string, destination = false) {
  let normalized = '';
  for (let index = 0; index < sequence.length;) {
    namedKey.lastIndex = index;
    const match = namedKey.exec(sequence);
    if (match && (match[1] || match[2].length > 1)) {
      const [, flags, key] = match;
      // Match Vim's keyboard event spelling. The engine expands <Esc> as one key.
      const modifiers = [...'CAMS'].filter((flag) => flags.includes(flag + '-')).map((flag) => flag + '-').join('');
      const name = flags && /^[a-z]$/i.test(key) ? (flags.includes('S-') ? key.toUpperCase() : key.toLowerCase()) : key;
      const token = `<${modifiers}${name}>`;
      normalized += destination && token === '<C-[>' ? '<Esc>' : token;
      index = namedKey.lastIndex;
    } else {
      if (/^(?:<\w{2,}>|<[CSMA]-)/.test(sequence.slice(index))) return;
      normalized += sequence[index++];
    }
  }
  return normalized;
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
    const [, prefix, source, destination] = match;
    const mode = mappingModes[prefix as keyof typeof mappingModes];
    const from = normalizeKeys(source);
    const to = destination === '<Nop>' ? '' : normalizeKeys(destination, true);
    if (!from || to === undefined || (from.startsWith(':') && from !== ':') || /^([1-9]|<Esc>)/.test(from)) {
      return { error: `Line ${index + 1} contains an unsupported Vim key sequence.` };
    }
    const id = `${mode} ${from}`;
    if (seen.has(id)) return { error: `Line ${index + 1} repeats a mapping for ${from}.` };
    seen.add(id);
    mappings.push({ mode, from, to });
  }
  return { text: value.trim(), mappings };
}

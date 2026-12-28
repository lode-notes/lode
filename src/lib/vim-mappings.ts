const mappingModes = { n: 'normal', i: 'insert', v: 'visual', o: 'operatorPending' } as const;

const namedKeys = 'Esc CR BS Del Ins Tab Space Left Right Up Down Home End PageUp PageDown'.split(' ');
const namedKey = new RegExp(`<((?:[CAMS]-)*)(${namedKeys.join('|')}|F(?:[1-9]|1[0-2])|[\\x21-\\x7e])>`, 'iy');

function normalizeKeys(sequence: string, destination = false) {
  let normalized = '';
  for (let index = 0; index < sequence.length;) {
    namedKey.lastIndex = index;
    const match = namedKey.exec(sequence);
    if (match && (match[1] || match[2].length > 1)) {
      const flags = match[1].toUpperCase();
      const key = namedKeys.find((name) => name.toLowerCase() === match[2].toLowerCase()) ??
        (/^f\d/i.test(match[2]) ? match[2].toUpperCase() : match[2]);
      // Match Vim's keyboard event spelling. The engine expands <Esc> as one key.
      const modifiers = [...'CAMS'].filter((flag) => flags.includes(flag + '-')).map((flag) => flag + '-').join('');
      const name = flags && /^[a-z]$/i.test(key) ? (flags.includes('S-') ? key.toUpperCase() : key.toLowerCase()) : key;
      const token = `<${modifiers}${name}>`;
      normalized += destination && token === '<C-[>' ? '<Esc>' : token;
      index = namedKey.lastIndex;
    } else {
      if (/^(?:<\w{2,}>|<[CSMA]-)/i.test(sequence.slice(index))) return;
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
    const to = /^<nop>$/i.test(destination) ? '' : normalizeKeys(destination, true);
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

export function importVimrc(value: string) {
  const bindings = new Map<string, string>();
  const skipped: { line: number; text: string; invalidMapping: boolean }[] = [];
  const lines = value.split(/\r?\n/);
  const leaders = { leader: '\\', localleader: '\\' };
  let blockDepth = 0;
  let heredoc: string | undefined;

  for (const [index, raw] of lines.entries()) {
    const text = raw.trim();
    if (!text || text.startsWith('"')) continue;
    const command = text.replace(/^:\s*/, '');
    const skip = (invalidMapping = false) => skipped.push({ line: index + 1, text, invalidMapping });

    if (heredoc !== undefined) {
      if (text === heredoc) heredoc = undefined;
      skip();
      continue;
    }
    const script = /^(?:(?:lua|py(?:thon)?3?|perl|ruby|tcl|mzscheme)\s+<<|(?:let|var|const)\s+.*=<<)\s*(?:(?:trim|eval)\s+)*(\S+)?\s*$/.exec(command);
    if (script) heredoc = script[1] ?? '.';
    const opensBlock = /^(?:if|fu(?:nc|nction)?!?|def!?|for|wh(?:ile)?|try|aug(?:roup)?)(?:\s|$)/.test(command);
    const closesBlock = /^(?:en(?:dif)?|endf(?:unc|unction)?|enddef|endfo(?:r)?|endw(?:hile)?|endt(?:ry)?|aug(?:roup)?\s+END)(?:\s|$)/.test(command);
    if (blockDepth || opensBlock || closesBlock || script) {
      if (closesBlock) blockDepth = Math.max(0, blockDepth - 1);
      else if (opensBlock && !/\|\s*end\w*\s*$/.test(command)) blockDepth++;
      skip();
      continue;
    }
    if (command.includes('|') || lines[index + 1]?.trimStart().startsWith('\\')) {
      skip();
      continue;
    }

    const leader = /^let\s+(?:g:)?map(localleader|leader)\s*=\s*(?:"([ -~]|\\\\)"|'([ -~])')\s*(?:".*)?$/.exec(command);
    if (leader) {
      const key = leader[2] ?? leader[3];
      leaders[leader[1] as keyof typeof leaders] = key === ' ' ? '<Space>' : key === '\\\\' ? '\\' : key;
      continue;
    }

    const mapping = /^([nioxv]?)noremap\s+(?:<silent>\s+)?(\S+)\s+(\S+)$/i.exec(command);
    if (!mapping) {
      skip();
      continue;
    }
    const [, typedMode, source, destination] = mapping;
    const mode = typedMode.toLowerCase().replace('x', 'v');
    const expand = (keys: string) => keys.replace(/<(localleader|leader)>/gi,
      (_, name: string) => leaders[name.toLowerCase() as keyof typeof leaders]);
    const { mappings } = parseVimMappings(`${mode || 'n'}noremap ${expand(source)} ${expand(destination)}`);
    const entry = mappings?.[0];
    // The engine runs its built-in Space motion before waiting for a longer match.
    if (!entry || (mode !== 'i' && /^<Space>./.test(entry.from))) {
      skip(true);
      continue;
    }
    for (const prefix of mode || 'nvo') {
      bindings.set(`${prefix} ${entry.from}`, `${prefix}noremap ${entry.from} ${entry.to || '<Nop>'}`);
    }
  }
  return { text: [...bindings.values()].join('\n'), skipped };
}

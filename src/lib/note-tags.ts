const tagPath = /[\p{L}\p{M}\p{N}_-]+(?:\/[\p{L}\p{M}\p{N}_-]+)*/u.source;
const fullTag = new RegExp(`^${tagPath}$`, 'u');
const inlineTag = new RegExp(`^#(${tagPath})(?![\\p{L}\\p{M}\\p{N}_/-])`, 'u');

export function tagName(input: string) {
  const name = input.trim().replace(/^#/, '').normalize('NFC');
  if (fullTag.test(name) && /\p{L}/u.test(name)) return name;
}

export function tagKey(name: string) {
  return name.normalize('NFC').toLowerCase();
}

export function inlineTagAt(source: string, previous: string | undefined) {
  if (previous && !/[\s([{\u2018\u201c'",;!?*~>]/u.test(previous)) return;
  const match = inlineTag.exec(source);
  if (match && /\p{L}/u.test(match[1])) return { raw: match[0], name: match[1].normalize('NFC') };
}

export function nextInlineTag(source: string) {
  for (const { index } of source.matchAll(/#/g)) {
    if (inlineTagAt(source.slice(index), source[index - 1])) return index;
  }
  return -1;
}

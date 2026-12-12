export function normalizeLineEndings(text: string) {
  return text.replace(/\r\n?/g, '\n');
}

export function cleanText(text: string) {
  return normalizeLineEndings(text.normalize('NFC').replace(/\u00a0/g, ' '));
}

export function normalizeLineEndings(text: string) {
  return text.replace(/\r\n?/g, '\n');
}

export function cleanText(text: string) {
  return normalizeLineEndings(text.normalize('NFC').replace(/\u00a0/g, ' '));
}

export function trimSplitSurrogates(text: string) {
  return text.replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '');
}

const encoder = new TextEncoder();
export const utf8Size = (text: string) => encoder.encode(text).byteLength;

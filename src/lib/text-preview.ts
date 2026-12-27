export const textPreviewByteLimit = 2 * 1024 * 1024;

// Keep the loose-file edit allowlist aligned with is_editable_text in loose_file.rs.
const editableTextExtensions = ['txt', 'csv', 'tsv', 'json', 'yaml', 'yml', 'log', 'ini', 'toml'];
const textExtensions = new Set([
  ...editableTextExtensions, 'text', 'properties', 'cfg', 'conf',
  'xml', 'html', 'htm', 'xhtml', 'css', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx',
  'py', 'rs', 'sh', 'bash', 'zsh', 'sql', 'c', 'h', 'cpp', 'cc', 'hpp', 'java', 'cs', 'go', 'rb',
]);

export function textFileExtension(path: string) {
  return /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() ?? '';
}

export function isTextPreview(path: string) {
  return textExtensions.has(textFileExtension(path));
}

export function isEditableLooseText(path: string) {
  return editableTextExtensions.includes(textFileExtension(path));
}

// The same UTF-8 and binary checks as the native loose-file viewer.
export function decodePreviewText(bytes: ArrayBuffer | Uint8Array) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (!text.includes('\0')) return text;
  } catch {
    // Leave invalid UTF-8 in the attachment or external-file view.
  }
}

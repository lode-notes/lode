import extensions from './external-attachment-extensions.txt?raw';
import { fileName } from './paths';

const externalExtensions = new Set(extensions.trim().split(/\s+/));

export function supportsExternalAttachment(path: string) {
  const extension = /\.[a-z0-9]+$/i.exec(fileName(path))?.[0].slice(1).toLowerCase();
  return extension !== undefined && externalExtensions.has(extension);
}

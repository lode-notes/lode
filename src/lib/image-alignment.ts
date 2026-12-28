export const imageAlignments = ['left', 'center', 'right'] as const;
export type ImageAlignment = typeof imageAlignments[number];

export const imageAlignmentKey = 'lode.image-alignment.v1';
const imageAlignmentSuffix = /^\{align=(left|center|right)\}/;

export function imageAlignmentAt(source: string) {
  const match = imageAlignmentSuffix.exec(source);
  return match && { alignment: normalizeImageAlignment(match[1]), length: match[0].length };
}

export function renderedImageOffset(target: EventTarget | null) {
  if (!(target instanceof HTMLImageElement) || target.closest('[data-embed-path]')) return;
  const parent = target.parentElement;
  if (!parent?.matches('div.inline-image[data-image-offset]')) return;
  const offset = Number(parent.dataset.imageOffset);
  if (Number.isSafeInteger(offset) && offset > 0) return offset;
}

export function normalizeImageAlignment(value: unknown): ImageAlignment {
  return value === 'left' || value === 'right' ? value : 'center';
}

export function loadImageAlignment() {
  try { return normalizeImageAlignment(localStorage.getItem(imageAlignmentKey)); }
  catch { return 'center' as const; }
}

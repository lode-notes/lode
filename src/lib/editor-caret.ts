export interface CaretPreferences {
  shape: 'bar' | 'block' | 'underline';
  blink: boolean;
  overwrite: boolean;
  color?: string;
  vimColor?: string;
}

export const caretStorageKey = 'lode.editor-caret.v1';

export function normalizeCaretPreferences(value: unknown): CaretPreferences {
  const saved = value as Partial<CaretPreferences> | null;
  const shape = saved?.shape;
  return {
    shape: shape === 'block' || shape === 'underline' ? shape : 'bar',
    blink: saved?.blink !== false,
    overwrite: saved?.overwrite === true,
    color: normalizeCaretColor(saved?.color),
    vimColor: normalizeCaretColor(saved?.vimColor),
  };
}

function normalizeCaretColor(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
}

export function loadCaretPreferences(): CaretPreferences {
  try { return normalizeCaretPreferences(JSON.parse(localStorage.getItem(caretStorageKey) ?? 'null')); }
  catch { return normalizeCaretPreferences(null); }
}

export function saveCaretPreferences(caret: CaretPreferences) {
  try { localStorage.setItem(caretStorageKey, JSON.stringify(caret)); }
  catch { /* The editor still uses these preferences for this session. */ }
}

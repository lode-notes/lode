export type BulletMarker = '-' | '*' | '+';

export interface MarkdownFormatOptions {
  bullet: BulletMarker | '';
  trimTrailing: boolean;
  spaceFrontmatter?: boolean;
  spaceHeadings?: boolean;
  spaceFences?: boolean;
  collapseBlankLines?: boolean;
  finalNewline?: boolean;
  fenceLanguage?: string;
}

export const markdownFormatRules = [
  ['trimTrailing', 'Remove trailing whitespace'],
  ['spaceFrontmatter', 'Add a blank line after frontmatter'],
  ['spaceHeadings', 'Add blank lines around headings'],
  ['spaceFences', 'Add blank lines around fenced code blocks'],
  ['collapseBlankLines', 'Keep at most one blank line between blocks'],
  ['finalNewline', 'End the note with a newline'],
] as const;

const formatOptionsKey = 'lode.markdown-format.v1';
export const fenceLanguagePattern = /^[a-z\d][a-z\d_+.#-]{0,31}$/iu;

export function loadMarkdownFormatOptions(): MarkdownFormatOptions {
  const options: MarkdownFormatOptions = { bullet: '-', trimTrailing: true };
  try {
    const saved = JSON.parse(localStorage.getItem(formatOptionsKey) ?? 'null') as Partial<MarkdownFormatOptions> | null;
    if (!saved) return options;
    const { bullet, fenceLanguage } = saved;
    if (bullet === '-' || bullet === '*' || bullet === '+' || bullet === '') options.bullet = bullet;
    if (typeof fenceLanguage === 'string' && fenceLanguagePattern.test(fenceLanguage)) options.fenceLanguage = fenceLanguage;
    for (const [rule] of markdownFormatRules) {
      if (typeof saved[rule] === 'boolean') options[rule] = saved[rule];
    }
  } catch { /* Use defaults if local storage is unavailable. */ }
  return options;
}

export function saveMarkdownFormatOptions(options: MarkdownFormatOptions) {
  try { localStorage.setItem(formatOptionsKey, JSON.stringify(options)); }
  catch { /* Keep the choices for this session. */ }
}

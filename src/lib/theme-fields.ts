export const palette = [
  { label: 'Surfaces', colors: [
    ['paper', 'Editor', '#1e1e1e', '#faf9f5'],
    ['sidebar', 'File explorer', '#252525', '#f2f0e9'],
    ['rail', 'Tool rail', '#212121', '#eeece4'],
    ['panel', 'Right panel', '#252525', '#f5f3ed'],
    ['chrome', 'Toolbar and status', '#252525', '#f2f0e9'],
    ['surface', 'Dialogs and menus', '#2b2b2b', '#faf9f5'],
    ['field', 'Input fields', '#202020', '#fffefa'],
    ['line', 'Borders', '#363636', '#dad7cc'],
  ] },
  { label: 'Text and accents', colors: [
    ['text', 'Text', '#dedede', '#342e25'],
    ['muted', 'Secondary text', '#a6a6a6', '#655e50'],
    ['accent', 'Accent', '#66b58a', '#52663c'],
    ['accent-ink', 'Text on accent', '#142119', '#fffefa'],
    ['highlight', 'Hover and active items', '#303030', '#e9ecdf'],
    ['selection', 'Text selection', '#424242', '#dfe7d2'],
    ['link', 'Links', '#90c7a7', '#52663c'],
    ['quote', 'Quotes and code background', '#262626', '#f0eee6'],
    ['code', 'Inline code', '#d4d4d4', '#765234'],
    ['warning', 'Warnings and broken links', '#e4ad7b', '#914e35'],
  ] },
  { label: 'Headings', colors: [
    ['h1', 'Heading 1', '#f0f0f0', '#302a21'],
    ['h2', 'Heading 2', '#e9e9e9', '#40372b'],
    ['h3', 'Heading 3', '#e2e2e2', '#4c4133'],
    ['h4', 'Heading 4', '#dadada', '#574b3a'],
    ['h5', 'Heading 5', '#cdcdcd', '#5f5343'],
    ['h6', 'Heading 6', '#bfbfbf', '#6b5e4e'],
  ] },
] as const;

type ColorEntry = (typeof palette)[number]['colors'][number];
export type ColorKey = ColorEntry[0];

export const systemUiFont = 'System UI';
export const primaryFont = 'Calibri';
export const defaultInterfaceSize = 14;

export const fontFields = [
  ['interfaceFont', 'Interface font', '--font-ui', primaryFont],
  ['bodyFont', 'Note font', '--font-note', primaryFont],
  ['headingFont', 'Heading font', '--font-heading', ''],
  ['sourceFont', 'Code and source font', '--font-source', 'Monospace'],
] as const;

export const sizeFields = [
  ['interfaceSize', 'Interface size', '--ui-size', 12, 20, 1, defaultInterfaceSize, 'px'],
  ['bodySize', 'Note text size', '--reading-size', 12, 28, 1, 16, 'px'],
  ['sourceSize', 'Code and source size', '--source-size', 11, 24, 1, 13, 'px'],
  ['titleScale', 'Title size', '--title-scale', 110, 170, 5, 130, '%'],
  ['headingScale', 'Heading size', '--heading-scale', 75, 150, 5, 100, '%'],
  ['lineHeight', 'Note line height', '--note-leading', 1.35, 2.1, .05, 1.7, ''],
] as const;

export const colors = palette.flatMap<ColorEntry>(({ colors }) => colors);
export const colorTokens = new Set<string>(colors.map(([key]) => `--${key}`));
export const styleTokens = new Set([...colorTokens, ...fontFields.map(([, , key]) => key), ...sizeFields.map(([, , key]) => key)]);

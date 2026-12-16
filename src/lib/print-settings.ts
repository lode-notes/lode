const paperSizes = {
  a4: [210, 297],
  a5: [148, 210],
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
} as const;

export type PrintSettings = {
  paper: 'auto' | keyof typeof paperSizes | 'custom';
  landscape: boolean;
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
  numbers: boolean;
  backgrounds: boolean;
  outline: boolean;
};

export const defaultPrintSettings: PrintSettings = {
  paper: 'auto', landscape: false, width: 210, height: 297,
  top: 16, right: 16, bottom: 16, left: 16, numbers: false, backgrounds: true, outline: true,
};

function dimensions(settings: PrintSettings) {
  const [width, height] = settings.paper === 'custom' ? [settings.width, settings.height]
    : settings.paper === 'auto' ? paperSizes.letter : paperSizes[settings.paper];
  return settings.landscape ? [height, width] : [width, height];
}

export function printSettingsError(settings: PrintSettings) {
  const [width, height] = dimensions(settings);
  if (![width, height].every((value) => value >= 50 && value <= 1200)) return 'Enter page dimensions from 50 to 1,200 mm.';
  if (![settings.top, settings.right, settings.bottom, settings.left].every((value) => value >= 0 && value <= 100)) {
    return 'Enter margins from 0 to 100 mm.';
  }
  const bottom = settings.numbers ? Math.max(10, settings.bottom) : settings.bottom;
  if (settings.left + settings.right + 10 > width || settings.top + bottom + 10 > height) {
    return 'Leave at least 10 mm for content between the margins.';
  }
}

export function printPageStyle(settings: PrintSettings) {
  if (printSettingsError(settings)) return '';
  const [width, height] = dimensions(settings);
  const size = settings.paper === 'auto' ? settings.landscape ? 'landscape' : 'auto' : `${width}mm ${height}mm`;
  const bottom = settings.numbers ? Math.max(10, settings.bottom) : settings.bottom;
  return `@page lode-note {
    size: ${size};
    margin: ${settings.top}mm ${settings.right}mm ${bottom}mm ${settings.left}mm;
    ${settings.numbers ? '@bottom-center { content: counter(page); color: #495a4e; font: 9pt system-ui; }' : ''}
  }
  ${settings.backgrounds ? '' : '.export-content { print-color-adjust: economy; }'}`;
}

export function previewPageStyle(settings: PrintSettings) {
  if (printSettingsError(settings)) return '';
  const [width] = dimensions(settings);
  return `.standalone-export .export-content:not(.slides) {
    box-sizing: border-box; max-width: ${width}mm;
    padding: ${settings.top}mm ${settings.right}mm ${settings.bottom}mm ${settings.left}mm;
  }`;
}

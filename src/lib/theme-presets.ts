import type { ColorKey, ThemeMode } from './theme';
import type { LayoutPresetName } from './layout';

interface ThemePreset {
  name: string;
  mode: ThemeMode;
  colors: Record<ColorKey, string>;
}

// Keep the original dark palette available to themes that inherit the base colors.
export const legacyDarkColors = {
  paper: '#242522', sidebar: '#20211e', rail: '#1d1e1b', panel: '#222320',
  chrome: '#20211e', surface: '#2a2b27', field: '#1e1f1c', line: '#3d3f38',
  text: '#e9e6de', muted: '#b6b3aa', accent: '#c1d298', 'accent-ink': '#222b18',
  highlight: '#31352b', selection: '#414b34', link: '#c1d298', quote: '#2c2e28',
  code: '#e1c295', warning: '#e4ad7b',
  h1: '#f0ede5', h2: '#e6e2d9', h3: '#ddd9cf', h4: '#d3cfc5', h5: '#c7c3b9', h6: '#bcbaaf',
} as const satisfies Record<ColorKey, string>;

const referenceLightColors = {
  h3: '#4c4133', h4: '#574b3a', h5: '#5f5343', h6: '#6b5e4e', code: '#765234', warning: '#914e35',
};

// Fill in the quiet surfaces and heading hierarchy from each variant's core colors.
function coordinatedPalette({ paper, sidebar, line, text, muted, accent, link = accent, code, warning }: {
  paper: string; sidebar: string; line: string; text: string; muted: string; accent: string; link?: string; code: string; warning: string;
}): Record<ColorKey, string> {
  function mix(first: string, second: string, amount: number) {
    return '#' + [1, 3, 5].map((offset) => {
      const a = parseInt(first.slice(offset, offset + 2), 16);
      const b = parseInt(second.slice(offset, offset + 2), 16);
      return Math.round(a + (b - a) * amount).toString(16).padStart(2, '0');
    }).join('');
  }
  return {
    paper, sidebar, line, text, muted, accent, link, code, warning,
    rail: mix(sidebar, line, .21), panel: mix(paper, sidebar, .58), chrome: sidebar,
    surface: mix(paper, line, .18), field: paper, 'accent-ink': paper,
    highlight: mix(sidebar, accent, .13), selection: mix(paper, accent, .26), quote: mix(paper, accent, .07),
    h1: text, h2: mix(text, accent, .32), h3: mix(text, accent, .52), h4: mix(text, accent, .68),
    h5: mix(text, muted, .50), h6: muted,
  };
}

export const themePresets = {
  'switchyard-dark': {
    name: 'Switchyard', mode: 'dark',
    colors: {
      ...legacyDarkColors,
      paper: '#141b25', sidebar: '#1a2533', panel: '#192331', rail: '#101722', chrome: '#172131',
      surface: '#23334a', field: '#101722', line: '#354963', text: '#e1ebf8', muted: '#adc1dc',
      accent: '#6beacb', 'accent-ink': '#0e281f', highlight: '#25435b', selection: '#2a5070',
      link: '#83d8fe', quote: '#212e42', h1: '#e1ebf8', h2: '#b9dcff', h3: '#a6cea0',
    },
  },
  'switchyard-light': {
    name: 'Switchyard', mode: 'light',
    colors: {
      ...referenceLightColors,
      paper: '#fafcff', sidebar: '#e8eff8', panel: '#edf3fa', rail: '#d8e4f3', chrome: '#e4edf8',
      surface: '#eff5fd', field: '#f8fbff', line: '#c0d0e4', text: '#172c45', muted: '#48627d',
      accent: '#006857', 'accent-ink': '#f5fffd', highlight: '#d3e9ec', selection: '#c9e3f6',
      link: '#155fa1', quote: '#e6eff7', h1: '#172c45', h2: '#214f78', h3: '#355851',
    },
  },
  'folio-dark': {
    name: 'Folio', mode: 'dark',
    colors: {
      ...legacyDarkColors,
      paper: '#27221e', sidebar: '#332920', panel: '#332b23', rail: '#1e1a16', chrome: '#2c231d',
      surface: '#3a2f25', field: '#28211b', line: '#594735', text: '#f3e5d0', muted: '#c5ae93',
      accent: '#f2ab85', 'accent-ink': '#3d2017', highlight: '#47362a', selection: '#634734',
      link: '#ffc4a6', quote: '#362b22', h1: '#fbe4c8', h2: '#efc9a8',
    },
  },
  'folio-light': {
    name: 'Folio', mode: 'light',
    colors: {
      ...referenceLightColors,
      paper: '#f8f0df', sidebar: '#eae0cb', panel: '#eee4d1', rail: '#e2d4b9', chrome: '#f0e6d4',
      surface: '#fff8ed', field: '#f8f1e4', line: '#d9c9ac', text: '#372d24', muted: '#69564a',
      accent: '#8e442d', 'accent-ink': '#fff9ef', highlight: '#e7d8bf', selection: '#ebceb4',
      link: '#8e442d', quote: '#f0e4d2', h1: '#452c23', h2: '#633d2e',
    },
  },
  'lode-green-dark': {
    name: 'Lode Green', mode: 'dark',
    colors: {
      paper: '#202820', sidebar: '#262e24', rail: '#1b241c', panel: '#252e25',
      chrome: '#232b22', surface: '#2e382c', field: '#1d251e', line: '#465443',
      text: '#ece8d7', muted: '#b9c3ac', accent: '#c1d298', 'accent-ink': '#222b18',
      highlight: '#34402f', selection: '#43553a', link: '#c8d8a9', quote: '#293326',
      code: '#e2bd89', warning: '#e4ad7b',
      h1: '#f2ecd7', h2: '#e5e4bc', h3: '#d9dfb8', h4: '#cdd6ad', h5: '#c6c9a4', h6: '#bbc3a7',
    },
  },
  'lode-green-light': {
    name: 'Lode Green', mode: 'light',
    colors: {
      paper: '#faf6e9', sidebar: '#eceede', rail: '#e1e8d2', panel: '#f1efdf',
      chrome: '#e8ecdb', surface: '#fffaf0', field: '#fffcf3', line: '#c9cfb6',
      text: '#283527', muted: '#59634c', accent: '#3c613e', 'accent-ink': '#f9faf0',
      highlight: '#e1e9d3', selection: '#d6e3c4', link: '#365d3d', quote: '#eef0df',
      code: '#755737', warning: '#8b5035',
      h1: '#263a28', h2: '#365035', h3: '#3d573a', h4: '#475c40', h5: '#4e5e45', h6: '#56604a',
    },
  },
  nord: {
    name: 'Nord', mode: 'dark',
    colors: {
      paper: '#2e3440', sidebar: '#3b4252', rail: '#303746', panel: '#3b4252',
      chrome: '#3b4252', surface: '#434c5e', field: '#2e3440', line: '#4c566a',
      text: '#eceff4', muted: '#d8dee9', accent: '#88c0d0', 'accent-ink': '#2e3440',
      highlight: '#434c5e', selection: '#4c566a', link: '#a3c7e9', quote: '#3b4252',
      code: '#8fbcbb', warning: '#ebcb8b',
      h1: '#dc9299', h2: '#ebcb8b', h3: '#a3be8c', h4: '#cdb1c9', h5: '#8fbcbb', h6: '#b0c7dd',
    },
  },
  dracula: {
    name: 'Dracula', mode: 'dark',
    colors: {
      paper: '#1c1622', sidebar: '#18121d', rail: '#120d16', panel: '#1e1522',
      chrome: '#18101a', surface: '#2a1d2d', field: '#17101b', line: '#493348',
      text: '#f5e9ef', muted: '#c3b2c2', accent: '#f38aa5', 'accent-ink': '#24111d',
      highlight: '#352336', selection: '#4c2b48', link: '#caa9fb', quote: '#271927',
      code: '#f6bb88', warning: '#ffaaa0',
      h1: '#fff0ed', h2: '#f38aa5', h3: '#caa9fb', h4: '#edb28b', h5: '#9ad4dd', h6: '#bdb0be',
    },
  },
  'tokyo-night': {
    name: 'Tokyo Night Storm', mode: 'dark',
    colors: {
      paper: '#21263a', sidebar: '#1b2033', rail: '#161a2a', panel: '#1d2236',
      chrome: '#1a1f32', surface: '#2b314a', field: '#191e30', line: '#424e70',
      text: '#d4dcff', muted: '#aeb9df', accent: '#86aafa', 'accent-ink': '#151b2d',
      highlight: '#2d3756', selection: '#34466e', link: '#8fddfb', quote: '#282f47',
      code: '#e6b87a', warning: '#ffab76',
      h1: '#e0e6ff', h2: '#92b4ff', h3: '#c4a4fc', h4: '#88d5f7', h5: '#a4d378', h6: '#abb7e2',
    },
  },
  'catppuccin-mocha': {
    name: 'Catppuccin Mocha', mode: 'dark',
    colors: {
      paper: '#2a2225', sidebar: '#261e22', rail: '#21191e', panel: '#2c2226',
      chrome: '#2b2125', surface: '#3a2e32', field: '#231b1f', line: '#584349',
      text: '#f5e4dc', muted: '#cfb7b6', accent: '#edb2a1', 'accent-ink': '#342024',
      highlight: '#403037', selection: '#57404b', link: '#ddc4f3', quote: '#392a2c',
      code: '#f2bb93', warning: '#f7d09a',
      h1: '#f9e7db', h2: '#edb2a1', h3: '#ddc4f3', h4: '#e5c098', h5: '#bfd3b2', h6: '#cfb7b6',
    },
  },
  'oled-black': {
    name: 'OLED Black', mode: 'dark',
    colors: {
      paper: '#000000', sidebar: '#000000', rail: '#000000', panel: '#000000',
      chrome: '#000000', surface: '#070b08', field: '#000000', line: '#284036',
      text: '#d9e8df', muted: '#94ab9c', accent: '#6efa9c', 'accent-ink': '#000000',
      highlight: '#10241a', selection: '#17472d', link: '#81eeb0', quote: '#08130d',
      code: '#8fe9a7', warning: '#f3bd7b',
      h1: '#a5ffbf', h2: '#8ff5ad', h3: '#80e7a1', h4: '#abe6be', h5: '#acd4b8', h6: '#9abda5',
    },
  },
  'solarized-light': {
    name: 'Solarized Light', mode: 'light',
    colors: {
      paper: '#fdf6e3', sidebar: '#eee8d5', rail: '#e9e0c9', panel: '#f4edd9',
      chrome: '#eee8d5', surface: '#fff8e8', field: '#fffbef', line: '#c9c1aa',
      text: '#314950', muted: '#4e6267', accent: '#00668c', 'accent-ink': '#fff8e8',
      highlight: '#ebe2ca', selection: '#d7e6da', link: '#006894', quote: '#eee8d5',
      code: '#82530e', warning: '#9b400e',
      h1: '#073642', h2: '#0d5d71', h3: '#15685e', h4: '#565596', h5: '#7b5b12', h6: '#586e75',
    },
  },
  'rose-pine-dawn': {
    name: 'Rosé Pine Dawn', mode: 'light',
    colors: {
      paper: '#fff3ed', sidebar: '#f9e5e8', rail: '#f4dce2', panel: '#fcebed',
      chrome: '#fae6e9', surface: '#fff7f2', field: '#fff9f6', line: '#ddbac8',
      text: '#4a3045', muted: '#74516a', accent: '#a13765', 'accent-ink': '#fff8f5',
      highlight: '#f8dce7', selection: '#f3cede', link: '#824369', quote: '#fae5df',
      code: '#865036', warning: '#963d50',
      h1: '#522d48', h2: '#9b3d65', h3: '#81446e', h4: '#965044', h5: '#754e75', h6: '#74516a',
    },
  },
  'gruvbox-light': {
    name: 'Gruvbox Light', mode: 'light',
    colors: {
      paper: '#fbf1c7', sidebar: '#ebdbb2', rail: '#e2d1a8', panel: '#f2e5bc',
      chrome: '#ebdbb2', surface: '#f9f5d7', field: '#fff9df', line: '#c6b38b',
      text: '#3c3836', muted: '#5c5143', accent: '#85390e', 'accent-ink': '#fff9df',
      highlight: '#ebdbb2', selection: '#e0d1a6', link: '#076678', quote: '#ebdbb2',
      code: '#754316', warning: '#9d0006',
      h1: '#3c3836', h2: '#85390e', h3: '#076678', h4: '#38634a', h5: '#8f3f71', h6: '#665c54',
    },
  },
  'cloud-blue': {
    name: 'Cloud Blue', mode: 'light',
    colors: {
      paper: '#edf7ff', sidebar: '#dfedfa', rail: '#d1e6f9', panel: '#e5f1fb',
      chrome: '#dfedfa', surface: '#f5faff', field: '#fbfdff', line: '#afc5da',
      text: '#203a56', muted: '#45617a', accent: '#285995', 'accent-ink': '#f7fbff',
      highlight: '#d8e9f9', selection: '#c9e2fa', link: '#1c5790', quote: '#e1effb',
      code: '#425286', warning: '#864018',
      h1: '#1b3657', h2: '#245487', h3: '#2e6198', h4: '#326678', h5: '#4b5791', h6: '#4b637d',
    },
  },
  'mint-green': {
    name: 'Mint Green', mode: 'light',
    colors: {
      paper: '#eff9f0', sidebar: '#e0efe2', rail: '#d4e8d8', panel: '#e7f3e8',
      chrome: '#e0efe2', surface: '#f6fbf6', field: '#fcfefb', line: '#b1c9b7',
      text: '#254432', muted: '#4a6251', accent: '#245d42', 'accent-ink': '#f6fbf6',
      highlight: '#dceee0', selection: '#cce6d2', link: '#24624c', quote: '#e1f0e4',
      code: '#435d2b', warning: '#854623',
      h1: '#1d442e', h2: '#245d42', h3: '#2f674f', h4: '#426237', h5: '#37646a', h6: '#486653',
    },
  },
  'nord-light': {
    name: 'Nord Light', mode: 'light',
    colors: {
      paper: '#fcfdff', sidebar: '#eceff4', rail: '#e5e9f0', panel: '#eceff4',
      chrome: '#eceff4', surface: '#f7f9fc', field: '#ffffff', line: '#d8dee9',
      text: '#2e3440', muted: '#4c566a', accent: '#3f638d', 'accent-ink': '#fcfdff',
      highlight: '#e5e9f0', selection: '#d8dee9', link: '#355d88', quote: '#eceff4',
      code: '#315d68', warning: '#943d49',
      h1: '#913c47', h2: '#795722', h3: '#476444', h4: '#744f71', h5: '#356567', h6: '#4c566a',
    },
  },
  'dracula-light': {
    name: 'Dracula Light', mode: 'light',
    colors: coordinatedPalette({ paper: '#fbf4ee', sidebar: '#eee1e5', line: '#cdb6c3', text: '#302030', muted: '#6c5264', accent: '#95334c', link: '#633d87', code: '#81482e', warning: '#902c42' }),
  },
  'tokyo-day': {
    name: 'Tokyo Night Day', mode: 'light',
    colors: coordinatedPalette({ paper: '#f4f6fd', sidebar: '#e6ebfa', line: '#b9c5e2', text: '#232c48', muted: '#4d587a', accent: '#3159a4', link: '#216481', code: '#805328', warning: '#9a4b36' }),
  },
  'catppuccin-latte': {
    name: 'Catppuccin Latte', mode: 'light',
    colors: {
      paper: '#fff4e6', sidebar: '#f2e4d8', rail: '#ead9ce', panel: '#f6e9dd',
      chrome: '#f1e2d5', surface: '#fff8ee', field: '#fffbf5', line: '#d5bcaf',
      text: '#423038', muted: '#70585c', accent: '#925140', 'accent-ink': '#fff7ee',
      highlight: '#f0ded0', selection: '#edd2c8', link: '#6f4c87', quote: '#f5e1ce',
      code: '#79492e', warning: '#963d48',
      h1: '#473037', h2: '#854a3a', h3: '#6f4c87', h4: '#755337', h5: '#52664e', h6: '#70585c',
    },
  },
  'terminal-light': {
    name: 'Terminal Light', mode: 'light', colors: coordinatedPalette({ paper: '#f5f8f4', sidebar: '#e6ece6', line: '#b7c4bb', text: '#18241d', muted: '#4a5c50', accent: '#22613c', code: '#6a542a', warning: '#8a4727' }),
  },
  'solarized-dark': {
    name: 'Solarized Dark', mode: 'dark',
    colors: {
      paper: '#002b36', sidebar: '#073642', rail: '#002b36', panel: '#073642',
      chrome: '#073642', surface: '#073642', field: '#002b36', line: '#36545e',
      text: '#a5b1af', muted: '#93a1a1', accent: '#3aada4', 'accent-ink': '#002b36',
      highlight: '#10414c', selection: '#1b4b54', link: '#67adce', quote: '#073642',
      code: '#c8a252', warning: '#df9568',
      h1: '#eee8d5', h2: '#a9b7b1', h3: '#84b9ac', h4: '#a6a8cb', h5: '#bfaf72', h6: '#93a1a1',
    },
  },
  'rose-pine': {
    name: 'Rosé Pine', mode: 'dark',
    colors: {
      paper: '#281d2a', sidebar: '#332333', rail: '#231923', panel: '#362637',
      chrome: '#332333', surface: '#3e2a3a', field: '#2c202c', line: '#68485c',
      text: '#fae9ee', muted: '#d0b0c5', accent: '#f5aac8', 'accent-ink': '#382030',
      highlight: '#4b3044', selection: '#633d55', link: '#efb8dc', quote: '#402a37',
      code: '#f4bd9e', warning: '#f7bb99',
      h1: '#ffe6ec', h2: '#f5aac8', h3: '#efb8dc', h4: '#f4bd9e', h5: '#dfb9eb', h6: '#d0b0c5',
    },
  },
  'gruvbox-dark': {
    name: 'Gruvbox Dark', mode: 'dark', colors: coordinatedPalette({ paper: '#282421', sidebar: '#32302b', line: '#534b40', text: '#ebdbb2', muted: '#bdae93', accent: '#fabd69', link: '#a2c8b1', code: '#e5b875', warning: '#f4a383' }),
  },
  'cloud-blue-dark': {
    name: 'Cloud Blue Dark', mode: 'dark', colors: coordinatedPalette({ paper: '#172536', sidebar: '#1c2d41', line: '#3d556d', text: '#dbeaf7', muted: '#a6bfd7', accent: '#99cbf9', link: '#aeddfb', code: '#e4c2a0', warning: '#efb097' }),
  },
  'mint-green-dark': {
    name: 'Mint Green Dark', mode: 'dark', colors: coordinatedPalette({ paper: '#14231d', sidebar: '#1a2c24', line: '#3a5547', text: '#e0efe4', muted: '#abc5b6', accent: '#a0dfba', code: '#d3cb95', warning: '#ebb49a' }),
  },
  'blueprint-dark': {
    name: 'Blueprint', mode: 'dark', colors: coordinatedPalette({ paper: '#102236', sidebar: '#142e48', line: '#3e6587', text: '#e1effb', muted: '#aac4dc', accent: '#7be3ff', link: '#a1dbff', code: '#bbdaff', warning: '#f3bf80' }),
  },
  'blueprint-light': {
    name: 'Blueprint', mode: 'light', colors: coordinatedPalette({ paper: '#f2f8fe', sidebar: '#dbeaf9', line: '#a3bed8', text: '#142f4a', muted: '#47647e', accent: '#145f96', link: '#145786', code: '#344f7b', warning: '#904532' }),
  },
  'newsprint-dark': {
    name: 'Newsprint', mode: 'dark', colors: coordinatedPalette({ paper: '#25221e', sidebar: '#302b25', line: '#61564b', text: '#f0e8da', muted: '#c1b4a3', accent: '#e99d88', link: '#edb59d', code: '#e4c4a1', warning: '#f3b186' }),
  },
  'newsprint-light': {
    name: 'Newsprint', mode: 'light', colors: coordinatedPalette({ paper: '#fcf6e8', sidebar: '#eee4d3', line: '#bcad98', text: '#29221c', muted: '#64594d', accent: '#95372e', link: '#823c30', code: '#68482f', warning: '#923b2d' }),
  },
  'nocturne-dark': {
    name: 'Nocturne', mode: 'dark', colors: coordinatedPalette({ paper: '#1b1728', sidebar: '#241d35', line: '#514665', text: '#f1ebf8', muted: '#c1b3d2', accent: '#d5b6ff', link: '#b9ccff', code: '#e6b8ce', warning: '#f9b3a4' }),
  },
  'nocturne-light': {
    name: 'Nocturne', mode: 'light', colors: coordinatedPalette({ paper: '#faf7fe', sidebar: '#eee8f7', line: '#cfc2e0', text: '#332742', muted: '#655875', accent: '#69438e', link: '#445c96', code: '#79486c', warning: '#973e55' }),
  },
} as const satisfies Record<string, ThemePreset>;

export type ThemePresetId = keyof typeof themePresets;
export const themePresetIds = Object.keys(themePresets) as ThemePresetId[];

export const themeFamilies = {
  classic: { dark: undefined, light: undefined },
  switchyard: { dark: 'switchyard-dark', light: 'switchyard-light' },
  folio: { dark: 'folio-dark', light: 'folio-light' },
  terminal: { dark: 'oled-black', light: 'terminal-light' },
  blueprint: { dark: 'blueprint-dark', light: 'blueprint-light' },
  newsprint: { dark: 'newsprint-dark', light: 'newsprint-light' },
  nocturne: { dark: 'nocturne-dark', light: 'nocturne-light' },
  'lode-green': { dark: 'lode-green-dark', light: 'lode-green-light' },
  nord: { dark: 'nord', light: 'nord-light' },
  dracula: { dark: 'dracula', light: 'dracula-light' },
  tokyo: { dark: 'tokyo-night', light: 'tokyo-day' },
  catppuccin: { dark: 'catppuccin-mocha', light: 'catppuccin-latte' },
  solarized: { dark: 'solarized-dark', light: 'solarized-light' },
  'rose-pine': { dark: 'rose-pine', light: 'rose-pine-dawn' },
  gruvbox: { dark: 'gruvbox-dark', light: 'gruvbox-light' },
  'cloud-blue': { dark: 'cloud-blue-dark', light: 'cloud-blue' },
  'mint-green': { dark: 'mint-green-dark', light: 'mint-green' },
} as const satisfies Record<string, Record<ThemeMode, ThemePresetId | undefined>>;

export type ThemeFamilyId = keyof typeof themeFamilies;
export const formerBundledThemes = { 'lode.switchyard': 'switchyard', 'lode.folio': 'folio' } as const;
export const themeFamilyIds = Object.keys(themeFamilies) as ThemeFamilyId[];

export const themeFamilyLayouts = {
  classic: { dark: 'Balanced', light: 'Read' },
  switchyard: 'Left dock',
  folio: 'Writing',
  terminal: 'Terminal',
  blueprint: 'Drafting',
  newsprint: 'Read',
  nocturne: 'Focus',
  'lode-green': 'Field notes',
  nord: 'Balanced',
  dracula: 'Focus',
  tokyo: 'Stacked',
  catppuccin: 'Writing',
  solarized: 'Reference',
  'rose-pine': 'Read',
  gruvbox: 'Left dock',
  'cloud-blue': 'Browse',
  'mint-green': 'Writing',
} as const satisfies Record<ThemeFamilyId, LayoutPresetName | Record<ThemeMode, LayoutPresetName>>;

export function themeFamily(preset?: ThemePresetId): ThemeFamilyId {
  return themeFamilyIds.find((id) => themeFamilies[id].dark === preset || themeFamilies[id].light === preset) ?? 'classic';
}

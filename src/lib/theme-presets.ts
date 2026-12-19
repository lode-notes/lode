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
      paper: '#182433', sidebar: '#152131', panel: '#1a283a', rail: '#131e2d', chrome: '#142032',
      surface: '#22344a', field: '#152131', line: '#385169', text: '#deedf5', muted: '#a7bfd0',
      accent: '#6beacb', 'accent-ink': '#0e281f', highlight: '#234254', selection: '#28536a',
      link: '#8edbfa', quote: '#203246', code: '#b4e8aa', warning: '#ffcb82',
      h1: '#e0f1fa', h2: '#8ee9d3', h3: '#a8d9fd', h4: '#b4e8aa', h5: '#e8cc9d', h6: '#a7bfd0',
    },
  },
  'switchyard-light': {
    name: 'Switchyard', mode: 'light',
    colors: {
      paper: '#f2f8fa', sidebar: '#e3edf3', panel: '#e9f1f6', rail: '#d7e5ed', chrome: '#ddeaf0',
      surface: '#f5fafd', field: '#f7fbfe', line: '#afc8d6', text: '#183142', muted: '#455f71',
      accent: '#006957', 'accent-ink': '#f4fffc', highlight: '#d2e8e8', selection: '#c4dde9',
      link: '#235f92', quote: '#e1eef2', code: '#3d6143', warning: '#8e4b21',
      h1: '#183142', h2: '#006957', h3: '#235f92', h4: '#3d6143', h5: '#775629', h6: '#455f71',
    },
  },
  'folio-dark': {
    name: 'Folio', mode: 'dark',
    colors: {
      paper: '#2b2622', sidebar: '#302923', panel: '#332c26', rail: '#241f1b', chrome: '#2c2520',
      surface: '#3a3029', field: '#29231f', line: '#5c4c3e', text: '#f1e6d6', muted: '#c5b49f',
      accent: '#e7ab8d', 'accent-ink': '#35241f', highlight: '#40342b', selection: '#5b4539',
      link: '#efbda0', quote: '#352d27', code: '#e2bd91', warning: '#f0b28e',
      h1: '#f8ecdb', h2: '#e9d4bc', h3: '#e3c9af', h4: '#d8bea5', h5: '#d0b99f', h6: '#c5b49f',
    },
  },
  'folio-light': {
    name: 'Folio', mode: 'light',
    colors: {
      paper: '#f8f0df', sidebar: '#eee6d4', panel: '#f1e8d7', rail: '#e6dcc7', chrome: '#eee6d6',
      surface: '#fff8ea', field: '#fffaf0', line: '#d0bea1', text: '#342a23', muted: '#655347',
      accent: '#8e442d', 'accent-ink': '#fff9ef', highlight: '#e8ddc7', selection: '#ecd1b8',
      link: '#8e442d', quote: '#f1e6d2', code: '#795031', warning: '#943f30',
      h1: '#3f2d22', h2: '#51382b', h3: '#5c4132', h4: '#624736', h5: '#685047', h6: '#655347',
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
      paper: '#181b30', sidebar: '#171c34', rail: '#121628', panel: '#1c2038',
      chrome: '#15172b', surface: '#262944', field: '#111629', line: '#475071',
      text: '#eeeffc', muted: '#b4bbd9', accent: '#cebfff', 'accent-ink': '#23203c',
      highlight: '#323659', selection: '#484d79', link: '#9fdcf4', quote: '#242941',
      code: '#ffd5af', warning: '#ffb4a4',
      h1: '#f5edff', h2: '#d9caff', h3: '#b3d5f9', h4: '#aee0e0', h5: '#ead0e8', h6: '#bbc3e2',
    },
  },
  'catppuccin-mocha': {
    name: 'Catppuccin Mocha', mode: 'dark',
    colors: {
      paper: '#2e211b', sidebar: '#291d18', rail: '#211612', panel: '#30221c',
      chrome: '#2b1c16', surface: '#3b2a22', field: '#241813', line: '#695043',
      text: '#faebda', muted: '#d5bbab', accent: '#f0be89', 'accent-ink': '#342118',
      highlight: '#4a3328', selection: '#594035', link: '#edbfd6', quote: '#3c2921',
      code: '#e8cc9d', warning: '#ffc098',
      h1: '#fff0d9', h2: '#f2c38f', h3: '#ebc1d6', h4: '#cfdbb3', h5: '#e0c3a8', h6: '#d5bbab',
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
      paper: '#fff7f3', sidebar: '#f6e9ee', rail: '#f1e3ee', panel: '#f6ebf2',
      chrome: '#f7eaf0', surface: '#fff8f7', field: '#fffaf7', line: '#d3adc5',
      text: '#39283d', muted: '#694e67', accent: '#963a68', 'accent-ink': '#fff7fa',
      highlight: '#f2dce9', selection: '#edd0e3', link: '#634884', quote: '#f7e8ec',
      code: '#824a43', warning: '#973c50',
      h1: '#4e2d48', h2: '#8b3a66', h3: '#674785', h4: '#825045', h5: '#386369', h6: '#694e67',
    },
  },
  'gruvbox-light': {
    name: 'Gruvbox Light', mode: 'light',
    colors: {
      paper: '#fbf1c7', sidebar: '#ecdcac', rail: '#e4cfa0', panel: '#f2e3b7',
      chrome: '#ecdcac', surface: '#fff4cf', field: '#fff7d6', line: '#baa576',
      text: '#3c3836', muted: '#64543d', accent: '#8c3d13', 'accent-ink': '#fff6d5',
      highlight: '#e9d4a4', selection: '#e0c894', link: '#135d63', quote: '#f0dfb1',
      code: '#795017', warning: '#9d2720',
      h1: '#3c3836', h2: '#8c3d13', h3: '#135d63', h4: '#4a622e', h5: '#853f65', h6: '#64543d',
    },
  },
  'strawberry-milk-light': {
    name: 'Strawberry Milk', mode: 'light',
    colors: {
      paper: '#fff9f7', sidebar: '#fcedf4', rail: '#f5e3f0', panel: '#f9edf6',
      chrome: '#f9e8f1', surface: '#fff7fc', field: '#fffdfb', line: '#dcb1cc',
      text: '#40263d', muted: '#694d65', accent: '#a43568', 'accent-ink': '#fff8fb',
      highlight: '#f6dce8', selection: '#efd0e5', link: '#644580', quote: '#f9eaf4',
      code: '#794957', warning: '#993c52',
      h1: '#803660', h2: '#8e3a67', h3: '#68477f', h4: '#7d4c64', h5: '#575086', h6: '#694d65',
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
    colors: {
      paper: '#fff8f2', sidebar: '#f4ebf2', rail: '#ece4f0', panel: '#f7eced',
      chrome: '#f8eef3', surface: '#fff7f7', field: '#fffbf8', line: '#cbb8d0',
      text: '#352942', muted: '#5d4f69', accent: '#714481', 'accent-ink': '#fff8ff',
      highlight: '#eaddf0', selection: '#e5cde8', link: '#2b547d', quote: '#f3e7ed',
      code: '#804735', warning: '#923c4a',
      h1: '#392844', h2: '#6c427b', h3: '#345b82', h4: '#346268', h5: '#774957', h6: '#5d4f69',
    },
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
      paper: '#241d2d', sidebar: '#271d31', rail: '#1c1626', panel: '#2b2037',
      chrome: '#231a30', surface: '#332640', field: '#1d1628', line: '#664a70',
      text: '#faedf7', muted: '#d0b9d2', accent: '#ffacd4', 'accent-ink': '#3c1d36',
      highlight: '#443152', selection: '#56375e', link: '#d9bcff', quote: '#34253d',
      code: '#ffcaac', warning: '#ffb6af',
      h1: '#fff0f7', h2: '#fbb4d7', h3: '#dcbfff', h4: '#ffd0b5', h5: '#a7dedb', h6: '#d0b9d2',
    },
  },
  'gruvbox-dark': {
    name: 'Gruvbox Dark', mode: 'dark',
    colors: {
      paper: '#282624', sidebar: '#32302b', rail: '#222120', panel: '#34312b',
      chrome: '#302d27', surface: '#3c3836', field: '#282624', line: '#625546',
      text: '#ebdbb2', muted: '#bdae93', accent: '#fabd69', 'accent-ink': '#33271d',
      highlight: '#403930', selection: '#504237', link: '#a9c9ae', quote: '#32302b',
      code: '#e9bb70', warning: '#fb9a78',
      h1: '#fbf1c7', h2: '#fabd69', h3: '#a9c9ae', h4: '#b8bb71', h5: '#d7a3bc', h6: '#bdae93',
    },
  },
  'strawberry-milk-dark': {
    name: 'Strawberry Milk', mode: 'dark',
    colors: {
      paper: '#2a2031', sidebar: '#302238', rail: '#211929', panel: '#33243a',
      chrome: '#302036', surface: '#3e2b47', field: '#231b2b', line: '#6e4b6b',
      text: '#fff0f8', muted: '#d6b9d0', accent: '#f7acd2', 'accent-ink': '#3d2440',
      highlight: '#4a3251', selection: '#5c3d60', link: '#ddc4ff', quote: '#392941',
      code: '#f6c9cf', warning: '#ffc1bb',
      h1: '#ffe1ef', h2: '#f7acd2', h3: '#e2c9ff', h4: '#f6c9cf', h5: '#cbd3ff', h6: '#d6b9d0',
    },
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
  'strawberry-milk': { dark: 'strawberry-milk-dark', light: 'strawberry-milk-light' },
} as const satisfies Record<string, Record<ThemeMode, ThemePresetId | undefined>>;

export type ThemeFamilyId = keyof typeof themeFamilies;
export const formerBundledThemes = { 'lode.switchyard': 'switchyard', 'lode.folio': 'folio' } as const;
export const themeFamilyIds = Object.keys(themeFamilies) as ThemeFamilyId[];

export const themeFamilyLayouts = {
  classic: { dark: 'Balanced', light: 'Read' },
  switchyard: 'Workbench',
  folio: 'Manuscript',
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
  'strawberry-milk': 'Writing',
} as const satisfies Record<ThemeFamilyId, LayoutPresetName | Record<ThemeMode, LayoutPresetName>>;

export function themeFamily(preset?: ThemePresetId): ThemeFamilyId {
  return themeFamilyIds.find((id) => themeFamilies[id].dark === preset || themeFamilies[id].light === preset) ?? 'classic';
}

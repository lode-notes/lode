<script lang="ts">
  import type { Snippet } from 'svelte';
  import Moon from '@lucide/svelte/icons/moon';
  import Palette from '@lucide/svelte/icons/palette';
  import Paintbrush from '@lucide/svelte/icons/paintbrush';
  import Layers from '@lucide/svelte/icons/layers';
  import Sun from '@lucide/svelte/icons/sun';
  import Type from '@lucide/svelte/icons/type';
  import { appearanceTypography, colorValue, palette, paletteOverrides, selectThemeFamily, setAppearanceTypography, setPaletteOverrides, switchThemeMode, typingOptions } from '../lib/theme';
  import type { ThemeDefaults, ThemeMode, ThemePreferences } from '../lib/theme';
  import type { StyleManager } from '../lib/style-manager.svelte';
  import type { StylePackage } from '../lib/style-library';
  import { themeFamilies, themeFamily, themeFamilyIds, themePresets } from '../lib/theme-presets';
  import { referenceThemes } from '../lib/reference-themes';
  import TypographySettings from './TypographySettings.svelte';
  import StyleLibrary from './StyleLibrary.svelte';

  type Section = 'colors' | 'typography' | 'themes';
  let { theme, activeStyle, defaults, styleManager, section, onsection, onchange, onlayout, children }: {
    theme: ThemePreferences;
    activeStyle?: StylePackage;
    defaults?: ThemeDefaults;
    styleManager: StyleManager;
    section: Section;
    onsection: (section: Section) => void;
    onchange: (theme: ThemePreferences) => void;
    onlayout: (name: string) => void;
    children: Snippet;
  } = $props();

  const id = $props.id();
  const sections = [{ key: 'colors', label: 'Colors', icon: Palette }, { key: 'typography', label: 'Typography', icon: Type }, { key: 'themes', label: 'Themes', icon: Paintbrush }] as const;
  const watching = $derived(!!styleManager.watch);
  const editingStyle = $derived(!!activeStyle && theme.styles[theme.mode] === activeStyle.id);
  const effective = $derived(editingStyle ? theme : { ...theme, styles: { ...theme.styles, [theme.mode]: undefined } });
  const overrides = $derived(paletteOverrides(effective));
  const selectedFamily = $derived(themeFamily(theme.presets[theme.mode]));
  const classic = $derived(selectThemeFamily(theme, 'classic'));

  function variantName(family: (typeof themeFamilyIds)[number], mode: ThemeMode, custom: boolean) {
    const id = themeFamilies[family][mode];
    return id ? themePresets[id].name : custom ? 'Custom' : mode === 'dark' ? 'Graphite' : 'Paper';
  }

  function sectionKeys(event: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = sections.findIndex(({ key }) => key === section);
    const next = sections[event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1
      : (index + (event.key === 'ArrowLeft' ? -1 : 1) + sections.length) % sections.length].key;
    onsection(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  }

  function selectStyle(style: StylePackage) {
    styleManager.stopWatch();
    const mode = style.modes.includes(theme.mode) ? theme.mode : style.modes[0];
    onchange({ ...theme, mode, styles: { ...theme.styles, [mode]: style.id } });
    styleManager.resume();
  }

  function changePalette(value: NonNullable<typeof overrides>) {
    onchange({ ...setPaletteOverrides(effective, value), styles: theme.styles });
  }

  function resetColor(key: keyof NonNullable<typeof overrides>) {
    const next = { ...overrides };
    delete next[key];
    changePalette(next);
  }
</script>

{#snippet colorMode()}
  <fieldset class="palette-group">
    <legend>Color mode</legend>
    <div class="theme-switch">
      <button class="secondary" aria-pressed={theme.mode === 'dark'} onclick={() => onchange(switchThemeMode(theme, 'dark', activeStyle))}><Moon size={16} /> Dark</button>
      <button class="secondary" aria-pressed={theme.mode === 'light'} onclick={() => onchange(switchThemeMode(theme, 'light', activeStyle))}><Sun size={16} /> Light</button>
    </div>
  </fieldset>
{/snippet}

<div class="appearance">
  <div class="section-tabs appearance-tabs" role="tablist" aria-label="Appearance sections">
    {#each sections as { key, label, icon: Icon } (key)}
      <button role="tab" id={`${id}-tab-${key}`} aria-controls={`${id}-panel-${key}`} aria-selected={section === key}
        tabindex={section === key ? 0 : -1} onclick={() => onsection(key)} onkeydown={sectionKeys}><Icon size={16} /> {label}</button>
    {/each}
  </div>

  <div class="appearance-panel" id={`${id}-panel-colors`} role="tabpanel" aria-labelledby={`${id}-tab-colors`} hidden={section !== 'colors'}>
    {#if section === 'colors'}{@render colorMode()}{/if}
    {#if activeStyle}<p class="muted">{activeStyle.name}{watching ? ' · watching CSS; color edits paused' : ' · custom colors saved per theme'}</p>{/if}
    <button class="secondary" disabled={watching || !Object.keys(overrides ?? {}).length}
      onclick={() => changePalette({})}>Reset colors to theme defaults</button>
    {#each palette as group (group.label)}
      <fieldset class="palette-group">
        <legend>{group.label}</legend>
        <div class="palette-colors">
          {#each group.colors as [key, label] (key)}
            {@const value = colorValue(effective, key, theme.mode, defaults)}
            <div class="palette-color">
              <input type="color" {value} aria-label={label} disabled={watching}
                oninput={(event) => changePalette({ ...overrides, [key]: event.currentTarget.value })} />
              <span>{label}<small>{overrides?.[key]?.toUpperCase() ?? defaults?.rawColors[key] ?? value.toUpperCase()}</small></span>
              {#if overrides?.[key]}<button class="icon-button small" aria-label={`Reset ${label}`} title={`Reset ${label}`} disabled={watching} onclick={() => resetColor(key)}>↶</button>{/if}
            </div>
          {/each}
        </div>
      </fieldset>
    {/each}
    {#if section === 'colors'}{@render children()}{/if}
  </div>
  <div class="appearance-panel" id={`${id}-panel-typography`} role="tabpanel" aria-labelledby={`${id}-tab-typography`} hidden={section !== 'typography'}>
    {#if section === 'typography'}
      <TypographySettings typography={appearanceTypography(effective)} typing={theme.typography} {defaults} disabled={watching}
        ontyping={(key, value) => onchange({ ...theme, typography: { ...theme.typography, [key]: value } })}
        onchange={(typography) => onchange({ ...setAppearanceTypography(effective, typography), styles: theme.styles })}
        onreset={() => onchange({ ...setAppearanceTypography(effective, Object.fromEntries(typingOptions.flatMap(([key]) =>
          !editingStyle && theme.typography[key] !== undefined ? [[key, theme.typography[key]]] : []))), styles: theme.styles })} />
      {@render children()}
    {/if}
  </div>
  <div class="appearance-panel" id={`${id}-panel-themes`} role="tabpanel" aria-labelledby={`${id}-tab-themes`} hidden={section !== 'themes'}>
    {#if section === 'themes'}
      {@render colorMode()}
      <fieldset class="palette-group">
        <legend>Built-in themes</legend>
        <p class="theme-preset-hint muted">Themes apply immediately. Each has a light and dark version.</p>
        <div class="theme-presets">
          {#each themeFamilyIds as family (family)}
            {@const key = themeFamilies[family][theme.mode]}
            {@const colors = key ? themePresets[key].colors : undefined}
            <button class="theme-preset" aria-pressed={!activeStyle && selectedFamily === family} onclick={() => {
              styleManager.stopWatch(); onchange(selectThemeFamily(theme, family));
            }}>
              <span class="theme-preview" aria-hidden="true" style:--preview-paper={colors?.paper ?? colorValue(classic, 'paper')}
                style:--preview-sidebar={colors?.sidebar ?? colorValue(classic, 'sidebar')} style:--preview-accent={colors?.accent ?? colorValue(classic, 'accent')}><span></span></span>
              <strong>{variantName(family, theme.mode, Boolean(Object.keys(theme.colors[theme.mode]).length))}</strong>
            </button>
          {/each}
          {#each referenceThemes as bundled (bundled.id)}
            <button class="theme-preset" title={bundled.description} aria-pressed={!watching && activeStyle?.id === bundled.id}
              disabled={!styleManager.ready || styleManager.safe || styleManager.busy}
              onclick={() => selectStyle(styleManager.selectedTheme(bundled.id, theme.mode) ?? bundled)}>
              <span class="theme-preview theme-preview-package" aria-hidden="true"><Layers size={18} /></span>
              <strong>{bundled.name}</strong>
            </button>
          {/each}
        </div>
      </fieldset>
      {#if editingStyle && !watching && activeStyle?.layout}
        {@const name = activeStyle.layout}
        <button class="secondary" onclick={() => onlayout(name)}>Apply {name} layout</button>
      {/if}
      <StyleLibrary manager={styleManager} mode={theme.mode} selected={theme.styles[theme.mode]} onselect={selectStyle} />
    {/if}
  </div>
</div>

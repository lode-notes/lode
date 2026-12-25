<script lang="ts">
  import type { Snippet } from 'svelte';
  import { appearanceTypography, builtInTypographyDefaults, colorValue, palette, paletteOverrides, selectThemeFamily, setAppearanceTypography, setPaletteOverrides, switchThemeMode, typingOptions } from '../lib/theme';
  import type { AppearanceSection, ThemeDefaults, ThemeMode, ThemePreferences } from '../lib/theme';
  import type { StyleManager } from '../lib/style-manager.svelte';
  import type { StylePackage } from '../lib/style-library';
  import type { StyleSettingsSource, StyleValues } from '../lib/style-settings';
  import { themeFamilies, themeFamily, themeFamilyIds, themeFamilyLayouts, themePresets } from '../lib/theme-presets';
  import { t } from '../lib/i18n.svelte';
  import { localizedThemeLabel } from '../lib/theme-labels.svelte';
  import TypographySettings from './TypographySettings.svelte';
  import StyleLibrary from './StyleLibrary.svelte';
  import StyleOptions from './StyleOptions.svelte';
  import WorkspaceStyleSettings from './WorkspaceStyleSettings.svelte';

  let { theme, activeStyle, configurableStyles, defaults, styleManager, section, lineNumbers, foldArrows,
    onsection, onchange, onlayout, onlinenumbers, onfoldarrows, children }: {
    theme: ThemePreferences;
    activeStyle?: StylePackage;
    configurableStyles: StyleSettingsSource[];
    defaults?: ThemeDefaults;
    styleManager: StyleManager;
    section: AppearanceSection;
    lineNumbers: boolean;
    foldArrows: boolean;
    onsection: (section: AppearanceSection) => void;
    onchange: (theme: ThemePreferences) => void;
    onlayout: (name: string) => void;
    onlinenumbers: (value: boolean) => void;
    onfoldarrows: (value: boolean) => void;
    children: Snippet;
  } = $props();

  const id = $props.id();
  const sections = $derived([{ key: 'colors', label: t("Colors") }, { key: 'typography', label: t("Typography") },
    { key: 'themes', label: t("Themes") }, { key: 'styles', label: t("Style settings") }] as const);
  const watching = $derived(!!styleManager.watch);
  const editingStyle = $derived(!!activeStyle && theme.styles[theme.mode] === activeStyle.id);
  const selectedFamily = $derived(themeFamily(theme.presets[theme.mode]));
  const familyLayout = $derived(themeFamilyLayouts[selectedFamily]);
  const suggestedLayout = $derived(activeStyle ? (editingStyle && !watching ? activeStyle.layout : undefined)
    : typeof familyLayout === 'string' ? familyLayout : familyLayout[theme.mode]);
  const typographyDefaults = $derived(defaults ?? {
    colors: {}, rawColors: {}, rawSizes: {}, typography: builtInTypographyDefaults(theme) ?? {},
  });
  const effective = $derived(editingStyle ? theme : { ...theme, styles: { ...theme.styles, [theme.mode]: undefined } });
  const overrides = $derived(paletteOverrides(effective));
  const classic = $derived(selectThemeFamily(theme, 'classic'));

  function variantName(family: (typeof themeFamilyIds)[number], mode: ThemeMode, custom: boolean) {
    const id = themeFamilies[family][mode];
    return id ? themePresets[id].name : custom ? t('Custom') : mode === 'dark' ? t('Graphite') : t('Paper');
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

  function changeStyleSettings(key: string, values: StyleValues) {
    const styleSettings = { ...theme.styleSettings };
    if (Object.keys(values).length) styleSettings[key] = values;
    else delete styleSettings[key];
    onchange({ ...theme, styleSettings });
  }
</script>

{#snippet colorMode()}
  <fieldset id="settings-color-mode" class="palette-group">
    <legend>{t('Color mode')}</legend>
    <div class="theme-switch">
      <button class="secondary" aria-pressed={theme.mode === 'dark'} onclick={() => onchange(switchThemeMode(theme, 'dark', activeStyle))}>{t('Dark')}</button>
      <button class="secondary" aria-pressed={theme.mode === 'light'} onclick={() => onchange(switchThemeMode(theme, 'light', activeStyle))}>{t('Light')}</button>
    </div>
  </fieldset>
{/snippet}

<div class="appearance">
  <div class="section-tabs appearance-tabs" role="tablist" aria-label={t('Appearance sections')}>
    {#each sections as { key, label } (key)}
      <button role="tab" id={`${id}-tab-${key}`} aria-controls={`${id}-panel-${key}`} aria-selected={section === key}
        tabindex={section === key ? 0 : -1} onclick={() => onsection(key)} onkeydown={sectionKeys}>{localizedThemeLabel(label)}</button>
    {/each}
  </div>

  <div class="appearance-panel" id={`${id}-panel-colors`} role="tabpanel" aria-labelledby={`${id}-tab-colors`} hidden={section !== 'colors'}>
    {#if section === 'colors'}{@render colorMode()}{/if}
    {#if activeStyle}<p class="muted">{activeStyle.name}{watching ? ` · ${t('watching CSS; color edits paused')}` : ` · ${t('custom colors saved per theme')}`}</p>{/if}
    <button class="secondary" disabled={watching || !Object.keys(overrides ?? {}).length}
      onclick={() => changePalette({})}>{t('Reset colors to theme defaults')}</button>
    {#each palette as group (group.label)}
      <fieldset class="palette-group">
        <legend>{localizedThemeLabel(group.label)}</legend>
        <div class="palette-colors">
          {#each group.colors as [key, label] (key)}
            {@const value = colorValue(effective, key, theme.mode, defaults)}
            <div class="palette-color">
              <input id={`settings-color-${key}`} type="color" {value} aria-label={localizedThemeLabel(label)} disabled={watching}
                oninput={(event) => changePalette({ ...overrides, [key]: event.currentTarget.value })} />
      <span>{localizedThemeLabel(label)}<small>{overrides?.[key]?.toUpperCase() ?? defaults?.rawColors[key] ?? value.toUpperCase()}</small></span>
              {#if overrides?.[key]}<button class="icon-button small" aria-label={t('Reset {label}', { label: localizedThemeLabel(label) })} title={t('Reset {label}', { label: localizedThemeLabel(label) })} disabled={watching} onclick={() => resetColor(key)}>↶</button>{/if}
            </div>
          {/each}
        </div>
      </fieldset>
    {/each}
    {#if section === 'colors'}{@render children()}{/if}
  </div>
  <div class="appearance-panel" id={`${id}-panel-typography`} role="tabpanel" aria-labelledby={`${id}-tab-typography`} hidden={section !== 'typography'}>
    {#if section === 'typography'}
      <TypographySettings typography={appearanceTypography(effective)} typing={theme.typography} editorSideDividers={theme.editorSideDividers} defaults={typographyDefaults} disabled={watching}
        {lineNumbers} {onlinenumbers} {foldArrows} {onfoldarrows}
        oneditorsidedividers={(editorSideDividers) => onchange({ ...theme, editorSideDividers })}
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
      <fieldset id="settings-built-in-themes" class="palette-group">
        <legend>{t('Built-in themes')}</legend>
        <p class="theme-preset-hint muted">{t('Themes apply immediately. Apply a layout to change your sidebars and note view.')}</p>
        {#if !activeStyle}
          <div class="layout-actions">
            {#if suggestedLayout && suggestedLayout !== 'Balanced'}
              <button class="secondary" onclick={() => onlayout(suggestedLayout)}>{t('Apply {layout} layout', { layout: suggestedLayout })}</button>
            {/if}
            <button class="secondary" onclick={() => onlayout('Balanced')}>{t('Default layout')}</button>
          </div>
        {/if}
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
        </div>
      </fieldset>
      {#if activeStyle && suggestedLayout}
        <div class="layout-actions">
          <button class="secondary" onclick={() => onlayout(suggestedLayout)}>{t('Apply {layout} layout', { layout: suggestedLayout })}</button>
          <button class="secondary" onclick={() => onlayout('Balanced')}>{t('Default layout')}</button>
        </div>
      {/if}
      <StyleLibrary manager={styleManager} mode={theme.mode} selected={theme.styles[theme.mode]} onselect={selectStyle} />
    {/if}
  </div>
  <div class="appearance-panel" id={`${id}-panel-styles`} role="tabpanel" aria-labelledby={`${id}-tab-styles`} hidden={section !== 'styles'}>
    {#if section === 'styles'}
      <WorkspaceStyleSettings {theme} {onchange} />
      {#if configurableStyles.length}
        {@render colorMode()}
        {#each configurableStyles as source (source.key)}
          <StyleOptions {source} mode={theme.mode} values={theme.styleSettings[source.key] ?? {}} onchange={(values) => changeStyleSettings(source.key, values)} />
        {/each}
      {:else if styleManager.safe || styleManager.suspended}
        <p class="muted" role="status">{t('Custom styles are paused.')}</p>
      {/if}
    {/if}
  </div>
</div>

<style>
  .layout-actions { display: flex; flex-wrap: wrap; gap: 7px; }
  .layout-actions + .theme-presets { margin-block-start: 9px; }
</style>

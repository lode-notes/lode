<script module lang="ts">
  import { invoke, isTauri } from '@tauri-apps/api/core';
  import { mobileApp } from '../lib/mobile';

  let installedFonts: Promise<string[]> | undefined;

  function listFonts() {
    if (!isTauri() || mobileApp) return Promise.resolve([]);
    return installedFonts ??= invoke<string[]>('system_font_families').then((families) =>
      [...new Set(families)].sort((a, b) => a.localeCompare(b)),
    ).catch(() => {
      installedFonts = undefined;
      return [];
    });
  }
</script>

<script lang="ts">
  import { fontFields, sizeFields, typingOptions } from '../lib/theme';
  import type { ThemeDefaults, Typography, TypingPreferences } from '../lib/theme';

  let { typography, typing = typography, editorSideDividers, defaults, disabled, onchange, ontyping, oneditorsidedividers, onreset }: {
    typography: Typography; typing?: TypingPreferences; defaults?: ThemeDefaults; disabled?: boolean;
    editorSideDividers: boolean; oneditorsidedividers: (value: boolean) => void;
    onchange: (value: Typography) => void; ontyping: (key: keyof TypingPreferences, value: boolean) => void; onreset: () => void;
  } = $props();
  const fonts = listFonts();
</script>

<fieldset class="palette-group">
  <legend>Editor</legend>
  <label class="check-label">
    <input type="checkbox" class="settings-switch" checked={editorSideDividers}
      onchange={(event) => oneditorsidedividers(event.currentTarget.checked)} /> Show editor side dividers
  </label>
</fieldset>

<fieldset class="palette-group typography-typing">
  <legend>As you type</legend>
  {#each typingOptions as [key, label, enabled] (key)}
    <label class="check-label">
      <input type="checkbox" class="settings-switch" checked={typing[key] ?? enabled}
        onchange={(event) => ontyping(key, event.currentTarget.checked)} /> {label}
    </label>
  {/each}
  <p class="typography-hint muted">Applies as you type. Press Backspace right after a replacement to undo it.</p>
</fieldset>

<fieldset class="palette-group" {disabled}>
  <legend>Font families</legend>
  <div class="typography-fields">
    {#each fontFields as [key, label, , fallback] (key)}
      <label>{label}
        <input type="text" list="system-font-families" value={typography[key] ?? ''} placeholder={defaults?.typography[key] ?? fallback}
          maxlength="200" oninput={(event) => onchange({ ...typography, [key]: event.currentTarget.value })} />
      </label>
    {/each}
  </div>
  <datalist id="system-font-families">
    {#await fonts then families}
      {#each families as family (family)}<option value={family}></option>{/each}
    {/await}
  </datalist>
  <p class="typography-hint muted">Search installed fonts or type a name. Clear the field to reset.</p>
</fieldset>

<fieldset class="palette-group" {disabled}>
  <legend>Size and spacing</legend>
  <div class="typography-fields typography-ranges">
    {#each sizeFields as [key, label, , min, max, step, fallback, unit] (key)}
      {@const value = typography[key] ?? defaults?.typography[key] ?? fallback}
      <label for={`typography-${key}`}><span>{label}<output>{typography[key] === undefined && defaults?.typography[key] === undefined && defaults?.rawSizes[key] ? defaults.rawSizes[key] : `${Math.round(value * 100) / 100}${unit}`}</output></span>
        <input id={`typography-${key}`} type="range" {min} {max} {step} {value}
          oninput={(event) => onchange({ ...typography, [key]: event.currentTarget.valueAsNumber })} />
      </label>
    {/each}
  </div>
  <p class="typography-hint muted">Title size is relative to Heading 1.</p>
</fieldset>

<button class="secondary" disabled={disabled || ![...fontFields, ...sizeFields].some(([key]) => typography[key] !== undefined)} onclick={onreset}>Reset typography to theme defaults</button>

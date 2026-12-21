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
  import { tick } from 'svelte';
  import { fontFields, primaryFont, sizeFields, systemUiFont, typingOptions } from '../lib/theme';
  import type { ThemeDefaults, Typography, TypingPreferences } from '../lib/theme';

  let { typography, typing = typography, editorSideDividers, lineNumbers, foldArrows, defaults, disabled,
    onchange, ontyping, oneditorsidedividers, onlinenumbers, onfoldarrows, onreset }: {
    typography: Typography; typing?: TypingPreferences; defaults?: ThemeDefaults; disabled?: boolean;
    editorSideDividers: boolean; oneditorsidedividers: (value: boolean) => void;
    lineNumbers: boolean; onlinenumbers: (value: boolean) => void;
    foldArrows: boolean; onfoldarrows: (value: boolean) => void;
    onchange: (value: Typography) => void; ontyping: (key: keyof TypingPreferences, value: boolean) => void; onreset: () => void;
  } = $props();
  type FontKey = (typeof fontFields)[number][0];
  const [interfaceSize, ...noteSizes] = sizeFields;
  const id = $props.id();
  const pinnedFonts = [systemUiFont, primaryFont];
  let availableFonts = $state<string[]>([]);
  let enteringCustom = $state<Partial<Record<FontKey, boolean>>>({});
  void listFonts().then((families) => {
    availableFonts = families.filter((family) => !pinnedFonts.some((pinned) => pinned.toLowerCase() === family.toLowerCase()));
  });

  function setFont(key: FontKey, value: string) {
    const next = { ...typography };
    if (value) next[key] = value;
    else delete next[key];
    onchange(next);
  }

  async function chooseFont(key: FontKey, value: string | null) {
    enteringCustom[key] = value === null;
    if (value === null) {
      await tick();
      document.getElementById(`${id}-${key}-custom`)?.focus();
    } else setFont(key, value);
  }
</script>

{#snippet sizeControl([key, label, , min, max, step, fallback, unit]: (typeof sizeFields)[number])}
  {@const value = typography[key] ?? defaults?.typography[key] ?? fallback}
  {@const display = typography[key] === undefined && defaults?.typography[key] === undefined && defaults?.rawSizes[key]
    ? defaults.rawSizes[key] : `${Math.round(value * 100) / 100}${unit}`}
  <label for={`typography-${key}`}><span>{label}<output aria-hidden="true">{display}</output></span>
    <input id={`typography-${key}`} type="range" {min} {max} {step} {value} aria-valuetext={display}
      oninput={(event) => onchange({ ...typography, [key]: event.currentTarget.valueAsNumber })} />
  </label>
{/snippet}

<fieldset class="palette-group" {disabled}>
  <legend>Interface</legend>
  <div class="typography-fields typography-ranges">
    {@render sizeControl(interfaceSize)}
  </div>
</fieldset>

<fieldset class="palette-group" {disabled}>
  <legend>Note size and spacing</legend>
  <div class="typography-fields typography-ranges">
    {#each noteSizes as field (field[0])}
      {@render sizeControl(field)}
    {/each}
  </div>
  <p class="typography-hint muted">Note text size applies to Live Preview and Read. Code and source size controls Source view. Title size is relative to Heading 1.</p>
</fieldset>

<fieldset class="palette-group">
  <legend>Editor</legend>
  <label class="check-label">
    <input type="checkbox" class="settings-switch" checked={lineNumbers}
      onchange={(event) => onlinenumbers(event.currentTarget.checked)} /> Show line numbers
  </label>
  <label class="check-label">
    <input type="checkbox" class="settings-switch" checked={foldArrows}
      onchange={(event) => onfoldarrows(event.currentTarget.checked)} /> Show fold arrows
  </label>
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
      {@const saved = typography[key] ?? ''}
      {@const named = /^system[ -]ui$/i.test(saved) ? systemUiFont : saved}
      {@const match = [...pinnedFonts, ...availableFonts].find((family) => family.toLowerCase() === named.toLowerCase())}
      {@const defaultFont = defaults?.typography[key] ?? (key === 'bodyFont' ? typography.interfaceFont ?? defaults?.typography.interfaceFont ?? fallback : fallback)}
      <div class="font-field">
        <label for={`${id}-${key}`}>{label}</label>
        <select id={`${id}-${key}`} title={defaultFont ? `Theme default: ${defaultFont}` : undefined}
          bind:value={() => enteringCustom[key] ? null : match ?? named, (value) => chooseFont(key, value)}>
          {#each pinnedFonts as font (font)}<option value={font}>{font}</option>{/each}
          <option value="">{defaultFont === primaryFont ? 'Theme default (Calibri)' : 'Theme default'}</option>
          {#if named && !match}<option value={named}>{named}</option>{/if}
          <option value={null}>Custom font…</option>
          {#if availableFonts.length}
            <optgroup label="Installed fonts">
              {#each availableFonts as font (font)}<option value={font}>{font}</option>{/each}
            </optgroup>
          {/if}
        </select>
        {#if enteringCustom[key]}
          <label for={`${id}-${key}-custom`}>Custom {label.toLowerCase()}
            <input id={`${id}-${key}-custom`} type="text" value={saved} maxlength="200"
              oninput={(event) => setFont(key, event.currentTarget.value)} />
          </label>
        {/if}
      </div>
    {/each}
  </div>
</fieldset>

<button class="secondary" disabled={disabled || ![...fontFields, ...sizeFields].some(([key]) => typography[key] !== undefined)} onclick={() => {
  enteringCustom = {};
  onreset();
}}>Reset typography to theme defaults</button>

<style>
  .font-field { display: grid; align-content: start; gap: 6px; min-width: 0; }
  .font-field select { width: 100%; min-width: 0; background: var(--field); border: 1px solid var(--line); }
</style>

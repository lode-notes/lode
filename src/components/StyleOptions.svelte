<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import { exportSettingsFile, importSettingsFile } from '../lib/settings-transfer';
  import { acceptsStyleValue, decodeStylePreset, encodeStylePreset, maxStylePresetBytes, styleValue, styleValueKey } from '../lib/style-settings';
  import type { StyleOption, StyleSettingsSource, StyleValues } from '../lib/style-settings';
  import type { ThemeMode } from '../lib/theme';

  let { source, mode, values, onchange, shared = false }: {
    source: StyleSettingsSource; mode: ThemeMode; values: StyleValues; onchange: (values: StyleValues) => void; shared?: boolean;
  } = $props();

  const id = $props.id();
  let busy = $state(false);
  let error = $state('');
  let status = $state('');
  let disposed = false;
  onDestroy(() => { disposed = true; });

  function change(option: StyleOption, value: unknown, input?: HTMLInputElement) {
    error = status = '';
    const key = styleValueKey(option, mode);
    if (shared && value === '') {
      const next = { ...values };
      delete next[key];
      onchange(next);
      return;
    }
    if (!acceptsStyleValue(option, value)) {
      if (input) input.value = String(shared ? values[key] ?? '' : styleValue(option, values, mode));
      error = t('Enter a valid value for {label}.', { label: option.label });
      return;
    }
    const next = { ...values, [key]: value };
    if (!shared && value === styleValue(option, {}, mode)) delete next[key];
    onchange(next);
  }

  async function transfer(action: 'import' | 'export') {
    busy = true;
    error = status = '';
    try {
      if (action === 'export') {
        if (await exportSettingsFile('style-preset', encodeStylePreset(source, values))) status = t('Style preset exported.');
      } else {
        const text = await importSettingsFile('style-preset', maxStylePresetBytes);
        if (text === undefined || disposed) return;
        onchange(decodeStylePreset(source, text));
        status = t('Style preset imported.');
      }
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { busy = false; }
  }
</script>

<fieldset class="palette-group style-options">
  <legend>{source.name}{#if !shared} <span class="muted">· {source.key.startsWith('theme:') ? t('Theme') : t('Snippet')}</span>{/if}</legend>
  {#each source.groups as group, index (index)}
    <details open={!group.collapsed}>
      <summary>{group.title}</summary>
      {#each group.settings as option (option.id)}
        {@const field = `${id}-${option.id}`}
        {@const value = shared ? values[styleValueKey(option, mode)] ?? '' : styleValue(option, values, mode)}
        {@const hasOverride = Object.hasOwn(values, styleValueKey(option, mode))}
        {@const description = option.description ? `${field}-description` : undefined}
        <div class="option-row">
          <div class="option-label">
            <label for={field}>{shared ? t(option.label) : option.label}</label>
            {#if typeof option.default === 'object'}<small class="mode muted">{mode === 'dark' ? t('Dark') : t('Light')}</small>{/if}
            {#if option.description}<small class="muted" id={description}>{shared ? t(option.description) : option.description}</small>{/if}
          </div>
          <div class="option-input">
            {#if option.type === 'toggle'}
              <input id={field} aria-describedby={description} type="checkbox" class="settings-switch" checked={value === true}
                onchange={(event) => change(option, event.currentTarget.checked)} />
            {:else if option.type === 'select' || option.type === 'variant'}
              <select id={field} aria-describedby={description} value={String(value)} onchange={(event) => change(option, event.currentTarget.value)}>
                {#if shared}<option value="">{t('Theme default')}</option>{/if}
                {#each option.options as choice (choice.value)}<option value={choice.value}>{choice.label}</option>{/each}
              </select>
            {:else if option.type === 'range'}
              <input id={field} aria-describedby={description} type="range" min={option.min} max={option.max} step={option.step} value={Number(value)}
                oninput={(event) => change(option, event.currentTarget.valueAsNumber)} />
              <output for={field}>{value}{option.unit}</output>
            {:else if option.type === 'number'}
              <input id={field} aria-describedby={description} type="number" min={option.min} max={option.max} step={option.step} value={value === '' ? '' : Number(value)}
                placeholder={shared ? t('Theme default') : undefined}
                onchange={(event) => change(option, shared && !event.currentTarget.value && !event.currentTarget.validity.badInput ? '' : event.currentTarget.valueAsNumber, event.currentTarget)} />
              {#if option.unit}<span class="muted">{option.unit}</span>{/if}
            {:else if option.type === 'color'}
              <input type="color" aria-label={t('Pick {label}', { label: option.label })} value={String(value).slice(0, 7) || '#808080'}
                oninput={(event) => change(option, event.currentTarget.value + String(value).slice(7))} />
              <input id={field} aria-describedby={description} type="text" value={String(value)} maxlength="9" spellcheck="false" placeholder={shared ? t('Theme default') : undefined}
                onchange={(event) => change(option, event.currentTarget.value.trim(), event.currentTarget)} />
            {:else}
              <input id={field} aria-describedby={description} type="text" value={String(value)} maxlength="200" spellcheck="false" placeholder={shared ? t('Theme default') : undefined}
                onchange={(event) => change(option, event.currentTarget.value.trim(), event.currentTarget)} />
            {/if}
          </div>
          <button class="icon-button small" aria-label={t('Reset {label}', { label: option.label })} title={t('Reset {label}', { label: option.label })}
            disabled={!hasOverride} onclick={() => change(option, shared ? '' : styleValue(option, {}, mode))}>↶</button>
        </div>
      {/each}
    </details>
  {/each}
  {#if source.invalid}<p class="muted">{t('Some controls could not be loaded. Check the stylesheet’s')} <code>@lode-settings</code> {t('blocks.')}</p>{/if}
  {#if source.groups.length}
    <div class="option-actions">
      {#if !shared}
        <button class="secondary" disabled={busy} onclick={() => transfer('import')}>{t('Import preset')}</button>
        <button class="secondary" disabled={busy} onclick={() => transfer('export')}>{t('Export preset')}</button>
      {/if}
      <button class="secondary" disabled={busy || !Object.keys(values).length} onclick={() => { error = status = ''; onchange({}); }}>{shared ? t('Use theme defaults') : t('Reset all')}</button>
    </div>
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if status}<p class="muted" role="status">{status}</p>{/if}
</fieldset>

<style>
  .style-options legend span, .mode { font-weight: 400; }
  details + details { border-block-start: 1px solid var(--line); }
  summary { padding-block: .55rem; cursor: pointer; font-weight: 600; }
  .option-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; align-items: center; gap: .5rem; padding-block: .35rem; }
  .option-label small[id] { display: block; margin-top: .15rem; }
  .mode { margin-inline-start: .25rem; }
  .option-input, .option-actions { display: flex; gap: .4rem; align-items: center; min-width: 0; }
  .option-actions { flex-wrap: wrap; border-block-start: 1px solid var(--line); padding-block: .55rem .15rem; }
  .option-input :is(select, input[type='text'], input[type='number']) {
    width: 100%; min-width: 0; padding: .35rem .4rem; color: var(--text); background: var(--field); border: 1px solid var(--line); border-radius: var(--lode-control-radius);
  }
  input[type='color'] { width: 2.25rem; flex: none; }
  input[type='range'] { width: 100%; min-width: 0; accent-color: var(--accent); }
  output { font: .75rem var(--mono); white-space: nowrap; }
  .style-options p { margin-block: .4rem 0; }
  @media (max-width: 580px) {
    .option-row { grid-template-columns: minmax(0, 1fr) auto; }
    .option-label { grid-column: 1 / -1; }
  }
</style>

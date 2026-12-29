<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { PerformanceSetting, PerformanceSettings } from '../lib/performance-settings';
  import { settingsSwitch } from './SettingsSwitch.svelte';

  let { settings, windowsDesktop, graphics, graphicsPending, graphicsError, onchange, ongraphics }: {
    settings: PerformanceSettings;
    windowsDesktop: boolean;
    graphics: { enabled: boolean; enabledAtLaunch: boolean } | undefined;
    graphicsPending: boolean;
    graphicsError: string;
    onchange: <K extends PerformanceSetting>(setting: K, value: PerformanceSettings[K]) => void;
    ongraphics: (enabled: boolean) => void;
  } = $props();

  const performanceOptions = $derived([
    ['popupBlur', t('Blur behind dialogs'), t('Blur the workspace behind dialogs and sidebar drawers.')],
    ['hoverPreviews', t('Hover previews'), t('Preview linked notes on hover.')],
    ['smoothScrolling', t('Smooth navigation scrolling'), t('Animate jumps in Reading view and sidebars.')],
    ['graphAcceleration', t('Accelerate graph rendering'), t('On by default. Use WebGL for graph lines and distant nodes when supported, with a Canvas 2D fallback.')],
    ['canvasAcceleration', t('Accelerate Canvas pan and zoom'), t('On by default. Let the webview composite Canvas cards and connections as one layer while panning and zooming.')],
  ] as const);
</script>

<fieldset class="palette-group">
  <legend>{t('Performance')}</legend>
  <div class="performance-options">
    {#if windowsDesktop}
      {@render settingsSwitch({
        id: 'setting-hardware-acceleration', label: t('Hardware acceleration'), descriptionId: 'performance-hardware-acceleration',
        description: t('Let Windows use the GPU for the app interface and scrolling when available. Changes take effect after restarting Lode.'),
        checked: graphics?.enabled ?? true, disabled: !graphics || graphicsPending, onchange: ongraphics,
      })}
      {#if graphicsError}<p class="settings-error" role="alert">{graphicsError}</p>
      {:else if graphics && graphics.enabled !== graphics.enabledAtLaunch}
        <p class="muted setting-description" role="status">{t('Restart Lode to apply hardware acceleration changes.')}</p>
      {/if}
    {/if}
    <div class="settings-row">
      <div>
        <label for="setting-animations">{t('Interface animations')}</label>
        <p id="performance-animations" class="muted setting-description">
          {t('Add subtle motion to dialogs, menus, tabs, and sidebars, and allow the editor caret to blink. System follows your device’s reduced-motion preference.')}
        </p>
      </div>
      <select id="setting-animations" value={String(settings.animations)} aria-describedby="performance-animations"
        onchange={(event) => {
          const { value } = event.currentTarget;
          onchange('animations', value === 'system' ? 'system' : value === 'true');
        }}>
        <option value="system">{t('System')}</option>
        <option value="true">{t('On')}</option>
        <option value="false">{t('Off')}</option>
      </select>
    </div>
    {#each performanceOptions as [setting, label, description]}
      {@render settingsSwitch({
        id: `setting-${setting}`, label, description, descriptionId: `performance-${setting}`,
        checked: settings[setting], onchange: (checked) => onchange(setting, checked),
      })}
    {/each}
  </div>
</fieldset>

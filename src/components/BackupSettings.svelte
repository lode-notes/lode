<script lang="ts">
  import { backupIntervals } from '../lib/backup-settings';
  import type { BackupRule, BackupSettings, BackupTier } from '../lib/backup-settings';
  import DocsLink from './DocsLink.svelte';

  let { settings, onchange }: { settings: BackupSettings; onchange: (settings: BackupSettings) => void } = $props();

  const groups = [
    { tier: 'small', label: 'Notes smaller than 1 MB' },
    { tier: 'large', label: 'Notes 1 MB or larger' },
  ] as const;

  function setRule(tier: BackupTier, update: Partial<BackupRule>) {
    onchange({ ...settings, [tier]: { ...settings[tier], ...update } });
  }

  function setNumber(tier: BackupTier, key: 'copies' | 'characters', input: HTMLInputElement) {
    const minimum = key === 'copies' ? 0 : 1;
    const value = input.valueAsNumber;
    if (Number.isSafeInteger(value) && value >= minimum) setRule(tier, { [key]: value });
    else input.value = String(settings[tier][key]);
  }
</script>

<div class="layout-settings">
  {#each groups as { tier, label } (tier)}
    {@const rule = settings[tier]}
    <fieldset class="palette-group">
      <legend>{label}</legend>
      <div class="layout-controls">
        <label>Copies to keep<input type="number" min="0" step="1" value={rule.copies}
          onchange={(event) => setNumber(tier, 'copies', event.currentTarget)} /></label>
        <label>Back up<select value={rule.trigger}
          onchange={(event) => setRule(tier, { trigger: event.currentTarget.value === 'changes' ? 'changes' : 'interval' })}>
          <option value="interval">On a schedule</option>
          <option value="changes">After a number of edits</option>
        </select></label>
        {#if rule.trigger === 'interval'}
          <label>Interval<select value={rule.minutes}
            onchange={(event) => setRule(tier, { minutes: Number(event.currentTarget.value) })}>
            {#each backupIntervals as [minutes, interval] (minutes)}
              <option value={minutes}>{interval}</option>
            {/each}
          </select></label>
        {:else}
          <label>Characters added or deleted<input type="number" min="1" step="1" value={rule.characters}
            onchange={(event) => setNumber(tier, 'characters', event.currentTarget)} /></label>
        {/if}
      </div>
    </fieldset>
  {/each}
  <p class="muted setting-description">Set the limit to 0 to turn off automatic backups for that group. Lower limits delete the oldest backups first. See <DocsLink path="/notes/file-recovery/#set-an-automatic-backup-schedule">backup and recovery details</DocsLink>.</p>
</div>

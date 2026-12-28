<script lang="ts">
  import type { Snippet } from 'svelte';
  import { backupIntervals, shortensSnapshotRetention } from '../lib/backup-settings';
  import type { BackupRule, BackupSettings, BackupTier } from '../lib/backup-settings';
  import { confirm } from '../lib/confirm-dialog';
  import DocsLink from './DocsLink.svelte';
  import { t } from '../lib/i18n.svelte';

  let { settings, onchange, children }: { settings: BackupSettings; onchange: (settings: BackupSettings) => void; children: Snippet } = $props();

  const groups = $derived([
    { tier: 'small', label: t('Notes smaller than 1 MB') },
    { tier: 'large', label: t('Notes 1 MB or larger') },
  ] as const);
  const intervalLabels = $derived({
    10: t("10 minutes"),
    15: t("15 minutes"),
    30: t("30 minutes"),
    60: t("1 hour"),
    360: t("6 hours"),
    720: t("12 hours"),
    1440: t("1 day"),
    4320: t("3 days"),
    10080: t("1 week"),
    20160: t("2 weeks"),
    43200: t("1 month"),
  } satisfies Record<(typeof backupIntervals)[number][0], string>);

  function setRule(tier: BackupTier, update: Partial<BackupRule>) {
    onchange({ ...settings, [tier]: { ...settings[tier], ...update } });
  }

  function setNumber(tier: BackupTier, key: 'copies' | 'characters', input: HTMLInputElement) {
    const minimum = key === 'copies' ? 0 : 1;
    const value = input.valueAsNumber;
    if (Number.isSafeInteger(value) && value >= minimum) setRule(tier, { [key]: value });
    else input.value = String(settings[tier][key]);
  }

  async function setRetention(input: HTMLInputElement) {
    const retentionDays = input.valueAsNumber;
    input.value = String(settings.retentionDays);
    if (!Number.isSafeInteger(retentionDays) || retentionDays < 0 || retentionDays === settings.retentionDays) return;
    if (shortensSnapshotRetention(retentionDays, settings.retentionDays) && !await confirm(
      t('Older local recovery snapshots will be permanently deleted as you use each project.'),
      { title: t('Change snapshot retention'), kind: 'warning', okLabel: t('Apply') },
    )) return;
    onchange({ ...settings, retentionDays });
  }
</script>

<div class="layout-settings">
  <h3>{t('Note recovery copies')}</h3>
  <div class="layout-controls">
    <label>{t('Keep snapshots for (days)')}<input id="settings-snapshot-retention" type="number" min="0" step="1"
      value={settings.retentionDays} onchange={(event) => setRetention(event.currentTarget)} /></label>
  </div>
  <p class="muted setting-description">{t('Snapshots older than this are permanently deleted. Use 0 for no age limit. Unsaved drafts are kept separately.')}</p>
  {#each groups as { tier, label } (tier)}
    {@const rule = settings[tier]}
    <fieldset class="palette-group">
      <legend>{label}</legend>
      <div class="layout-controls">
        <label>{t('Copies to keep')}<input id={`settings-backup-copies-${tier}`} type="number" min="0" step="1" value={rule.copies}
          onchange={(event) => setNumber(tier, 'copies', event.currentTarget)} /></label>
        <label>{t('Back up')}<select value={rule.trigger}
          onchange={(event) => setRule(tier, { trigger: event.currentTarget.value === 'changes' ? 'changes' : 'interval' })}>
          <option value="interval">{t('On a schedule')}</option>
          <option value="changes">{t('After a number of edits')}</option>
        </select></label>
        {#if rule.trigger === 'interval'}
          <label>{t('Interval')}<select value={rule.minutes}
            onchange={(event) => setRule(tier, { minutes: Number(event.currentTarget.value) })}>
            {#each backupIntervals as [minutes] (minutes)}
              <option value={minutes}>{intervalLabels[minutes]}</option>
            {/each}
          </select></label>
        {:else}
          <label>{t('Characters added or deleted')}<input type="number" min="1" step="1" value={rule.characters}
            onchange={(event) => setNumber(tier, 'characters', event.currentTarget)} /></label>
        {/if}
      </div>
    </fieldset>
  {/each}
  <p class="muted setting-description">{t('Set the limit to 0 to turn off automatic backups for that group. Lower limits delete the oldest backups first. See')} <DocsLink path="/notes/file-recovery/#set-an-automatic-backup-schedule">{t('backup and recovery details')}</DocsLink>.</p>
  {@render children()}
</div>

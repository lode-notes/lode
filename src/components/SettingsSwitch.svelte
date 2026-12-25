<script module lang="ts">
  export { settingsSwitch };
</script>

{#snippet settingsSwitch({ id, label, description, checked, onchange, disabled, groupRow, descriptionId }: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onchange: (checked: boolean) => void;
  disabled?: boolean;
  groupRow?: boolean;
  descriptionId?: string;
})}
  {@const helpId = descriptionId ?? `${id}-description`}
  <div class="settings-row" class:settings-group-row={groupRow}>
    <div>
      <label for={id}>{label}</label>
      <p id={helpId} class="muted setting-description">{description}</p>
    </div>
    <input {id} type="checkbox" class="settings-switch" role="switch" {checked} {disabled}
      aria-describedby={helpId} onchange={(event) => onchange(event.currentTarget.checked)} />
  </div>
{/snippet}

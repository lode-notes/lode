<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';

  let { onclick, label = 'Back to settings', disabled = false }: {
    onclick: () => void;
    label?: string;
    disabled?: boolean;
  } = $props();
</script>

<button class="secondary" type="button" data-settings-back {disabled} {onclick}>
  <ChevronLeft size={15} aria-hidden="true" /> {label}
</button>

<style>
  button { justify-self: start; }
</style>

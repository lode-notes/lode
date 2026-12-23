<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import { t } from '../lib/i18n.svelte';

  let { onclick, label, disabled = false }: {
    onclick: () => void;
    label?: string;
    disabled?: boolean;
  } = $props();
</script>

<button class="secondary" type="button" data-settings-back {disabled} {onclick}>
  <ChevronLeft size={15} class="mirror-in-rtl" aria-hidden="true" /> {label ?? t('Back to settings')}
</button>

<style>
  button { justify-self: start; }
</style>

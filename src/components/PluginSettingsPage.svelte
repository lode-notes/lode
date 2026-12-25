<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import CommunityPanel from './CommunityPanel.svelte';

  let { id, title, run }: { id: string; title: string; run: ComponentProps<typeof CommunityPanel>['run'] } = $props();
  let open = $state(false);
</script>

<details class="palette-group" data-plugin-panel={id} ontoggle={(event) => open = event.currentTarget.open}>
  <summary>{title}</summary>
  {#if open}<CommunityPanel {run} />{/if}
</details>

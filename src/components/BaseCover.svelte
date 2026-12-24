<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { imageType } from '../lib/vault';
  import type { Workspace } from '../lib/workspace.svelte';

  let { model, origin, value, fit = 'cover', ratio = 1 }: {
    model: Workspace; origin: string; value: string; fit?: string; ratio?: number;
  } = $props();
  let image = $state('');
  const color = $derived(/^#[\da-f]{3}(?:[\da-f]{3})?$/iu.test(value) ? value : '');
  $effect(() => {
    const target = value.replace(/^!?\[\[|\]\]$/gu, '').split('|')[0];
    const path = model.resolver.resolve(origin, { target, wiki: true });
    const vault = model.vault;
    let stale = false;
    let url = '';
    image = '';
    if (vault && path && imageType(path)) void vault.image(path).then((next) => {
      url = next;
      if (stale) URL.revokeObjectURL(url);
      else image = url;
    }).catch(() => {});
    return () => { stale = true; if (url) URL.revokeObjectURL(url); };
  });
</script>

{#if image}
  <img src={image} alt="" style:aspect-ratio={ratio} style:object-fit={fit === 'contain' ? 'contain' : 'cover'} />
{:else if color}
  <div class="swatch" style:background={color} style:aspect-ratio={ratio}></div>
{/if}

<style>
  img, .swatch { display: block; width: 100%; max-height: 260px; border-radius: var(--lode-control-radius); }
</style>

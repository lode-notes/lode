<script lang="ts">
  import { untrack } from 'svelte';
  import type { PluginMount } from '@lode/plugin-sdk';

  let { mount, path, content = false }: { mount: PluginMount; path: string; content?: boolean } = $props();
  let root: HTMLDivElement;
  $effect(() => {
    const controller = new AbortController();
    const render = mount;
    const target = root;
    const currentPath = path;
    const cleanup = untrack(() => render(target, { path: currentPath, signal: controller.signal }));
    return () => {
      controller.abort();
      cleanup?.();
      target.replaceChildren();
    };
  });
</script>

<div bind:this={root} class:trusted-plugin-content={content}></div>

<script lang="ts">
  import { untrack } from 'svelte';
  import type { PluginAttachmentDestination, PluginMount } from '@lode/plugin-sdk';

  let { mount, path, destination, content = false }: {
    mount: PluginMount; path: string; destination?: PluginAttachmentDestination; content?: boolean;
  } = $props();
  let root: HTMLDivElement;
  $effect(() => {
    const controller = new AbortController();
    const render = mount;
    const target = root;
    const currentPath = path;
    const currentDestination = destination;
    const cleanup = untrack(() => render(target, { path: currentPath, signal: controller.signal, destination: currentDestination }));
    return () => {
      controller.abort();
      cleanup?.();
      target.replaceChildren();
    };
  });
</script>

<div bind:this={root} class:trusted-plugin-content={content}></div>

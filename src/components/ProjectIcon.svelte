<script lang="ts">
  import Book from '@lucide/svelte/icons/book-open';
  import Calendar from '@lucide/svelte/icons/calendar';
  import Check from '@lucide/svelte/icons/list-checks';
  import Code from '@lucide/svelte/icons/code';
  import Flag from '@lucide/svelte/icons/flag';
  import Folder from '@lucide/svelte/icons/folder';
  import Heart from '@lucide/svelte/icons/heart';
  import Image from '@lucide/svelte/icons/image';
  import Idea from '@lucide/svelte/icons/lightbulb';
  import Link from '@lucide/svelte/icons/link';
  import Music from '@lucide/svelte/icons/music';
  import Pin from '@lucide/svelte/icons/pin';
  import Rocket from '@lucide/svelte/icons/rocket';
  import Star from '@lucide/svelte/icons/star';
  import Tag from '@lucide/svelte/icons/tag';
  import Target from '@lucide/svelte/icons/target';
  import type { ProjectIcon } from '../lib/project-icons';

  const outlines = { book: Book, calendar: Calendar, check: Check, code: Code, flag: Flag, folder: Folder,
    heart: Heart, image: Image, idea: Idea, link: Link, music: Music, pin: Pin, rocket: Rocket, star: Star, tag: Tag, target: Target };

  let { icon, size = 16 }: { icon: ProjectIcon; size?: number } = $props();
  const Outline = $derived(Object.hasOwn(outlines, icon.glyph) ? outlines[icon.glyph as keyof typeof outlines] : undefined);
</script>

<span class="project-icon" aria-hidden="true" style:color={icon.color} style:--icon-size={size + 'px'}>
  {#if Outline}<Outline {size} />{:else}{icon.glyph}{/if}
</span>

<style>
  .project-icon { display: inline-flex; flex: none; place-content: center; align-items: center; vertical-align: middle;
    inline-size: var(--icon-size); block-size: var(--icon-size); font-size: var(--icon-size); line-height: 1; }
</style>

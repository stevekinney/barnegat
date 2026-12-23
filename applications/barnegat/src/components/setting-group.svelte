<script lang="ts">
  // Settings that belong together, under a heading of their own when a section has several groups.
  import { SectionHeading } from '@lostgradient/cinder';
  import type { Snippet } from 'svelte';

  let { title, children }: { title?: string | undefined; children: Snippet } = $props();
</script>

<div class="group">
  {#if title}
    <div class="heading"><SectionHeading {title} level={3} /></div>
  {/if}
  {@render children()}
</div>

<style>
  .group {
    display: flex;
    flex-direction: column;
  }

  .heading {
    padding-block-end: 6px;
  }
</style>

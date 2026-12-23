<script lang="ts">
  // Cinder's root entry brings its base stylesheet: cascade layers, tokens and foundation rules.
  import '@lostgradient/cinder';
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();
</script>

<main class="page">
  {@render children()}
</main>

<style>
  /* Keeps the page still when a scrollbar appears. */
  :global(html) {
    scrollbar-gutter: stable;
  }

  .page {
    max-inline-size: 60rem;
    margin-inline: auto;
    padding: var(--cinder-space-8) var(--cinder-space-6);
  }
</style>

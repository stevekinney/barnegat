<script lang="ts">
  // A page with no navigation, for someone who has nowhere to go yet: one card with the product's
  // name, a heading, and what to do next.
  import { PageHeader } from '@lostgradient/cinder';
  import type { Snippet } from 'svelte';

  import ApplicationIcon from './application-icon.svelte';
  import './application.css';

  let {
    title,
    description,
    children,
  }: { title: string; description?: string | undefined; children?: Snippet | undefined } = $props();
</script>

<main class="gate">
  <div class="card">
    <span class="brand"><ApplicationIcon name="brand" size={24} />Barnegat</span>
    <div class="words">
      <PageHeader {title} />
      {#if description}<p>{description}</p>{/if}
    </div>
    {@render children?.()}
  </div>
</main>

<style>
  .gate {
    display: flex;
    flex-direction: column;
    align-items: center;
    box-sizing: border-box;
    min-block-size: 100dvh;
    padding: var(--cinder-space-4);
    background: var(--cinder-surface-canvas);
    color: var(--cinder-text-default);
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-5);
    box-sizing: border-box;
    inline-size: 100%;
    max-inline-size: 440px;
  }

  .words {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-1);
  }

  p {
    margin: 0;
    color: var(--cinder-text-muted);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: var(--cinder-space-2-5);
    font-size: var(--cinder-text-lg);
    font-weight: var(--cinder-font-semibold);
    letter-spacing: -0.01em;
  }

  .brand :global(svg) {
    color: var(--cinder-accent-text);
  }

  @media (max-width: 760px) {
    .card {
      --cinder-text-page-title: var(--cinder-text-2xl);
    }
  }

  @media (min-width: 640px) {
    .gate {
      padding: 64px var(--cinder-space-6) 40px;
    }

    .card {
      padding: var(--cinder-space-8);
      border: 1px solid var(--cinder-border);
      border-radius: var(--cinder-radius-lg);
      background: var(--cinder-surface-raised);
    }
  }
</style>

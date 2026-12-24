<script lang="ts">
  // Rows shaped like what is on its way, and the words that say what that is.
  import { Skeleton } from '@lostgradient/cinder';

  let { label, framed = false }: { label: string; framed?: boolean } = $props();
</script>

<div role="status" aria-label={label} class={{ framed }}>
  {#each { length: 6 }, row (row)}
    <div class="row" aria-hidden="true">
      <Skeleton width={row % 2 === 0 ? 'min(60%, 22rem)' : 'min(80%, 30rem)'} height="1rem" />
      <Skeleton width="8rem" height="0.75rem" />
    </div>
  {/each}
</div>

<style>
  .framed {
    padding: 6px var(--cinder-space-4);
    border: 1px solid var(--cinder-border);
    border-radius: var(--cinder-radius-lg);
    background: var(--cinder-surface-raised);
  }

  .row {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-2);
    padding-block: 14px;
  }

  .row + .row {
    border-block-start: 1px solid var(--cinder-border-muted);
  }
</style>

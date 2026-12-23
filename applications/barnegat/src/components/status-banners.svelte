<script lang="ts">
  // What the application says about its own state, above the top bar of every page. The shell keeps a
  // live region around these, so one that appears is announced. The issues that build signing in
  // and working offline decide when each is shown.
  import { Banner, Button } from '@lostgradient/cinder';

  let {
    signedOut,
    offline = false,
    backOnline = false,
    onDismissBackOnline,
  }: {
    /** Set when the session has ended: where to sign in again. */
    signedOut?: { signInPath: string } | undefined;
    offline?: boolean | undefined;
    backOnline?: boolean | undefined;
    onDismissBackOnline?: (() => void) | undefined;
  } = $props();
</script>

{#if signedOut}
  <Banner
    variant="warning"
    dismissible={false}
    icon={false}
    aria-label="Signed out"
    title="You’re signed out."
    titleLayout="inline"
    class="status-banner"
  >
    Sign in again to keep working. What you were typing is still on this device.
    {#snippet actions()}
      <!-- Signing in again leaves the application, so the browser loads that page. -->
      <Button
        size="sm"
        variant="secondary"
        href={signedOut.signInPath}
        label="Sign in"
        data-velveteen-reload
      />
    {/snippet}
  </Banner>
{/if}
{#if offline}
  <Banner
    variant="warning"
    dismissible={false}
    icon={false}
    aria-label="Offline"
    title="You’re offline."
    titleLayout="inline"
    class="status-banner"
  >
    Captures are saved on this device and sync when you’re back online. Clarifying and Sort it out
    need a connection.
  </Banner>
{/if}
{#if backOnline}
  <Banner
    variant="success"
    dismissible={false}
    icon={false}
    aria-label="Back online"
    title="Back online."
    titleLayout="inline"
    class="status-banner"
  >
    Your captures are synced.
    {#snippet actions()}
      <Button size="sm" variant="ghost" label="Dismiss" onclick={() => onDismissBackOnline?.()} />
    {/snippet}
  </Banner>
{/if}

<style>
  /* The design's strip: the page's own text on the status color, with a line under it. */
  :global(.cinder-banner.status-banner) {
    --cinder-button-font-size-sm: var(--cinder-text-base);

    padding-block: var(--cinder-space-2);
    /* The top bar's own, so the words start where the trail below them does. */
    padding-inline: var(--cinder-space-6) var(--cinder-space-4);
    border-block-start: 0;
    border-block-end-color: var(--cinder-status-warning-border);
    background: var(--cinder-status-warning-background);
    color: var(--cinder-text-default);
    /* The page's own size, so a banner adds no style of type to the page under it. */
    font-size: var(--cinder-text-base);
  }

  :global(.cinder-banner.status-banner[data-cinder-variant='success']) {
    border-block-end-color: var(--cinder-status-success-border);
    background: var(--cinder-status-success-background);
  }

  /* One line across a wide page, as the design draws it. */
  :global(.cinder-banner.status-banner .cinder-banner__content) {
    max-inline-size: none;
  }

  /* "Dismiss" has no edge, so where Cinder puts it under the words, on a phone, its row moves back by
     the button's own padding and border and the word starts where the ones above it do. */
  @container cinder-banner (max-width: 34.99rem) {
    :global(.status-banner > .cinder-banner__actions:has(> .button-variant-ghost)) {
      margin-inline-start: calc(-1 * (var(--cinder-button-padding-x-sm) + 1px));
    }
  }

  @media (max-width: 760px) {
    :global(.cinder-banner.status-banner) {
      padding-inline: var(--cinder-space-4);
    }
  }
</style>

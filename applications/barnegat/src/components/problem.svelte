<script lang="ts">
  // The page that says something is missing or broken, and what to do about it. An address nobody
  // has is drawn without the shell, because the server answers it before it knows any page.
  import { Button, PageHeader } from '@lostgradient/cinder';

  import ApplicationIcon from './application-icon.svelte';
  import './application.css';
  import { isInShell } from './shell.svelte';

  let { status, path }: { status: number; path: string } = $props();

  const framed = isInShell();
  const words = $derived(
    status === 404
      ? {
          title: 'We couldn’t find that',
          body: 'The page or task may have been completed, or the link is wrong. Tasks only ever show up for the person who captured them.',
          action: 'Go to your Inbox',
          href: '/inbox',
        }
      : status === 401
        ? {
            title: 'You’re signed out',
            body: 'Sign in again to keep working.',
            action: 'Go to sign in',
            href: '/',
          }
        : {
            title: 'Something went wrong on our side',
            body: 'Your tasks are safe. This page couldn’t load, so try again in a moment.',
            action: 'Try again',
            href: path,
          },
  );
</script>

{#snippet message()}
  <span class="status">{status}</span>
  <PageHeader title={words.title} />
  <p>{words.body}</p>
  <!-- The browser loads the page again, so nothing that went wrong here carries over. -->
  <Button variant="primary" href={words.href} label={words.action} data-velveteen-reload />
{/snippet}

{#if framed}
  <div class="column framed">{@render message()}</div>
{:else}
  <div class="page">
    <header>
      <a class="brand" href="/"><ApplicationIcon name="brand" size={20} />Barnegat</a>
    </header>
    <main class="column">{@render message()}</main>
  </div>
{/if}

<style>
  .page {
    min-block-size: 100dvh;
    background: var(--cinder-surface-canvas);
    color: var(--cinder-text-default);
  }

  header {
    padding: var(--cinder-space-4) var(--cinder-space-6);
    border-block-end: 1px solid var(--cinder-border-muted);
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: var(--cinder-space-2);
    min-block-size: 52px;
    margin-block-end: var(--cinder-space-1);
    padding-inline: var(--cinder-space-2);
    border-radius: var(--cinder-radius-sm);
    color: inherit;
    font-size: var(--cinder-text-lg);
    font-weight: var(--cinder-font-semibold);
    text-decoration: none;
  }

  .brand:focus-visible {
    outline: var(--cinder-ring-width) solid var(--cinder-ring-color);
    outline-offset: 2px;
  }

  .brand :global(svg) {
    color: var(--cinder-accent-solid);
  }

  .column {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-4);
    align-items: flex-start;
    box-sizing: border-box;
    inline-size: 100%;
    max-inline-size: 480px;
    margin-inline: auto;
    padding: 64px var(--cinder-space-5);
  }

  /* The shell's page has the edges already. The words are as wide as they are without it. */
  .framed {
    max-inline-size: calc(480px - 2 * var(--cinder-space-5));
    padding-inline: 0;
  }

  /* The heading takes the column's width. The button beside it keeps its own. */
  .column :global(.cinder-page-header) {
    inline-size: 100%;
  }

  .status {
    padding: 2px 10px;
    border-radius: var(--cinder-radius-full);
    background: var(--cinder-border-muted);
    color: var(--cinder-text-muted);
    font-family: var(--cinder-font-mono);
    font-size: var(--cinder-text-xs);
  }

  p {
    margin: 0;
    color: var(--cinder-text-muted);
  }

  @media (max-width: 760px) {
    .page {
      --cinder-text-page-title: var(--cinder-text-2xl);
    }
  }
</style>

<script lang="ts">
  // One setting: its name, what it does, and its control. A setting with no Save button saves when
  // it is changed, and this row is the one place that says how that went, for every section.
  import { Button } from '@lostgradient/cinder';
  import type { Snippet } from 'svelte';

  let {
    label,
    controlId,
    description,
    saved = false,
    failed = false,
    onRetry,
    control,
  }: {
    label: string;
    /** The id of a control a label can name, such as a field or a switch. A group names itself. */
    controlId?: string | undefined;
    description?: string | undefined;
    /** What was last picked is saved. */
    saved?: boolean | undefined;
    /** What was last picked could not be saved. */
    failed?: boolean | undefined;
    /** Saves what was picked again. */
    onRetry?: (() => void) | undefined;
    /** The control. It is told whether its value could not be saved, to mark itself invalid, and the
     * id of what says so, to be described by it. */
    control: Snippet<[{ invalid: boolean; describedBy: string | undefined }]>;
  } = $props();

  const rowId = $props.id();
  const failureId = `${rowId}-failure`;

  let held: HTMLElement | undefined;

  function retry(): void {
    // The button goes away as it is pressed, so the keyboard moves to the control it was for.
    held
      ?.querySelector<HTMLElement>('input, select, textarea, [role="switch"], [tabindex="0"]')
      ?.focus();
    onRetry?.();
  }
</script>

<div class="row">
  <div class="words">
    {#if controlId === undefined}
      <span class="label">{label}</span>
    {:else}
      <label class="label" for={controlId} id={`${controlId}-name`}>{label}</label>
    {/if}
    {#if description}<span class="description">{description}</span>{/if}
    {#if failed}
      <span class="failure" role="alert" id={failureId}>
        Couldn’t save this. Check your connection and try again.
      </span>
    {/if}
  </div>
  <div class="control">
    <!-- Always here, so that what it comes to say is announced. -->
    <span class="status" role="status">{saved ? 'Saved' : ''}</span>
    {#if failed && onRetry}
      <Button size="sm" variant="secondary" label="Try again" onclick={retry} />
    {/if}
    <div class="held" bind:this={held}>
      {@render control({
        invalid: failed,
        describedBy: failed ? failureId : undefined,
      })}
    </div>
  </div>
</div>

<style>
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--cinder-space-4);
    align-items: center;
    padding-block: var(--cinder-space-3);
    border-block-start: 1px solid var(--cinder-border-muted);
  }

  .words {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-inline-size: 0;
  }

  .label {
    font-size: var(--cinder-text-base);
    font-weight: var(--cinder-font-medium);
  }

  .description {
    max-inline-size: 52ch;
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-sm);
    line-height: 1.45;
  }

  .failure {
    max-inline-size: 52ch;
    color: var(--cinder-status-danger-text);
    font-size: var(--cinder-text-sm);
  }

  .control {
    /* "Try again" is set in the label's type, so a row that failed adds no style of its own. */
    --cinder-button-font-size-sm: var(--cinder-text-base);

    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    justify-content: flex-end;
    /* Controls of any width end together, at the end of the row. */
    justify-self: end;
  }

  .held {
    display: contents;
  }

  /* The row shows what the setting does. A switch brings its own hidden copy, which is still read
     with the switch from here, and not a second time after it. */
  .held :global(.cinder-toggle-field > .cinder-sr-only) {
    display: none;
  }

  .status {
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-sm);
  }

  .status:empty {
    /* Out of the row's gaps while it has nothing to say, and still in the accessibility tree. */
    position: absolute;
  }

  @media (max-width: 560px) {
    .row {
      grid-template-columns: minmax(0, 1fr);
    }

    .control {
      /* The control first, with what became of it beside it, or below when there is no room. */
      flex-flow: row-reverse wrap-reverse;
      justify-content: flex-end;
      justify-self: stretch;
    }
  }
</style>

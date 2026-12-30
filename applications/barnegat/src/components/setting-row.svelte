<script lang="ts">
  // One setting: its name, what it does, and its control. A setting with no Save button saves when
  // it is changed, and this row is the one place that says how that went, for every section. Cinder's
  // row names and describes the control. Why a setting couldn't be saved ends its description, so a
  // control is described by both, and where there is no description the control is given the words.
  import { Button, SettingRow } from '@lostgradient/cinder';
  import type { Snippet } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';

  let {
    id,
    label,
    group = false,
    description,
    saved = false,
    failed = false,
    onRetry,
    controlWidth = '17rem',
    control,
  }: {
    /** The control's id. */
    id: string;
    label: string;
    /** The control is a group, which no label can name, so it names itself. */
    group?: boolean | undefined;
    description?: string | undefined;
    /** What was last picked is saved. */
    saved?: boolean | undefined;
    /** What was last picked could not be saved. */
    failed?: boolean | undefined;
    /** Saves what was picked again. */
    onRetry?: (() => void) | undefined;
    /** Room for the control with "Try again" beside it. The words have the rest of the row. */
    controlWidth?: string | undefined;
    /**
     * A Cinder control, which takes its description from the row. One that can be marked invalid
     * takes both of these, and a switch, which can't, takes neither.
     */
    control: Snippet<[{ invalid: boolean; describedBy: string | undefined }]>;
  } = $props();

  const failureId = $derived(`${id}-failure`);

  const narrow = new MediaQuery('max-width: 560px', false);

  let held: HTMLElement | undefined;

  function retry(): void {
    // The button goes away as it is pressed, so the keyboard moves to the control it was for.
    held
      ?.querySelector<HTMLElement>('input, select, textarea, [role="switch"], [tabindex="0"]')
      ?.focus();
    onRetry?.();
  }
</script>

<SettingRow
  {id}
  {label}
  labelAsCaption={group}
  {description}
  descriptionAction={failed ? failure : undefined}
  disclosure={failed && description === undefined ? failure : undefined}
  {controlWidth}
  stacked={narrow.current}
  class="setting-row"
  control={settable}
/>

{#snippet failure()}
  <span class="failure" role="alert" id={failureId}>
    Couldn’t save this. Check your connection and try again.
  </span>
{/snippet}

{#snippet settable()}
  <div class="control">
    <!-- Always here, so that what it comes to say is announced. -->
    <span class="status" role="status">{saved ? 'Saved' : ''}</span>
    {#if failed && onRetry}
      <Button size="sm" variant="secondary" label="Try again" onclick={retry} />
    {/if}
    <div class="held" bind:this={held}>
      {@render control({
        invalid: failed,
        describedBy: failed && description === undefined ? failureId : undefined,
      })}
    </div>
  </div>
{/snippet}

<style>
  :global(.setting-row) {
    --cinder-setting-row-max-inline-size: none;
    --cinder-font-semibold: var(--cinder-font-medium);

    padding-block: var(--cinder-space-3);
    border-block-start: 1px solid var(--cinder-border-muted);
  }

  .failure {
    display: block;
    max-inline-size: 52ch;
    color: var(--cinder-status-danger-text);
    font-size: var(--cinder-text-sm);
    line-height: var(--cinder-leading-normal);
  }

  /* A name with nothing under it is centered on its control. */
  @media (min-width: 561px) {
    :global(.setting-row:not(:has(.cinder-form-field__description)) .cinder-form-field__label) {
      min-block-size: 2rem;
    }
  }

  .control {
    /* "Try again" is set in the label's type, so a row that failed adds no style of its own. */
    --cinder-button-font-size-sm: var(--cinder-text-base);

    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    justify-content: flex-end;
  }

  .held {
    display: contents;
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
    .control {
      /* The control first, with what became of it beside it, or below when there is no room. */
      flex-flow: row-reverse wrap-reverse;
    }
  }
</style>

<script lang="ts">
  // The palette: what is typed goes to the Inbox with Return. Search, commands and people join it
  // with the issue that builds search. It draws and it reports; whoever opens it does the saving.
  import {
    CommandItem,
    CommandPalette,
    VisuallyHidden,
    type CommandPaletteStatus,
  } from '@lostgradient/cinder';

  import ApplicationIcon from './application-icon.svelte';

  let {
    open = $bindable(false),
    query = $bindable(''),
    status,
    onAdd,
    onWriteLonger,
    onExitComplete,
  }: {
    open?: boolean;
    query?: string;
    /** How the last try to add something is going, or went. */
    status?: CommandPaletteStatus | undefined;
    /** Adds the words in the field, exactly as they were typed. */
    onAdd: () => void;
    /** Carries on in the capture sheet, with the words in the field. */
    onWriteLonger: () => void;
    /** The palette has closed and left the page. */
    onExitComplete: () => void;
  } = $props();

  const shown = $derived(query.trim());
</script>

<CommandPalette
  bind:open
  bind:query
  label="Capture or search"
  placeholder=""
  listLabel="Results"
  sheetBelow="760px"
  closeButtonVisible
  closeLabel="Close"
  escapeHint={false}
  {status}
  onShiftEnter={onWriteLonger}
  {onExitComplete}
  class="palette"
>
  {#snippet items()}
    <li role="presentation" class="cinder-command-group">
      <span class="cinder-command-group__label palette-group" id="palette-capture">Capture</span>
      <ul role="group" aria-labelledby="palette-capture">
        {#if shown !== ''}
          <CommandItem value="add" onSelect={onAdd} accessibleLabel={`Add “${shown}” to the Inbox`}>
            {#snippet leading()}<ApplicationIcon name="plus" />{/snippet}
            {#snippet trailing()}<span class="palette-key">↵</span>{/snippet}
            Add “{shown}” to the Inbox
          </CommandItem>
        {/if}
        <CommandItem
          value="longer"
          onSelect={onWriteLonger}
          accessibleLabel="Write a longer capture"
          keyboardShortcut="Shift+Enter"
        >
          {#snippet leading()}<ApplicationIcon name="pen" />{/snippet}
          {#snippet trailing()}<span class="palette-key">⇧↵</span>{/snippet}
          Write a longer capture
        </CommandItem>
      </ul>
    </li>
  {/snippet}
  {#snippet footer()}
    <!-- With nothing typed, Return writes a longer capture, and that row says so. -->
    {#if shown !== ''}
      <span>
        <kbd aria-hidden="true">↵</kbd><VisuallyHidden>Return:</VisuallyHidden> add to Inbox
      </span>
    {/if}
    <span>
      <kbd aria-hidden="true">↑↓</kbd><VisuallyHidden>Up and Down:</VisuallyHidden> move to a result
    </span>
  {/snippet}
</CommandPalette>

<style>
  /* The working app's palette, which sits nearer the top than Cinder's and has its field flush with
     its edges. Its label stays in sight, so the field still says what it is once somebody types. */
  :global(.cinder-command-palette:has(> .palette)) {
    --cinder-overlay-blur: 0px;
  }

  :global(.cinder-command-palette:has(> .palette):not([data-cinder-sheet])) {
    inset-block-start: 72px;
  }

  /* As tall as what it holds. Its rows don't change as somebody types, so the field stays put. */
  :global(.cinder-command-palette[data-cinder-sheet] > .palette.palette) {
    block-size: auto;
    padding-inline: 0;
  }

  /* In line with the field under it. */
  :global(.palette.palette.palette .cinder-command-palette__label) {
    padding: var(--cinder-space-3) var(--cinder-space-4) 0;
  }

  :global(
    .cinder-command-palette[data-cinder-sheet]
      > .palette.palette.palette
      .cinder-command-palette__label
  ) {
    padding-block-start: var(--cinder-space-1);
  }

  :global(.palette.palette.palette .cinder-command-palette__search) {
    gap: 10px;
    min-block-size: 52px;
    margin: 0;
    padding: 0 var(--cinder-space-2) 0 var(--cinder-space-4);
    border: 0;
    border-radius: 0;
    background: transparent;
    /* The line that marks the field, as the working app draws it. */
    box-shadow: inset 0 -1px 0 var(--cinder-border-control);
  }

  :global(.palette.palette.palette .cinder-command-palette__search:focus-within) {
    box-shadow: inset 0 -2px 0 var(--cinder-ring-color);
  }

  :global(.palette.palette.palette .cinder-command-palette__search-icon) {
    inline-size: 18px;
    block-size: 18px;
    color: var(--cinder-text-subtle);
  }

  :global(.palette.palette.palette .cinder-command-palette__input) {
    /* As tall as the Close button beside it. */
    min-block-size: var(--cinder-button-height-sm);
    padding: 0;
    font-size: var(--cinder-text-lg);
  }

  :global(.palette .cinder-command-palette__close svg) {
    inline-size: 18px;
    block-size: 18px;
  }

  :global(.palette .cinder-command-item) {
    font-size: var(--cinder-text-sm);
  }

  :global(.palette.palette.palette .cinder-command-palette__listbox) {
    padding: 6px;
    border: 0;
  }

  :global(.palette .palette-group) {
    padding: 10px 10px 4px;
    color: var(--cinder-text-subtle);
    font-size: var(--cinder-text-xs);
    font-weight: var(--cinder-font-medium);
  }

  :global(.palette .cinder-command-item[aria-selected='true'] .cinder-command-item__leading) {
    color: var(--cinder-accent-text);
  }

  .palette-key {
    color: var(--cinder-text-subtle);
  }

  kbd {
    font: inherit;
  }

  :global(.palette .cinder-command-palette__footer) {
    padding: var(--cinder-space-2) var(--cinder-space-4);
  }

  @media (max-width: 760px) {
    :global(.palette .cinder-command-palette__footer),
    .palette-key {
      display: none;
    }
  }
</style>

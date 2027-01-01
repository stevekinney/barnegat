<script lang="ts" module>
  export interface SheetTrouble {
    readonly title: string;
    readonly description: string;
    readonly action?: { readonly label: string; readonly onSelect: () => void } | undefined;
  }

  /** What to do with the words: save them and go to the Inbox, write the next one, or split them. */
  export type SaveKind = 'inbox' | 'another' | 'split';
</script>

<script lang="ts">
  // The capture sheet: words as long as they need to be, with an optional note. It draws and it
  // reports; whoever opens it does the saving.
  import { isBlankCapture } from '@barnegat/domain';
  import {
    Alert,
    Button,
    Callout,
    Kbd,
    Modal,
    Skeleton,
    Textarea,
    VisuallyHidden,
  } from '@lostgradient/cinder';
  import { tick, untrack } from 'svelte';

  import type { CaptureWords, WordProblems } from '../browser/longer-capture-draft.ts';

  let {
    open = $bindable(false),
    words,
    round,
    problems,
    saving,
    trouble,
    added,
    onWords,
    onSave,
  }: {
    open?: boolean;
    /** What the fields hold now. */
    words: CaptureWords;
    /** Goes up when the fields have to start again from `words`. */
    round: number;
    problems: WordProblems;
    saving: boolean;
    /** Why the last save failed. */
    trouble: SheetTrouble | undefined;
    /** Whether the last capture is saved and the fields are ready for the next. */
    added: boolean;
    /** The words changed, or are about to be needed. */
    onWords: (words: CaptureWords) => void;
    /** Saves the words, or the lines they hold when they are to be split. */
    onSave: (kind: SaveKind, lines: readonly string[] | undefined) => void;
  } = $props();

  const FORM_ID = 'longer-capture';

  let form: HTMLFormElement | undefined = $state();
  let content: HTMLElement | undefined = $state();
  let editor: typeof import('./capture-fields.svelte') | undefined = $state.raw();
  const Fields = $derived(editor?.default);
  let unloaded = $state(false);
  let formatting = $state({ text: true, note: true });
  let noteOpen = $state(false);
  let lines: readonly string[] | undefined = $state.raw();
  /** The person has said these lines are one capture. */
  let whole = $state(false);
  const offer = $derived(saving || whole ? undefined : lines);

  /** Closing keeps the words, but a stray press outside the sheet shouldn't take them away. */
  const written = $derived(!isBlankCapture(words.text) || !isBlankCapture(words.note));

  /** With no editor there is no field to say that words are needed in. */
  const nothingToSave = $derived(Fields === undefined && isBlankCapture(words.text));

  $effect(() => {
    if (!open) return;
    untrack(() => {
      whole = false;
      void load();
    });
  });

  // The editor is large, so nobody waits for it until they write a longer capture.
  async function load(): Promise<void> {
    if (editor !== undefined) return;
    unloaded = false;
    try {
      editor = await import('./capture-fields.svelte');
    } catch {
      unloaded = true;
    }
  }

  // A note that can't be saved is shown, wherever it was folded away.
  $effect(() => {
    if (problems.note !== undefined) noteOpen = true;
  });

  /**
   * Reports what the editors hold at this moment. They tell the page about a change only once it
   * settles, so this comes before anything is done with the words.
   */
  export function read(): void {
    // Closing reads them for the last time. They stay a moment longer, and may be out of date.
    if (!open || form === undefined) return;
    const held = new FormData(form);
    const [text, note] = [held.get('text'), held.get('note')];
    if (typeof text !== 'string' || typeof note !== 'string') return;
    onWords({ text, note });
  }

  /** Saves what is written now. The lines come from it too, not from what the last pause left. */
  export function save(kind: SaveKind): void {
    if (saving) return;
    read();
    onSave(kind, kind === 'split' ? editor?.linesIn(words.text) : undefined);
  }

  function close(): void {
    read();
    open = false;
  }

  /** Saves on Shift or Command with Return. Return alone, and every other key, is the editor's. */
  function takeKey(event: KeyboardEvent): boolean {
    const { key, shiftKey } = event;
    const command = event.metaKey || event.ctrlKey;
    if (key !== 'Enter' || shiftKey === command || event.altKey || event.isComposing) return false;
    if (!event.repeat) save(shiftKey ? 'another' : 'inbox');
    return true;
  }

  /** Whether the keyboard is anywhere but in the words, such as on the button that saved them. */
  const outsideWords = (): boolean => content?.contains(document.activeElement) !== true;

  /** Puts the keyboard on a control, and shows what is wrong with it, which can be out of sight. */
  async function goTo(selector: string): Promise<void> {
    await tick();
    const control = content?.querySelector<HTMLElement>(selector);
    control?.focus();
    const field = control?.closest('.cinder-markdown-field-field');
    field?.querySelector('.cinder-markdown-field-error')?.scrollIntoView({ block: 'nearest' });
  }

  // A save that didn't happen moves the keyboard to what to do about it.
  $effect(() => {
    if (saving || !open) return;
    const wrong =
      problems.text !== undefined
        ? '#longer-capture-text [role="textbox"]'
        : problems.note !== undefined
          ? '#longer-capture-note [role="textbox"]'
          : (trouble !== undefined || unloaded) && outsideWords()
            ? '[role="alert"] button'
            : undefined;
    if (wrong === undefined) return;
    void goTo(wrong);
  });

  function takeFocus(): boolean {
    // The fields that replace saved ones take the keyboard back from whatever saved them.
    if (added) return true;
    const held = document.activeElement;
    return held === null || !held.matches('button, summary, input, [role="textbox"]');
  }
</script>

<!-- What is written, in sight while there is no editor to hold it. -->
{#snippet held()}
  {#if !isBlankCapture(words.text)}
    <Textarea
      id="longer-capture-held-text"
      label="What has your attention?"
      value={words.text}
      readonly
    />
  {/if}
  {#if !isBlankCapture(words.note)}
    <Textarea id="longer-capture-held-note" label="Note" value={words.note} readonly />
  {/if}
{/snippet}

<Modal
  bind:open={
    () => open,
    (next) => {
      if (next) open = true;
      else close();
    }
  }
  title="Capture"
  description="No project, date or context needed."
  dismissOnBackdropClick={!written}
  class="capture-sheet"
>
  <form
    id={FORM_ID}
    bind:this={form}
    hidden
    onsubmit={(event) => {
      event.preventDefault();
      save('inbox');
    }}
  ></form>
  <div class="content" bind:this={content} oninputcapture={() => requestAnimationFrame(read)}>
    {#if trouble}
      <Alert variant="danger" heading={trouble.title}>
        {trouble.description}
        {#snippet actions()}
          {#if trouble.action}
            <Button
              size="sm"
              variant="secondary"
              label={trouble.action.label}
              onclick={trouble.action.onSelect}
            />
          {/if}
        {/snippet}
      </Alert>
    {/if}
    <div role="status">
      {#if offer}
        <Callout
          variant="info"
          semantic="note"
          title={`This looks like ${String(offer.length)} captures`}
          actionLayout="stacked-start"
        >
          Each line can be its own capture, so each one is clarified on its own.
          {#snippet action()}
            <Button
              size="sm"
              variant="primary"
              label={`Split into ${String(offer.length)} captures`}
              onclick={() => save('split')}
            />
            <Button
              size="sm"
              variant="secondary"
              label="Keep as one"
              onclick={() => {
                whole = true;
              }}
            />
          {/snippet}
        </Callout>
      {:else if added && !saving}
        <Callout variant="success" semantic="note" title="Added to Inbox.">
          Ready for the next one.
        </Callout>
      {/if}
    </div>
    {#if Fields}
      {#key round}
        <Fields
          {words}
          form={FORM_ID}
          {problems}
          bind:formatting
          bind:noteOpen
          {takeFocus}
          onKeyDown={takeKey}
          onChange={read}
          onLines={(next) => {
            lines = next;
            if (next === undefined) whole = false;
          }}
        />
      {/key}
    {:else if unloaded}
      <Alert variant="danger" heading="Couldn’t open the editor">
        {written ? 'What you wrote is kept. ' : ''}Check your connection, then try again.
        {#snippet actions()}
          <Button size="sm" variant="secondary" label="Try again" onclick={() => void load()} />
        {/snippet}
      </Alert>
      {@render held()}
    {:else}
      <div class="loading" role="status" tabindex="-1" data-cinder-initial-focus>
        <VisuallyHidden>Loading the editor</VisuallyHidden>
        {#if !written}<Skeleton height="100%" />{/if}
        {@render held()}
      </div>
    {/if}
  </div>

  {#snippet footer()}
    <div class="actions">
      <Button
        variant="secondary"
        disabled={saving || nothingToSave}
        aria-keyshortcuts="Shift+Enter"
        onclick={() => save('another')}
      >
        Add and capture another
        <span class={['key', { saving }]} aria-hidden="true">⇧↵</span>
      </Button>
      <Button
        type="submit"
        form={FORM_ID}
        variant={offer ? 'secondary' : 'primary'}
        label={saving ? 'Saving…' : 'Add to Inbox'}
        loading={saving}
        disabled={nothingToSave}
      />
    </div>
  {/snippet}
</Modal>

<style>
  /* The working app's dialog: wider than Cinder's, near the top, and even on every side. */
  :global(.capture-sheet) {
    --cinder-overlay-blur: 0px;
    --sheet-inset: var(--cinder-space-6);
    /* As large as a page's own title, and everything below it is regular or medium. The page behind
       is still in sight, and one size or weight more would be one too many to tell apart. */
    --cinder-modal-title-font-size: var(--cinder-text-3xl);
  }

  :global(.capture-sheet:not([data-cinder-sheet])) {
    max-inline-size: 640px;
    max-block-size: calc(100dvh - 96px - var(--cinder-space-4));
    margin-block-start: 96px;
  }

  /* A short window has no room to spare above it. */
  @media (max-height: 640px) {
    :global(.capture-sheet:not([data-cinder-sheet])) {
      max-block-size: calc(100dvh - var(--cinder-space-8));
      margin-block-start: var(--cinder-space-4);
    }
  }

  :global(.capture-sheet[data-cinder-sheet]) {
    --sheet-inset: var(--cinder-space-4);
    --cinder-modal-title-font-size: var(--cinder-text-2xl);

    max-block-size: calc(100dvh - 48px - var(--_cinder-keyboard-inset, 0px));
  }

  .content {
    --cinder-alert-heading-font-weight: var(--cinder-font-medium);
    --cinder-callout-title-font-weight: var(--cinder-font-medium);
    --cinder-collapsible-label-font-weight: var(--cinder-font-medium);
  }

  :global(.capture-sheet .cinder-modal__header) {
    padding-inline-start: var(--sheet-inset);
    padding-block-end: var(--cinder-space-1);
  }

  :global(.capture-sheet:not([data-cinder-sheet]) .cinder-modal__header) {
    padding-block-start: var(--sheet-inset);
  }

  /* Its box, not its cross, ends where the fields do, and it is centered on the title's line. */
  :global(.capture-sheet .cinder-modal__close) {
    margin-inline-end: var(--sheet-inset);
  }

  :global(.capture-sheet:not([data-cinder-sheet]) .cinder-modal__close) {
    inset-block-start: calc(var(--sheet-inset) - 4px);
  }

  :global(.capture-sheet .cinder-modal__body) {
    padding-inline: var(--sheet-inset);
    /* Room for the part of the last row that answers a thumb and isn't drawn. */
    padding-block-end: var(--cinder-space-2);
  }

  :global(.capture-sheet .cinder-modal__footer) {
    padding-inline: var(--sheet-inset);
  }

  :global(.capture-sheet:not([data-cinder-sheet]) .cinder-modal__footer) {
    padding-block-end: var(--sheet-inset);
  }

  .content {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-4);
  }

  /* It takes no room while it has nothing to say. Hidden, it wouldn't be read out when it does. */
  .content > [role='status']:empty {
    margin-block-end: calc(-1 * var(--cinder-space-4));
  }

  /* As tall as the fields that take its place, so the sheet doesn't grow under the pointer. */
  .content > .loading {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-4);
    min-block-size: 230px;
  }

  .loading > :global(.cinder-skeleton) {
    flex: 1;
  }

  .actions {
    display: flex;
    flex: 1;
    min-inline-size: 0;
    gap: var(--cinder-space-2);
    justify-content: flex-end;
  }

  /* A button that is saving holds the width it had, which can be too much once a phone is turned. */
  .actions :global(.cinder-button) {
    max-inline-size: 100%;
  }

  .actions :global(.cinder-button[aria-busy='true']) {
    flex-shrink: 1;
  }

  .key {
    margin-inline-start: var(--cinder-space-1);
    color: var(--cinder-text-muted);
    font-size: var(--cinder-text-xs);
  }

  /* The keys do nothing while saving. Their room stays, so the button keeps its width. */
  .key.saving {
    visibility: hidden;
  }

  @media (max-width: 760px) {
    .key {
      display: none;
    }
  }

  /* On a phone the action most people want is the first one under the words. */
  @media (max-width: 560px) and (min-height: 401px) {
    .actions {
      flex-direction: column-reverse;
      align-items: stretch;
    }

    .actions :global(.cinder-button) {
      min-block-size: var(--cinder-touch-target-min);
    }
  }

  /* A window this short, which is also a phone at four times its size, needs its room for words. */
  @media (max-height: 400px) {
    :global(.capture-sheet[data-cinder-sheet]) {
      max-block-size: calc(100dvh - var(--cinder-space-2) - var(--_cinder-keyboard-inset, 0px));
    }

    :global(.capture-sheet[data-cinder-sheet] .cinder-modal__panel) {
      padding-block-end: env(safe-area-inset-bottom);
    }

    /* A wider typeface may leave no room for both in a row. The main action is then the upper one. */
    .actions {
      flex-wrap: wrap-reverse;
    }

    .actions :global(.cinder-button) {
      padding-inline: var(--cinder-space-3);
    }
  }

  @media (max-height: 400px) and (max-width: 340px) {
    .actions :global(.cinder-button) {
      padding-inline: var(--cinder-space-2);
    }
  }
</style>

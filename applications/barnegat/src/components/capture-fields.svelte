<script lang="ts">
  // The capture sheet's two editors. They are most of the sheet's weight, so the sheet loads this
  // file only when it opens. What they hold goes to the form named by `form` as it is typed.
  import { Collapsible } from '@lostgradient/cinder';
  import { MarkdownField } from '@lostgradient/editor';
  import { untrack } from 'svelte';

  import { captureLinesOf } from '../browser/capture-markdown.ts';
  import {
    asMarkdown,
    type CaptureWords,
    type WordProblems,
  } from '../browser/longer-capture-draft.ts';
  import { whenShown } from './when-shown.ts';

  let {
    words,
    form,
    problems,
    formatting = $bindable(),
    noteOpen = $bindable(),
    takeFocus,
    onChange,
    onLines,
  }: {
    /** What the editors start with. They keep their own words from then on. */
    words: CaptureWords;
    /** The form both editors belong to. */
    form: string;
    problems: WordProblems;
    /** Whether each editor shows its toolbar. */
    formatting: { text: boolean; note: boolean };
    noteOpen: boolean;
    /** Whether the main editor takes the keyboard once it can be typed in. */
    takeFocus: () => boolean;
    /** The words have settled after a change. */
    onChange: () => void;
    /** The lines the settled words would split into, or nothing when they are one capture. */
    onLines: (lines: readonly string[] | undefined) => void;
  } = $props();

  const TEXT_ID = 'longer-capture-text';
  const start = untrack(() => words);

  // Reading Markdown takes time that grows with its length, so it waits for a pause in typing.
  // Words with no line break are one capture whatever is in them.
  const linesIn = (text: string): string[] | undefined =>
    text.includes('\n') ? captureLinesOf(text) : undefined;
  untrack(() => onLines(linesIn(start.text)));

  /** Puts the cursor after what is written, so typing carries on from it. */
  function writeAfter(surface: HTMLElement): void {
    if (!takeFocus()) return;
    surface.focus();
    const selection = getSelection();
    selection?.selectAllChildren(surface);
    selection?.collapseToEnd();
  }
</script>

<div class="fields">
  <div {@attach whenShown('[role="textbox"]', writeAfter)}>
    <MarkdownField
      id={TEXT_ID}
      name="text"
      {form}
      value={start.text}
      label="What has your attention?"
      error={problems.text ?? ''}
      toolbarButtons={['bold', 'italic', 'link', 'bullet-list']}
      toolbarLabel="Formatting"
      bind:toolbarVisible={formatting.text}
      suppressRemoteImages
      onValueChange={(text) => {
        onChange();
        onLines(linesIn(asMarkdown(text)));
      }}
    />
  </div>
  <!-- The note stays in the page while it is folded away, so what is in it is kept and sent. It is
       hidden there, so nothing can reach a control nobody can see. -->
  <Collapsible bind:open={noteOpen} variant="flat" chevron="start" class="note">
    {#snippet trigger()}Add a note<span class="optional">Optional</span>{/snippet}
    <div hidden={!noteOpen}>
      <MarkdownField
        id="longer-capture-note"
        name="note"
        {form}
        value={start.note}
        label="Note"
        rows={2}
        error={problems.note ?? ''}
        toolbarButtons={['bold', 'italic', 'link', 'bullet-list']}
        toolbarLabel="Formatting"
        bind:toolbarVisible={formatting.note}
        suppressRemoteImages
        onValueChange={onChange}
      />
    </div>
  </Collapsible>
</div>

<style>
  .fields {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-4);
  }

  .fields :global(.cinder-markdown-field-label) {
    font-size: var(--cinder-text-base);
    font-weight: var(--cinder-font-medium);
  }

  .fields :global(.cinder-markdown-field-error) {
    font-size: var(--cinder-text-sm);
  }

  /* Its words end where the field does, as the label's words start where it starts. The shape it
     has under the pointer reaches past that, into the sheet's own padding. */
  .fields :global(.cinder-form-field__label-row > .cinder-button.cinder-markdown-field__toggle) {
    margin-inline-end: calc(-1 * (var(--cinder-button-padding-x-sm) + var(--cinder-border-width)));
  }

  /* The writing area fills its frame, so a press anywhere in it starts writing. */
  .fields :global(.markdown-editor.surface) {
    min-block-size: 96px;
  }

  .fields :global(.markdown-editor.surface .ProseMirror) {
    min-block-size: 96px;
    padding: 10px 14px;
    line-height: 1.5;
  }

  /* Long words scroll inside their frame, so its toolbar and what is wrong with them stay in sight.
     The lengths taken off are what else the sheet holds, so the sheet doesn't scroll as well. A
     window without the room lets the sheet do all the scrolling. */
  @media (min-height: 700px) {
    .fields :global(.markdown-editor.surface .ProseMirror) {
      max-block-size: min(40dvh, 100dvh - 580px);
      overflow-y: auto;
    }

    .fields:has(:global(.note[open])) :global(.markdown-editor.surface .ProseMirror) {
      max-block-size: calc((100dvh - 620px) / 2);
    }
  }

  /* A long line is hard to read back (UI-021). */
  .fields :global(.markdown-editor.surface .ProseMirror > *) {
    max-inline-size: 52ch;
  }

  /* The toolbar reaches 3 pixels past its place on every side, and this is room for that. */
  .fields :global(.editor-toolbar-wrapper) {
    padding: 3px;
  }

  .fields :global(.editor-toolbar) {
    gap: 2px;
    padding: var(--cinder-space-1) 6px;
  }

  /* A thumb needs more room than a pointer does. */
  @media (any-pointer: coarse), (max-width: 560px) {
    .fields :global(.editor-toolbar) {
      gap: 0;
      padding: 2px var(--cinder-space-1);
    }

    .fields :global(.toolbar-button) {
      inline-size: var(--cinder-touch-target-min);
      block-size: var(--cinder-touch-target-min);
    }
  }

  /* On a phone the button can be under its label rather than beside it, so it's as tall as its own
     words need. */
  @media (max-width: 560px) {
    .fields :global(.cinder-form-field__label-row > .cinder-button.cinder-markdown-field__toggle) {
      min-block-size: 1.75rem;
      block-size: auto;
    }
  }

  .fields :global(.note > .cinder-collapsible__trigger) {
    inline-size: fit-content;
    gap: 6px;
    min-block-size: 32px;
    padding-block: 0;
  }

  .fields :global(.note > .cinder-collapsible__trigger > .cinder-collapsible__chevron) {
    inline-size: 14px;
    block-size: 14px;
    color: currentcolor;
  }

  .fields :global(.note > .cinder-collapsible__panel > .cinder-collapsible__panel-inner) {
    padding-block-end: 0;
  }

  .optional {
    margin-inline-start: var(--cinder-space-3);
    color: var(--cinder-text-subtle);
    font-weight: var(--cinder-font-normal);
  }
</style>

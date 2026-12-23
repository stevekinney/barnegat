<script lang="ts">
  // The Settings page around its sections: the page's heading, a tab for each section, and the
  // open section. Which section is open comes from the address, so a pick asks for a new address.
  import { PageHeader, SectionHeading, Tab, TabList, TabPanel, Tabs } from '@lostgradient/cinder';
  import type { Snippet } from 'svelte';

  import type { SectionName, SettingsSection } from '../settings/sections.ts';

  let {
    sections,
    open,
    onOpen,
    children,
  }: {
    sections: readonly SettingsSection[];
    open: SettingsSection;
    onOpen: (name: SectionName) => void;
    /** The open section's settings. */
    children: Snippet;
  } = $props();

  function pick(value: string): string {
    const section = sections.find((candidate) => candidate.name === value);
    if (section !== undefined && section.name !== open.name) onOpen(section.name);
    // The tab changes when the page does.
    return open.name;
  }
</script>

<div class="settings">
  <PageHeader title="Settings" />
  <Tabs
    value={open.name}
    onValueChangeRequest={pick}
    orientation="vertical"
    class="settings-sections"
  >
    <TabList label="Settings sections" class="settings-tabs">
      {#each sections as section (section.name)}
        <Tab value={section.name} class="settings-tab">
          <span class="tab-label" data-label={section.label}>{section.label}</span>
        </Tab>
      {/each}
    </TabList>
    {#key open.name}
      <TabPanel value={open.name} class="settings-panel">
        <SectionHeading title={open.label} class="settings-heading" />
        {@render children()}
      </TabPanel>
    {/key}
  </Tabs>
</div>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: var(--page-gap);
    inline-size: 100%;
    /* The page is at most 1040px wide with its padding, which the main region draws. */
    max-inline-size: calc(1040px - 2 * var(--page-padding-inline));
  }

  .settings :global(.settings-sections) {
    display: grid;
    grid-template-columns: 200px minmax(0, 760px);
    gap: var(--cinder-space-10);
    align-items: start;
  }

  .settings :global(.settings-tabs) {
    position: sticky;
    inset-block-start: calc(var(--top-bar-height) + var(--cinder-space-6));
    display: flex;
    flex-direction: column;
    gap: 2px;
    align-self: start;
    padding: 0;
    border: 0;
    overflow: visible;
  }

  .settings :global(.settings-tab) {
    justify-content: flex-start;
    min-block-size: var(--cinder-list-row-min-height);
    padding: var(--cinder-space-2) var(--cinder-space-3);
    border-radius: var(--cinder-radius-md);
    font-size: var(--cinder-text-base);
    font-weight: var(--cinder-font-normal);
    text-align: start;
    white-space: normal;
    box-shadow: var(--tab-edge, none);
  }

  .settings :global(.settings-tab[aria-selected='true']) {
    background: color-mix(in oklch, var(--cinder-accent-solid) 14%, transparent);
    color: var(--cinder-accent-text);
    font-weight: var(--cinder-font-semibold);
  }

  /* Cinder's own mark for the open tab, moved inside its leading edge. The tint alone is too faint
     to tell the open section by. */
  .settings :global(.settings-tab[aria-selected='true'])::after {
    inset: var(--cinder-space-2) auto var(--cinder-space-2) 0;
    inline-size: 3px;
    border-radius: var(--cinder-radius-full);
  }

  /* As wide as the name is when it is open, so opening a section moves none of the others. */
  .tab-label {
    display: inline-grid;
    justify-items: start;
  }

  .tab-label::after {
    content: attr(data-label);
    block-size: 0;
    overflow: hidden;
    font-weight: var(--cinder-font-semibold);
    visibility: hidden;
  }

  .settings :global(.settings-tab:focus-visible) {
    outline: var(--cinder-ring-width) solid var(--cinder-ring-color);
    outline-offset: 2px;
  }

  @media (hover: hover) {
    .settings :global(.settings-tab:not([aria-selected='true']):hover) {
      background: color-mix(in oklch, var(--cinder-accent-solid) 8%, transparent);
    }
  }

  .settings :global(.settings-panel) {
    display: flex;
    flex-direction: column;
    gap: var(--cinder-space-7);
    min-inline-size: 0;
    padding: 0;
    border-radius: var(--cinder-radius-sm);
  }

  .settings :global(.settings-heading .cinder-section-heading__title) {
    font-size: var(--cinder-text-lg);
  }

  @media (max-width: 860px) {
    .settings :global(.settings-sections) {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--cinder-space-4);
    }

    .settings :global(.settings-tabs) {
      position: static;
      flex-flow: row wrap;
      gap: 6px;
      padding-block-end: var(--cinder-space-1);
    }

    .settings :global(.settings-tab) {
      --tab-edge: inset 0 0 0 1px var(--cinder-border);

      flex: none;
      padding: 6px var(--cinder-space-3);
      border-radius: var(--cinder-radius-full);
      white-space: nowrap;
    }

    /* A pill is marked by its whole edge. */
    .settings :global(.settings-tab[aria-selected='true']) {
      --tab-edge: inset 0 0 0 1px var(--cinder-accent-solid);
    }

    .settings :global(.settings-tab[aria-selected='true'])::after {
      content: none;
    }

    .tab-label {
      justify-items: center;
    }
  }
</style>

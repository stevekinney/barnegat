<script lang="ts">
  import { getNavigation } from '@lostgradient/velveteen/navigation';
  import type { PageProps } from './$types';

  import GeneralSettings from '../../../browser/general-settings.svelte';
  import SettingsFrame from '../../../components/settings-frame.svelte';
  import { SHIPPED_SECTIONS, sectionPath, sectionsFor } from '../../../settings/sections.ts';

  let { data }: PageProps = $props();

  const { goto } = getNavigation();
  const sections = sectionsFor(SHIPPED_SECTIONS);
</script>

<svelte:head>
  <title>{data.section.label}, Settings</title>
</svelte:head>

<SettingsFrame
  {sections}
  open={data.section}
  onOpen={(name) => {
    void goto(sectionPath(name), { noScroll: true, keepFocus: true });
  }}
>
  <!-- The issue that builds a section adds it here. -->
  {#if data.section.name === 'general'}
    <GeneralSettings />
  {/if}
</SettingsFrame>

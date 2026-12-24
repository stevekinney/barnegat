<script lang="ts">
  // The shell with every view and every section of Settings, though most have not shipped. The
  // browser tests check the design against this, so an issue that switches a view on finds its
  // place already right. The address says what to draw: `/problem/500` is the page for a failure,
  // and `?problem` is one inside the shell, where a view that couldn't load says so.
  import { Input, PageHeader, ThemeSwitch } from '@lostgradient/cinder';

  import MoreMenu from '../components/more-menu.svelte';
  import Problem from '../components/problem.svelte';
  import SettingGroup from '../components/setting-group.svelte';
  import SettingRow from '../components/setting-row.svelte';
  import SettingsFrame from '../components/settings-frame.svelte';
  import Shell from '../components/shell.svelte';
  import StatusBanners from '../components/status-banners.svelte';
  import { EVERY_VIEW, navigationFor, type TrailItem } from '../navigation/navigation.ts';
  import { EVERY_SECTION, sectionPath, type SectionName } from '../settings/sections.ts';

  const navigation = navigationFor(new Set(EVERY_VIEW.map((entry) => entry.view)));

  let address = $state(location.href);
  const url = $derived(new URL(address));
  const words = $derived(url.searchParams);
  const unprocessed = $derived(words.has('count') ? Number(words.get('count')) : undefined);
  const section = $derived(
    EVERY_SECTION.find((candidate) => sectionPath(candidate.name) === url.pathname),
  );
  // `?trail=Projects,Move house,Plan` is a page two levels below a view.
  const trail = $derived.by((): TrailItem[] | undefined => {
    const labels = words.get('trail')?.split(',');
    return labels?.map((label, index) =>
      index === labels.length - 1
        ? { label }
        : { label, href: index === 0 ? '/projects' : `/projects?level=${index}` },
    );
  });
  const banners = $derived(words.get('banners')?.split(',') ?? []);
  let dismissed = $state(false);

  function open(name: SectionName): void {
    history.pushState(null, '', sectionPath(name) + url.search);
    address = location.href;
  }
</script>

<svelte:head>
  <title>The shell, with everything in it</title>
</svelte:head>

<svelte:window
  onpopstate={() => {
    address = location.href;
  }}
/>

{#snippet status()}
  <StatusBanners
    signedOut={banners.includes('signed-out') ? { signInPath: '/sign-in' } : undefined}
    offline={banners.includes('offline')}
    backOnline={banners.includes('back-online') && !dismissed}
    onDismissBackOnline={() => {
      dismissed = true;
    }}
  />
{/snippet}

{#if url.pathname.startsWith('/problem/')}
  <Problem status={Number(url.pathname.slice('/problem/'.length))} path={url.pathname} />
{:else}
  <Shell
    {navigation}
    pathname={url.pathname}
    {unprocessed}
    {trail}
    banners={status}
    palette={{ open: () => undefined, keyCaps: ['⌘', 'K'], keyShortcuts: 'Meta+K C /' }}
  >
    {#if words.has('problem')}
      <Problem status={500} path={url.pathname} />
    {:else if url.pathname === '/more'}
      <MoreMenu {navigation} />
    {:else if section}
      <SettingsFrame sections={EVERY_SECTION} open={section} onOpen={open}>
        {#each ['First', 'Second'] as title (title)}
          <SettingGroup title={`${title} group`}>
            <SettingRow
              label={`${title} setting`}
              controlId={title === 'Second' ? 'second' : undefined}
              description="Anything bigger is offered as steps. A description can run past the width of a phone and wraps when it does, up to sixty-five characters on a line."
              saved={words.has('saved') && title === 'First'}
              failed={words.has('failed')}
              onRetry={() => undefined}
            >
              {#snippet control({ invalid })}
                {#if title === 'First'}
                  <ThemeSwitch id="theme" label="Appearance" />
                {:else}
                  <div style:inline-size="160px">
                    <Input
                      id="second"
                      aria-labelledby="second-label"
                      value="Typed"
                      aria-invalid={invalid}
                    />
                  </div>
                {/if}
              {/snippet}
            </SettingRow>
          </SettingGroup>
        {/each}
      </SettingsFrame>
    {:else}
      <PageHeader title="A page" />
      {#each { length: 40 }, line (line)}
        <p>Line {line + 1} of a page long enough to scroll.</p>
      {/each}
    {/if}
  </Shell>
{/if}

<style>
  p {
    margin: 0;
  }
</style>

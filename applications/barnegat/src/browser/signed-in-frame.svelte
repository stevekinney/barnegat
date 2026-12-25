<script lang="ts">
  // What every page of a signed-in person sits in: the shell, the theme, the Inbox's count and the
  // one live feed that keeps all of it current. It stays in place as pages change.
  import {
    DEFAULT_TIME_ZONE,
    instantFromMilliseconds,
    isTimeZone,
    type Instant,
  } from '@barnegat/domain';
  import { catalog, type OperationOutput } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { ToastRegion } from '@lostgradient/cinder/toast-region';
  import { onMount, untrack, type Snippet } from 'svelte';

  import CapturePalette from './capture-palette.svelte';
  import { setClock } from './clock-context.ts';
  import { setLongerCapture } from './longer-capture-context.ts';
  import LongerCapture from './longer-capture.svelte';
  import {
    isApplePlatform,
    opensPalette,
    paletteKeyCaps,
    paletteKeyShortcuts,
    takesText,
  } from './shortcuts.ts';
  import Shell from '../components/shell.svelte';
  import { SHIPPED_VIEWS, navigationFor } from '../navigation/navigation.ts';
  import { themeFor } from '../settings/appearance.ts';
  import { setAppearancePreview, type AppearancePreview } from './appearance-context.ts';
  import { catalogRead, changeSubscription, seedRead } from './catalog.ts';
  import { setChanges } from './changes-context.ts';
  import { follow, waitInBrowser } from './live-updates.ts';

  let {
    address,
    settings,
    inboxCount,
    renderedAt,
    children,
  }: {
    /** The open page's address. */
    address: string;
    settings: OperationOutput<'settings.get'> | undefined;
    inboxCount: OperationOutput<'inbox.count'> | undefined;
    /** When the server drew the page. */
    renderedAt: Instant;
    children: Snippet;
  } = $props();

  const navigation = navigationFor(SHIPPED_VIEWS);
  const host = getCatalogHost();
  const pathname = $derived(new URL(address).pathname);

  // What the server rendered with. The cache and the feed take over from here, so a later
  // render's props are not read again.
  const rendered = untrack(() => ({ settings, inboxCount }));
  if (rendered.settings) seedRead(host, catalog['settings.get'], {}, rendered.settings);
  if (rendered.inboxCount) seedRead(host, catalog['inbox.count'], {}, rendered.inboxCount);

  // The feed starts after the oldest of what is on the page, so nothing written since is missed.
  const versions = [rendered.settings, rendered.inboxCount].flatMap((read) => read?.version ?? []);
  const changes = changeSubscription(host, versions.length > 0 ? Math.min(...versions) : 0);
  setChanges(changes);

  onMount(() => {
    const stop = new AbortController();
    void follow(changes, { signal: stop.signal, wait: waitInBrowser });
    return () => {
      stop.abort();
      changes.dispose();
      // The theme is this person's, and the next page may be someone else's or nobody's.
      delete document.documentElement.dataset['theme'];
    };
  });

  const settingsRead = catalogRead(host, catalog['settings.get'], () => ({}));
  const countRead = catalogRead(host, catalog['inbox.count'], () => ({}));
  // A count that couldn't be refreshed may be wrong, so it is left out.
  const unprocessed = $derived(
    countRead.refreshError === undefined || countRead.refreshError === null
      ? countRead.data?.unprocessed
      : undefined,
  );

  // The person's clock. Their time zone is saved from the first browser they use, and theirs from
  // then on, wherever they are.
  const MINUTE = 60_000;
  let now = $state(untrack(() => renderedAt));
  let zoneHere: string | undefined = $state();
  const saved = $derived(settingsRead.data?.settings);
  setClock({
    get now() {
      return now;
    },
    get timeZone() {
      if (saved?.timeZoneKnown === true) return saved.timeZone;
      return zoneHere ?? saved?.timeZone ?? DEFAULT_TIME_ZONE;
    },
  });
  function tell(): void {
    now = instantFromMilliseconds(Date.now());
  }
  onMount(() => {
    tell();
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isTimeZone(zone)) zoneHere = zone;
    const minutes = setInterval(tell, MINUTE);
    // A page that was in the background may have missed a day.
    document.addEventListener('visibilitychange', tell);
    return () => {
      clearInterval(minutes);
      document.removeEventListener('visibilitychange', tell);
    };
  });
  let zoneSent = false;
  $effect(() => {
    if (zoneSent || zoneHere === undefined || saved?.timeZoneKnown !== false) return;
    zoneSent = true;
    void saveZone(zoneHere);
  });

  async function saveZone(timeZone: string): Promise<void> {
    try {
      await host.call(catalog['settings.update'].name, { timeZone });
      host.invalidate([catalog['settings.get'].name]);
    } catch {
      // Nothing the person asked for, so it isn't theirs to hear about. The next page tries again.
    }
  }

  let longerCapture: LongerCapture | undefined = $state();
  setLongerCapture({ open: (handed) => longerCapture?.show(handed) });

  let paletteOpen = $state(false);
  /** Only the browser knows which keys the device has, so the page says them once it runs. */
  let apple: boolean | undefined = $state();
  onMount(() => {
    apple = isApplePlatform(navigator.platform);
  });
  const singleKeys = $derived(saved?.singleKeyShortcuts === true);
  const palette = $derived({
    open: () => {
      paletteOpen = true;
    },
    keyCaps: apple === undefined ? undefined : paletteKeyCaps(apple),
    keyShortcuts: apple === undefined ? undefined : paletteKeyShortcuts({ apple, singleKeys }),
  });

  function handleKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || apple === undefined) return;
    const opens = opensPalette(event, {
      apple,
      singleKeys,
      typing: takesText(document.activeElement),
      dialogOpen: document.querySelector('dialog[open]') !== null,
    });
    if (!opens) return;
    // Otherwise the browser takes the key: / searches the page in some, and Control+K the web.
    event.preventDefault();
    paletteOpen = true;
  }

  const preview: AppearancePreview = $state({ picked: undefined });
  setAppearancePreview(preview);

  // The server writes the saved theme into the page. This keeps it true after that.
  $effect(() => {
    const appearance = preview.picked ?? settingsRead.data?.settings.appearance;
    if (appearance === undefined) return;
    const theme = themeFor(appearance);
    if (theme === undefined) delete document.documentElement.dataset['theme'];
    else document.documentElement.dataset['theme'] = theme;
  });
</script>

<svelte:window onkeydown={handleKey} />

<div class="frame" {@attach activateResource(settingsRead)} {@attach activateResource(countRead)}>
  <ToastRegion>
    <Shell {navigation} {pathname} {unprocessed} {palette} {children} />
    <CapturePalette bind:open={paletteOpen} />
    <LongerCapture bind:this={longerCapture} />
  </ToastRegion>
</div>

<style>
  /* Only a place to attach the reads. The shell lays itself out. */
  .frame {
    display: contents;
  }
</style>

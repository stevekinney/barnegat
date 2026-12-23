<script lang="ts">
  // What every page of a signed-in person sits in: the shell, the theme, the Inbox's count and the
  // one live feed that keeps all of it current. It stays in place as pages change.
  import { catalog, type OperationOutput } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { onMount, untrack, type Snippet } from 'svelte';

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
    children,
  }: {
    /** The open page's address. */
    address: string;
    settings: OperationOutput<'settings.get'> | undefined;
    inboxCount: OperationOutput<'inbox.count'> | undefined;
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

<div class="frame" {@attach activateResource(settingsRead)} {@attach activateResource(countRead)}>
  <Shell {navigation} {pathname} {unprocessed} {children} />
</div>

<style>
  /* Only a place to attach the reads. The shell lays itself out. */
  .frame {
    display: contents;
  }
</style>

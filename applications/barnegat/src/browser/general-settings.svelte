<script lang="ts">
  // Settings, General. It holds the theme; later issues add their own settings.
  import { catalog } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { Alert, Button, ThemeSwitch } from '@lostgradient/cinder';
  import { onDestroy } from 'svelte';

  import SettingGroup from '../components/setting-group.svelte';
  import SettingRow from '../components/setting-row.svelte';
  import type { Appearance } from '../settings/appearance.ts';
  import { getAppearancePreview } from './appearance-context.ts';
  import { catalogRead, keepAnswer } from './catalog.ts';
  import SessionAlert from './session-alert.svelte';
  import { SESSION_ALERT_ID, sessionChangeIn, type SessionChange } from './session-change.ts';
  import { createSettingSave, shownSetting, type SettingSaveState } from './setting-save.ts';

  const host = getCatalogHost();
  const preview = getAppearancePreview();
  const settings = catalogRead(host, catalog['settings.get'], () => ({}));

  let progress: SettingSaveState<Appearance> = $state.raw({ status: 'idle' });
  /**
   * The change in the session that the last save was refused for, if it was. That pick is dropped:
   * another try can't save it, so the page goes back to what is saved.
   */
  let refusal: SessionChange | undefined = $state();
  const change = $derived(
    refusal ?? sessionChangeIn(settings.initialError ?? settings.refreshError),
  );
  const appearance = createSettingSave<Appearance>({
    async save(value) {
      const update = catalog['settings.update'];
      refusal = undefined;
      const answer = await host
        .call(update.name, { appearance: value })
        .catch((reason: unknown) => {
          refusal = sessionChangeIn(reason);
          throw reason;
        });
      const saved = update.output.parse(answer);
      await keepAnswer(host, catalog['settings.get'], {}, saved);
    },
    onChange(next) {
      progress = next.status === 'failed' && refusal !== undefined ? { status: 'idle' } : next;
    },
  });
  // Nothing can be saved once the session has changed, so the row shows what is saved and stops. A
  // pick that had failed goes too: the notice says so, and another try can't save it.
  const shownProgress = $derived<SettingSaveState<Appearance>>(
    change === undefined ? progress : { status: 'idle' },
  );
  $effect(() => {
    preview.picked =
      shownProgress.status === 'saving' || shownProgress.status === 'failed'
        ? shownProgress.chosen
        : undefined;
  });
  onDestroy(() => {
    appearance.dispose();
    preview.picked = undefined;
  });
</script>

<div class="general" {@attach activateResource(settings)}>
  {#if change}<SessionAlert
      {change}
      address="/settings/general"
      lost={refusal !== undefined || progress.status === 'failed'}
    />{/if}
  {#if settings.data}
    {const shown = $derived(shownSetting(shownProgress, settings.data.settings.appearance))}
    <SettingGroup>
      <SettingRow
        label="Appearance"
        saved={shown.saved}
        failed={shownProgress.status === 'failed'}
        onRetry={() => {
          appearance.retry();
        }}
      >
        {#snippet control()}
          <ThemeSwitch
            id="appearance"
            label="Appearance"
            value={shown.value}
            disabled={change !== undefined}
            aria-describedby={change === undefined ? undefined : SESSION_ALERT_ID}
            onValueChange={(value) => {
              appearance.pick(value);
            }}
          />
        {/snippet}
      </SettingRow>
    </SettingGroup>
  {:else if settings.initialError && change === undefined}
    <Alert variant="danger">
      Your settings couldn’t be loaded. Check your connection and try again.
      {#snippet actions()}
        <Button
          size="sm"
          variant="secondary"
          label="Try again"
          onclick={() => {
            settings.refresh().catch(() => undefined);
          }}
        />
      {/snippet}
    </Alert>
  {/if}
</div>

<style>
  .general {
    display: flex;
    flex-direction: column;
    gap: var(--page-gap);
  }

  /* The design's stopped controls: their own colors at half strength. */
  .general :global(.cinder-theme-switch__option:disabled) {
    color: var(--cinder-text-default);
    opacity: 0.5;
  }
</style>

<script lang="ts">
  // Settings, General. It holds the theme and the single-key shortcuts; later
  // issues add their own settings.
  import { catalog, type OperationOutput } from '@barnegat/protocol';
  import { activateResource, getCatalogHost } from '@lostgradient/backchannel-svelte';
  import { Alert, Button, ThemeSwitch, Toggle } from '@lostgradient/cinder';
  import { onDestroy } from 'svelte';

  import SettingGroup from '../components/setting-group.svelte';
  import SettingRow from '../components/setting-row.svelte';
  import { getAppearancePreview } from './appearance-context.ts';
  import { catalogRead, keepAnswer } from './catalog.ts';
  import SessionAlert from './session-alert.svelte';
  import { SESSION_ALERT_ID, sessionChangeIn, type SessionChange } from './session-change.ts';
  import { createSettingSave, shownSetting, type SettingSaveState } from './setting-save.ts';

  const host = getCatalogHost();
  const preview = getAppearancePreview();
  const settings = catalogRead(host, catalog['settings.get'], () => ({}));

  const SHORTCUTS_HELP = 'C and / open “Capture or search” when you aren’t typing.';

  type Settings = OperationOutput<'settings.get'>['settings'];

  /**
   * The change in the session that the last save was refused for, if it was. That pick is dropped:
   * another try can't save it, so the page goes back to what is saved.
   */
  let refusal: SessionChange | undefined = $state();
  const change = $derived(
    refusal ?? sessionChangeIn(settings.initialError ?? settings.refreshError),
  );

  /** One setting that saves as it is picked. */
  function savedAs<Name extends 'appearance' | 'singleKeyShortcuts'>(name: Name) {
    type Value = Settings[Name];
    let progress: SettingSaveState<Value> = $state.raw({ status: 'idle' });
    const save = createSettingSave<Value>({
      async save(value) {
        const update = catalog['settings.update'];
        refusal = undefined;
        const answer = await host.call(update.name, { [name]: value }).catch((reason: unknown) => {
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
    onDestroy(() => {
      save.dispose();
    });
    return {
      ...save,
      /** Whether the last pick is lost if the session has changed. */
      get failed(): boolean {
        return progress.status === 'failed';
      },
      // Nothing can be saved once the session has changed, so the row shows what is saved and stops.
      // A pick that had failed goes too: the notice says so, and another try can't save it.
      get progress(): SettingSaveState<Value> {
        return change === undefined ? progress : { status: 'idle' };
      },
    };
  }

  const appearance = savedAs('appearance');
  const singleKeys = savedAs('singleKeyShortcuts');

  $effect(() => {
    const { progress } = appearance;
    preview.picked =
      progress.status === 'saving' || progress.status === 'failed' ? progress.chosen : undefined;
  });
  onDestroy(() => {
    preview.picked = undefined;
  });
</script>

<div class="general" {@attach activateResource(settings)}>
  {#if change}<SessionAlert
      {change}
      address="/settings/general"
      lost={refusal !== undefined || appearance.failed || singleKeys.failed}
    />{/if}
  {#if settings.data}
    {const saved = $derived(settings.data.settings)}
    {const theme = $derived(shownSetting(appearance.progress, saved.appearance))}
    {const keys = $derived(shownSetting(singleKeys.progress, saved.singleKeyShortcuts))}
    <SettingGroup>
      <SettingRow
        label="Appearance"
        saved={theme.saved}
        failed={appearance.progress.status === 'failed'}
        onRetry={() => {
          appearance.retry();
        }}
      >
        {#snippet control({ invalid, describedBy })}
          <ThemeSwitch
            id="appearance"
            label="Appearance"
            value={theme.value}
            disabled={change !== undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={change === undefined ? describedBy : SESSION_ALERT_ID}
            onValueChange={(value) => {
              appearance.pick(value);
            }}
          />
        {/snippet}
      </SettingRow>
      <SettingRow
        label="Single-key shortcuts"
        controlId="single-key-shortcuts"
        description={SHORTCUTS_HELP}
        saved={keys.saved}
        failed={singleKeys.progress.status === 'failed'}
        onRetry={() => {
          singleKeys.retry();
        }}
      >
        {#snippet control()}
          <Toggle
            id="single-key-shortcuts"
            label="Single-key shortcuts"
            labelVisible={false}
            description={SHORTCUTS_HELP}
            descriptionVisible={false}
            checked={keys.value}
            disabled={change !== undefined}
            onCheckedChangeRequest={(next) => {
              singleKeys.pick(next);
              // The switch follows what is picked, and goes back if that can't be saved.
              return next;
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

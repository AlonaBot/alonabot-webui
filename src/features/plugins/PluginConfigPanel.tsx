import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { AdminAPIError } from '@/api/client';
import {
  applyPluginConfig,
  getConfigOperation,
  ConfigApplyError,
  discardPluginConfig,
  encodeSecretPath,
  getPluginConfig,
  listConfigOptions,
  patchPluginConfig,
  prunePluginConfig,
  resolveConfigOptions,
  revealPluginSecret,
} from '@/api/config';
import type { ConfigOperation, PluginConfig } from '@/api/config';
import { getDefaultPlatform } from '@/api/core';
import { pluginExampleURL } from '@/api/packages';
import {
  getProfilePlugins,
  listProfiles,
  patchProfilePlugin,
  pruneProfilePlugin,
  type ProfilePlugin,
} from '@/api/profiles';
import { ConfigForm, type ConfigFormLayout, type ConfigFormProps } from '@/components/ConfigForm';
import { useSecretReveal } from '@/components/SecretReveal';
import { useCurrentDraftScope, useDraft, type FormDraft, type FormDraftOwner } from '@/components/UnsavedChanges';
import { useUI } from '@i18n/UI';
import { usePluginConfig, usePluginTranslation } from '@/queries/resources';
import { cn } from '@/lib/cn';
import { equalConfigValue } from '@/schema/patch';
import { navigate } from '@/shell/router';
import { useUISettings } from '@/shell/settings';
import { Button } from '@/ui/Button';
import { Dialog as SharedDialog } from '@/ui/Dialog';
import { EmptyState, LoadingRows } from '@/ui/EmptyState';
import { Select } from '@/ui/Select';
import { toast } from '@/ui/toast';
import { invalidatedProfileModelReferences } from '@/features/models/modelSave';
import { profileLabel } from '@/features/profiles/profileLabel';
import {
  applyMergePatch,
  applyProfileOverrides,
  editableProfilePaths,
  extractProfileOverrides,
  hasProfileFields,
} from './pluginConfig';

class PendingConflict extends Error {
  constructor(readonly snapshot: PluginConfig) {
    super('pending configuration changed');
  }
}

export function PluginConfigPanel({
  id,
  layout = 'compact',
  configObserved = true,
  renderForm,
}: {
  renderForm?: ProfileConfigEditorProps['renderForm'];
  configObserved?: boolean;
  id: string;
  layout?: ConfigFormLayout;
}): JSX.Element {
  const ui = useUI();
  const drafts = useCurrentDraftScope();
  const syncURL = layout === 'page';
  const profiles = useQuery({ queryKey: ['profiles'], queryFn: listProfiles, refetchOnMount: 'always' });
  const config = usePluginConfig(id, !configObserved);
  const [profileID, setProfileID] = useState(() =>
    syncURL ? new URLSearchParams(window.location.search).get('profile') || 'default' : 'default',
  );

  useEffect(() => {
    if (!syncURL) return;
    const sync = (): void => setProfileID(new URLSearchParams(window.location.search).get('profile') || 'default');
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [syncURL]);

  const selectProfile = (next: string): void => {
    if (syncURL) {
      const url = new URL(window.location.href);
      url.searchParams.set('profile', next);
      url.searchParams.set('tab', 'config');
      navigate(url.pathname + url.search);
    } else {
      drafts.guard(() => setProfileID(next));
    }
  };

  const configLoaded = config.data !== undefined;
  const hasConfigSchema = config.data?.schema != null;
  const supportsProfiles = useMemo(() => hasProfileFields(config.data?.schema), [config.data?.schema]);
  const currentProfile = profiles.data?.find(profile => profile.id === profileID);
  const currentProfileName = currentProfile
    ? profileLabel(currentProfile, ui.defaultProfile)
    : profileID === 'default'
      ? ui.defaultProfile
      : profileID;

  // 列表返回前先显示当前项，避免这一行晚出现时把表单推下去。
  const profileSelector = (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-xs font-semibold text-[var(--color-ink-muted)]">{ui.profile}</span>
        <Select
          variant="filled"
          size="sm"
          aria-label={ui.profile}
          disabled={configLoaded && hasConfigSchema && !supportsProfiles && profileID === 'default'}
          value={profileID}
          options={(profiles.data ?? [{ id: profileID, name: profileID === 'default' ? ui.defaultProfile : profileID }]).map(profile => ({ value: profile.id, label: profileLabel(profile, ui.defaultProfile) }))}
          onValueChange={selectProfile}
        />
        {configLoaded && hasConfigSchema && (
          <span className="text-xs text-[var(--color-ink-muted)]">
            {profileID === 'default'
              ? supportsProfiles
                ? ui.profileConfigDefaultHint
                : ui.profileConfigGlobalOnlyHint
              : supportsProfiles
                ? ui.profileConfigOverrideHint.replace('{profile}', currentProfileName)
                : ui.profileConfigOverrideNoneHint}
          </span>
        )}
      </div>
      {profileID !== 'default' && (
        <Button size="sm" variant="soft" onClick={() => selectProfile('default')}>
          {ui.switchToDefaultProfile}
        </Button>
      )}
    </div>
  );

  return (
    <div className={cn(layout === 'page' ? 'flex h-full min-h-0 flex-1 flex-col gap-3' : 'space-y-4')}>
      {profiles.error && (
        <p className="alona-plugins-error-banner shrink-0" role="alert">
          {profiles.error.message}
        </p>
      )}
      <ProfileConfigEditor
        id={id}
        profileID={profileID}
        configObserved={configObserved}
        layout={layout}
        toolbarLeft={profileSelector}
        renderForm={renderForm}
      />
    </div>
  );
}

/** 编辑器交给表单的属性；草稿由编辑器保存。 */
export type ConfigEditorForm = ConfigFormProps & { readonly draft: FormDraftOwner };

interface ProfileConfigEditorProps {
  id: string;
  profileID: string;
  configObserved?: boolean;
  profilePlugin?: ProfilePlugin | null;
  layout?: ConfigFormLayout;
  toolbarLeft?: ReactNode;
  renderForm?: (form: ConfigEditorForm, pluginConfig: PluginConfig) => JSX.Element;
  onChanged?: () => void;
}

/** ProfileConfigEditor 编辑组件在一个 Profile 下的配置；修改留在本地草稿，由所在界面的保存栏提交。 */
export function ProfileConfigEditor({ id, profileID, layout = 'compact', toolbarLeft, configObserved, profilePlugin, ...props }: ProfileConfigEditorProps): JSX.Element {
  const { locale } = useUISettings();
  const config = usePluginConfig(id, !configObserved);
  const translation = usePluginTranslation(id, locale);
  const platform = useQuery({ queryKey: ['default-platform'], queryFn: getDefaultPlatform, throwOnError: false });
  const readOverrides = profileID !== 'default' && profilePlugin === undefined;
  const overrides = useQuery({
    queryKey: ['profile-plugins', profileID],
    queryFn: () => getProfilePlugins(profileID),
    enabled: readOverrides,
    staleTime: 0,
    throwOnError: false,
  });
  const [loaded, setLoaded] = useState<LoadedTarget | null>(null);
  const queries = [config, translation, platform];
  const reads = readOverrides ? [...queries, overrides] : queries;
  const error = reads.flatMap(read => read.error ? [read.error.message] : []).join('\n');
  const ready = reads.every(read => read.data);
  const selected = readOverrides ? overrides.data?.find(plugin => plugin.plugin_id === id) ?? null : profilePlugin ?? null;
  useLayoutEffect(() => {
    if (!ready && !error) return;
    setLoaded({
      id, profileID, config: ready ? config.data ?? null : null,
      messages: { config: translation.data?.config }, prefix: platform.data?.command_prefixes[0] ?? '/',
      profilePlugin: selected, error: error || null,
    });
  }, [id, profileID, ready, error, config.data, translation.data, platform.data, selected]);

  return (
    <div className={cn(layout === 'page' ? 'flex h-full min-h-0 flex-1 flex-col gap-3.5' : 'space-y-4')}>
      {toolbarLeft && <div className="shrink-0 border-b border-[var(--color-line)]/80 pb-3.5">{toolbarLeft}</div>}
      {loaded ? (
        <TargetConfigEditor
          key={`${loaded.id}:${loaded.profileID}`}
          {...props}
          layout={layout}
          initial={loaded}
          stale={loaded.id !== id || loaded.profileID !== profileID}
          retrying={reads.some(read => read.isFetching)}
          onRetry={() => {
            const failed = reads.filter(read => read.error);
            for (const read of failed.length ? failed : [config]) void read.refetch();
          }}
        />
      ) : (
        <LoadingRows />
      )}
    </div>
  );
}

/** 一次读取到的编辑目标。换目标时，旧表单留到新的读取完成再替换，避免闪烁。 */
interface LoadedTarget {
  readonly id: string;
  readonly profileID: string;
  readonly config: PluginConfig | null;
  readonly messages: Record<string, unknown>;
  readonly prefix: string;
  readonly profilePlugin: ProfilePlugin | null;
  readonly error: string | null;
}

function TargetConfigEditor({
  initial,
  stale,
  retrying,
  onRetry,
  layout,
  renderForm,
  onChanged,
}: Pick<ProfileConfigEditorProps, 'layout' | 'renderForm' | 'onChanged'> & {
  readonly initial: LoadedTarget;
  /** 正在读取另一个目标，这份表单即将被替换，不再接受操作。 */
  readonly stale: boolean;
  readonly retrying: boolean;
  readonly onRetry: () => void;
}): JSX.Element {
  const { id, profileID, prefix, messages } = initial;
  const client = useQueryClient();
  const ui = useUI();
  const { locale } = useUISettings();
  const [pluginConfig, setPluginConfig] = useState(initial.config);
  const [latest, setLatest] = useState<PluginConfig | null>(null);
  const [error, setError] = useState(initial.error);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<'prune' | 'discard' | null>(null);
  const [profilePlugin, setProfilePlugin] = useState(initial.profilePlugin);
  const isDefault = profileID === 'default';
  const [secretRevision, setSecretRevision] = useState(0);
  const { reveal, revealMany, dialog: reauthDialog } = useSecretReveal(`${id}/${profileID}`, (path, token) => revealPluginSecret(id, encodeSecretPath(path), token));

  const load = useCallback(async (): Promise<PluginConfig> => {
    const queryKey = ['plugin-config', id];
    await client.cancelQueries({ queryKey });
    if (isDefault) void client.invalidateQueries({ queryKey: ['model-capabilities', id] });
    const [value, plugins] = await Promise.all([
      client.fetchQuery({ queryKey, queryFn: () => getPluginConfig(id), staleTime: 0 }),
      isDefault ? Promise.resolve([]) : client.fetchQuery({ queryKey: ['profile-plugins', profileID], queryFn: () => getProfilePlugins(profileID), staleTime: 0 }),
    ]);
    // 同步重绘，表单随后重置或重试时才以新配置为基线。
    flushSync(() => {
      setProfilePlugin(plugins.find(plugin => plugin.plugin_id === id) ?? null);
      setPluginConfig(value);
      setLatest(null);
    });
    return value;
  }, [client, id, profileID, isDefault]);

  const mutate = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      settleFailure();
      await load();
      form.current?.reset();
      toast.success(ui.saveSuccess);
    } catch (err) {
      let message = err instanceof Error ? err.message : String(err);
      try {
        await load();
      } catch (readError) {
        message += '\n' + (readError instanceof Error ? readError.message : String(readError));
      }
      toast.error(message);
    } finally {
      setBusy(false);
      onChanged?.();
    }
  };

  const drafts = useCurrentDraftScope();
  const form = useRef<FormDraft | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [applying, setApplying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [operation, setOperation] = useState<ConfigOperation | null>(null);
  /** 结果未知的操作；核对清楚前不再提交新的修改。 */
  const [unresolved, setUnresolved] = useState<ConfigOperation | null>(null);
  /** 已写入但未能生效的修改：own 只含本次草稿，放弃时一并撤销；merged 还含更早的待生效配置。 */
  const [unapplied, setUnapplied] = useState<'own' | 'merged' | null>(null);

  const settleFailure = (): void => {
    setError(null);
    setFailed(false);
    setOperation(null);
    setUnresolved(null);
    setUnapplied(null);
  };

  const options = useMemo(
    () => ({
      list: (path: string, q: string) => listConfigOptions(id, path, q, locale),
      resolve: (path: string, values: string[]) => resolveConfigOptions(id, path, values, locale),
    }),
    [id, locale],
  );
  // 草稿始终保留打开编辑时的配置和版本，空闲表单才跟随后台快照。
  const [baseline, setBaseline] = useState(initial);
  if (baseline !== initial && (pluginConfig || !initial.error) && !formDirty && !busy && !applying && !failed && !unapplied && !unresolved) {
    setBaseline(initial);
    setPluginConfig(initial.config);
    setProfilePlugin(initial.profilePlugin);
    setError(initial.error);
  }
  const previousBase = useRef(baseline);
  useLayoutEffect(() => {
    if (previousBase.current.config !== baseline.config || previousBase.current.profilePlugin !== baseline.profilePlugin) {
      form.current?.reset();
    }
    previousBase.current = baseline;
  }, [baseline]);
  const value = useMemo(
    () =>
      pluginConfig
        ? isDefault
          ? pluginConfig.pending?.config ?? pluginConfig.active
          : applyProfileOverrides(
              pluginConfig.active,
              profilePlugin?.overrides ?? {},
              profilePlugin?.invalid.map(entry => entry.path) ?? [],
            )
        : {},
    [pluginConfig, isDefault, profilePlugin],
  );
  const editablePaths = useMemo(
    () => (isDefault ? undefined : editableProfilePaths(pluginConfig?.schema, profilePlugin?.fields ?? [])),
    [pluginConfig?.schema, profilePlugin, isDefault],
  );

  const describeOperation = (result: ConfigOperation): string =>
    `(${result.operation_id}): ${result.error_message ?? result.state}`;

  /** 把一份补丁写入并生效；返回应用结果，Profile 覆盖没有应用操作。 */
  const submit = async (before: PluginConfig, patch: Record<string, unknown>, onWritten: () => void): Promise<ConfigOperation | undefined> => {
    const current = await getPluginConfig(id);
    if (current.active_generation !== before.active_generation || current.active_revision !== before.active_revision ||
        (isDefault && !equalConfigValue(current.pending?.config, before.pending?.config))) {
      throw new PendingConflict(current);
    }
    if (!isDefault) {
      if (editablePaths) {
        await patchProfilePlugin(profileID, id, {
          overrides: extractProfileOverrides(applyMergePatch(value, patch) as Record<string, unknown>, patch, editablePaths),
        });
      }
      return undefined;
    }
    // 上次写入后未能生效时，没有新修改就只重试应用。
    if (Object.keys(patch).length === 0) return applyPluginConfig(id, before);
    const references = await invalidatedProfileModelReferences(id, before, patch);
    if (references.length) throw new Error(ui.modelReferencesBlocked.replace('{references}', references.join(', ')));
    const saved = await patchPluginConfig(id, before.active_generation, patch, before.active_revision);
    onWritten();
    if (saved.operation) return saved.operation;
    // 首次启用前没有可应用的代次，启用时会使用这份配置。
    if (!before.active_generation) return undefined;
    const latest = await getPluginConfig(id);
    if (!latest.pending) return undefined;
    if (!equalConfigValue(latest.pending.config, saved.config)) {
      throw new PendingConflict(latest);
    }
    return applyPluginConfig(id, before);
  };

  const save = async (applyPending = false): Promise<boolean> => {
    const before = pluginConfig;
    const patch = unresolved || applyPending ? {} : form.current?.patch();
    if (!before || !patch) return false;
    if (!unresolved && !unapplied && !applyPending && Object.keys(patch).length === 0) {
      settleFailure();
      form.current?.reset();
      return true;
    }
    let written = false;
    setApplying(true);
    setFailed(false);
    setError(null);
    try {
      let result: ConfigOperation | undefined;
      try {
        result = unresolved
          ? await getConfigOperation(id, unresolved.operation_id)
          : await submit(before, patch, () => { written = true; });
      } catch (err) {
        if (!(err instanceof ConfigApplyError)) throw err;
        result = err.operation;
      }
      if (result && result.state !== 'applied') throw new ConfigApplyError(result);
      settleFailure();
      try {
        await load();
        form.current?.reset();
      } catch (readError) {
        // 配置已经生效，只是读不到新值：收起表单，避免把旧值当作当前配置。
        setPluginConfig(null);
        setError(ui.configSavedReadFailed + ' ' + (readError instanceof Error ? readError.message : String(readError)));
      }
      if (result?.error_message) toast.error(describeOperation(result), `${id} · ${ui.configAppliedWithError}`);
      else toast.success(ui.saveSuccess, result?.mode === 'none' || (!result && !before.active_generation) ? undefined : result?.mode === 'restart' ? ui.configAppliedRestart : ui.configAppliedHot);
      onChanged?.();
      return true;
    } catch (err) {
      if (err instanceof PendingConflict) {
        client.setQueryData(['plugin-config', id], err.snapshot);
        setLatest(err.snapshot);
        setSecretRevision(previous => previous + 1);
        setFailed(true);
        return false;
      }
      const result = err instanceof ConfigApplyError ? err.operation : null;
      setFailed(true);
      if (result) {
        setOperation(result);
        setUnresolved(result.state === 'failed' ? null : result);
      } else {
        setOperation(unresolved);
        setError(ui.configApplyFailed + ' ' + (err instanceof Error ? err.message : String(err)));
      }
      try {
        if (err instanceof AdminAPIError && err.status === 409 && err.code === 'FAILED_PRECONDITION') {
          setSecretRevision(previous => previous + 1);
          const snapshot = await getPluginConfig(id);
          client.setQueryData(['plugin-config', id], snapshot);
          setLatest(snapshot);
        } else if (written || result?.state === 'failed') {
          // 修改已留在待生效配置里：以它为新基线，改回原值时才能覆盖掉失败的内容。
          const next = await load();
          setUnapplied(current => (next.pending ? (current ?? (before.pending ? 'merged' : 'own')) : null));
        }
      } catch (readError) {
        setError((err instanceof Error ? err.message : String(err)) + '\n' + String(readError));
      }
      return false;
    } finally {
      setApplying(false);
    }
  };

  const discard = async (): Promise<void> => {
    setBusy(true);
    try {
      // 只撤销仍与本次失败快照一致的配置，保留随后写入的修改。
      if (unapplied === 'own' && !unresolved) {
        const current = await getPluginConfig(id);
        if (current.pending && !equalConfigValue(current.pending, pluginConfig?.pending)) {
          setLatest(current);
          throw new Error(ui.configConflict);
        }
        if (current.pending) await discardPluginConfig(id);
      }
      if (failed) await load();
      settleFailure();
      form.current?.reset();
    } finally {
      setBusy(false);
    }
  };

  const hasDraft = formDirty || unresolved !== null || unapplied !== null;
  useDraft(hasDraft, { save, discard });
  const applyPending = (): void => { void save(true); };

  const draftOwner = useMemo<FormDraftOwner>(
    () => ({ form, onDirtyChange: setFormDirty, save: drafts.save }),
    [drafts.save],
  );
  const formProps: ConfigEditorForm | null = pluginConfig
    ? {
        schema: pluginConfig.schema,
        value,
        messages,
        options,
        editablePaths,
        exampleImageURL: image => pluginExampleURL(id, image),
        commandPrefix: prefix,
        onReveal: isDefault ? reveal : undefined,
        onRevealMany: isDefault ? revealMany : undefined,
        secretRevision,
        draft: draftOwner,
        layout,
        searchable: true,
        profile: isDefault ? undefined : { defaults: pluginConfig.active, overrides: profilePlugin?.overrides ?? {} },
      }
    : null;

  return (
    <div inert={stale} className={cn(layout === 'page' ? 'flex min-h-0 flex-1 flex-col gap-3.5' : 'space-y-4')}>
      {error && !failed && pluginConfig && (
        <p className="alona-plugins-error-banner shrink-0" role="alert">
          {error}
        </p>
      )}
      {!pluginConfig ? (
        error ? (
          <EmptyState
            tone="error"
            size="sm"
            title={ui.configLoadFailed}
            description={error}
            action={
              <Button size="sm" variant="primary" loading={retrying} onClick={onRetry}>
                {ui.retry}
              </Button>
            }
          />
        ) : null
      ) : pluginConfig.schema == null ? (
        <EmptyState size="sm" title={ui.noConfig} />
      ) : (
        <>
          {latest && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,var(--color-surface))] px-4 py-3 text-xs text-[var(--color-warning-ink)]">
              <span>{ui.configConflict}</span>
              <Button
                size="sm"
                variant="soft"
                disabled={applying || busy}
                onClick={() => {
                  settleFailure();
                  flushSync(() => {
                    setPluginConfig(latest);
                    setLatest(null);
                  });
                  form.current?.reset();
                }}
              >
                {ui.useLatestConfig}
              </Button>
            </div>
          )}

          {!isDefault && profilePlugin && editablePaths && profilePlugin.fields.length > editablePaths.length && (
            <p
              role="status"
              className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 px-3.5 py-2.5 text-xs text-[var(--color-ink-muted)]"
            >
              {ui.profileSecretReadonly.replace(
                '{paths}',
                profilePlugin.fields.filter(path => !editablePaths.includes(path)).join(', '),
              )}
            </p>
          )}

          {!isDefault && profilePlugin && profilePlugin.invalid.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,var(--color-surface))] px-4 py-3 text-xs text-[var(--color-warning-ink)]">
              <ul className="m-0 list-disc pl-4">
                {profilePlugin.invalid.map(entry => (
                  <li key={entry.path}>
                    <code className="font-mono">{entry.path}</code>: {entry.reason}
                  </li>
                ))}
              </ul>
              <Button
                size="sm"
                variant="soft"
                disabled={busy || applying}
                onClick={() => drafts.guard(() => void mutate(() => pruneProfilePlugin(profileID, id)))}
              >
                {ui.pruneOverrides}
              </Button>
            </div>
          )}

          {failed && (operation || error) && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--color-danger)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_8%,var(--color-surface))] px-3.5 py-2.5 text-xs text-[var(--color-danger)]"
            >
              <span className="min-w-0 whitespace-pre-wrap break-words">
                {[
                  operation && `${unresolved ? ui.configApplyUnknown : ui.configApplyFailed} ${describeOperation(operation)}`,
                  error,
                ].filter(Boolean).join('\n')}
              </span>
              {!latest && (
                <Button size="sm" variant="secondary" loading={applying} onClick={hasDraft ? drafts.save : applyPending}>
                  {unresolved ? ui.configCheckStatus : ui.retry}
                </Button>
              )}
            </div>
          )}

          {isDefault && pluginConfig.active_generation && pluginConfig.pending && !unapplied && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-accent)_35%,transparent)] bg-[var(--color-accent-soft)] px-4 py-3 text-xs text-[var(--color-accent-strong)]">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="font-semibold">{ui.pendingConfig}</strong>
                <span>{ui.configApplyPending}</span>
              </div>
              <div className="flex items-center gap-2">
                {!failed && <Button size="sm" loading={applying} disabled={busy} onClick={hasDraft ? drafts.save : applyPending}>{formDirty ? ui.save : ui.applyChanges}</Button>}
                <Button size="sm" variant="secondary" disabled={busy || applying} onClick={() => drafts.guard(() => setConfirmation('discard'))}>
                  {ui.discardPending}
                </Button>
              </div>
            </div>
          )}

          {isDefault && pluginConfig.unknown.length > 0 && (
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_10%,var(--color-surface))] px-4 py-3 text-xs text-[var(--color-danger)]">
              <div className="space-y-1">
                <strong className="inline-flex items-center gap-1.5 font-semibold">
                  <AlertTriangle size={14} aria-hidden="true" />
                  {ui.unknownKeys}
                </strong>
                <ul className="m-0 list-disc pl-4">
                  {pluginConfig.unknown.map(path => (
                    <li key={path}>
                      <code className="font-mono">{path}</code>
                    </li>
                  ))}
                </ul>
              </div>
              <Button size="sm" variant="danger" disabled={busy || applying} onClick={() => drafts.guard(() => setConfirmation('prune'))}>
                {ui.pruneConfig}
              </Button>
            </div>
          )}

          {isDefault && pluginConfig.corrections.length > 0 && (
            <div className="rounded-2xl border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,var(--color-surface))] px-4 py-3 text-xs text-[var(--color-warning-ink)]">
              <strong className="font-semibold">{ui.corrections}</strong>
              <ul className="mt-1 mb-0 list-disc pl-4">
                {pluginConfig.corrections.map((entry, index) => (
                  <li key={index}>
                    <code className="font-mono">{entry.path}</code>: {ui[entry.reason]}
                    {Object.hasOwn(entry, 'original') && (
                      <pre className="mt-1 overflow-auto rounded-lg bg-[var(--color-surface)]/80 p-2 font-mono text-xs">
                        {JSON.stringify(entry.original)}
                      </pre>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <fieldset
            disabled={busy || applying || unresolved !== null}
            className={cn('m-0 border-0 p-0', layout === 'page' && 'flex min-h-0 flex-1 flex-col')}
          >
            {formProps && (renderForm ? renderForm(formProps, pluginConfig) : <ConfigForm {...formProps} />)}
          </fieldset>
        </>
      )}

      <SharedDialog
        open={confirmation !== null}
        onOpenChange={open => {
          if (!open) setConfirmation(null);
        }}
        size="sm"
        title={confirmation === 'prune' ? ui.pruneConfig : ui.discardPending}
        description={confirmation === 'prune' ? ui.prunePluginConfirm : ui.discardPendingConfirm}
        footer={
          <>
            <Button onClick={() => setConfirmation(null)}>{ui.cancel}</Button>
            <Button
              variant="danger"
              onClick={() => {
                const action = confirmation;
                setConfirmation(null);
                if (action) {
                  void mutate(async () => {
                    if (action === 'prune') return prunePluginConfig(id);
                    const current = await getPluginConfig(id);
                    if (!equalConfigValue(current.pending, pluginConfig?.pending)) throw new Error(ui.staleGenerationConflict);
                    return discardPluginConfig(id);
                  });
                }
              }}
            >
              {ui.confirm}
            </Button>
          </>
        }
      >
        {confirmation === 'prune' && (
          <ul className="list-disc pl-5 font-mono text-xs text-[var(--color-ink-muted)]">
            {pluginConfig?.unknown.map(path => (
              <li key={path}>
                <code>{path}</code>
              </li>
            ))}
          </ul>
        )}
      </SharedDialog>

      {reauthDialog}
    </div>
  );
}

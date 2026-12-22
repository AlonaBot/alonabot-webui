import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AlertTriangle } from 'lucide-react';
import { AdminAPIError } from '../../api/client';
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
} from '../../api/config';
import type { ConfigOperation, PluginConfig } from '../../api/config';
import { getDefaultPlatform } from '../../api/core';
import { pluginExampleURL } from '../../api/packages';
import {
  getProfilePlugins,
  listProfiles,
  patchProfilePlugin,
  pruneProfilePlugin,
  type Profile,
  type ProfilePlugin,
} from '../../api/profiles';
import { ConfigForm, type ConfigFormLayout, type ConfigFormProps } from '../../components/ConfigForm';
import { useCurrentDraftScope, useDraft, type FormDraft, type FormDraftOwner } from '../../components/UnsavedChanges';
import { useUI } from '../../i18n/UI';
import { pickLocale } from '../../i18n/catalog';
import { cn } from '../../lib/cn';
import { equalConfigValue } from '../../schema/patch';
import { navigate } from '../../shell/router';
import { useUISettings } from '../../shell/settings';
import { Button } from '../../ui/Button';
import { Dialog as SharedDialog } from '../../ui/Dialog';
import { LoadingRows } from '../../ui/EmptyState';
import { Select } from '../../ui/Select';
import { toast } from '../../ui/toast';
import { invalidatedProfileModelReferences } from '../models/modelSave';
import {
  applyMergePatch,
  applyProfileOverrides,
  editableProfilePaths,
  extractProfileOverrides,
} from './pluginConfig';

class PendingConflict extends Error {
  constructor(readonly snapshot: PluginConfig) {
    super('pending configuration changed');
  }
}

export function PluginConfigPanel({
  id,
  layout = 'compact',
}: {
  id: string;
  layout?: ConfigFormLayout;
}): JSX.Element {
  const ui = useUI();
  const drafts = useCurrentDraftScope();
  const syncURL = layout === 'page';
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileID, setProfileID] = useState(() =>
    syncURL ? new URLSearchParams(window.location.search).get('profile') || 'default' : 'default',
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listProfiles()
      .then(setProfiles)
      .catch(err => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    if (!syncURL) return;
    const sync = (): void => setProfileID(new URLSearchParams(window.location.search).get('profile') || 'default');
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [syncURL]);

  const profileSelector =
    profiles.length > 0 ? (
      <div className="flex items-center gap-2.5">
        <span className="text-xs font-semibold text-[var(--color-ink-muted)]">{ui.profile}</span>
        <Select
          variant="filled"
          size="sm"
          aria-label={ui.profile}
          value={profileID}
          options={profiles.map(profile => ({ value: profile.id, label: profile.name }))}
          onValueChange={next => {
            if (syncURL) {
              const url = new URL(window.location.href);
              url.searchParams.set('profile', next);
              url.searchParams.set('tab', 'config');
              navigate(url.pathname + url.search);
            } else {
              drafts.guard(() => setProfileID(next));
            }
          }}
        />
      </div>
    ) : null;

  return (
    <div className={cn(layout === 'page' ? 'flex h-full min-h-0 flex-1 flex-col gap-3' : 'space-y-4')}>
      {error && (
        <p className="alona-plugins-error-banner shrink-0" role="alert">
          {error}
        </p>
      )}
      <ProfileConfigEditor
        id={id}
        profileID={profileID}
        layout={layout}
        toolbarLeft={profileSelector}
      />
    </div>
  );
}

/** 编辑器交给表单的属性；草稿由编辑器保存。 */
export type ConfigEditorForm = ConfigFormProps & { readonly draft: FormDraftOwner };

interface ProfileConfigEditorProps {
  id: string;
  profileID: string;
  layout?: ConfigFormLayout;
  toolbarLeft?: ReactNode;
  renderForm?: (form: ConfigEditorForm, pluginConfig: PluginConfig) => JSX.Element;
  onChanged?: () => void;
}

/** ProfileConfigEditor 编辑组件在一个 Profile 下的配置；修改留在本地草稿，由所在界面的保存栏提交。 */
export function ProfileConfigEditor(props: ProfileConfigEditorProps): JSX.Element {
  return <TargetConfigEditor key={`${props.id}:${props.profileID}`} {...props} />;
}

function TargetConfigEditor({
  id,
  profileID,
  layout = 'compact',
  toolbarLeft,
  renderForm,
  onChanged,
}: ProfileConfigEditorProps): JSX.Element {
  const ui = useUI();
  const { locale } = useUISettings();
  const [pluginConfig, setPluginConfig] = useState<PluginConfig | null>(null);
  const [latest, setLatest] = useState<PluginConfig | null>(null);
  const [prefix, setPrefix] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirmation, setConfirmation] = useState<'prune' | 'discard' | null>(null);
  const [profilePlugin, setProfilePlugin] = useState<ProfilePlugin | null>(null);
  const isDefault = profileID === 'default';
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthToken, setReauthToken] = useState('');
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [secretRevision, setSecretRevision] = useState(0);
  const pendingReveal = useRef<{ paths: string[][]; resolve: (values: string[]) => void; reject: (error: Error) => void } | null>(null);

  const load = useCallback(async (): Promise<PluginConfig> => {
    const [value, plugins] = await Promise.all([
      getPluginConfig(id),
      isDefault ? Promise.resolve([]) : getProfilePlugins(profileID),
    ]);
    // 同步重绘，表单随后重置或重试时才以新配置为基线。
    flushSync(() => {
      setProfilePlugin(plugins.find(plugin => plugin.plugin_id === id) ?? null);
      setPluginConfig(value);
      setLatest(null);
    });
    return value;
  }, [id, profileID, isDefault]);

  useEffect(() => {
    let active = true;
    Promise.all([
      getPluginConfig(id),
      getDefaultPlatform(),
      isDefault ? Promise.resolve([]) : getProfilePlugins(profileID),
    ])
      .then(([value, platform, plugins]) => {
        if (active) {
          setPluginConfig(value);
          setPrefix(platform.command_prefixes[0] ?? '/');
          setProfilePlugin(plugins.find(plugin => plugin.plugin_id === id) ?? null);
        }
      })
      .catch(err => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      pendingReveal.current?.reject(new DOMException('cancelled', 'AbortError'));
      pendingReveal.current = null;
    };
  }, [id, profileID, isDefault]);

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
  const messages = useMemo(
    () => ({ config: pluginConfig?.i18n[pickLocale(Object.keys(pluginConfig.i18n), [locale])] ?? {} }),
    [pluginConfig, locale],
  );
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
    if (!isDefault) {
      if (editablePaths) {
        await patchProfilePlugin(profileID, id, {
          overrides: extractProfileOverrides(applyMergePatch(value, patch) as Record<string, unknown>, patch, editablePaths),
        });
      }
      return undefined;
    }
    // Core 的版本检查只覆盖生效配置，先核对草稿依赖的待生效内容。
    const current = await getPluginConfig(id);
    if (!equalConfigValue(current.pending?.config, before.pending?.config)) {
      throw new PendingConflict(current);
    }
    // 上次写入后未能生效时，没有新修改就只重试应用。
    if (Object.keys(patch).length === 0) return applyPluginConfig(id, before);
    const references = await invalidatedProfileModelReferences(id, before, patch);
    if (references.length) throw new Error(ui.modelReferencesBlocked.replace('{references}', references.join(', ')));
    const saved = await patchPluginConfig(id, before.active_generation, patch, before.active_revision);
    onWritten();
    if (saved.operation) return saved.operation;
    const latest = await getPluginConfig(id);
    if (!latest.pending) return undefined;
    if (!equalConfigValue(latest.pending.config, saved.config)) {
      throw new PendingConflict(latest);
    }
    return applyPluginConfig(id, before);
  };

  const save = async (): Promise<boolean> => {
    const before = pluginConfig;
    const patch = unresolved ? {} : form.current?.patch();
    if (!before || !patch) return false;
    if (!unresolved && !unapplied && Object.keys(patch).length === 0) {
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
      else toast.success(ui.saveSuccess, result?.mode === 'restart' ? ui.configAppliedRestart : ui.configAppliedHot);
      onChanged?.();
      return true;
    } catch (err) {
      if (err instanceof PendingConflict) {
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
          setLatest(await getPluginConfig(id));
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

  useDraft(formDirty || unresolved !== null || unapplied !== null, { save, discard });

  const revealMany = (paths: string[][]): Promise<string[]> =>
    new Promise((resolve, reject) => {
      pendingReveal.current = { paths, resolve, reject };
      setReauthToken('');
      setReauthError(null);
      setReauthOpen(true);
    });

  const reveal = async (path: string[]): Promise<string> => (await revealMany([path]))[0];

  const closeReauth = (): void => {
    pendingReveal.current?.reject(new DOMException('cancelled', 'AbortError'));
    pendingReveal.current = null;
    setReauthToken('');
    setReauthError(null);
    setReauthOpen(false);
  };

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
        profileOverrideMode: !isDefault,
      }
    : null;

  return (
    <div className={cn(layout === 'page' ? 'flex h-full min-h-0 flex-1 flex-col gap-3.5' : 'space-y-4')}>
      {toolbarLeft && <div className="shrink-0 border-b border-[var(--color-line)]/80 pb-3.5">{toolbarLeft}</div>}

      {error && !failed && (
        <p className="alona-plugins-error-banner shrink-0" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <LoadingRows />
      ) : pluginConfig?.schema == null ? (
        <p className="text-sm text-[var(--color-ink-muted)]">{pluginConfig ? ui.noConfig : ''}</p>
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
                <Button size="sm" variant="secondary" loading={applying} onClick={drafts.save}>
                  {unresolved ? ui.configCheckStatus : ui.retry}
                </Button>
              )}
            </div>
          )}

          {isDefault && pluginConfig.pending && !unapplied && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-accent)_35%,transparent)] bg-[var(--color-accent-soft)] px-4 py-3 text-xs text-[var(--color-accent-strong)]">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="font-semibold">{ui.pendingConfig}</strong>
                <span>{ui.configApplyPending}</span>
              </div>
              <div className="flex items-center gap-2">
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
                      <pre className="mt-1 overflow-auto rounded-lg bg-[var(--color-surface)]/80 p-2 font-mono text-[11px]">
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

      <SharedDialog
        open={reauthOpen}
        onOpenChange={open => {
          if (!open) closeReauth();
        }}
        size="sm"
        title={ui.reauthTitle}
        description={ui.reauthPrompt}
        footer={
          <>
            <Button onClick={closeReauth} disabled={revealing}>
              {ui.cancel}
            </Button>
            <Button type="submit" form="reauth-secret-form" variant="primary" loading={revealing} disabled={!reauthToken}>
              {ui.confirm}
            </Button>
          </>
        }
      >
        <form
          id="reauth-secret-form"
          className="space-y-3"
          onSubmit={async event => {
            event.preventDefault();
            const request = pendingReveal.current;
            if (!request) return;
            setRevealing(true);
            setReauthError(null);
            try {
              const values: string[] = [];
              for (const path of request.paths) {
                if (pendingReveal.current !== request) return;
                values.push((await revealPluginSecret(id, encodeSecretPath(path), reauthToken)).value);
              }
              if (pendingReveal.current === request) {
                request.resolve(values);
                pendingReveal.current = null;
                setReauthToken('');
                setReauthOpen(false);
              }
            } catch (err) {
              if (pendingReveal.current === request) {
                setReauthError(err instanceof Error ? err.message : String(err));
              }
            } finally {
              setRevealing(false);
            }
          }}
        >
          {reauthError && (
            <p className="alona-form-error mb-0" role="alert">
              {reauthError}
            </p>
          )}
          <input
            type="password"
            aria-label={ui.tokenPlaceholder}
            placeholder={ui.tokenPlaceholder}
            autoComplete="off"
            value={reauthToken}
            onChange={event => setReauthToken(event.target.value)}
            className="h-10 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-input-bg)] px-3.5 text-sm text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-control-line))] focus:border-[var(--color-accent)]"
          />
        </form>
      </SharedDialog>
    </div>
  );
}

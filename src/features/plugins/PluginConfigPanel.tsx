import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { AlertTriangle, Check, Loader2 } from 'lucide-react';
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
import { useUI } from '../../i18n/UI';
import { pickLocale } from '../../i18n/catalog';
import { cn } from '../../lib/cn';
import { navigate } from '../../shell/router';
import { useUISettings } from '../../shell/settings';
import { Button } from '../../ui/Button';
import { Dialog as SharedDialog } from '../../ui/Dialog';
import { LoadingRows } from '../../ui/EmptyState';
import { Select } from '../../ui/Select';
import { toast } from '../../ui/toast';
import { ConfigQueue, type ConfigEdit, type ConfigValues } from './configQueue';
import { invalidatedProfileModelReferences } from '../models/modelSave';
import {
  applyMergePatch,
  applyProfileOverrides,
  editableProfilePaths,
  extractProfileOverrides,
} from './pluginConfig';

export function PluginConfigPanel({
  id,
  layout = 'compact',
}: {
  id: string;
  layout?: ConfigFormLayout;
}): JSX.Element {
  const ui = useUI();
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
              setProfileID(next);
            }
          }}
        />
      </div>
    ) : null;

  return (
    <div className={cn(layout === 'page' ? 'flex h-full min-h-0 flex-1 flex-col gap-3' : 'space-y-4')}>
      {error && (
        <p className="plugins-error-banner shrink-0" role="alert">
          {error}
        </p>
      )}
      <ProfileConfigEditor
        key={`${id}:${profileID}`}
        id={id}
        profileID={profileID}
        layout={layout}
        toolbarLeft={profileSelector}
      />
    </div>
  );
}

export function ProfileConfigEditor({
  id,
  profileID,
  layout = 'compact',
  toolbarLeft,
  renderForm,
  onChanged,
}: {
  id: string;
  profileID: string;
  layout?: ConfigFormLayout;
  toolbarLeft?: ReactNode;
  renderForm?: (form: ConfigFormProps & { autoApply: ConfigQueue }, pluginConfig: PluginConfig) => JSX.Element;
  onChanged?: () => void;
}): JSX.Element {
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

  const load = useCallback(async () => {
    const [value, plugins] = await Promise.all([
      getPluginConfig(id),
      isDefault ? Promise.resolve([]) : getProfilePlugins(profileID),
    ]);
    setProfilePlugin(plugins.find(plugin => plugin.plugin_id === id) ?? null);
    setPluginConfig(value);
    setLatest(null);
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
      queue.clear();
      await action();
      setVersion(v => v + 1);
      setFailed(false);
      setApplied(false);
      setOperation(null);
      await load();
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

  const [operation, setOperation] = useState<ConfigOperation | null>(null);

  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const current = useRef<PluginConfig | null>(null);
  const baseline = useRef<ConfigValues>({});
  const unresolved = useRef<ConfigOperation | null>(null);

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

  useEffect(() => {
    current.current = pluginConfig;
    baseline.current = value;
  }, [pluginConfig, value]);

  const commit = async (edit: ConfigEdit): Promise<boolean> => {
    const before = current.current;
    if (!before) return false;
    const patch = unresolved.current ? null : edit.patch(baseline.current);
    if (patch && !Object.keys(patch).length) {
      setFailed(false);
      setError(null);
      return true;
    }
    setApplying(true);
    setFailed(false);
    setApplied(false);
    setError(null);
    setOperation(null);
    try {
      let result: ConfigOperation | undefined;
      if (!patch && unresolved.current) {
        result = await getConfigOperation(id, unresolved.current.operation_id);
        unresolved.current = null;
        if (result.state !== 'applied' || result.error_message) throw new ConfigApplyError(result);
      } else if (patch && isDefault) {
        const references = await invalidatedProfileModelReferences(id, before, patch);
        if (references.length) throw new Error(ui.modelReferencesBlocked.replace('{references}', references.join(', ')));
        const saved = await patchPluginConfig(id, before.active_generation, patch, before.active_revision);
        result = saved.operation;
        if (!result) {
          const written = await getPluginConfig(id);
          if (written.pending) result = await applyPluginConfig(id, before);
        }
        if (result && (result.state !== 'applied' || result.error_message)) throw new ConfigApplyError(result);
      } else if (patch && editablePaths) {
        await patchProfilePlugin(profileID, id, {
          overrides: extractProfileOverrides(applyMergePatch(baseline.current, patch) as ConfigValues, patch, editablePaths),
        });
      }
      const next = await getPluginConfig(id);
      const plugin = isDefault ? null : (await getProfilePlugins(profileID)).find(entry => entry.plugin_id === id) ?? null;
      current.current = next;
      baseline.current = isDefault ? next.active : applyProfileOverrides(next.active, plugin?.overrides ?? {}, plugin?.invalid.map(entry => entry.path) ?? []);
      edit.accept(baseline.current);
      setPluginConfig(next);
      setProfilePlugin(plugin);
      setOperation(result ?? null);
      setApplied(true);
      onChanged?.();
      return true;
    } catch (err) {
      setFailed(true);
      if (err instanceof ConfigApplyError) {
        setOperation(err.operation);
        if (err.operation.state !== 'failed' && err.operation.state !== 'applied') {
          unresolved.current = err.operation;
          queue.checkFirst(edit);
        }
      } else {
        setOperation(unresolved.current);
        setError(ui.configApplyFailed + ' ' + (err instanceof Error ? err.message : String(err)));
      }
      if (err instanceof AdminAPIError && err.status === 409 && err.code === 'FAILED_PRECONDITION') {
        setSecretRevision(previous => previous + 1);
        try {
          setLatest(await getPluginConfig(id));
        } catch (refreshError) {
          setError(err.message + '\n' + String(refreshError));
        }
      }
      return false;
    } finally {
      setApplying(false);
    }
  };
  const writer = useRef(commit);
  useEffect(() => { writer.current = commit; });
  const [queue] = useState(() => new ConfigQueue(edit => writer.current(edit)));
  useEffect(() => () => queue.clear(), [queue]);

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

  const form: (ConfigFormProps & { autoApply: ConfigQueue }) | null = pluginConfig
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
        autoApply: queue,
        layout,
        searchable: true,
        profileOverrideMode: !isDefault,
        onSubmit: () => queue.flush(),
      }
    : null;

  const inlineStatus = (applying || applied) && !failed ? (
    <span
      role="status"
      className={
        applying
          ? 'inline-flex items-center gap-1.5 rounded-full bg-[var(--color-surface-2)] px-2.5 py-1 text-xs font-medium text-[var(--color-ink-muted)]'
          : 'inline-flex items-center gap-1.5 rounded-full bg-[var(--color-success-soft)] px-2.5 py-1 text-xs font-medium text-[var(--color-success)]'
      }
    >
      {applying ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
      <span>{applying ? ui.configApplying : operation?.mode === 'restart' ? ui.configAppliedRestart : ui.configAppliedHot}</span>
    </span>
  ) : null;

  return (
    <div className={cn(layout === 'page' ? 'flex h-full min-h-0 flex-1 flex-col gap-3.5' : 'space-y-4')}>
      {(toolbarLeft || inlineStatus) && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line)]/80 pb-3.5">
          <div>{toolbarLeft}</div>
          <div className="flex items-center gap-2">{inlineStatus}</div>
        </div>
      )}

      {error && (
        <p className="plugins-error-banner shrink-0" role="alert">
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
                onClick={() => {
                  queue.clear();
                  setVersion(v => v + 1);
                  setFailed(false);
                  setError(null);
                  setPluginConfig(latest);
                  setLatest(null);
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
                onClick={() => void mutate(() => pruneProfilePlugin(profileID, id))}
              >
                {ui.pruneOverrides}
              </Button>
            </div>
          )}

          {failed && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--color-danger)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_8%,var(--color-surface))] px-3.5 py-2.5 text-xs text-[var(--color-danger)]"
            >
              <span>
                {operation
                  ? `${operation.state === 'unknown' ? ui.configApplyUnknown : operation.state === 'applied' ? ui.configAppliedWithError : ui.configApplyFailed} (${operation.operation_id}): ${operation.error_message ?? operation.state}`
                  : ui.configApplyFailed}
              </span>
              {!latest && (
                <Button size="sm" variant="secondary" onClick={() => queue.retry()}>
                  {operation && operation.state !== 'failed' && operation.state !== 'applied' ? ui.configCheckStatus : ui.retry}
                </Button>
              )}
            </div>
          )}

          {isDefault && pluginConfig.pending && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-accent)_35%,transparent)] bg-[var(--color-accent-soft)] px-4 py-3 text-xs text-[var(--color-accent-strong)]">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="font-semibold">{ui.pendingConfig}</strong>
                <span>{ui.configApplyPending}</span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" disabled={busy || applying} onClick={() => setConfirmation('discard')}>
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
              <Button size="sm" variant="danger" disabled={busy || applying} onClick={() => setConfirmation('prune')}>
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
            key={version}
            disabled={busy}
            className={cn('m-0 border-0 p-0', layout === 'page' && 'flex min-h-0 flex-1 flex-col')}
          >
            {form && (renderForm ? renderForm(form, pluginConfig) : <ConfigForm {...form} />)}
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
                  void mutate(() => (action === 'prune' ? prunePluginConfig(id) : discardPluginConfig(id)));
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
            <p className="form-error mb-0" role="alert">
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
            className="h-10 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-input-bg)] px-3.5 text-sm text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-line))] focus:border-[var(--color-accent)]"
          />
        </form>
      </SharedDialog>
    </div>
  );
}

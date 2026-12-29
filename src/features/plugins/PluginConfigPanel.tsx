import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Copy, Edit2, MoreHorizontal, Trash2, Users } from 'lucide-react';
import { AdminAPIError } from '@/api/client';
import {
  applyPluginConfig,
  getConfigOperation,
  ConfigApplyError,
  discardPluginConfig,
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
  createPluginPreset,
  deletePluginPreset,
  listPluginPresets,
  prunePluginPreset,
  updatePluginPreset,
  type PluginPreset,
} from '@/api/presets';
import { getProfilePlugins, listProfiles, type Profile } from '@/api/profiles';
import { ConfigForm, type ConfigFormLayout, type ConfigFormProps } from '@/components/ConfigForm';
import { useCurrentDraftScope, useDraft, type FormDraft, type FormDraftOwner } from '@/components/UnsavedChanges';
import { useUI } from '@i18n/UI';
import { usePluginConfig, usePluginTranslation } from '@/queries/resources';
import { cn } from '@/lib/cn';
import { equalConfigValue } from '@/schema/patch';
import { navigate, useQueryParam } from '@/shell/router';
import { useUISettings } from '@/shell/settings';
import { Button } from '@/ui/Button';
import { ConfirmDialog, Dialog as SharedDialog } from '@/ui/Dialog';
import { EmptyState, LoadingRows } from '@/ui/EmptyState';
import { Input } from '@/ui/Input';
import { Menu, MenuItem, MenuSeparator } from '@/ui/Menu';
import { Select } from '@/ui/Select';
import { errorMessage, toast } from '@/ui/toast';
import { invalidatedProfileModelReferences } from '@/features/models/modelSave';
import { profileColorToken } from '@/features/profiles/profileColors';
import { profileLabel } from '@/features/profiles/profileLabel';
import {
  applyMergePatch,
  applyProfileOverrides,
  editableProfilePaths,
  extractProfileOverrides,
  hasProfileFields,
  profileFieldPaths,
} from './pluginConfig';

class PendingConflict extends Error {
  constructor(readonly snapshot: PluginConfig) {
    super('pending configuration changed');
  }
}

const createPresetSentinel = '__create_preset__';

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
  const client = useQueryClient();
  const drafts = useCurrentDraftScope();
  const syncURL = layout === 'page';
  const presetsQuery = useQuery({
    queryKey: ['plugin-presets', id],
    queryFn: () => listPluginPresets(id),
    refetchOnMount: 'always',
    throwOnError: false,
  });
  const profilesQuery = useQuery({
    queryKey: ['profiles'],
    queryFn: listProfiles,
  });
  const config = usePluginConfig(id, !configObserved);
  const [localPresetID, setPresetID] = useState('default');
  const urlPreset = useQueryParam('preset');
  const urlProfile = useQueryParam('profile');
  const legacyProfile = syncURL && !urlPreset ? urlProfile ?? '' : '';
  const bindings = useQuery({
    queryKey: ['profile-plugins', legacyProfile],
    queryFn: () => getProfilePlugins(legacyProfile),
    enabled: Boolean(legacyProfile),
    staleTime: 0,
  });
  const binding = bindings.data?.find(plugin => plugin.plugin_id === id);
  const presetID = syncURL ? urlPreset || binding?.preset_id || 'default' : localPresetID;

  const [dialogMode, setDialogMode] = useState<'create' | 'copy' | 'rename' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [dialogName, setDialogName] = useState('');
  const [dialogCopyFrom, setDialogCopyFrom] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectPreset = useCallback((next: string): void => {
    const normalized = next || 'default';
    if (syncURL) {
      const url = new URL(window.location.href);
      url.searchParams.delete('profile');
      if (normalized === 'default') {
        url.searchParams.delete('preset');
      } else {
        url.searchParams.set('preset', normalized);
      }
      url.searchParams.set('tab', 'config');
      navigate(url.pathname + url.search);
    } else {
      drafts.guard(() => setPresetID(normalized));
    }
  }, [syncURL, drafts]);

  const presets = useMemo(() => presetsQuery.data ?? [], [presetsQuery.data]);
  const currentPreset = useMemo(
    () => (presetID === 'default' ? null : presets.find(item => item.id === presetID) ?? null),
    [presets, presetID],
  );

  // 旧缓存可能还没有链接中的新方案，只有本次查询成功后才能判定方案已删除。
  const confirmedMissing = !legacyProfile && presetID !== 'default' && !currentPreset &&
    presetsQuery.isFetchedAfterMount && presetsQuery.isSuccess && !presetsQuery.isFetching;
  useEffect(() => {
    if (confirmedMissing) selectPreset('default');
  }, [confirmedMissing, selectPreset]);

  const configLoaded = config.data !== undefined;
  const hasConfigSchema = config.data?.schema != null;
  const supportsProfiles = useMemo(() => hasProfileFields(config.data?.schema), [config.data?.schema]);

  const refreshPresets = useCallback(async (): Promise<void> => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['plugin-presets', id] }),
      client.invalidateQueries({ queryKey: ['all-presets'] }),
      client.invalidateQueries({ queryKey: ['profile-plugins'] }),
    ]);
  }, [client, id]);

  const openCreateDialog = (): void => {
    drafts.guard(() => {
      setDialogName('');
      setDialogCopyFrom('');
      setDialogError(null);
      setDialogMode('create');
    });
  };

  const openCopyDialog = (): void => {
    if (!currentPreset) return;
    drafts.guard(() => {
      setDialogName(ui.presetCopyName.replace('{name}', currentPreset.name));
      setDialogCopyFrom(currentPreset.id);
      setDialogError(null);
      setDialogMode('copy');
    });
  };

  const openRenameDialog = (): void => {
    if (!currentPreset) return;
    setDialogName(currentPreset.name);
    setDialogCopyFrom('');
    setDialogError(null);
    setDialogMode('rename');
  };

  const handleDialogSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const trimmed = dialogName.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setDialogError(null);
    try {
      if (dialogMode === 'rename' && currentPreset) {
        await updatePluginPreset(id, currentPreset.id, { name: trimmed });
        await refreshPresets();
        toast.success(ui.presetRenamed);
        setDialogMode(null);
      } else {
        const created = await createPluginPreset(id, {
          name: trimmed,
          copy_from: dialogCopyFrom || undefined,
        });
        await refreshPresets();
        toast.success(ui.presetCreated.replace('{name}', created.name));
        setDialogMode(null);
        selectPreset(created.id);
      }
    } catch (err: unknown) {
      setDialogError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePreset = async (): Promise<void> => {
    if (!currentPreset) return;
    const deletedName = currentPreset.name;
    await deletePluginPreset(id, currentPreset.id);
    await refreshPresets();
    toast.success(ui.presetDeleted.replace('{name}', deletedName));
    setDeleteOpen(false);
    selectPreset('default');
  };

  const selectorOptions = useMemo(() => {
    const base = [{ value: 'default', label: ui.defaultPreset }];
    for (const item of presets) {
      base.push({ value: item.id, label: item.name });
    }
    if (presetID !== 'default' && !presets.some(item => item.id === presetID)) {
      base.push({ value: presetID, label: presetID });
    }
    if (supportsProfiles) {
      base.push({ value: createPresetSentinel, label: ui.pluginPresetCreateOption });
    }
    return base;
  }, [presets, presetID, supportsProfiles, ui.defaultPreset, ui.pluginPresetCreateOption]);

  const profilesByID = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const item of profilesQuery.data ?? []) map.set(item.id, item);
    return map;
  }, [profilesQuery.data]);

  const currentPresetProfiles = useMemo(
    () =>
      (currentPreset?.profile_ids ?? []).map(profID => {
        const found = profilesByID.get(profID);
        return found ?? { id: profID, name: profID, color: 'gray' };
      }),
    [currentPreset, profilesByID],
  );

  const affectedProfileNames = currentPresetProfiles
    .map(p => profileLabel(p, ui.defaultProfile))
    .join('、');

  const presetToolbar = (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium text-[var(--color-ink)]">{ui.configPreset}</span>
        <Select
          variant="filled"
          className="min-w-[168px]"
          aria-label={ui.configPreset}
          disabled={configLoaded && hasConfigSchema && !supportsProfiles && presetID === 'default'}
          value={presetID}
          options={selectorOptions}
          onValueChange={next => {
            if (next === createPresetSentinel) {
              openCreateDialog();
              return;
            }
            selectPreset(next);
          }}
        />
        {currentPreset && (
          currentPresetProfiles.length > 0 ? (
            <Menu
              align="start"
              trigger={
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--color-accent)_32%,var(--color-line))] bg-[var(--color-accent-soft)]/70 px-3 py-1 text-xs font-medium text-[var(--color-accent-strong)] transition-colors hover:brightness-95 cursor-pointer"
                >
                  <Users size={13} aria-hidden="true" />
                  <span>{ui.presetUsedByCount.replace('{count}', String(currentPresetProfiles.length))}</span>
                </button>
              }
            >
              {currentPresetProfiles.map(prof => {
                const token = profileColorToken(prof.color);
                return (
                  <MenuItem
                    key={prof.id}
                    icon={
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: token.dot }}
                        aria-hidden="true"
                      />
                    }
                    onSelect={() => navigate(prof.id === 'default' ? '/profiles' : `/profiles?profile=${encodeURIComponent(prof.id)}`)}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate">{profileLabel(prof, ui.defaultProfile)}</span>
                    </span>
                  </MenuItem>
                );
              })}
            </Menu>
          ) : (
            <span className="rounded-full bg-[var(--color-surface-2)] px-3 py-1 text-xs text-[var(--color-ink-muted)]">
              {ui.presetUnused}
            </span>
          )
        )}
      </div>

      <div className="flex items-center gap-2">
        {presetID !== 'default' && (
          <Button size="sm" variant="soft" onClick={() => selectPreset('default')}>
            {ui.switchToDefaultPreset}
          </Button>
        )}
        {currentPreset && (
          <Menu
            align="end"
            trigger={
              <Button size="sm" variant="secondary" iconOnly aria-label={ui.actions}>
                <MoreHorizontal size={16} />
              </Button>
            }
          >
            <MenuItem icon={<Edit2 size={14} />} onSelect={openRenameDialog}>
              {ui.renamePreset}
            </MenuItem>
            <MenuItem icon={<Copy size={14} />} onSelect={openCopyDialog}>
              {ui.copyPreset}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              icon={<Trash2 size={14} />}
              tone="danger"
              onSelect={() => drafts.guard(() => setDeleteOpen(true))}
            >
              {ui.deletePreset}
            </MenuItem>
          </Menu>
        )}
      </div>
    </div>
  );

  if (legacyProfile) {
    const error = bindings.error ?? presetsQuery.error;
    if (!error && (!bindings.isFetchedAfterMount || !presetsQuery.isFetchedAfterMount)) return <LoadingRows />;
    if (error || !binding || (binding.preset_id && !currentPreset)) {
      return <EmptyState tone="error" title={ui.configLoadFailed} description={error?.message ?? ui.presetBindingMissing}
        action={<Button onClick={() => { void bindings.refetch(); void presetsQuery.refetch(); }}>{ui.retry}</Button>} />;
    }
  } else if (presetID !== 'default') {
    if (presetsQuery.error && (!currentPreset || !drafts.dirty)) {
      return <EmptyState tone="error" title={ui.configLoadFailed} description={presetsQuery.error.message}
        action={<Button loading={presetsQuery.isFetching} onClick={() => void presetsQuery.refetch()}>{ui.retry}</Button>} />;
    }
    if (!presetsQuery.isFetchedAfterMount || !currentPreset) return <LoadingRows />;
  }

  return (
    <div className={cn(layout === 'page' ? 'flex h-full min-h-0 flex-1 flex-col gap-3' : 'space-y-4')}>
      {presetsQuery.error && (
        <p className="alona-plugins-error-banner shrink-0" role="alert">
          {presetsQuery.error.message}
          <Button size="sm" loading={presetsQuery.isFetching} onClick={() => void presetsQuery.refetch()}>{ui.retry}</Button>
        </p>
      )}
      <ProfileConfigEditor
        id={id}
        presetID={presetID}
        preset={presetID === 'default' ? null : currentPreset ?? undefined}
        configObserved={configObserved}
        layout={layout}
        toolbarLeft={presetToolbar}
        renderForm={renderForm}
        onChanged={() => void refreshPresets()}
      />

      <SharedDialog
        open={dialogMode !== null}
        onOpenChange={open => {
          if (!open) setDialogMode(null);
        }}
        size="sm"
        title={
          dialogMode === 'rename'
            ? ui.renamePreset
            : dialogMode === 'copy'
              ? ui.copyPresetTitle
              : ui.createPresetTitle
        }
        footer={
          <>
            <Button variant="secondary" disabled={submitting} onClick={() => setDialogMode(null)}>
              {ui.cancel}
            </Button>
            <Button type="submit" form="alona-preset-form" loading={submitting} disabled={!dialogName.trim()}>
              {ui.confirm}
            </Button>
          </>
        }
      >
        <form id="alona-preset-form" className="space-y-4 py-1" onSubmit={e => void handleDialogSubmit(e)}>
          {dialogError && (
            <p role="alert" className="alona-plugins-error-banner">
              {dialogError}
            </p>
          )}
          <div className="space-y-1.5">
            <label htmlFor="alona-preset-name" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              {ui.presetName}
            </label>
            <Input
              id="alona-preset-name"
              autoFocus
              required
              placeholder={ui.presetNamePlaceholder}
              value={dialogName}
              onChange={event => setDialogName(event.currentTarget.value)}
            />
          </div>
          {dialogMode === 'create' && presets.length > 0 && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                {ui.presetCopyFrom}
              </label>
              <Select
                variant="filled"
                className="w-full"
                aria-label={ui.presetCopyFrom}
                value={dialogCopyFrom}
                options={[
                  { value: '', label: ui.presetCopyFromDefault },
                  ...presets.map(item => ({ value: item.id, label: item.name })),
                ]}
                onValueChange={setDialogCopyFrom}
              />
            </div>
          )}
        </form>
      </SharedDialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={ui.deletePreset}
        description={
          currentPreset
            ? currentPresetProfiles.length > 0
              ? ui.deletePresetSharedConfirm
                  .replace('{name}', currentPreset.name)
                  .replace('{count}', String(currentPresetProfiles.length))
                  .replace('{profiles}', affectedProfileNames)
              : ui.deletePresetConfirm.replace('{name}', currentPreset.name)
            : ''
        }
        tone="danger"
        confirmLabel={ui.deletePreset}
        onConfirm={handleDeletePreset}
      />
    </div>
  );
}

/** 编辑器交给表单的属性；草稿由编辑器保存。 */
export type ConfigEditorForm = ConfigFormProps & { readonly draft: FormDraftOwner };

interface ProfileConfigEditorProps {
  id: string;
  presetID?: string;
  /** @deprecated 请改用 presetID；保留兼容旧调用。 */
  profileID?: string;
  configObserved?: boolean;
  preset?: PluginPreset | null;
  layout?: ConfigFormLayout;
  toolbarLeft?: ReactNode;
  renderForm?: (form: ConfigEditorForm, pluginConfig: PluginConfig) => JSX.Element;
  onChanged?: () => void;
}

/** ProfileConfigEditor 编辑组件在指定配置方案（默认或命名 Preset）下的配置；修改留在本地草稿，由所在界面的保存栏提交。 */
export function ProfileConfigEditor({
  id,
  presetID: rawPresetID,
  profileID: legacyProfileID,
  layout = 'compact',
  toolbarLeft,
  configObserved,
  preset: providedPreset,
  ...props
}: ProfileConfigEditorProps): JSX.Element {
  const presetID = rawPresetID || legacyProfileID || 'default';
  const { locale } = useUISettings();
  const config = usePluginConfig(id, !configObserved);
  const translation = usePluginTranslation(id, locale);
  const platform = useQuery({ queryKey: ['default-platform'], queryFn: getDefaultPlatform, throwOnError: false });
  const readPreset = presetID !== 'default' && providedPreset === undefined;
  const presetsQuery = useQuery({
    queryKey: ['plugin-presets', id],
    queryFn: () => listPluginPresets(id),
    enabled: readPreset,
    staleTime: 0,
    throwOnError: false,
  });
  const [loaded, setLoaded] = useState<LoadedTarget | null>(null);
  const queries = [config, translation, platform];
  const reads = readPreset ? [...queries, presetsQuery] : queries;
  const error = reads.flatMap(read => read.error ? [read.error.message] : []).join('\n');
  const sameTarget = loaded?.id === id && loaded.presetID === presetID;
  const ready = reads.every(read => read.data) && (sameTarget || !config.isFetching);
  const selected = readPreset
    ? presetsQuery.data?.find(item => item.id === presetID) ?? null
    : providedPreset ?? null;
  useLayoutEffect(() => {
    if (!ready && !error) return;
    setLoaded({
      id,
      presetID,
      config: ready ? config.data ?? null : null,
      messages: { config: translation.data?.config },
      prefix: platform.data?.command_prefixes[0] ?? '/',
      preset: selected,
      error: error || null,
    });
  }, [id, presetID, ready, error, config.data, translation.data, platform.data, selected]);

  return (
    <div className={cn(layout === 'page' ? 'flex h-full min-h-0 flex-1 flex-col gap-3.5' : 'space-y-4')}>
      {toolbarLeft && <div className="shrink-0 border-b border-[var(--color-line)]/80 pb-3.5">{toolbarLeft}</div>}
      {sameTarget ? (
        <TargetConfigEditor
          key={`${loaded.id}:${loaded.presetID}`}
          {...props}
          layout={layout}
          initial={loaded}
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

/** 切换编辑目标时卸载旧表单，避免显示上一个目标的密钥。 */
interface LoadedTarget {
  readonly id: string;
  readonly presetID: string;
  readonly config: PluginConfig | null;
  readonly messages: Record<string, unknown>;
  readonly prefix: string;
  readonly preset: PluginPreset | null;
  readonly error: string | null;
}

function TargetConfigEditor({
  initial,
  retrying,
  onRetry,
  layout,
  renderForm,
  onChanged,
}: Pick<ProfileConfigEditorProps, 'layout' | 'renderForm' | 'onChanged'> & {
  readonly initial: LoadedTarget;
  /** 正在读取另一个目标，这份表单即将被替换，不再接受操作。 */
  readonly retrying: boolean;
  readonly onRetry: () => void;
}): JSX.Element {
  const { id, presetID, prefix, messages } = initial;
  const client = useQueryClient();
  const ui = useUI();
  const { locale } = useUISettings();
  const [pluginConfig, setPluginConfig] = useState(initial.config);
  const [latest, setLatest] = useState<PluginConfig | 'unavailable' | null>(null);
  const [error, setError] = useState(initial.error);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<'prune' | 'discard' | null>(null);
  const [preset, setPreset] = useState(initial.preset);
  const isDefault = presetID === 'default';
  const [secretRevision, setSecretRevision] = useState(0);
  const readSecret = useCallback((signal: AbortSignal, path: string[]) => revealPluginSecret(id, path, signal), [id]);

  const load = useCallback(async (): Promise<PluginConfig> => {
    const queryKey = ['plugin-config', id];
    await client.cancelQueries({ queryKey });
    if (isDefault) void client.invalidateQueries({ queryKey: ['model-capabilities', id] });
    const [value, presets] = await Promise.all([
      client.fetchQuery({ queryKey, queryFn: () => getPluginConfig(id), staleTime: 0 }),
      isDefault ? Promise.resolve([]) : client.fetchQuery({ queryKey: ['plugin-presets', id], queryFn: () => listPluginPresets(id), staleTime: 0 }),
    ]);
    void client.invalidateQueries({ queryKey: ['profile-plugins'] });
    // 同步重绘，表单随后重置或重试时才以新配置为基线。
    flushSync(() => {
      setPreset(presets.find(item => item.id === presetID) ?? null);
      setPluginConfig(value);
      setLatest(null);
    });
    return value;
  }, [client, id, presetID, isDefault]);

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
    setPreset(initial.preset);
    setError(initial.error);
  }
  const previousBase = useRef(baseline);
  useLayoutEffect(() => {
    if (previousBase.current.config !== baseline.config || previousBase.current.preset !== baseline.preset) {
      form.current?.reset();
    }
    previousBase.current = baseline;
  }, [baseline]);

  const markedProfilePaths = useMemo(
    () => profileFieldPaths(pluginConfig?.schema),
    [pluginConfig?.schema],
  );
  const value = useMemo(
    () =>
      pluginConfig
        ? isDefault
          // 新修订可能只换了密钥，查询缓存仍会复用相同的掩码。按配置快照划分读取范围。
          ? { ...(pluginConfig.pending?.config ?? pluginConfig.active) }
          : applyProfileOverrides(
              pluginConfig.active,
              preset?.overrides ?? {},
              preset?.invalid.map(entry => entry.path) ?? [],
            )
        : {},
    [pluginConfig, isDefault, preset],
  );
  const editablePaths = useMemo(
    () => (isDefault ? undefined : editableProfilePaths(pluginConfig?.schema, markedProfilePaths)),
    [pluginConfig?.schema, markedProfilePaths, isDefault],
  );

  const describeOperation = (result: ConfigOperation): string =>
    `(${result.operation_id}): ${result.error_message ?? result.state}`;

  /** 把一份补丁写入并生效；返回应用结果，配置方案覆盖没有应用操作。 */
  const submit = async (before: PluginConfig, patch: Record<string, unknown>, onWritten: () => void): Promise<ConfigOperation | undefined> => {
    const current = await getPluginConfig(id);
    if (current.active_generation !== before.active_generation || current.active_revision !== before.active_revision ||
        (isDefault && !equalConfigValue(current.pending?.config, before.pending?.config))) {
      throw new PendingConflict(current);
    }
    if (!isDefault) {
      if (editablePaths) {
        await updatePluginPreset(id, presetID, {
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
          setLatest('unavailable');
          setSecretRevision(previous => previous + 1);
          const snapshot = await getPluginConfig(id);
          client.setQueryData(['plugin-config', id], snapshot);
          setLatest(snapshot);
        } else if (written || result?.state === 'failed') {
          // 修改已留在待生效配置里：以它为新基线，改回原值时才能覆盖掉失败的内容。
          const next = await load();
          // 已写入的草稿以 Pending 为准，连同各行掩码一起换到回读后的快照。
          if (next.pending) form.current?.reset();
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
        readSecret: isDefault && !latest ? readSecret : undefined,
        secretRevision,
        draft: draftOwner,
        layout,
        searchable: true,
        profile: isDefault ? undefined : { defaults: pluginConfig.active, overrides: preset?.overrides ?? {} },
      }
    : null;

  return (
    <div className={cn(layout === 'page' ? 'flex min-h-0 flex-1 flex-col gap-3.5' : 'space-y-4')}>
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
                  if (latest === 'unavailable') {
                    setBusy(true);
                    void load().then(() => {
                      settleFailure();
                      form.current?.reset();
                    }).catch(error => toast.error(error)).finally(() => setBusy(false));
                    return;
                  }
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

          {!isDefault && editablePaths && markedProfilePaths.length > editablePaths.length && (
            <p
              role="status"
              className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 px-3.5 py-2.5 text-xs text-[var(--color-ink-muted)]"
            >
              {ui.profileSecretReadonly.replace(
                '{paths}',
                markedProfilePaths.filter(path => !editablePaths.includes(path)).join(', '),
              )}
            </p>
          )}

          {!isDefault && preset && preset.invalid.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,var(--color-surface))] px-4 py-3 text-xs text-[var(--color-warning-ink)]">
              <ul className="m-0 list-disc pl-4">
                {preset.invalid.map(entry => (
                  <li key={entry.path}>
                    <code className="font-mono">{entry.path}</code>: {entry.reason}
                  </li>
                ))}
              </ul>
              <Button
                size="sm"
                variant="soft"
                disabled={busy || applying}
                onClick={() => drafts.guard(() => void mutate(() => prunePluginPreset(id, presetID)))}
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

    </div>
  );
}

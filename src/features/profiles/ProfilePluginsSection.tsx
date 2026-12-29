import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Package as PackageIcon, Search } from 'lucide-react';
import { resourceTranslation, useResources } from '@/queries/resources';
import { packageIconURL, type Package } from '@/api/packages';
import { createPluginPreset, listAllPresets, prunePluginPreset, type PluginPreset } from '@/api/presets';
import { patchProfilePlugin, pruneProfilePlugin, type ProfilePlugin } from '@/api/profiles';
import { useUI } from '@i18n/UI';
import { fieldText } from '@i18n/catalog';
import { cn } from '@/lib/cn';
import { fieldsFromSchema, type Field } from '@/schema/model';
import { navigate } from '@/shell/router';
import { useUISettings } from '@/shell/settings';
import { Button } from '@/ui/Button';
import { Dialog as SharedDialog } from '@/ui/Dialog';
import { Input } from '@/ui/Input';
import { Select } from '@/ui/Select';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { Switch } from '@/ui/Switch';
import { errorMessage, toast } from '@/ui/toast';
import { fieldDottedPath, profileFieldPaths } from '@/features/plugins/pluginConfig';
import { EmptyState, Skeleton } from '@/ui/EmptyState';

const createPresetSentinel = '__create_preset__';

export function ProfilePluginsSection({
  profileID,
  profileName,
  packages,
  plugins,
  onChanged,
}: {
  profileID: string;
  profileName: string;
  packages: Package[];
  plugins: ProfilePlugin[];
  onChanged: () => void;
}): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const { locale } = useUISettings();
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const [newPresetName, setNewPresetName] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const allPresetsQuery = useQuery({
    queryKey: ['all-presets'],
    queryFn: listAllPresets,
    staleTime: 0,
  });
  const presetsByPlugin = useMemo(() => {
    const map = new Map<string, PluginPreset[]>();
    for (const preset of allPresetsQuery.data ?? []) {
      const list = map.get(preset.plugin_id) ?? [];
      list.push(preset);
      map.set(preset.plugin_id, list);
    }
    return map;
  }, [allPresetsQuery.data]);

  const resources = useResources(true);
  const pluginIDsKey = plugins.map(plugin => plugin.plugin_id).join('\n');
  useEffect(() => {
    if (resources.error) toast.error(resources.error);
    const errors = pluginIDsKey.split('\n').flatMap(id => {
      const error = resources.data?.plugins[id]?.error;
      return error ? [`${id}: ${error}`] : [];
    });
    if (errors.length) toast.error(errors.join('\n'));
  }, [resources.data, resources.error, pluginIDsKey]);

  async function mutate(action: () => Promise<unknown>, pluginID?: string): Promise<void> {
    setBusy(true);
    try {
      await action();
      await client.invalidateQueries({ queryKey: ['all-presets'] });
      if (pluginID) {
        await client.invalidateQueries({ queryKey: ['plugin-presets', pluginID] });
      }
    } catch (error) {
      toast.error(error);
    } finally {
      await onChanged();
      setBusy(false);
    }
  }

  function fieldLabel(pluginID: string, path: string): string {
    const resource = resources.data?.plugins[pluginID];
    if (!resource?.config_schema || resource.error) return path;
    const messages = resourceTranslation(resource, locale);
    function find(fields: Field[]): Field | undefined {
      for (const field of fields) {
        if (fieldDottedPath(field.schemaPath) === path) return field;
        const child = field.children && find(field.children);
        if (child) return child;
      }
      return undefined;
    }
    const field = find(fieldsFromSchema(resource.config_schema));
    return field ? fieldText({ config: messages.config }, field).description : path;
  }

  const handleCreateAndBind = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!creatingFor) return;
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setDialogError(null);
    try {
      const created = await createPluginPreset(creatingFor, { name: trimmed });
      await patchProfilePlugin(profileID, creatingFor, { preset_id: created.id });
      await Promise.all([
        client.invalidateQueries({ queryKey: ['all-presets'] }),
        client.invalidateQueries({ queryKey: ['plugin-presets', creatingFor] }),
      ]);
      await onChanged();
      toast.success(ui.presetCreated.replace('{name}', created.name));
      setCreatingFor(null);
    } catch (err: unknown) {
      setDialogError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const shown = plugins.filter(plugin =>
    `${plugin.plugin_id} ${packages.find(pkg => pkg.ID === plugin.plugin_id)?.Name ?? ''}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  // 批量操作只作用于当前筛选出、且全局已启用的插件。
  const switchable = shown.filter(plugin => packages.find(pkg => pkg.ID === plugin.plugin_id)?.Enabled);
  const setAll = (want: (plugin: ProfilePlugin) => boolean): void =>
    void mutate(async () => {
      for (const plugin of switchable) {
        if (plugin.enabled !== want(plugin)) {
          await patchProfilePlugin(profileID, plugin.plugin_id, { enabled: want(plugin) });
        }
      }
    });

  // 组件资源与方案列表读完再显示，避免文字长短变化引起换行。
  if (resources.isPending || allPresetsQuery.isPending) {
    return (
      <SpotlightCard className="p-5">
        <Skeleton height={160} />
      </SpotlightCard>
    );
  }

  return (
    <div className="space-y-4">
      <SpotlightCard className="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full min-w-[200px] flex-1 sm:max-w-[280px]">
            <Search
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
            />
            <input
              type="search"
              aria-label={ui.searchPlugins}
              placeholder={ui.searchPlugins}
              value={query}
              onChange={event => setQuery(event.target.value)}
              className="h-9 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] pr-3 pl-9 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ui.selection}>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || switchable.every(plugin => plugin.enabled)}
              onClick={() => setAll(() => true)}
            >
              {ui.enableAll}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || switchable.every(plugin => !plugin.enabled)}
              onClick={() => setAll(() => false)}
            >
              {ui.disableAll}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || switchable.length === 0}
              onClick={() => setAll(plugin => !plugin.enabled)}
            >
              {ui.invertEnabled}
            </Button>
          </div>
        </div>
      </SpotlightCard>

      <fieldset disabled={busy} className="m-0 border-0 p-0">
        <SpotlightCard className="divide-y divide-[var(--color-line)]/70 p-2 sm:p-3">
          {shown.map(plugin => {
            const pkg = packages.find(item => item.ID === plugin.plugin_id);
            const disabled = !pkg?.Enabled;
            const resource = resources.data?.plugins[plugin.plugin_id];
            const overridableCount = resource?.config_schema ? profileFieldPaths(resource.config_schema).length : 0;
            const pluginPresets = presetsByPlugin.get(plugin.plugin_id) ?? [];
            const boundPreset = plugin.preset_id
              ? pluginPresets.find(item => item.id === plugin.preset_id) ?? null
              : null;
            const overrides = boundPreset?.overrides ?? {};
            const invalidItems = boundPreset?.invalid ?? [];
            const sharedCount = boundPreset?.profile_ids.length ?? 0;
            const valid = Object.keys(overrides).filter(
              path => !invalidItems.some(invalid => invalid.path === path),
            );
            const presetOptions = [
              { value: 'default', label: ui.defaultPreset },
              ...pluginPresets.map(item => ({ value: item.id, label: item.name })),
              ...(plugin.preset_id && !boundPreset
                ? [{ value: plugin.preset_id, label: plugin.preset_id }]
                : []),
              { value: createPresetSentinel, label: ui.pluginPresetCreateOption },
            ];

            const statusParts: string[] = [];
            if (disabled) {
              statusParts.push(ui.pluginDisabled);
            } else if (overridableCount === 0) {
              statusParts.push(ui.pluginProfileGlobalOnly);
            } else if (plugin.preset_id) {
              statusParts.push(ui.pluginPresetBound.replace('{preset}', boundPreset?.name || plugin.preset_id));
              if (sharedCount >= 2) {
                statusParts.push(ui.pluginPresetSharedWith.replace('{count}', String(sharedCount - 1)));
              }
              if (valid.length > 0) {
                statusParts.push(
                  ui.overrideItemCount
                    .replace('{count}', String(valid.length))
                    .replace('{items}', valid.map(path => fieldLabel(plugin.plugin_id, path)).join(', ')),
                );
              }
            } else {
              statusParts.push(ui.pluginPresetDefaultOverridable.replace('{count}', String(overridableCount)));
            }
            const statusText = statusParts.join(' · ');

            const targetPreset = overridableCount > 0 && plugin.preset_id ? plugin.preset_id : 'default';
            const configButtonLabel = overridableCount > 0 ? ui.editPreset : ui.globalConfig;

            return (
              <div
                key={plugin.plugin_id}
                className={cn(
                  'flex flex-col gap-3 rounded-xl px-3 py-3.5 transition-colors hover:bg-[var(--color-surface-2)]/50 sm:flex-row sm:items-center sm:justify-between',
                  disabled && 'opacity-65',
                )}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]">
                    <img
                      src={packageIconURL(plugin.plugin_id)}
                      alt=""
                      className="h-full w-full object-cover"
                      onError={e => {
                        e.currentTarget.style.display = 'none';
                        const fallback = e.currentTarget.nextElementSibling;
                        if (fallback instanceof HTMLElement) fallback.style.display = 'flex';
                      }}
                    />
                    <span className="hidden items-center justify-center text-[var(--color-ink-muted)]">
                      <PackageIcon size={18} />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--color-ink)]">
                        {pkg?.Name || plugin.plugin_id}
                      </span>
                      <span className="font-mono text-xs text-[var(--color-ink-muted)]">{plugin.plugin_id}</span>
                    </div>
                    <p className="text-xs text-[var(--color-ink-muted)]">{statusText}</p>
                    {invalidItems.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,transparent)] px-2.5 py-1.5 text-xs text-[var(--color-warning-ink)]">
                        <AlertTriangle size={13} aria-hidden="true" />
                        <span className="flex flex-wrap gap-x-2 gap-y-1">
                          {invalidItems.map(invalid => (
                            <span key={invalid.path}>
                              <code className="font-mono">{invalid.path}</code>: {invalid.reason}
                            </span>
                          ))}
                        </span>
                        <Button
                          size="sm"
                          variant="soft"
                          onClick={() =>
                            void mutate(
                              () =>
                                plugin.preset_id
                                  ? prunePluginPreset(plugin.plugin_id, plugin.preset_id)
                                  : pruneProfilePlugin(profileID, plugin.plugin_id),
                              plugin.plugin_id,
                            )
                          }
                        >
                          {ui.pruneOverrides}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {overridableCount > 0 && (
                    <Select
                      variant="filled"
                      size="sm"
                      disabled={disabled || busy}
                      aria-label={`${ui.presetLabel} ${plugin.plugin_id}`}
                      value={plugin.preset_id || 'default'}
                      options={presetOptions}
                      onValueChange={next => {
                        if (next === createPresetSentinel) {
                          setCreatingFor(plugin.plugin_id);
                          setNewPresetName(profileID === 'default' ? '' : profileName);
                          setDialogError(null);
                          return;
                        }
                        const targetID = next === 'default' ? '' : next;
                        if (targetID === plugin.preset_id) return;
                        void mutate(
                          () => patchProfilePlugin(profileID, plugin.plugin_id, { preset_id: targetID }),
                          plugin.plugin_id,
                        );
                      }}
                    />
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    className={cn(overridableCount === 0 && 'text-[var(--color-ink-muted)]')}
                    aria-label={ui.pluginConfigAction.replace('{plugin}', plugin.plugin_id)}
                    onClick={() =>
                      navigate(
                        `/components/${encodeURIComponent(plugin.plugin_id)}?tab=config${targetPreset !== 'default' ? `&preset=${encodeURIComponent(targetPreset)}` : ''}`,
                      )
                    }
                  >
                    <span>{configButtonLabel}</span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </Button>
                  <Switch
                    aria-label={`${ui.actionEnable} ${plugin.plugin_id}`}
                    checked={plugin.enabled}
                    onCheckedChange={checked =>
                      void mutate(() => patchProfilePlugin(profileID, plugin.plugin_id, { enabled: checked }))
                    }
                    disabled={disabled}
                  />
                </div>
              </div>
            );
          })}
          {shown.length === 0 && (
            <EmptyState size="sm" title={ui.noEntries} />
          )}
        </SpotlightCard>
      </fieldset>

      <SharedDialog
        open={creatingFor !== null}
        onOpenChange={open => {
          if (!open) setCreatingFor(null);
        }}
        size="sm"
        title={ui.createPresetTitle}
        footer={
          <>
            <Button variant="secondary" disabled={submitting} onClick={() => setCreatingFor(null)}>
              {ui.cancel}
            </Button>
            <Button type="submit" form="alona-plugin-row-preset-form" loading={submitting} disabled={!newPresetName.trim()}>
              {ui.confirm}
            </Button>
          </>
        }
      >
        <form id="alona-plugin-row-preset-form" className="space-y-4 py-1" onSubmit={e => void handleCreateAndBind(e)}>
          {dialogError && (
            <p role="alert" className="alona-plugins-error-banner">
              {dialogError}
            </p>
          )}
          <div className="space-y-1.5">
            <label htmlFor="alona-plugin-row-preset-name" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              {ui.presetName}
            </label>
            <Input
              id="alona-plugin-row-preset-name"
              autoFocus
              required
              placeholder={ui.presetNamePlaceholder}
              value={newPresetName}
              onChange={event => setNewPresetName(event.currentTarget.value)}
            />
          </div>
        </form>
      </SharedDialog>
    </div>
  );
}

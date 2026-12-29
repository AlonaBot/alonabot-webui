import { useEffect, useState, type JSX } from 'react';
import { AlertTriangle, ChevronRight, Package as PackageIcon, Search } from 'lucide-react';
import { resourceTranslation, useResources } from '@/queries/resources';
import { packageIconURL, type Package } from '@/api/packages';
import { patchProfilePlugin, pruneProfilePlugin, type ProfilePlugin } from '@/api/profiles';
import { useUI } from '@i18n/UI';
import { fieldText } from '@i18n/catalog';
import { cn } from '@/lib/cn';
import { fieldsFromSchema, type Field } from '@/schema/model';
import { navigate } from '@/shell/router';
import { useUISettings } from '@/shell/settings';
import { Button } from '@/ui/Button';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { Switch } from '@/ui/Switch';
import { toast } from '@/ui/toast';
import { fieldDottedPath } from '@/features/plugins/pluginConfig';
import { EmptyState, Skeleton } from '@/ui/EmptyState';

export function ProfilePluginsSection({
  profileID,
  packages,
  plugins,
  onChanged,
}: {
  profileID: string;
  packages: Package[];
  plugins: ProfilePlugin[];
  onChanged: () => void;
}): JSX.Element {
  const ui = useUI();
  const { locale } = useUISettings();
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');

  const summaryIDs = plugins
    .filter(plugin => Object.keys(plugin.overrides).length > 0)
    .map(plugin => plugin.plugin_id)
    .join('\n');

  const resources = useResources(Boolean(summaryIDs));
  useEffect(() => {
    if (resources.error) toast.error(resources.error);
    const errors = summaryIDs.split('\n').flatMap(id => {
      const error = resources.data?.plugins[id]?.error;
      return error ? [`${id}: ${error}`] : [];
    });
    if (errors.length) toast.error(errors.join('\n'));
  }, [resources.data, resources.error, summaryIDs]);

  async function mutate(action: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    try {
      await action();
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

  // 覆盖项的名称来自组件资源，读完再显示，避免文字长短变化引起换行。
  if (summaryIDs && resources.isPending) {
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
            const isDefaultProfile = profileID === 'default';
            const overridableCount = plugin.fields.length;
            const valid = Object.keys(plugin.overrides).filter(
              path => !plugin.invalid.some(invalid => invalid.path === path),
            );
            const statusText = disabled
              ? ui.pluginDisabled
              : isDefaultProfile
                ? overridableCount > 0
                  ? ui.pluginDefaultOverridable.replace('{count}', String(overridableCount))
                  : ui.pluginDefaultGlobalOnly
                : valid.length > 0
                  ? ui.overrideItemCount
                      .replace('{count}', String(valid.length))
                      .replace('{items}', valid.map(path => fieldLabel(plugin.plugin_id, path)).join(', '))
                  : overridableCount > 0
                    ? ui.followDefaultOverridable.replace('{count}', String(overridableCount))
                    : ui.pluginProfileGlobalOnly;
            const targetProfile = isDefaultProfile || overridableCount === 0 ? 'default' : profileID;
            const configButtonLabel = isDefaultProfile
              ? ui.tabConfig
              : overridableCount > 0
                ? ui.configureOverrides
                : ui.globalConfig;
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
                    {plugin.invalid.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,transparent)] px-2.5 py-1.5 text-xs text-[var(--color-warning-ink)]">
                        <AlertTriangle size={13} aria-hidden="true" />
                        <span className="flex flex-wrap gap-x-2 gap-y-1">
                          {plugin.invalid.map(invalid => (
                            <span key={invalid.path}>
                              <code className="font-mono">{invalid.path}</code>: {invalid.reason}
                            </span>
                          ))}
                        </span>
                        <Button
                          size="sm"
                          variant="soft"
                          onClick={() => void mutate(() => pruneProfilePlugin(profileID, plugin.plugin_id))}
                        >
                          {ui.pruneOverrides}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5">
                  <Switch
                    aria-label={`${ui.actionEnable} ${plugin.plugin_id}`}
                    checked={plugin.enabled}
                    onCheckedChange={checked =>
                      void mutate(() => patchProfilePlugin(profileID, plugin.plugin_id, { enabled: checked }))
                    }
                    disabled={disabled}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    className={cn(!isDefaultProfile && overridableCount === 0 && 'text-[var(--color-ink-muted)]')}
                    aria-label={ui.pluginConfigAction.replace('{plugin}', plugin.plugin_id)}
                    onClick={() =>
                      navigate(
                        `/components/${encodeURIComponent(plugin.plugin_id)}?tab=config&profile=${encodeURIComponent(targetProfile)}`,
                      )
                    }
                  >
                    <span>{configButtonLabel}</span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            );
          })}
          {shown.length === 0 && (
            <EmptyState size="sm" title={ui.noEntries} />
          )}
        </SpotlightCard>
      </fieldset>
    </div>
  );
}

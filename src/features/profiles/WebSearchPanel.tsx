import { useCallback, useMemo, useRef, useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Globe, RotateCcw } from 'lucide-react';
import type { PluginConfig } from '@/api/config';
import type { Package } from '@/api/packages';
import { listPluginPresets } from '@/api/presets';
import { patchProfilePlugin, type ProfilePlugin } from '@/api/profiles';
import { ConfigForm } from '@/components/ConfigForm';
import { useFormDraft } from '@/components/UnsavedChanges';
import { usePackageActions } from '@/features/plugins/usePackageActions';
import { fieldText } from '@i18n/catalog';
import { useUI } from '@i18n/UI';
import { fieldsFromSchema } from '@/schema/model';
import { navigate } from '@/shell/router';
import { Button } from '@/ui/Button';
import { NumberInput } from '@/ui/NumberInput';
import { Select } from '@/ui/Select';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { Switch } from '@/ui/Switch';
import { toast } from '@/ui/toast';
import { changedFields } from '@/features/plugins/pluginConfig';
import { ProfileConfigEditor, type ConfigEditorForm } from '@/features/plugins/PluginConfigPanel';
import { PresetControlBar } from './PresetControlBar';
import styles from './WebSearchPanel.module.css';

export const webSearchPluginID = 'alonabot-plugin-websearch';
const officialWebSearch = 'AlonaBot/alonabot-plugin-websearch';

interface WebSearchPanelProps {
  profileID: string;
  profileName: string;
  component?: Package;
  plugin?: ProfilePlugin;
  onChanged: () => void;
}

/** 判断全局配置项（密钥列表、单密钥对象或非空字符串）是否已配置有效值。 */
function isConfiguredValue(raw: unknown): boolean {
  if (raw == null) return false;
  if (typeof raw === 'string') return raw.trim().length > 0;
  if (Array.isArray(raw)) return raw.length > 0 && raw.some(item => isConfiguredValue(item));
  if (typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    if (Object.hasOwn(record, '$secret_set')) return record.$secret_set === true;
    return Object.values(record).some(entry => isConfiguredValue(entry));
  }
  return true;
}

function connectionsPath(componentID: string): string {
  return `/components/${encodeURIComponent(componentID)}?tab=config&preset=default&connections=1`;
}

/** WebSearchPanel 将官方搜索插件的同一配置接入 Profile AI，支持独立配置方案切换与共用提示。 */
export function WebSearchPanel({ profileID, profileName, component, plugin, onChanged }: WebSearchPanelProps): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const actions = usePackageActions();
  const [busy, setBusy] = useState(false);
  const presetsQuery = useQuery({
    queryKey: ['plugin-presets', component?.ID ?? webSearchPluginID],
    queryFn: () => listPluginPresets(component?.ID ?? webSearchPluginID),
    enabled: Boolean(component),
    staleTime: 0,
  });
  const presets = useMemo(() => presetsQuery.data ?? [], [presetsQuery.data]);
  const activePresetID = plugin?.preset_id || 'default';
  const activePreset = useMemo(
    () => (activePresetID === 'default' ? null : presets.find(item => item.id === activePresetID)),
    [presets, activePresetID],
  );
  const refreshAll = useCallback(async (): Promise<void> => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['all-presets'] }),
      ...(component ? [client.invalidateQueries({ queryKey: ['plugin-presets', component.ID] })] : []),
    ]);
    await onChanged();
  }, [client, component, onChanged]);
  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    try { await action(); await refreshAll(); }
    catch (error) { toast.error(error); }
    finally { setBusy(false); }
  };

  return <>
    <SpotlightCard className="p-5">
      <div className="mb-4 flex items-start gap-2.5">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]"><Globe size={16} aria-hidden="true" /></span>
        <div><h3 className="text-base font-semibold text-[var(--color-ink)]">{ui.webSearch}</h3><p className="mt-1 text-sm text-[var(--color-ink-muted)]">{ui.webSearchDescription}</p></div>
      </div>
      {!component ? <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-[var(--color-ink-muted)]">{ui.webSearchNotInstalled}</span>
        <Button size="sm" variant="soft" loading={busy} onClick={() => void run(() => actions.install({ Source: officialWebSearch }))}>{ui.installWebSearch}</Button>
      </div> : <>
        {!component.Enabled && <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--color-surface-2)] p-3 text-sm">
          <span>{ui.webSearchComponentDisabled}</span><Button size="sm" loading={busy} onClick={() => void run(() => actions.toggle(component))}>{ui.enableWebSearchPlugin}</Button>
        </div>}
        {plugin?.enabled === false && <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--color-surface-2)] p-3 text-sm">
          <span>{ui.webSearchProfileDisabled}</span><Button size="sm" loading={busy} onClick={() => void run(() => patchProfilePlugin(profileID, component.ID, { enabled: true }))}>{ui.enableWebSearchProfile}</Button>
        </div>}
        <div className="mb-4 border-b border-[var(--color-line)]/70 pb-4">
          <PresetControlBar
            label={ui.configPreset}
            pluginID={component.ID}
            profileID={profileID}
            profileName={profileName}
            currentPresetID={plugin?.preset_id ?? ''}
            presets={presets}
            disabled={!component.Enabled}
            onChanged={refreshAll}
          />
        </div>
        <ProfileConfigEditor id={component.ID} presetID={activePresetID} preset={activePreset} onChanged={() => void refreshAll()}
          renderForm={(form, pluginConfig) => activePresetID === 'default' ? (
            <div className={styles.form}>
              <ConfigForm {...form} />
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)]/70 pt-4">
                <span className="text-sm text-[var(--color-ink-muted)]">{ui.webSearchDefaultCredentialsDesc}</span>
                <Button size="sm" onClick={() => navigate(connectionsPath(component.ID))}>{ui.manageWebSearchGlobals}</Button>
              </div>
            </div>
          ) : (
            <WebSearchOverrides form={form} pluginConfig={pluginConfig} componentID={component.ID} />
          )} />
      </>}
    </SpotlightCard>
    {actions.dialogs}
  </>;
}

/** WebSearchConnections 集中展示全部搜索提供商的全局凭据与连接，不受默认配置文件的开关或提供商选择限制。 */
export function WebSearchConnections(form: ConfigEditorForm): JSX.Element {
  const ui = useUI();
  const fields = useMemo(() => {
    const parsed = fieldsFromSchema(form.schema);
    // 解除全局连接字段对 Profile 级开关（enabled）与提供商选择（provider）的显示依赖，让多配置文件可各自使用不同提供商。
    const profileGates = new Set(
      parsed
        .filter(field => field.profile && (field.type === 'bool' || field.type === 'string'))
        .map(field => field.key),
    );
    for (const field of parsed) {
      if (field.profile || !field.condition) continue;
      const remaining = Object.entries(field.condition).filter(([key]) => !profileGates.has(key));
      field.condition = remaining.length > 0 ? Object.fromEntries(remaining) : undefined;
    }
    return parsed;
  }, [form.schema]);

  return (
    <div className={form.layout === 'page' ? 'flex min-h-0 flex-1 flex-col gap-3' : 'space-y-3'}>
      <p
        role="status"
        className="m-0 shrink-0 rounded-xl border border-[color-mix(in_srgb,var(--color-accent)_28%,var(--color-line))] bg-[var(--color-accent-soft)]/55 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--color-accent-strong)]"
      >
        {ui.webSearchGlobalAllDesc}
      </p>
      <ConfigForm {...form} fields={fields} />
    </div>
  );
}

interface WebSearchOverridesProps {
  form: ConfigEditorForm;
  pluginConfig: PluginConfig;
  componentID: string;
}

/** WebSearchOverrides 仅保存 Profile 字段覆盖，全局凭据由默认配置统一维护。 */
function WebSearchOverrides({ form, pluginConfig, componentID }: WebSearchOverridesProps): JSX.Element {
  const ui = useUI();
  const allFields = useMemo(() => fieldsFromSchema(pluginConfig.schema), [pluginConfig.schema]);
  const fields = useMemo(() => allFields.filter(field => field.profile), [allFields]);
  const element = useRef<HTMLFormElement>(null);
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const base = form.value as Record<string, unknown>;
  const overrides = form.profile?.overrides ?? {};
  const patch = changedFields(edits, base, overrides);
  const value = (key: string): unknown => Object.hasOwn(patch, key) ? patch[key] === null ? pluginConfig.active[key] : patch[key] : base[key];
  const inherited = (key: string): boolean => Object.hasOwn(patch, key) ? patch[key] === null : !Object.hasOwn(overrides, key);
  const change = (key: string, next: unknown): void => setEdits(previous => ({ ...previous, [key]: next }));
  useFormDraft(form.draft, Object.keys(patch).length > 0, {
    patch: () => element.current?.reportValidity() ? patch : null,
    reset: () => setEdits({}),
  });

  const searchEnabled = value('enabled') === true;
  const activeProvider = String(value('provider') ?? '');
  const providerField = fields.find(field => field.key === 'provider');
  const providerText = providerField ? fieldText(form.messages, providerField) : null;
  const providerIndex = providerField?.options?.indexOf(activeProvider) ?? -1;
  const activeProviderLabel = providerIndex >= 0
    ? (providerText?.labels?.[providerIndex] ?? activeProvider)
    : activeProvider;

  const providerGlobalFields = allFields.filter(
    field => !field.profile && field.condition?.provider === activeProvider,
  );
  const activeGlobalConfig = pluginConfig.active as Record<string, unknown>;
  const providerUnconfigured = searchEnabled
    && activeProvider.length > 0
    && providerGlobalFields.length > 0
    && providerGlobalFields.some(field => !isConfiguredValue(activeGlobalConfig[field.key]));

  return <form ref={element} onSubmit={event => { event.preventDefault(); form.draft.save(); }}>
    <div className="divide-y divide-[var(--color-line)]/70">
      {fields.filter(field => !field.condition || Object.entries(field.condition).every(([key, expected]) => value(key) === expected)).map(field => {
        const text = fieldText(form.messages, field);
        return <div key={field.key} className="flex flex-col gap-3 py-4 first:pt-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">{text.description}</span>
              {inherited(field.key) ? <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-xs text-[var(--color-ink-muted)]">{ui.followDefault}</span> : <>
                <span className="rounded-full bg-[var(--color-accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--color-accent-strong)]">{ui.configFilterOverridden}</span>
                <Button size="sm" variant="ghost" icon={<RotateCcw size={12} />} onClick={() => change(field.key, null)}>{ui.followDefault}</Button>
              </>}
            </div>
            {text.hint && <p className="text-sm text-[var(--color-ink-muted)]">{text.hint}</p>}
          </div>
          {field.type === 'bool' ? <Switch checked={value(field.key) === true} aria-label={text.description} onCheckedChange={next => change(field.key, next)} /> :
            field.type === 'string' ? <Select className="sm:w-64" aria-label={text.description} value={String(value(field.key))}
              options={(field.options ?? []).map((option, index) => ({ value: option, label: text.labels?.[index] ?? option }))} onValueChange={next => change(field.key, next)} /> :
              <NumberInput className="sm:w-28" required aria-label={text.description} min={0} step={1} value={String(value(field.key))} onChange={event => change(field.key, event.target.valueAsNumber)} />}
        </div>;
      })}
    </div>
    {providerUnconfigured && (
      <div
        role="status"
        className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,var(--color-surface))] px-3.5 py-3 text-xs text-[var(--color-warning-ink)]"
      >
        <span className="inline-flex min-w-0 flex-1 items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
          <span>{ui.webSearchProviderUnconfigured.replace('{provider}', activeProviderLabel)}</span>
        </span>
        <Button size="sm" variant="soft" onClick={() => navigate(connectionsPath(componentID))}>
          {ui.webSearchConfigureProvider}
        </Button>
      </div>
    )}
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)]/70 pt-4">
      <span className="text-sm text-[var(--color-ink-muted)]">{ui.webSearchGlobalDescription}</span>
      <Button size="sm" onClick={() => navigate(connectionsPath(componentID))}>{ui.manageWebSearchGlobals}</Button>
    </div>
  </form>;
}

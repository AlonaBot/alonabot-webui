import { useMemo, useRef, useState, type JSX } from 'react';
import { Globe, RotateCcw } from 'lucide-react';
import type { PluginConfig } from '../../api/config';
import type { Package } from '../../api/packages';
import { patchProfilePlugin, type ProfilePlugin } from '../../api/profiles';
import { ConfigForm } from '../../components/ConfigForm';
import { useFormDraft } from '../../components/UnsavedChanges';
import { usePackageActions } from '../plugins/usePackageActions';
import { fieldText } from '../../i18n/catalog';
import { useUI } from '../../i18n/UI';
import { fieldsFromSchema } from '../../schema/model';
import { navigate } from '../../shell/router';
import { Button } from '../../ui/Button';
import { NumberInput } from '../../ui/NumberInput';
import { Select } from '../../ui/Select';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/toast';
import { changedFields } from '../plugins/pluginConfig';
import { ProfileConfigEditor, type ConfigEditorForm } from '../plugins/PluginConfigPanel';
import styles from './WebSearchPanel.module.css';

export const webSearchPluginID = 'alonabot-plugin-websearch';
const officialWebSearch = 'AlonaBot/alonabot-plugin-websearch';

interface WebSearchPanelProps {
  profileID: string;
  component?: Package;
  plugin?: ProfilePlugin;
  onChanged: () => void;
}

/** WebSearchPanel 将官方搜索插件的同一配置接入 Profile AI，安装与启用保持显式操作。 */
export function WebSearchPanel({ profileID, component, plugin, onChanged }: WebSearchPanelProps): JSX.Element {
  const ui = useUI();
  const actions = usePackageActions();
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    try { await action(); await onChanged(); }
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
        <Button size="sm" variant="soft" loading={busy} onClick={() => void run(() => actions.install({ Source: officialWebSearch, Build: true }))}>{ui.installWebSearch}</Button>
      </div> : <>
        {!component.Enabled && <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--color-surface-2)] p-3 text-sm">
          <span>{ui.webSearchComponentDisabled}</span><Button size="sm" loading={busy} onClick={() => void run(() => actions.toggle(component))}>{ui.enableWebSearchPlugin}</Button>
        </div>}
        {plugin?.enabled === false && <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--color-surface-2)] p-3 text-sm">
          <span>{ui.webSearchProfileDisabled}</span><Button size="sm" loading={busy} onClick={() => void run(() => patchProfilePlugin(profileID, component.ID, { enabled: true }))}>{ui.enableWebSearchProfile}</Button>
        </div>}
        <ProfileConfigEditor id={component.ID} profileID={profileID} onChanged={onChanged}
          renderForm={(form, pluginConfig) => profileID === 'default' ? <div className={styles.form}><ConfigForm {...form} /></div> :
            <WebSearchOverrides form={form} pluginConfig={pluginConfig} plugin={plugin} componentID={component.ID} />} />
      </>}
    </SpotlightCard>
    {actions.dialogs}
  </>;
}

/** WebSearchConnections 在搜索关闭时也允许编辑全局连接，保留服务商各自的显示条件。 */
export function WebSearchConnections(form: ConfigEditorForm): JSX.Element {
  const fields = useMemo(() => {
    const parsed = fieldsFromSchema(form.schema);
    const switches = new Set(parsed.filter(field => field.type === 'bool' && field.profile).map(field => field.key));
    for (const field of parsed) {
      if (field.profile || !field.condition) continue;
      field.condition = Object.fromEntries(Object.entries(field.condition).filter(([key, value]) => !switches.has(key) || value !== true));
    }
    return parsed;
  }, [form.schema]);
  return <ConfigForm {...form} fields={fields} />;
}

interface WebSearchOverridesProps {
  form: ConfigEditorForm;
  pluginConfig: PluginConfig;
  plugin?: ProfilePlugin;
  componentID: string;
}

/** WebSearchOverrides 仅保存 Profile 字段覆盖，全局凭据由默认配置维护。 */
function WebSearchOverrides({ form, pluginConfig, plugin, componentID }: WebSearchOverridesProps): JSX.Element {
  const ui = useUI();
  const fields = useMemo(() => fieldsFromSchema(pluginConfig.schema).filter(field => field.profile), [pluginConfig.schema]);
  const element = useRef<HTMLFormElement>(null);
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const base = form.value as Record<string, unknown>;
  const overrides = plugin?.overrides ?? {};
  const patch = changedFields(edits, base, overrides);
  const value = (key: string): unknown => Object.hasOwn(patch, key) ? patch[key] === null ? pluginConfig.active[key] : patch[key] : base[key];
  const inherited = (key: string): boolean => Object.hasOwn(patch, key) ? patch[key] === null : !Object.hasOwn(overrides, key);
  const change = (key: string, next: unknown): void => setEdits(previous => ({ ...previous, [key]: next }));
  useFormDraft(form.draft, Object.keys(patch).length > 0, {
    patch: () => element.current?.reportValidity() ? patch : null,
    reset: () => setEdits({}),
  });

  return <form ref={element} onSubmit={event => { event.preventDefault(); form.draft.save(); }}>
    <div className="divide-y divide-[var(--color-line)]/70">
      {fields.filter(field => !field.condition || Object.entries(field.condition).every(([key, expected]) => value(key) === expected)).map(field => {
        const text = fieldText(form.messages, field);
        return <div key={field.key} className="flex flex-col gap-3 py-4 first:pt-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">{text.description}</span>
              {inherited(field.key) ? <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-xs text-[var(--color-ink-muted)]">{ui.followDefault}</span> :
                <Button size="sm" variant="ghost" icon={<RotateCcw size={12} />} onClick={() => change(field.key, null)}>{ui.followDefault}</Button>}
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
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-line)]/70 pt-4">
      <span className="text-sm text-[var(--color-ink-muted)]">{ui.webSearchGlobalDescription}</span>
      <Button size="sm" onClick={() => navigate(`/components/${encodeURIComponent(componentID)}?tab=config&profile=default&connections=1`)}>{ui.manageWebSearchGlobals}</Button>
    </div>
  </form>;
}

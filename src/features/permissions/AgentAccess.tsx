import { useState, type JSX } from 'react';
import type { Package } from '@/api/packages';
import { ConfigForm } from '@/components/ConfigForm';
import { DraftSection, useFormDraft } from '@/components/UnsavedChanges';
import { changedFields, officialAgentID } from '@/features/plugins/pluginConfig';
import { PluginConfigPanel, ProfileConfigEditor, type ConfigEditorForm } from '@/features/plugins/PluginConfigPanel';
import { installed, usePackages } from '@/queries/packages';
import { fieldsFromSchema } from '@/schema/model';
import { Link, useQueryParam } from '@/shell/router';
import { Checkbox } from '@/ui/Checkbox';
import { LoadingRows } from '@/ui/EmptyState';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { useUI } from '@i18n/UI';

/** AgentAccess 分开编辑全局插件授权和按配置文件生效的命令限制。 */
export function AgentAccess(): JSX.Element {
  const ui = useUI();
  const packages = usePackages();
  const commands = useQueryParam('scope') === 'commands';
  const components = installed(packages.data);
  if (packages.isPending) return <LoadingRows />;
  if (!components.some(pkg => pkg.ID === officialAgentID)) return <p>{ui.profileNeedsAgent}</p>;
  return (
    <DraftSection>
      <SpotlightCard className="p-5" contentClassName="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{commands ? ui.agentCommandAccess : ui.agentPluginAccess}</h2>
          <Link className="alona-link text-sm" to={commands ? '/permissions/agent' : '/permissions/agent?scope=commands'}>
            {commands ? ui.agentPluginAccess : ui.agentCommandAccess}
          </Link>
        </div>
        {commands ? <>
          <p className="text-sm text-[var(--color-ink-muted)]">{ui.agentCommandScope}</p>
          <PluginConfigPanel id={officialAgentID} configObserved={false} renderForm={form => (
            <ConfigForm {...form} fields={fieldsFromSchema(form.schema).filter(field => ['usage_enabled', 'advanced_controls'].includes(field.key))} />
          )} />
        </> : (
          <ProfileConfigEditor id={officialAgentID} profileID="default" renderForm={form => (
            <PluginGrants form={form} plugins={components.filter(pkg => pkg.Role === 'plugin')} />
          )} />
        )}
      </SpotlightCard>
    </DraftSection>
  );
}

function PluginGrants({ form, plugins }: { form: ConfigEditorForm; plugins: Package[] }): JSX.Element {
  const ui = useUI();
  const base = form.value as Record<string, string[]>;
  const [edits, setEdits] = useState<Record<string, string[]>>({});
  const patch = changedFields(Object.fromEntries(Object.entries(edits).map(([key, ids]) =>
    [key, ids.includes('*') ? ['*'] : ids],
  )), base, {});
  useFormDraft(form.draft, Object.keys(patch).length > 0, { patch: () => patch, reset: () => setEdits({}) });
  const names = new Map(plugins.map(plugin => [plugin.ID, plugin.Name ?? plugin.ID]));
  const fields = fieldsFromSchema(form.schema);
  return <div className="divide-y divide-[var(--color-line)]">
    {([
      ['llm_service_allowed_plugins', ui.agentModelAccess, ui.agentModelAccessHint],
      ['hook_allowed_plugins', ui.agentHookAccess, ui.agentHookAccessHint],
    ] as const).map(([key, label, hint]) => {
      const field = fields.find(entry => entry.key === key);
      if (!field) return null;
      const selected = edits[key] ?? base[key] ?? (field.defaultValue as string[]);
      const all = selected.includes('*');
      // 保留暂时未安装的插件，避免修改一项授权时丢掉其他条目。
      const ids = new Set([...names.keys(), ...(base[key] ?? []), ...selected]);
      ids.delete('*');
      const change = (next: string[]) => setEdits(current => ({ ...current, [key]: next }));
      return <div key={key} role="group" aria-label={label} className="space-y-3 py-4">
        <h3 className="text-sm font-semibold">{label}</h3>
        <p className="text-xs text-[var(--color-ink-muted)]">{hint}</p>
        <Checkbox label={ui.allAgentPlugins} checked={all} onCheckedChange={checked => change(checked ? ['*', ...selected] : selected.filter(id => id !== '*'))} />
        {!all && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[...ids].map(id => <Checkbox key={id} label={names.get(id) ?? id} description={names.get(id) !== id && names.has(id) ? id : undefined}
            checked={selected.includes(id)} onCheckedChange={checked => change(checked ? [...selected, id] : selected.filter(entry => entry !== id))} />)}
        </div>}
      </div>;
    })}
  </div>;
}

import type { JSX } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { setToolPolicy, type ToolPolicy } from '../../api/policies';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Checkbox } from '../../ui/Checkbox';
import { SpotlightCard } from '../../ui/SpotlightCard';
import type { ToolPolicyRow } from '../profiles/profileTools';
import { effectivePolicyLabels, toolEffectLabels } from './policyText';
import { PolicyPluginIcon } from './PolicyPluginIcon';
import { ToolPolicyControl } from './ToolPolicyControl';
import type { PolicyWrites } from './usePolicyWrites';

function effectBadgeClass(effect: ToolPolicy['effect']): string {
  if (effect === 'read_only') {
    return 'bg-[color-mix(in_srgb,var(--color-success)_12%,transparent)] text-[var(--color-success)]';
  }
  if (effect === 'write') {
    return 'bg-[color-mix(in_srgb,var(--color-warning)_14%,transparent)] text-[var(--color-warning-ink)]';
  }
  if (effect === 'destructive') {
    return 'bg-[color-mix(in_srgb,var(--color-danger)_14%,transparent)] text-[var(--color-danger)]';
  }
  return 'bg-[var(--color-surface-2)] text-[var(--color-ink-muted)]';
}

/** ToolPolicyCard 展示并编辑一个组件的全局工具策略，权限页和组件详情页共用；给出 selection 时每行带批量勾选框。 */
export function ToolPolicyCard({
  pluginID,
  name,
  rows,
  writes,
  open,
  onToggle,
  selection,
}: {
  pluginID: string;
  name: string;
  rows: readonly ToolPolicyRow[];
  writes: PolicyWrites;
  open: boolean;
  onToggle: () => void;
  selection?: { has: (tool: ToolPolicy) => boolean; onChange: (tool: ToolPolicy, checked: boolean) => void };
}): JSX.Element {
  const ui = useUI();
  const effects = toolEffectLabels(ui);
  const policyLabels = effectivePolicyLabels(ui);
  const identityLabels = { tool: ui.profileToolIdentity, operation: ui.profileOperationIdentity };

  return (
    <SpotlightCard className="overflow-hidden">
      <div className="px-4 py-3.5 sm:px-5">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex w-full items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="text-[var(--color-ink-muted)]">
            {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </span>
          <PolicyPluginIcon id={pluginID} />
          <span className="truncate text-sm font-semibold text-[var(--color-ink)]">{name}</span>
          <span className="tabular-nums shrink-0 rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-ink-muted)]">
            {rows.length} {ui.toolsCount}
          </span>
        </button>
      </div>

      {open && (
        <div className="divide-y divide-[var(--color-line)]/70 border-t border-[var(--color-line)]/70 px-4 py-1 sm:px-5">
          {rows.map(({ tool, declaredDefault, effective, writable, state, adapterAction }) => {
            const identity = adapterAction ? ui.profileAdapterActionIdentity : tool.identities.map(value => identityLabels[value]).join(' / ');
            const rowLabel = [tool.service, identity, pluginID].filter(Boolean).join(' · ');
            const summary = (
              <span className="block min-w-0 flex-1 space-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <code className="truncate font-mono text-sm font-semibold text-[var(--color-ink)]">
                    {tool.service}
                  </code>
                  <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', effectBadgeClass(tool.effect))}>
                    {effects[tool.effect]}
                  </span>
                  {identity && <span className="text-xs text-[var(--color-ink-muted)]">{identity}</span>}
                </span>
                <span className="block text-xs text-[var(--color-ink-muted)]">
                  {ui.toolDefault}{tool.identities.length > 1 && ` (${ui.profileToolIdentity})`}:{' '}
                  {declaredDefault === null ? ui.toolDefaultUndeclared : policyLabels[declaredDefault]}
                  {tool.identities.length > 1 && ` · ${ui.toolOperationDefaultMayDiffer}`}
                  {state === 'unavailable' && ` · ${ui.toolUnavailable}`}
                  {!writable && ` · ${ui.toolPolicyReadOnly}`}
                </span>
              </span>
            );
            return (
              <div
                key={tool.service}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                {selection ? (
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                    <Checkbox
                      aria-label={rowLabel}
                      disabled={writes.busy || !writable}
                      checked={writable && selection.has(tool)}
                      onCheckedChange={checked => selection.onChange(tool, checked === true)}
                    />
                    {summary}
                  </label>
                ) : (
                  summary
                )}

                <ToolPolicyControl
                  override={tool.override}
                  effective={effective}
                  scope="global"
                  ariaLabel={`${ui.toolOverride} ${rowLabel}`}
                  disabled={writes.busy || !writable}
                  onChange={policy =>
                    void writes.mutate(() =>
                      setToolPolicy({ plugin_id: tool.plugin_id, service: tool.service, policy }),
                    )
                  }
                />
              </div>
            );
          })}
        </div>
      )}
    </SpotlightCard>
  );
}

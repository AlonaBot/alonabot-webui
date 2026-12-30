import { useState, type JSX } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { setToolPolicy, type ToolPolicy } from '@/api/policies';
import { useUI } from '@i18n/UI';
import { Checkbox } from '@/ui/Checkbox';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { resolveToolEffectivePermission, type ToolPolicyRow } from '@/features/profiles/profileTools';
import { PermissionBadge, ToolEffectBadge, ToolIdentityBadges } from './PermissionBadges';
import { CustomPermissionsDialog, PermissionSelect } from './PermissionSelect';
import { PolicyPluginIcon } from './PolicyPluginIcon';
import { ToolPolicyControl } from './ToolPolicyControl';
import type { PolicyWrites } from './usePolicyWrites';

/** ToolPolicyCard 展示并编辑一个组件的全局工具策略与用户权限，权限页和组件详情页共用；给出 selection 时每行带批量勾选框。 */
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
  const [custom, setCustom] = useState<{ tool: ToolPolicy; permissions: string } | null>(null);
  const identityLabels = { tool: ui.profileToolIdentity, operation: ui.profileOperationIdentity };

  return (
    <>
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
            <span className="tabular-nums shrink-0 rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-muted)]">
              {rows.length} {ui.toolsCount}
            </span>
          </button>
        </div>

        {open && (
          <div className="divide-y divide-[var(--color-line)]/70 border-t border-[var(--color-line)]/70 px-4 py-1 sm:px-5">
            {rows.map(({ tool, effective, writable, state, adapterAction }) => {
              const identity = adapterAction
                ? ui.profileAdapterActionIdentity
                : tool.identities.map(value => identityLabels[value]).join(' / ');
              const rowLabel = [tool.service, identity, pluginID].filter(Boolean).join(' · ');
              const effectivePerm = resolveToolEffectivePermission(tool);
              const summary = (
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  <code className="max-w-full truncate font-mono text-sm font-semibold text-[var(--color-ink)]">
                    {tool.service}
                  </code>
                  <ToolEffectBadge effect={tool.effect} />
                  <ToolIdentityBadges adapterAction={adapterAction} identities={tool.identities} />
                  <PermissionBadge permission={effectivePerm} declared={tool.declared_permission} />
                  {state === 'unavailable' && (
                    <span className="rounded-full border border-[color-mix(in_srgb,var(--color-warning)_32%,transparent)] bg-[var(--color-warning-soft)] px-2 py-0.5 text-xs font-medium text-[var(--color-warning-ink)]">
                      {ui.toolUnavailable}
                    </span>
                  )}
                  {!writable && (
                    <span className="rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-muted)]">
                      {ui.toolPolicyReadOnly}
                    </span>
                  )}
                {tool.description && <span className="basis-full text-sm font-normal text-[var(--color-ink-muted)] [overflow-wrap:anywhere]">{tool.description}</span>}
                </span>
              );

              return (
                <div
                  key={tool.service}
                  className="flex flex-col gap-2.5 py-3 lg:flex-row lg:items-center lg:justify-between"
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

                  <div className="flex flex-wrap items-center justify-end gap-2 self-end lg:self-center">
                    <PermissionSelect
                      mode="tool"
                      permissions={tool.permissions ?? null}
                      declaredPermission={tool.declared_permission}
                      ariaLabel={`${ui.toolPermissionLabel} ${rowLabel}`}
                      disabled={writes.busy || !writable}
                      onChange={permissions =>
                        void writes.mutate(() =>
                          setToolPolicy({ plugin_id: tool.plugin_id, service: tool.service, permissions }),
                        )
                      }
                      onCustom={permissions => {
                        writes.setDialogError(null);
                        setCustom({ tool, permissions: permissions?.join(', ') ?? '' });
                      }}
                    />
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
                </div>
              );
            })}
          </div>
        )}
      </SpotlightCard>

      <CustomPermissionsDialog
        open={custom !== null}
        mode="tool"
        formId={`tool-custom-permissions-${pluginID}`}
        value={custom?.permissions ?? ''}
        busy={writes.busy}
        disabled={!custom}
        error={writes.dialogError}
        onChange={permissions => custom && setCustom({ ...custom, permissions })}
        onClose={() => setCustom(null)}
        onSubmit={async permissions => {
          if (!custom) return;
          if (
            await writes.mutate(() =>
              setToolPolicy({
                plugin_id: custom.tool.plugin_id,
                service: custom.tool.service,
                permissions,
              }),
            )
          ) {
            setCustom(null);
          }
        }}
      />
    </>
  );
}

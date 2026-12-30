import { useLayoutEffect, useRef, useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Package as PackageIcon, RotateCcw, Search, Wrench } from 'lucide-react';
import { AdminAPIError } from '@/api/client';
import { packageIconURL, type Package } from '@/api/packages';
import { setToolPolicies, setToolPolicy, type EffectiveToolPolicy, type ToolPolicyValue } from '@/api/policies';
import { getProfileAssignments, getProfileTools, putProfileTools, type ProfilePlugin } from '@/api/profiles';
import { useUI } from '@i18n/UI';
import { useGroupExpansion } from '@/lib/useGroupExpansion';
import { useInstances } from '@/queries/plugins';
import { toolPoliciesKey, useToolPolicies } from '@/queries/toolPolicies';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { EmptyState, Skeleton } from '@/ui/EmptyState';
import { Select } from '@/ui/Select';
import { SelectionTools, toggle } from '@/ui/SelectionTools';
import { errorMessage, toast } from '@/ui/toast';
import {
  boundProfileAdapters,
  buildProfileToolRows,
  canWriteToolPolicy,
  matchesToolPolicy,
  profileToolUpdate,
  resolveEffectiveToolPolicy,
  toolPolicyState,
  type ProfileToolRow,
} from './profileTools';
import { PermissionBadge, ToolEffectBadge, ToolIdentityBadges } from '@/features/permissions/PermissionBadges';
import { CustomPermissionsDialog, PermissionSelect } from '@/features/permissions/PermissionSelect';
import { ToolPolicyControl } from '@/features/permissions/ToolPolicyControl';

export function ProfileToolsPanel({
  profileID,
  plugins,
  packages,
}: {
  profileID: string;
  plugins: readonly ProfilePlugin[];
  packages: readonly Package[];
}): JSX.Element {
  const ui = useUI();
  const isDefault = profileID === 'default';
  const client = useQueryClient();
  const directory = useToolPolicies();
  const profileToolsKey = ['profile-tools', profileID] as const;
  const saved = useQuery({
    queryKey: profileToolsKey,
    queryFn: () => getProfileTools(profileID),
    enabled: !isDefault,
  });
  const assignments = useQuery({
    queryKey: ['profile-assignments'],
    queryFn: getProfileAssignments,
    enabled: !isDefault,
    throwOnError: false,
  });
  const instances = useInstances();
  const loading = directory.isLoading || saved.isLoading;
  const error = directory.error ?? saved.error;
  const [busy, setBusy] = useState(false);
  const [readbackError, setReadbackError] = useState<string | null>(null);
  const [customPerm, setCustomPerm] = useState<{ row: ProfileToolRow; permissions: string; error: string | null } | null>(null);
  const writing = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const toolList = useRef<HTMLElement>(null);
  const focusedAction = useRef<HTMLButtonElement | null>(null);
  const [filter, setFilter] = useState('');
  const [pluginFilter, setPluginFilter] = useState('');
  const [policyFilter, setPolicyFilter] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const groups = useGroupExpansion(Boolean(filter.trim() || pluginFilter || policyFilter));

  useLayoutEffect(() => {
    const button = focusedAction.current;
    if (!button) return;
    if (!button.isConnected && document.activeElement === document.body) {
      (searchInput.current ?? panel.current)?.focus();
    }
    if (document.activeElement !== button) focusedAction.current = null;
  });

  // 只在列表溢出时拦住滚动传递：没有溢出的滚动容器设 contain 会让滚轮停在列表上，整页滚不动。
  useLayoutEffect(() => {
    const list = toolList.current;
    if (list) list.style.overscrollBehavior = list.scrollHeight > list.clientHeight ? 'contain' : 'auto';
  });

  function startAction(button: HTMLButtonElement): boolean {
    if (writing.current) return false;
    writing.current = true;
    focusedAction.current = document.activeElement === button ? button : null;
    setBusy(true);
    return true;
  }

  function finishAction(): void {
    writing.current = false;
    setBusy(false);
  }

  async function readBack(): Promise<void> {
    try {
      await client.invalidateQueries(
        { queryKey: isDefault ? toolPoliciesKey : profileToolsKey },
        { throwOnError: true },
      );
      setReadbackError(null);
    } catch (err) {
      setReadbackError(errorMessage(err));
    }
  }

  async function saveMany(targets: ProfileToolRow[], policy: ToolPolicyValue, button: HTMLButtonElement): Promise<void> {
    if (targets.length === 0 || readbackError || !startAction(button)) return;
    try {
      try {
        if (isDefault) {
          await setToolPolicies(targets.map(row => ({ plugin_id: row.pluginID, service: row.service, policy })));
        } else {
          await putProfileTools(
            profileID,
            targets.map(row => profileToolUpdate(row.pluginID, row.service, row.identities[0], policy)),
          );
        }
      } catch (error) {
        toast.error(error);
        if (!(error instanceof AdminAPIError && error.committed)) return;
      }
      await readBack();
      setSelected(new Set());
    } finally {
      finishAction();
    }
  }

  async function savePermissions(row: ProfileToolRow, permissions: string[] | null): Promise<boolean> {
    if (readbackError || writing.current) return false;
    writing.current = true;
    setBusy(true);
    try {
      await setToolPolicy({ plugin_id: row.pluginID, service: row.service, permissions });
      await readBack();
      return true;
    } catch (err) {
      if (customPerm) {
        setCustomPerm(previous => (previous ? { ...previous, error: errorMessage(err) } : null));
      } else {
        toast.error(err);
      }
      return false;
    } finally {
      finishAction();
    }
  }

  const resetLabel = isDefault ? ui.toolActionResetDefault : ui.toolActionInheritGlobal;
  const effectiveLabels: Record<EffectiveToolPolicy, string> = {
    allow: ui.policyAllow,
    confirm: ui.policyConfirm,
    deny: ui.policyDeny,
  };

  const packageByID = new Map(packages.map(pkg => [pkg.ID, pkg]));
  const disabledPlugins = new Set(plugins.filter(plugin => !plugin.enabled).map(plugin => plugin.plugin_id));
  const boundAdapters = boundProfileAdapters(profileID, assignments.data, instances.data ?? []);
  const rawRows = buildProfileToolRows(directory.data?.policies ?? [], saved.data?.items ?? [], isDefault)
    .map(row => {
      const component = packageByID.get(row.pluginID);
      const adapterAction = component?.Role === 'adapter';
      const unrelatedAdapter = !isDefault && boundAdapters.size > 0 && adapterAction && Boolean(component?.AdapterID) && !boundAdapters.has(component.AdapterID);
      return {
        row,
        adapterAction,
        unrelatedAdapter,
        writable: canWriteToolPolicy(component, row.service, isDefault ? undefined : row.identities[0]),
        state: toolPolicyState(component, !disabledPlugins.has(row.pluginID), row.override, row.globalPolicy, row.operationDefaultMayDiffer),
      };
    });
  const unrelatedOverrides = rawRows
    .filter(({ unrelatedAdapter, row }) => unrelatedAdapter && row.override !== 'inherit')
    .map(({ row }) => row);
  const allRows = rawRows.filter(({ unrelatedAdapter }) => !unrelatedAdapter);
  const pluginIDs = [...new Set(allRows.map(({ row }) => row.pluginID))];
  const pluginDisplayName = (id: string): string => packageByID.get(id)?.Name || id;
  const identityLabels = { tool: ui.profileToolIdentity, operation: ui.profileOperationIdentity };

  const term = filter.trim().toLowerCase();
  const visible = allRows.filter(({ row, state }) => {
    if (pluginFilter && row.pluginID !== pluginFilter) return false;
    if (policyFilter === 'overridden') {
      if (row.override === 'inherit') return false;
    } else if (policyFilter === 'undeclared') {
      if (row.globalPolicy !== null && state !== null && state !== 'unavailable') return false;
    } else if (!matchesToolPolicy(state, policyFilter)) {
      return false;
    }
    const identity = row.identities.map(value => identityLabels[value]).join(' ');
    return `${row.pluginID} ${row.pluginID}/${row.service} ${pluginDisplayName(row.pluginID)} ${row.service} ${identity}`
      .toLowerCase()
      .includes(term);
  });

  const selectable = visible.filter(({ row, writable }) => writable && groups.isOpen(row.pluginID)).map(({ row }) => row);
  const chosen = selectable.filter(row => selected.has(row.key));
  const visiblePluginIDs = [...new Set(visible.map(({ row }) => row.pluginID))];
  const editPaused = busy || readbackError !== null;

  return (
    <div ref={panel} tabIndex={-1} className="space-y-3">
      {readbackError ? (
        <div className="alona-plugins-error-banner flex flex-wrap items-center justify-between gap-2">
          <p role="alert">{ui.toolPolicyReadbackFailed} {readbackError}</p>
          <Button
            size="sm"
            aria-disabled={busy}
            onClick={event => {
              if (startAction(event.currentTarget)) void readBack().finally(finishAction);
            }}
          >
            {ui.retry}
          </Button>
        </div>
      ) : error && (
        <div className="alona-plugins-error-banner flex flex-wrap items-center justify-between gap-2">
          <p role="alert">{errorMessage(error)}</p>
          <Button
            size="sm"
            onClick={() => {
              void directory.refetch();
              if (!isDefault) void saved.refetch();
            }}
          >
            {ui.retry}
          </Button>
        </div>
      )}
      {loading ? (
        <Skeleton height={110} />
      ) : error && allRows.length === 0 ? null : allRows.length === 0 ? (
        <div className="rounded-xl border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/35 py-4">
          <EmptyState icon={<Wrench size={20} />} title={ui.toolNoAvailable} />
        </div>
      ) : (
        <div aria-busy={busy} className="min-w-0 space-y-3">
          {allRows.some(({ adapterAction }) => adapterAction) && (
            <p className="text-xs text-[var(--color-ink-muted)]">
              {boundAdapters.size > 0 ? ui.profileAdapterActionScopedNotice : ui.profileAdapterActionPolicyNotice}
            </p>
          )}
          {unrelatedOverrides.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 px-3 py-2 text-xs text-[var(--color-ink-muted)]">
              <span>{ui.profileUnrelatedAdapterOverrides.replace('{count}', String(unrelatedOverrides.length))}</span>
              <Button
                size="sm"
                variant="secondary"
                aria-disabled={editPaused}
                onClick={event => {
                  if (!editPaused) void saveMany(unrelatedOverrides, 'inherit', event.currentTarget);
                }}
              >
                {ui.pruneOverrides}
              </Button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full min-w-[160px] flex-1 sm:max-w-[280px]">
              <Search
                size={14}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
              />
              <input
                ref={searchInput}
                type="search"
                aria-label={ui.searchTools}
                placeholder={ui.searchTools}
                value={filter}
                onChange={event => {
                  setFilter(event.target.value);
                  groups.resetFilter();
                  setSelected(new Set());
                }}
                onKeyDown={event => {
                  if (event.key === 'Enter') event.preventDefault();
                }}
                className="h-9 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] pr-3 pl-8.5 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
              />
            </div>

            {(pluginIDs.length > 1 || pluginFilter) && (
              <Select
                size="sm"
                variant="filled"
                aria-label={ui.filterPlugin}
                value={pluginFilter}
                onValueChange={next => {
                  setPluginFilter(next);
                  groups.resetFilter();
                  setSelected(new Set());
                }}
                options={[
                  { value: '', label: ui.allPlugins },
                  ...pluginIDs.map(id => ({ value: id, label: pluginDisplayName(id) })),
                ]}
              />
            )}

            <Select
              size="sm"
              variant="filled"
              aria-label={ui.toolPolicyFilter}
              value={policyFilter}
              onValueChange={next => {
                setPolicyFilter(next);
                groups.resetFilter();
                setSelected(new Set());
              }}
              options={[
                { value: '', label: ui.allPolicies },
                { value: 'allow', label: ui.policyAllow },
                { value: 'confirm', label: ui.policyConfirm },
                { value: 'deny', label: ui.policyDeny },
                { value: 'overridden', label: ui.toolStatusOverridden },
                { value: 'undeclared', label: ui.toolFilterUndeclared },
                { value: 'unavailable', label: ui.toolUnavailable },
              ]}
            />

            <SelectionTools keys={selectable.map(row => row.key)} selected={selected} onChange={setSelected} disabled={editPaused} />
          </div>

          {chosen.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--color-accent)_35%,transparent)] bg-[var(--color-accent-soft)] px-3 py-2 text-xs">
              <span className="font-semibold text-[var(--color-accent-strong)]">
                {ui.selectedItems.replace('{count}', String(chosen.length))}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['allow', 'confirm', 'deny'] as const).map(policy => (
                  <Button
                    key={policy}
                    size="sm"
                    variant="secondary"
                    aria-disabled={editPaused}
                    onClick={event => void saveMany(chosen, policy, event.currentTarget)}
                  >
                    {effectiveLabels[policy]}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="secondary"
                  aria-disabled={editPaused}
                  icon={<RotateCcw size={13} />}
                  onClick={event => void saveMany(chosen, 'inherit', event.currentTarget)}
                >
                  {resetLabel}
                </Button>
              </div>
            </div>
          )}

          {visiblePluginIDs.length === 0 ? (
            <div className="rounded-xl border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/35 py-4">
              <EmptyState icon={<Wrench size={20} />} title={ui.noEntries} />
            </div>
          ) : (
            <section
              ref={toolList}
              aria-label={ui.sectionTools}
              tabIndex={0}
              className="relative max-h-[min(440px,60dvh)] space-y-2.5 overflow-y-auto rounded-xl"
            >
              {visiblePluginIDs.map(id => {
                const rows = visible.filter(({ row }) => row.pluginID === id);
                const open = groups.isOpen(id);
                return (
                  <div
                    key={id}
                    className="overflow-hidden rounded-xl border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/35"
                  >
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => groups.setOpen([id], !open)}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-2)]/65 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <span className="text-[var(--color-ink-muted)]">
                        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </span>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[var(--color-line)] bg-[var(--color-surface)]">
                        <img
                          src={packageIconURL(id)}
                          alt=""
                          className="h-full w-full object-cover"
                          onError={e => {
                            e.currentTarget.style.display = 'none';
                            const fallback = e.currentTarget.nextElementSibling;
                            if (fallback instanceof HTMLElement) fallback.style.display = 'flex';
                          }}
                        />
                        <span className="hidden items-center justify-center text-[var(--color-ink-muted)]">
                          <PackageIcon size={12} />
                        </span>
                      </span>
                      <span className="truncate text-xs font-semibold text-[var(--color-ink)]">
                        {pluginDisplayName(id)}
                      </span>
                      <span className="tabular-nums shrink-0 rounded-full bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-muted)]">
                        {rows.length} {ui.toolsCount}
                      </span>
                    </button>

                    {open && (
                      <div className="divide-y divide-[var(--color-line)]/70 border-t border-[var(--color-line)]/70 bg-[var(--color-surface)]/55 px-3.5">
                        {rows.map(({ row, writable, state, adapterAction }) => {
                          const identity = adapterAction ? ui.profileAdapterActionIdentity : row.identities.map(value => identityLabels[value]).join(' / ');
                          const rowLabel = [row.service, identity, pluginDisplayName(id)].filter(Boolean).join(' · ');
                          const effective = resolveEffectiveToolPolicy(row.override, row.globalPolicy);
                          return (
                            <div
                              key={row.key}
                              className="flex flex-col gap-2.5 py-2.5 lg:flex-row lg:items-center lg:justify-between"
                            >
                              <Checkbox
                                className="min-w-0 flex-1"
                                aria-label={rowLabel}
                                disabled={editPaused || !writable}
                                checked={writable && selected.has(row.key)}
                                onCheckedChange={on => setSelected(toggle(selected, row.key, on))}
                                label={
                                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                                    <code className="max-w-full truncate font-mono text-xs font-semibold text-[var(--color-ink)]">
                                      {row.service}
                                    </code>
                                    <ToolEffectBadge effect={row.effect} size="xs" />
                                    <ToolIdentityBadges adapterAction={adapterAction} identities={row.identities} size="xs" />
                                    <PermissionBadge
                                      permission={row.effectivePermission}
                                      declared={row.declaredPermission}
                                      size="xs"
                                    />
                                    {state === 'unavailable' && (
                                      <span className="rounded-full border border-[color-mix(in_srgb,var(--color-warning)_32%,transparent)] bg-[var(--color-warning-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-warning-ink)]">
                                        {ui.toolUnavailable}
                                      </span>
                                    )}
                                    {state === 'profile-disabled' && (
                                      <span className="rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-ink-muted)]">
                                        {ui.pluginDisabled}
                                      </span>
                                    )}
                                    {!writable && (
                                      <span className="rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-ink-muted)]">
                                        {ui.toolPolicyReadOnly}
                                      </span>
                                    )}
                                  {row.description && <span className="basis-full text-sm font-normal text-[var(--color-ink-muted)] [overflow-wrap:anywhere]">{row.description}</span>}
                                  </span>
                                }
                              />

                              <div className="flex flex-wrap items-center justify-end gap-2 self-end lg:self-center">
                                {isDefault && (
                                  <PermissionSelect
                                    mode="tool"
                                    permissions={row.permissions}
                                    declaredPermission={row.declaredPermission}
                                    ariaLabel={`${ui.toolPermissionLabel} ${rowLabel}`}
                                    disabled={editPaused || !writable}
                                    onChange={permissions => void savePermissions(row, permissions)}
                                    onCustom={permissions =>
                                      setCustomPerm({ row, permissions: permissions?.join(', ') ?? '', error: null })
                                    }
                                  />
                                )}
                                <ToolPolicyControl
                                  override={row.override}
                                  effective={effective}
                                  scope={isDefault ? 'global' : 'profile'}
                                  ariaLabel={`${ui.toolOverride} ${rowLabel}`}
                                  disabled={!writable}
                                  busy={editPaused}
                                  onChange={(policy, trigger) => void saveMany([row], policy, trigger)}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          )}
        </div>
      )}

      {isDefault && (
        <CustomPermissionsDialog
          open={customPerm !== null}
          mode="tool"
          formId="profile-default-tool-custom-permissions"
          value={customPerm?.permissions ?? ''}
          busy={busy}
          disabled={!customPerm}
          error={customPerm?.error ?? null}
          onChange={permissions => customPerm && setCustomPerm({ ...customPerm, permissions })}
          onClose={() => setCustomPerm(null)}
          onSubmit={async permissions => {
            if (!customPerm) return;
            if (await savePermissions(customPerm.row, permissions)) {
              setCustomPerm(null);
            }
          }}
        />
      )}
    </div>
  );
}

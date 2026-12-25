import { useEffect, useMemo, useState, type JSX } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Search,
  Shield,
  Wrench,
} from 'lucide-react';
import {
  getPluginPolicies,
  setToolPolicies,
  type CommandPolicy,
  type PluginPolicies,
  type ToolPolicy,
  type ToolPolicyValue,
} from '../../api/policies';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { usePackages } from '../../queries/packages';
import { useToolPolicies } from '../../queries/toolPolicies';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { ContentSwap } from '../../ui/ContentSwap';
import { EmptyState, LoadingRows, Skeleton } from '../../ui/EmptyState';
import { Select } from '../../ui/Select';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { errorMessage } from '../../ui/toast';
import { describeToolPolicy, matchesToolPolicy } from '../profiles/profileTools';
import { CommandPolicyCard } from './CommandPolicyCard';
import { PermissionsTabs } from './PermissionsTabs';
import {
  commandTree,
  hasCommandPolicyDiagnostics,
  matchesCommand,
  scopeKey,
  type CommandTree,
} from './permissionState';
import { effectivePolicyLabels, toolEffectLabels } from './policyText';
import { ToolPolicyCard } from './ToolPolicyCard';
import { usePolicyWrites } from './usePolicyWrites';

const BATCH_POLICY_VALUES: readonly ToolPolicyValue[] = ['allow', 'confirm', 'deny', 'inherit'];
const toolKey = (tool: ToolPolicy): string => JSON.stringify([tool.plugin_id, tool.service]);

interface CommandPoliciesSnapshot {
  readonly policies: Readonly<Record<string, PluginPolicies>>;
  readonly stale: ReadonlySet<string>;
  readonly error: string | null;
}

function PermissionsSkeleton(): JSX.Element {
  return (
    <div className="space-y-4">
      <SpotlightCard className="p-3.5">
        <Skeleton height={32} />
      </SpotlightCard>
      <SpotlightCard className="p-5">
        <LoadingRows />
      </SpotlightCard>
    </div>
  );
}

/** PermissionsPage 管理命令权限树与全局工具策略，切换子标签时在 ContentSwap 内保留旧内容。 */
export function PermissionsPage({ tab = 'commands' }: { tab?: 'commands' | 'tools' }): JSX.Element {
  return (
    <div className="space-y-4">
      <PermissionsTabs active={tab} />
      <ContentSwap id={tab} placeholder={<PermissionsSkeleton />}>
        {tab === 'commands' ? <CommandsTabPanel /> : <ToolsTabPanel />}
      </ContentSwap>
    </div>
  );
}

function CommandsTabPanel(): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const packagesQuery = usePackages({ throwOnError: false });
  const packages = useMemo(
    () => (packagesQuery.data ?? []).filter(value => !value.Uninstalled && value.Role !== 'webui'),
    [packagesQuery.data],
  );
  const packageIDs = useMemo(() => packages.map(value => value.ID), [packages]);
  const queryKey = useMemo(() => ['command-policies', packageIDs] as const, [packageIDs]);

  const commandsQuery = useQuery<CommandPoliciesSnapshot>({
    queryKey,
    enabled: packagesQuery.isSuccess,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const previous = client.getQueryData<CommandPoliciesSnapshot>(queryKey)?.policies ?? {};
      const results = await Promise.allSettled(packageIDs.map(id => getPluginPolicies(id)));
      const next: Record<string, PluginPolicies> = {};
      const failed = new Set<string>();
      const errors: string[] = [];
      for (const [index, result] of results.entries()) {
        const id = packageIDs[index];
        if (result.status === 'fulfilled') {
          next[id] = result.value;
        } else {
          if (previous[id]) next[id] = previous[id];
          failed.add(id);
          errors.push(errorMessage(result.reason));
        }
      }
      return {
        policies: next,
        stale: failed,
        error: errors.length ? errors.join('\n') : null,
      };
    },
  });

  const [plugin, setPlugin] = useState('');
  const [query, setQuery] = useState('');
  const [permission, setPermission] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const writes = usePolicyWrites({
    onCommandPolicies: (pluginID, next) =>
      client.setQueryData<CommandPoliciesSnapshot>(queryKey, previous => {
        const stale = new Set(previous?.stale);
        stale.delete(pluginID);
        return {
          policies: { ...(previous?.policies ?? {}), [pluginID]: next },
          stale,
          error: previous?.error ?? null,
        };
      }),
  });
  const { busy, setStale } = writes;

  useEffect(() => {
    if (commandsQuery.data) setStale(commandsQuery.data.stale);
  }, [commandsQuery.data, setStale]);

  if (packagesQuery.error && !packagesQuery.data) {
    return (
      <SpotlightCard className="p-6">
        <EmptyState
          tone="error"
          title={ui.configLoadFailed}
          description={errorMessage(packagesQuery.error)}
          action={
            <Button size="sm" variant="primary" onClick={() => void packagesQuery.refetch()}>
              {ui.retry}
            </Button>
          }
        />
      </SpotlightCard>
    );
  }

  if (commandsQuery.error && !commandsQuery.data) {
    return (
      <SpotlightCard className="p-6">
        <EmptyState
          tone="error"
          title={ui.configLoadFailed}
          description={errorMessage(commandsQuery.error)}
          action={
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                void packagesQuery.refetch();
                void commandsQuery.refetch();
              }}
            >
              {ui.retry}
            </Button>
          }
        />
      </SpotlightCard>
    );
  }

  if (packagesQuery.isPending || commandsQuery.isPending) {
    return <Skeleton />;
  }

  const policies = commandsQuery.data?.policies ?? {};
  const bannerError =
    commandsQuery.data?.error ??
    (commandsQuery.error ? errorMessage(commandsQuery.error) : null) ??
    (packagesQuery.error ? errorMessage(packagesQuery.error) : null);
  const refreshing = packagesQuery.isFetching || commandsQuery.isFetching;

  const toggle = (key: string): void =>
    setCollapsed(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const matches = (command: CommandPolicy): boolean => matchesCommand(command, query, permission, ui);

  const visibleCommandPackages = packages.filter(value => {
    const policy = policies[value.ID];
    return policy && (policy.commands.length > 0 || hasCommandPolicyDiagnostics(policy));
  });
  const commandPackages = visibleCommandPackages.filter(
    value =>
      (!plugin || value.ID === plugin) &&
      ((!query.trim() && !permission) || policies[value.ID].commands.some(matches)),
  );

  const visibleKeys = commandPackages.flatMap(value => {
    const keys = [value.ID];
    const collect = (node: CommandTree): void => {
      for (const child of node.children) {
        keys.push(JSON.stringify([value.ID, scopeKey({ kind: 'group', group: child.path })]));
        collect(child);
      }
    };
    if (policies[value.ID]) {
      collect(commandTree(policies[value.ID].commands, policies[value.ID].overrides));
    }
    return keys;
  });
  const allCollapsed = visibleKeys.length > 0 && visibleKeys.every(key => collapsed.has(key));

  return (
    <div className="space-y-4">
      <SpotlightCard className="p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Select
            size="sm"
            variant="filled"
            aria-label={ui.filterPlugin}
            value={plugin}
            onValueChange={setPlugin}
            options={[
              { value: '', label: ui.allPlugins },
              ...visibleCommandPackages.map(value => ({ value: value.ID, label: value.Name || value.ID })),
            ]}
          />

          <Select
            size="sm"
            variant="filled"
            aria-label={ui.filterPermission}
            value={permission}
            onValueChange={setPermission}
            options={[
              { value: '', label: ui.allPermissions },
              { value: 'everyone', label: ui.permEveryone },
              { value: 'user', label: ui.permUser },
              { value: 'chat_admin', label: ui.permGroupAdmin },
              { value: 'admin', label: ui.permAdminOnly },
              { value: 'custom', label: ui.customPermissions },
            ]}
          />

          <div className="relative w-full min-w-[180px] flex-1 sm:max-w-[280px]">
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
            />
            <input
              type="search"
              aria-label={ui.searchCommandPlaceholder}
              placeholder={ui.searchCommandPlaceholder}
              value={query}
              onChange={event => setQuery(event.target.value)}
              className="h-8 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] pr-3 pl-8.5 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
            />
          </div>

          <Button
            size="sm"
            variant="secondary"
            iconOnly
            disabled={busy || refreshing}
            aria-label={ui.refresh}
            title={ui.refresh}
            onClick={() => void Promise.all([packagesQuery.refetch(), commandsQuery.refetch()])}
          >
            <RefreshCw size={14} className={cn(refreshing && 'animate-spin')} />
          </Button>

          <Button
            size="sm"
            variant="secondary"
            icon={allCollapsed ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            onClick={() =>
              setCollapsed(previous => {
                const next = new Set(previous);
                for (const key of visibleKeys) {
                  if (allCollapsed) next.delete(key);
                  else next.add(key);
                }
                return next;
              })
            }
          >
            {allCollapsed ? ui.expandAll : ui.collapseAll}
          </Button>
        </div>
      </SpotlightCard>

      {bannerError && (
        <p className="alona-plugins-error-banner" role="alert">
          {bannerError}
        </p>
      )}

      <div className="space-y-3.5">
        {commandPackages.length === 0 ? (
          <SpotlightCard className="p-6">
            <EmptyState icon={<Shield size={22} />} title={ui.noRegisteredCommands} />
          </SpotlightCard>
        ) : (
          commandPackages.map(value => (
            <CommandPolicyCard
              key={value.ID}
              pluginID={value.ID}
              name={value.Name || value.ID}
              policy={policies[value.ID]}
              writes={writes}
              collapsed={collapsed}
              onToggle={toggle}
              query={query}
              permission={permission}
            />
          ))
        )}
      </div>
    </div>
  );
}

function ToolsTabPanel(): JSX.Element {
  const ui = useUI();
  const directory = useToolPolicies(true);
  const toolPackages = usePackages({ throwOnError: false });

  const [plugin, setPlugin] = useState('');
  const [query, setQuery] = useState('');
  const [toolPolicy, setToolPolicyFilter] = useState('');
  const [category, setCategory] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [batchPolicy, setBatchPolicy] = useState<ToolPolicyValue>('allow');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const writes = usePolicyWrites({
    onCommandPolicies: () => {},
    onToolsWritten: () => setSelected(new Set()),
  });
  const { busy, mutate } = writes;

  if ((directory.error || toolPackages.error) && !directory.data) {
    return (
      <SpotlightCard className="p-6">
        <EmptyState
          tone="error"
          title={ui.configLoadFailed}
          description={errorMessage(directory.error ?? toolPackages.error)}
          action={
            <Button
              size="sm"
              variant="primary"
              onClick={() => void Promise.all([directory.refetch(), toolPackages.refetch()])}
            >
              {ui.retry}
            </Button>
          }
        />
      </SpotlightCard>
    );
  }

  if (directory.isPending || toolPackages.isPending) {
    return <Skeleton />;
  }

  const batchLabels: Record<ToolPolicyValue, string> = {
    ...effectivePolicyLabels(ui),
    inherit: ui.toolActionResetDefault,
  };
  const effects = toolEffectLabels(ui);
  const refreshing = directory.isFetching || toolPackages.isFetching;

  const toggle = (key: string): void =>
    setCollapsed(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const packageByID = new Map((toolPackages.data ?? []).map(value => [value.ID, value]));
  const visibleTools = (directory.data?.policies ?? [])
    .map(tool => describeToolPolicy(tool, packageByID.get(tool.plugin_id)))
    .filter(
      ({ tool, declaredDefault, state }) =>
        (!plugin || tool.plugin_id === plugin) &&
        (!category || tool.effect === category) &&
        (toolPolicy === 'overridden'
          ? tool.override !== 'inherit'
          : toolPolicy === 'undeclared'
            ? declaredDefault === null || state === null || state === 'unavailable'
            : matchesToolPolicy(state, toolPolicy)) &&
        `${tool.plugin_id} ${tool.service}`.toLowerCase().includes(query.trim().toLowerCase()),
    );
  const selectableTools = visibleTools.filter(({ tool, writable }) => writable && !collapsed.has(tool.plugin_id));
  const selectablePicked = selectableTools.filter(({ tool }) => selected.has(toolKey(tool))).length;
  const pickedTools = visibleTools.filter(({ tool, writable }) => writable && selected.has(toolKey(tool)));
  const toolPlugins = [...new Set(visibleTools.map(({ tool }) => tool.plugin_id))];
  const filterPackages = (toolPackages.data ?? []).filter(value => !value.Uninstalled);
  const allCollapsed = toolPlugins.length > 0 && toolPlugins.every(key => collapsed.has(key));

  return (
    <div className="space-y-4">
      <SpotlightCard className="p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Select
            size="sm"
            variant="filled"
            aria-label={ui.filterPlugin}
            value={plugin}
            onValueChange={next => {
              setPlugin(next);
              setSelected(new Set());
            }}
            options={[
              { value: '', label: ui.allPlugins },
              ...filterPackages.map(value => ({ value: value.ID, label: value.Name || value.ID })),
            ]}
          />

          <Select
            size="sm"
            variant="filled"
            aria-label={ui.toolPolicyFilter}
            value={toolPolicy}
            onValueChange={next => {
              setToolPolicyFilter(next);
              setSelected(new Set());
            }}
            options={[
              { value: '', label: ui.allPolicies },
              { value: 'allow', label: ui.policyAllow },
              { value: 'confirm', label: ui.policyConfirm },
              { value: 'deny', label: ui.policyDeny },
              { value: 'overridden', label: ui.toolStatusOverridden },
              { value: 'undeclared', label: ui.toolFilterUndeclared },
            ]}
          />

          <div className="relative w-full min-w-[180px] flex-1 sm:max-w-[280px]">
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
            />
            <input
              type="search"
              aria-label={ui.searchToolPlaceholder}
              placeholder={ui.searchToolPlaceholder}
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                setSelected(new Set());
              }}
              className="h-8 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] pr-3 pl-8.5 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
            />
          </div>

          <Button
            size="sm"
            variant="secondary"
            iconOnly
            disabled={busy || refreshing}
            aria-label={ui.refresh}
            title={ui.refresh}
            onClick={() => void Promise.all([directory.refetch(), toolPackages.refetch()])}
          >
            <RefreshCw size={14} className={cn(refreshing && 'animate-spin')} />
          </Button>

          <Button
            size="sm"
            variant="secondary"
            icon={allCollapsed ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            onClick={() =>
              setCollapsed(previous => {
                const next = new Set(previous);
                for (const key of toolPlugins) {
                  if (allCollapsed) next.delete(key);
                  else next.add(key);
                }
                return next;
              })
            }
          >
            {allCollapsed ? ui.expandAll : ui.collapseAll}
          </Button>
        </div>
      </SpotlightCard>

      {(directory.error || toolPackages.error) && (
        <p className="alona-plugins-error-banner" role="alert">
          {errorMessage(directory.error ?? toolPackages.error)}
        </p>
      )}

      <div className="space-y-3.5">
        <SpotlightCard className="p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                size="sm"
                variant="filled"
                aria-label={ui.toolCategory}
                value={category}
                onValueChange={next => {
                  setCategory(next);
                  setSelected(new Set());
                }}
                options={[
                  { value: '', label: ui.all },
                  ...Object.entries(effects).map(([value, label]) => ({ value, label })),
                ]}
              />
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--color-ink)]">
                <Checkbox
                  aria-label={ui.selectAll}
                  disabled={busy || selectableTools.length === 0}
                  checked={selectablePicked > 0 && (selectablePicked === selectableTools.length || 'indeterminate')}
                  onCheckedChange={checked =>
                    setSelected(previous => {
                      const next = new Set(previous);
                      for (const { tool } of selectableTools) {
                        if (checked) next.add(toolKey(tool));
                        else next.delete(toolKey(tool));
                      }
                      return next;
                    })
                  }
                />
                <span>{ui.selectAll}</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                size="sm"
                variant="filled"
                aria-label={ui.toolOverride}
                value={batchPolicy}
                onValueChange={next => setBatchPolicy(next as ToolPolicyValue)}
                options={BATCH_POLICY_VALUES.map(value => ({ value, label: batchLabels[value] }))}
              />
              <Button
                size="sm"
                variant="primary"
                disabled={busy || pickedTools.length === 0}
                onClick={() =>
                  void mutate(() =>
                    setToolPolicies(
                      pickedTools.map(({ tool }) => ({
                        plugin_id: tool.plugin_id,
                        service: tool.service,
                        policy: batchPolicy,
                      })),
                    ),
                  )
                }
              >
                {ui.batchSet} ({pickedTools.length})
              </Button>
            </div>
          </div>
        </SpotlightCard>

        {toolPlugins.length === 0 ? (
          <SpotlightCard className="p-6">
            <EmptyState icon={<Wrench size={22} />} title={ui.noEntries} />
          </SpotlightCard>
        ) : (
          toolPlugins.map(id => (
            <ToolPolicyCard
              key={id}
              pluginID={id}
              name={packageByID.get(id)?.Name || id}
              rows={visibleTools.filter(({ tool }) => tool.plugin_id === id)}
              writes={writes}
              open={!collapsed.has(id)}
              onToggle={() => toggle(id)}
              selection={{
                has: tool => selected.has(toolKey(tool)),
                onChange: (tool, checked) => {
                  const next = new Set(selected);
                  if (checked) next.add(toolKey(tool));
                  else next.delete(toolKey(tool));
                  setSelected(next);
                },
              }}
            />
          ))
        )}
      </div>
    </div>
  );
}

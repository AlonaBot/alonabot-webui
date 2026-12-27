import { useEffect, useMemo, useState, type JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Search,
  Shield,
  Wrench,
} from 'lucide-react';
import {
  getCommandPolicies,
  setCommandPolicies,
  setToolPolicies,
  type CommandPolicy,
  type ToolPolicy,
  type ToolPolicyValue,
} from '@/api/policies';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { useGroupExpansion } from '@/lib/useGroupExpansion';
import { usePackages } from '@/queries/packages';
import { useToolPolicies } from '@/queries/toolPolicies';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { ContentSwap } from '@/ui/ContentSwap';
import { EmptyState, LoadingRows, Skeleton } from '@/ui/EmptyState';
import { Select } from '@/ui/Select';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { errorMessage } from '@/ui/toast';
import { describeToolPolicy, matchesToolPolicy, resolveToolEffectivePermission } from '@/features/profiles/profileTools';
import { AgentAccess } from './AgentAccess';
import { CommandPolicyCard } from './CommandPolicyCard';
import { permissionRuleKind } from './PermissionBadges';
import { CustomPermissionsDialog } from './PermissionSelect';
import { PermissionsTabs } from './PermissionsTabs';
import {
  commandOverride,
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
const commandKey = (pluginID: string, routeID: string): string => JSON.stringify([pluginID, routeID]);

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
export function PermissionsPage({ tab = 'commands' }: { tab?: 'commands' | 'tools' | 'agent' }): JSX.Element {
  return (
    <div className="space-y-4">
      <PermissionsTabs active={tab} />
      <ContentSwap id={tab} placeholder={<PermissionsSkeleton />}>
        {tab === 'commands' ? <CommandsTabPanel /> : tab === 'agent' ? <AgentAccess /> : <ToolsTabPanel />}
      </ContentSwap>
    </div>
  );
}

function CommandsTabPanel(): JSX.Element {
  const ui = useUI();
  const packagesQuery = usePackages({ throwOnError: false });
  const packages = useMemo(
    () => (packagesQuery.data ?? []).filter(value => !value.Uninstalled && value.Role !== 'webui'),
    [packagesQuery.data],
  );
  const [plugin, setPlugin] = useState('');
  const [query, setQuery] = useState('');
  const [permission, setPermission] = useState('');
  const commandGroups = useGroupExpansion(Boolean(query.trim() || plugin || permission));
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchPermission, setBatchPermission] = useState<'inherit' | 'everyone' | 'user' | 'chat_admin' | 'admin' | 'custom'>('admin');
  const [batchEnabled, setBatchEnabled] = useState<'enabled' | 'disabled' | 'inherit'>('enabled');
  const [batchCustom, setBatchCustom] = useState<string | null>(null);
  const writes = usePolicyWrites({
    onCommandsWritten: () => setSelected(new Set()),
  });
  const { busy, setStale } = writes;
  const commandsQuery = useQuery({
    queryKey: ['command-policies'],
    queryFn: async ({ signal }) => {
      const snapshot = await getCommandPolicies();
      if (!signal.aborted) setStale(new Set());
      return snapshot;
    },
    staleTime: 0,
    throwOnError: false,
  });

  useEffect(() => {
    if (commandsQuery.error) setStale(new Set(Object.keys(commandsQuery.data?.plugins ?? {})));
  }, [commandsQuery.error, commandsQuery.data, setStale]);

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

  const policies = commandsQuery.data?.plugins ?? {};
  const bannerError =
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

  const commandPluginIDs = commandPackages.map(value => value.ID);
  const groupKeys = commandPackages.flatMap(value => {
    const keys: string[] = [];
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
  // 仅将当前展开的插件卡片与展开的命令组中匹配筛选的命令纳入批量勾选范围。
  const selectableCommands: Array<{ pluginID: string; command: CommandPolicy }> = [];
  for (const value of commandPackages) {
    if (!commandGroups.isOpen(value.ID) || writes.stale.has(value.ID)) continue;
    const policy = policies[value.ID];
    if (!policy) continue;
    const nonRaw = policy.commands.filter(cmd => cmd.match !== 'raw');
    const visit = (node: CommandTree): void => {
      for (const cmd of node.commands) {
        if (matches(cmd)) selectableCommands.push({ pluginID: value.ID, command: cmd });
      }
      for (const child of node.children) {
        const key = JSON.stringify([value.ID, scopeKey({ kind: 'group', group: child.path })]);
        if (!collapsed.has(key)) visit(child);
      }
    };
    visit(commandTree(nonRaw, policy.overrides));
    for (const cmd of policy.commands) {
      if (cmd.match === 'raw' && matches(cmd)) {
        selectableCommands.push({ pluginID: value.ID, command: cmd });
      }
    }
  }
  const pickedCommands = selectableCommands.filter(({ pluginID, command }) =>
    selected.has(commandKey(pluginID, command.route_id)),
  );
  const allCollapsed = commandPluginIDs.length > 0 && commandPluginIDs.every(id => !commandGroups.isOpen(id));

  const applyBatchCommands = (change: { permissions?: string[] | null; enabled?: boolean | null }): Promise<boolean> => {
    const pluginIDs = [...new Set(pickedCommands.map(entry => entry.pluginID))];
    const items = pickedCommands.map(({ pluginID, command }) => ({
      plugin_id: pluginID,
      ...commandOverride(policies[pluginID].overrides, { kind: 'route', route_id: command.route_id }, change),
    }));
    return writes.mutateCommandBatch(() => setCommandPolicies(items), pluginIDs);
  };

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
              commandGroups.resetFilter();
              setSelected(new Set());
            }}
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
            onValueChange={next => {
              setPermission(next);
              commandGroups.resetFilter();
              setSelected(new Set());
            }}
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
              onChange={event => {
                setQuery(event.target.value);
                commandGroups.resetFilter();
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
            onClick={() => void Promise.all([packagesQuery.refetch(), commandsQuery.refetch()])}
          >
            <RefreshCw size={14} className={cn(refreshing && 'animate-spin')} />
          </Button>

          <Button
            size="sm"
            variant="secondary"
            icon={allCollapsed ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            disabled={commandPluginIDs.length === 0}
            onClick={() => {
              commandGroups.setOpen(commandPluginIDs, allCollapsed);
              setCollapsed(previous => {
                const next = new Set(previous);
                for (const key of groupKeys) {
                  if (allCollapsed) next.delete(key);
                  else next.add(key);
                }
                return next;
              });
            }}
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
        <SpotlightCard className="p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--color-ink)]">
              <Checkbox
                aria-label={ui.selectAll}
                disabled={busy || selectableCommands.length === 0}
                checked={
                  pickedCommands.length > 0 &&
                  (pickedCommands.length === selectableCommands.length || 'indeterminate')
                }
                onCheckedChange={checked =>
                  setSelected(previous => {
                    const next = new Set(previous);
                    for (const { pluginID, command } of selectableCommands) {
                      const key = commandKey(pluginID, command.route_id);
                      if (checked) next.add(key);
                      else next.delete(key);
                    }
                    return next;
                  })
                }
              />
              <span>{ui.selectAll}</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                size="sm"
                variant="filled"
                aria-label={ui.permissions}
                value={batchPermission}
                onValueChange={next =>
                  setBatchPermission(
                    next as 'inherit' | 'everyone' | 'user' | 'chat_admin' | 'admin' | 'custom',
                  )
                }
                options={[
                  { value: 'inherit', label: ui.commandInherit },
                  { value: 'everyone', label: ui.permEveryone },
                  { value: 'user', label: ui.permUser },
                  { value: 'chat_admin', label: ui.permGroupAdmin },
                  { value: 'admin', label: ui.permAdminOnly },
                  { value: 'custom', label: ui.customPermissions },
                ]}
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || pickedCommands.length === 0}
                onClick={() => {
                  if (batchPermission === 'custom') {
                    writes.setDialogError(null);
                    setBatchCustom('');
                    return;
                  }
                  const permissions =
                    batchPermission === 'inherit'
                      ? null
                      : batchPermission === 'everyone'
                        ? []
                        : [batchPermission];
                  void applyBatchCommands({ permissions });
                }}
              >
                {ui.batchSetPermission} ({pickedCommands.length})
              </Button>

              <Select
                size="sm"
                variant="filled"
                aria-label={ui.batchEnableAction}
                value={batchEnabled}
                onValueChange={next => setBatchEnabled(next as 'enabled' | 'disabled' | 'inherit')}
                options={[
                  { value: 'enabled', label: ui.commandEnabled },
                  { value: 'disabled', label: ui.commandDisabled },
                  { value: 'inherit', label: ui.resetEnabled },
                ]}
              />
              <Button
                size="sm"
                variant="primary"
                disabled={busy || pickedCommands.length === 0}
                onClick={() =>
                  void applyBatchCommands({
                    enabled: batchEnabled === 'inherit' ? null : batchEnabled === 'enabled',
                  })
                }
              >
                {ui.batchSet} ({pickedCommands.length})
              </Button>
            </div>
          </div>
        </SpotlightCard>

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
              open={commandGroups.isOpen(value.ID)}
              onTogglePlugin={() => commandGroups.setOpen([value.ID], !commandGroups.isOpen(value.ID))}
              collapsed={collapsed}
              onToggle={toggle}
              selection={{
                has: routeID => selected.has(commandKey(value.ID, routeID)),
                onChange: (routeID, checked) =>
                  setSelected(previous => {
                    const next = new Set(previous);
                    const key = commandKey(value.ID, routeID);
                    if (checked) next.add(key);
                    else next.delete(key);
                    return next;
                  }),
              }}
              query={query}
              permission={permission}
            />
          ))
        )}
      </div>

      <CustomPermissionsDialog
        open={batchCustom !== null}
        mode="command"
        formId="batch-command-custom-permissions"
        value={batchCustom ?? ''}
        busy={busy}
        disabled={pickedCommands.length === 0}
        error={writes.dialogError}
        onChange={setBatchCustom}
        onClose={() => setBatchCustom(null)}
        onSubmit={async permissions => {
          if (await applyBatchCommands({ permissions })) {
            setBatchCustom(null);
          }
        }}
      />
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
  const [toolPermission, setToolPermissionFilter] = useState('');
  const [category, setCategory] = useState('');
  const tools = useGroupExpansion(Boolean(query.trim() || plugin || toolPolicy || toolPermission || category));
  const [batchPolicy, setBatchPolicy] = useState<ToolPolicyValue>('allow');
  const [batchPermission, setBatchPermission] = useState<'inherit' | 'user' | 'chat_admin' | 'admin' | 'custom'>('admin');
  const [batchCustom, setBatchCustom] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const writes = usePolicyWrites({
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

  const packageByID = new Map((toolPackages.data ?? []).map(value => [value.ID, value]));
  const visibleTools = (directory.data?.policies ?? [])
    .map(tool => describeToolPolicy(tool, packageByID.get(tool.plugin_id)))
    .filter(
      ({ tool, declaredDefault, state }) =>
        (!plugin || tool.plugin_id === plugin) &&
        (!category || tool.effect === category) &&
        (!toolPermission || permissionRuleKind(resolveToolEffectivePermission(tool)) === toolPermission) &&
        (toolPolicy === 'overridden'
          ? tool.override !== 'inherit' || Boolean(tool.permissions && tool.permissions.length > 0)
          : toolPolicy === 'undeclared'
            ? declaredDefault === null || state === null || state === 'unavailable'
            : matchesToolPolicy(state, toolPolicy)) &&
        `${tool.plugin_id} ${tool.service}`.toLowerCase().includes(query.trim().toLowerCase()),
    );
  const selectableTools = visibleTools.filter(({ tool, writable }) => writable && tools.isOpen(tool.plugin_id));
  const pickedTools = selectableTools.filter(({ tool }) => selected.has(toolKey(tool)));
  const toolPlugins = [...new Set(visibleTools.map(({ tool }) => tool.plugin_id))];
  const filterPackages = (toolPackages.data ?? []).filter(value => !value.Uninstalled);
  const allCollapsed = toolPlugins.every(id => !tools.isOpen(id));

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
              tools.resetFilter();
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
              tools.resetFilter();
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

          <Select
            size="sm"
            variant="filled"
            aria-label={ui.filterPermission}
            value={toolPermission}
            onValueChange={next => {
              setToolPermissionFilter(next);
              tools.resetFilter();
              setSelected(new Set());
            }}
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
              aria-label={ui.searchToolPlaceholder}
              placeholder={ui.searchToolPlaceholder}
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                tools.resetFilter();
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
            disabled={toolPlugins.length === 0}
            onClick={() => tools.setOpen(toolPlugins, allCollapsed)}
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
                  tools.resetFilter();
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
                  checked={pickedTools.length > 0 && (pickedTools.length === selectableTools.length || 'indeterminate')}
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
                aria-label={ui.toolPermissionLabel}
                value={batchPermission}
                onValueChange={next =>
                  setBatchPermission(next as 'inherit' | 'user' | 'chat_admin' | 'admin' | 'custom')
                }
                options={[
                  { value: 'inherit', label: ui.toolPermissionDefault },
                  { value: 'user', label: ui.permUser },
                  { value: 'chat_admin', label: ui.permGroupAdmin },
                  { value: 'admin', label: ui.permAdminOnly },
                  { value: 'custom', label: ui.customPermissions },
                ]}
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || pickedTools.length === 0}
                onClick={() => {
                  if (batchPermission === 'custom') {
                    writes.setDialogError(null);
                    setBatchCustom('');
                    return;
                  }
                  const permissions = batchPermission === 'inherit' ? null : [batchPermission];
                  void mutate(() =>
                    setToolPolicies(
                      pickedTools.map(({ tool }) => ({
                        plugin_id: tool.plugin_id,
                        service: tool.service,
                        permissions,
                      })),
                    ),
                  );
                }}
              >
                {ui.batchSetPermission} ({pickedTools.length})
              </Button>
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
              open={tools.isOpen(id)}
              onToggle={() => tools.setOpen([id], !tools.isOpen(id))}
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

      <CustomPermissionsDialog
        open={batchCustom !== null}
        mode="tool"
        formId="batch-tool-custom-permissions"
        value={batchCustom ?? ''}
        busy={busy}
        disabled={pickedTools.length === 0}
        error={writes.dialogError}
        onChange={setBatchCustom}
        onClose={() => setBatchCustom(null)}
        onSubmit={async permissions => {
          if (
            await mutate(() =>
              setToolPolicies(
                pickedTools.map(({ tool }) => ({
                  plugin_id: tool.plugin_id,
                  service: tool.service,
                  permissions,
                })),
              ),
            )
          ) {
            setBatchCustom(null);
          }
        }}
      />
    </div>
  );
}

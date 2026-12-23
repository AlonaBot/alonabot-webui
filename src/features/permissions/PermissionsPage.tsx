import { useEffect, useState, type JSX } from 'react';
import {
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Search,
  Shield,
  Wrench,
} from 'lucide-react';
import { listPackages, type Package } from '../../api/packages';
import {
  getPluginPolicies,
  setToolPolicies,
  type CommandPolicy,
  type PluginPolicies,
  type ToolPolicy,
  type ToolPolicyValue,
} from '../../api/policies';
import { useUI } from '../../i18n/UI';
import { usePackages } from '../../queries/packages';
import { useToolPolicies } from '../../queries/toolPolicies';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { EmptyState, LoadingRows } from '../../ui/EmptyState';
import { Select } from '../../ui/Select';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { errorMessage } from '../../ui/toast';
import { CommandPolicyCard } from './CommandPolicyCard';
import { PermissionsTabs } from './PermissionsTabs';
import {
  commandTree,
  matchesCommand,
  scopeKey,
  hasCommandPolicyDiagnostics,
  type CommandTree,
} from './permissionState';
import { describeToolPolicy, matchesToolPolicy } from '../profiles/profileTools';
import { effectivePolicyLabels, toolEffectLabels } from './policyText';
import { ToolPolicyCard } from './ToolPolicyCard';
import { usePolicyWrites } from './usePolicyWrites';

const BATCH_POLICY_VALUES: readonly ToolPolicyValue[] = ['allow', 'confirm', 'deny', 'inherit'];
const toolKey = (tool: ToolPolicy): string => JSON.stringify([tool.plugin_id, tool.service]);

export function PermissionsPage({ tab = 'commands' }: { tab?: 'commands' | 'tools' }): JSX.Element {
  const ui = useUI();
  const directory = useToolPolicies(tab === 'tools');
  const toolPackages = usePackages({ throwOnError: false });
  const [packages, setPackages] = useState<Package[]>([]);
  const [policies, setPolicies] = useState<Record<string, PluginPolicies>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [plugin, setPlugin] = useState('');
  const [query, setQuery] = useState('');
  const [permission, setPermission] = useState('');
  const [toolPolicy, setToolPolicyFilter] = useState('');
  const [category, setCategory] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [batchPolicy, setBatchPolicy] = useState<ToolPolicyValue>('allow');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const writes = usePolicyWrites({
    onCommandPolicies: (pluginID, next) => setPolicies(previous => ({ ...previous, [pluginID]: next })),
    onToolsWritten: () => setSelected(new Set()),
  });
  const { busy, inFlight, mutate } = writes;

  const batchLabels: Record<ToolPolicyValue, string> = {
    ...effectivePolicyLabels(ui),
    inherit: ui.toolActionResetDefault,
  };
  const effects = toolEffectLabels(ui);

  const load = async (refresh = false): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setLoading(true);
    try {
      if (tab === 'tools') {
        if (refresh) await Promise.all([directory.refetch(), toolPackages.refetch()]);
        return;
      }
      const all = await listPackages();
      const installed = all.filter(value => !value.Uninstalled && value.Role !== 'webui');
      setPackages(installed);
      const results = await Promise.allSettled(
        installed.map(value => getPluginPolicies(value.ID)),
      );
      const next: Record<string, PluginPolicies> = {};
      const failed = new Set<string>();
      const errors: string[] = [];
      for (const [index, result] of results.entries()) {
        const id = installed[index].ID;
        if (result.status === 'fulfilled') {
          next[id] = result.value;
        } else {
          if (policies[id]) next[id] = policies[id];
          failed.add(id);
          errors.push(errorMessage(result.reason));
        }
      }
      setPolicies(next);
      writes.setStale(failed);
      if (errors.length) setError(errors.join('\n'));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
      inFlight.current = false;
    }
  };

  useEffect(() => {
    setPlugin('');
    setQuery('');
    setSelected(new Set());
    void load();
  }, [tab]);

  const toggle = (key: string): void =>
    setCollapsed(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const matches = (command: CommandPolicy): boolean => matchesCommand(command, query, permission, ui);

  const packageByID = new Map((toolPackages.data ?? []).map(value => [value.ID, value]));
  const visibleTools = (directory.data?.policies ?? [])
    .map(tool => describeToolPolicy(tool, packageByID.get(tool.plugin_id)))
    .filter(({ tool, declaredDefault, state }) =>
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
  const visibleCommandPackages = packages.filter(value => {
    const policy = policies[value.ID];
    return policy && (policy.commands.length > 0 || hasCommandPolicyDiagnostics(policy));
  });
  const commandPackages = visibleCommandPackages.filter(
    value => (!plugin || value.ID === plugin) && ((!query.trim() && !permission) || policies[value.ID].commands.some(matches)),
  );
  const filterPackages = tab === 'commands' ? visibleCommandPackages : (toolPackages.data ?? []).filter(value => !value.Uninstalled);

  const visibleKeys =
    tab === 'commands'
      ? commandPackages.flatMap(value => {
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
        })
      : toolPlugins;
  const allCollapsed = visibleKeys.length > 0 && visibleKeys.every(key => collapsed.has(key));

  return (
    <div className="space-y-4">
      <PermissionsTabs active={tab} />

      {/* 玻璃筛选工具条 */}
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

          {tab === 'commands' ? (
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
          ) : (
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
          )}

          <div className="relative w-full min-w-[180px] flex-1 sm:max-w-[280px]">
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
            />
            <input
              type="search"
              aria-label={tab === 'commands' ? ui.searchCommandPlaceholder : ui.searchToolPlaceholder}
              placeholder={tab === 'commands' ? ui.searchCommandPlaceholder : ui.searchToolPlaceholder}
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
            disabled={busy || loading || (tab === 'tools' && directory.isFetching)}
            aria-label={ui.refresh}
            title={ui.refresh}
            onClick={() => void load(true)}
          >
            <RefreshCw size={14} />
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

      {error && (
        <p className="alona-plugins-error-banner" role="alert">
          {error}
        </p>
      )}

      {tab === 'tools' && (directory.error || toolPackages.error) && (
        <p className="alona-plugins-error-banner" role="alert">{errorMessage(directory.error ?? toolPackages.error)}</p>
      )}

      {(loading || (tab === 'tools' && (directory.isLoading || toolPackages.isLoading))) && (
        <SpotlightCard className="p-5">
          <LoadingRows />
        </SpotlightCard>
      )}

      {/* 命令权限树视图 */}
      {!loading && tab === 'commands' && (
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
                disabled={loading}
                collapsed={collapsed}
                onToggle={toggle}
                query={query}
                permission={permission}
              />
            ))
          )}
        </div>
      )}

      {/* 工具策略视图 */}
      {!loading && !directory.isLoading && !toolPackages.isLoading && tab === 'tools' && (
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
                    onCheckedChange={checked => setSelected(previous => {
                      const next = new Set(previous);
                      for (const { tool } of selectableTools) {
                        if (checked) next.add(toolKey(tool));
                        else next.delete(toolKey(tool));
                      }
                      return next;
                    })}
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
      )}
    </div>
  );
}

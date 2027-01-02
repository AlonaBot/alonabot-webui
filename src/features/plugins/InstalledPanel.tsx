import { useMemo, useState, type JSX } from 'react';
import { Filter, PackageOpen, Store } from 'lucide-react';
import type { Package } from '@/api/packages';
import type { HourBucket } from '@/api/webui';
import { useUISettings } from '@/shell/settings';
import { useUI } from '@i18n/UI';
import {
  filterAndSortPackages,
  updateCheckError,
  updateVersion,
  type PackageSortOrder,
  type PackageStatusFilter,
} from './packageState';
import { useCoreTelemetry, useInstances, useLatestReleases, useStatistics } from '@/queries/plugins';
import { Button } from '@/ui/Button';
import { EmptyState, Skeleton } from '@/ui/EmptyState';
import { Pagination } from '@/ui/Pagination';
import { Select } from '@/ui/Select';
import { TabBar } from '@/ui/Tabs';
import { PluginCard } from './PluginCard';
import { ReasonDialog, UninstallDialog, UpdateDialog } from './PluginDialogs';
import { pairwise } from './Sparkline';
import { packageName, usePackageActions } from './usePackageActions';

const pageSize = 9;
const roles = ['plugin', 'adapter', 'agent', 'webui'] as const;

function activity(pkg: Package, buckets: readonly HourBucket[], instancesOf: ReadonlyMap<string, string[]>): number[] {
  const hours = buckets.slice(-24).map(bucket =>
    pkg.Role === 'adapter'
      ? bucket.accounts
          .filter(account => instancesOf.get(pkg.ID)?.includes(account.instance_id))
          .reduce((sum, account) => sum + account.incoming + account.outgoing, 0)
      : bucket.commands.filter(command => command.plugin_id === pkg.ID).reduce((sum, command) => sum + command.count, 0),
  );
  while (hours.length < 24) hours.unshift(0);
  return pairwise(hours);
}

/** 已安装组件：角色筛选、状态筛选、关键字检索、多维排序、分页与可选遥测透传。 */
export function InstalledPanel({
  packages,
  loading,
  onOpenStore,
}: {
  packages: readonly Package[];
  loading: boolean;
  onOpenStore: () => void;
}): JSX.Element {
  const ui = useUI();
  const { locale } = useUISettings();
  const actions = usePackageActions();
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState<PackageStatusFilter>('all');
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState<PackageSortOrder>('status');
  const [page, setPage] = useState(1);
  const [updating, setUpdating] = useState<Package | null>(null);
  const [removing, setRemoving] = useState<Package | null>(null);
  const [inspecting, setInspecting] = useState<Package | null>(null);

  const statistics = useStatistics('24h');
  const instances = useInstances();
  const latest = useLatestReleases(packages);
  const telemetry = useCoreTelemetry('5m');

  const metricsByID = useMemo(
    () => new Map((telemetry.data?.components ?? []).map(item => [item.id, item])),
    [telemetry.data],
  );

  const instancesOf = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const instance of instances.data ?? []) {
      map.set(instance.package_id, [...(map.get(instance.package_id) ?? []), instance.instance_id]);
    }
    return map;
  }, [instances.data]);

  const counts = useMemo(
    () =>
      Object.fromEntries([
        ['all', packages.length],
        ...roles.map(value => [value, packages.filter(item => item.Role === value).length]),
      ]) as Record<string, number>,
    [packages],
  );

  const visible = useMemo(
    () =>
      filterAndSortPackages(packages, {
        role,
        status,
        query,
        order,
        busy: actions.busy,
        hasUpdate: item => Boolean(updateVersion(item, latest(item)?.version)),
        displayName: packageName,
      }),
    [packages, role, status, query, order, actions.busy, latest],
  );

  const hasActiveFilter = role !== 'all' || status !== 'all' || query.trim() !== '';
  const resetFilters = (): void => {
    setRole('all');
    setStatus('all');
    setQuery('');
    setPage(1);
  };

  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const current = Math.min(page, pages);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <TabBar
          variant="pill"
          value={role}
          onValueChange={value => {
            setRole(value);
            setPage(1);
          }}
          aria-label={ui.filterByRole}
          items={[
            { value: 'all', label: ui.filterRoleAll, count: counts.all },
            ...roles.map(value => ({
              value,
              label: ui[({ plugin: 'filterRolePlugin', adapter: 'filterRoleAdapter', agent: 'filterRoleAgent', webui: 'filterRoleWebUI' } as const)[value]],
              count: counts[value],
            })),
          ]}
        />
        <span className="hidden flex-1 lg:inline" />
        <label className="relative flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-full border border-[var(--color-control-line)] bg-[var(--color-surface)] px-3.5 text-sm focus-within:border-[var(--color-accent)] sm:max-w-[260px] sm:flex-initial">
          <Filter size={14} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
          <input
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder={ui.filterByName}
            aria-label={ui.filterByName}
            className="w-full bg-transparent text-xs text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-muted)]"
          />
        </label>
        <Select
          variant="pill"
          size="sm"
          value={status}
          onValueChange={value => {
            setStatus(value as PackageStatusFilter);
            setPage(1);
          }}
          aria-label={ui.filterStatusLabel}
          options={[
            { value: 'all', label: ui.statusAll },
            { value: 'running', label: ui.statusRunning },
            { value: 'suspended', label: ui.statusSuspended },
            { value: 'disabled', label: ui.statusDisabled },
            { value: 'fault', label: ui.statusFault },
            { value: 'updatable', label: ui.statusUpdatable },
          ]}
        />
        <Select
          variant="pill"
          size="sm"
          value={order}
          onValueChange={value => setOrder(value as PackageSortOrder)}
          aria-label={ui.sortBy}
          options={[
            { value: 'status', label: ui.sortByStatus },
            { value: 'name', label: ui.storeSortName },
            { value: 'update', label: ui.sortByUpdate },
          ]}
        />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="alona-glass flex min-h-[204px] flex-col gap-3 rounded-[18px] p-4">
              <Skeleton height={44} width="65%" />
              <Skeleton height={36} />
              <Skeleton height={28} width="55%" />
              <div className="mt-auto pt-3">
                <Skeleton height={32} />
              </div>
            </div>
          ))}
        </div>
      ) : packages.length === 0 ? (
        <div className="alona-glass rounded-[18px]">
          <EmptyState
            icon={<PackageOpen size={22} />}
            title={ui.noPackagesTitle}
            description={ui.noPackagesHint}
            action={
              <Button variant="primary" icon={<Store size={15} />} onClick={onOpenStore}>
                {ui.goToStore}
              </Button>
            }
          />
        </div>
      ) : visible.length === 0 ? (
        <div className="alona-glass rounded-[18px]">
          <EmptyState
            icon={<Filter size={22} />}
            title={ui.noPackagesFound}
            action={hasActiveFilter ? <Button size="sm" variant="soft" onClick={resetFilters}>{ui.resetFilters}</Button> : undefined}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.slice((current - 1) * pageSize, current * pageSize).map(pkg => (
            <PluginCard
              key={pkg.ID}
              pkg={pkg}
              latest={updateVersion(pkg, latest(pkg)?.version)}
              updateError={updateCheckError(latest(pkg)?.error, ui, locale)}
              activity={activity(pkg, statistics.data?.buckets ?? [], instancesOf)}
              metrics={metricsByID.get(pkg.ID)}
              busy={actions.busy.has(pkg.ID)}
              pendingAction={actions.pendingActions.get(pkg.ID)}
              effect={actions.lastEffects.get(pkg.ID)}
              onToggle={() => void actions.toggle(pkg)}
              onRestart={() => void actions.restart(pkg)}
              onReload={() => void actions.reload(pkg)}
              onSuspend={warnings => void actions.suspend(pkg, warnings)}
              onWake={() => void actions.wake(pkg)}
              onUpdate={() => setUpdating(pkg)}
              onUninstall={() => setRemoving(pkg)}
              onReason={() => setInspecting(pkg)}
            />
          ))}
        </div>
      )}

      <Pagination page={current} total={visible.length} size={pageSize} onChange={setPage} />

      {updating && <UpdateDialog pkg={updating} onClose={() => setUpdating(null)} onUpdate={(archive, signal) => actions.update(updating, archive, signal)} />}
      {removing && <UninstallDialog pkg={removing} onClose={() => setRemoving(null)} onUninstall={purge => actions.uninstall(removing, purge)} />}
      {inspecting && <ReasonDialog pkg={inspecting} onClose={() => setInspecting(null)} onRestart={() => void actions.restart(inspecting)} />}
      {actions.dialogs}
    </div>
  );
}

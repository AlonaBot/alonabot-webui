import { AdminAPIError } from '@/api/client';
import type { ReleaseSummary } from '@/api/webui';
import type { useUI } from '@i18n/UI';
import type { PulseTone } from '@/ui/PulseDot';
import type { Package } from '@/api/packages';
import { compareVersions } from './versions';

/** updateCheckError 为组件和 Core 的更新检查生成本地化提示。 */
export function updateCheckError(
  error: Error | ReleaseSummary['error'] | null,
  ui: ReturnType<typeof useUI>,
  locale: string,
): string | undefined {
  if (!error) return undefined;
  if ('code' in error && error.code === 'GITHUB_TOKEN_INVALID') return ui.githubTokenInvalid;
  if ('code' in error && error.code === 'GITHUB_RATE_LIMITED') {
    const retryAt = error instanceof AdminAPIError ? error.retryAt : error.retry_at;
    if (!retryAt) return ui.githubRateLimited;
    const date = new Date(retryAt);
    const time = date.toLocaleString(locale, {
      dateStyle: date.toDateString() === new Date().toDateString() ? undefined : 'short',
      timeStyle: 'short',
    });
    return ui.githubRateLimitedUntil.replace('{time}', time);
  }
  const reason = error instanceof Error ? error.message : error.safe_message;
  return reason ? ui.updateCheckFailedReason.replace('{reason}', () => reason) : ui.updateCheckFailed;
}

/** updateVersion 优先采用 Core 已核定的随附版本，仅对远端版本比较新旧。 */
export function updateVersion(pkg: Package, remote?: string): string | undefined {
  if (pkg.available_update) return pkg.available_update;
  return remote && compareVersions(remote, pkg.Version) === 1 ? remote : undefined;
}

/** hasPackageProblem 只将已启用且非过渡态组件的故障或停止状态计入故障概况。 */
export function hasPackageProblem(pkg: Package): boolean {
  if (pkg.Uninstalled || !pkg.Enabled) return false;
  if (pkg.RuntimeState === 'WAKING' || pkg.RuntimeState === 'QUIESCING') return false;
  return pkg.State === 'Degraded' || pkg.State === 'Stopped';
}

/** PackageStatusFilter 表示已安装组件列表按运行或更新状态的筛选条件。 */
export type PackageStatusFilter = 'all' | 'running' | 'suspended' | 'disabled' | 'fault' | 'updatable';

/** PackageSortOrder 表示已安装组件列表的排序维度。 */
export type PackageSortOrder = 'status' | 'name' | 'update';

/** PackageListFilter 声明组件列表筛选与排序所需的全部上下文条件。 */
export interface PackageListFilter {
  readonly role: string;
  readonly status: PackageStatusFilter;
  readonly query: string;
  readonly order: PackageSortOrder;
  readonly busy: ReadonlySet<string>;
  readonly hasUpdate: (pkg: Package) => boolean;
  readonly displayName: (pkg: Package) => string;
}

/** packageStatusTone 计算组件当前对应的统一状态色阶。 */
export function packageStatusTone(pkg: Package): PulseTone {
  if (!pkg.Enabled) return 'off';
  if (hasPackageProblem(pkg) || pkg.RuntimeState === 'FAILED') return 'danger';
  if (pkg.RuntimeState) {
    const toneMap: Record<string, PulseTone> = {
      ACTIVE: 'running',
      WAKING: 'waking',
      QUIESCING: 'waking',
      SUSPENDED: 'idle',
      STOPPED: 'off',
    };
    return toneMap[pkg.RuntimeState] ?? 'idle';
  }
  if (pkg.State === 'Activated') return 'running';
  if (pkg.State === 'Installed') return 'idle';
  return 'danger';
}

/** matchesPackageStatus 判断组件是否命中指定的状态筛选条件。 */
export function matchesPackageStatus(
  pkg: Package,
  filter: PackageStatusFilter,
  hasUpdate: boolean,
  busy = false,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'updatable') return hasUpdate;
  const tone = packageStatusTone(pkg);
  switch (filter) {
    case 'fault':
      return !busy && tone === 'danger';
    case 'running':
      return tone === 'running' || tone === 'waking';
    case 'suspended':
      return tone === 'idle';
    case 'disabled':
      return tone === 'off';
  }
}

/** packageStatusRank 返回组件按状态排序时的优先级（故障 → 运行中 → 已休眠 → 已停用）。 */
export function packageStatusRank(pkg: Package, busy = false): number {
  const tone = packageStatusTone(pkg);
  if (!busy && tone === 'danger') return 0;
  if (tone === 'running' || tone === 'waking') return 1;
  if (tone === 'idle') return 2;
  return 3;
}

/** filterAndSortPackages 按角色、状态、关键字筛选组件，并按指定维度加名称二级排序返回新数组。 */
export function filterAndSortPackages(packages: readonly Package[], options: PackageListFilter): Package[] {
  const needle = options.query.trim().toLowerCase();
  const filtered = packages.filter(item => {
    if (options.role !== 'all' && item.Role !== options.role) return false;
    if (!matchesPackageStatus(item, options.status, options.hasUpdate(item), options.busy.has(item.ID))) return false;
    if (!needle) return true;
    return [options.displayName(item), item.ID, item.AdapterID, item.Source].some(value =>
      value?.toLowerCase().includes(needle),
    );
  });

  const byName = (a: Package, b: Package): number => options.displayName(a).localeCompare(options.displayName(b));
  const byStatus = (a: Package, b: Package): number =>
    packageStatusRank(a, options.busy.has(a.ID)) - packageStatusRank(b, options.busy.has(b.ID)) || byName(a, b);

  return [...filtered].sort((a, b) => {
    if (options.order === 'name') return byName(a, b);
    if (options.order === 'update') {
      return Number(options.hasUpdate(b)) - Number(options.hasUpdate(a)) || byStatus(a, b);
    }
    return byStatus(a, b);
  });
}

/** resolveStatus 为组件卡片和弹窗提供一致的状态颜色和文案。 */
export function resolveStatus(pkg: Package, ui: ReturnType<typeof useUI>): { tone: PulseTone; text: string } {
  const tone = packageStatusTone(pkg);
  if (!pkg.Enabled) return { tone, text: ui.stateStopped };
  if (hasPackageProblem(pkg) || pkg.RuntimeState === 'FAILED') {
    return { tone, text: pkg.RuntimeState === 'FAILED' ? ui.runtimeFAILED : ui.stateProblem };
  }
  if (pkg.RuntimeState) {
    return { tone, text: ui[`runtime${pkg.RuntimeState}`] };
  }
  if (pkg.State === 'Activated') return { tone, text: ui.stateRunning };
  if (pkg.State === 'Installed') return { tone, text: ui.stateInstalled };
  return { tone, text: pkg.State || ui.stateDegraded };
}

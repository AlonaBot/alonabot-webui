import { useSyncExternalStore } from 'react';

export type PackageActivityKind = 'install' | 'update';

export type PackageActivityStage = 'checking' | 'waiting' | 'downloading' | 'building' | 'installing' | 'done' | 'failed' | 'cancelled';

export interface PackageActivityItem {
  readonly id: string;
  readonly kind: PackageActivityKind;
  readonly name: string;
  readonly source: string;
  readonly packageID?: string;
  readonly version?: string;
  readonly stage: PackageActivityStage;
  readonly cancellable: boolean;
  readonly logs: string;
  readonly error?: string;
  readonly startedAt: number;
  readonly finishedAt?: number;
}

const listeners = new Set<() => void>();
const cancelHandlers = new Map<string, () => void>();
let sequence = 0;
let snapshot: readonly PackageActivityItem[] = [];

function emit(): void {
  for (const listener of listeners) listener();
}

function updateItems(transform: (items: readonly PackageActivityItem[]) => PackageActivityItem[]): void {
  snapshot = transform(snapshot);
  emit();
}

/** beginPackageActivity 在全局活动列表新增一条安装或更新任务并返回任务 ID。 */
export function beginPackageActivity(input: {
  kind: PackageActivityKind;
  name: string;
  source: string;
  packageID?: string;
  stage?: PackageActivityStage;
  onCancel?: () => void;
}): string {
  const id = `pkg-act-${++sequence}`;
  if (input.onCancel) cancelHandlers.set(id, input.onCancel);
  const entry: PackageActivityItem = {
    id,
    kind: input.kind,
    name: input.name,
    source: input.source,
    packageID: input.packageID,
    stage: input.stage ?? 'checking',
    cancellable: Boolean(input.onCancel),
    logs: '',
    startedAt: Date.now(),
  };
  updateItems(items => [entry, ...items].slice(0, 20));
  return id;
}

/** cancelPackageActivity 中断指定运行中的任务，并触发对应的请求中止或 Core 后台任务取消。 */
export function cancelPackageActivity(id: string): void {
  const handler = cancelHandlers.get(id);
  cancelHandlers.delete(id);
  updateItems(items =>
    items.map(item =>
      item.id === id && item.stage !== 'done' && item.stage !== 'failed' && item.stage !== 'cancelled'
        ? { ...item, stage: 'cancelled', cancellable: false, finishedAt: Date.now() }
        : item,
    ),
  );
  handler?.();
}

/** updatePackageActivity 更新进行中任务的组件名称、版本或阶段状态。 */
export function updatePackageActivity(
  id: string,
  patch: Partial<Pick<PackageActivityItem, 'name' | 'packageID' | 'version' | 'stage'>>,
): void {
  updateItems(items =>
    items.map(item => (item.id === id && item.stage !== 'cancelled' ? { ...item, ...patch } : item)),
  );
}

/** setPackageActivityLog 写入最新的源码构建或安装输出日志。 */
export function setPackageActivityLog(id: string, logs: string): void {
  updateItems(items =>
    items.map(item =>
      item.id === id
        ? { ...item, logs, stage: item.stage === 'checking' ? 'building' : item.stage }
        : item,
    ),
  );
}

/** finishPackageActivity 将任务标记为完成、失败或已取消。 */
export function finishPackageActivity(
  id: string,
  result: { packageID?: string; name?: string; version?: string; error?: string; cancelled?: boolean },
): void {
  cancelHandlers.delete(id);
  updateItems(items =>
    items.map(item => {
      if (item.id !== id) return item;
      const cancelled = result.cancelled === true || item.stage === 'cancelled';
      return {
        ...item,
        packageID: result.packageID ?? item.packageID,
        name: result.name ?? item.name,
        version: result.version ?? item.version,
        error: cancelled ? undefined : result.error,
        cancellable: false,
        stage: cancelled ? 'cancelled' : result.error ? 'failed' : 'done',
        finishedAt: item.finishedAt ?? Date.now(),
      };
    }),
  );
}

/** dismissPackageActivity 从悬浮进度列表中移除指定条目（如用户取消或手动关闭）。 */
export function dismissPackageActivity(id: string): void {
  cancelHandlers.delete(id);
  updateItems(items => items.filter(item => item.id !== id));
}

/** clearFinishedPackageActivities 清除全部已完成、失败或已取消的条目，保留仍在进行中的任务。 */
export function clearFinishedPackageActivities(): void {
  updateItems(items => items.filter(item => item.stage !== 'done' && item.stage !== 'failed' && item.stage !== 'cancelled'));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** getPackageActivitiesSnapshot 返回当前全局安装/更新任务列表的只读快照。 */
export function getPackageActivitiesSnapshot(): readonly PackageActivityItem[] {
  return snapshot;
}

/** usePackageActivities 订阅全局组件下载、构建与安装进度。 */
export function usePackageActivities(): readonly PackageActivityItem[] {
  return useSyncExternalStore(subscribe, getPackageActivitiesSnapshot, getPackageActivitiesSnapshot);
}

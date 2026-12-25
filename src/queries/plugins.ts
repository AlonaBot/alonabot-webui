import { useRef } from 'react';
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { listInstances } from '../api/instances';
import { getCoreTelemetry, type CoreTelemetry, type TelemetryWindow } from '../api/telemetry';
import { getPluginSleepPolicy, type Package } from '../api/packages';
import { getLatestRelease, getLatestReleases, getStatistics, getStore, type LatestRelease, type ReleaseSummary, type Statistics, type StatisticsRange, type StoreQueryInput } from '../api/webui';
import { repository } from '../features/plugins/versions';

/** 小时统计；总览与插件卡片的活跃度共用，每分钟后台刷新一次，切换时间范围时保留旧值避免页面坍塌。 */
export function useStatistics(range: StatisticsRange): UseQueryResult<Statistics> {
  return useQuery({
    queryKey: ['statistics', range],
    queryFn: () => getStatistics(range),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

/** 账号列表；平台断线和恢复不经过本页操作，定时读取才能看到。 */
export function useInstances() {
  return useQuery({ queryKey: ['instances'], queryFn: listInstances, refetchInterval: 5000 });
}

export function useCoreLatestRelease(enabled = true): UseQueryResult<LatestRelease | null> {
  return useQuery({ queryKey: ['core-latest-release'], queryFn: () => getLatestRelease('AlonaBot/AlonaBot'), enabled, throwOnError: false, refetchOnMount: false });
}

export function useCoreTelemetry(windowSize: TelemetryWindow, enabled = true): UseQueryResult<CoreTelemetry> {
  const lastWindow = useRef(windowSize);
  return useQuery<CoreTelemetry>({
    queryKey: ['core-telemetry', windowSize],
    queryFn: async ({ queryKey, client }) => {
      const previous = lastWindow.current === windowSize ? client.getQueryData<CoreTelemetry>(queryKey) : undefined;
      const result = await readTelemetry(windowSize, previous);
      lastWindow.current = windowSize;
      return result;
    },
    enabled,
    ...(lastWindow.current !== windowSize ? { staleTime: 0 } : {}),
    refetchInterval: 5000,
    placeholderData: keepPreviousData,
  });
}

async function readTelemetry(windowSize: TelemetryWindow, previous?: CoreTelemetry): Promise<CoreTelemetry> {
  const since = previous?.history.at(-1)?.ts;
  const next = await getCoreTelemetry(windowSize, since);
  if (!previous || !since) return next;
  // Core 每个样本对应一个历史点。时间倒退、缺点或换进程时重新对齐整个窗口。
  let last = Date.parse(since);
  if (next.core.started_at !== previous.core.started_at || next.core.pid !== previous.core.pid) {
    return getCoreTelemetry(windowSize);
  }
  for (const point of next.history) {
    const time = Date.parse(point.ts);
    if (time <= last || time - last > next.interval_seconds * 1000) return getCoreTelemetry(windowSize);
    last = time;
  }
  if (last !== Date.parse(next.sampled_at)) return getCoreTelemetry(windowSize);
  const cutoff = Date.parse(next.sampled_at) - Number.parseInt(windowSize, 10) * 60_000;
  return { ...next, history: [...previous.history, ...next.history].filter(point => Date.parse(point.ts) >= cutoff) };
}

/** 组件的休眠策略与手动休眠资格；策略可在详情页修改，每次挂载都重新读取。 */
export function useSleepPolicy(id: string) {
  return useQuery({ queryKey: ['sleep-policy', id], queryFn: () => getPluginSleepPolicy(id), staleTime: 0 });
}

function releaseIndex({ releases }: Awaited<ReturnType<typeof getLatestReleases>>): Map<string, ReleaseSummary> {
  return new Map(Object.entries(releases)
    .filter(([, entry]) => entry.error?.code !== 'NOT_FOUND')
    .map(([repo, entry]) => [repo.toLowerCase(), entry]));
}

/** 随附更新优先，其他组件共用按仓库名索引的版本摘要。 */
export function useLatestReleases(packages: readonly Package[]): (pkg: Package) => {
  version?: string;
  error?: Error | ReleaseSummary['error'];
} | undefined {
  const query = useQuery({
    queryKey: ['latest-releases'],
    queryFn: getLatestReleases,
    select: releaseIndex,
    enabled: packages.some(pkg => !pkg.available_update && repository(pkg.Source)),
    staleTime: 10 * 60_000,
    throwOnError: false,
  });
  return (pkg: Package) => {
    const repo = repository(pkg.Source);
    if (!repo || pkg.available_update) return undefined;
    const entry = query.data?.get(repo.toLowerCase());
    return { version: entry?.version, error: query.error ?? entry?.error };
  };
}

// 已按某个刷新令牌读取过远端的插件源；同一令牌下的筛选、搜索与翻页只在后台快照上进行。
const refreshed = new Set<string>();

/**
 * 商店分页；切换筛选与翻页时保留上一页内容，避免整块换成加载文本。
 * refreshToken 每次进入商店或点刷新时更换，该令牌下对每个源的第一次请求读取远端。
 */
export function useStore(
  input: Omit<StoreQueryInput, 'refresh'>,
  refreshToken: number,
) {
  return useQuery({
    queryKey: ['store', input, refreshToken],
    queryFn: () => {
      const key = `${refreshToken}|${input.source}|${input.mirror}`;
      const refresh = !refreshed.has(key);
      refreshed.add(key);
      return getStore({ ...input, refresh });
    },
    enabled: input.source !== '',
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

import { keepPreviousData, useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { listInstances } from '../api/instances';
import { getPluginSleepPolicy, type Package } from '../api/packages';
import { getLatestRelease, getStatistics, getStore, type Statistics, type StatisticsRange, type StoreQueryInput } from '../api/webui';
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

/** 组件的休眠策略与手动休眠资格；策略可在详情页修改，每次挂载都重新读取。 */
export function useSleepPolicy(id: string) {
  return useQuery({ queryKey: ['sleep-policy', id], queryFn: () => getPluginSleepPolicy(id), staleTime: 0 });
}

/**
 * 仅为没有随附更新的组件查询 GitHub 最新 Release。结果按仓库缓存 10 分钟；
 * 单个仓库失败只影响该卡片的「检查更新失败」提示。
 */
export function useLatestReleases(packages: readonly Package[]) {
  const repos = [...new Set(packages.filter(pkg => !pkg.available_update).map(item => repository(item.Source)).filter((repo): repo is string => repo !== null))];
  const results = useQueries({
    queries: repos.map(repo => ({
      queryKey: ['latest-release', repo.toLowerCase()],
      queryFn: () => getLatestRelease(repo),
      staleTime: 10 * 60_000,
      throwOnError: false,
    })),
  });
  return new Map(repos.map((repo, i) => [repo.toLowerCase(), results[i]]));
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

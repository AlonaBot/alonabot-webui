import { useQuery } from '@tanstack/react-query';
import { listPackages, type Package } from '../api/packages';

export const packagesKey = ['packages'] as const;

export const packagesQuery = { queryKey: packagesKey, queryFn: listPackages };

export interface PackagesQueryOptions {
  readonly statusID?: string | null;
  readonly throwOnError?: boolean;
}

/** 已安装组件列表；安装、更新、卸载成功后由 client.ts 统一失效。 */
export function usePackages(options?: PackagesQueryOptions) {
  return useQuery({
    ...packagesQuery,
    refetchInterval: options?.statusID
      ? query => query.state.data?.some(pkg => pkg.ID === options.statusID && !pkg.Uninstalled) ? 5000 : false
      : false,
    ...(options?.throwOnError !== undefined ? { throwOnError: options.throwOnError } : {}),
  });
}

/** 侧栏与搜索用：已安装且未卸载的组件。 */
export function installed(packages: readonly Package[] | undefined): Package[] {
  return (packages ?? []).filter(item => !item.Uninstalled);
}

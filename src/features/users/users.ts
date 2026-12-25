import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { getCoreAdmins, getCoreDenies } from '../../api/policies';
import { listSeenUsers, type SeenUser } from '../../api/webui';

export interface MergedUser extends SeenUser {
  admin: boolean;
  denied: boolean;
  adapter: string;
}

export const usersQueryKey = ['users'] as const;

export interface UsersQueryOptions {
  readonly enabled?: boolean;
  readonly throwOnError?: boolean;
}

/** loadUsers 并行拉取已见用户、管理员与禁用名单并合并为统一视图。 */
export async function loadUsers(): Promise<MergedUser[]> {
  const [seen, admins, denies] = await Promise.all([listSeenUsers(), getCoreAdmins(), getCoreDenies()]);
  return mergeUsers(seen, admins, denies.users);
}

/** mergeUsers 按用户标识合并角色与封禁状态并按字典序稳定排序。 */
export function mergeUsers(seen: SeenUser[], admins: string[], denied: string[]): MergedUser[] {
  const users = new Map(seen.map(user => [user.user, user]));
  for (const user of [...admins, ...denied]) {
    if (!users.has(user)) {
      users.set(user, { user, display_name: '', first_seen_at: '', last_seen_at: '' });
    }
  }
  return [...users.values()]
    .map(user => ({
      ...user,
      admin: admins.includes(user.user),
      denied: denied.includes(user.user),
      adapter: user.user.split(':')[0],
    }))
    .sort((a, b) => a.user.localeCompare(b.user));
}

/** useUsers 共享并缓存用户列表，避免权限子标签切换与刷新时反复闪烁。 */
export function useUsers(options?: UsersQueryOptions): UseQueryResult<MergedUser[]> {
  return useQuery({
    queryKey: usersQueryKey,
    queryFn: loadUsers,
    placeholderData: keepPreviousData,
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
    ...(options?.throwOnError !== undefined ? { throwOnError: options.throwOnError } : {}),
  });
}

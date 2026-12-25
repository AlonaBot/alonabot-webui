import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { getToolPolicies, type ToolPolicy } from '../api/policies';

export const toolPoliciesKey = ['tool-policies'] as const;

/** useToolPolicies 读取全局权限页和配置文件共同使用的工具目录。 */
export function useToolPolicies(enabled = true): UseQueryResult<{ policies: ToolPolicy[] }> {
  return useQuery({ queryKey: toolPoliciesKey, queryFn: getToolPolicies, enabled, staleTime: 0 });
}

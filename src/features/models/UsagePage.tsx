import type { JSX } from 'react';
import { installed, usePackages } from '@/queries/packages';
import { UsageStatisticsView } from './UsageStatisticsView';

/**
 * 模型用量独立一级页面：数据来自 Core 全局用量统计接口，不强依赖是否安装 Agent 组件；
 * 若已安装 Agent，则传入其 ID 以补充提供商与模型筛选候选。
 */
export function UsagePage(): JSX.Element {
  const packages = usePackages({ throwOnError: false });
  const agent = installed(packages.data).find(item => item.Role === 'agent');
  return <UsageStatisticsView agentID={agent?.ID} />;
}

import type { ToolPolicy, ToolIdentity, ToolPolicyValue } from '../api/policies';
import type { Package } from '../api/packages';
import type { ProfileToolPolicy } from '../api/profiles';

type ToolPolicyState = ToolPolicyValue | 'unavailable' | 'profile-disabled' | 'operation-default' | null;

/** canWriteToolPolicy 按全局或普通配置文件写入入口的目标约束判断可编辑性。 */
export function canWriteToolPolicy(
  component: Pick<Package, 'Role' | 'Uninstalled'> | undefined,
  service: string,
  identity?: ToolIdentity,
): boolean {
  if (!component || component.Uninstalled || !service) return false;
  if (!identity) return true;
  if (component.Role !== 'plugin' && component.Role !== 'agent') return false;
  return identity === 'operation' || /^[a-z][a-z0-9_.]{0,63}$/.test(service);
}

export function toolPolicyState(
  component: Pick<Package, 'Enabled' | 'Uninstalled'> | undefined,
  profileEnabled: boolean,
  override: ToolPolicyValue,
  inherited: ToolPolicyValue | null,
  operationDefaultMayDiffer: boolean,
): ToolPolicyState {
  if (!component?.Enabled || component.Uninstalled) return 'unavailable';
  if (!profileEnabled) return 'profile-disabled';
  if (override !== 'inherit') return override;
  return operationDefaultMayDiffer ? 'operation-default' : inherited;
}

export function matchesToolPolicy(state: ToolPolicyState, filter: string): boolean {
  if (!filter) return true;
  if (state === 'profile-disabled') return filter === 'deny';
  // 操作的声明缺省值只可能是允许或确认。
  if (state === 'operation-default') return filter === 'allow' || filter === 'confirm';
  return state === filter;
}

export interface ProfileToolRow {
  key: string;
  pluginID: string;
  service: string;
  identities: readonly ToolIdentity[];
  globalPolicy: ToolPolicyValue | null;
  operationDefaultMayDiffer: boolean;
  override: ToolPolicyValue;
  effect: ToolPolicy['effect'];
}

function profileToolKey(item: ProfileToolPolicy): string {
  return item.operation ? `operation:${item.operation.plugin_id}/${item.operation.name}` : `tool:${item.tool}`;
}

/** profileToolUpdate 保留配置文件目标的原始工具或操作身份。 */
export function profileToolUpdate(
  pluginID: string,
  service: string,
  identity: ToolIdentity,
  policy: ToolPolicyValue,
): ProfileToolPolicy {
  return identity === 'operation'
    ? { operation: { plugin_id: pluginID, name: service }, policy }
    : { tool: `${pluginID}/${service}`, policy };
}

/** buildProfileToolRows 合并工具目录和覆盖，保留当前目录已无对应声明的历史覆盖。 */
export function buildProfileToolRows(
  directory: ToolPolicy[],
  saved: ProfileToolPolicy[],
  isDefault: boolean,
): ProfileToolRow[] {
  if (isDefault) {
    return directory.map(entry => ({
      key: `${entry.plugin_id}/${entry.service}`,
      pluginID: entry.plugin_id,
      service: entry.service,
      identities: entry.identities,
      globalPolicy: entry.default === 'inherit' ? null : entry.default,
      operationDefaultMayDiffer: entry.identities.length > 1,
      override: entry.override,
      effect: entry.effect,
    }));
  }

  const directoryByName = new Map(directory.map(entry => [`${entry.plugin_id}/${entry.service}`, entry]));
  const targets = new Map(saved.map(item => [profileToolKey(item), item]));
  for (const entry of directory) {
    for (const identity of entry.identities) {
      const target = profileToolUpdate(entry.plugin_id, entry.service, identity, 'inherit');
      const key = profileToolKey(target);
      if (!targets.has(key)) targets.set(key, target);
    }
  }

  return [...targets].sort(([a], [b]) => a.localeCompare(b)).map(([key, target]) => {
    const identity = target.operation ? 'operation' : 'tool';
    const slash = target.tool?.indexOf('/') ?? -1;
    const pluginID = target.operation ? target.operation.plugin_id : target.tool.slice(0, slash);
    const service = target.operation ? target.operation.name : target.tool.slice(slash + 1);
    const entry = directoryByName.get(`${pluginID}/${service}`);
    const declared = entry && entry.identities.includes(identity) ? entry : undefined;
    const shared = declared?.identities.length === 2;
    // 同名时目录只提供工具的缺省值，操作独立执行，仍可继承同一全局覆盖。
    const declaredDefault = declared && !(identity === 'operation' && shared)
      ? declared.default
      : 'inherit';
    const globalPolicy = entry && entry.override !== 'inherit' ? entry.override : declaredDefault;
    return {
      key,
      pluginID,
      service,
      identities: [identity],
      globalPolicy: globalPolicy === 'inherit' ? null : globalPolicy,
      operationDefaultMayDiffer: identity === 'operation' && !!shared && globalPolicy === 'inherit',
      override: target.policy,
      effect: declared && !(identity === 'tool' && shared) ? declared.effect : 'unspecified',
    };
  });
}

import type {
  CommandPermission,
  EffectiveToolPolicy,
  ToolDefaultPolicyValue,
  ToolIdentity,
  ToolPolicy,
  ToolPolicyValue,
} from '@/api/policies';
import type { Package } from '@/api/packages';
import type { ProfileAssignments, ProfileToolPolicy } from '@/api/profiles';

export type ToolPolicyState = EffectiveToolPolicy | 'unavailable' | 'profile-disabled' | 'operation-default' | null;

/** normalizeEffectiveToolPolicy 将原始默认策略值收敛为有效策略，未声明或旧版 inherit 一律返回 null。 */
export function normalizeEffectiveToolPolicy(
  value: ToolDefaultPolicyValue | null | undefined,
): EffectiveToolPolicy | null {
  if (value === 'allow' || value === 'confirm' || value === 'deny') return value;
  return null;
}

/** resolveEffectiveToolPolicy 根据显式覆盖与默认策略计算当前实际生效策略。 */
export function resolveEffectiveToolPolicy(
  override: ToolPolicyValue,
  fallback: ToolDefaultPolicyValue | null | undefined,
): EffectiveToolPolicy | null {
  if (override !== 'inherit') return override;
  return normalizeEffectiveToolPolicy(fallback);
}

/** canWriteToolPolicy 按全局或普通配置文件写入入口的目标约束判断可编辑性。 */
export function canWriteToolPolicy(
  component: Pick<Package, 'Role' | 'Uninstalled'> | undefined,
  service: string,
  identity?: ToolIdentity,
): boolean {
  if (!component || component.Uninstalled || !service) return false;
  if (component.Role === 'adapter') return identity !== 'tool';
  if (!identity) return true;
  if (component.Role !== 'plugin' && component.Role !== 'agent') return false;
  return identity === 'operation' || /^[a-z][a-z0-9_.]{0,63}$/.test(service);
}

/** toolPolicyState 计算工具条目在当前组件与 Profile 状态下的生效状态。 */
export function toolPolicyState(
  component: Pick<Package, 'Enabled' | 'Uninstalled'> | undefined,
  profileEnabled: boolean,
  override: ToolPolicyValue,
  inherited: ToolDefaultPolicyValue | null,
  operationDefaultMayDiffer: boolean,
): ToolPolicyState {
  if (!component?.Enabled || component.Uninstalled) return 'unavailable';
  if (!profileEnabled) return 'profile-disabled';
  if (override !== 'inherit') return override;
  const effective = normalizeEffectiveToolPolicy(inherited);
  if (effective === null) return operationDefaultMayDiffer ? 'operation-default' : null;
  return operationDefaultMayDiffer ? 'operation-default' : effective;
}

export interface ToolPolicyRow {
  readonly tool: ToolPolicy;
  readonly adapterAction: boolean;
  readonly declaredDefault: EffectiveToolPolicy | null;
  readonly effective: EffectiveToolPolicy | null;
  readonly writable: boolean;
  readonly state: ToolPolicyState;
}

/** describeToolPolicy 计算全局工具条目的默认值、生效策略与可编辑性。 */
export function describeToolPolicy(tool: ToolPolicy, component: Package | undefined): ToolPolicyRow {
  return {
    tool,
    adapterAction: component?.Role === 'adapter',
    declaredDefault: normalizeEffectiveToolPolicy(tool.default),
    effective: resolveEffectiveToolPolicy(tool.override, tool.default),
    writable: canWriteToolPolicy(component, tool.service),
    state: toolPolicyState(component, true, tool.override, tool.default, tool.identities.length > 1),
  };
}

/** matchesToolPolicy 按筛选值匹配工具的实际生效状态。 */
export function matchesToolPolicy(state: ToolPolicyState, filter: string): boolean {
  if (!filter) return true;
  if (filter === 'undeclared') return state === null || state === 'unavailable';
  if (state === 'profile-disabled') return filter === 'deny';
  // 操作的声明缺省值只可能是允许或确认。
  if (state === 'operation-default') return filter === 'allow' || filter === 'confirm';
  return state === filter;
}

export interface ProfileToolRow {
  description?: string;
  key: string;
  pluginID: string;
  service: string;
  identities: readonly ToolIdentity[];
  globalPolicy: EffectiveToolPolicy | null;
  operationDefaultMayDiffer: boolean;
  override: ToolPolicyValue;
  effect: ToolPolicy['effect'];
  permissions: string[] | null;
  declaredPermission?: CommandPermission;
  effectivePermission: CommandPermission;
}

const ANYONE_PERMISSION: CommandPermission = { anyone: true };

/** resolveToolEffectivePermission 返回工具生效的用户权限树（缺省为所有人）。 */
export function resolveToolEffectivePermission(tool?: Pick<ToolPolicy, 'effective_permission' | 'declared_permission' | 'permissions'>): CommandPermission {
  if (tool?.effective_permission) return tool.effective_permission;
  if (tool?.permissions && tool.permissions.length > 0) {
    return tool.permissions.length === 1
      ? { user: tool.permissions[0] }
      : { any: { children: tool.permissions.map(user => ({ user })) } };
  }
  return tool?.declared_permission ?? ANYONE_PERMISSION;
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
      description: entry.description,
      identities: entry.identities,
      globalPolicy: normalizeEffectiveToolPolicy(entry.default),
      operationDefaultMayDiffer: entry.identities.length > 1,
      override: entry.override,
      effect: entry.effect,
      permissions: entry.permissions ?? null,
      declaredPermission: entry.declared_permission,
      effectivePermission: resolveToolEffectivePermission(entry),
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
      ? normalizeEffectiveToolPolicy(declared.default)
      : null;
    const globalPolicy = entry && entry.override !== 'inherit' ? entry.override : declaredDefault;
    return {
      key,
      pluginID,
      service,
      description: declared?.description,
      identities: [identity],
      globalPolicy,
      operationDefaultMayDiffer: identity === 'operation' && !!shared && globalPolicy === null,
      override: target.policy,
      effect: declared && !(identity === 'tool' && shared) ? declared.effect : 'unspecified',
      permissions: entry?.permissions ?? null,
      declaredPermission: entry?.declared_permission,
      effectivePermission: resolveToolEffectivePermission(entry),
    };
  });
}

/** boundProfileAdapters 推导非默认配置文件绑定的平台类型集合；默认或未绑定范围时返回空集合。 */
export function boundProfileAdapters(
  profileID: string,
  assignments: ProfileAssignments | undefined,
  instances: readonly { readonly instance_id: string; readonly adapter_id: string }[],
): ReadonlySet<string> {
  if (profileID === 'default' || !assignments) return new Set();
  const adapterByInstance = new Map(instances.map(item => [item.instance_id, item.adapter_id]));
  const adapters = new Set<string>();
  for (const [instanceID, assigned] of Object.entries(assignments.instances)) {
    if (assigned !== profileID) continue;
    const adapterID = adapterByInstance.get(instanceID);
    if (adapterID) adapters.add(adapterID);
  }
  for (const entry of assignments.sessions) {
    if (entry.profile !== profileID) continue;
    const colon = entry.session.indexOf(':');
    if (colon <= 0) continue;
    const adapterID = adapterByInstance.get(entry.session.slice(0, colon));
    if (adapterID) adapters.add(adapterID);
  }
  return adapters;
}

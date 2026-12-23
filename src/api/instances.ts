// 适配器实例（机器人账号）。
import { jsonBody, request } from './client';
import { encodeSecretPath, type ConfigDiagnostics } from './config';

// ----------------------------------------------------------------------------
// Adapter 实例管理 API
// ----------------------------------------------------------------------------

/** 读取 Adapter 实例配置 Schema。 */
export async function getInstanceSchema(adapterID: string): Promise<unknown> {
  return request<unknown>(`/api/v2/adapters/${encodeURIComponent(adapterID)}/instance-schema`);
}

/** 读取指定 Adapter 实例的脱敏配置（凭证形如 {$secret_set:true}）。 */
export async function getInstanceConfig(
  adapterID: string,
  instanceID: string,
): Promise<ConfigDiagnostics & { config: Record<string, unknown> }> {
  return request<ConfigDiagnostics & { config: Record<string, unknown> }>(
    `/api/v2/adapters/${encodeURIComponent(adapterID)}/instances/${encodeURIComponent(instanceID)}`,
  );
}

/** 整体替换账号配置；省略的 secret 字段由 Core 保留原值。 */
export async function updateInstanceConfig(adapterID: string, instanceID: string, config: Record<string, unknown>): Promise<void> {
  await request<void>(`/api/v2/adapters/${encodeURIComponent(adapterID)}/instances/${encodeURIComponent(instanceID)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ config }),
  });
}

/** 读取账号配置中已保存的密钥；未开启直接查看时须提交管理令牌。 */
export function revealInstanceSecret(adapterID: string, instanceID: string, path: string[], token?: string): Promise<{ value: string }> {
  return request<{ value: string }>(
    `/api/v2/adapters/${encodeURIComponent(adapterID)}/instances/${encodeURIComponent(instanceID)}/secrets/${encodeURIComponent(encodeSecretPath(path))}/reveal`,
    jsonBody({ token }),
  );
}

/** 创建 Adapter 实例。 */
export async function createInstance(input: {
  package_id: string;
  instance_id: string;
  config: Record<string, unknown>;
  confirm?: boolean;
}): Promise<void> {
  await request<void>('/api/v2/adapter/instances/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      package_id: input.package_id,
      instance_id: input.instance_id,
      config: input.config,
      confirm: input.confirm ?? false,
    }),
  });
}

/** 启停或删除指定 Adapter 实例。 */
export async function changeInstance(action: 'start' | 'stop' | 'delete', instanceID: string): Promise<void> {
  await request<void>(`/api/v2/adapter/instances/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      instance_id: instanceID,
    }),
  });
}

export type AdapterInstance = {
  instance_id: string;
  adapter_id: string;
  package_id: string;
  /** 所属适配器组件的状态；被停用或卸载时账号保留但不会运行。 */
  package_state?: 'enabled' | 'disabled' | 'not_installed';
  /** reconnecting 表示账号仍在运行，适配器正在恢复平台连接。 */
  state: 'running' | 'reconnecting' | 'stopped' | 'failed';
  /** 重连或失败的原因，其余状态为空。 */
  safe_error: string;
  default: boolean;
};

/** listInstances 读取 Core 持久配置中的账号及当前运行状态。 */
export async function listInstances(): Promise<AdapterInstance[]> {
  const result = await request<{ instances: AdapterInstance[] }>('/api/v2/adapter/instances');
  return result.instances;
}

export async function pruneInstanceConfig(adapterID: string, instanceID: string): Promise<void> {
  await request<void>(
    `/api/v2/adapters/${encodeURIComponent(adapterID)}/instances/${encodeURIComponent(instanceID)}/prune`,
    {
      method: 'POST',
    },
  );
}

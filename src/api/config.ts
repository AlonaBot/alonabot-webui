// 插件、实例与 Core 的配置快照、密钥与动态选项。
import { AdminAPIError, request } from './client';

export type ConfigOption = { value: string; label: string; description?: string };

export type OptionsPage = { options: ConfigOption[]; more: boolean };

export type Correction = { path: string; reason: 'converted' | 'reset' | 'removed'; original?: unknown };

export type ConfigDiagnostics = { corrections: Correction[]; unknown: string[] };

/** ConfigOperation 保留原操作身份、实际应用结果与可公开的错误。 */
export interface ConfigOperation {
  readonly operation_id: string;
  readonly state: 'preparing' | 'prepared' | 'applying' | 'restarting' | 'applied' | 'failed' | 'unknown';
  readonly mode: 'none' | 'hot' | 'restart' | '';
  readonly revision: number;
  readonly changed_paths: readonly string[];
  readonly error_message?: string;
}

/** ConfigApplyError 携带已保存配置的应用结果。 */
export class ConfigApplyError extends Error {
  constructor(readonly operation: ConfigOperation) {
    super(operation.error_message ?? operation.state);
    this.name = 'ConfigApplyError';
  }
}

export interface PendingConfig {
  readonly base_generation: string;
  readonly base_revision: number;
  readonly config: Record<string, unknown>;
  readonly operation?: ConfigOperation;
}

export interface PluginConfig extends ConfigDiagnostics {
  active_generation: string;
  active_revision: number;
  active: Record<string, unknown>;
  pending: PendingConfig | null;
  schema: unknown;
  i18n: Record<string, Record<string, unknown>>;
  messages: Record<string, Record<string, unknown>>;
}

// ----------------------------------------------------------------------------
// 插件配置与诊断 API
// ----------------------------------------------------------------------------

export async function getPluginConfig(id: string): Promise<PluginConfig> {
  return request<PluginConfig>(`/api/v2/plugins/${encodeURIComponent(id)}/config`);
}

export async function patchPluginConfig(
  id: string,
  baseGeneration: string,
  patch: Record<string, unknown>,
  baseRevision: number,
): Promise<PendingConfig> {
  const saved = await request<PendingConfig>(`/api/v2/plugins/${encodeURIComponent(id)}/config/pending`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ base_generation: baseGeneration, base_revision: baseRevision, patch }),
  });
  if (saved.operation && (saved.operation.state !== 'applied' || saved.operation.error_message)) throw new ConfigApplyError(saved.operation);
  return saved;
}

export function getConfigOperation(id: string, operationID: string): Promise<ConfigOperation> {
  return request<ConfigOperation>(`/api/v2/plugins/${encodeURIComponent(id)}/config/operations/${encodeURIComponent(operationID)}`);
}

/** 应用 Pending；连接中断时核对同一操作，避免重复执行组件回调。 */
export async function applyPluginConfig(id: string, pluginConfig: PluginConfig): Promise<ConfigOperation> {
  const operationID = crypto.randomUUID();
  try {
    return await request<ConfigOperation>(`/api/v2/plugins/${encodeURIComponent(id)}/config/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation_id: operationID, base_generation: pluginConfig.active_generation, base_revision: pluginConfig.active_revision }),
    });
  } catch (error) {
    if (error instanceof AdminAPIError) throw error;
    try {
      return await getConfigOperation(id, operationID);
    } catch (statusError) {
      throw new AggregateError(
        [error, statusError],
        `Could not confirm configuration operation ${operationID}: ${String(error)}; ${String(statusError)}`,
      );
    }
  }
}

export async function discardPluginConfig(id: string): Promise<void> {
  await request<void>(`/api/v2/plugins/${encodeURIComponent(id)}/config/pending`, {
    method: 'DELETE',
  });
}

export async function prunePluginConfig(id: string): Promise<PendingConfig> {
  return request<PendingConfig>(`/api/v2/plugins/${encodeURIComponent(id)}/config/prune`, {
    method: 'POST',
  });
}

/** 将实际值路径逐段将 ~ 转成 ~0、. 转成 ~1 后用点连接。数组下标占一段（§12.2）。 */
export function encodeSecretPath(segments: (string | number)[]): string {
  return segments.map(s => String(s).replace(/~/g, '~0').replace(/\./g, '~1')).join('.');
}

/** 读取组件配置中已保存的密钥；未开启直接查看时须提交管理令牌。 */
export async function revealPluginSecret(id: string, path: string, token?: string): Promise<{ value: string }> {
  return request<{ value: string }>(`/api/v2/secrets/${encodeURIComponent(id)}/${encodeURIComponent(path)}/reveal`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
  });
}

// ----------------------------------------------------------------------------
// 选项查询与示例 API
// ----------------------------------------------------------------------------

export async function listConfigOptions(
  id: string,
  path: string,
  q: string,
  locale: string,
): Promise<OptionsPage> {
  const query = new URLSearchParams({ path, q });
  return request<OptionsPage>(`/api/v2/plugins/${encodeURIComponent(id)}/config/options?${query.toString()}`, {
    headers: { 'Accept-Language': locale },
  });
}

export async function resolveConfigOptions(
  id: string,
  path: string,
  values: string[],
  locale: string,
): Promise<OptionsPage> {
  return request<OptionsPage>(`/api/v2/plugins/${encodeURIComponent(id)}/config/options/resolve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept-Language': locale,
    },
    body: JSON.stringify({ path, values }),
  });
}

export async function listInstanceOptions(
  adapterID: string,
  instanceID: string,
  path: string,
  q: string,
  locale: string,
): Promise<OptionsPage> {
  const query = new URLSearchParams({ path, q });
  return request<OptionsPage>(
    `/api/v2/adapters/${encodeURIComponent(adapterID)}/instances/${encodeURIComponent(instanceID)}/options?${query.toString()}`,
    {
      headers: { 'Accept-Language': locale },
    },
  );
}

export async function resolveInstanceOptions(
  adapterID: string,
  instanceID: string,
  path: string,
  values: string[],
  locale: string,
): Promise<OptionsPage> {
  return request<OptionsPage>(
    `/api/v2/adapters/${encodeURIComponent(adapterID)}/instances/${encodeURIComponent(instanceID)}/options/resolve`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': locale,
      },
      body: JSON.stringify({ path, values }),
    },
  );
}

function buildFilterParams(params: URLSearchParams, filter: Record<string, string>): void {
  for (const [k, v] of Object.entries(filter)) {
    params.set(`filter[${k}]`, v);
  }
}

export async function listCoreOptions(
  source: 'core.chats' | 'core.adapter_instances',
  q: string,
  filter: Record<string, string>,
  locale: string,
): Promise<OptionsPage> {
  const params = new URLSearchParams({ q });
  buildFilterParams(params, filter);
  return request<OptionsPage>(`/api/v2/core/options/${encodeURIComponent(source)}?${params.toString()}`, {
    headers: { 'Accept-Language': locale },
  });
}

export async function resolveCoreOptions(
  source: 'core.chats' | 'core.adapter_instances',
  values: string[],
  filter: Record<string, string>,
  locale: string,
): Promise<OptionsPage> {
  const params = new URLSearchParams();
  buildFilterParams(params, filter);
  const qs = params.toString();
  const url = `/api/v2/core/options/${encodeURIComponent(source)}/resolve${qs ? `?${qs}` : ''}`;
  return request<OptionsPage>(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept-Language': locale,
    },
    body: JSON.stringify({ values }),
  });
}

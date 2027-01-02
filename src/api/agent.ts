// 官方 Agent 的模型发现、能力、测试与用量。
import { request } from './client';

// ----------------------------------------------------------------------------
// Agent 模型管理路由 API
// ----------------------------------------------------------------------------

export type ModelDiscoveryInput =
  | { provider: string }
  | { protocol: string; base_url: string; api_key?: string };

export interface ProviderKeyResult {
  key_index: number;
  ok: boolean;
  duration_ms: number;
  description?: string;
}

export async function testProviderKeys(
  id: string,
  input: { provider: string; model?: string; key_index?: number },
): Promise<{ model: string; results: ProviderKeyResult[] }> {
  return request(`/plugins/${encodeURIComponent(id)}/providers/keys/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export type DiscoveredModel = {
  id: string;
  type: string;
};

/** discoverAgentModels 调用 Agent 的 POST discover 路由发现远端可用模型；signal 用于放弃等待。 */
export async function discoverAgentModels(
  id: string,
  input: ModelDiscoveryInput,
  signal?: AbortSignal,
): Promise<{ models: DiscoveredModel[]; description?: string }> {
  return request<{ models: DiscoveredModel[]; description?: string }>(
    `/plugins/${encodeURIComponent(id)}/models/discover`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    },
  );
}

/** testAgentModel 调用 Agent 的 POST test 路由测试 Active 模型。 */
export async function testAgentModel(
  id: string,
  model: string,
): Promise<{ ok: boolean; duration_ms: number; description?: string }> {
  return request<{ ok: boolean; duration_ms: number; description?: string }>(
    `/plugins/${encodeURIComponent(id)}/models/test`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    },
  );
}

export interface ModelCapability {
  name: string;
  provider: string;
  model: string;
  context_window: { value: number };
  max_output_tokens: { value: number };
  input_modalities: { value: string[] | null };
}

/** getAgentModelCapabilities 读取 Agent 已发布的有效模型能力。 */
export async function getAgentModelCapabilities(id: string): Promise<{ models: ModelCapability[] }> {
  return request(`/plugins/${encodeURIComponent(id)}/models/capabilities`, { method: 'GET' });
}

export interface AgentSkill {
  key?: string;
  source?: string;
  adapters?: string[];
  inactive?: boolean;
  name: string;
  description: string;
  /** 技能页的总开关；关闭时任何配置文件都不能使用。 */
  enabled: boolean;
}

/** getAgentSkills 读取 Agent 已安装的技能。 */
export async function getAgentSkills(id: string): Promise<{ skills: AgentSkill[] }> {
  return request(`/plugins/${encodeURIComponent(id)}/pages/api/skills`, { method: 'GET' });
}

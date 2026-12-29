// 组件级独立配置方案（Preset）的查询与管理接口。
import { jsonBody, request } from './client';

export type PluginPreset = {
  id: string;
  plugin_id: string;
  name: string;
  overrides: Record<string, unknown>;
  invalid: { path: string; reason: string }[];
  profile_ids: string[];
};

/** listAllPresets 列出全部已安装组件的命名配置方案，避免前端逐组件 N+1 拉取。 */
export function listAllPresets(): Promise<PluginPreset[]> {
  return request<PluginPreset[]>('/api/v1/presets');
}

/** listPluginPresets 列出指定组件的全部配置方案、覆盖项与引用该方案的配置文件 ID。 */
export function listPluginPresets(pluginID: string): Promise<PluginPreset[]> {
  return request<PluginPreset[]>(`/api/v1/plugins/${encodeURIComponent(pluginID)}/presets`);
}

/** createPluginPreset 为指定组件创建独立配置方案，可选基于 copy_from 复制或写入初始覆盖。 */
export function createPluginPreset(
  pluginID: string,
  input: { name: string; copy_from?: string; overrides?: Record<string, unknown> },
): Promise<{ id: string; name: string }> {
  return request<{ id: string; name: string }>(
    `/api/v1/plugins/${encodeURIComponent(pluginID)}/presets`,
    jsonBody(input),
  );
}

/** updatePluginPreset 重命名配置方案或局部更新其字段覆盖（null 表示恢复跟随默认）。 */
export async function updatePluginPreset(
  pluginID: string,
  presetID: string,
  patch: { name?: string; overrides?: Record<string, unknown> },
): Promise<void> {
  await request(
    `/api/v1/plugins/${encodeURIComponent(pluginID)}/presets/${encodeURIComponent(presetID)}`,
    jsonBody(patch, 'PATCH'),
  );
}

/** deletePluginPreset 删除指定配置方案，引用该方案的配置文件自动回退到默认方案。 */
export async function deletePluginPreset(pluginID: string, presetID: string): Promise<void> {
  await request(
    `/api/v1/plugins/${encodeURIComponent(pluginID)}/presets/${encodeURIComponent(presetID)}`,
    { method: 'DELETE' },
  );
}

/** prunePluginPreset 清理配置方案中因插件升级已失效的覆盖字段。 */
export function prunePluginPreset(pluginID: string, presetID: string): Promise<{ removed: string[] }> {
  return request<{ removed: string[] }>(
    `/api/v1/plugins/${encodeURIComponent(pluginID)}/presets/${encodeURIComponent(presetID)}/prune`,
    { method: 'POST' },
  );
}

import { applyPluginConfig, ConfigApplyError, getPluginConfig, patchPluginConfig } from '../../api/config';
import type { PluginConfig, PendingConfig } from '../../api/config';
import { getProfilePlugins, listProfiles } from '../../api/profiles';
import { editingConfig, parseModels } from './modelConfig';

/** profileCompressionReferences 列出本次模型替换会使其失效的显式 Profile 压缩模型引用。 */
export async function profileCompressionReferences(id: string, pluginConfig: PluginConfig, patch: Record<string, unknown>): Promise<string[]> {
  if (!Array.isArray(patch.models) || !Object.hasOwn(pluginConfig.active, 'compression_mode')) return [];
  const next = parseModels({ models: patch.models });
  const chatModels = new Set(next.filter(model => model.type === 'chat').map(model => model.name));
  const removed = new Set(parseModels(editingConfig(pluginConfig)).filter(model => model.type === 'chat' && !chatModels.has(model.name)).map(model => model.name));
  if (removed.size === 0) return [];
  const profiles = (await listProfiles()).filter(profile => profile.id !== 'default');
  const references = await Promise.all(profiles.map(async profile => {
    const plugin = (await getProfilePlugins(profile.id)).find(plugin => plugin.plugin_id === id);
    const model = plugin?.overrides.compression_model;
    return typeof model === 'string' && removed.has(model) ? [profile.name + ': ' + model] : [];
  }));
  return references.flat();
}

/** saveModelConfig 保存后关闭含秘密的表单，再按有效字段变化应用配置。 */
export async function saveModelConfig(
  id: string,
  pluginConfig: PluginConfig,
  patch: Record<string, unknown>,
  onSaved: (pending: PendingConfig) => void,
): Promise<PluginConfig> {
  const pending = await patchPluginConfig(id, pluginConfig.active_generation, patch, pluginConfig.active_revision);
  onSaved(pending);
  const saved = await getPluginConfig(id);
  if (!saved.pending) return saved;
  const operation = await applyPluginConfig(id, saved);
  if (operation.state !== 'applied' || operation.error_message) throw new ConfigApplyError(operation);
  return getPluginConfig(id);
}

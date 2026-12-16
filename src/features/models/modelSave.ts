import { applyPluginConfig, ConfigApplyError, getPluginConfig, patchPluginConfig } from '../../api/config';
import type { PluginConfig, PendingConfig } from '../../api/config';
import { getProfilePlugins, listProfiles } from '../../api/profiles';
import { editingConfig, parseModels } from './modelConfig';

/** invalidatedProfileModelReferences 列出本次模型修改会导致失效的 Profile 显式模型引用。 */
export async function invalidatedProfileModelReferences(id: string, pluginConfig: PluginConfig, patch: Record<string, unknown>): Promise<string[]> {
  if (!Array.isArray(patch.models) || !Object.hasOwn(pluginConfig.active, 'compression_mode')) return [];
  const before = parseModels(editingConfig(pluginConfig)).filter(model => model.type === 'chat');
  const next = parseModels({ models: patch.models }).filter(model => model.type === 'chat');
  const chatModels = new Set(next.map(model => model.name));
  const imageModels = new Set(next.filter(model => model.input_modalities?.includes('image')).map(model => model.name));
  const removed = new Set(before.filter(model => !chatModels.has(model.name)).map(model => model.name));
  const lostImage = new Set(before.filter(model => model.input_modalities?.includes('image') && !imageModels.has(model.name)).map(model => model.name));
  if (removed.size === 0 && lostImage.size === 0) return [];
  const profiles = (await listProfiles()).filter(profile => profile.id !== 'default');
  const references = await Promise.all(profiles.map(async profile => {
    const plugin = (await getProfilePlugins(profile.id)).find(plugin => plugin.plugin_id === id);
    const compression = plugin?.overrides.compression_model;
    const caption = plugin?.overrides.image_caption_model;
    const matches: string[] = [];
    if (typeof compression === 'string' && removed.has(compression)) matches.push(profile.name + ': ' + compression);
    if (typeof caption === 'string' && lostImage.has(caption)) matches.push(profile.name + ': ' + caption + ' (image_caption_model)');
    return matches;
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

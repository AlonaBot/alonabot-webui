import { applyPluginConfig, ConfigApplyError, getPluginConfig, patchPluginConfig } from '@/api/config';
import type { PluginConfig, PendingConfig } from '@/api/config';
import { getProfilePlugins, listProfiles } from '@/api/profiles';
import { equalConfigValue } from '@/schema/patch';
import { editingConfig, parseModels, type ConfiguredModel } from './modelConfig';

/** invalidatedProfileModelReferences 列出本次模型修改会导致失效的 Profile 显式模型引用。 */
export async function invalidatedProfileModelReferences(id: string, pluginConfig: PluginConfig, patch: Record<string, unknown>): Promise<string[]> {
  if (!Array.isArray(patch.models) || !['chat_model', 'compression_mode', 'image_caption_model'].some(key => Object.hasOwn(pluginConfig.active, key))) return [];
  const before = parseModels(editingConfig(pluginConfig)).filter(model => model.type === 'chat');
  const next = parseModels({ models: patch.models }).filter(model => model.type === 'chat');
  const chatModels = new Set(next.map(model => model.name));
  // 未指定输入类型时由 Agent 同步能力，只有显式排除图片才会让配置失效。
  const acceptsImage = (model: ConfiguredModel) => !model.input_modalities?.length || model.input_modalities.includes('image');
  const imageModels = new Set(next.filter(acceptsImage).map(model => model.name));
  const removed = new Set(before.filter(model => !chatModels.has(model.name)).map(model => model.name));
  const lostImage = new Set(before.filter(model => acceptsImage(model) && !imageModels.has(model.name)).map(model => model.name));
  if (removed.size === 0 && lostImage.size === 0) return [];
  const profiles = (await listProfiles()).filter(profile => profile.id !== 'default');
  const references = await Promise.all(profiles.map(async profile => {
    const plugin = (await getProfilePlugins(profile.id)).find(plugin => plugin.plugin_id === id);
    const chat = plugin?.overrides.chat_model;
    const compression = plugin?.overrides.compression_model;
    const caption = plugin?.overrides.image_caption_model;
    const matches: string[] = [];
    if (typeof chat === 'string' && removed.has(chat)) matches.push(profile.name + ': ' + chat + ' (chat_model)');
    if (typeof compression === 'string' && removed.has(compression)) matches.push(profile.name + ': ' + compression);
    if (typeof caption === 'string' && lostImage.has(caption)) matches.push(profile.name + ': ' + caption + ' (image_caption_model)');
    return matches;
  }));
  return references.flat();
}

/** StaleConfigError 表示打开编辑后，配置已在别处改动。 */
export class StaleConfigError extends Error {
  constructor() {
    super('configuration changed since it was loaded');
    this.name = 'StaleConfigError';
  }
}

/** checkModelConfig 在覆盖、应用或放弃配置前核对用户看到的快照。 */
export async function checkModelConfig(id: string, before: PluginConfig): Promise<void> {
  // Core 按下标补回秘密，待生效配置的行顺序也必须一致。
  // shortcut: 检查与提交之间仍有一次请求的间隔，Core 提供待应用配置的修订号后改为条件提交。
  const latest = await getPluginConfig(id);
  if (latest.active_revision !== before.active_revision || latest.active_generation !== before.active_generation
    || !equalConfigValue(latest.pending?.config, before.pending?.config)) throw new StaleConfigError();
}

/** saveModelConfig 保存后关闭含秘密的表单，再按有效字段变化应用配置。 */
export async function saveModelConfig(
  id: string,
  pluginConfig: PluginConfig,
  patch: Record<string, unknown>,
  onSaved: (pending: PendingConfig) => void,
): Promise<PluginConfig> {
  await checkModelConfig(id, pluginConfig);
  const pending = await patchPluginConfig(id, pluginConfig.active_generation, patch, pluginConfig.active_revision);
  onSaved(pending);
  const saved = await getPluginConfig(id);
  if (pending.operation || !saved.pending) return saved;
  if (!equalConfigValue(saved.pending.config, pending.config)) throw new StaleConfigError();
  const operation = await applyPluginConfig(id, pluginConfig);
  if (operation.state !== 'applied' || operation.error_message) throw new ConfigApplyError(operation);
  return getPluginConfig(id);
}

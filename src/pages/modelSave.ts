import { applyPluginConfig, ConfigApplyError, getPluginConfig, patchPluginConfig } from '../api/config';
import type { ConfigSnapshot, PendingConfig } from '../api/config';

/** saveModelConfig 保存后关闭含秘密的表单，再按有效字段变化应用配置。 */
export async function saveModelConfig(
  id: string,
  snapshot: ConfigSnapshot,
  patch: Record<string, unknown>,
  onSaved: (pending: PendingConfig) => void,
): Promise<ConfigSnapshot> {
  const pending = await patchPluginConfig(id, snapshot.active_generation, patch, snapshot.active_revision);
  onSaved(pending);
  const saved = await getPluginConfig(id);
  if (!saved.pending) return saved;
  const operation = await applyPluginConfig(id, saved);
  if (operation.state !== 'applied' || operation.error_message) throw new ConfigApplyError(operation);
  return getPluginConfig(id);
}

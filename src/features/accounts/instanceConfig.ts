import { applyMergePatch, fieldDottedPath, getValueByDottedPath, setValueByDottedPath } from '@/features/plugins/pluginConfig';
import { containsSecret, fieldsFromSchema, type Field } from '@/schema/model';
import { isSecretMask } from '@/schema/patch';

/** instanceConfigForSave 将表单补丁转为完整配置，保留密钥的显式重置，避免 Core 回填旧值。 */
export function instanceConfigForSave(config: Record<string, unknown>, patch: Record<string, unknown>, schema: unknown): Record<string, unknown> {
  const next = withoutSecretMarkers(applyMergePatch(config, patch)) as Record<string, unknown>;
  function restoreResets(fields: Field[]): void {
    for (const field of fields) {
      const path = fieldDottedPath(field.schemaPath);
      const change = getValueByDottedPath(patch, path);
      if (change === null && containsSecret(field)) setValueByDottedPath(next, path, null);
      if (field.type === 'object') restoreResets(field.children ?? []);
      if (field.type === 'template') for (const template of field.templates ?? []) restoreResets(template.children);
    }
  }
  restoreResets(fieldsFromSchema(schema));
  return next;
}

/** 更新实例时省略原凭证的占位，Core 会保留省略的凭证。 */
function withoutSecretMarkers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecretMarkers);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => !isSecretMask(entry)).map(([key, entry]) => [key, withoutSecretMarkers(entry)]));
}

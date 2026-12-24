import { isSecretMask } from '../../schema/patch';

/** 更新实例时省略原凭证的占位，Core 会保留省略的凭证。 */
export function withoutSecretMarkers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecretMarkers);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => !isSecretMask(entry)).map(([key, entry]) => [key, withoutSecretMarkers(entry)]));
}

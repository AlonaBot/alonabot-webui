import { jsonBody, request } from './client';

export interface FactorReply {
  enabled: boolean;
  verified: boolean;
  proof?: string;
  ticket?: string;
  secret?: string;
  codes?: string[];
}

export interface FactorStatus {
  readonly enabled: boolean;
}

const key = 'alonabot.webui.totp';
let expires = 0;

export function resetFactor(): void {
  localStorage.removeItem(key);
}

/** getFactorEnabled 在登录前查询双重验证是否开启。 */
export async function getFactorEnabled(): Promise<boolean> {
  const result = await request<FactorStatus>('/plugins/alonabot-webui-admin/totp/status');
  if (typeof result.enabled !== 'boolean') throw new Error('Invalid WebUI authentication response');
  return result.enabled;
}

export async function factor(
  action: 'status' | 'setup' | 'confirm' | 'recover' | 'verify' | 'disable',
  code = '',
  ticket = '',
): Promise<FactorReply> {
  const result = await request<FactorReply>(
    '/plugins/alonabot-webui-admin/totp',
    jsonBody({ action, code, ticket, expires, proof: localStorage.getItem(key) ?? '' }),
  );
  if (result.proof) localStorage.setItem(key, result.proof);
  else if (result.codes || action === 'disable') resetFactor();
  return result;
}

export async function checkFactor(expiration: number): Promise<boolean> {
  expires = expiration;
  const result = await factor('status');
  if (typeof result.verified !== 'boolean') throw new Error('Invalid WebUI authentication response');
  return result.verified;
}

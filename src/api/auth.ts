import { resetFactor } from './totp';
// 登录、会话、首次领取与令牌轮换。
import { AdminAPIError, jsonBody, request, setCSRFToken } from './client';

// ----------------------------------------------------------------------------
// 认证与会话 API
// ----------------------------------------------------------------------------

/** 提交管理 token 登录，200 时取 csrf_token 存入内存；remember 为真时 Core 签发长期 Cookie。 */
export async function login(token: string, remember: boolean): Promise<void> {
  const result = await request<{ csrf_token: string }>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, remember }),
  });
  resetFactor();
  setCSRFToken(result.csrf_token);
}

/** 页面加载或刷新后取回已有管理会话与固定过期时间。 */
export async function restoreSession(): Promise<{ expires_at_unix_ms: number; bootstrap_pending?: boolean; first_config_pending?: boolean }> {
  const result = await request<{ csrf_token: string; expires_at_unix_ms: number; bootstrap_pending?: boolean; first_config_pending?: boolean }>('/api/auth/session', {
    method: 'GET',
  });
  setCSRFToken(result.csrf_token);
  return { expires_at_unix_ms: result.expires_at_unix_ms, bootstrap_pending: result.bootstrap_pending, first_config_pending: result.first_config_pending };
}

/** 登出并撤销管理会话，清空本地 CSRF。 */
export async function logout(): Promise<void> {
  await request<void>('/api/auth/logout', { method: 'POST' });
  resetFactor();
  setCSRFToken(null);
}

/** rotateAdminToken 仅在随机生成时返回新令牌。 */
export async function rotateAdminToken(token: string, custom?: { new_token: string; confirmation: string }): Promise<{ token: string } | void> {
  const result = await request<{ token: string } | void>('/api/auth/token/rotate', jsonBody({ token, ...custom }));
  resetFactor();
  setCSRFToken(null);
  return result;
}

/** 本机领取待确认凭据，沿用管理 Cookie 与内存 CSRF。 */
export async function bootstrap(): Promise<{ token: string; first_config_pending?: boolean } | null> {
  try {
    const result = await request<{ token: string; csrf_token: string; first_config_pending?: boolean }>('/api/auth/bootstrap', { method: 'POST' });
    setCSRFToken(result.csrf_token);
    return result;
  } catch (error) {
    // 远程连接和已确认代次沿用普通登录。
    if (error instanceof AdminAPIError && [401, 403, 409].includes(error.status)) return null;
    throw error;
  }
}

/** 保存当前代次的领取确认，成功后由页面清空明文。 */
export async function confirmBootstrap(): Promise<void> {
  await request<void>('/api/auth/bootstrap/confirm', { method: 'POST' });
}

/** 首次更换令牌后使用新会话的 CSRF。 */
export async function configureBootstrap(token: string, confirmation: string): Promise<void> {
  const result = await request<{ csrf_token: string }>('/api/auth/bootstrap/configure', jsonBody({ token, confirmation }));
  setCSRFToken(result.csrf_token);
}

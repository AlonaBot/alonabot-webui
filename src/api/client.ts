// 请求核心：同源请求、CSRF、错误结构与会话/组件变更事件。
import { trackRequest } from '@/lib/slowRequests';

export class AdminAPIError extends Error {
  status: number;
  code?: string;
  affected?: string[];
  responseBody?: string;
  description?: string;
  committed?: boolean;
  result?: unknown;
  retryAt?: string;
  reason?: string;

  constructor(status: number, message: string, code?: string, affected?: string[], description?: string, reason?: string) {
    super(message);
    this.name = 'AdminAPIError';
    this.status = status;
    this.code = code;
    this.affected = affected;
    this.description = description;
    this.reason = reason;
  }
}

/** 判断错误是否为服务端返回的需要显式确认的 409 确认对象。 */
export function isConfirmationError(err: unknown): err is AdminAPIError & { affected: string[] } {
  return err instanceof AdminAPIError && err.status === 409 && Array.isArray(err.affected);
}

/** 判断错误是否由客户端主动取消（AbortController）触发。 */
export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

// 内存中维护的 CSRF Token（不存入 localStorage/Cookie，防明文泄露）
export let currentCSRFToken: string | null = null;

export function setCSRFToken(token: string | null): void {
  currentCSRFToken = token;
}

type SessionExpiredHandler = () => void;

const sessionExpiredHandlers = new Set<SessionExpiredHandler>();

/** 订阅受保护请求收到的 401 认证过期事件，返回取消订阅函数。 */
export function onSessionExpired(handler: SessionExpiredHandler): () => void {
  sessionExpiredHandlers.add(handler);
  return () => {
    sessionExpiredHandlers.delete(handler);
  };
}

export function notifySessionExpired() {
  currentCSRFToken = null;
  for (const handler of sessionExpiredHandlers) {
    try {
      handler();
    } catch (err) {
      console.error('Session expired handler failed:', err);
    }
  }
}

type PackagesChangedHandler = (id: string, filesChanged: boolean) => void;

const packagesChangedHandlers = new Set<PackagesChangedHandler>();

/** 订阅组件安装、更新、启停或卸载成功事件，返回取消订阅函数。 */
export function onPackagesChanged(handler: PackagesChangedHandler): () => void {
  packagesChangedHandlers.add(handler);
  return () => {
    packagesChangedHandlers.delete(handler);
  };
}

export function notifyPackagesChanged(id: string, filesChanged = true): void {
  for (const handler of packagesChangedHandlers) {
    try {
      handler(id, filesChanged);
    } catch (err) {
      console.error('Packages changed handler failed:', err);
    }
  }
}

async function parseErrorResponse(response: Response): Promise<AdminAPIError> {
  const text = await response.text();
  if (response.headers.get('content-type')?.includes('application/json')) {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return new AdminAPIError(response.status, text);
    }
    if (data && typeof data === 'object') {
      const error = data as Record<string, unknown>;
      const affected = Array.isArray(error.affected) && error.affected.every(item => typeof item === 'string')
        ? error.affected as string[] : undefined;
      const code = typeof error.code === 'string' ? error.code : undefined;
      const description = typeof error.description === 'string' ? error.description : undefined;
      const reason = typeof error.reason === 'string' ? error.reason : undefined;
      const message = typeof error.safe_message === 'string'
        ? error.safe_message
        : (description ?? text);
      const result = new AdminAPIError(response.status, message, code, affected, description, reason);
      result.responseBody = text;
      result.result = error.result;
      if (typeof error.retry_at === 'string') result.retryAt = error.retry_at;
      if (error.committed === true) result.committed = true;
      return result;
    }
  }
  return new AdminAPIError(response.status, text || `HTTP ${response.status}`);
}

interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | FormData | Blob;
  response?: 'blob';
  signal?: AbortSignal;
}

// 组件安装与更新的进度由右下角的后台列表显示。
const packageTaskPath = /^\/api\/v1\/packages\/(install|update)\b/;

export async function request<T = unknown>(
  path: string,
  options: RequestOptions = {},
  read?: (response: Response) => Promise<T>,
): Promise<T> {
  // read 用于长期保持的流，不算等待响应。
  if (read || packageTaskPath.test(path)) return send(path, options, read);
  const finish = trackRequest();
  try {
    return await send<T>(path, options);
  } finally {
    finish();
  }
}

async function send<T>(
  path: string,
  options: RequestOptions,
  read?: (response: Response) => Promise<T>,
): Promise<T> {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Expected a same-origin path');
  const method = options.method || 'GET';
  const headers: Record<string, string> = { ...(options.headers || {}) };
  const isMutating = method !== 'GET' && method !== 'HEAD';
  const isLogin = path === '/api/auth/login' || path === '/api/auth/bootstrap';

  // 受保护的变更请求携带内存中的 X-Alonabot-CSRF
  if (isMutating && !isLogin && currentCSRFToken) {
    headers['X-Alonabot-CSRF'] = currentCSRFToken;
  }

  // Origin 由浏览器按当前页面来源设置，Cookie 仅发往同源入口。
  const response = await fetch(path, {
    method,
    headers,
    body: options.body,
    credentials: 'same-origin',
    signal: options.signal,
  });

  if (!response.ok) {
    // 业务接口也可自行返回 401，只有 Core 标记的认证失败才清除管理会话。
    if (response.status === 401 && !isLogin && (!path.startsWith('/plugins/') || response.headers.get('X-Alonabot-Auth-Failure') === '1')) {
      notifySessionExpired();
    }
    throw await parseErrorResponse(response);
  }

  if (read) return read(response);

  if (response.status === 204) {
    return undefined as unknown as T;
  }

  if (options.response === 'blob') return await response.blob() as T;

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }

  return (await response.text()) as unknown as T;
}

let currentClientLocale = 'zh-CN';

export function setClientLocale(locale: string): void {
  currentClientLocale = locale;
}

export function getClientLocale(): string {
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem('alonabot.webui.locale');
    if (saved) return saved;
  }
  return currentClientLocale;
}

/** adminRequest 共享同源请求的管理 Cookie、CSRF 与认证过期处理。 */
export function adminRequest<T>(path: string, options?: { method?: string; headers?: Record<string, string>; body?: string | FormData | Blob }): Promise<T> {
  return request<T>(path, options);
}

export const pluginPath = (id: string) => `/api/v1/plugins/${encodeURIComponent(id)}`;

export const jsonBody = (body: unknown, method = 'POST'): RequestOptions => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// Core 信息、更新说明与全局设置。
import { jsonBody, request } from './client';
import type { ConfigDiagnostics } from './config';

const renderSettingsPath = '/api/v1/core/render';

export interface RenderSettings {
  enabled: boolean;
  endpoint: string;
  token: { $secret_set: boolean };
}

export function getRenderSettings(): Promise<RenderSettings> {
  return request<RenderSettings>(renderSettingsPath);
}

export async function setRenderSettings(value: { enabled?: boolean; endpoint?: string; token?: string | null }): Promise<void> {
  await request<void>(renderSettingsPath, jsonBody(value, 'PUT'));
}

interface RenderFailure {
  error_stage?: 'config' | 'connect' | 'health' | 'capability' | 'request' | 'auth' | 'input' | 'render' | 'response';
  error?: string;
}

interface RenderStatus extends RenderFailure {
  status: 'ready' | 'disabled' | 'unconfigured' | 'restricted_unsupported' | 'unavailable';
  enabled: boolean;
  endpoint: string;
  configured: boolean;
  service?: {
    version: string;
    capabilities: string[] | null;
    engines: Record<string, { state: string; concurrency: number; error?: string }> | null;
  };
}

export type RenderTestResult =
  | ({ ok: false } & RenderFailure)
  | { ok: true; image: { media_type: string; data_base64: string; width: number; height: number }; duration_ms?: number; engine?: string };

export function getRenderStatus(): Promise<RenderStatus> {
  return request<RenderStatus>(`${renderSettingsPath}/status`);
}

/** 读取设置文件中的渲染令牌原文；未开启直接查看时须提交管理令牌。 */
export function revealRenderToken(token?: string): Promise<{ value: string }> {
  return request<{ value: string }>(`${renderSettingsPath}/token/reveal`, jsonBody({ token }));
}

export const secretRevealKey = ['core-secret-reveal'];

/** 读取是否允许直接查看已保存的密钥。 */
export function getSecretReveal(): Promise<{ direct: boolean }> {
  return request<{ direct: boolean }>('/api/v1/core/secret-reveal');
}

/** 设置是否允许直接查看已保存的密钥；开启时须提交管理令牌。 */
export async function setSecretReveal(direct: boolean, token?: string): Promise<void> {
  await request('/api/v1/core/secret-reveal', jsonBody({ direct, token }, 'PUT'));
}

export function testRender(): Promise<RenderTestResult> {
  return request<RenderTestResult>(`${renderSettingsPath}/test`, jsonBody({}));
}

export type CoreInfo = {
  version: string;
  listen: string;
  admin_api_major: number;
  started_at?: string;
};

// ----------------------------------------------------------------------------
// Core 与组件管理 API
// ----------------------------------------------------------------------------

/** 获取 Core 基本信息（版本、监听地址、Admin API 主版本号）。 */
export async function getCore(options?: { readonly signal?: AbortSignal }): Promise<CoreInfo> {
  return request<CoreInfo>('/api/v1/core', { signal: options?.signal });
}

export type Changelog = { locale: string; entries: { version: string; date?: string; markdown: string }[] };

export function getCoreChangelog(locale: string): Promise<Changelog> { return request('/api/v1/core/changelog', { headers: { 'Accept-Language': locale } }); }

export async function getCoreConfigDiagnostics(): Promise<ConfigDiagnostics> {
  return request<ConfigDiagnostics>('/api/v1/core/settings/corrections');
}

export async function pruneCoreConfig(): Promise<void> {
  await request<void>('/api/v1/core/settings/prune', {
    method: 'POST',
  });
}

export async function getDefaultLocale(): Promise<{ default_locale: string }> {
  return request<{ default_locale: string }>('/api/v1/core/default-locale');
}

export async function setDefaultLocale(locale: string): Promise<void> {
  await request<void>('/api/v1/core/default-locale', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ default_locale: locale }),
  });
}

export async function getDefaultPlatform(): Promise<{
  command_prefixes: string[];
  reply: { mention_sender: boolean; quote: boolean; command_denied?: boolean; prefix: string; forward_threshold: number };
}> {
  return request<{
    command_prefixes: string[];
    reply: { mention_sender: boolean; quote: boolean; command_denied?: boolean; prefix: string; forward_threshold: number };
  }>('/api/v1/profiles/default/platform');
}

/** CoreSleep 保存全局休眠设置与逐插件覆盖。 */
export type CoreSleep = {
  mode: 'always_on' | 'component_idle';
  idle_timeout: string;
  plugins: Record<string, string>;
};

/** getCoreSleep 只读当前全局休眠设置与插件覆盖。 */
export function getCoreSleep(): Promise<CoreSleep> {
  return request<CoreSleep>('/api/v1/core/sleep');
}

/** setCoreSleep 修改全局模式和空闲时长，保留逐插件覆盖。 */
export async function setCoreSleep(value: Pick<CoreSleep, 'mode' | 'idle_timeout'>): Promise<void> {
  await request('/api/v1/core/sleep', jsonBody({ mode: value.mode, idle_timeout: value.idle_timeout }, 'PUT'));
}

/** 网络代理与源码构建的下载来源；proxy 修改后重启 Core 生效。 */
export type DownloadSettings = { proxy: string; go_download_base: string; goproxy: string };

/** GitHub Release 元数据基址与下载前缀；API 基址决定资产摘要的信任根。 */
interface GitHubAddresses {
  github_api_base: string;
  github_download_prefix: string;
}

export interface GitHubSettings extends GitHubAddresses {
  github_token: { $secret_set: boolean };
}

export interface GitHubSettingsUpdate extends GitHubAddresses {
  github_token?: string | null;
}

const githubSettingsPath = '/api/v1/core/github';

export function getGitHubSettings(): Promise<GitHubSettings> {
  return request<GitHubSettings>(githubSettingsPath);
}

export async function setGitHubSettings(value: GitHubSettingsUpdate): Promise<void> {
  await request<void>(githubSettingsPath, jsonBody(value, 'PUT'));
}

export function revealGitHubToken(token?: string): Promise<{ value: string }> {
  return request<{ value: string }>(`${githubSettingsPath}/token/reveal`, jsonBody({ token }));
}

export function getDownloadSettings(): Promise<DownloadSettings> {
  return request<DownloadSettings>('/api/v1/core/downloads');
}

/** 只更新给出的字段。 */
export async function setDownloadSettings(value: Partial<DownloadSettings>): Promise<void> {
  await request<void>('/api/v1/core/downloads', jsonBody(value, 'PUT'));
}

/** 源码构建使用的 Go，以及 Core 数据目录下工具链与缓存的占用。v0.7.0 及更早的 Core 不返回 go_source。 */
export type BuildEnvironment = { go_source?: 'host' | 'downloaded' | ''; go_version: string; toolchain_bytes: number; cache_bytes: number };

export function getBuildEnvironment(): Promise<BuildEnvironment> {
  return request<BuildEnvironment>('/api/v1/core/build-environment');
}

export async function clearBuildEnvironment(): Promise<void> {
  await request<void>('/api/v1/core/build-environment', { method: 'DELETE' });
}

export type CoreStorageTarget = 'logs' | 'trace_db' | 'build_cache';

export interface CoreStorageSummary {
  logs: { bytes: number; files: number };
  trace_db: { bytes: number; enabled: boolean; running: number };
  build_cache: { bytes: number; busy: boolean };
}

export interface CoreStorageClearResult {
  target: CoreStorageTarget;
  freed_bytes: number;
  storage: CoreStorageSummary;
}

/** 读取 Core 日志文件、调用追踪库与构建缓存的实时磁盘占用。 */
export function getCoreStorage(): Promise<CoreStorageSummary> {
  return request<CoreStorageSummary>('/api/v1/core/storage');
}

/** 在线安全清理指定类型的 Core 日志、追踪库或构建缓存。 */
export function clearCoreStorage(target: CoreStorageTarget): Promise<CoreStorageClearResult> {
  return request<CoreStorageClearResult>('/api/v1/core/storage/clear', jsonBody({ target }));
}

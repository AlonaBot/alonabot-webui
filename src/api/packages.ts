// 组件安装、更新、卸载、版本、运行与休眠。
import { currentCSRFToken, getClientLocale, jsonBody, notifyPackagesChanged, notifySessionExpired, pluginPath, request } from './client';
import type { Changelog } from './core';
import { waitTask } from './tasks';

export interface PackagePage {
  component_id: string;
  id: string;
  title: string;
  icon?: string;
  entry: string;
}

export interface InstallReview {
  ArchiveDigest?: string;
  CurrentVersion?: string;
  Downgrade?: boolean;
  Replaced?: string[];
  Affected?: string[];
}

export type InstallTarget = Pick<Package, 'ID' | 'Role' | 'Source' | 'Version' | 'AdapterID'> & {
  Review?: InstallReview;
  Commit: string;
  Platforms: string[] | null;
  Adapters: { AdapterID: string; Source: string; Version: string }[] | null;
};

export type Package = {
  Target?: InstallTarget;
  Incompatible?: string[];
  Affected?: string[];
  ID: string;
  Role: string;
  AdapterID: string;
  Version: string;
  available_update?: string;
  Source: string;
  PublisherKeyID: string;
  Pin: string;
  Enabled: boolean;
  Uninstalled: boolean;
  Signed: boolean;
  Active: string;
  State: string;
  RuntimeState?: RuntimeState;
  Warnings?: string[];
  pages?: PackagePage[];
  Name?: string;
  Description?: string;
  Author?: string;
};

export type Generation = {
  id: string;
  version: string;
  created_at: string;
  active: boolean;
  has_db: boolean;
};

export type PluginJob = {
  job_id: string;
  trigger: string;
  paused: boolean;
  last_run_at?: string;
  next_run_at?: string;
};

/** 获取全部组件包列表。 */
export async function listPackages(): Promise<Package[]> {
  const lang = getClientLocale();
  return request<Package[]>('/api/v1/packages', {
    headers: { 'Accept-Language': lang },
  });
}

/** 返回组件图标的绝对路径 URL。 */
export function packageIconURL(id: string): string {
  return `/api/v1/packages/${encodeURIComponent(id)}/icon`;
}

/** 安装组件（远程 Source: "owner/repo" 或浏览器本地上传 FormData）。 */
export async function installPackage(
  input: { Source: string; Replace?: boolean; Confirm?: boolean; Build?: boolean; Ref?: string; Expected?: InstallTarget; RecommendedVersion?: string } | FormData,
  onLog?: (log: string) => void,
  preview = false,
  signal?: AbortSignal,
  onCancelError?: (error: unknown) => void,
): Promise<Package> {
  signal?.throwIfAborted();
  const endpoint = preview ? '/api/v1/packages/install/preview' : '/api/v1/packages/install';
  let pkg: Package;
  if (!(input instanceof FormData) && input.Build) {
    // 等 Core 返回任务 ID，避免中断提交请求后失去取消和查询入口。
    const accepted = await request<{ task_id: string }>(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    pkg = await waitTask<Package>(accepted.task_id, onLog, signal, onCancelError);
  } else if (input instanceof FormData) {
    pkg = await request<Package>(endpoint, {
      method: 'POST',
      body: input,
      signal,
    });
  } else {
    pkg = await request<Package>(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    });
  }
  if (!preview) notifyPackagesChanged(pkg.ID);
  return pkg;
}

/** 更新组件（JSON 沿用原来源或 FormData 上传更新包）。 */
export async function updatePackage(
  id: string,
  input: { confirm?: boolean } | FormData,
  signal?: AbortSignal,
): Promise<{ warnings?: string[] }> {
  let result: { warnings?: string[] };
  if (input instanceof FormData) {
    input.set('id', id);
    result = await request<{ warnings?: string[] }>('/api/v1/packages/update', {
      method: 'POST',
      body: input,
      signal,
    });
  } else {
    result = await request<{ warnings?: string[] }>('/api/v1/packages/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        confirm: input.confirm ?? false,
        install: {},
      }),
      signal,
    });
  }
  notifyPackagesChanged(id);
  return result;
}

/** 启停、重启或重载组件。 */
export async function changePackage(
  action: 'enable' | 'disable' | 'restart' | 'reload',
  id: string,
  confirm?: boolean,
): Promise<void> {
  const body: Record<string, unknown> = { id };
  if (action === 'disable') {
    body.confirm = confirm ?? false;
  }
  await request<void>(`/api/v1/packages/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  notifyPackagesChanged(id, action === 'reload');
}

/** 卸载组件。purge: 0 保留数据和配置，1 清除数据，2 清除数据和配置。 */
export async function uninstallPackage(id: string, purge: 0 | 1 | 2, confirm?: boolean): Promise<void> {
  await request<void>('/api/v1/packages/uninstall', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id,
      purge,
      confirm: confirm ?? false,
    }),
  });
  notifyPackagesChanged(id);
}

/** 回退组件到指定代次。 */
export async function rollbackPackage(id: string, generation: string, confirm?: boolean): Promise<void> {
  await request<void>('/api/v1/packages/rollback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id,
      generation,
      confirm: confirm ?? false,
    }),
  });
  notifyPackagesChanged(id);
}

/** listGenerations 读取按提交时间降序排列的保留代次。 */
export async function listGenerations(id: string): Promise<Generation[]> {
  const result = await request<{ generations: Generation[] }>(
    `/api/v1/plugins/${encodeURIComponent(id)}/generations`,
  );
  return result.generations;
}

export function getPackageChangelog(id: string, locale: string): Promise<Changelog> { return request(`/api/v1/packages/${encodeURIComponent(id)}/changelog`, { headers: { 'Accept-Language': locale } }); }

export function pluginExampleURL(id: string, image: string): string {
  const stripped = image.startsWith('examples/') ? image.slice('examples/'.length) : image;
  const encodedSegments = stripped
    .split('/')
    .filter(Boolean)
    .map(seg => encodeURIComponent(seg))
    .join('/');
  return `/api/v1/packages/${encodeURIComponent(id)}/examples/${encodedSegments}`;
}

export async function listPluginJobs(id: string): Promise<{ jobs: PluginJob[] }> {
  return request<{ jobs: PluginJob[] }>(`/api/v1/plugins/${encodeURIComponent(id)}/jobs`);
}

export async function changePluginJob(
  id: string,
  jobID: string,
  action: 'pause' | 'resume',
): Promise<void> {
  await request<void>(
    `/api/v1/plugins/${encodeURIComponent(id)}/jobs/${encodeURIComponent(jobID)}/${action}`,
    {
      method: 'POST',
    },
  );
}

// ----------------------------------------------------------------------------
// 插件页面代理 API
// ----------------------------------------------------------------------------

export async function requestPluginPage(
  id: string,
  input: { method: string; path: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  const headers = new Headers(input.headers);
  if (input.method !== 'GET' && input.method !== 'HEAD' && currentCSRFToken) headers.set('X-Alonabot-CSRF', currentCSRFToken);
  headers.set('X-Alonabot-Page-Component', id);
  const response = await fetch(`/plugins/${encodeURIComponent(id)}/${input.path}`, {
    method: input.method, headers, body: input.body, credentials: 'same-origin', redirect: 'error',
  });
  if (response.status === 401 && response.headers.get('X-Alonabot-Auth-Failure') === '1') notifySessionExpired();
  return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
}

/** SleepPolicy 返回原始覆盖、生效策略与自动休眠的准入原因，suspension 单独说明手动休眠。 */
export type SleepPolicy = {
  policy: string | null;
  effective_policy: string;
  sleep_capable: boolean;
  eligible: boolean;
  reason: string;
  warnings?: string[];
  suspension: { eligible: boolean; reason: string; warnings?: string[] };
};

/** RuntimeState 描述插件或 Agent 的实际运行状态。 */
export type RuntimeState = 'STOPPED' | 'WAKING' | 'ACTIVE' | 'QUIESCING' | 'SUSPENDED' | 'FAILED';

/** PluginRuntime 保留实际代次及最近的状态、唤醒和休眠记录。 */
export type PluginRuntime = {
  enabled: boolean;
  generation_id: string;
  state: RuntimeState;
  reason: string;
  changed_at: string;
  last_wake?: { reason: string; at: string };
  last_suspend?: { reason: string; at: string };
};

/** getPluginSleepPolicy 查询休眠准入，不启动插件。 */
export function getPluginSleepPolicy(id: string): Promise<SleepPolicy> {
  return request<SleepPolicy>(`${pluginPath(id)}/sleep-policy`);
}

/** setPluginSleepPolicy 保存原始策略，null 删除覆盖并跟随全局。 */
export async function setPluginSleepPolicy(id: string, policy: string | null): Promise<void> {
  await request(`${pluginPath(id)}/sleep-policy`, policy === null ? { method: 'DELETE' } : jsonBody({ policy }, 'PUT'));
}

/** suspendPlugin 让空闲的插件或 Agent 立即休眠，已休眠时同样成功；忙碌或资格不符时抛出 Core 给出的原因。 */
export async function suspendPlugin(id: string): Promise<void> {
  await request(`${pluginPath(id)}/suspend`, { method: 'POST' });
}

/** wakePlugin 立即唤醒处于休眠态的插件或 Agent；已激活时同样成功。 */
export async function wakePlugin(id: string): Promise<void> {
  await request(`${pluginPath(id)}/wake`, { method: 'POST' });
}

/** getPluginRuntime 只读运行状态与实际事件时间。 */
export function getPluginRuntime(id: string): Promise<PluginRuntime> {
  return request<PluginRuntime>(`${pluginPath(id)}/runtime`);
}

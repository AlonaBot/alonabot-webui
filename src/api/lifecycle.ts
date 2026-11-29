// Core 生命周期控制与原子自更新管理接口；旧版 Core 返回 404 时平滑降级。
import { AdminAPIError, request } from './client';

export type CoreEnvironment = 'native' | 'container' | 'managed';

export interface CoreLifecycleCapabilities {
  readonly environment: CoreEnvironment;
  readonly executable_path: string;
  readonly can_restart: boolean;
  readonly can_shutdown: boolean;
  readonly can_self_update: boolean;
  readonly unavailable_reason: string;
}

export type CoreUpdateState = 'idle' | 'checking' | 'downloading' | 'verifying' | 'applying' | 'restarting' | 'failed';

export interface CoreUpdateStatus {
  readonly state: CoreUpdateState;
  readonly current_version: string;
  readonly target_version: string;
  readonly downloaded_bytes: number;
  readonly total_bytes: number;
  readonly started_at?: string;
  readonly error: string;
  readonly admin_api_major_warning?: string;
}

export interface CoreRestartResponse {
  readonly status: 'restarting';
  readonly previous_started_at?: string;
}

export interface CoreShutdownResponse {
  readonly status: 'shutting_down';
}

const activeUpdateStates: ReadonlySet<CoreUpdateState> = new Set([
  'checking',
  'downloading',
  'verifying',
  'applying',
  'restarting',
]);

const releaseAdminAPIMajorPattern = /\badmin_api_major\s*[:=]\s*([1-9]\d*)\b/i;

/** 探测 Core 生命周期管理能力；Core 返回 404 时返回 null。 */
export async function getCoreLifecycle(): Promise<CoreLifecycleCapabilities | null> {
  try {
    return await request<CoreLifecycleCapabilities>('/api/v1/core/lifecycle');
  } catch (error: unknown) {
    if (error instanceof AdminAPIError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/** 查询 Core 在线更新进度与状态；Core 返回 404 时返回 null。 */
export async function getCoreUpdateStatus(): Promise<CoreUpdateStatus | null> {
  try {
    return await request<CoreUpdateStatus>('/api/v1/core/update/status');
  } catch (error: unknown) {
    if (error instanceof AdminAPIError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/** 触发 Core 优雅重启，返回 202 与重启前的 started_at 供前端重连判别。 */
export function restartCore(): Promise<CoreRestartResponse> {
  return request<CoreRestartResponse>('/api/v1/core/lifecycle/restart', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

/** 触发 Core 优雅停机（需要显式 confirm: true）。 */
export function shutdownCore(): Promise<CoreShutdownResponse> {
  return request<CoreShutdownResponse>('/api/v1/core/lifecycle/shutdown', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: true }),
  });
}

/** 启动 Core 在线自更新流水线，省略 targetVersion 时自动选择最新正式 Release。 */
export function applyCoreUpdate(targetVersion?: string): Promise<CoreUpdateStatus> {
  const payload = targetVersion ? { target_version: targetVersion } : {};
  return request<CoreUpdateStatus>('/api/v1/core/update/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/** 判断自更新状态是否仍处于进行中（需要保持高频轮询）。 */
export function isCoreUpdateActive(state: CoreUpdateState): boolean {
  return activeUpdateStates.has(state);
}

/** 从 Release 说明文本中提取可选声明的 admin_api_major，用于升级前跨主版本预警。 */
export function parseReleaseAdminAPIMajor(markdown: string): number | null {
  const match = releaseAdminAPIMajorPattern.exec(markdown);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** 计算下载百分比（0–100）；缺少总大小时返回 null。 */
export function computeUpdateProgress(downloadedBytes: number, totalBytes: number): number | null {
  if (totalBytes <= 0 || downloadedBytes < 0) return null;
  return Math.min(100, Math.round((downloadedBytes / totalBytes) * 100));
}

/** 按运行形态返回只读宿主机升级参考命令，用于无法在线自更新时的降级指引。 */
export function buildHostUpgradeCommand(environment: CoreEnvironment): string {
  if (environment === 'container') {
    return 'docker compose pull && docker compose up -d';
  }
  return 'curl -fsSL https://alonabot.github.io/install.sh | sudo sh';
}

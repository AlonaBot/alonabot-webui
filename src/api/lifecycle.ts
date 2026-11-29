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

export interface HostUpgradeCommand {
  readonly id: 'docker' | 'linux' | 'macos';
  readonly command: string;
}

export interface ReconnectExpectation {
  readonly mode: 'restart' | 'update';
  readonly previousStartedAt: string;
  readonly previousVersion: string;
  readonly targetVersion: string;
}

export interface CoreReconnectOutcome {
  readonly status: 'pending' | 'ready' | 'version_mismatch';
  readonly nextVersion: string;
}

/** Core 官方安装与升级脚本地址（与 AlonaBot 主仓 deploy/install.sh 一致）。 */
export const officialInstallScriptURL =
  'https://raw.githubusercontent.com/AlonaBot/AlonaBot/main/deploy/install.sh';

/** 按运行形态返回只读宿主机升级参考命令，区分容器、Linux（root/sudo）与 macOS（普通登录用户）。 */
export function buildHostUpgradeCommands(environment: CoreEnvironment): readonly HostUpgradeCommand[] {
  if (environment === 'container') {
    return [{ id: 'docker', command: 'docker compose pull && docker compose up -d' }];
  }
  return [
    { id: 'linux', command: `curl -fsSL ${officialInstallScriptURL} | sudo sh` },
    { id: 'macos', command: `curl -fsSL ${officialInstallScriptURL} | sh` },
  ];
}

/**
 * 判别重连探测返回的 Core 是否已完成目标重启或更新：
 * - 纯重启要求 started_at 发生变化；
 * - 自更新要求 started_at 发生变化，且已知 targetVersion 时必须严格匹配 targetVersion；
 *   若新进程已启动但版本不符，返回 version_mismatch 避免误判为更新成功。
 */
export function evaluateCoreReconnect(
  expectation: ReconnectExpectation,
  nextCore: { readonly version: string; readonly started_at?: string },
): CoreReconnectOutcome {
  const nextVersion = nextCore.version.replace(/^v/, '');
  const startedChanged =
    Boolean(nextCore.started_at) &&
    nextCore.started_at !== expectation.previousStartedAt;
  if (!startedChanged) {
    return { status: 'pending', nextVersion };
  }
  if (expectation.mode === 'restart') {
    return { status: 'ready', nextVersion };
  }
  const normalizedTarget = expectation.targetVersion.replace(/^v/, '');
  if (normalizedTarget !== '') {
    return nextVersion === normalizedTarget
      ? { status: 'ready', nextVersion }
      : { status: 'version_mismatch', nextVersion };
  }
  return nextVersion !== expectation.previousVersion.replace(/^v/, '')
    ? { status: 'ready', nextVersion }
    : { status: 'version_mismatch', nextVersion };
}

import { AdminAPIError } from '@/api/client';
import type { ReleaseSummary } from '@/api/webui';
import type { useUI } from '@i18n/UI';
import type { PulseTone } from '@/ui/PulseDot';
import type { Package } from '@/api/packages';
import { compareVersions } from './versions';

/** updateCheckError 为组件和 Core 的更新检查生成本地化提示。 */
export function updateCheckError(
  error: Error | ReleaseSummary['error'] | null,
  ui: ReturnType<typeof useUI>,
  locale: string,
): string | undefined {
  if (!error) return undefined;
  if ('code' in error && error.code === 'GITHUB_TOKEN_INVALID') return ui.githubTokenInvalid;
  if ('code' in error && error.code === 'GITHUB_RATE_LIMITED') {
    const retryAt = error instanceof AdminAPIError ? error.retryAt : error.retry_at;
    if (!retryAt) return ui.githubRateLimited;
    const date = new Date(retryAt);
    const time = date.toLocaleString(locale, {
      dateStyle: date.toDateString() === new Date().toDateString() ? undefined : 'short',
      timeStyle: 'short',
    });
    return ui.githubRateLimitedUntil.replace('{time}', time);
  }
  const reason = error instanceof Error ? error.message : error.safe_message;
  return reason ? ui.updateCheckFailedReason.replace('{reason}', () => reason) : ui.updateCheckFailed;
}

/** updateVersion 优先采用 Core 已核定的随附版本，仅对远端版本比较新旧。 */
export function updateVersion(pkg: Package, remote?: string): string | undefined {
  if (pkg.available_update) return pkg.available_update;
  return remote && compareVersions(remote, pkg.Version) === 1 ? remote : undefined;
}

/** hasPackageProblem 只将已启用且非过渡态组件的故障或停止状态计入故障概况。 */
export function hasPackageProblem(pkg: Package): boolean {
  if (pkg.Uninstalled || !pkg.Enabled) return false;
  if (pkg.RuntimeState === 'WAKING' || pkg.RuntimeState === 'QUIESCING') return false;
  return pkg.State === 'Degraded' || pkg.State === 'Stopped';
}

/** resolveStatus 为组件卡片和弹窗提供一致的状态颜色和文案。 */
export function resolveStatus(pkg: Package, ui: ReturnType<typeof useUI>): { tone: PulseTone; text: string } {
  if (!pkg.Enabled) return { tone: 'off', text: ui.stateStopped };
  if (hasPackageProblem(pkg) || pkg.RuntimeState === 'FAILED') {
    return { tone: 'danger', text: pkg.RuntimeState === 'FAILED' ? ui.runtimeFAILED : ui.stateProblem };
  }
  if (pkg.RuntimeState) {
    const toneMap: Record<string, PulseTone> = {
      ACTIVE: 'running',
      WAKING: 'waking',
      QUIESCING: 'waking',
      SUSPENDED: 'idle',
      STOPPED: 'off',
    };
    return { tone: toneMap[pkg.RuntimeState] ?? 'idle', text: ui[`runtime${pkg.RuntimeState}`] };
  }
  if (pkg.State === 'Activated') return { tone: 'running', text: ui.stateRunning };
  if (pkg.State === 'Installed') return { tone: 'idle', text: ui.stateInstalled };
  return { tone: 'danger', text: pkg.State || ui.stateDegraded };
}

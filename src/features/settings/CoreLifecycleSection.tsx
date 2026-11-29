import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpCircle,
  Box,
  Check,
  Copy,
  ExternalLink,
  Power,
  RefreshCw,
  RotateCw,
  Server,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { getCore, type CoreInfo } from '../../api/core';
import {
  applyCoreUpdate,
  buildHostUpgradeCommand,
  computeUpdateProgress,
  getCoreLifecycle,
  getCoreUpdateStatus,
  isCoreUpdateActive,
  parseReleaseAdminAPIMajor,
  restartCore,
  shutdownCore,
  type CoreEnvironment,
  type CoreUpdateState,
} from '../../api/lifecycle';
import type { LatestRelease } from '../../api/webui';
import { useUI } from '../../i18n/UI';
import { compareVersions } from '../../pages/versions';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { ConfirmDialog, Dialog } from '../../ui/Dialog';
import { Spinner } from '../../ui/EmptyState';
import { PulseDot } from '../../ui/PulseDot';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { toast } from '../../ui/toast';

export interface CoreLifecycleSectionProps {
  readonly core: CoreInfo | undefined;
  readonly latestRelease: LatestRelease | null | undefined;
  readonly onOpenChangelog: () => void;
  readonly onCoreRestored: () => Promise<void>;
}

interface ReconnectSession {
  readonly mode: 'restart' | 'update';
  readonly previousStartedAt: string;
  readonly previousVersion: string;
  readonly targetVersion: string;
  readonly startedWallMs: number;
}

const reconnectPollIntervalMs = 1500;
const reconnectTimeoutMs = 60_000;

function formatTransferBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function SettingRow({
  title,
  description,
  children,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children: ReactNode;
}): JSX.Element {
  return (
    <div className="flex flex-col justify-between gap-3 border-t border-[var(--color-line)]/70 py-3.5 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <strong className="block text-sm font-semibold text-[var(--color-ink)]">{title}</strong>
        {description && <span className="mt-0.5 block text-xs leading-relaxed text-[var(--color-ink-muted)]">{description}</span>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div>
    </div>
  );
}

/**
 * Core 版本、生命周期控制与原子自更新区块：
 * 展示运行形态与自更新守卫、实时更新进度条、只读宿主机升级命令，以及安全重启重连与强二次确认停机。
 */
export function CoreLifecycleSection({
  core,
  latestRelease,
  onOpenChangelog,
  onCoreRestored,
}: CoreLifecycleSectionProps): JSX.Element {
  const ui = useUI();
  const queryClient = useQueryClient();

  const lifecycleQuery = useQuery({
    queryKey: ['core-lifecycle'],
    queryFn: getCoreLifecycle,
    retry: false,
  });

  const [updatePolling, setUpdatePolling] = useState(false);
  const updateStatusQuery = useQuery({
    queryKey: ['core-update-status'],
    queryFn: getCoreUpdateStatus,
    enabled: lifecycleQuery.data !== null,
    refetchInterval: query => {
      const state = query.state.data?.state;
      return updatePolling || (state !== undefined && isCoreUpdateActive(state)) ? 1000 : false;
    },
    retry: false,
  });

  const [restartConfirmOpen, setRestartConfirmOpen] = useState(false);
  const [shutdownConfirmOpen, setShutdownConfirmOpen] = useState(false);
  const [updateConfirmOpen, setUpdateConfirmOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [shutdownRequested, setShutdownRequested] = useState(false);
  const [reconnect, setReconnect] = useState<ReconnectSession | null>(null);
  const [reconnectTimedOut, setReconnectTimedOut] = useState(false);
  const reconnectInFlight = useRef(false);

  const lifecycle = lifecycleQuery.data ?? null;
  const updateStatus = updateStatusQuery.data ?? null;
  const updateActive = updateStatus !== null && isCoreUpdateActive(updateStatus.state);

  const hasUpdate = Boolean(
    latestRelease && core && compareVersions(latestRelease.version, core.version) === 1,
  );
  const targetVersion = latestRelease ? latestRelease.version.replace(/^v/, '') : '';
  const currentVersion = core ? core.version.replace(/^v/, '') : '';

  // 检测目标 Release 是否声明了更高的 admin_api_major，提前在确认弹窗内预警。
  const crossMajorWarning = useMemo(() => {
    if (updateStatus?.admin_api_major_warning) {
      return updateStatus.admin_api_major_warning;
    }
    if (!latestRelease || !core) return '';
    const declaredMajor = parseReleaseAdminAPIMajor(latestRelease.markdown);
    if (declaredMajor !== null && declaredMajor > core.admin_api_major) {
      return ui.coreUpdateMajorWarning
        .replace('{next}', String(declaredMajor))
        .replace('{current}', String(core.admin_api_major));
    }
    return '';
  }, [updateStatus?.admin_api_major_warning, latestRelease, core, ui]);

  // 监测自更新状态进入 restarting 时自动切换至重连等待蒙层。
  useEffect(() => {
    if (updateStatus?.state === 'restarting' && !reconnect) {
      setReconnectTimedOut(false);
      setReconnect({
        mode: 'update',
        previousStartedAt: core?.started_at ?? '',
        previousVersion: currentVersion,
        targetVersion: updateStatus.target_version || targetVersion,
        startedWallMs: Date.now(),
      });
    }
    if (updateStatus && !isCoreUpdateActive(updateStatus.state)) {
      setUpdatePolling(false);
    }
  }, [updateStatus, reconnect, core?.started_at, currentVersion, targetVersion]);

  // 脉冲轮询 GET /api/v1/core 判定新进程上线（纯重启看 started_at 变更；更新额外核对版本）。
  useEffect(() => {
    if (!reconnect || reconnectTimedOut) return;

    const timer = window.setInterval(() => {
      if (reconnectInFlight.current) return;
      if (Date.now() - reconnect.startedWallMs > reconnectTimeoutMs) {
        setReconnectTimedOut(true);
        return;
      }
      reconnectInFlight.current = true;
      void getCore()
        .then(async nextCore => {
          const startedChanged =
            Boolean(nextCore.started_at) &&
            nextCore.started_at !== reconnect.previousStartedAt;
          const nextVersion = nextCore.version.replace(/^v/, '');
          const versionChanged = nextVersion !== reconnect.previousVersion;
          const ready =
            reconnect.mode === 'update'
              ? startedChanged && (reconnect.targetVersion === '' || nextVersion === reconnect.targetVersion || versionChanged)
              : startedChanged;
          if (!ready) return;

          setReconnect(null);
          setReconnectTimedOut(false);
          setUpdatePolling(false);
          await onCoreRestored();
          if (reconnect.mode === 'update') {
            toast.success(ui.coreUpdateComplete.replace('{version}', nextVersion));
          } else {
            toast.success(ui.coreRestartComplete);
          }
        })
        .catch(() => {
          // 重启窗口内连接拒绝或 503 属于预期，继续静默轮询等待恢复。
        })
        .finally(() => {
          reconnectInFlight.current = false;
        });
    }, reconnectPollIntervalMs);

    return () => window.clearInterval(timer);
  }, [reconnect, reconnectTimedOut, onCoreRestored, ui]);

  const environmentMeta: Readonly<Record<CoreEnvironment, { readonly label: string; readonly icon: typeof Server }>> = {
    native: { label: ui.coreEnvNative, icon: Server },
    managed: { label: ui.coreEnvManaged, icon: ShieldCheck },
    container: { label: ui.coreEnvContainer, icon: Box },
  };

  const updateStateLabel = (state: CoreUpdateState): string => {
    switch (state) {
      case 'checking':
        return ui.coreUpdateStateChecking;
      case 'downloading':
        return ui.coreUpdateStateDownloading;
      case 'verifying':
        return ui.coreUpdateStateVerifying;
      case 'applying':
        return ui.coreUpdateStateApplying;
      case 'restarting':
        return ui.coreUpdateStateRestarting;
      case 'failed':
        return ui.coreUpdateStateFailed;
      default:
        return ui.coreUpToDateHint;
    }
  };

  const handleRestart = async (): Promise<void> => {
    setActionBusy(true);
    try {
      const response = await restartCore();
      setRestartConfirmOpen(false);
      setReconnectTimedOut(false);
      setReconnect({
        mode: 'restart',
        previousStartedAt: response.previous_started_at ?? core?.started_at ?? '',
        previousVersion: currentVersion,
        targetVersion: '',
        startedWallMs: Date.now(),
      });
    } catch (error: unknown) {
      toast.error(error);
    } finally {
      setActionBusy(false);
    }
  };

  const handleShutdown = async (): Promise<void> => {
    setActionBusy(true);
    try {
      await shutdownCore();
      setShutdownConfirmOpen(false);
      setShutdownRequested(true);
      toast.info(ui.coreShutdownAccepted);
    } catch (error: unknown) {
      toast.error(error);
    } finally {
      setActionBusy(false);
    }
  };

  const handleApplyUpdate = async (): Promise<void> => {
    setActionBusy(true);
    try {
      const initial = await applyCoreUpdate(targetVersion || undefined);
      setUpdateConfirmOpen(false);
      setUpdatePolling(true);
      queryClient.setQueryData(['core-update-status'], initial);
      void queryClient.invalidateQueries({ queryKey: ['core-update-status'] });
    } catch (error: unknown) {
      toast.error(error);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopyCommand = async (command: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedCommand(true);
      toast.success(ui.copied);
      window.setTimeout(() => setCopiedCommand(false), 1800);
    } catch {
      toast.error(new Error(ui.copyFailed));
    }
  };

  const hostUpgradeCommand = lifecycle ? buildHostUpgradeCommand(lifecycle.environment) : '';
  const progressPercent = updateStatus
    ? computeUpdateProgress(updateStatus.downloaded_bytes, updateStatus.total_bytes)
    : null;
  const envInfo = lifecycle ? environmentMeta[lifecycle.environment] : null;
  const EnvIcon = envInfo?.icon ?? Server;

  const dotTone = shutdownRequested
    ? 'off'
    : updateActive || reconnect
      ? 'waking'
      : 'running';

  return (
    <>
      <SpotlightCard
        id="core-lifecycle"
        className="scroll-mt-20 p-5 sm:p-6"
        glowTone={shutdownRequested ? 'danger' : hasUpdate || updateActive ? 'accent' : 'success'}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold tracking-tight text-[var(--color-ink)]">{ui.coreLifecycleSection}</h2>
            <PulseDot tone={dotTone} size="sm" />
            {envInfo && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-ink-muted)]">
                <EnvIcon size={12} aria-hidden="true" />
                <span>{envInfo.label}</span>
              </span>
            )}
          </div>
          {core && (
            <span className="tabular-nums rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--color-accent-strong)]">
              v{currentVersion}
            </span>
          )}
        </div>

        {shutdownRequested && (
          <div className="mb-4">
            <Alert
              tone="danger"
              title={ui.coreShutdownBannerTitle}
              description={ui.coreShutdownBannerDesc}
            />
          </div>
        )}

        {/* 版本检查与在线自更新行 */}
        <SettingRow
          title={ui.coreVersionStatus}
          description={
            hasUpdate && latestRelease
              ? `${ui.newVersionAvailable}: v${targetVersion}`
              : ui.coreUpToDateHint
          }
        >
          <Button size="sm" variant="secondary" onClick={onOpenChangelog}>
            {ui.viewChangelog}
          </Button>
          {hasUpdate && latestRelease && lifecycle?.can_self_update && (
            <Button
              size="sm"
              variant="primary"
              icon={<ArrowUpCircle size={14} />}
              disabled={updateActive || actionBusy || shutdownRequested}
              onClick={() => setUpdateConfirmOpen(true)}
            >
              {ui.coreUpdateButton.replace('{version}', targetVersion)}
            </Button>
          )}
          {hasUpdate && latestRelease && (
            <a
              href={latestRelease.release_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 text-xs font-medium text-[var(--color-ink)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-accent-strong)]"
            >
              <span>Release</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
        </SettingRow>

        {/* 实时自更新进度面板 */}
        {updateStatus && updateActive && (
          <div
            role="status"
            aria-live="polite"
            className="my-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-accent)_34%,transparent)] bg-[color-mix(in_srgb,var(--color-accent)_8%,var(--color-surface))] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Spinner size={16} />
                <span className="text-xs font-semibold text-[var(--color-accent-strong)]">
                  {updateStateLabel(updateStatus.state)}
                  {updateStatus.target_version ? ` · v${updateStatus.target_version}` : ''}
                </span>
              </div>
              {updateStatus.state === 'downloading' && (
                <span className="tabular-nums font-mono text-xs text-[var(--color-ink-muted)]">
                  {formatTransferBytes(updateStatus.downloaded_bytes)}
                  {updateStatus.total_bytes > 0 ? ` / ${formatTransferBytes(updateStatus.total_bytes)}` : ''}
                  {progressPercent !== null ? ` (${progressPercent}%)` : ''}
                </span>
              )}
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-2)]">
              <div
                className={
                  progressPercent !== null
                    ? 'h-full rounded-full bg-[linear-gradient(90deg,var(--color-accent),var(--color-cyan))] transition-[width] duration-300'
                    : 'h-full w-2/5 animate-pulse rounded-full bg-[linear-gradient(90deg,var(--color-accent),var(--color-cyan))]'
                }
                style={progressPercent !== null ? { width: `${Math.max(4, progressPercent)}%` } : undefined}
              />
            </div>
            {crossMajorWarning && (
              <div className="mt-3">
                <Alert compact tone="warning" title={ui.coreUpdateMajorWarningTitle} description={crossMajorWarning} />
              </div>
            )}
          </div>
        )}

        {/* 自更新失败提示 */}
        {updateStatus?.state === 'failed' && updateStatus.error && (
          <div className="my-3">
            <Alert
              tone="danger"
              title={ui.coreUpdateStateFailed}
              description={updateStatus.error}
              monoDescription
              action={
                lifecycle?.can_self_update ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<RefreshCw size={13} />}
                    disabled={actionBusy || shutdownRequested}
                    onClick={() => void handleApplyUpdate()}
                  >
                    {ui.retry}
                  </Button>
                ) : undefined
              }
            />
          </div>
        )}

        {/* 不可在线自更新时，清晰说明原因并给出只读宿主机升级命令 */}
        {lifecycle && !lifecycle.can_self_update && (
          <div className="my-3 flex flex-col gap-2.5">
            <Alert
              compact
              tone={hasUpdate ? 'warning' : 'info'}
              title={ui.coreSelfUpdateDisabledTitle}
              description={lifecycle.unavailable_reason || ui.coreSelfUpdateDisabledDesc}
            />
            <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-console-bg)] px-3.5 py-2.5 text-[var(--color-console-text)]">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-[var(--color-console-dim)]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Terminal size={12} aria-hidden="true" />
                  <span>{ui.coreHostUpgradeCommand}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCommand(hostUpgradeCommand)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--color-console-text)] transition-colors hover:bg-white/10"
                >
                  {copiedCommand ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  <span>{copiedCommand ? ui.copied : ui.copyCommand}</span>
                </button>
              </div>
              <pre className="m-0 overflow-x-auto font-mono text-xs leading-relaxed">{hostUpgradeCommand}</pre>
            </div>
          </div>
        )}

        {/* 生命周期控制行（重启 / 停机）或旧版 Core 404 降级说明 */}
        <SettingRow
          title={ui.coreLifecycleControls}
          description={
            lifecycle ? (
              lifecycle.executable_path ? (
                <span className="font-mono text-[11px] break-all">{lifecycle.executable_path}</span>
              ) : (
                `${ui.coreEnvironmentLabel}: ${envInfo?.label ?? lifecycle.environment}`
              )
            ) : (
              ui.coreLifecyclePendingHint
            )
          }
        >
          {lifecycle ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                icon={<RotateCw size={13} />}
                disabled={!lifecycle.can_restart || updateActive || actionBusy || shutdownRequested}
                onClick={() => setRestartConfirmOpen(true)}
              >
                {ui.coreRestartButton}
              </Button>
              <Button
                size="sm"
                variant="danger"
                icon={<Power size={13} />}
                disabled={!lifecycle.can_shutdown || updateActive || actionBusy || shutdownRequested}
                onClick={() => setShutdownConfirmOpen(true)}
              >
                {ui.coreShutdownButton}
              </Button>
            </>
          ) : (
            <span className="rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-1 font-mono text-[11px] text-[var(--color-ink-muted)]">
              Admin API v1
            </span>
          )}
        </SettingRow>
      </SpotlightCard>

      {/* 重启确认弹窗 */}
      <ConfirmDialog
        open={restartConfirmOpen}
        onOpenChange={open => { if (!actionBusy) setRestartConfirmOpen(open); }}
        title={ui.coreRestartConfirmTitle}
        description={ui.coreRestartConfirmDesc}
        confirmLabel={ui.coreRestartButton}
        onConfirm={() => void handleRestart()}
      />

      {/* 停机强二次确认弹窗 */}
      <ConfirmDialog
        open={shutdownConfirmOpen}
        tone="danger"
        onOpenChange={open => { if (!actionBusy) setShutdownConfirmOpen(open); }}
        title={ui.coreShutdownConfirmTitle}
        description={ui.coreShutdownConfirmDesc}
        confirmLabel={ui.coreShutdownConfirmAction}
        onConfirm={() => void handleShutdown()}
      >
        <Alert
          compact
          tone="danger"
          title={ui.coreShutdownWarningTitle}
          description={ui.coreShutdownWarningDesc}
        />
      </ConfirmDialog>

      {/* 一键更新确认弹窗（含跨主版本 Admin API 强提示） */}
      <Dialog
        open={updateConfirmOpen}
        onOpenChange={open => { if (!actionBusy) setUpdateConfirmOpen(open); }}
        title={ui.coreUpdateConfirmTitle}
        description={ui.coreUpdateConfirmDesc
          .replace('{current}', currentVersion)
          .replace('{target}', targetVersion)}
        size="sm"
        dismissible={!actionBusy}
        footer={
          <>
            <Button onClick={() => setUpdateConfirmOpen(false)} disabled={actionBusy}>
              {ui.cancel}
            </Button>
            <Button
              variant="primary"
              loading={actionBusy}
              icon={<ArrowUpCircle size={14} />}
              onClick={() => void handleApplyUpdate()}
            >
              {ui.coreUpdateConfirmAction}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3.5 py-2.5 font-mono text-xs">
            <span className="text-[var(--color-ink-muted)]">v{currentVersion}</span>
            <span className="text-[var(--color-accent)]">→</span>
            <strong className="text-[var(--color-accent-strong)]">v{targetVersion}</strong>
          </div>
          <p className="m-0 text-xs leading-relaxed text-[var(--color-ink-muted)]">
            {ui.coreUpdateSafetyHint}
          </p>
          {crossMajorWarning && (
            <Alert
              compact
              tone="warning"
              title={ui.coreUpdateMajorWarningTitle}
              description={crossMajorWarning}
            />
          )}
        </div>
      </Dialog>

      {/* 重启 / 更新期间脉冲自动重连蒙层 */}
      <Dialog
        open={reconnect !== null}
        onOpenChange={() => undefined}
        title={
          reconnect?.mode === 'update'
            ? ui.coreReconnectingUpdateTitle
            : ui.coreReconnectingRestartTitle
        }
        description={
          reconnectTimedOut
            ? ui.coreReconnectingTimeoutDesc
            : ui.coreReconnectingDesc
        }
        size="sm"
        dismissible={false}
        footer={
          reconnectTimedOut ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setReconnectTimedOut(false);
                  setReconnect(prev => (prev ? { ...prev, startedWallMs: Date.now() } : null));
                }}
              >
                {ui.coreContinueWaiting}
              </Button>
              <Button variant="primary" onClick={() => window.location.reload()}>
                {ui.coreReloadPage}
              </Button>
            </>
          ) : undefined
        }
      >
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          {reconnectTimedOut ? (
            <Alert
              compact
              tone="warning"
              title={ui.coreReconnectingTimeoutTitle}
              description={ui.coreReconnectingTimeoutHint}
            />
          ) : (
            <>
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[color-mix(in_srgb,var(--color-accent)_32%,transparent)] bg-[var(--color-accent-soft)]">
                <Spinner size={24} />
              </div>
              <p className="m-0 text-xs text-[var(--color-ink-muted)]">
                {reconnect?.mode === 'update' && reconnect.targetVersion
                  ? ui.coreReconnectingTargetHint.replace('{version}', reconnect.targetVersion)
                  : ui.coreReconnectingPollingHint}
              </p>
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}

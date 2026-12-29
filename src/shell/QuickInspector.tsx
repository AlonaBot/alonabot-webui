import { usePluginConfig } from '@/queries/resources';
import { useMemo, useRef, useState, type JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpCircle, ArrowUpRight, Cpu, HardDrive, Layers, Moon, Package as PackageIcon, RefreshCw, RotateCw, ScrollText, Timer } from 'lucide-react';
import { getRecentLogs } from '@/api/logs';
import { packageIconURL } from '@/api/packages';
import { formatMemoryBytes, formatUptime, isComponentSleeping } from '@/api/telemetry';
import { MiniSparkline } from '@/components/charts/MiniSparkline';
import { SaveBar, type DraftScope } from '@/components/UnsavedChanges';
import { useUI } from '@i18n/UI';
import { useLiveUptime } from '@/lib/useLiveUptime';
import { resolveStatus, updateVersion } from '@/features/plugins/packageState';
import { hasVisibleConfig } from '@/features/plugins/pluginConfig';
import { PluginConfigPanel } from '@/features/plugins/PluginConfigPanel';
import { UpdateDialog } from '@/features/plugins/PluginDialogs';
import { SourceLink } from '@/features/plugins/SourceLink';
import { canSuspend, canWake, SuspendButton, WakeButton } from '@/features/plugins/SuspendAction';
import { packageName, usePackageActions } from '@/features/plugins/usePackageActions';
import { installed, usePackages } from '@/queries/packages';
import { useCoreTelemetry, useLatestReleases, useStatistics } from '@/queries/plugins';
import { Alert } from '@/ui/Alert';
import { Button } from '@/ui/Button';
import { ContentSwap } from '@/ui/ContentSwap';
import { EmptyState, LoadingRows } from '@/ui/EmptyState';
import { PulseDot, type PulseTone } from '@/ui/PulseDot';
import { Sheet } from '@/ui/Sheet';
import { Switch } from '@/ui/Switch';
import { TabBar } from '@/ui/Tabs';
import { navigate } from './router';
import type { InspectorTab } from './inspector';

export interface QuickInspectorProps {
  readonly componentID: string | null;
  readonly tab: InspectorTab;
  readonly onTabChange: (tab: InspectorTab) => void;
  readonly onClose: () => void;
  /** 配置标签的草稿范围；关闭、切标签与离开前先询问。 */
  readonly drafts: DraftScope;
}

const inspectorToneBadge: Readonly<Record<PulseTone, string>> = {
  running:
    'border-[color-mix(in_srgb,var(--color-success)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-success)_10%,var(--color-surface))] text-[var(--color-success)]',
  idle:
    'border-[color-mix(in_srgb,var(--color-accent)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-accent)_10%,var(--color-surface))] text-[var(--color-accent-strong)]',
  waking:
    'border-[color-mix(in_srgb,var(--color-warning)_36%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--color-surface))] text-[var(--color-warning-ink)]',
  danger:
    'border-[color-mix(in_srgb,var(--color-danger)_36%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_12%,var(--color-surface))] text-[var(--color-danger)]',
  off:
    'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-muted)]',
};

const levelBadge: Record<string, string> = {
  DEBUG: 'bg-stone-500/15 text-stone-500 dark:text-stone-400',
  INFO: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  WARN: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  ERROR: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
  CRITICAL: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
};

/**
 * QuickInspector 全局居中弹窗（移动端自动切换手势 Bottom Sheet）：
 * 免切页完成组件启停、重启、重载、休眠、更新、快捷配置与最近日志排查。
 */
export function QuickInspector({ componentID, tab: requestedTab, onTabChange, onClose, drafts }: QuickInspectorProps): JSX.Element {
  const ui = useUI();
  const actions = usePackageActions();
  const packagesQuery = usePackages({ statusID: componentID });
  const statsQuery = useStatistics('24h');
  const configQuery = usePluginConfig(componentID ?? undefined);
  const showConfig = drafts.dirty || hasVisibleConfig(configQuery.data, configQuery.error);
  const tab = requestedTab === 'config' && !showConfig ? 'overview' : requestedTab;
  const telemetryQuery = useCoreTelemetry('5m', componentID !== null);
  const logsQuery = useQuery({
    queryKey: ['inspector-logs', componentID],
    queryFn: getRecentLogs,
    enabled: componentID !== null && tab === 'logs',
    refetchInterval: tab === 'logs' ? 4000 : false,
  });

  const [updating, setUpdating] = useState(false);
  const [iconFailed, setIconFailed] = useState(false);
  const tabScrollRef = useRef<HTMLDivElement>(null);

  const pkg = useMemo(
    () => installed(packagesQuery.data).find(item => item.ID === componentID) ?? null,
    [packagesQuery.data, componentID],
  );

  const busy = pkg !== null && actions.busy.has(pkg.ID);
  const pendingAction = pkg !== null ? actions.pendingActions.get(pkg.ID) : undefined;
  const latest = useLatestReleases(pkg ? [pkg] : []);
  const updatable = pkg && updateVersion(pkg, latest(pkg)?.version);

  const activity = useMemo(() => {
    const buckets = statsQuery.data?.buckets ?? [];
    if (!pkg || buckets.length === 0) return [];
    return buckets.map(bucket =>
      bucket.commands.filter(cmd => cmd.plugin_id === pkg.ID).reduce((sum, cmd) => sum + cmd.count, 0),
    );
  }, [statsQuery.data, pkg]);

  const componentMetrics = useMemo(
    () => telemetryQuery.data?.components.find(item => item.id === componentID) ?? null,
    [telemetryQuery.data, componentID],
  );
  const componentUptime = useLiveUptime(
    componentMetrics?.running ? componentMetrics.started_at : undefined,
    componentMetrics?.running ? componentMetrics.uptime_seconds : undefined,
  );
  const componentSleeping = isComponentSleeping(componentMetrics ?? undefined, pkg?.RuntimeState);

  const componentLogs = useMemo(() => {
    if (!componentID || !logsQuery.data) return [];
    return logsQuery.data
      .filter(entry => entry.source === componentID || entry.source.includes(componentID))
      .slice(-30)
      .reverse();
  }, [logsQuery.data, componentID]);

  const openFullDetail = (): void => {
    if (!pkg) return;
    drafts.guard(() => {
      onClose();
      navigate(`/components/${encodeURIComponent(pkg.ID)}`);
    });
  };

  const self = pkg?.Role === 'webui';
  const status = pkg && resolveStatus(pkg, ui);
  const tone = status?.tone ?? 'off';

  return (
    <Sheet
      open={componentID !== null}
      onOpenChange={open => { if (!open) drafts.guard(onClose); }}
      centered
      footer={drafts.dirty ? <SaveBar scope={drafts} /> : undefined}
      title={
        pkg ? (
          <span className="inline-flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]">
              {iconFailed ? (
                <PackageIcon size={16} className="text-[var(--color-accent)]" aria-hidden="true" />
              ) : (
                <img
                  src={packageIconURL(pkg.ID)}
                  alt=""
                  className="h-full w-full object-cover"
                  onError={() => setIconFailed(true)}
                />
              )}
            </span>
            <span className="truncate">{packageName(pkg)}</span>
            <PulseDot tone={tone} size="sm" />
          </span>
        ) : (
          ui.inspectorTitle
        )
      }
      description={pkg ? `${pkg.ID} · v${pkg.Version} · ${pkg.Role}` : undefined}
      headerActions={
        pkg ? (
          <Button size="sm" variant="soft" icon={<ArrowUpRight size={14} />} onClick={openFullDetail}>
            {ui.openFullPage}
          </Button>
        ) : undefined
      }
    >
      {!pkg || configQuery.isPending ? (
        <LoadingRows rows={3} height={54} />
      ) : (
        <div className="flex flex-col gap-4 md:h-full">
          {/* 快捷控制栏：免切页直接启停、重启、重载、休眠、更新 */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              {!self && (
                <Switch
                  checked={pkg.Enabled}
                  pending={busy}
                  onCheckedChange={() => void actions.toggle(pkg)}
                  aria-label={`${pkg.Enabled ? ui.actionDisable : ui.actionEnable} ${packageName(pkg)}`}
                />
              )}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${inspectorToneBadge[pendingAction === 'restart' ? 'waking' : pendingAction === 'reload' ? 'idle' : tone]}`}
              >
                {pendingAction === 'restart' ? (
                  <RefreshCw size={12} className="animate-spin" aria-hidden="true" />
                ) : pendingAction === 'reload' ? (
                  <RotateCw size={12} className="animate-spin" aria-hidden="true" />
                ) : (
                  <PulseDot tone={tone} size="sm" />
                )}
                {pendingAction === 'restart'
                  ? ui.statusRestarting
                  : pendingAction === 'reload'
                    ? ui.statusReloading
                    : status?.text}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {updatable && (
                <Button size="sm" variant="soft" disabled={busy} icon={<ArrowUpCircle size={13} />} onClick={() => drafts.guard(() => setUpdating(true))}>
                  {ui.actionUpdate}
                </Button>
              )}
              {!self && canWake(pkg) && (
                <WakeButton busy={busy} loading={pendingAction === 'wake'} onWake={() => void actions.wake(pkg)} />
              )}
              {!self && pkg.Enabled && pkg.Active && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={pendingAction === 'restart'}
                  disabled={busy}
                  icon={<RefreshCw size={13} />}
                  onClick={() => void actions.restart(pkg)}
                >
                  {ui.actionRestart}
                </Button>
              )}
              {!self && pkg.State === 'Activated' && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={pendingAction === 'reload'}
                  disabled={busy}
                  icon={<RotateCw size={13} />}
                  onClick={() => void actions.reload(pkg)}
                >
                  {ui.actionReload}
                </Button>
              )}
              {canSuspend(pkg) && (
                <SuspendButton pkg={pkg} busy={pendingAction === 'suspend'} onSuspend={warnings => void actions.suspend(pkg, warnings)} />
              )}
            </div>
          </div>

          <TabBar
            variant="pill"
            value={tab}
            onValueChange={next => drafts.guard(() => onTabChange(next as InspectorTab))}
            aria-label={ui.inspectorTitle}
            items={[
              { value: 'overview', label: ui.inspectorOverview },
              ...(showConfig ? [{ value: 'config', label: ui.inspectorConfig }] : []),
              { value: 'logs', label: ui.inspectorLogs },
            ]}
          />

          {/* 桌面端只滚动标签内容，控制栏与标签栏保持原位；新标签就绪后再复位滚动位置，避免切换坍塌。 */}
          <div
            ref={tabScrollRef}
            className="md:-mx-5 md:-mb-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:px-5 md:pb-4 md:[scrollbar-gutter:stable]"
          >
            <ContentSwap
              id={`${pkg.ID}:${tab}`}
              className="space-y-0"
              placeholder={<LoadingRows rows={4} height={48} />}
              onSettled={() => {
                tabScrollRef.current?.scrollTo({ top: 0 });
              }}
            >
              {tab === 'overview' && (
                telemetryQuery.isPending && !telemetryQuery.data ? (
                  <LoadingRows rows={4} height={48} />
                ) : (
                  <div className="flex flex-col gap-4">
                    {(telemetryQuery.error || telemetryQuery.data?.error) && (
                      <Alert
                        compact
                        tone={telemetryQuery.error ? 'danger' : 'warning'}
                        title={telemetryQuery.error ? ui.telemetryLoadFailed : ui.telemetryIssue}
                        description={telemetryQuery.error ? telemetryQuery.error.message : telemetryQuery.data?.error}
                        monoDescription
                        action={
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={telemetryQuery.isFetching}
                            icon={<RefreshCw size={12} />}
                            onClick={() => void telemetryQuery.refetch()}
                          >
                            {ui.retry}
                          </Button>
                        }
                      />
                    )}
                    {componentMetrics && (
                      <div className="flex flex-col gap-2">
                        {componentSleeping && (
                          <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--color-success)_28%,transparent)] bg-[color-mix(in_srgb,var(--color-success)_10%,var(--color-surface))] px-3 py-1 text-xs font-medium text-[var(--color-success)]">
                            <Moon size={13} aria-hidden="true" />
                            <span>{ui.telemetrySleepingZero}</span>
                          </div>
                        )}
                        {componentMetrics.in_process ? (
                          <div className="flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3 text-xs text-[var(--color-ink-muted)]">
                            <Layers size={14} className="shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
                            <span>{ui.telemetryInProcessHint}</span>
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-3 gap-2.5">
                              <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3">
                                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)]">
                                  <Cpu size={13} aria-hidden="true" /> CPU
                                </div>
                                <div className="tabular-nums mt-1 font-mono text-base font-semibold text-[var(--color-ink)]">
                                  {componentMetrics.cpu_percent.toFixed(1)}%
                                </div>
                              </div>
                              <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3">
                                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)]">
                                  <HardDrive size={13} aria-hidden="true" /> RAM
                                </div>
                                <div className="tabular-nums mt-1 font-mono text-base font-semibold text-[var(--color-ink)]">
                                  {formatMemoryBytes(componentMetrics.rss_bytes)}
                                </div>
                              </div>
                              <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3">
                                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)]">
                                  <Timer size={13} aria-hidden="true" /> {ui.telemetryUptime}
                                </div>
                                <div className="tabular-nums mt-1 font-mono text-base font-semibold text-[var(--color-ink)]">
                                  {componentMetrics.running && componentUptime !== null ? formatUptime(componentUptime) : '—'}
                                </div>
                              </div>
                            </div>
                            {componentMetrics.running && componentMetrics.pid > 0 && (
                              <div className="tabular-nums flex items-center justify-between px-1 font-mono text-xs text-[var(--color-ink-muted)]">
                                <span>PID {componentMetrics.pid}</span>
                                <span>{ui.telemetryProcesses.replace('{count}', String(componentMetrics.process_count))}</span>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {pkg.Description && (
                      <p className="rounded-xl border border-[var(--color-line)]/70 bg-[var(--color-surface)]/70 p-3.5 text-sm leading-relaxed text-[var(--color-ink-muted)]">
                        {pkg.Description}
                      </p>
                    )}

                    {!self && (
                      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3.5">
                        <div className="mb-2 flex items-center justify-between text-xs">
                          <span className="font-medium text-[var(--color-ink)]">{ui.activityLast24h}</span>
                          <span className="tabular-nums font-mono text-[var(--color-ink-muted)]">
                            {activity.reduce((sum, n) => sum + n, 0).toLocaleString()}
                          </span>
                        </div>
                        <MiniSparkline values={activity} label={ui.activityLast24h} height={44} />
                      </div>
                    )}

                    <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-y-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3.5 text-xs">
                      <dt className="text-[var(--color-ink-muted)]">{ui.version}</dt>
                      <dd className="font-mono text-[var(--color-ink)]">v{pkg.Version}</dd>
                      <dt className="text-[var(--color-ink-muted)]">{ui.source}</dt>
                      <dd className="truncate font-mono text-[var(--color-ink)]"><SourceLink source={pkg.Source || '—'} /></dd>
                      {pkg.Author && (
                        <>
                          <dt className="text-[var(--color-ink-muted)]">{ui.author}</dt>
                          <dd className="text-[var(--color-ink)]">{pkg.Author}</dd>
                        </>
                      )}
                    </dl>

                    {pkg.Warnings && pkg.Warnings.length > 0 && (
                      <div className="rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_40%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,transparent)] p-3.5 text-xs text-[var(--color-warning-ink)]">
                        <ul className="list-disc space-y-1 pl-4">
                          {pkg.Warnings.map((warning, idx) => (
                            <li key={idx}>{warning}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )
              )}

              {tab === 'config' && (
                <div className="pt-0.5">
                  <PluginConfigPanel id={pkg.ID} layout="compact" />
                </div>
              )}

              {tab === 'logs' && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[var(--color-ink-muted)]">{ui.inspectorRecentLogsHint}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<ScrollText size={14} />}
                      onClick={() => {
                        onClose();
                        navigate(`/logs?source=${encodeURIComponent(pkg.ID)}`);
                      }}
                    >
                      {ui.viewLogs}
                    </Button>
                  </div>
                  {logsQuery.isError ? (
                    <EmptyState
                      size="sm"
                      tone="error"
                      title={ui.logsLoadFailed}
                      description={logsQuery.error.message}
                      action={
                        <Button
                          size="sm"
                          variant="soft"
                          loading={logsQuery.isFetching}
                          icon={<RefreshCw size={13} />}
                          onClick={() => void logsQuery.refetch()}
                        >
                          {ui.retry}
                        </Button>
                      }
                    />
                  ) : logsQuery.isPending ? (
                    <LoadingRows rows={4} height={42} />
                  ) : componentLogs.length === 0 ? (
                    <EmptyState size="sm" icon={<ScrollText size={18} />} title={ui.inspectorNoLogs} />
                  ) : (
                    <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--color-console-line)] bg-[var(--color-console-bg)] p-3 font-mono text-xs text-[var(--color-console-text)]">
                      {componentLogs.map((record, idx) => (
                        <div key={`${record.time}-${idx}`} className="flex items-start gap-2 border-b border-[var(--color-console-line)]/70 pb-1.5 last:border-b-0 last:pb-0">
                          <span className="tabular-nums shrink-0 text-xs text-[var(--color-console-dim)]">
                            {new Date(record.time).toLocaleTimeString()}
                          </span>
                          <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${levelBadge[record.level] ?? 'bg-slate-500/20 text-slate-300'}`}>
                            {record.level}
                          </span>
                          <span className="min-w-0 flex-1 break-words leading-relaxed">{record.message}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </ContentSwap>
          </div>
        </div>
      )}
      {pkg && updating && (
        <UpdateDialog pkg={pkg} onClose={() => setUpdating(false)} onUpdate={(archive, signal) => actions.update(pkg, archive, signal)} />
      )}
      {actions.dialogs}
    </Sheet>
  );
}

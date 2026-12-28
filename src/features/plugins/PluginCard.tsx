import { useEffect, useRef, useState, type JSX } from 'react';
import { ArrowRight, ArrowUpCircle, Cpu, FileWarning, Info, Layers, Lock, Moon, MoreHorizontal, Package as PackageIcon, Power, RefreshCw, RotateCw, Trash2 } from 'lucide-react';
import { packageIconURL, type Package } from '@/api/packages';
import { formatMemoryBytes, formatUptime, isComponentSleeping, type ComponentTelemetry } from '@/api/telemetry';
import { MiniSparkline } from '@/components/charts/MiniSparkline';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { resolveStatus } from './packageState';
import { useInspector } from '@/shell/inspector';
import { navigate } from '@/shell/router';
import { Button } from '@/ui/Button';
import { Menu, MenuItem, MenuSeparator } from '@/ui/Menu';
import { PulseDot, type PulseTone } from '@/ui/PulseDot';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { Switch } from '@/ui/Switch';
import { Tooltip } from '@/ui/Tooltip';
import styles from './PluginCard.module.css';
import { SourceLink } from './SourceLink';
import { canSuspend, canWake, SuspendMenuItem, WakeButton, WakeMenuItem } from './SuspendAction';
import { packageName, type PackageActionKind, type PackageEffect } from './usePackageActions';

const statusPillTone: Readonly<Record<PulseTone, string>> = {
  running:
    'border-[color-mix(in_srgb,var(--color-success)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-success)_10%,var(--color-surface))] text-[var(--color-success)]',
  idle:
    'border-[color-mix(in_srgb,var(--color-accent)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-accent)_10%,var(--color-surface))] text-[var(--color-accent-strong)]',
  waking:
    'border-[color-mix(in_srgb,var(--color-warning)_36%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--color-surface))] text-[var(--color-warning-ink)]',
  danger:
    'border-[color-mix(in_srgb,var(--color-danger)_36%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_12%,var(--color-surface))] text-[var(--color-danger)]',
  off:
    'border-[var(--color-line)] bg-[var(--color-surface-2)] text-[var(--color-ink-muted)]',
};

/** 已安装组件 Bento 卡片：Spotlight 聚光、活体脉冲、24h 活动微图，点击卡片打开 Quick Inspector。 */
export function PluginCard({
  pkg,
  latest,
  updateError,
  activity,
  metrics,
  busy,
  pendingAction,
  effect,
  onToggle,
  onRestart,
  onReload,
  onSuspend,
  onWake,
  onUpdate,
  onUninstall,
  onReason,
}: {
  pkg: Package;
  latest?: string;
  updateError?: string;
  activity: readonly number[];
  metrics?: ComponentTelemetry;
  busy: boolean;
  pendingAction?: PackageActionKind;
  effect?: PackageEffect;
  onToggle: () => void;
  onRestart: () => void;
  onReload: () => void;
  onSuspend: (warnings: readonly string[]) => void;
  onWake: () => void;
  onUpdate: () => void;
  onUninstall: () => void;
  onReason: () => void;
}): JSX.Element {
  const ui = useUI();
  const { openComponent } = useInspector();
  const [iconFailed, setIconFailed] = useState(false);
  const self = pkg.Role === 'webui';
  const state = resolveStatus(pkg, ui);
  const detail = `/components/${encodeURIComponent(pkg.ID)}`;
  const name = packageName(pkg);

  // 仅在状态真实发生变化或重启/重载完成时挂载整卡跃迁特效，播完自动清除以便连续操作重播。
  const previousToneRef = useRef<PulseTone>(state.tone);
  const previousEffectSeqRef = useRef<number>(effect?.seq ?? 0);
  const [transition, setTransition] = useState<`to-${PulseTone}` | PackageEffect['kind'] | null>(null);
  useEffect(() => {
    const previous = previousToneRef.current;
    previousToneRef.current = state.tone;
    if (previous === state.tone) return;
    setTransition(`to-${state.tone}`);
    const timer = window.setTimeout(() => setTransition(null), 780);
    return () => window.clearTimeout(timer);
  }, [state.tone]);

  useEffect(() => {
    if (!effect || effect.seq === previousEffectSeqRef.current) return;
    previousEffectSeqRef.current = effect.seq;
    // 先清空再于下一帧挂载，确保连续两次重启或重载都能重播 CSS 关键帧。
    setTransition(null);
    let timer = 0;
    const frame = window.requestAnimationFrame(() => {
      setTransition(effect.kind);
      timer = window.setTimeout(() => setTransition(null), 760);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (timer) window.clearTimeout(timer);
    };
  }, [effect]);

  const activeAction = pendingAction === 'restart' ? 'restarting' : pendingAction === 'reload' ? 'reloading' : undefined;
  const pillTone: PulseTone =
    activeAction === 'restarting' ? 'waking' : activeAction === 'reloading' ? 'idle' : state.tone;
  const pillText =
    activeAction === 'restarting'
      ? ui.statusRestarting
      : activeAction === 'reloading'
        ? ui.statusReloading
        : state.text;

  return (
    <SpotlightCard
      glowTone={state.tone === 'danger' ? 'danger' : state.tone === 'running' ? 'accent' : 'indigo'}
      data-state={state.tone}
      data-action={activeAction}
      data-transition={transition ?? undefined}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget) setTransition(null);
      }}
      className={cn(styles.card, 'flex h-full flex-col p-4')}
      interactive
      onClick={event => {
        const target = event.target as Element;
        // 菜单等 Portal 内容的点击也会沿 React 树冒泡到这里，须排除卡片 DOM 之外的目标。
        if (!event.currentTarget.contains(target) || target.closest('a, button')) return;
        openComponent(pkg.ID, 'overview');
      }}
    >
      <div className={cn(styles.cardBody, 'flex h-full flex-col gap-3')}>
        <header className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => openComponent(pkg.ID, 'overview')}
            className={cn(
              styles.iconFrame,
              'inline-flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface-2)] hover:scale-105 cursor-pointer',
            )}
            aria-label={`${ui.quickInspect} ${name}`}
          >
            {iconFailed ? (
              <PackageIcon size={20} className="text-[var(--color-accent)]" aria-hidden="true" />
            ) : (
              <img src={packageIconURL(pkg.ID)} alt="" className="h-full w-full object-cover" onError={() => setIconFailed(true)} />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => openComponent(pkg.ID, 'overview')}
                className="truncate text-left text-sm font-bold text-[var(--color-ink)] transition-colors hover:text-[var(--color-accent)] cursor-pointer"
              >
                {name}
              </button>
              <span className="shrink-0 rounded-md bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-xs font-medium text-[var(--color-ink-muted)]">
                {pkg.Role}
              </span>
            </div>
            <div className="tabular-nums mt-0.5 flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap font-mono text-xs text-[var(--color-ink-muted)]">
              <span className="truncate">v{pkg.Version}</span>
              {latest && (
                <>
                  <ArrowRight size={11} className="shrink-0" aria-hidden="true" />
                  <span className="truncate font-semibold text-[var(--color-accent)]">v{latest}</span>
                </>
              )}
            </div>
          </div>

          {self ? (
            <Tooltip content={ui.webuiSelfLocked}>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-ink-muted)]">
                <Lock size={15} aria-label={ui.webuiSelfLocked} />
              </span>
            </Tooltip>
          ) : (
            <Switch
              checked={pkg.Enabled}
              pending={busy}
              onCheckedChange={onToggle}
              aria-label={`${pkg.Enabled ? ui.actionDisable : ui.actionEnable} ${name}`}
            />
          )}
        </header>

        <p className="line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-[var(--color-ink-muted)]">
          {pkg.Description || (self ? ui.webuiSelfDescription : pkg.Source || ui.unknownMetadata)}
        </p>

        {!self && (
          <div className="flex h-8 items-center">
            {metrics && (isComponentSleeping(metrics, pkg.RuntimeState) ? (
              <div className="inline-flex h-7 w-fit items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--color-success)_28%,transparent)] bg-[color-mix(in_srgb,var(--color-success)_10%,var(--color-surface))] px-2.5 text-xs font-medium text-[var(--color-success)]">
                <Moon size={12} aria-hidden="true" />
                <span className="truncate">{ui.telemetrySleepingZero}</span>
              </div>
            ) : metrics.in_process ? (
              <div className="inline-flex h-7 w-fit items-center gap-1.5 rounded-lg bg-[var(--color-surface-2)]/70 px-2.5 font-mono text-xs text-[var(--color-ink-muted)]">
                <Layers size={12} aria-hidden="true" />
                <span className="truncate">{ui.telemetryInProcess}</span>
              </div>
            ) : metrics.running ? (
              <div className="tabular-nums inline-flex h-7 max-w-full items-center gap-x-2 overflow-hidden whitespace-nowrap rounded-lg bg-[var(--color-surface-2)]/70 px-2.5 font-mono text-xs text-[var(--color-ink-muted)]">
                <span className="inline-flex shrink-0 items-center gap-1 text-[var(--color-ink)]">
                  <Cpu size={11} className="text-[var(--color-accent)]" aria-hidden="true" />
                  {metrics.cpu_percent.toFixed(1)}%
                </span>
                <span>·</span>
                <span className="shrink-0 text-[var(--color-ink)]">{formatMemoryBytes(metrics.rss_bytes)}</span>
                <span>·</span>
                <span className="truncate">UP {formatUptime(metrics.uptime_seconds)}</span>
                {metrics.process_count > 1 && (
                  <>
                    <span>·</span>
                    <span className="shrink-0">{ui.telemetryProcesses.replace('{count}', String(metrics.process_count))}</span>
                  </>
                )}
              </div>
            ) : null)}
          </div>
        )}

        {!self && <MiniSparkline values={activity} label={ui.activityLast24h} height={32} tone={state.tone === 'danger' ? 'danger' : 'accent'} />}

        <footer className="mt-auto flex min-h-[45px] items-center gap-1.5 border-t border-[var(--color-line)]/65 pt-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusPillTone[pillTone]}`}
          >
            {activeAction === 'restarting' ? (
              <RefreshCw size={12} className="animate-spin" aria-hidden="true" />
            ) : activeAction === 'reloading' ? (
              <RotateCw size={12} className="animate-spin" aria-hidden="true" />
            ) : (
              <PulseDot tone={state.tone} size="sm" />
            )}
            {pillText}
          </span>
          {updateError && (
            <Tooltip content={updateError}>
              <FileWarning size={14} className="text-[var(--color-warning)]" aria-label={updateError} />
            </Tooltip>
          )}
          <span className="flex-1" />
          {state.tone === 'danger' && (
            <Button size="sm" variant="danger" icon={<Info size={13} />} onClick={onReason}>
              {ui.viewReason}
            </Button>
          )}
          {!self && canWake(pkg) && (
            <WakeButton busy={busy} loading={pendingAction === 'wake'} onWake={onWake} />
          )}
          {latest && state.tone !== 'danger' && (
            // 禁用时仍接住指针，避免点击落到卡片上打开弹窗。
            <Button size="sm" variant="soft" icon={<ArrowUpCircle size={13} />} onClick={onUpdate} disabled={busy} className="disabled:pointer-events-auto">
              {ui.actionUpdate}
            </Button>
          )}
          <SourceLink source={pkg.Source} iconOnly />
          {!self && (
            <Menu
              align="end"
              trigger={
                <Button size="sm" variant="ghost" iconOnly aria-label={ui.actions}>
                  <MoreHorizontal size={16} />
                </Button>
              }
            >
              <MenuItem icon={<PackageIcon size={15} />} onSelect={() => navigate(detail)}>
                {ui.actionDetails}
              </MenuItem>
              <MenuItem icon={<Power size={15} />} onSelect={onToggle}>
                {pkg.Enabled ? ui.actionDisable : ui.actionEnable}
              </MenuItem>
              {canWake(pkg) && <WakeMenuItem busy={busy} onWake={onWake} />}
              {pkg.Enabled && pkg.Active && (
                <MenuItem icon={<RefreshCw size={15} />} disabled={busy} onSelect={onRestart}>
                  {ui.actionRestart}
                </MenuItem>
              )}
              {pkg.State === 'Activated' && (
                <MenuItem icon={<RotateCw size={15} />} disabled={busy} onSelect={onReload}>
                  {ui.actionReload}
                </MenuItem>
              )}
              {canSuspend(pkg) && <SuspendMenuItem pkg={pkg} busy={busy} onSuspend={onSuspend} />}
              <MenuItem icon={<ArrowUpCircle size={15} />} onSelect={onUpdate}>
                {ui.actionUpdate}
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon={<Trash2 size={15} />} tone="danger" onSelect={onUninstall}>
                {ui.actionUninstall}
              </MenuItem>
            </Menu>
          )}
        </footer>
      </div>
    </SpotlightCard>
  );
}

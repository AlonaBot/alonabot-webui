import { useEffect, useState, type JSX } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Square,
  X,
} from 'lucide-react';
import {
  cancelPackageActivity,
  clearFinishedPackageActivities,
  dismissPackageActivity,
  usePackageActivities,
  type PackageActivityItem,
  type PackageActivityStage,
} from '@/features/plugins/installActivity';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { navigate } from './router';
import { successDurationMs } from '@/ui/toast';
import { Button } from '@/ui/Button';
import { Disclosure } from '@/ui/Disclosure';
import styles from './PackageActivityDock.module.css';

function stageLabel(stage: PackageActivityStage, ui: ReturnType<typeof useUI>): string {
  switch (stage) {
    case 'checking':
      return ui.installActivityStageChecking;
    case 'waiting':
      return ui.installActivityStageWaiting;
    case 'downloading':
      return ui.installActivityStageDownloading;
    case 'building':
      return ui.installActivityStageBuilding;
    case 'installing':
      return ui.installActivityStageInstalling;
    case 'cancelling':
      return ui.installActivityStageCancelling;
    case 'unknown':
      return ui.installActivityStageUnknown;
    case 'done':
      return ui.installActivityStageDone;
    case 'failed':
      return ui.installActivityStageFailed;
    case 'cancelled':
      return ui.installActivityStageCancelled;
  }
}

/** reserveDockSpace 把悬浮区的高度写入 CSS 变量，提示框据此排到上方。 */
function reserveDockSpace(element: HTMLDivElement): () => void {
  const root = document.documentElement;
  const observer = new ResizeObserver(() => root.style.setProperty('--alona-dock-space', `${element.offsetHeight + 10}px`));
  observer.observe(element);
  return () => {
    observer.disconnect();
    root.style.removeProperty('--alona-dock-space');
  };
}

/** PackageActivityDock 在全站右下角提供悬浮下载/安装进度胶囊，展开可查看进行中与最近的安装详情。 */
export function PackageActivityDock(): JSX.Element | null {
  const ui = useUI();
  const reduced = useReducedMotion();
  const items = usePackageActivities();
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!items.length || !items.every(item => item.stage === 'done')) return;
    const timer = window.setTimeout(() => {
      setExpanded(false);
      clearFinishedPackageActivities();
    }, successDurationMs);
    return () => window.clearTimeout(timer);
  }, [items]);

  if (items.length === 0) return null;

  const active = items.filter(item => item.finishedAt === undefined);
  const hasRunningWork = active.some(item => item.stage !== 'waiting');
  const done = items.filter(item => item.stage === 'done');
  const failed = items.filter(item => item.stage === 'failed');
  const cancelled = items.filter(item => item.stage === 'cancelled');
  const unknown = items.filter(item => item.stage === 'unknown');
  const singleActive = active.length === 1 ? active[0] : null;

  let pillText: string;
  if (singleActive?.stage === 'cancelling') {
    pillText = ui.installActivityStageCancelling;
  } else if (singleActive) {
    const template =
      singleActive.stage === 'waiting'
        ? ui.installActivityWaitingSingle
        : singleActive.kind === 'update'
          ? ui.installActivityUpdatingSingle
          : ui.installActivityRunningSingle;
    pillText = template.replace('{name}', singleActive.name);
  } else if (active.length > 1) {
    pillText = ui.installActivityRunningCount.replace('{count}', String(active.length));
  } else if (unknown.length > 0) {
    pillText = ui.installActivityStageUnknown;
  } else if (failed.length > 0) {
    pillText = ui.installActivityFailedCount.replace('{count}', String(failed.length));
  } else if (done.length > 0) {
    pillText = ui.installActivityCompletedCount.replace('{count}', String(done.length));
  } else {
    pillText = ui.installActivityCancelledCount.replace('{count}', String(cancelled.length));
  }

  return (
    <div
      ref={reserveDockSpace}
      className={cn(styles.dock, 'pointer-events-none fixed right-4 z-[calc(var(--z-dialog)-10)] flex flex-col items-end gap-2.5 md:right-6')}
      aria-live="polite"
    >
      <AnimatePresence>
        {expanded && (
          <motion.section
            aria-label={ui.installActivityTitle}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: reduced ? 0.01 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="alona-glass-elevated pointer-events-auto flex w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-[var(--color-line)] shadow-[var(--shadow-popover)]"
          >
            <header className="flex items-center justify-between gap-2 border-b border-[var(--color-line)]/80 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
                  <Download size={14} aria-hidden="true" />
                </span>
                <h3 className="m-0 truncate text-sm font-semibold text-[var(--color-ink)]">
                  {ui.installActivityTitle}
                </h3>
                <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--color-ink-muted)]">
                  {items.length}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {items.length > active.length && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      clearFinishedPackageActivities();
                      if (active.length === 0) setExpanded(false);
                    }}
                  >
                    {ui.installActivityClearDone}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  aria-label={ui.close}
                  onClick={() => setExpanded(false)}
                >
                  <ChevronDown size={16} />
                </Button>
              </div>
            </header>

            <div className="max-h-[360px] divide-y divide-[var(--color-line)]/70 overflow-y-auto px-4 py-1">
              {items.map(item => (
                <ActivityRow
                  key={item.id}
                  item={item}
                  onOpen={packageID => {
                    setExpanded(false);
                    navigate(`/components/${encodeURIComponent(packageID)}`);
                  }}
                />
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <div className="alona-glass-elevated pointer-events-auto relative flex items-center overflow-hidden rounded-full border border-[var(--color-line)] shadow-[var(--shadow-popover)]">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(previous => !previous)}
          className="flex items-center gap-2.5 py-2.5 pr-3 pl-3.5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-2)]/55 cursor-pointer"
        >
          {hasRunningWork ? (
            <Loader2 size={16} className="shrink-0 animate-spin text-[var(--color-accent)]" aria-hidden="true" />
          ) : active.length > 0 ? (
            <Clock size={16} className="shrink-0 text-[var(--color-warning)]" aria-hidden="true" />
          ) : failed.length > 0 || unknown.length > 0 ? (
            <AlertCircle size={16} className="shrink-0 text-[var(--color-danger)]" aria-hidden="true" />
          ) : done.length > 0 ? (
            <CheckCircle2 size={16} className="shrink-0 text-[var(--color-success)]" aria-hidden="true" />
          ) : (
            <Ban size={16} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
          )}
          <span className="max-w-[220px] truncate">{pillText}</span>
          {expanded ? (
            <ChevronDown size={15} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
          ) : (
            <ChevronUp size={15} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
          )}
        </button>

        {singleActive && singleActive.cancellable && (
          <button
            type="button"
            aria-label={ui.installActivityCancel}
            title={ui.installActivityCancel}
            onClick={() => cancelPackageActivity(singleActive.id)}
            className="flex h-full items-center border-l border-[var(--color-line)]/70 px-2.5 py-2.5 text-[var(--color-ink-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)] hover:text-[var(--color-danger)] cursor-pointer"
          >
            <Square size={12} className="fill-current" aria-hidden="true" />
          </button>
        )}

        {active.length === 0 && (
          <button
            type="button"
            aria-label={ui.close}
            onClick={() => {
              clearFinishedPackageActivities();
              setExpanded(false);
            }}
            className="flex h-full items-center border-l border-[var(--color-line)]/70 px-2.5 py-2.5 text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-2)]/60 hover:text-[var(--color-ink)] cursor-pointer"
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}

        {hasRunningWork && (
          <div className={cn(styles.track, 'pointer-events-none absolute right-0 bottom-0 left-0 rounded-none')}>
            <div className={styles.bar} />
          </div>
        )}
      </div>
    </div>
  );
}

function ActivityRow({
  item,
  onOpen,
}: {
  item: PackageActivityItem;
  onOpen: (packageID: string) => void;
}): JSX.Element {
  const ui = useUI();
  const running = item.finishedAt === undefined;
  const label = stageLabel(item.stage, ui);
  const packageID = item.packageID;

  return (
    <div className="space-y-2 py-3">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.stage === 'waiting' ? (
              <Clock size={14} className="shrink-0 text-[var(--color-warning)]" aria-hidden="true" />
            ) : running ? (
              <Loader2 size={14} className="shrink-0 animate-spin text-[var(--color-accent)]" aria-hidden="true" />
            ) : item.stage === 'done' ? (
              <CheckCircle2 size={14} className="shrink-0 text-[var(--color-success)]" aria-hidden="true" />
            ) : item.stage === 'cancelled' ? (
              <Ban size={14} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
            ) : (
              <AlertCircle size={14} className="shrink-0 text-[var(--color-danger)]" aria-hidden="true" />
            )}
            <span className="truncate text-sm font-medium text-[var(--color-ink)]">{item.name}</span>
            {item.version && (
              <span className="rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--color-ink-muted)]">
                {item.version.startsWith('v') ? item.version : `v${item.version}`}
              </span>
            )}
          </div>
          <p className="m-0 truncate font-mono text-[11px] text-[var(--color-ink-muted)]">{item.source}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {running && item.cancellable && (
            <Button
              size="sm"
              variant="ghost"
              icon={<Square size={11} className="fill-current" />}
              onClick={() => cancelPackageActivity(item.id)}
              className="text-[var(--color-ink-muted)] hover:text-[var(--color-danger)]"
            >
              {ui.installActivityCancel}
            </Button>
          )}
          {item.stage === 'done' && packageID && (
            <Button
              size="sm"
              variant="ghost"
              icon={<ExternalLink size={13} />}
              onClick={() => onOpen(packageID)}
            >
              {ui.installActivityOpenComponent}
            </Button>
          )}
          {!running && (
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              aria-label={ui.close}
              onClick={() => dismissPackageActivity(item.id)}
            >
              <X size={13} />
            </Button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        <span
          className={cn(
            'font-medium',
            item.stage === 'waiting' && 'text-[var(--color-warning)]',
            running && item.stage !== 'waiting' && 'text-[var(--color-accent-strong)]',
            item.stage === 'done' && 'text-[var(--color-success)]',
            item.stage === 'failed' && 'text-[var(--color-danger)]',
            item.stage === 'cancelled' && 'text-[var(--color-ink-muted)]',
          )}
        >
          {label}
        </span>
      </div>

      {running && item.stage !== 'waiting' && (
        <div className={styles.track}>
          <div className={styles.bar} />
        </div>
      )}

      {item.error && (
        <p
          role="alert"
          className="m-0 break-words rounded-lg border border-[color-mix(in_srgb,var(--color-danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_8%,var(--color-surface))] px-2.5 py-1.5 text-xs text-[var(--color-danger)]"
        >
          {item.error}
        </p>
      )}

      {item.logs && (
        <Disclosure summary={ui.installActivityViewLogs}>
          <pre className="alona-console-scroll m-0 max-h-40 overflow-auto rounded-lg border border-[var(--color-console-line)] bg-[var(--color-console-bg)] p-2.5 font-mono text-[11px] whitespace-pre-wrap break-all text-[var(--color-console-text)]">
            {item.logs}
          </pre>
        </Disclosure>
      )}
    </div>
  );
}

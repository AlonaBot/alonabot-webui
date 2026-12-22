import type { CSSProperties, JSX, ReactNode, UIEvent } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Bot,
  ChevronLeft,
  ChevronRight,
  FileText,
  Layers,
  MessageSquare,
  PanelRightOpen,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import type { CaptureStatus, TraceLogRecord, TraceQueryRow, TraceSummary } from '../../api/logs';
import type { Package } from '../../api/packages';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { liveCallPhase, type LiveCall } from './liveTasksFormat';
import { formatLogLevel } from './logsFormat';
import {
  computeDurationMs,
  formatCompactClock,
  formatDurationMs,
  formatFriendlySource,
  isAbnormalStatus,
  matchesEntryFilter,
  resolveTraceEntryCategory,
  type TraceEntryFilter,
} from './traceFormat';
import { CategoryIcon, getCategoryClass, getCategoryLabel, TraceStatusIcon } from './traceIcons';

export type SelectedStreamEntry =
  | { kind: 'trace'; traceId: string }
  | { kind: 'log'; record: TraceLogRecord };

interface TraceStreamListProps {
  readonly rows: TraceQueryRow[];
  readonly packages: Package[];
  readonly showStandalone: boolean;
  readonly agentPackageIds: ReadonlySet<string>;
  readonly entryFilter: TraceEntryFilter;
  readonly onEntryFilterChange: (filter: TraceEntryFilter) => void;
  readonly rightCollapsed: boolean;
  readonly onExpandRight: () => void;
  readonly paneStyle?: CSSProperties;
  readonly selected: SelectedStreamEntry | null;
  readonly onSelectTrace: (trace: TraceSummary) => void;
  readonly onSelectStandalone: (record: TraceLogRecord) => void;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRetry: () => void;
  readonly capture: CaptureStatus | null;
  readonly pendingUpdates: number;
  readonly onRefreshUpdates: () => void;
  readonly prevCursor: string | null;
  readonly nextCursor: string | null;
  readonly onLoadPage: (cursor: string) => void;
  readonly onScrollChange: (atTop: boolean) => void;
  readonly totalTracesCount: number;
  readonly totalStandaloneCount: number;
  readonly hasFilterActive: boolean;
  /** 列表头部的全局入口，追踪未启用时仍显示。 */
  readonly actions: ReactNode;
  readonly liveCalls: ReadonlyMap<string, LiveCall>;
  readonly traceUnavailable: boolean;
}

export function TraceStreamList(props: TraceStreamListProps): JSX.Element {
  const {
    rows,
    packages,
    showStandalone,
    agentPackageIds,
    entryFilter,
    onEntryFilterChange,
    rightCollapsed,
    onExpandRight,
    paneStyle,
    selected,
    onSelectTrace,
    onSelectStandalone,
    loading,
    error,
    onRetry,
    capture,
    pendingUpdates,
    onRefreshUpdates,
    prevCursor,
    nextCursor,
    onLoadPage,
    onScrollChange,
    totalTracesCount,
    totalStandaloneCount,
    hasFilterActive,
    actions,
    liveCalls,
    traceUnavailable,
  } = props;
  const ui = useUI();
  const phaseLabels = { confirming: ui.livePending, running: ui.liveRunning, queued: ui.liveQueued };

  const kindCounts = rows.reduce(
    (acc, row) => {
      if (!row.trace) return acc;
      const category = resolveTraceEntryCategory(row.trace, agentPackageIds);
      if (category === 'agent') acc.agent += 1;
      else if (category === 'command') acc.command += 1;
      else if (category === 'event') acc.event += 1;
      return acc;
    },
    { agent: 0, command: 0, event: 0 },
  );

  const visibleRows = rows.filter(row => {
    if (!showStandalone && !row.trace) return false;
    return matchesEntryFilter(row, entryFilter, agentPackageIds);
  });

  const handleScroll = (event: UIEvent<HTMLDivElement>): void => {
    onScrollChange(event.currentTarget.scrollTop <= 12);
  };

  return (
    <div className="alona-trace-stream-pane" style={paneStyle}>
      {/* 单行合并顶栏：快捷分类（全部/Agent/命令/事件）+ 极简统计/展开详情 */}
      <div className="alona-trace-stream-header">
        <div className="alona-trace-quick-bar" role="tablist" aria-label={ui.logsTraceRootCategory}>
          <button
            type="button"
            role="tab"
            aria-selected={entryFilter === 'all'}
            className={`alona-trace-quick-pill ${entryFilter === 'all' ? 'alona-is-active' : ''}`}
            onClick={() => onEntryFilterChange('all')}
          >
            <span>{ui.logsTraceQuickAll}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={entryFilter === 'agent'}
            className={`alona-trace-quick-pill alona-is-agent ${entryFilter === 'agent' ? 'alona-is-active' : ''}`}
            onClick={() => onEntryFilterChange('agent')}
          >
            <Bot size={12} aria-hidden="true" />
            <span>{ui.logsCatAgent}</span>
            {kindCounts.agent > 0 && <span className="alona-trace-quick-count">{kindCounts.agent}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={entryFilter === 'command'}
            className={`alona-trace-quick-pill alona-is-command ${entryFilter === 'command' ? 'alona-is-active' : ''}`}
            onClick={() => onEntryFilterChange('command')}
          >
            <Terminal size={12} aria-hidden="true" />
            <span>{ui.logsCatCommand}</span>
            {kindCounts.command > 0 && <span className="alona-trace-quick-count">{kindCounts.command}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={entryFilter === 'event'}
            className={`alona-trace-quick-pill alona-is-event ${entryFilter === 'event' ? 'alona-is-active' : ''}`}
            onClick={() => onEntryFilterChange('event')}
          >
            <MessageSquare size={12} aria-hidden="true" />
            <span>{ui.logsCatEvent}</span>
            {kindCounts.event > 0 && <span className="alona-trace-quick-count">{kindCounts.event}</span>}
          </button>
        </div>

        <div className="alona-trace-pane-subbar-right">
          {rightCollapsed ? (
            <button
              type="button"
              className="alona-trace-pane-expand-btn"
              onClick={onExpandRight}
              title={ui.logsTraceExpandDetail}
              aria-label={ui.logsTraceExpandDetail}
            >
              <PanelRightOpen size={13} aria-hidden="true" />
              <span>{ui.logsTraceExpandDetail}</span>
            </button>
          ) : (
            <span
              className="alona-trace-pane-subbar-compact"
              title={`${ui.logsTraceCountTraces.replace('{count}', String(totalTracesCount))} · ${ui.logsTraceCountStandalone.replace('{count}', String(totalStandaloneCount))}`}
            >
              {totalTracesCount}/{totalStandaloneCount}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-none flex-wrap items-center gap-2 border-b border-[var(--color-line)] bg-[var(--color-surface)] px-2.5 py-1.5">
        {actions}
      </div>

      {/* 采集状态提示条（仅异常/追赶/停写时展示） */}
      {capture && (capture.index === 'catching_up' || capture.write === 'stopped' || capture.has_gaps) && (
        <div className="alona-trace-capture-banner" role="status">
          <AlertTriangle size={13} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {capture.write === 'stopped'
              ? ui.logsTraceWriteStopped
              : capture.index === 'catching_up'
                ? ui.logsTraceCatchingUp
                : ui.logsTraceHasGaps}
          </span>
        </div>
      )}

      {/* 待刷新实时更新提示条 */}
      {pendingUpdates > 0 && (
        <button
          type="button"
          className="alona-trace-new-updates-banner"
          onClick={onRefreshUpdates}
        >
          <RefreshCw size={12} aria-hidden="true" />
          <span>{ui.logsTraceNewUpdates.replace('{count}', String(pendingUpdates))}</span>
        </button>
      )}

      {/* 列表主体 */}
      <div className="alona-trace-stream-scroll" onScroll={handleScroll}>
        {traceUnavailable ? (
          <div className="alona-trace-empty-state" role="status">
            <Activity size={18} className="text-[var(--color-ink-muted)]" aria-hidden="true" />
            <p className="max-w-sm text-center text-xs text-[var(--color-ink-muted)]">{ui.logsTraceDisabled}</p>
          </div>
        ) : error ? (
          <div className="alona-trace-empty-state">
            <AlertCircle size={18} className="text-[var(--color-danger)]" aria-hidden="true" />
            <p className="text-center text-xs text-[var(--color-ink-muted)]">{error}</p>
            <button type="button" className="alona-trace-inline-action" onClick={onRetry}>
              <RefreshCw size={12} aria-hidden="true" />
              <span>{ui.logsReconnect}</span>
            </button>
          </div>
        ) : loading && visibleRows.length === 0 ? (
          <div className="alona-trace-skeleton-list" aria-busy="true">
            {[0, 1, 2, 3, 4, 5].map(idx => (
              <div key={idx} className="alona-trace-skeleton-row">
                <div className="alona-trace-skeleton-bar w-3/4" />
                <div className="alona-trace-skeleton-bar w-1/2" />
              </div>
            ))}
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="alona-trace-empty-state">
            <Activity size={18} className="text-[var(--color-ink-muted)]" aria-hidden="true" />
            <p className="text-center text-xs text-[var(--color-ink-muted)]">
              {hasFilterActive ? ui.logsTraceNoMatching : ui.logsTraceEmpty}
            </p>
            {!showStandalone && rows.length > 0 && (
              <p className="text-center text-[11px] text-[var(--color-ink-muted)]/80">
                {ui.logsTraceShowStandaloneHint}
              </p>
            )}
          </div>
        ) : (
          <div className="alona-trace-stream-items" role="listbox" aria-label={ui.logsTraceStreamTitle}>
            {visibleRows.map((row) => {
              if (row.trace) {
                const trace = row.trace;
                const isSelected = selected?.kind === 'trace' && selected.traceId === trace.trace_id;
                const errCount = (trace.logs_by_level?.error ?? 0) + (trace.logs_by_level?.critical ?? 0);
                const warnCount = trace.logs_by_level?.warn ?? 0;
                const durationMs = computeDurationMs(trace.started_at, trace.ended_at);
                const isRunning = trace.status === 'running';
                const liveCall = liveCalls.get(trace.trace_id);
                const livePhase = liveCall && liveCallPhase(liveCall);
                const durationText = isRunning && durationMs === null
                  ? ui.logsStatusRunning
                  : formatDurationMs(durationMs);
                const isAbnormal = isAbnormalStatus(trace.status) || errCount > 0;
                const entryCategory = resolveTraceEntryCategory(trace, agentPackageIds);
                const entryBadgeCategory = entryCategory === 'logs_only' ? null : entryCategory;
                // 去重并剔除已由入口徽标表达的根类别，收束为一条安静的链路微轨
                const pipelineCats = Array.from(new Set(trace.categories))
                  .filter(cat => cat !== trace.root_category)
                  .slice(0, 5);
                const friendlySource = formatFriendlySource(trace.source, packages);

                return (
                  <button
                    key={`trace:${trace.trace_id}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`alona-trace-list-row alona-is-kind-${entryCategory} ${isSelected ? 'alona-is-selected' : ''}`}
                    onClick={() => onSelectTrace(trace)}
                  >
                    <div className="alona-trace-list-row-top">
                      <span
                        className={`alona-trace-cat-icon-badge ${getCategoryClass(entryBadgeCategory)}`}
                        title={getCategoryLabel(entryBadgeCategory, ui)}
                        aria-label={getCategoryLabel(entryBadgeCategory, ui)}
                      >
                        <CategoryIcon category={entryBadgeCategory} size={13} />
                      </span>
                      <span className="alona-trace-list-title" title={trace.title || trace.trace_id}>
                        {trace.title || trace.trace_id}
                      </span>
                      <span className="alona-trace-list-timing">
                        {livePhase && (
                          <span className={cn('alona-trace-running-pill', livePhase === 'confirming' && 'bg-[var(--color-warning-soft)] text-[var(--color-warning-ink)]')}>
                            {phaseLabels[livePhase]}
                          </span>
                        )}
                        {isRunning && durationMs === null ? (
                          !livePhase && <span className="alona-trace-running-pill">{durationText}</span>
                        ) : (
                          <span
                            className={`alona-trace-list-dur ${
                              isRunning ? 'alona-is-running' : isAbnormal ? 'alona-is-slow' : ''
                            }`}
                          >
                            {durationText}
                          </span>
                        )}
                        <span className="alona-trace-list-clock">{formatCompactClock(trace.started_at)}</span>
                      </span>
                    </div>

                    <div className="alona-trace-list-row-bottom">
                      <div className="alona-trace-list-meta-left">
                        <TraceStatusIcon
                          status={trace.status}
                          hasErrors={errCount > 0}
                          hasWarnings={warnCount > 0}
                          size={13}
                        />
                        <span className="alona-trace-source-chip" title={trace.source}>
                          <span className="truncate">{friendlySource}</span>
                        </span>
                        {pipelineCats.length > 0 && (
                          <span
                            className="alona-trace-pipeline-rail"
                            title={pipelineCats.map(cat => getCategoryLabel(cat, ui)).join(' → ')}
                          >
                            {pipelineCats.map(cat => (
                              <span
                                key={cat}
                                className={`alona-trace-pipeline-node ${getCategoryClass(cat)}`}
                                title={getCategoryLabel(cat, ui)}
                              >
                                <CategoryIcon category={cat} size={10} />
                              </span>
                            ))}
                          </span>
                        )}
                      </div>

                      <div className="alona-trace-list-meta-right">
                        <span className="alona-trace-meta-stat" title={ui.logsTraceStepsCount.replace('{count}', String(trace.span_count))}>
                          <Layers size={11} aria-hidden="true" />
                          <span>{trace.span_count}</span>
                        </span>
                        <span className="alona-trace-meta-stat" title={ui.logsTraceLogsCount.replace('{count}', String(trace.log_count))}>
                          <FileText size={11} aria-hidden="true" />
                          <span>{trace.log_count}</span>
                        </span>
                        {errCount > 0 && (
                          <span className="alona-trace-badge-err">
                            <AlertCircle size={10} aria-hidden="true" />
                            <span>{errCount}</span>
                          </span>
                        )}
                        {warnCount > 0 && (
                          <span className="alona-trace-badge-warn">
                            <AlertTriangle size={10} aria-hidden="true" />
                            <span>{warnCount}</span>
                          </span>
                        )}
                        {(trace.partial_expired || trace.incomplete) && (
                          <span
                            className="alona-trace-badge-flag"
                            title={trace.incomplete ? ui.logsTraceIncomplete : ui.logsTracePartialExpired}
                          >
                            <AlertTriangle size={10} aria-hidden="true" />
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              }

              const record = row.log;
              const isSelected = selected?.kind === 'log' && selected.record.record_id === record.record_id;
              const levelInfo = formatLogLevel(record.level);
              const friendlyLogSource = formatFriendlySource(record.source, packages);

              return (
                <button
                  key={`log:${record.record_id}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`alona-trace-standalone-row ${levelInfo.colorClass} ${isSelected ? 'alona-is-selected' : ''}`}
                  onClick={() => onSelectStandalone(record)}
                >
                  <Terminal size={12} className="alona-trace-standalone-icon" aria-hidden="true" />
                  <span className="alona-trace-standalone-time">{formatCompactClock(record.time)}</span>
                  <span className={`alona-trace-standalone-dot ${levelInfo.colorClass}`} aria-hidden="true" />
                  <span className="alona-trace-standalone-src" title={record.source}>{friendlyLogSource}</span>
                  <span className="alona-trace-standalone-msg" title={record.message}>{record.message}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 底部游标分页栏 */}
      {(prevCursor || nextCursor) && (
        <div className="alona-trace-pagination-bar">
          <button
            type="button"
            className="alona-trace-page-btn"
            disabled={!prevCursor || loading}
            onClick={() => prevCursor && onLoadPage(prevCursor)}
          >
            <ChevronLeft size={13} aria-hidden="true" />
            <span>{ui.logsTraceLoadPrev}</span>
          </button>
          <button
            type="button"
            className="alona-trace-page-btn"
            disabled={!nextCursor || loading}
            onClick={() => nextCursor && onLoadPage(nextCursor)}
          >
            <span>{ui.logsTraceLoadMore}</span>
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

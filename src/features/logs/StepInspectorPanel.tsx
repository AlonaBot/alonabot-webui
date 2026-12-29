import { useState, type JSX } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Copy, ShieldCheck } from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { SpanSummary, TraceDetailResponse, TraceLogRecord } from '@/api/logs';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { EmptyState, LoadingRows } from '@/ui/EmptyState';
import { Fields, JsonTree, Pager, Panel, type Field } from './DetailBlocks';
import { formatLogLevel, parseSourceLocation } from './logsFormat';
import { spanFields } from './spanFields';
import { formatPreciseClock, shortenTraceId } from './traceFormat';
import { spanTitle } from './traceIcons';

export type StepLogScope = 'direct' | 'subtree' | 'all';
interface StepInspectorPanelProps {
  readonly view: 'chain' | 'logs';
  readonly detail: TraceDetailResponse;
  readonly selectedSpan: SpanSummary | null;
  readonly parentName?: string;
  readonly logScope: StepLogScope;
  readonly onLogScopeChange?: (scope: StepLogScope) => void;
  readonly logs: TraceLogRecord[];
  readonly logsLoading: boolean;
  readonly logsFetching?: boolean;
  readonly logsError: string | null;
  readonly onRetryLogs?: () => void;
  readonly logPage: number;
  readonly hasMoreLogs: boolean;
  readonly onLogPage: (page: number) => void;
  readonly onSelectParentSpan: (parentSpanId: string) => void;
  readonly onCopyText: (value: string) => void;
  readonly copiedValue: string | null;
}

export function StepInspectorPanel(props: StepInspectorPanelProps): JSX.Element {
  const {
    view,
    detail,
    selectedSpan,
    parentName,
    logScope,
    onLogScopeChange,
    logs,
    logsLoading,
    logsFetching = false,
    logsError,
    onRetryLogs,
    logPage,
    hasMoreLogs,
    onLogPage,
    onSelectParentSpan,
    onCopyText,
    copiedValue,
  } = props;
  const ui = useUI();
  const [expandedLogIds, setExpandedLogIds] = useState<ReadonlySet<string>>(new Set());

  const toggleLogExpand = (recordId: string): void => {
    setExpandedLogIds(prev => {
      const next = new Set(prev);
      if (next.has(recordId)) next.delete(recordId);
      else next.add(recordId);
      return next;
    });
  };

  const parentId = selectedSpan?.parent_span_id;
  return <div className="space-y-3">
    {view === 'chain' && selectedSpan && <Fields title={spanTitle(selectedSpan, ui)} rows={[
      ...spanFields(selectedSpan, ui),
      ...(parentId ? [[ui.logsTraceParentStep, <button key="parent" type="button" className="cursor-pointer text-[var(--color-accent-strong)] hover:underline"
        onClick={() => onSelectParentSpan(parentId)}>{parentName ?? shortenTraceId(parentId)}</button>] as Field] : []),
      [ui.logsTraceStepId, <button key="id" type="button" className="cursor-pointer text-left font-mono text-xs hover:text-[var(--color-accent-strong)]"
        onClick={() => onCopyText(selectedSpan.span_id)}>{copiedValue === selectedSpan.span_id ? ui.copied : selectedSpan.span_id}</button>],
    ]} />}
    {/* 仅在采集不完整时说明 */}
    {view === 'chain' && (detail.coverage.spans === 'logs_only' || detail.gaps.length > 0 || detail.trace.partial_expired) && (
    <div className="alona-trace-coverage-block">
      <div className="alona-trace-coverage-bar">
        <span className="alona-trace-coverage-left">
          <ShieldCheck size={13} className="shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
          <span>
            {ui.logsTraceCoverageTitle}：
            <strong className="font-semibold text-[var(--color-ink)]">
              {detail.coverage.spans === 'logs_only'
                ? ui.logsTraceCoverageLogsOnly
                : ui.logsTraceCoverageObserved}
            </strong>
            {' · '}
            {detail.gaps.length > 0
              ? ui.logsTraceGapsCount.replace('{count}', String(detail.gaps.length))
              : ui.logsTraceCoverageNoGaps}
            {' · '}
            {detail.trace.partial_expired ? ui.logsTracePartialExpired : ui.logsTraceCoverageNotExpired}
          </span>
        </span>
      </div>
      {detail.gaps.length > 0 && (
        <div className="alona-trace-gaps-list">
          {detail.gaps.map((gap, index) => (
            <div key={`${gap.scope}-${gap.from}-${index}`} className="alona-trace-gap-item">
              <AlertTriangle size={12} className="shrink-0 text-[var(--color-warning)]" aria-hidden="true" />
              <span className="font-medium">
                {gap.scope === 'trace' ? ui.logsTraceGapScopeTrace : ui.logsTraceGapScopeGlobal}
              </span>
              <span className="alona-trace-meta-mono">{gap.reason}</span>
              <span className="alona-trace-meta-mono text-[var(--color-ink-muted)]">
                {formatPreciseClock(gap.from)} ~ {formatPreciseClock(gap.to)}
              </span>
              {gap.count !== null && (
                <span className="alona-trace-meta-mono">({gap.count})</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
    )}
    {view === 'logs' && <>
      {selectedSpan && onLogScopeChange && (
        <div className="alona-trace-scope-seg" role="group" aria-label={ui.logs}>
          <button
            type="button"
            className={`alona-trace-scope-btn ${logScope === 'direct' ? 'alona-is-active' : ''}`}
            onClick={() => onLogScopeChange('direct')}
          >
            {ui.logsTraceScopeDirect}
          </button>
          <button
            type="button"
            className={`alona-trace-scope-btn ${logScope === 'subtree' ? 'alona-is-active' : ''}`}
            onClick={() => onLogScopeChange('subtree')}
          >
            {ui.logsTraceScopeSubtree}
          </button>
          <button
            type="button"
            className={`alona-trace-scope-btn ${logScope === 'all' ? 'alona-is-active' : ''}`}
            onClick={() => onLogScopeChange('all')}
          >
            {ui.logsTraceScopeAll}
          </button>
        </div>
      )}
      {/* 关联日志列表 */}
      <Panel className="px-3 py-1">{logsError ? (
        <EmptyState
          size="sm"
          tone="error"
          title={logsError}
          action={onRetryLogs && <Button size="sm" onClick={onRetryLogs}>{ui.retry}</Button>}
        />
      ) : logsLoading && logs.length === 0 ? (
        <div className="py-2">
          <LoadingRows rows={4} height={26} />
        </div>
      ) : logs.length === 0 ? (
        <EmptyState size="sm" title={ui.logsTraceNoStepLogs} />
      ) : (
        <Tooltip.Provider delayDuration={200}>
          <div
            aria-busy={logsFetching}
            className={cn(
              'alona-trace-step-log-list transition-opacity delay-200 duration-150',
              logsFetching && 'opacity-60',
            )}
          >
            {logs.map((record) => {
              const level = formatLogLevel(record.level);
              const location = parseSourceLocation(record.attrs);
              const expanded = expandedLogIds.has(record.record_id);

              return (
                <div key={record.record_id} className="alona-trace-step-log-item">
                  <div className="alona-trace-step-log-row">
                    <div className="alona-trace-step-log-meta">
                      <button
                        type="button"
                        className="alona-trace-step-log-expand"
                        aria-expanded={expanded}
                        aria-label={ui.logsDetails}
                        onClick={() => toggleLogExpand(record.record_id)}
                      >
                        {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </button>

                      <span className="alona-trace-step-log-time">{formatPreciseClock(record.time)}</span>

                      <span className={`alona-trace-lvl-badge ${level.colorClass}`}>
                        {level.display === 'WARNING' ? 'WARN' : level.display}
                      </span>

                      {location ? (
                        <Tooltip.Root>
                          <Tooltip.Trigger asChild>
                            <button
                              type="button"
                              className="alona-trace-loc-btn"
                              onClick={() => onCopyText(location.fullPath)}
                            >
                              <span className="truncate">{location.display}</span>
                            </button>
                          </Tooltip.Trigger>
                          <Tooltip.Portal>
                            <Tooltip.Content className="alona-logs-tooltip-content" side="top" sideOffset={4}>
                              {location.func && <div className="alona-logs-tooltip-func">{location.func}</div>}
                              <div className="alona-logs-tooltip-path">{location.fullPath}</div>
                              <div className="alona-logs-tooltip-tip">
                                {copiedValue === location.fullPath ? (
                                  <>
                                    <Check size={12} /> {ui.logsSourceLocationCopied}
                                  </>
                                ) : (
                                  <>
                                    <Copy size={12} /> {ui.logsCopyLocation}
                                  </>
                                )}
                              </div>
                            </Tooltip.Content>
                          </Tooltip.Portal>
                        </Tooltip.Root>
                      ) : (
                        <span className="alona-trace-loc-source" title={record.source}>{record.source}</span>
                      )}
                    </div>

                    <div className="alona-trace-step-log-msg">{record.message}</div>
                  </div>

                  {expanded && (
                    <div className="p-2 pl-6"><JsonTree value={record} /></div>
                  )}
                </div>
              );
            })}
          </div>
        </Tooltip.Provider>
      )}</Panel>
      <Pager page={logPage} hasNext={hasMoreLogs} onChange={onLogPage} />
    </>}
  </div>;
}

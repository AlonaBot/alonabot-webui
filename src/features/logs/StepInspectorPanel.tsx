import { useState, type JSX } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  ChartColumn,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleSlash,
  Clock,
  Copy,
  FileCode2,
  FileText,
  Hash,
  HelpCircle,
  Loader2,
  Send,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { useQuery } from '@tanstack/react-query';
import { getTraceExecutions } from '../../api/logs';
import { ExecutionTimelinePanel } from './ExecutionTimelinePanel';
import type { SpanSummary, TraceDetailResponse, TraceLogRecord } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { TraceUsagePanel } from './TraceUsagePanel';
import { attemptFilters, type UsageFilters } from './usageFormat';
import { formatLogLevel, formatLogTimeMobile, parseSourceLocation } from './logsFormat';
import {
  computeDurationMs,
  extractSpanExtraAttrs,
  extractSpanReceipt,
  formatDurationMs,
  formatRelativeOffset,
  isAbnormalStatus,
  parseIsoMs,
  shortenTraceId,
  type WaterfallScale,
} from './traceFormat';
import { getCategoryLabel, getStatusLabel, TraceStatusIcon } from './traceIcons';

export type StepLogScope = 'direct' | 'subtree' | 'all';
export type StepInspectorTab = 'logs' | 'details' | 'executions' | 'usage';

interface StepInspectorPanelProps {
  readonly detail: TraceDetailResponse;
  readonly selectedSpan: SpanSummary | null;
  readonly scale: WaterfallScale;
  readonly activeTab: StepInspectorTab;
  readonly onTabChange: (tab: StepInspectorTab) => void;
  readonly logScope: StepLogScope;
  readonly onLogScopeChange: (scope: StepLogScope) => void;
  readonly logs: TraceLogRecord[];
  readonly logsLoading: boolean;
  readonly logsError: string | null;
  readonly logsNextCursor: string | null;
  readonly onLoadMoreLogs: () => void;
  readonly onSelectParentSpan: (parentSpanId: string) => void;
  readonly onCopyText: (value: string, label: string) => void;
  readonly copiedValue: string | null;
  /** 打开全局用量统计，参数为从模型尝试中得到的筛选条件。 */
  readonly onOpenUsage: (filters: UsageFilters) => void;
}

export function StepInspectorPanel(props: StepInspectorPanelProps): JSX.Element {
  const {
    detail,
    selectedSpan,
    scale,
    activeTab,
    onTabChange,
    logScope,
    onLogScopeChange,
    logs,
    logsLoading,
    logsError,
    logsNextCursor,
    onLoadMoreLogs,
    onSelectParentSpan,
    onCopyText,
    copiedValue,
    onOpenUsage,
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

  const spanStartMs = selectedSpan ? parseIsoMs(selectedSpan.started_at) : null;
  const offsetMs = spanStartMs !== null ? Math.max(0, spanStartMs - scale.originMs) : null;
  const spanDurationMs = selectedSpan
    ? computeDurationMs(selectedSpan.started_at, selectedSpan.ended_at, parseIsoMs(selectedSpan.observed_at))
    : null;
  const receipt = extractSpanReceipt(selectedSpan?.attributes);
  const extraAttrs = extractSpanExtraAttrs(selectedSpan?.attributes);
  const isAbnormal = isAbnormalStatus(selectedSpan?.status);
  const effectiveTab: StepInspectorTab = !selectedSpan && activeTab === 'details' ? 'logs' : activeTab;
  const traceId = detail.trace.trace_id;
  const executions = useQuery({
    queryKey: ['trace-executions', traceId],
    queryFn: ({ signal }) => getTraceExecutions(traceId, signal),
    enabled: effectiveTab === 'executions' || effectiveTab === 'usage',
    gcTime: 0,
  });

  return (
    <div className="alona-trace-inspector-section @container">
      {/* 顶部标签栏 */}
      <div className="alona-trace-inspector-tabbar h-auto flex-wrap gap-y-0 max-lg:gap-y-2">
        <div className="alona-trace-inspector-tabs-left h-auto flex-wrap gap-y-0" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'logs'}
            className={`alona-trace-inspector-tab h-[41px] max-lg:h-[30px] ${effectiveTab === 'logs' ? 'alona-is-active' : ''}`}
            onClick={() => onTabChange('logs')}
          >
            <FileText size={14} className="alona-trace-inspector-tab-icon @max-lg:hidden" aria-hidden="true" />
            <span>{ui.logsTraceTabLogs}</span>
            <span className={`alona-trace-tab-count ${effectiveTab === 'logs' ? '' : 'alona-is-muted'}`}>
              {logs.length}
            </span>
          </button>

          {selectedSpan && (
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'details'}
              className={`alona-trace-inspector-tab h-[41px] max-lg:h-[30px] ${effectiveTab === 'details' ? 'alona-is-active' : ''}`}
              onClick={() => onTabChange('details')}
            >
              <SlidersHorizontal size={14} className="alona-trace-inspector-tab-icon @max-lg:hidden" aria-hidden="true" />
              <span>{ui.logsTraceTabDetails}</span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'executions'}
            className={cn('alona-trace-inspector-tab h-[41px] max-lg:h-[30px]', effectiveTab === 'executions' && 'alona-is-active')}
            onClick={() => onTabChange('executions')}
          >
            <Activity size={14} className="alona-trace-inspector-tab-icon @max-lg:hidden" aria-hidden="true" />
            <span>{ui.executionTab}</span>
            {!!executions.data?.length && <span className="alona-trace-tab-count">{executions.data.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'usage'}
            className={cn('alona-trace-inspector-tab h-[41px] max-lg:h-[30px]', effectiveTab === 'usage' && 'alona-is-active')}
            onClick={() => onTabChange('usage')}
          >
            <ChartColumn size={14} className="alona-trace-inspector-tab-icon @max-lg:hidden" aria-hidden="true" />
            <span>{ui.traceUsageTab}</span>
          </button>
        </div>

        <div className="alona-trace-inspector-tabs-right min-h-[41px] max-lg:min-h-0">
          {effectiveTab === 'logs' ? (
            <>
              {selectedSpan && (
                <div className="alona-trace-scope-seg" role="group" aria-label={ui.logsTraceTabLogs}>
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

              {selectedSpan?.error_code && (
                <span className="alona-trace-error-code-pill">
                  <AlertOctagon size={12} aria-hidden="true" />
                  <span>{selectedSpan.error_code}</span>
                </span>
              )}
            </>
          ) : effectiveTab === 'details' && selectedSpan ? (
            <span className={`alona-trace-step-status-pill ${isAbnormal ? 'alona-is-abnormal' : 'alona-is-ok'}`}>
              <TraceStatusIcon status={selectedSpan.status} size={12} />
              <span>
                {selectedSpan.status}
                {spanDurationMs !== null ? ` · ${formatDurationMs(spanDurationMs)}` : ''}
              </span>
            </span>
          ) : effectiveTab === 'usage' ? (
            <button type="button" className="alona-trace-inline-action whitespace-nowrap" aria-haspopup="dialog"
              onClick={() => onOpenUsage(attemptFilters((executions.data ?? []).flatMap(report => report.attempt ?? [])))}>
              {ui.traceUsageAll}
            </button>
          ) : null}
        </div>
      </div>

      {/* 标签内容主体 */}
      <div className="alona-trace-inspector-body" key={effectiveTab}>
        {effectiveTab === 'executions' || effectiveTab === 'usage' ? (
          executions.error ? (
            <div role="alert" className="text-sm text-[var(--color-danger)]">
              {executions.error.message} <button type="button" className="underline cursor-pointer" onClick={() => void executions.refetch()}>{ui.retry}</button>
            </div>
          ) : executions.isPending ? <p role="status">{ui.loading}</p> : effectiveTab === 'usage' ? (
            <TraceUsagePanel reports={executions.data} />
          ) : (
            <ExecutionTimelinePanel key={traceId} reports={executions.data} onCopyText={onCopyText} copiedValue={copiedValue} />
          )
        ) : effectiveTab === 'logs' ? (
          <>
            {/* 步骤速览条（仅在异常、跨组件或非单步作用域时呈现，减少正常单步的重复元信息） */}
            {selectedSpan && (isAbnormal || Boolean(selectedSpan.target) || logScope !== 'direct') && (
              <div className={`alona-trace-step-summary-strip ${isAbnormal ? 'alona-is-abnormal' : ''}`}>
                <span className="alona-trace-meta-item">
                  <Server size={12} aria-hidden="true" />
                  <span className="alona-trace-meta-mono">{selectedSpan.source || 'core'}</span>
                  {selectedSpan.target && (
                    <>
                      <ArrowRight size={11} className="text-[var(--color-ink-muted)]" aria-hidden="true" />
                      <span className="alona-trace-meta-mono">{selectedSpan.target}</span>
                    </>
                  )}
                </span>

                <span className={`alona-trace-meta-item ${isAbnormal ? 'alona-is-danger-text' : ''}`}>
                  <TraceStatusIcon status={selectedSpan.status} size={12} />
                  <span>
                    {selectedSpan.status}
                    {selectedSpan.reason ? ` (${selectedSpan.reason})` : ''}
                  </span>
                </span>

                <span className="alona-trace-meta-item">
                  <Clock size={12} aria-hidden="true" />
                  <span className="alona-trace-meta-mono">{formatDurationMs(spanDurationMs)}</span>
                  {offsetMs !== null && (
                    <span className="text-[var(--color-ink-muted)]">({formatRelativeOffset(offsetMs)})</span>
                  )}
                </span>
              </div>
            )}

            {/* 关联日志列表 */}
            {logsError ? (
              <div className="alona-trace-step-empty alona-is-error">{logsError}</div>
            ) : logsLoading && logs.length === 0 ? (
              <div className="alona-trace-step-empty">
                <Loader2 size={14} className="animate-spin text-[var(--color-accent)]" aria-hidden="true" />
                <span>{ui.logsTraceLoadingLogs}</span>
              </div>
            ) : logs.length === 0 ? (
              <div className="alona-trace-step-empty">{ui.logsTraceNoStepLogs}</div>
            ) : (
              <Tooltip.Provider delayDuration={200}>
                <div className="alona-trace-step-log-list">
                  {logs.map((record) => {
                    const level = formatLogLevel(record.level);
                    const location = parseSourceLocation(record.attrs);
                    const expanded = expandedLogIds.has(record.record_id);

                    return (
                      <div key={record.record_id} className="alona-trace-step-log-item">
                        <div className="alona-trace-step-log-row">
                          <button
                            type="button"
                            className="alona-trace-step-log-expand"
                            aria-expanded={expanded}
                            aria-label={ui.logsDetails}
                            onClick={() => toggleLogExpand(record.record_id)}
                          >
                            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          </button>

                          <span className="alona-trace-step-log-time">{formatLogTimeMobile(record.time)}</span>

                          <span className={`alona-trace-lvl-badge ${level.colorClass}`}>
                            {level.display === 'WARNING' ? 'WARN' : level.display}
                          </span>

                          {location ? (
                            <Tooltip.Root>
                              <Tooltip.Trigger asChild>
                                <button
                                  type="button"
                                  className="alona-trace-loc-btn"
                                  onClick={() => onCopyText(location.fullPath, ui.logsSourceLocationCopied)}
                                >
                                  <FileCode2 size={11} aria-hidden="true" />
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

                          <span className="alona-trace-step-log-msg">{record.message}</span>
                        </div>

                        {expanded && (
                          <pre className="alona-trace-step-log-pre">
                            {JSON.stringify(record, null, 2)}
                          </pre>
                        )}
                      </div>
                    );
                  })}

                  {logsNextCursor && (
                    <div className="alona-trace-load-more-wrap">
                      <button
                        type="button"
                        className="alona-trace-inline-action"
                        disabled={logsLoading}
                        onClick={onLoadMoreLogs}
                      >
                        {logsLoading && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
                        <span>{ui.logsTraceLoadMoreLogs}</span>
                      </button>
                    </div>
                  )}
                </div>
              </Tooltip.Provider>
            )}
          </>
        ) : selectedSpan ? (
          <div className="alona-trace-details-content">
            {/* 区块 1：步骤身份与时间线 */}
            <div className="alona-trace-detail-kv-grid">
              <div className="alona-trace-kv-item">
                <span className="alona-trace-kv-label">
                  <Hash size={12} aria-hidden="true" />
                  <span>{ui.logsTraceStepId}</span>
                </span>
                <button
                  type="button"
                  className="alona-trace-kv-copy"
                  title={selectedSpan.span_id}
                  onClick={() => onCopyText(selectedSpan.span_id, ui.logsTraceCopied)}
                >
                  <span>{shortenTraceId(selectedSpan.span_id)}</span>
                  {copiedValue === selectedSpan.span_id ? (
                    <Check size={11} className="text-[var(--color-success)]" aria-hidden="true" />
                  ) : (
                    <Copy size={11} className="text-[var(--color-accent)]" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="alona-trace-kv-item">
                <span className="alona-trace-kv-label">
                  <Clock size={12} aria-hidden="true" />
                  <span>{ui.logsTraceTimeWindow}</span>
                </span>
                <span
                  className="alona-trace-kv-val"
                  title={`${formatLogTimeMobile(selectedSpan.started_at)} → ${selectedSpan.ended_at ? formatLogTimeMobile(selectedSpan.ended_at) : ui.logsTraceUnobservedEnd}${offsetMs !== null ? ` (${formatRelativeOffset(offsetMs)})` : ''}`}
                >
                  <span className="truncate">
                    {formatLogTimeMobile(selectedSpan.started_at)} →{' '}
                    {selectedSpan.ended_at ? formatLogTimeMobile(selectedSpan.ended_at) : ui.logsTraceUnobservedEnd}
                    {offsetMs !== null ? ` (${formatRelativeOffset(offsetMs)})` : ''}
                  </span>
                </span>
              </div>

              <div className="alona-trace-kv-item">
                <span className="alona-trace-kv-label">
                  <Server size={12} aria-hidden="true" />
                  <span>{ui.logsTraceCallDirection}</span>
                </span>
                <span
                  className="alona-trace-kv-val"
                  title={`${selectedSpan.source || 'core'}${selectedSpan.target ? ` → ${selectedSpan.target}` : ''}`}
                >
                  <span className="truncate">{selectedSpan.source || 'core'}</span>
                  {selectedSpan.target && (
                    <>
                      <ArrowRight size={11} className="shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
                      <span className="truncate">{selectedSpan.target}</span>
                    </>
                  )}
                </span>
              </div>

              <div className="alona-trace-kv-item">
                <span className="alona-trace-kv-label">
                  <SlidersHorizontal size={12} aria-hidden="true" />
                  <span>{ui.logsTraceOperation}</span>
                </span>
                <span className="alona-trace-kv-val">
                  {selectedSpan.operation || selectedSpan.name} · {getCategoryLabel(selectedSpan.category, ui)}
                </span>
              </div>

              {selectedSpan.parent_span_id && (
                <div className="alona-trace-kv-item">
                  <span className="alona-trace-kv-label">
                    <Hash size={12} aria-hidden="true" />
                    <span>{ui.logsTraceParentStepId}</span>
                  </span>
                  <button
                    type="button"
                    className="alona-trace-kv-link"
                    onClick={() => selectedSpan.parent_span_id && onSelectParentSpan(selectedSpan.parent_span_id)}
                  >
                    {shortenTraceId(selectedSpan.parent_span_id)}
                  </button>
                </div>
              )}

              {(extraAttrs.phase || extraAttrs.matchedEventId || extraAttrs.ackCount !== null) && (
                <div className="alona-trace-kv-item">
                  <span className="alona-trace-kv-label">
                    <FileText size={12} aria-hidden="true" />
                    <span>{ui.logsTraceExecAttrs}</span>
                  </span>
                  <span className="alona-trace-kv-val">
                    {[
                      extraAttrs.phase ? `phase: ${extraAttrs.phase}` : null,
                      extraAttrs.ackCount !== null ? `ack_count: ${extraAttrs.ackCount}` : null,
                      extraAttrs.matchedEventId ? `matched: ${shortenTraceId(extraAttrs.matchedEventId)}` : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                </div>
              )}
            </div>

            {/* 区块 2：错误与部分结果诊断（仅存在时展示） */}
            {(selectedSpan.error_code || selectedSpan.reason || selectedSpan.partial) && (
              <div className="alona-trace-error-diag-card">
                <AlertOctagon size={14} className="shrink-0 text-[var(--color-danger)]" aria-hidden="true" />
                <div className="alona-trace-error-diag-text">
                  <span className="font-semibold text-[var(--color-danger)]">
                    {getStatusLabel(selectedSpan.status, selectedSpan.reason, false, ui)}
                  </span>
                  {selectedSpan.error_code && (
                    <span className="alona-trace-meta-mono"> · {selectedSpan.error_code}</span>
                  )}
                  {selectedSpan.reason && (
                    <span className="alona-trace-meta-mono"> · reason: {selectedSpan.reason}</span>
                  )}
                  {selectedSpan.partial && (
                    <span className="ml-2 rounded bg-[var(--color-warning-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--color-warning-ink)]">
                      {ui.logsTracePartialResult}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* 区块 3：发送回执统计（仅 send 类携带 receipt 时展示 4 格卡片） */}
            {receipt && (
              <div className="alona-trace-receipt-block">
                <div className="alona-trace-receipt-head">
                  <span className="alona-trace-receipt-title">
                    <Send size={13} className="text-[var(--color-success)]" aria-hidden="true" />
                    <span>{ui.logsTraceReceiptTitle}</span>
                  </span>
                  <span className="alona-trace-receipt-status">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    <span>receipt: {receipt.receipt}</span>
                  </span>
                </div>

                <div className="alona-trace-receipt-grid">
                  <div className={`alona-trace-receipt-card ${receipt.accepted > 0 ? 'alona-is-positive' : ''}`}>
                    <div className="alona-trace-receipt-card-top">
                      <CheckCircle2 size={13} aria-hidden="true" />
                      <span>{ui.logsTraceReceiptAccepted}</span>
                    </div>
                    <div className="alona-trace-receipt-num">{receipt.accepted}</div>
                    <div className="alona-trace-receipt-sub">accepted</div>
                  </div>

                  <div className={`alona-trace-receipt-card ${receipt.rejected > 0 ? 'alona-is-negative' : ''}`}>
                    <div className="alona-trace-receipt-card-top">
                      <XCircle size={13} aria-hidden="true" />
                      <span>{ui.logsTraceReceiptRejected}</span>
                    </div>
                    <div className="alona-trace-receipt-num">{receipt.rejected}</div>
                    <div className="alona-trace-receipt-sub">rejected</div>
                  </div>

                  <div className={`alona-trace-receipt-card ${receipt.unknown > 0 ? 'alona-is-warning' : ''}`}>
                    <div className="alona-trace-receipt-card-top">
                      <HelpCircle size={13} aria-hidden="true" />
                      <span>{ui.logsTraceReceiptUnknown}</span>
                    </div>
                    <div className="alona-trace-receipt-num">{receipt.unknown}</div>
                    <div className="alona-trace-receipt-sub">unknown</div>
                  </div>

                  <div className="alona-trace-receipt-card">
                    <div className="alona-trace-receipt-card-top">
                      <CircleSlash size={13} aria-hidden="true" />
                      <span>{ui.logsTraceReceiptNotAttempted}</span>
                    </div>
                    <div className="alona-trace-receipt-num">{receipt.notAttempted}</div>
                    <div className="alona-trace-receipt-sub">not_attempted</div>
                  </div>
                </div>
              </div>
            )}

            {/* 区块 4：调用链采集完整度与缺口 */}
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
                <span className="alona-trace-meta-mono text-[11px] text-[var(--color-ink-muted)]">
                  partial: {String(selectedSpan.partial)}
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
                        {formatLogTimeMobile(gap.from)} ~ {formatLogTimeMobile(gap.to)}
                      </span>
                      {gap.count !== null && (
                        <span className="alona-trace-meta-mono">({gap.count})</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

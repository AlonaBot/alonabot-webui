import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { keepPreviousData, skipToken, useQuery } from '@tanstack/react-query';
import { getTraceLogs, getTraceSpans, locateTraceSpan, type ExecutionReport, type SpanSummary, type TraceDetailResponse } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Panel } from './DetailBlocks';
import { matchingToolSpan } from './executionFormat';
import { SpanWaterfallTree } from './SpanWaterfallTree';
import { StepInspectorPanel, type StepLogScope } from './StepInspectorPanel';
import { buildSpanTreeRows, computeWaterfallScale, type SpanTree } from './traceFormat';
import { spanTitle } from './traceIcons';

const logPageSize = 20;

interface TechnicalDetailsProps {
  detail: TraceDetailResponse;
  spanTree: SpanTree;
  report?: ExecutionReport;
  span?: SpanSummary;
  view: 'chain' | 'logs';
  copiedValue: string | null;
  onCopyText: (text: string) => void;
}

/** TechnicalDetails 显示调用链或关联日志，两个视图共用同一个选中步骤。 */
export function TechnicalDetails({ detail, spanTree, report, span, view, copiedValue, onCopyText }: TechnicalDetailsProps): JSX.Element {
  const ui = useUI();
  const selectedTraceId = detail.trace.trace_id;
  const [error, setError] = useState<Error>();
  const failedParentRef = useRef<string | null>(null);
  const [spansById, setSpansById] = useState(() => new Map([...(detail.root_span ? [detail.root_span] : []), ...Object.values(spanTree).flat()].map(s => [s.span_id, s])));
  const [childrenOrder, setChildrenOrder] = useState(() => new Map(Object.entries(spanTree).map(([parent, spans]) => [parent, spans.map(s => s.span_id)])));
  const [moreCursorByParent, setMoreCursorByParent] = useState(() => new Map<string, string | null>());
  const [expandedSpanIds, setExpandedSpanIds] = useState(() => new Set(Object.keys(spanTree)));
  const [loadingParents, setLoadingParents] = useState<Set<string>>(() => new Set());
  // 活跃调用轮询刷新 spanTree 时就地合并，保留用户已展开节点、选中步骤与翻页位置。
  useEffect(() => {
    setSpansById(prev => {
      const next = new Map(prev);
      if (detail.root_span) next.set(detail.root_span.span_id, detail.root_span);
      for (const s of Object.values(spanTree).flat()) next.set(s.span_id, s);
      return next;
    });
    setChildrenOrder(prev => {
      const next = new Map(prev);
      for (const [parent, spans] of Object.entries(spanTree)) {
        const existing = prev.get(parent) ?? [];
        const incomingIds = spans.map(s => s.span_id);
        const incomingSet = new Set(incomingIds);
        const extra = existing.filter(id => !incomingSet.has(id));
        next.set(parent, [...incomingIds, ...extra]);
      }
      return next;
    });
  }, [detail.root_span, spanTree]);
  const loadedSpans = [...spansById.values()];
  const pendingParent = report?.stage === 'tool' && loadedSpans.find(s => s.span_id !== detail.trace.root_span_id && s.child_count > 0
    && (!childrenOrder.has(s.span_id) || moreCursorByParent.get(s.span_id)));
  const matched = report && !pendingParent && !error ? matchingToolSpan(report, loadedSpans) : undefined;
  const [focus, setSelectedSpanId] = useState<string | null>(null);
  const selectedSpanId = focus ?? span?.span_id ?? matched?.span_id ?? null;
  const showLogs = !report || (matched !== undefined && selectedSpanId === matched.span_id);
  const [logScope, setLogScope] = useState<StepLogScope>('direct');
  const logScopeKey = `${selectedSpanId}:${logScope}`;
  // 换了步骤或范围后回到第一页。
  const [logPosition, setLogPosition] = useState<{ key: string; page: number; cursor?: string }>({ key: logScopeKey, page: 1 });
  const { page: logPage, cursor: logCursor } = logPosition.key === logScopeKey ? logPosition : { page: 1, cursor: undefined };
  // 普通步骤按需加载。工具日志需排除其他同名重叠步骤，展开技术信息后逐层核对。
  const loadChildren = useCallback((parent: string): void => {
    if (loadingParents.has(parent)) return;
    const cursor = moreCursorByParent.get(parent) ?? undefined;
    setError(undefined);
    failedParentRef.current = null;
    setLoadingParents(prev => new Set(prev).add(parent));
    void getTraceSpans(selectedTraceId, { parentSpanId: parent, limit: 100, cursor })
      .then(page => {
        setSpansById(prev => {
          const next = new Map(prev);
          for (const child of page.spans) next.set(child.span_id, child);
          return next;
        });
        setChildrenOrder(prev => new Map(prev).set(parent, [...(prev.get(parent) ?? []), ...page.spans.map(s => s.span_id)]));
        setMoreCursorByParent(prev => new Map(prev).set(parent, page.next_cursor));
      }).catch((err: unknown) => {
        failedParentRef.current = parent;
        setError(err instanceof Error ? err : new Error(String(err)));
      }).finally(() => setLoadingParents(prev => {
        const next = new Set(prev);
        next.delete(parent);
        return next;
      }));
  }, [selectedTraceId, loadingParents, moreCursorByParent]);

  const handleRetrySpans = (): void => {
    const target = failedParentRef.current ?? (pendingParent ? pendingParent.span_id : null);
    setError(undefined);
    failedParentRef.current = null;
    if (target) loadChildren(target);
  };

  useEffect(() => {
    if (pendingParent && !error && !loadingParents.size) loadChildren(pendingParent.span_id);
  }, [error, loadingParents, pendingParent, loadChildren]);

  function handleToggleExpandSpan(span: SpanSummary): void {
    const next = new Set(expandedSpanIds);
    if (next.has(span.span_id)) next.delete(span.span_id);
    else {
      next.add(span.span_id);
      if (!childrenOrder.has(span.span_id) && span.child_count) loadChildren(span.span_id);
    }
    setExpandedSpanIds(next);
  }

  // 定位并选中父步骤
  const handleSelectParentSpan = useCallback((parentSpanId: string): void => {
    setLogScope('direct');
    if (spansById.has(parentSpanId)) {
      setSelectedSpanId(parentSpanId);
      return;
    }
    void locateTraceSpan(selectedTraceId, parentSpanId).then((res) => {
      setSpansById(prev => {
        const next = new Map(prev);
        for (const s of res.path) next.set(s.span_id, s);
        return next;
      });
      setExpandedSpanIds(prev => {
        const next = new Set(prev);
        for (const s of res.path) next.add(s.span_id);
        return next;
      });
      setSelectedSpanId(parentSpanId);
    }).catch(setError);
  }, [selectedTraceId, spansById]);

  const logs = useQuery({ queryKey: ['trace', selectedTraceId, 'logs', logScopeKey, logCursor], throwOnError: false, placeholderData: keepPreviousData,
    queryFn: view === 'logs' && showLogs ? ({ signal }) => getTraceLogs(selectedTraceId, { limit: logPageSize, cursor: logCursor,
      ...(logScope !== 'all' && selectedSpanId && { spanId: selectedSpanId, scope: logScope }) }, signal) : skipToken });
  function changeLogPage(page: number): void {
    const cursor = page > logPage ? logs.data?.next_cursor : logs.data?.prev_cursor;
    setLogPosition({ key: logScopeKey, page, cursor: page === 1 ? undefined : cursor ?? undefined });
  }

  const scale = computeWaterfallScale(detail.trace, loadedSpans);
  const rows = buildSpanTreeRows({ rootSpan: detail.root_span, spansById, childrenOrderByParent: childrenOrder,
    expandedIds: expandedSpanIds, loadingParents, moreCursorByParent });
  const selected = selectedSpanId ? spansById.get(selectedSpanId) : undefined;
  const parent = selected?.parent_span_id ? spansById.get(selected.parent_span_id) : undefined;
  return <div className="space-y-3 text-xs">
    {error && (
      <p role="alert" className="flex flex-wrap items-center gap-2 text-[var(--color-danger)]">
        <span>{error.message}</span>
        <Button size="sm" onClick={handleRetrySpans}>{ui.retry}</Button>
      </p>
    )}
    {view === 'chain' && <Panel className="p-0"><SpanWaterfallTree rows={rows} scale={scale} selectedSpanId={selectedSpanId}
      onSelectSpan={s => { setSelectedSpanId(s.span_id); setLogScope('direct'); }} onToggleExpand={handleToggleExpandSpan}
      onLoadMoreChildren={loadChildren} logsOnly={detail.coverage.spans === 'logs_only'} /></Panel>}
    <StepInspectorPanel view={view} detail={detail} selectedSpan={selected ?? null}
      parentName={parent && spanTitle(parent, ui)} logScope={logScope} onLogScopeChange={report ? undefined : setLogScope} logs={logs.data?.logs ?? []}
      logsLoading={logs.isLoading || (!!pendingParent && !error)} logsFetching={logs.isFetching && !logs.isLoading}
      logsError={logs.error?.message ?? null} onRetryLogs={() => void logs.refetch()} logPage={logPage} hasMoreLogs={!!logs.data?.next_cursor} onLogPage={changeLogPage}
      onSelectParentSpan={handleSelectParentSpan} onCopyText={onCopyText} copiedValue={copiedValue} />
  </div>;
}

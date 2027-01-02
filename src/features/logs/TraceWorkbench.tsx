import { LocalTime } from '@/components/LocalTime';
import { keepPreviousData, useQueries, useQuery, skipToken, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeft, RefreshCw, MousePointerClick } from 'lucide-react';
import { AdminAPIError } from '@/api/client';
import { getTraceDetail, getTraceSpans, getTraceExecutions, queryTraceLogs, subscribeTraceStream,
  type ExecutionReport, type SpanSummary, type CaptureStatus, type TraceQueryCounts, type TraceQueryResponse } from '@/api/logs';
import type { AdapterInstance } from '@/api/instances';
import type { Package } from '@/api/packages';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { ContentSwap } from '@/ui/ContentSwap';
import { EmptyState, LoadingRows, Skeleton } from '@/ui/EmptyState';
import { PulseDot } from '@/ui/PulseDot';
import { Select } from '@/ui/Select';
import { TabBar } from '@/ui/Tabs';
import { Tooltip } from '@/ui/Tooltip';
import { Fields, Pager, type Field } from './DetailBlocks';
import { ExecutionDetails } from './ExecutionDetails';
import { executionSteps, executionStatus, stepStatus, stepTabs, stepTitle, userMessage, type DetailTab } from './executionFormat';
import { LiveControls } from './LiveControls';
import { callRows, liveCallPhase } from './liveTasksFormat';
import type { LogFilterState } from './logsFormat';
import { spanFields } from './spanFields';
import { TechnicalDetails } from './TechnicalDetails';
import { TraceStreamList } from './TraceStreamList';
import { useLiveTasks } from './useLiveTasks';
import { callTitle, getStatusLabel, isLivePhase, isNormalStatus, spanTitle, statusBadgeClass } from './traceIcons';
import { buildTraceQueryParams, clampSplitRatio, compareSeq, computeDurationMs, DEFAULT_SPLIT_RATIO, formatDurationMs, hidesIdleJobs,
  loadSplitRatio, MAX_SPLIT_RATIO, mergeRefetchedTracePage, MIN_SPLIT_RATIO, normalizeTraceId, resolveTraceEntryCategory, ROOT_BUCKET,
  saveSplitRatio, TRACE_PAGE_SIZE, type SpanTree, type TraceEntryScope, type TraceOutcomeFilter } from './traceFormat';

interface TraceWorkbenchProps {
  readonly active?: boolean;
  readonly filter: LogFilterState;
  readonly packages: Package[];
  readonly instances: AdapterInstance[];
  readonly isLive: boolean;
  readonly initialTraceId: string | null;
  readonly onConsumeInitialTraceId: () => void;
  readonly onCountsChange: (counts: TraceQueryCounts | null) => void;
  readonly onStreamStateChange: (state: 'waiting' | 'live' | 'paused' | 'disconnected') => void;
  readonly onCopyError: (error: string | null) => void;
}

const messagePollMs = 2000;
/** 有筛选时，一次调用会连续推送多条更新，合并到这段时间后只重读一次列表。 */
const filteredReloadMs = 1000;

/** loadSpanTree 读取调用步骤树。Agent 调用的步骤很多，只展开到第一处分叉，其余由调用链按需读取。 */
async function loadSpanTree(traceId: string, agent: boolean, signal: AbortSignal): Promise<{ seq: string; tree: SpanTree }> {
  const tree: SpanTree = {};
  async function load(parentSpanId?: string): Promise<string> {
    const spans: SpanSummary[] = [];
    let page = await getTraceSpans(traceId, { parentSpanId, limit: 100 }, signal);
    spans.push(...page.spans);
    while (page.next_cursor) {
      page = await getTraceSpans(traceId, { parentSpanId, cursor: page.next_cursor, limit: 100 }, signal);
      spans.push(...page.spans);
    }
    tree[parentSpanId ?? ROOT_BUCKET] = spans;
    if (!agent || spans.length === 1) await Promise.all(spans.filter(span => span.child_count > 0).map(span => load(span.span_id)));
    return page.snapshot_seq;
  }
  return { seq: await load(), tree };
}

function isTraceUnavailableError(err: unknown): boolean {
  if (!(err instanceof AdminAPIError)) return false;
  if (err.status === 412 && (!err.reason || err.reason === 'trace_disabled')) return true;
  if (err.status === 404 && !err.reason) return true;
  return false;
}

export function TraceWorkbench(props: TraceWorkbenchProps): JSX.Element {
  const {
    active = true,
    filter,
    packages,
    instances,
    isLive,
    initialTraceId,
    onConsumeInitialTraceId,
    onCountsChange,
    onStreamStateChange,
    onCopyError,
  } = props;
  const ui = useUI();
  const client = useQueryClient();

  // 1. 搜索输入防抖，避免每次击键都发起服务端查询
  const [debouncedQuery, setDebouncedQuery] = useState(filter.query);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filter.query), 220);
    return () => window.clearTimeout(timer);
  }, [filter.query]);

  const effectiveFilter = useMemo(
    () => ({ ...filter, query: debouncedQuery }),
    [filter, debouncedQuery],
  );

  // 2. 主列表状态（保留上次分页/筛选数据直至新结果就绪，避免列表清空坍塌）
  const [pageError, setPageError] = useState<string | null>(null);
  const [liveCapture, setLiveCapture] = useState<CaptureStatus | null>(null);
  const [{ page, cursor: pageCursor }, setPosition] = useState<{ page: number; cursor?: string }>({ page: 1 });
  const [total, setTotal] = useState<number>();
  const [reloadNonce, setReloadNonce] = useState(0);
  const linkedTrace = useRef(initialTraceId);
  const pendingEntrySelectionRef = useRef(false);
  const [selected, setSelected] = useState(initialTraceId);
  const [activeStep, setActiveStep] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(!!initialTraceId);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(!!initialTraceId);
  const [tab, setTab] = useState<DetailTab | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const live = useLiveTasks(active);
  const [isResizing, setIsResizing] = useState(false);
  const [entryScope, setEntryScope] = useState<TraceEntryScope>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<TraceOutcomeFilter>('all');
  const [splitRatio, setSplitRatio] = useState<number>(() => loadSplitRatio());
  const workbenchRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const detailScrollRef = useRef<HTMLDivElement>(null);
  const listScrollTopRef = useRef(0);
  const detailScrollTopRef = useRef(0);
  const splitRatioRef = useRef(splitRatio);
  splitRatioRef.current = splitRatio;

  // 切回调用视图标签时恢复左右两栏滚动位置。
  useLayoutEffect(() => {
    if (!active) return;
    if (listScrollRef.current) listScrollRef.current.scrollTop = listScrollTopRef.current;
    if (detailScrollRef.current) detailScrollRef.current.scrollTop = detailScrollTopRef.current;
  }, [active]);
  const handleSplitterPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !workbenchRef.current) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    setIsResizing(true);
  };

  const handleSplitterPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!isResizing || !workbenchRef.current) return;
    const rect = workbenchRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const nextRatio = clampSplitRatio(((event.clientX - rect.left) / rect.width) * 100);
    setSplitRatio(nextRatio);
  };

  const handleSplitterPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!isResizing) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setIsResizing(false);
    saveSplitRatio(splitRatioRef.current);
  };

  const handleSplitterDoubleClick = (): void => {
    setSplitRatio(DEFAULT_SPLIT_RATIO);
    saveSplitRatio(DEFAULT_SPLIT_RATIO);
  };

  const handleSplitterKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = clampSplitRatio(splitRatio - 2);
      setSplitRatio(next);
      saveSplitRatio(next);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = clampSplitRatio(splitRatio + 2);
      setSplitRatio(next);
      saveSplitRatio(next);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setSplitRatio(DEFAULT_SPLIT_RATIO);
      saveSplitRatio(DEFAULT_SPLIT_RATIO);
    }
  };

  // 3. 复制调用编号与正文
  const handleCopyText = useCallback((value: string): void => {
    onCopyError(null);
    if (!navigator.clipboard) {
      onCopyError(ui.logsClipboardUnavailable);
      return;
    }
    void navigator.clipboard.writeText(value)
      .then(() => {
        setCopiedValue(value);
        window.setTimeout(() => {
          setCopiedValue(current => (current === value ? null : current));
        }, 1600);
      })
      .catch((err: unknown) => {
        onCopyError(err instanceof Error ? err.message : String(err));
      });
  }, [onCopyError, ui.logsClipboardUnavailable]);

  // 4. 筛选先于分页，跳转指定的调用独立读取。
  useEffect(() => {
    if (initialTraceId) onConsumeInitialTraceId();
  }, [initialTraceId, onConsumeInitialTraceId]);
  const spec = useMemo(() => buildTraceQueryParams(effectiveFilter, packages, instances, entryScope, outcomeFilter),
    [effectiveFilter, packages, instances, entryScope, outcomeFilter]);
  useEffect(() => {
    setPosition({ page: 1 });
    setTotal(undefined);
    setPageError(null);
  }, [spec]);
  const listQueryKey = useMemo(
    () => ['traces', 'list', spec.params, pageCursor ?? null] as const,
    [spec.params, pageCursor],
  );
  const listQuery = useQuery({
    queryKey: listQueryKey,
    queryFn: spec.empty ? skipToken : ({ signal }) => queryTraceLogs({ ...spec.params, cursor: pageCursor }, signal),
    placeholderData: keepPreviousData,
    throwOnError: false,
    enabled: active,
    retry: false,
  });
  const { refetch: refetchList } = listQuery;
  const listData = spec.empty ? undefined : listQuery.data;
  const isCursorExpired = !spec.empty && listQuery.isError && !!pageCursor
    && listQuery.error instanceof AdminAPIError && listQuery.error.status === 409 && listQuery.error.reason === 'cursor_expired';
  const traceUnavailable = !spec.empty && listQuery.isError && isTraceUnavailableError(listQuery.error);
  const listError = pageError ?? (!spec.empty && listQuery.isError && !traceUnavailable && !isCursorExpired
    ? listQuery.error.message : null);
  const rows = useMemo(
    () => (spec.empty || listQuery.isError ? [] : (listData?.rows.map(row => row.trace) ?? [])),
    [spec.empty, listQuery.isError, listData],
  );
  const capture = liveCapture ?? listData?.capture ?? null;
  const prevCursor = listData?.prev_cursor ?? null;
  const nextCursor = listData?.next_cursor ?? null;
  const resumeCursor = listQuery.isPlaceholderData ? null : (listData?.resume_cursor ?? null);
  const listInitialLoading = !spec.empty && listQuery.isPending;
  const listRefreshing = !spec.empty && listQuery.isFetching && !listQuery.isPending;

  useEffect(() => {
    if (isCursorExpired) setPosition({ page: 1 });
  }, [isCursorExpired]);

  useEffect(() => {
    if (!active) return;
    if (spec.empty) {
      onCountsChange(null);
      setTotal(undefined);
      return;
    }
    if (listData?.counts && !listQuery.isPlaceholderData) {
      setTotal(listData.counts.traces);
      onCountsChange(listData.counts);
    }
  }, [active, spec.empty, listData, listQuery.isPlaceholderData, onCountsChange]);

  useEffect(() => {
    setLiveCapture(null);
  }, [listQueryKey, reloadNonce]);

  const reloadList = useCallback((): Promise<unknown> | undefined => {
    setPageError(null);
    setReloadNonce(n => n + 1);
    return spec.empty ? undefined : refetchList();
  }, [spec.empty, refetchList]);

  const reloadListRef = useRef(reloadList);
  reloadListRef.current = reloadList;
  const effectiveFilterRef = useRef(effectiveFilter);
  effectiveFilterRef.current = effectiveFilter;
  const specParamsRef = useRef(spec.params);
  specParamsRef.current = spec.params;
  const hasServerFilterRef = useRef(spec.hasServerFilter);
  hasServerFilterRef.current = spec.hasServerFilter;

  async function changePage(next: number): Promise<void> {
    setPageError(null);
    if (next === 1) return setPosition({ page: 1 });
    if (page > 1) return setPosition({ page: next, cursor: (next > page ? nextCursor : prevCursor) ?? undefined });
    // 实时插入的新调用会把旧的挤出第一页，翻页前重新取第一页的游标才不会漏掉它们。
    try {
      const first = await queryTraceLogs(spec.params);
      if (first.next_cursor) setPosition({ page: next, cursor: first.next_cursor });
    } catch (error) {
      setPageError(error instanceof Error ? error.message : String(error));
    }
  }

  const atTop = useRef(true);
  const readingRow = useRef<{ id: string; top: number } | null>(null);
  const subscribedKey = useRef<typeof listQueryKey | null>(null);
  const shouldSubscribe = active && isLive && filter.date === 'today' && !pageCursor && !!resumeCursor;
  // 非订阅态的状态上报独立于 SSE 生命周期，避免后台 refetch 或重渲染打断已建立的连接。
  useEffect(() => {
    if (!shouldSubscribe) subscribedKey.current = null;
    if (!active || shouldSubscribe) return;
    onStreamStateChange(listQuery.isFetching && isLive ? 'waiting' : 'paused');
  }, [active, shouldSubscribe, listQuery.isFetching, isLive, onStreamStateChange]);

  useEffect(() => {
    if (!shouldSubscribe || !resumeCursor) return;
    // 重读同一列表后会从新游标续订，不必退回等待状态。
    if (subscribedKey.current !== listQueryKey) onStreamStateChange('waiting');
    subscribedKey.current = listQueryKey;
    let reloadTimer: number | undefined;
    let reloadController: AbortController | null = null;
    let disposed = false;
    const unsubscribe = subscribeTraceStream({
      cursor: resumeCursor,
      onReady: payload => { setLiveCapture(payload.capture); onStreamStateChange('live'); },
      onCapture: payload => setLiveCapture(payload.capture),
      onTrace: incoming => {
        if (incoming.root_category !== 'event' && incoming.root_category !== 'command') return;
        if (incoming.idle && hidesIdleJobs(effectiveFilterRef.current)) return;
        // 筛选条件由服务端判断，合并重读结果以保留向下浏览时的滚动锚定。
        if (hasServerFilterRef.current) {
          reloadTimer ??= window.setTimeout(() => {
            reloadTimer = undefined;
            reloadController?.abort();
            const controller = new AbortController();
            reloadController = controller;
            void queryTraceLogs(specParamsRef.current, controller.signal)
              .then(fresh => {
                if (disposed || controller.signal.aborted) return;
                client.setQueryData<TraceQueryResponse>(listQueryKey, current =>
                  mergeRefetchedTracePage(current, fresh, atTop.current),
                );
              })
              .catch(() => undefined);
          }, filteredReloadMs);
          return;
        }
        client.setQueryData<TraceQueryResponse>(listQueryKey, current => {
          if (!current) return current;
          const existingIndex = current.rows.findIndex(row => row.trace.trace_id === incoming.trace_id);
          if (existingIndex === -1) {
            // 向下浏览时保留末尾的调用，避免正在看的内容被挤出列表。
            const nextRows = [{ trace: incoming }, ...current.rows].slice(0, atTop.current ? TRACE_PAGE_SIZE : undefined);
            const nextCounts = current.counts ? { ...current.counts, traces: current.counts.traces + 1 } : current.counts;
            return { ...current, rows: nextRows, counts: nextCounts };
          }
          if (compareSeq(incoming.seq, current.rows[existingIndex].trace.seq) <= 0) return current;
          const nextRows = current.rows.slice();
          nextRows[existingIndex] = { ...nextRows[existingIndex], trace: incoming };
          return { ...current, rows: nextRows };
        });
      },
      onReset: () => reloadListRef.current(),
      onError: () => onStreamStateChange('disconnected'),
    });
    return () => {
      disposed = true;
      window.clearTimeout(reloadTimer);
      reloadController?.abort();
      unsubscribe();
    };
  }, [shouldSubscribe, resumeCursor, client, listQueryKey, onStreamStateChange]);

  // 5. 实时任务与历史快照分开加载，任一查询失败仍可使用另一侧数据。
  const showLive = outcomeFilter === 'all' && (entryScope === 'all' || entryScope === 'agent');
  const merged = callRows(live.data, rows);
  const calls = showLive ? merged : merged.filter(row => !row.live);
  // 向下浏览时，上方插入新调用后仍停在原来的调用上。Safari 没有滚动锚定，因此由这里统一处理。
  const callIds = calls.map(row => row.id).join();
  useLayoutEffect(() => {
    const list = listScrollRef.current;
    const reading = readingRow.current;
    if (!list || !reading || atTop.current) return;
    const row = list.querySelector(`[data-call="${CSS.escape(reading.id)}"]`);
    if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - reading.top;
  }, [callIds]);
  const current = calls.find(row => row.id === selected);
  const firstId = calls[0]?.id;
  // 切换入口筛选时等新列表就绪后再切换选中项，避免右侧详情先闪回空态再重绘。
  useEffect(() => {
    if (!pendingEntrySelectionRef.current || listQuery.isPlaceholderData || listQuery.isFetching) return;
    pendingEntrySelectionRef.current = false;
    setActiveStep(null);
    if (window.innerWidth <= 860) {
      setSelected(null);
      setExpanded(false);
      setMobileDetailOpen(false);
      return;
    }
    setSelected(firstId ?? null);
    setExpanded(false);
  }, [firstId, listQuery.isPlaceholderData, listQuery.isFetching]);
  useEffect(() => {
    if (selected || !firstId || (showLive && live.query.isPending) || window.innerWidth <= 860) return;
    setSelected(firstId);
    setExpanded(false);
  }, [firstId, selected, showLive, live.query.isPending]);
  function changeEntry(key: TraceEntryScope): void {
    if (entryScope === key) return;
    linkedTrace.current = null;
    pendingEntrySelectionRef.current = true;
    setEntryScope(key);
  }
  function changeOutcome(next: TraceOutcomeFilter): void {
    if (outcomeFilter === next) return;
    linkedTrace.current = null;
    pendingEntrySelectionRef.current = true;
    setOutcomeFilter(next);
  }
  function resetQuickFilters(): void {
    if (entryScope === 'all' && outcomeFilter === 'all') return;
    linkedTrace.current = null;
    pendingEntrySelectionRef.current = true;
    setEntryScope('all');
    setOutcomeFilter('all');
  }
  const traceId = normalizeTraceId(selected);
  const running = current?.live;
  const version = running
    ? JSON.stringify([running.tasks.map(task => task.updated_at_ms), running.confirmations.map(request => request.id)])
    : current?.trace?.seq;
  const previous = useRef({ traceId, version, reloadNonce, running: !!running });
  useEffect(() => {
    const last = previous.current;
    previous.current = { traceId, version, reloadNonce, running: !!running };
    if (!traceId || last.traceId !== traceId) return;
    if (last.running && !running && live.data) {
      linkedTrace.current = traceId;
      reloadList();
    }
    else if (last.reloadNonce !== reloadNonce || (version && last.version && last.version !== version)) {
      void client.invalidateQueries({ queryKey: ['trace', traceId] });
    }
  }, [client, traceId, version, reloadNonce, running, live.data, reloadList]);
  const detail = useQuery({ queryKey: ['trace', traceId, 'detail'], throwOnError: false, enabled: active,
    queryFn: traceId ? ({ signal }) => getTraceDetail(traceId, signal) : skipToken });
  const agents = new Set(packages.filter(pkg => pkg.Role === 'agent').map(pkg => pkg.ID));
  const agentCall = !!detail.data && resolveTraceEntryCategory(detail.data.trace, agents) === 'agent';
  const layer = useQuery({ queryKey: ['trace', traceId, 'spans', agentCall], throwOnError: false, enabled: active,
    queryFn: traceId && detail.data ? ({ signal }) => loadSpanTree(traceId, agentCall, signal) : skipToken });
  const executions = useQuery({ queryKey: ['trace', traceId, 'executions'], throwOnError: false, enabled: active,
    queryFn: traceId ? ({ signal }) => getTraceExecutions(traceId, signal) : skipToken });
  // 列表标题取自执行记录里的用户消息，读到后不再变。刚开始的调用可能还没写入，等到写入为止。
  const agentCalls = calls.filter(row => normalizeTraceId(row.id) && (row.live || (row.trace && resolveTraceEntryCategory(row.trace, agents) === 'agent')));
  const agentRecords = useQueries({ queries: agentCalls.map(({ id, live }) => ({ queryKey: ['trace', id, 'executions'], staleTime: Infinity, throwOnError: false, enabled: active,
    queryFn: ({ signal }: { signal: AbortSignal }) => getTraceExecutions(id, signal),
    refetchInterval: (query: { state: { data?: ExecutionReport[] } }) => active && live && !userMessage(query.state.data ?? []) ? messagePollMs : false })) });
  const messages = new Map(agentRecords.flatMap(({ data }, index) => {
    const message = data && userMessage(data)?.trim();
    return message ? [[agentCalls[index].id, message.split(/\r?\n/, 1)[0]] as const] : [];
  }));
  const trace = detail.data?.trace ?? current?.trace;
  const livePendingCount = live.data?.confirmations.length ?? 0;
  if (page === 1 && !current && trace && selected && selected === linkedTrace.current) {
    calls.splice(calls.filter(row => row.live).length, 0, { id: selected, trace });
  }
  const reports = executions.data ?? [];
  const steps = executionSteps(reports, !!running?.confirmations.length);
  const step = steps.find(step => step.report.id === activeStep);
  const pending = running?.confirmations.find(request => 'pending:' + request.id === activeStep);
  const spanTree = layer.data?.tree ?? {};
  const span = Object.values(spanTree).flat().find(span => 'span:' + span.span_id === activeStep);
  const report = step?.report;
  const callCategory = running ? 'agent' : trace && resolveTraceEntryCategory(trace, agents);
  const callMessage = userMessage(reports);
  const operation = span ?? (!running && executions.isSuccess && !steps.length ? detail.data?.root_span : null);
  const duration = pending ? live.query.dataUpdatedAt - pending.started_at_ms : report ? report.duration_ms : span ? computeDurationMs(span.started_at, span.ended_at)
    : trace && computeDurationMs(trace.started_at, trace.ended_at, running ? live.query.dataUpdatedAt : Date.parse(detail.data?.observed_at ?? ''));
  const title = step ? stepTitle(step, ui) : (span && spanTitle(span, ui, packages)) || pending?.tool_name
    || callMessage?.split(/\r?\n/, 1)[0] || (selected ? messages.get(selected) : undefined) || callTitle(callCategory, trace?.title, ui);
  const status = step ? stepStatus(step) : span ? span.status : running ? liveCallPhase(running) : trace?.status;
  const failedSteps = !step && !span && !!(trace?.logs_by_level.error || trace?.logs_by_level.critical);
  function selectStep(id: string | null): void {
    setActiveStep(id);
    setMobileDetailOpen(true);
  }
  const detailPending = !!traceId && !running && !detail.error && !executions.error && (detail.isLoading || executions.isLoading);
  // 切换调用或步骤时停留在同一标签页，目标没有这一页时回到默认页。
  const resolvedTabs: DetailTab[] = pending || !traceId || !detail.data ? [] : operation ? ['overview', 'chain', 'logs']
    : !steps.length ? ['chain', 'logs'] : report ? stepTabs(report.stage) : ['overview', 'request', 'response', 'chain', 'logs'];
  // 命令和事件的失败原因只写在关联日志里，默认打开日志。
  const resolvedActiveTab = tab && resolvedTabs.includes(tab) ? tab : operation?.error_code ? 'logs' : resolvedTabs[0];
  // 加载新调用期间保留上一次的标签栏结构，避免标签栏卸载导致详情区上下跳动。
  const lastTabsRef = useRef<{ tabs: DetailTab[]; activeTab: DetailTab | undefined }>({ tabs: [], activeTab: undefined });
  if (!detailPending) {
    lastTabsRef.current = { tabs: resolvedTabs, activeTab: resolvedActiveTab };
  }
  const displayTabs = detailPending ? lastTabsRef.current.tabs : resolvedTabs;
  const activeTab = detailPending ? lastTabsRef.current.activeTab : resolvedActiveTab;
  const layerPending = (activeTab === 'chain' || activeTab === 'logs') && !!traceId && !detail.error && !layer.error
    && (!detail.data || layer.isLoading);
  const detailSwapId = `${selected ?? ''}:${activeStep ?? ''}:${activeTab === 'logs' ? 'chain' : (activeTab ?? 'none')}`;
  const detailScrollResetKey = `${selected ?? ''}:${activeStep ?? ''}`;
  const lastResetKeyRef = useRef(detailScrollResetKey);
  useEffect(() => {
    if (detailPending || layerPending) return;
    if (lastResetKeyRef.current !== detailScrollResetKey) {
      lastResetKeyRef.current = detailScrollResetKey;
      detailScrollTopRef.current = 0;
      if (detailScrollRef.current) detailScrollRef.current.scrollTop = 0;
    }
  }, [detailScrollResetKey, detailPending, layerPending]);
  const tabLabels: Record<DetailTab, string> = { overview: ui.callOverview, request: ui.callRequest, response: ui.callResponse,
    chain: ui.callChain, logs: ui.logs };
  const startedAt = report ? new Date(report.started_at_ms).toISOString() : span?.started_at ?? trace?.started_at;
  const facts: Field[] = [];
  if (startedAt && !operation) facts.push([ui.callStarted, <LocalTime value={startedAt} />]);
  if (!report && !span && traceId) facts.push(['Trace ID', <button key="trace" type="button" className="cursor-pointer text-left font-mono text-xs hover:text-[var(--color-accent-strong)]"
    aria-label={ui.logsTraceCopyId} onClick={() => handleCopyText(traceId)}>{copiedValue === traceId ? ui.copied : traceId}</button>]);
  const scopeLabels: Record<TraceEntryScope, string> = {
    all: ui.logsTraceQuickAll,
    agent: ui.logsCatAgent,
    command: ui.logsCatCommand,
    event: ui.logsCatEvent,
  };
  const hasQuickFilter = entryScope !== 'all' || outcomeFilter !== 'all';
  const detailErrors = traceId ? ([detail, executions, layer] as const).filter(query => query.error) : [];
  const isEmptyWorkbench = !calls.length && !selected && !listInitialLoading;

  const filterBar = (
    <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[var(--color-line)] bg-[var(--color-surface)] px-2.5 py-2">
      <div className="alona-trace-entry-seg shrink-0">
        {(Object.keys(scopeLabels) as TraceEntryScope[]).map(key => (
          <button
            key={key}
            type="button"
            className={cn('alona-trace-entry-btn', entryScope === key && 'alona-is-active')}
            aria-pressed={entryScope === key}
            onClick={() => changeEntry(key)}
          >
            {scopeLabels[key]}
          </button>
        ))}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Select
          size="sm"
          variant="filled"
          className="min-w-0"
          value={outcomeFilter}
          onValueChange={value => changeOutcome(value as TraceOutcomeFilter)}
          aria-label={ui.callOutcomeLabel}
          options={[
            { value: 'all', label: ui.callOutcomeAll },
            { value: 'error', label: ui.callOutcomeError },
          ]}
        />
        <Tooltip content={ui.refresh}>
          <Button
            size="sm"
            className="shrink-0"
            variant="ghost"
            iconOnly
            aria-label={ui.refresh}
            onClick={() => Promise.all([reloadList(), live.query.refetch()])}
          >
            <RefreshCw size={14} />
          </Button>
        </Tooltip>
      </div>
    </div>
  );

  const streamNotices = (
    <>
      {live.query.error && (
        <p
          role="alert"
          className="mx-3 mt-2.5 mb-0 rounded-lg border border-[color-mix(in_srgb,var(--color-danger)_35%,transparent)] bg-[var(--color-danger-soft)]/70 px-3 py-2 text-xs text-[var(--color-danger)]"
        >
          {ui.liveLoadError} · {live.query.error.message}
        </p>
      )}
      {live.data && !live.data.agent_online && (
        <p className="mx-3 mt-2.5 mb-0 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 px-3 py-2 text-xs text-[var(--color-ink-muted)]">
          {ui.liveOffline}
        </p>
      )}
      {capture && (capture.index === 'catching_up' || capture.write === 'stopped' || capture.has_gaps) && (
        <p className="mx-3 mt-2.5 mb-0 rounded-lg border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[var(--color-warning-soft)]/75 px-3 py-2 text-xs text-[var(--color-warning-ink)]">
          {capture.write === 'stopped' ? ui.logsTraceWriteStopped : capture.index === 'catching_up' ? ui.logsTraceCatchingUp : ui.logsTraceHasGaps}
        </p>
      )}
      {!showLive && livePendingCount > 0 && (
        <div className="px-3 pt-2.5">
          <Button
            size="sm"
            variant="soft"
            className="w-full"
            onClick={() => {
              linkedTrace.current = null;
              pendingEntrySelectionRef.current = true;
              setEntryScope('agent');
              setOutcomeFilter('all');
            }}
          >
            {ui.pendingCalls.replace('{count}', String(livePendingCount))}
          </Button>
        </div>
      )}
    </>
  );

  const emptyStateNode = traceUnavailable ? (
    <EmptyState title={ui.logsTraceDisabled} />
  ) : listError ? (
    <EmptyState tone="error" title={listError} action={<Button size="sm" onClick={reloadList}>{ui.retry}</Button>} />
  ) : (
    <EmptyState
      title={ui.logsTraceEmpty}
      action={hasQuickFilter ? (
        <Button size="sm" variant="soft" onClick={resetQuickFilters}>
          {ui.resetFilters}
        </Button>
      ) : undefined}
    />
  );

  return <div ref={workbenchRef} className={cn('alona-trace-workbench', !active && 'hidden', mobileDetailOpen && 'alona-is-mobile-detail', isResizing && 'alona-is-resizing')}>
    {isEmptyWorkbench ? (
      <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--color-surface)]">
        {filterBar}
        <div className="flex min-h-0 flex-1 flex-col overflow-auto">
          {streamNotices}
          <div className="grid flex-1 place-items-center p-6">
            {emptyStateNode}
          </div>
        </div>
      </section>
    ) : <>
    <section className="alona-trace-stream-pane" style={{ flexBasis: `${splitRatio}%` }}>
      {filterBar}
      <div
        ref={listScrollRef}
        aria-busy={listInitialLoading || listRefreshing}
        className="min-h-0 flex-1 overflow-auto text-xs [overflow-anchor:none]"
        onScroll={event => {
          const list = event.currentTarget;
          listScrollTopRef.current = list.scrollTop;
          const wasAtTop = atTop.current;
          const nextAtTop = list.scrollTop <= 1;
          atTop.current = nextAtTop;
          // 从下方滚回顶部后裁剪因保留锚定而累积的多余尾行。
          if (nextAtTop && !wasAtTop) {
            client.setQueryData<TraceQueryResponse>(listQueryKey, current =>
              current && current.rows.length > TRACE_PAGE_SIZE
                ? { ...current, rows: current.rows.slice(0, TRACE_PAGE_SIZE) }
                : current,
            );
          }
          const listTop = list.getBoundingClientRect().top;
          const row = [...list.querySelectorAll<HTMLElement>('[data-call]')].find(item => item.getBoundingClientRect().bottom > listTop);
          readingRow.current = row?.dataset.call ? { id: row.dataset.call, top: row.getBoundingClientRect().top - listTop } : null;
        }}
      >
        {streamNotices}
        {calls.length > 0 && (
          <div className={cn('transition-opacity delay-300 duration-200', listQuery.isPlaceholderData && 'opacity-60')}>
            <TraceStreamList rows={calls} packages={packages} now={live.query.dataUpdatedAt} selected={selected} expanded={expanded} activeStep={activeStep}
              steps={steps} spanTree={spanTree} messages={messages} onCall={id => { if (id !== selected) linkedTrace.current = null; setExpanded(id !== selected || !expanded); setSelected(id); selectStep(null); }} onStep={selectStep} />
          </div>
        )}
        {traceUnavailable ? <EmptyState title={ui.logsTraceDisabled} /> : listError ? (
          <EmptyState tone="error" title={listError} action={<Button size="sm" onClick={reloadList}>{ui.retry}</Button>} />
        ) : listInitialLoading ? (
          <div className="p-3"><LoadingRows rows={6} height={64} /></div>
        ) : !calls.length && <div className="grid h-[90%] place-items-center">{emptyStateNode}</div>}
      </div>
      {(page > 1 || nextCursor) && <div className="border-t border-[var(--color-line)] bg-[var(--color-surface)] p-1.5">
        <Pager page={page} count={total === undefined ? undefined : Math.ceil(total / TRACE_PAGE_SIZE)} hasNext={!!nextCursor} onChange={next => void changePage(next)} />
      </div>}
    </section>
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={ui.logsTraceResizeSplitter}
      aria-valuemin={MIN_SPLIT_RATIO}
      aria-valuemax={MAX_SPLIT_RATIO}
      aria-valuenow={Math.round(splitRatio)}
      tabIndex={0}
      title={ui.logsTraceResizeSplitter}
      className={`alona-trace-splitter ${isResizing ? 'alona-is-active' : ''}`}
      onPointerDown={handleSplitterPointerDown}
      onPointerMove={handleSplitterPointerMove}
      onPointerUp={handleSplitterPointerUp}
      onPointerCancel={handleSplitterPointerUp}
      onDoubleClick={handleSplitterDoubleClick}
      onKeyDown={handleSplitterKeyDown}
    >
      <span className="alona-trace-splitter-line" aria-hidden="true" />
      <span className="alona-trace-splitter-grip" aria-hidden="true" />
    </div>
    <section className="alona-trace-detail-pane">
      <div className="alona-trace-mobile-backbar">
        <Button size="sm" variant="ghost" icon={<ArrowLeft size={14} />} onClick={() => setMobileDetailOpen(false)}>{ui.logsTraceBackToList}</Button>
      </div>
      {!selected ? <div className="alona-trace-detail-empty"><EmptyState icon={<MousePointerClick size={22} />} title={ui.logsTraceSelectPrompt} /></div> :
        <>
          <header className="flex min-h-[44px] shrink-0 flex-wrap items-center gap-2 px-5 pt-4 pb-2 text-sm [overflow-wrap:anywhere]">
            <h2 className="line-clamp-2 min-w-0 flex-[1_1_10rem] text-base font-semibold">{title}</h2>
            {status && (failedSteps || !isNormalStatus(status)) && (
              <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium', statusBadgeClass(status))}>
                {isLivePhase(status) && <PulseDot tone="running" size="sm" />}
                <span>
                  {step || (running && !span) ? executionStatus(status, ui)
                    : getStatusLabel(status, span ? span.reason : detail.data?.reason, failedSteps, ui)}
                </span>
              </span>
            )}
            {duration != null && <span className="text-xs tabular-nums text-[var(--color-ink-muted)]" title={ui.executionDuration}>{formatDurationMs(duration)}</span>}
          </header>
          {running && !step && !span && <div className="max-h-[60%] shrink-0 overflow-auto px-5 py-2 text-sm [overflow-wrap:anywhere]">
            <LiveControls live={live} call={pending ? { tasks: running.tasks, confirmations: [pending] } : running} />
          </div>}
          {activeTab ? (
            <div className={cn('shrink-0 border-b border-[var(--color-line)] px-3 transition-opacity delay-300 duration-200', detailPending && 'pointer-events-none opacity-60')}>
              <TabBar value={activeTab} onValueChange={value => setTab(value as DetailTab)} className="border-b-0" aria-label={title}
                items={displayTabs.map(value => ({ value, label: tabLabels[value] }))} />
            </div>
          ) : detailPending ? (
            <div className="shrink-0 border-b border-[var(--color-line)] px-4 py-2">
              <Skeleton width={220} height={24} radius={8} />
            </div>
          ) : null}
          <div
            ref={detailScrollRef}
            onScroll={event => { detailScrollTopRef.current = event.currentTarget.scrollTop; }}
            className="min-h-0 flex-1 overflow-auto bg-[var(--color-bg)] p-4 text-sm [overflow-wrap:anywhere]"
          >
            <ContentSwap id={detailSwapId} placeholder={<LoadingRows rows={3} height={84} />}>
              <div className="space-y-4">
                {!traceId && !running && <p>{live.query.error?.message || ui.liveEnded}</p>}
                {detailErrors.map((query, index) => (
                  <EmptyState
                    key={index}
                    size="sm"
                    tone="error"
                    title={query.error?.message ?? ui.logsLoadFailed}
                    action={<Button size="sm" onClick={() => query.refetch()}>{ui.retry}</Button>}
                  />
                ))}
                {(detailPending || layerPending) && <LoadingRows rows={3} height={84} />}
                {!detailPending && activeTab === 'overview' && operation && <Fields rows={[...spanFields(operation, ui), ...facts]} />}
                {!detailPending && !operation && (activeTab === 'overview' || activeTab === 'request' || activeTab === 'response')
                  && <ExecutionDetails tab={activeTab} message={callMessage} reason={detail.data?.reason} steps={steps} selected={step} running={!!running}
                    facts={facts} copy={handleCopyText} copied={copiedValue} />}
                {!detailPending && !layerPending && (activeTab === 'chain' || activeTab === 'logs') && detail.data && layer.data
                  && <TechnicalDetails key={detail.data.trace.trace_id} view={activeTab} detail={detail.data} spanTree={layer.data.tree} span={span} report={report}
                    onCopyText={handleCopyText} copiedValue={copiedValue} />}
              </div>
            </ContentSwap>
          </div>
        </>}
    </section>
    </>}
    {live.dialog}
  </div>;
}

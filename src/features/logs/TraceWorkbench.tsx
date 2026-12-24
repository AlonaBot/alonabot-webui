import { LocalTime } from '../../components/LocalTime';
import { useQueries, useQuery, skipToken, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeft, RefreshCw, MousePointerClick } from 'lucide-react';
import { AdminAPIError } from '../../api/client';
import { getTraceDetail, getTraceSpans, getTraceExecutions, queryTraceLogs, subscribeTraceStream,
  type ExecutionReport, type SpanSummary, type TraceSummary, type CaptureStatus, type TraceQueryCounts } from '../../api/logs';
import type { AdapterInstance } from '../../api/instances';
import type { Package } from '../../api/packages';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { TabBar } from '../../ui/Tabs';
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
import { callTitle, getStatusLabel, isNormalStatus, spanTitle, statusClass } from './traceIcons';
import { buildTraceQueryParams, clampSplitRatio, compareSeq, computeDurationMs, DEFAULT_SPLIT_RATIO, formatDurationMs, hidesIdleJobs,
  loadSplitRatio, MAX_SPLIT_RATIO, MIN_SPLIT_RATIO, normalizeTraceId, resolveTraceEntryCategory, ROOT_BUCKET, saveSplitRatio,
  TRACE_PAGE_SIZE, type SpanTree, type TraceEntryFilter } from './traceFormat';
import { EmptyState } from '../../ui/EmptyState';

interface TraceWorkbenchProps {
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

  // 2. 主列表状态
  const [rows, setRows] = useState<TraceSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [traceUnavailable, setTraceUnavailable] = useState(false);
  const [capture, setCapture] = useState<CaptureStatus | null>(null);
  const [prevCursor, setPrevCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [{ page, cursor: pageCursor }, setPosition] = useState<{ page: number; cursor?: string }>({ page: 1 });
  const [total, setTotal] = useState<number>();
  const [resumeCursor, setResumeCursor] = useState<string | null>(null);
  const [pendingUpdates, setPendingUpdates] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const linkedTrace = useRef(initialTraceId);
  const [selected, setSelected] = useState(initialTraceId);
  const [activeStep, setActiveStep] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(!!initialTraceId);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(!!initialTraceId);
  const [tab, setTab] = useState<DetailTab | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const live = useLiveTasks();
  const [isResizing, setIsResizing] = useState(false);
  const [entryFilter, setEntryFilter] = useState<TraceEntryFilter>('all');
  const [splitRatio, setSplitRatio] = useState<number>(() => loadSplitRatio());
  const workbenchRef = useRef<HTMLDivElement>(null);
  const splitRatioRef = useRef(splitRatio);
  splitRatioRef.current = splitRatio;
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
  const spec = useMemo(() => buildTraceQueryParams(effectiveFilter, packages, instances, entryFilter),
    [effectiveFilter, packages, instances, entryFilter]);
  useEffect(() => {
    setPosition({ page: 1 });
    setTotal(undefined);
  }, [spec]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setRows([]);
    setCapture(null);
    setResumeCursor(null);
    setListError(null);
    setTraceUnavailable(false);
    setPendingUpdates(0);
    setPrevCursor(null);
    setNextCursor(null);
    if (!pageCursor) onCountsChange(null);
    setListLoading(!spec.empty);
    if (spec.empty) return;
    void queryTraceLogs({ ...spec.params, cursor: pageCursor }, signal).then(page => {
      if (signal.aborted) return;
      setRows(page.rows.map(row => row.trace));
      setCapture(page.capture);
      setResumeCursor(page.resume_cursor);
      setPrevCursor(page.prev_cursor);
      setNextCursor(page.next_cursor);
      // 只有第一页带总数。
      if (page.counts) {
        setTotal(page.counts.traces);
        onCountsChange(page.counts);
      }
    }).catch(error => {
      if (signal.aborted) return;
      if (isTraceUnavailableError(error)) setTraceUnavailable(true);
      else if (pageCursor && error instanceof AdminAPIError && error.status === 409 && error.reason === 'cursor_expired') setPosition({ page: 1 });
      else setListError(error.message);
    }).finally(() => { if (!signal.aborted) setListLoading(false); });
    return () => controller.abort();
  }, [spec, pageCursor, reloadNonce, onCountsChange]);

  async function changePage(next: number): Promise<void> {
    if (next === 1) return setPosition({ page: 1 });
    if (page > 1) return setPosition({ page: next, cursor: (next > page ? nextCursor : prevCursor) ?? undefined });
    // 实时插入的新调用会把旧的挤出第一页，翻页前重新取第一页的游标才不会漏掉它们。
    try {
      const first = await queryTraceLogs(spec.params);
      if (first.next_cursor) setPosition({ page: next, cursor: first.next_cursor });
    } catch (error) {
      setListError(error instanceof Error ? error.message : String(error));
    }
  }

  const atTop = useRef(true);
  useEffect(() => {
    if (!isLive || filter.date !== 'today' || pageCursor || !resumeCursor) {
      onStreamStateChange(listLoading && isLive ? 'waiting' : 'paused');
      return;
    }
    onStreamStateChange('waiting');
    return subscribeTraceStream({
      cursor: resumeCursor,
      onReady: payload => { setCapture(payload.capture); onStreamStateChange('live'); },
      onCapture: payload => setCapture(payload.capture),
      onTrace: incoming => {
        if (incoming.root_category !== 'event' && incoming.root_category !== 'command') return;
        if (incoming.idle && hidesIdleJobs(effectiveFilter)) return;
        if (spec.hasServerFilter || !atTop.current) {
          setPendingUpdates(count => count + 1);
          return;
        }
        setRows(current => {
          const existing = current.find(row => row.trace_id === incoming.trace_id);
          if (!existing) {
            setTotal(count => count === undefined ? undefined : count + 1);
            return [incoming, ...current].slice(0, TRACE_PAGE_SIZE);
          }
          if (compareSeq(incoming.seq, existing.seq) <= 0) return current;
          return current.map(row => row === existing ? incoming : row);
        });
      },
      onReset: () => setReloadNonce(n => n + 1),
      onError: () => onStreamStateChange('disconnected'),
    });
  }, [isLive, filter.date, pageCursor, resumeCursor, listLoading, spec.hasServerFilter, effectiveFilter, onStreamStateChange]);

  // 5. 实时任务与历史快照分开加载，任一查询失败仍可使用另一侧数据。
  const showLive = entryFilter === 'all' || entryFilter === 'agent';
  const merged = callRows(live.data, rows);
  const calls = showLive ? merged : merged.filter(row => !row.live);
  const current = calls.find(row => row.id === selected);
  const firstId = calls[0]?.id;
  useEffect(() => {
    if (selected || !firstId || (showLive && live.query.isPending) || window.innerWidth <= 860) return;
    setSelected(firstId);
    setExpanded(true);
  }, [firstId, selected, showLive, live.query.isPending]);
  function changeEntry(key: TraceEntryFilter): void {
    if (entryFilter === key) return;
    linkedTrace.current = null;
    setSelected(null);
    setActiveStep(null);
    setRows([]);
    setEntryFilter(key);
  }
  const traceId = normalizeTraceId(selected);
  const running = current?.live;
  const client = useQueryClient();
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
      setReloadNonce(n => n + 1);
    }
    else if (last.reloadNonce !== reloadNonce || (version && last.version && last.version !== version)) {
      void client.invalidateQueries({ queryKey: ['trace', traceId] });
    }
  }, [client, traceId, version, reloadNonce, running, live.data]);
  const detail = useQuery({ queryKey: ['trace', traceId, 'detail'], throwOnError: false,
    queryFn: traceId ? ({ signal }) => getTraceDetail(traceId, signal) : skipToken });
  const agents = new Set(packages.filter(pkg => pkg.Role === 'agent').map(pkg => pkg.ID));
  const agentCall = !!detail.data && resolveTraceEntryCategory(detail.data.trace, agents) === 'agent';
  const layer = useQuery({ queryKey: ['trace', traceId, 'spans', agentCall], throwOnError: false,
    queryFn: traceId && detail.data ? ({ signal }) => loadSpanTree(traceId, agentCall, signal) : skipToken });
  const executions = useQuery({ queryKey: ['trace', traceId, 'executions'], throwOnError: false,
    queryFn: traceId ? ({ signal }) => getTraceExecutions(traceId, signal) : skipToken });
  // 列表标题取自执行记录里的用户消息，读到后不再变。刚开始的调用可能还没写入，等到写入为止。
  const agentCalls = calls.filter(row => normalizeTraceId(row.id) && (row.live || (row.trace && resolveTraceEntryCategory(row.trace, agents) === 'agent')));
  const agentRecords = useQueries({ queries: agentCalls.map(({ id, live }) => ({ queryKey: ['trace', id, 'executions'], staleTime: Infinity, throwOnError: false,
    queryFn: ({ signal }: { signal: AbortSignal }) => getTraceExecutions(id, signal),
    refetchInterval: (query: { state: { data?: ExecutionReport[] } }) => live && !userMessage(query.state.data ?? []) ? messagePollMs : false })) });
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
    || callMessage?.split(/\r?\n/, 1)[0] || callTitle(callCategory, trace?.title, ui);
  const status = step ? stepStatus(step) : span ? span.status : running ? liveCallPhase(running) : trace?.status;
  const failedSteps = !step && !span && !!(trace?.logs_by_level.error || trace?.logs_by_level.critical);
  function selectStep(id: string | null): void {
    setActiveStep(id);
    setMobileDetailOpen(true);
  }
  // 切换调用或步骤时停留在同一标签页，目标没有这一页时回到默认页。
  const tabs: DetailTab[] = pending || !traceId || !detail.data ? [] : operation ? ['overview', 'chain', 'logs']
    : !steps.length ? ['chain', 'logs'] : report ? stepTabs(report.stage) : ['overview', 'request', 'response', 'chain', 'logs'];
  // 命令和事件的失败原因只写在关联日志里，默认打开日志。
  const activeTab = tab && tabs.includes(tab) ? tab : operation?.error_code ? 'logs' : tabs[0];
  const tabLabels: Record<DetailTab, string> = { overview: ui.callOverview, request: ui.callRequest, response: ui.callResponse,
    chain: ui.callChain, logs: ui.logs };
  const startedAt = report ? new Date(report.started_at_ms).toISOString() : span?.started_at ?? trace?.started_at;
  const facts: Field[] = [];
  if (startedAt && !operation) facts.push([ui.callStarted, <LocalTime value={startedAt} />]);
  if (!report && !span && traceId) facts.push(['Trace ID', <button key="trace" type="button" className="cursor-pointer text-left font-mono text-xs hover:text-[var(--color-accent-strong)]"
    aria-label={ui.logsTraceCopyId} onClick={() => handleCopyText(traceId)}>{copiedValue === traceId ? ui.copied : traceId}</button>]);
  const filters = { all: ui.logsTraceQuickAll, agent: ui.logsCatAgent, command: ui.logsCatCommand, event: ui.logsCatEvent, errors: ui.callErrors };
  return <div ref={workbenchRef} className={cn('alona-trace-workbench', mobileDetailOpen && 'alona-is-mobile-detail', isResizing && 'alona-is-resizing')}>
    <section className="alona-trace-stream-pane" style={{ flexBasis: `${splitRatio}%` }}>
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--color-line)] bg-[var(--color-surface)] p-2">
        {(Object.keys(filters) as TraceEntryFilter[]).map(key => <Button key={key} size="sm" variant={entryFilter === key ? 'soft' : 'ghost'}
          aria-pressed={entryFilter === key} onClick={() => changeEntry(key)}>{filters[key]}</Button>)}
        <Button size="sm" className="ml-auto" variant="ghost" iconOnly aria-label={ui.refresh} onClick={() => { setReloadNonce(n => n + 1); void live.query.refetch(); }}><RefreshCw size={14} /></Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto text-xs" onScroll={event => { atTop.current = event.currentTarget.scrollTop === 0; }}>
        {live.query.error && <p role="alert" className="p-3">{ui.liveLoadError} · {live.query.error.message}</p>}
        {live.data && !live.data.agent_online && <p className="p-3">{ui.liveOffline}</p>}
        {pendingUpdates > 0 && <Button size="sm" onClick={() => setReloadNonce(n => n + 1)}>{ui.logsTraceNewUpdates.replace('{count}', String(pendingUpdates))}</Button>}
        {capture && (capture.index === 'catching_up' || capture.write === 'stopped' || capture.has_gaps) && <p className="p-3 text-[var(--color-warning-ink)]">
          {capture.write === 'stopped' ? ui.logsTraceWriteStopped : capture.index === 'catching_up' ? ui.logsTraceCatchingUp : ui.logsTraceHasGaps}</p>}
        {!showLive && livePendingCount > 0 && <Button size="sm" className="m-2" variant="soft" onClick={() => changeEntry('agent')}>{ui.pendingCalls.replace('{count}', String(livePendingCount))}</Button>}
        <TraceStreamList rows={calls} packages={packages} now={live.query.dataUpdatedAt} selected={selected} expanded={expanded} activeStep={activeStep}
          steps={steps} spanTree={spanTree} messages={messages} onCall={id => { if (id !== selected) linkedTrace.current = null; setExpanded(id !== selected || !expanded); setSelected(id); selectStep(null); }} onStep={selectStep} />
        {traceUnavailable ? <EmptyState title={ui.logsTraceDisabled} /> : listError ? <EmptyState tone="error" title={listError} />
          : listLoading ? <p className="p-3">{ui.loading}</p> : !calls.length && <div className="grid h-[90%] place-items-center"><EmptyState title={ui.logsTraceEmpty} /></div>}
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
          <header className="flex shrink-0 flex-wrap items-center gap-2 px-5 pt-4 pb-2 text-sm [overflow-wrap:anywhere]">
            <h2 className="line-clamp-2 min-w-0 flex-[1_1_10rem] text-base font-semibold">{title}</h2>
            {status && (failedSteps || !isNormalStatus(status)) && <span className={statusClass(status)}>{step || (running && !span) ? executionStatus(status, ui)
              : getStatusLabel(status, span ? span.reason : detail.data?.reason, failedSteps, ui)}</span>}
            {duration != null && <span className="text-xs tabular-nums text-[var(--color-ink-muted)]" title={ui.executionDuration}>{formatDurationMs(duration)}</span>}
          </header>
          {running && !step && !span && <div className="max-h-[60%] shrink-0 overflow-auto px-5 py-2 text-sm [overflow-wrap:anywhere]">
            <LiveControls live={live} call={pending ? { tasks: running.tasks, confirmations: [pending] } : running} />
          </div>}
          {activeTab && <div className="shrink-0 border-b border-[var(--color-line)] px-3">
            <TabBar value={activeTab} onValueChange={value => setTab(value as DetailTab)} className="border-b-0" aria-label={title}
              items={tabs.map(value => ({ value, label: tabLabels[value] }))} />
          </div>}
          <div key={`${selected}:${activeStep}:${activeTab === 'logs' ? 'chain' : activeTab}`} className="min-h-0 flex-1 space-y-4 overflow-auto bg-[var(--color-bg)] p-4 text-sm [overflow-wrap:anywhere]">
            {!traceId && !running && <p>{live.query.error?.message || ui.liveEnded}</p>}
            {traceId && [detail, executions, layer].map((query, index) => query.error && <p role="alert" key={index}>{query.error.message} <Button size="sm" onClick={() => void query.refetch()}>{ui.retry}</Button></p>)}
            {traceId && !running && (detail.isLoading || executions.isLoading) && <p role="status">{ui.logsTraceLoadingDetail}</p>}
            {activeTab === 'overview' && operation && <Fields rows={[...spanFields(operation, ui), ...facts]} />}
            {!operation && (activeTab === 'overview' || activeTab === 'request' || activeTab === 'response')
              && <ExecutionDetails tab={activeTab} message={callMessage} reason={detail.data?.reason} steps={steps} selected={step} running={!!running}
                facts={facts} copy={handleCopyText} copied={copiedValue} />}
            {(activeTab === 'chain' || activeTab === 'logs') && detail.data && layer.data
              && <TechnicalDetails key={layer.data.seq} view={activeTab} detail={detail.data} spanTree={layer.data.tree} span={span} report={report}
                onCopyText={handleCopyText} copiedValue={copiedValue} />}
          </div>
        </>}
    </section>
    {live.dialog}
  </div>;
}

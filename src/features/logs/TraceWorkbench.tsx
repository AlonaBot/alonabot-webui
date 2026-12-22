import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ChartColumn,
  Check,
  Clock,
  Copy,
  FileText,
  GitBranch,
  Hash,
  Layers,
  ListChecks,
  Loader2,
  PanelRightClose,
  Server,
  Terminal,
  Zap,
} from 'lucide-react';
import { AdminAPIError } from '../../api/client';
import {
  getTraceDetail,
  getTraceLogs,
  getTraceSpans,
  locateTraceSpan,
  queryTraceLogs,
  subscribeTraceStream,
  type CaptureStatus,
  type SpanSummary,
  type TraceDetailResponse,
  type TraceLogRecord,
  type TraceQueryCounts,
  type TraceQueryRow,
} from '../../api/logs';
import type { AdapterInstance } from '../../api/instances';
import type { Package } from '../../api/packages';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Sheet } from '../../ui/Sheet';
import { LiveCallBar, LiveTasksView } from './LiveTasksView';
import { liveCalls, type LiveOperation } from './liveTasksFormat';
import { formatLogLevel, formatLogTimeDesktop, type LogFilterState } from './logsFormat';
import { SpanWaterfallTree } from './SpanWaterfallTree';
import {
  StepInspectorPanel,
  type StepInspectorTab,
  type StepLogScope,
} from './StepInspectorPanel';
import {
  buildSpanTreeRows,
  buildTraceQueryParams,
  clampSplitRatio,
  compareSeq,
  computeDurationMs,
  computeWaterfallScale,
  countActiveTraceFilters,
  DEFAULT_SPLIT_RATIO,
  formatDurationMs,
  isAbnormalStatus,
  loadSplitRatio,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  parseIsoMs,
  pickDefaultFocusSpan,
  resolveTraceEntryCategory,
  saveSplitRatio,
  shortenTraceId,
  type TraceEntryFilter,
} from './traceFormat';
import {
  CategoryIcon,
  getCategoryClass,
  getStatusLabel,
  TraceStatusIcon,
} from './traceIcons';
import { TraceStreamList, type SelectedStreamEntry } from './TraceStreamList';
import type { UsageFilters } from './usageFormat';
import { UsageStatisticsView } from './UsageStatisticsView';
import { useLiveTasks, useReturnFocus } from './useLiveTasks';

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
  /** 由日志页保存，切换到终端日志再回来仍保留。 */
  readonly operations: readonly LiveOperation[];
  readonly onOperation: (entry: LiveOperation) => void;
}

type WorkbenchPanel =
  | { view: 'tasks' }
  | { view: 'usage'; filters?: UsageFilters; since?: number };

const ROOT_BUCKET = '__root__';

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
    operations,
    onOperation,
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
  const [rows, setRows] = useState<TraceQueryRow[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [traceUnavailable, setTraceUnavailable] = useState(false);
  const [capture, setCapture] = useState<CaptureStatus | null>(null);
  const [prevCursor, setPrevCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [pageCursor, setPageCursor] = useState<string | undefined>(undefined);
  const [resumeCursor, setResumeCursor] = useState<string | null>(null);
  const [pendingUpdates, setPendingUpdates] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [countsMeta, setCountsMeta] = useState<TraceQueryCounts | null>(null);

  const isAtTopRef = useRef(true);
  const resumeCursorRef = useRef<string | null>(null);
  const pendingTrace = useRef(initialTraceId);
  const selectedRef = useRef<SelectedStreamEntry | null>(null);

  // 3. 选中项、快捷分类、分屏拖拽比例与右侧收缩态
  const [selected, setSelected] = useState<SelectedStreamEntry | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [entryFilter, setEntryFilter] = useState<TraceEntryFilter>('all');
  const [splitRatio, setSplitRatio] = useState<number>(() => loadSplitRatio());
  const [isResizing, setIsResizing] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);

  const live = useLiveTasks(onOperation);
  const callsInProgress = useMemo(() => liveCalls(live.data), [live.data]);
  const [panel, setPanel] = useState<WorkbenchPanel | null>(null);
  const rememberPanelFocus = useReturnFocus(panel !== null);
  const openPanel = (next: WorkbenchPanel): void => {
    rememberPanelFocus();
    setPanel(next);
  };

  const workbenchRef = useRef<HTMLDivElement>(null);
  const splitRatioRef = useRef(splitRatio);
  splitRatioRef.current = splitRatio;

  const agentPackageIds = useMemo(
    () => new Set(packages.filter(pkg => pkg.Role === 'agent').map(pkg => pkg.ID)),
    [packages],
  );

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

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // 4. 右侧 Trace 详情与 Span 树状态
  const [detail, setDetail] = useState<TraceDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [spansById, setSpansById] = useState<Map<string, SpanSummary>>(() => new Map());
  const [childrenOrder, setChildrenOrder] = useState<Map<string, string[]>>(() => new Map());
  const [moreCursorByParent, setMoreCursorByParent] = useState<Map<string, string | null>>(() => new Map());
  const [expandedSpanIds, setExpandedSpanIds] = useState<Set<string>>(() => new Set());
  const [loadingParents, setLoadingParents] = useState<Set<string>>(() => new Set());

  // 5. 步骤检查器状态（选中 Span、Tab、日志作用域与关联日志）
  const [selectedSpanId, setSelectedSpanId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<StepInspectorTab>('logs');
  const [logScope, setLogScope] = useState<StepLogScope>('direct');
  const [stepLogs, setStepLogs] = useState<TraceLogRecord[]>([]);
  const [stepLogsLoading, setStepLogsLoading] = useState(false);
  const [stepLogsError, setStepLogsError] = useState<string | null>(null);
  const [stepLogsNextCursor, setStepLogsNextCursor] = useState<string | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);

  const querySpec = useMemo(
    () => buildTraceQueryParams(effectiveFilter, packages, instances, { cursor: pageCursor }),
    [effectiveFilter, packages, instances, pageCursor],
  );

  // 筛选维度变化时回到第一页
  const filterSignature = useMemo(
    () => JSON.stringify({
      levels: effectiveFilter.levels,
      sources: effectiveFilter.sources,
      date: effectiveFilter.date,
      query: effectiveFilter.query,
      rootCategory: effectiveFilter.rootCategory ?? '',
      containsCategory: effectiveFilter.containsCategory ?? '',
    }),
    [effectiveFilter],
  );
  const prevFilterSigRef = useRef(filterSignature);
  useEffect(() => {
    if (prevFilterSigRef.current !== filterSignature) {
      prevFilterSigRef.current = filterSignature;
      setPageCursor(undefined);
    }
  }, [filterSignature]);

  // 6. 拉取主列表快照
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    if (querySpec.empty) {
      setRows([]);
      setPrevCursor(null);
      setNextCursor(null);
      setListLoading(false);
      setListError(null);
      setPendingUpdates(0);
      const zeroCounts: TraceQueryCounts = {
        logs: 0,
        traces: 0,
        logs_by_level: { debug: 0, info: 0, warn: 0, error: 0, critical: 0 },
      };
      setCountsMeta(zeroCounts);
      onCountsChange(zeroCounts);
      return () => controller.abort();
    }

    setListLoading(true);
    setListError(null);

    void queryTraceLogs(querySpec.params, controller.signal)
      .then((res) => {
        if (!active) return;
        setTraceUnavailable(false);
        setRows(res.rows);
        setPrevCursor(res.prev_cursor);
        setNextCursor(res.next_cursor);
        setCapture(res.capture);
        setPendingUpdates(0);
        if (res.counts) {
          setCountsMeta(res.counts);
          onCountsChange(res.counts);
        }
        if (!pageCursor) {
          resumeCursorRef.current = res.resume_cursor;
          setResumeCursor(res.resume_cursor);
        }
        setListLoading(false);

        // 初始定位只消费一次，避免清除参数时重新查询并选中首行。
        if (pendingTrace.current) {
          setSelected({ kind: 'trace', traceId: pendingTrace.current });
          pendingTrace.current = null;
          setMobileDetailOpen(true);
          onConsumeInitialTraceId();
          return;
        }

        // 桌面端首次加载自动选中首条 Trace（若无 Trace 则选中首条独立日志）
        const currentSel = selectedRef.current;
        const stillPresent = currentSel && res.rows.some(row => (
          currentSel.kind === 'trace'
            ? row.trace?.trace_id === currentSel.traceId
            : row.log?.record_id === currentSel.record.record_id
        ));
        if (!stillPresent && res.rows.length > 0) {
          const isDesktop = typeof window === 'undefined' || window.innerWidth >= 1024;
          if (isDesktop) {
            const firstTrace = res.rows.find(row => Boolean(row.trace))?.trace;
            if (firstTrace) {
              setSelected({ kind: 'trace', traceId: firstTrace.trace_id });
            } else if (res.rows[0]?.log) {
              setSelected({ kind: 'log', record: res.rows[0].log });
            }
          }
        }
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return;
        if (isTraceUnavailableError(err)) {
          setTraceUnavailable(true);
          setListLoading(false);
          return;
        }
        if (err instanceof AdminAPIError && err.status === 409 && err.reason === 'cursor_expired') {
          // 游标过期自动清空并刷新首屏快照
          setPageCursor(undefined);
          setReloadNonce(n => n + 1);
          return;
        }
        setListLoading(false);
        setListError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    querySpec,
    pageCursor,
    reloadNonce,
    onConsumeInitialTraceId,
    onCountsChange,
  ]);

  // 7. 订阅追踪实时 SSE（仅今日、开启实时且位于第一页）
  useEffect(() => {
    if (filter.date !== 'today' || !isLive || pageCursor || !resumeCursor) {
      onStreamStateChange(filter.date === 'today' && isLive && !pageCursor && !traceUnavailable ? 'waiting' : 'paused');
      return;
    }

    let active = true;
    onStreamStateChange('waiting');

    const cancel = subscribeTraceStream({
      cursor: resumeCursor,
      onReady: (payload, cursor) => {
        if (!active) return;
        if (cursor) resumeCursorRef.current = cursor;
        setCapture(payload.capture);
        onStreamStateChange('live');
      },
      onCapture: (payload, cursor) => {
        if (!active) return;
        if (cursor) resumeCursorRef.current = cursor;
        setCapture(payload.capture);
      },
      onTrace: (incoming, cursor) => {
        if (!active) return;
        if (cursor) resumeCursorRef.current = cursor;
        onStreamStateChange('live');

        // 若正在查看该 Trace，原地刷新摘要
        setDetail(current => {
          if (!current || current.trace.trace_id !== incoming.trace_id) return current;
          if (compareSeq(incoming.seq, current.trace.seq) <= 0) return current;
          return { ...current, trace: incoming };
        });

        setRows(current => {
          const existingIdx = current.findIndex(r => r.trace?.trace_id === incoming.trace_id);
          if (existingIdx >= 0) {
            const existing = current[existingIdx]?.trace;
            if (existing && compareSeq(incoming.seq, existing.seq) <= 0) return current;
            const next = [...current];
            next[existingIdx] = { trace: incoming };
            return next;
          }
          if (!querySpec.hasServerFilter && isAtTopRef.current) {
            return [{ trace: incoming }, ...current].slice(0, 120);
          }
          setPendingUpdates(count => count + 1);
          return current;
        });
      },
      onSpan: (incoming, cursor) => {
        if (!active) return;
        if (cursor) resumeCursorRef.current = cursor;
        onStreamStateChange('live');

        const currentSel = selectedRef.current;
        if (currentSel?.kind !== 'trace' || incoming.trace_id !== currentSel.traceId) return;

        setSpansById(prev => {
          const existing = prev.get(incoming.span_id);
          if (existing && compareSeq(incoming.seq, existing.seq) <= 0) return prev;
          const next = new Map(prev);
          next.set(incoming.span_id, incoming);
          return next;
        });
      },
      onLog: (incoming, cursor) => {
        if (!active) return;
        if (cursor) resumeCursorRef.current = cursor;
        onStreamStateChange('live');

        setRows(current => {
          const idx = current.findIndex(r => r.log?.record_id === incoming.record_id);
          // 若原本是独立日志、晚到关联到了某条 Trace，则从独立行移除
          if (incoming.trace_id) {
            if (idx >= 0) {
              const next = [...current];
              next.splice(idx, 1);
              return next;
            }
            return current;
          }
          if (idx >= 0) {
            const existing = current[idx]?.log;
            if (existing && compareSeq(incoming.seq, existing.seq) <= 0) return current;
            const next = [...current];
            next[idx] = { log: incoming };
            return next;
          }
          if (!querySpec.hasServerFilter && isAtTopRef.current) {
            return [{ log: incoming }, ...current].slice(0, 120);
          }
          setPendingUpdates(count => count + 1);
          return current;
        });
      },
      onReset: () => {
        if (!active) return;
        setPageCursor(undefined);
        setReloadNonce(n => n + 1);
      },
      onError: () => {
        if (!active) return;
        onStreamStateChange('disconnected');
      },
    });

    return () => {
      active = false;
      cancel();
    };
  }, [filter.date, isLive, pageCursor, resumeCursor, traceUnavailable, querySpec.hasServerFilter, onStreamStateChange]);

  // 8. 选中 Trace 后加载详情与第一层（以及紧凑链路的浅层）Span 树
  const selectedTraceId = selected?.kind === 'trace' ? selected.traceId : null;

  useEffect(() => {
    if (!selectedTraceId) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      setSpansById(new Map());
      setChildrenOrder(new Map());
      setMoreCursorByParent(new Map());
      setExpandedSpanIds(new Set());
      setSelectedSpanId(null);
      return;
    }

    const controller = new AbortController();
    let active = true;
    setDetailLoading(true);
    setDetailError(null);
    setSpansById(new Map());
    setChildrenOrder(new Map());
    setMoreCursorByParent(new Map());
    setExpandedSpanIds(new Set());
    setSelectedSpanId(null);

    void Promise.all([
      getTraceDetail(selectedTraceId, controller.signal),
      getTraceSpans(selectedTraceId, { limit: 100 }, controller.signal),
    ])
      .then(async ([detailRes, firstLayer]) => {
        if (!active) return;

        const nextMap = new Map<string, SpanSummary>();
        const nextOrder = new Map<string, string[]>();
        const nextMore = new Map<string, string | null>();
        const nextExpanded = new Set<string>();

        if (detailRes.root_span) {
          nextMap.set(detailRes.root_span.span_id, detailRes.root_span);
          nextExpanded.add(detailRes.root_span.span_id);
        }
        nextOrder.set(ROOT_BUCKET, firstLayer.spans.map(s => s.span_id));
        nextMore.set(ROOT_BUCKET, firstLayer.next_cursor);
        for (const span of firstLayer.spans) {
          nextMap.set(span.span_id, span);
        }

        // 对于常见紧凑调用链（<= 30 步），自动预展开第一层含子步骤的节点（最多 4 个），首屏即见完整树
        const autoExpandCandidates = detailRes.trace.span_count <= 30
          ? firstLayer.spans.filter(s => s.child_count > 0).slice(0, 4)
          : [];

        if (autoExpandCandidates.length > 0) {
          const childResults = await Promise.allSettled(
            autoExpandCandidates.map(parent =>
              getTraceSpans(selectedTraceId, { parentSpanId: parent.span_id, limit: 100 }, controller.signal)
                .then(res => ({ parentId: parent.span_id, res })),
            ),
          );
          if (!active) return;
          for (const item of childResults) {
            if (item.status === 'fulfilled') {
              const { parentId, res } = item.value;
              nextExpanded.add(parentId);
              nextOrder.set(parentId, res.spans.map(s => s.span_id));
              nextMore.set(parentId, res.next_cursor);
              for (const child of res.spans) {
                nextMap.set(child.span_id, child);
              }
            }
          }
        }

        const loadedList = Array.from(nextMap.values());
        const focusSpan = pickDefaultFocusSpan(detailRes.root_span, loadedList);

        setDetail(detailRes);
        setSpansById(nextMap);
        setChildrenOrder(nextOrder);
        setMoreCursorByParent(nextMore);
        setExpandedSpanIds(nextExpanded);
        setSelectedSpanId(focusSpan?.span_id ?? null);
        setLogScope(focusSpan ? 'direct' : 'all');
        setInspectorTab('logs');
        setDetailLoading(false);
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return;
        setDetailLoading(false);
        if (err instanceof AdminAPIError && err.status === 503 && err.reason === 'index_catching_up') {
          setDetailError(ui.logsTraceUnavailableRetry);
        } else {
          setDetailError(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedTraceId, ui.logsTraceUnavailableRetry]);

  // 9. 懒加载某步骤的子节点
  const handleToggleExpandSpan = useCallback((span: SpanSummary): void => {
    if (!selectedTraceId) return;
    if (expandedSpanIds.has(span.span_id)) {
      setExpandedSpanIds(prev => {
        const next = new Set(prev);
        next.delete(span.span_id);
        return next;
      });
      return;
    }

    setExpandedSpanIds(prev => {
      const next = new Set(prev);
      next.add(span.span_id);
      return next;
    });

    if (childrenOrder.has(span.span_id) || span.child_count === 0) return;

    setLoadingParents(prev => new Set(prev).add(span.span_id));
    void getTraceSpans(selectedTraceId, { parentSpanId: span.span_id, limit: 100 })
      .then((res) => {
        setSpansById(prev => {
          const next = new Map(prev);
          for (const child of res.spans) next.set(child.span_id, child);
          return next;
        });
        setChildrenOrder(prev => {
          const next = new Map(prev);
          next.set(span.span_id, res.spans.map(s => s.span_id));
          return next;
        });
        setMoreCursorByParent(prev => {
          const next = new Map(prev);
          next.set(span.span_id, res.next_cursor);
          return next;
        });
      })
      .finally(() => {
        setLoadingParents(prev => {
          const next = new Set(prev);
          next.delete(span.span_id);
          return next;
        });
      });
  }, [selectedTraceId, expandedSpanIds, childrenOrder]);

  // 加载某层更多子步骤
  const handleLoadMoreChildren = useCallback((parentKey: string): void => {
    if (!selectedTraceId) return;
    const cursor = moreCursorByParent.get(parentKey);
    if (!cursor) return;
    const parentSpanId = parentKey === ROOT_BUCKET ? undefined : parentKey;
    void getTraceSpans(selectedTraceId, { parentSpanId, limit: 100, cursor })
      .then((res) => {
        setSpansById(prev => {
          const next = new Map(prev);
          for (const child of res.spans) next.set(child.span_id, child);
          return next;
        });
        setChildrenOrder(prev => {
          const next = new Map(prev);
          const existing = next.get(parentKey) ?? [];
          next.set(parentKey, [...existing, ...res.spans.map(s => s.span_id)]);
          return next;
        });
        setMoreCursorByParent(prev => {
          const next = new Map(prev);
          next.set(parentKey, res.next_cursor);
          return next;
        });
      });
  }, [selectedTraceId, moreCursorByParent]);

  // 定位并选中父步骤
  const handleSelectParentSpan = useCallback((parentSpanId: string): void => {
    if (spansById.has(parentSpanId)) {
      setSelectedSpanId(parentSpanId);
      return;
    }
    if (!selectedTraceId) return;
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
    });
  }, [selectedTraceId, spansById]);

  // 10. 拉取选中步骤/作用域的关联日志
  useEffect(() => {
    if (!selectedTraceId) {
      setStepLogs([]);
      setStepLogsNextCursor(null);
      setStepLogsError(null);
      setStepLogsLoading(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setStepLogsLoading(true);
    setStepLogsError(null);

    const reqParams = logScope === 'all' || !selectedSpanId
      ? { limit: 100 }
      : { spanId: selectedSpanId, scope: logScope, limit: 100 };

    void getTraceLogs(selectedTraceId, reqParams, controller.signal)
      .then((res) => {
        if (!active) return;
        setStepLogs(res.logs);
        setStepLogsNextCursor(res.next_cursor);
        setStepLogsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return;
        setStepLogsLoading(false);
        setStepLogsError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedTraceId, selectedSpanId, logScope]);

  const handleLoadMoreStepLogs = useCallback((): void => {
    if (!selectedTraceId || !stepLogsNextCursor || stepLogsLoading) return;
    setStepLogsLoading(true);
    const reqParams = logScope === 'all' || !selectedSpanId
      ? { limit: 100, cursor: stepLogsNextCursor }
      : { spanId: selectedSpanId, scope: logScope, limit: 100, cursor: stepLogsNextCursor };

    void getTraceLogs(selectedTraceId, reqParams)
      .then((res) => {
        setStepLogs(prev => [...prev, ...res.logs]);
        setStepLogsNextCursor(res.next_cursor);
        setStepLogsLoading(false);
      })
      .catch((err: unknown) => {
        setStepLogsLoading(false);
        setStepLogsError(err instanceof Error ? err.message : String(err));
      });
  }, [selectedTraceId, selectedSpanId, logScope, stepLogsNextCursor, stepLogsLoading]);

  // 11. 剪贴板复制工具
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

  // 12. 派生视图数据
  const loadedSpans = useMemo(() => Array.from(spansById.values()), [spansById]);
  const waterfallScale = useMemo(
    () => computeWaterfallScale(detail?.trace ?? null, loadedSpans),
    [detail, loadedSpans],
  );
  const treeRows = useMemo(
    () => buildSpanTreeRows({
      rootSpan: detail?.root_span ?? null,
      spansById,
      childrenOrderByParent: childrenOrder,
      expandedIds: expandedSpanIds,
      loadingParents,
      moreCursorByParent,
    }),
    [detail, spansById, childrenOrder, expandedSpanIds, loadingParents, moreCursorByParent],
  );

  const selectedSpan = selectedSpanId ? (spansById.get(selectedSpanId) ?? null) : null;
  const totalTracesCount = countsMeta?.traces ?? rows.filter(r => Boolean(r.trace)).length;
  const totalStandaloneCount = rows.filter(r => Boolean(r.log)).length;
  const hasFilterActive = countActiveTraceFilters(effectiveFilter, packages, instances, 'trace') > 0
    || Boolean(effectiveFilter.query.trim())
    || entryFilter !== 'all';

  const selectTrace = (traceId: string): void => {
    setSelected({ kind: 'trace', traceId });
    setRightCollapsed(false);
    setMobileDetailOpen(true);
  };

  const handleOpenLiveTrace = (traceId: string): void => {
    // 列表仍在加载时登记为待定位，否则加载完成会改选首行。
    if (listLoading) pendingTrace.current = traceId;
    setPanel(null);
    selectTrace(traceId);
  };

  const handleSelectStandalone = (record: TraceLogRecord): void => {
    setSelected({ kind: 'log', record });
    setRightCollapsed(false);
    setMobileDetailOpen(true);
  };

  const handleRefreshUpdates = (): void => {
    setPendingUpdates(0);
    setPageCursor(undefined);
    setReloadNonce(n => n + 1);
  };

  const selectedCall = selectedTraceId ? callsInProgress.get(selectedTraceId) : undefined;
  const pendingConfirmations = live.data?.confirmations.length ?? 0;
  const detailTrace = detail && detail.trace.trace_id === selectedTraceId ? detail.trace : null;
  const detailErrCount = (detailTrace?.logs_by_level?.error ?? 0) + (detailTrace?.logs_by_level?.critical ?? 0);
  const detailWarnCount = detailTrace?.logs_by_level?.warn ?? 0;
  const detailDurationMs = detailTrace
    ? computeDurationMs(detailTrace.started_at, detailTrace.ended_at, parseIsoMs(detail?.observed_at))
    : null;
  const detailStatusAbnormal = isAbnormalStatus(detailTrace?.status) || detailErrCount > 0;
  const detailEntryKind = detailTrace ? resolveTraceEntryCategory(detailTrace, agentPackageIds) : null;
  const detailEntryCategory = detailEntryKind && detailEntryKind !== 'logs_only' ? detailEntryKind : null;

  return (
    <div
      ref={workbenchRef}
      className={`alona-trace-workbench ${mobileDetailOpen ? 'alona-is-mobile-detail' : ''} ${rightCollapsed ? 'alona-is-right-collapsed' : ''} ${isResizing ? 'alona-is-resizing' : ''}`}
    >
      {/* 左栏：调用流与独立日志 */}
      <TraceStreamList
        rows={rows}
        packages={packages}
        showStandalone={filter.showStandalone ?? true}
        agentPackageIds={agentPackageIds}
        entryFilter={entryFilter}
        onEntryFilterChange={setEntryFilter}
        rightCollapsed={rightCollapsed}
        onExpandRight={() => setRightCollapsed(false)}
        paneStyle={rightCollapsed ? undefined : { flexBasis: `${splitRatio}%` }}
        selected={selected}
        onSelectTrace={trace => selectTrace(trace.trace_id)}
        onSelectStandalone={handleSelectStandalone}
        loading={listLoading}
        error={listError}
        onRetry={handleRefreshUpdates}
        capture={capture}
        pendingUpdates={pendingUpdates}
        onRefreshUpdates={handleRefreshUpdates}
        prevCursor={prevCursor}
        nextCursor={nextCursor}
        onLoadPage={(cursor) => setPageCursor(cursor)}
        onScrollChange={(atTop) => {
          isAtTopRef.current = atTop;
        }}
        totalTracesCount={totalTracesCount}
        totalStandaloneCount={totalStandaloneCount}
        hasFilterActive={hasFilterActive}
        traceUnavailable={traceUnavailable}
        liveCalls={callsInProgress}
        actions={<>
          <Button size="sm" className="h-7 tabular-nums" variant={pendingConfirmations ? 'soft' : 'secondary'} aria-haspopup="dialog"
            icon={<ListChecks size={14} aria-hidden="true" />} onClick={() => openPanel({ view: 'tasks' })}>
            {ui.liveTitle}
            {live.data && ` ${live.data.tasks.length} `}
            {pendingConfirmations > 0 && (
              <span className="rounded-full bg-[var(--color-warning-soft)] px-1.5 text-[var(--color-warning-ink)]">
                {ui.livePending} {pendingConfirmations}
              </span>
            )}
            {live.query.isError && (
              <AlertTriangle size={13} role="img" aria-label={ui.liveLoadError} className="text-[var(--color-warning-ink)]" />
            )}
          </Button>
          <Button size="sm" className="h-7" aria-haspopup="dialog"
            icon={<ChartColumn size={14} aria-hidden="true" />} onClick={() => openPanel({ view: 'usage' })}>
            {ui.usageTitle}
          </Button>
        </>}
      />

      {/* 可拖拽侧分割栏（桌面端展开右栏时显示） */}
      {!rightCollapsed && (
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
      )}

      {/* 右栏：调用链检查器 / 独立日志详情 */}
      {!rightCollapsed && (
      <div className="alona-trace-detail-pane">
        {/* 移动端返回列表条 */}
        {mobileDetailOpen && (
          <div className="alona-trace-mobile-backbar">
            <button
              type="button"
              className="alona-trace-mobile-back-btn"
              onClick={() => setMobileDetailOpen(false)}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>{ui.logsTraceBackToList}</span>
            </button>
          </div>
        )}

        {selectedCall && <LiveCallBar call={selectedCall} live={live} />}

        {!selected ? (
          <div className="alona-trace-detail-empty">
            <GitBranch size={24} className="text-[var(--color-ink-muted)]/60" aria-hidden="true" />
            <p>{ui.logsTraceSelectPrompt}</p>
          </div>
        ) : selected.kind === 'log' ? (
          /* 独立日志详情检查视图 */
          <div className="alona-trace-standalone-detail">
            <div className="alona-trace-detail-header">
              <div className="alona-trace-detail-header-top">
                <div className="alona-trace-detail-title-wrap">
                  <div className="alona-trace-detail-cat-icon alona-trace-cat-default">
                    <Terminal size={15} aria-hidden="true" />
                  </div>
                  <h2 className="alona-trace-detail-title">{ui.logsTraceStandaloneTitle}</h2>
                  <span className={`alona-trace-lvl-badge ${formatLogLevel(selected.record.level).colorClass}`}>
                    {formatLogLevel(selected.record.level).display}
                  </span>
                </div>
                <div className="alona-trace-detail-header-actions">
                  {selected.record.trace_id && (
                    <button
                      type="button"
                      className="alona-trace-inline-action"
                      onClick={() => {
                        if (selected.record.trace_id) {
                          setSelected({ kind: 'trace', traceId: selected.record.trace_id });
                        }
                      }}
                    >
                      <GitBranch size={13} aria-hidden="true" />
                      <span>{ui.logsTraceJumpToTrace}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="alona-trace-pane-collapse-btn"
                    title={ui.logsTraceCollapseDetail}
                    aria-label={ui.logsTraceCollapseDetail}
                    onClick={() => setRightCollapsed(true)}
                  >
                    <PanelRightClose size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="alona-trace-detail-meta-row">
                <span className="alona-trace-meta-item">
                  <Clock size={12} aria-hidden="true" />
                  <span className="alona-trace-meta-mono">{formatLogTimeDesktop(selected.record.time)}</span>
                </span>
                <span className="alona-trace-meta-item">
                  <Server size={12} aria-hidden="true" />
                  <span className="alona-trace-meta-mono">{selected.record.source}</span>
                </span>
                <button
                  type="button"
                  className="alona-trace-copy-tag"
                  onClick={() => handleCopyText(selected.record.record_id)}
                >
                  <Hash size={11} aria-hidden="true" />
                  <span>{shortenTraceId(selected.record.record_id)}</span>
                  {copiedValue === selected.record.record_id ? (
                    <Check size={11} className="text-[var(--color-success)]" />
                  ) : (
                    <Copy size={11} className="text-[var(--color-accent)]" />
                  )}
                </button>
              </div>
            </div>

            <div className="alona-trace-standalone-detail-body">
              <div className="alona-trace-standalone-message-card">
                {selected.record.message}
              </div>
              <pre className="alona-trace-step-log-pre alona-trace-standalone-json">
                {JSON.stringify(selected.record, null, 2)}
              </pre>
            </div>
          </div>
        ) : detailError ? (
          <div className="alona-trace-detail-empty">
            <AlertCircle size={20} className="text-[var(--color-danger)]" aria-hidden="true" />
            <p>{detailError}</p>
            <button
              type="button"
              className="alona-trace-inline-action"
              onClick={() => setSelected({ kind: 'trace', traceId: selected.traceId })}
            >
              <span>{ui.logsReconnect}</span>
            </button>
          </div>
        ) : !detail || !detailTrace ? (
          <div className="alona-trace-detail-empty">
            <Loader2 size={18} className="animate-spin text-[var(--color-accent)]" aria-hidden="true" />
            <p>{ui.logsTraceLoadingDetail}</p>
          </div>
        ) : (
          <>
            {/* 顶部 Trace 摘要头（带类别细光带与微光底，强化 Alona 视觉辨识度） */}
            <div className={`alona-trace-detail-header ${detailEntryKind ? `alona-is-kind-${detailEntryKind}` : ''}`}>
              <div className="alona-trace-detail-header-top">
                <div className="alona-trace-detail-title-wrap">
                  <div className={`alona-trace-detail-cat-icon ${getCategoryClass(detailEntryCategory)}`}>
                    <CategoryIcon category={detailEntryCategory} size={16} />
                  </div>
                  <h2 className="alona-trace-detail-title" title={detailTrace.title || detailTrace.trace_id}>
                    {detailTrace.title || detailTrace.trace_id}
                  </h2>
                  <span
                    className={`alona-trace-header-status-pill ${
                      detailTrace.status === 'failed'
                        ? 'alona-is-failed'
                        : detailStatusAbnormal || detailWarnCount > 0
                          ? 'alona-is-warning'
                          : detailTrace.status === 'running'
                            ? 'alona-is-running'
                            : 'alona-is-succeeded'
                    }`}
                  >
                    <TraceStatusIcon
                      status={detailTrace.status}
                      hasErrors={detailErrCount > 0}
                      hasWarnings={detailWarnCount > 0}
                      size={12}
                    />
                    <span>
                      {getStatusLabel(detailTrace.status, detail.reason, detailErrCount > 0, ui)}
                    </span>
                  </span>
                </div>

                <div className="alona-trace-detail-header-actions">
                  <div className="alona-trace-total-dur">
                    <Clock size={14} className="text-[var(--color-ink-muted)]" aria-hidden="true" />
                    <span>{formatDurationMs(detailDurationMs)}</span>
                  </div>
                  <button
                    type="button"
                    className="alona-trace-pane-collapse-btn"
                    title={ui.logsTraceCollapseDetail}
                    aria-label={ui.logsTraceCollapseDetail}
                    onClick={() => setRightCollapsed(true)}
                  >
                    <PanelRightClose size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="alona-trace-detail-meta-row">
                <button
                  type="button"
                  className="alona-trace-copy-tag"
                  title={`${ui.logsTraceCopyId}: ${detailTrace.trace_id}`}
                  onClick={() => handleCopyText(detailTrace.trace_id)}
                >
                  <Hash size={11} aria-hidden="true" />
                  <span>{shortenTraceId(detailTrace.trace_id)}</span>
                  {copiedValue === detailTrace.trace_id ? (
                    <Check size={11} className="text-[var(--color-success)]" aria-hidden="true" />
                  ) : (
                    <Copy size={11} className="text-[var(--color-accent)]" aria-hidden="true" />
                  )}
                </button>

                {detail.event_type && (
                  <span className="alona-trace-meta-item">
                    <Zap size={12} aria-hidden="true" />
                    <span className="alona-trace-meta-mono">{detail.event_type}</span>
                  </span>
                )}

                <span className="alona-trace-meta-item">
                  <Layers size={12} aria-hidden="true" />
                  <span>{ui.logsTraceStepsCount.replace('{count}', String(detailTrace.span_count))}</span>
                </span>

                <span className="alona-trace-meta-item">
                  <FileText size={12} aria-hidden="true" />
                  <span>{ui.logsTraceLogsCount.replace('{count}', String(detailTrace.log_count))}</span>
                </span>

                {detailTrace.source && (
                  <span className="alona-trace-meta-item">
                    <Server size={12} aria-hidden="true" />
                    <span className="alona-trace-meta-mono">{detailTrace.source}</span>
                  </span>
                )}
              </div>

              {(detailTrace.partial_expired || detailTrace.incomplete || detail.gaps.length > 0) && (
                <div className="alona-trace-detail-notice">
                  <AlertTriangle size={12} className="shrink-0" aria-hidden="true" />
                  <span>
                    {[
                      detailTrace.partial_expired ? ui.logsTracePartialExpired : null,
                      detailTrace.incomplete ? ui.logsTraceIncomplete : null,
                      detail.gaps.length > 0 ? ui.logsTraceGapsCount.replace('{count}', String(detail.gaps.length)) : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                </div>
              )}
            </div>

            {/* 上半区：Span 调用树 + 时间瀑布 */}
            <SpanWaterfallTree
              rows={treeRows}
              scale={waterfallScale}
              selectedSpanId={selectedSpanId}
              onSelectSpan={(span) => {
                setSelectedSpanId(span.span_id);
                if (logScope === 'all') setLogScope('direct');
              }}
              onToggleExpand={handleToggleExpandSpan}
              onLoadMoreChildren={handleLoadMoreChildren}
              logsOnly={detail.coverage.spans === 'logs_only'}
              loading={detailLoading}
            />

            {/* 下半区：选中步骤的关联日志 & 步骤详情 */}
            <StepInspectorPanel
              detail={detail}
              selectedSpan={selectedSpan}
              scale={waterfallScale}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              logScope={logScope}
              onLogScopeChange={setLogScope}
              logs={stepLogs}
              logsLoading={stepLogsLoading}
              logsError={stepLogsError}
              logsNextCursor={stepLogsNextCursor}
              onLoadMoreLogs={handleLoadMoreStepLogs}
              onSelectParentSpan={handleSelectParentSpan}
              onCopyText={handleCopyText}
              copiedValue={copiedValue}
              onOpenUsage={filters => {
                const source = selectedCall?.tasks[0] ?? selectedCall?.confirmations[0];
                openPanel({
                  view: 'usage',
                  since: parseIsoMs(detailTrace.started_at) ?? undefined,
                  filters: {
                    ...filters, plugin: source?.plugin_id, instance: source?.instance_id, chat: source?.chat_id, user: source?.user_id,
                  },
                });
              }}
            />
          </>
        )}
      </div>
      )}

      <Sheet open={panel?.view === 'tasks'} width="lg" title={ui.liveTitle} onOpenChange={() => setPanel(null)}>
        <LiveTasksView live={live} operations={operations} onTrace={traceUnavailable ? undefined : handleOpenLiveTrace} />
      </Sheet>
      <Sheet open={panel?.view === 'usage'} centered title={ui.usageTitle} onOpenChange={() => setPanel(null)}>
        {panel?.view === 'usage' && <UsageStatisticsView initialFilters={panel.filters} since={panel.since} />}
      </Sheet>
      {live.dialog}
    </div>
  );
}

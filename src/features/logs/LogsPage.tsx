import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useContext, type JSX } from 'react';
import {
  ArrowDownToLine,
  Radio,
  Trash2,
  Search,
  X,
  MoreHorizontal,
  RefreshCw,
  AlertCircle,
  AlertOctagon,
  AlertTriangle,
  Copy,
  Check,
  Download,
  ChevronRight,
  ChevronDown,
  Terminal,
  GitBranch,
  XCircle,
} from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Tooltip from '@radix-ui/react-tooltip';
import { useUI } from '@i18n/UI';
import { SearchContext, type SearchItem } from '@/shell/search';
import { listInstances } from '@/api/instances';
import {
  getRecentLogs,
  getLogHistory,
  subscribeLogs,
  type LogRecord,
  type TraceQueryCounts,
} from '@/api/logs';
import { usePackages } from '@/queries/packages';
import { useQuery } from '@tanstack/react-query';
import {
  type LogFilterState,
  type LogLevelKey,
  createDefaultFilterState,
  countLogLevels,
  filterLogs,
  formatLogTimeDesktop,
  formatLogTimeMobile,
  formatLogLevel,
  parseSourceLocation,
  getRecordSourceTag,
  getLogSourceSelection,
  parseLogFilter,
  LogStreamMerger,
} from './logsFormat';
import { normalizeTraceId, loadLogsViewMode, saveLogsViewMode, type LogsViewMode } from './traceFormat';
import { LogFilterPopover } from './LogFilterPopover';
import { DiagnosticsDialog } from './DiagnosticsDialog';
import { LogsSkeleton } from './LogsSkeleton';
import { cn } from '@/lib/cn';
import { TraceWorkbench } from './TraceWorkbench';
import { Tooltip as Hint } from '@/ui/Tooltip';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';

const storageFilterKey = 'alonabot.webui.logs.filters';

export function LogsPage(): JSX.Element {
  const ui = useUI();
  const { register } = useContext(SearchContext);

  // 1. 视图模式（优先恢复上次偏好，URL 带 ?trace= 时强制进入调用视图）与过滤状态
  const [initialTraceParam, setInitialTraceParam] = useState<string | null>(() => {
    const param = new URLSearchParams(window.location.search).get('trace');
    return normalizeTraceId(param);
  });
  const [viewMode, setViewMode] = useState<LogsViewMode>(() => initialTraceParam ? 'trace' : loadLogsViewMode());
  const [visitedTrace, setVisitedTrace] = useState(() => viewMode === 'trace');
  const [visitedConsole, setVisitedConsole] = useState(() => viewMode === 'console');
  const [traceCounts, setTraceCounts] = useState<TraceQueryCounts | null>(null);
  const [traceStreamState, setTraceStreamState] = useState<'waiting' | 'live' | 'paused' | 'disconnected'>('waiting');

  const handleSelectViewMode = (nextMode: LogsViewMode): void => {
    if (nextMode === 'trace') setVisitedTrace(true);
    else setVisitedConsole(true);
    setViewMode(nextMode);
    saveLogsViewMode(nextMode);
  };

  const handleConsumeInitialTraceId = useCallback((): void => {
    setInitialTraceParam(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('trace')) {
      url.searchParams.delete('trace');
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);

  const [initial] = useState(() => {
    try {
      return { filter: parseLogFilter(localStorage.getItem(storageFilterKey)), error: null };
    } catch (error) {
      return { filter: createDefaultFilterState(), error: error instanceof Error ? error.message : String(error) };
    }
  });
  const [filter, setFilter] = useState<LogFilterState>(initial.filter);
  const [storageError, setStorageError] = useState<string | null>(initial.error);

  // 持久化过滤条件到 localStorage
  useEffect(() => {
    if (initial.error && filter === initial.filter) return;
    try {
      localStorage.setItem(storageFilterKey, JSON.stringify(filter));
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : String(error));
    }
  }, [filter, initial]);

  // 2. 数据与连接状态
  const [logs, setLogs] = useState<LogRecord[]>([]);
  const packageList = usePackages({ throwOnError: false });
  const accounts = useQuery({ queryKey: ['instances'], queryFn: listInstances, throwOnError: false });
  const packages = packageList.data ?? [];
  const instances = accounts.data ?? [];
  const [isLive, setIsLive] = useState(true);
  const [following, setFollowing] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [overflowTime, setOverflowTime] = useState<string | null>(null);
  const [lastDelivered, setLastDelivered] = useState<string | null>(null);
  const [gap, setGap] = useState(false);
  const [streamState, setStreamState] = useState<'waiting' | 'live' | 'paused' | 'disconnected'>('waiting');
  const [loading, setLoading] = useState(true);
  const sourcesError = [packageList.error, accounts.error].filter(Boolean).join('\n');
  const [copyError, setCopyError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [copiedLocation, setCopiedLocation] = useState<string | null>(null);
  const [expandedRows, setExpandedRows] = useState<ReadonlySet<string>>(new Set());

  const toggleRowDetails = (rowKey: string): void => {
    setExpandedRows(previous => {
      const next = new Set(previous);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  // 3. 已载入记录及当前请求的归属
  const logsRef = useRef<LogRecord[]>([]);
  const loadedDateRef = useRef<string | null>(null);
  const loadedReloadRef = useRef(0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const consoleScrollTopRef = useRef(0);

  // 4. 统计与过滤结果
  const consoleCounts = useMemo(() => countLogLevels(logs), [logs]);
  const counts = useMemo<Record<LogLevelKey, number>>(() => {
    if (viewMode === 'trace' && traceCounts) {
      return {
        critical: traceCounts.logs_by_level.critical ?? 0,
        error: traceCounts.logs_by_level.error ?? 0,
        warning: traceCounts.logs_by_level.warn ?? 0,
        info: traceCounts.logs_by_level.info ?? 0,
        debug: traceCounts.logs_by_level.debug ?? 0,
      };
    }
    return consoleCounts;
  }, [viewMode, traceCounts, consoleCounts]);
  const filteredLogs = useMemo(() => filterLogs(logs, filter, packages, instances), [logs, filter, packages, instances]);

  // 收集日志中存在但不在 packages/instances 中的其他历史标签
  const otherSources = useMemo(() => {
    const tags = new Set<string>();
    for (const log of logs) {
      const selection = getLogSourceSelection(log, filter.date !== 'today', packages, instances);
      if (selection.group === 'other') tags.add(selection.key);
    }
    return Array.from(tags).sort();
  }, [logs, packages, instances, filter.date]);

  // 5. 等待筛选分组就绪后再应用来源参数。
  useEffect(() => {
    if (packageList.isPending || accounts.isPending) return;
    const applySource = () => {
      // ?source=<组件 ID>（例如从「查看原因」跳来）：只看这个组件及其账号的日志，应用后从地址栏移除，刷新不再覆盖筛选。
      const source = new URLSearchParams(window.location.search).get('source');
      if (source && window.location.pathname === '/logs') {
        const plugins = packages.map(pkg => pkg.ID);
        setFilter(current => ({
          ...current,
          levels: { ...current.levels, critical: true, error: true, warning: true, info: true },
          sources: {
            includeUnknown: false,
            core: source === 'core',
            plugins: Object.fromEntries([...plugins, source].map(id => [id, id === source])),
            accounts: Object.fromEntries(instances.map(instance => [instance.instance_id, instance.package_id === source])),
            other: Object.fromEntries(Object.keys(current.sources.other).map(key => [key, false])),
          },
        }));
        const url = new URL(window.location.href);
        url.searchParams.delete('source');
        window.history.replaceState(window.history.state, '', url);
      }
    };
    applySource();
    window.addEventListener('popstate', applySource);
    return () => window.removeEventListener('popstate', applySource);
  }, [packageList.isPending, accounts.isPending, packages, instances]);

  // 6. 终端日志加载与 SSE 订阅调度（仅在终端日志模式下运行，避免双倍订阅）
  useEffect(() => {
    if (viewMode !== 'console') {
      return;
    }
    let active = true;
    let cancelStream: (() => void) | undefined;
    const dateChanged = loadedDateRef.current !== filter.date;
    setStreamState(filter.date === 'today' && isLive ? 'waiting' : 'paused');
    // 暂停只关闭订阅，保留已显示的记录；重连重新读取 recent 并合并。
    if (!dateChanged && !isLive && loadedReloadRef.current === reload) {
      setLoading(false);
      return () => { active = false; };
    }
    setLoading(true);
    setStreamError(null);
    const load = async () => {
      try {
        const records = filter.date === 'today' ? await getRecentLogs() : await getLogHistory(filter.date);
        if (!active) return;
        if (dateChanged) {
          setLastDelivered(null);
          setGap(false);
          setOverflowTime(null);
        }
        if (filter.date === 'today' && !dateChanged) {
          const existing = new LogStreamMerger(logsRef.current);
          logsRef.current = [...logsRef.current, ...records.filter(record => !existing.shouldDeduplicate(record))];
        } else {
          logsRef.current = records;
        }
        loadedDateRef.current = filter.date;
        loadedReloadRef.current = reload;
        setLogs(logsRef.current);
        setLoading(false);
        if (filter.date !== 'today' || !isLive) return;
        const merger = new LogStreamMerger(records);
        let deliveredTime: string | null = null;
        cancelStream = subscribeLogs({
          onLog: record => {
            if (!active) return;
            deliveredTime = record.time;
            setStreamState('live');
            if (!merger.shouldDeduplicate(record)) {
              logsRef.current = [...logsRef.current, record];
              setLogs(logsRef.current);
            }
          },
          onOverflow: time => {
            if (!active) return;
            setStreamState('disconnected');
            setLastDelivered(time);
            setOverflowTime(time);
            setGap(true);
          },
          onError: error => {
            if (!active) return;
            setStreamState('disconnected');
            setStreamError(error.message);
            setLastDelivered(deliveredTime);
            setGap(true);
          },
        });
      } catch (error) {
        if (active) {
          if (dateChanged) {
            logsRef.current = [];
            setLogs([]);
            setLastDelivered(null);
            setGap(false);
            setOverflowTime(null);
          }
          setLoading(false);
          setStreamError(error instanceof Error ? error.message : String(error));
        }
      }
    };
    void load();
    return () => {
      active = false;
      cancelStream?.();
    };
  }, [viewMode, filter.date, isLive, reload]);

  // 切回原始日志标签时恢复上次滚动位置，避免隐藏后浏览器复位到顶部。
  useLayoutEffect(() => {
    if (viewMode === 'console' && viewportRef.current) viewportRef.current.scrollTop = consoleScrollTopRef.current;
  }, [viewMode]);

  const autoScroll = following && filter.date === 'today';
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewMode === 'console' && viewport && autoScroll) {
      viewport.scrollTop = viewport.scrollHeight;
      consoleScrollTopRef.current = viewport.scrollTop;
    }
  }, [viewMode, filteredLogs, autoScroll]);

  // 7. 注册全局搜索操作
  useEffect(() => {
    const searchItems: SearchItem[] = [
      {
        id: 'logs-reconnect',
        title: `${ui.logs}: ${ui.logsReconnect}`,
        section: ui.searchActions,
        keywords: ['logs', 'reconnect', 'refresh', 'stream'],
        run: () => {
          if (filter.date === 'today') setIsLive(true);
          setReload(value => value + 1);
        },
      },
      {
        id: 'logs-clear',
        title: `${ui.logs}: ${ui.logsClear}`,
        section: ui.searchActions,
        keywords: ['logs', 'clear'],
        run: () => {
          handleClearLogs();
        },
      },
      {
        id: 'logs-export',
        title: `${ui.logs}: ${ui.logsExport}`,
        section: ui.searchActions,
        keywords: ['logs', 'export', 'diagnostics'],
        run: () => {
          setDiagnosticsOpen(true);
        },
      },
      {
        id: 'logs-toggle-live',
        title: `${ui.logs}: ${isLive ? ui.logsLivePaused : ui.logsLiveActive}`,
        section: ui.searchActions,
        keywords: ['logs', 'live', 'stream'],
        run: () => {
          if (filter.date === 'today') setIsLive(value => !value);
        },
      },
    ];
    return register(searchItems.filter(item => filter.date === 'today' || item.id !== 'logs-toggle-live'));
  }, [register, ui, isLive, filter.date]);

  // 8. 清空记录操作
  const handleClearLogs = () => {
    logsRef.current = [];
    setLogs([]);
  };

  // 9. 点击 CRITICAL / ERROR / WARNING 计数筛选
  const handleLevelPillClick = (lvl: LogLevelKey) => {
    const isSingleActive =
      filter.levels[lvl] &&
      (['critical', 'error', 'warning', 'info', 'debug'] as LogLevelKey[])
        .filter(k => k !== lvl)
        .every(k => !filter.levels[k]);

    if (isSingleActive) {
      // 再次点击恢复默认级别
      setFilter({
        ...filter,
        levels: createDefaultFilterState(filter.date).levels,
      });
    } else {
      // 单选该级别
      const nextLevels: Record<LogLevelKey, boolean> = {
        critical: false,
        error: false,
        warning: false,
        info: false,
        debug: false,
        [lvl]: true,
      };
      setFilter({
        ...filter,
        levels: nextLevels,
      });
    }
  };

  // 10. 源码位置复制
  const handleCopyLocation = async (fullPath: string) => {
    setCopyError(null);
    try {
      if (!navigator.clipboard) throw new Error(ui.logsClipboardUnavailable);
      await navigator.clipboard.writeText(fullPath);
      setCopiedLocation(fullPath);
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : String(error));
    }
  };

  const effectiveStreamState = viewMode === 'trace' ? traceStreamState : streamState;
  const liveLabel = viewMode === 'console' && loading
    ? ui.loading
    : effectiveStreamState === 'live'
      ? ui.logsLiveActive
      : effectiveStreamState === 'waiting'
        ? ui.logsWaiting
        : effectiveStreamState === 'disconnected'
          ? ui.logsDisconnected
          : ui.logsLivePaused;

  const modes = (
    <div className="alona-logs-mode-segmented" role="group" aria-label={ui.logsViewMode}>
      <button
        type="button"
        aria-pressed={viewMode === 'console'}
        className={cn('alona-logs-mode-btn', viewMode === 'console' && 'alona-is-active')}
        onClick={() => handleSelectViewMode('console')}
      >
        <Terminal size={14} className="alona-logs-mode-icon" aria-hidden="true" />
        <span>{ui.logsModeConsole}</span>
      </button>
      <button
        type="button"
        aria-pressed={viewMode === 'trace'}
        className={cn('alona-logs-mode-btn', viewMode === 'trace' && 'alona-is-active')}
        onClick={() => handleSelectViewMode('trace')}
      >
        <GitBranch size={14} className="alona-logs-mode-icon" aria-hidden="true" />
        <span>{ui.logsModeTrace}</span>
      </button>
    </div>
  );

  return (
    <div className="alona-logs-page">
      {/* 桌面端与移动端工具栏 */}
      <div className="alona-logs-toolbar">
        <div className="alona-logs-toolbar-left">
          {modes}

          {/* 筛选弹层 */}
          <LogFilterPopover
            filter={filter}
            onFilterChange={setFilter}
            counts={counts}
            packages={packages}
            instances={instances}
            otherSources={otherSources}
            viewMode={viewMode}
          />

          {/* 级别计数 Pill：调用视图的级别与计数在筛选弹层里 */}
          {viewMode === 'console' && (
            <div className="alona-logs-level-pills">
              <button
                type="button"
                className={`alona-logs-level-pill alona-pill-critical ${filter.levels.critical && !filter.levels.error && !filter.levels.warning && !filter.levels.info && !filter.levels.debug ? 'alona-is-selected' : ''}`}
                onClick={() => handleLevelPillClick('critical')}
                aria-label={`CRITICAL: ${counts.critical}`}
              >
                <AlertOctagon size={12} aria-hidden="true" />
                <span>CRITICAL</span>
                <span className="alona-logs-pill-badge">{counts.critical}</span>
              </button>

              <button
                type="button"
                className={`alona-logs-level-pill alona-pill-error ${filter.levels.error && !filter.levels.critical && !filter.levels.warning && !filter.levels.info && !filter.levels.debug ? 'alona-is-selected' : ''}`}
                onClick={() => handleLevelPillClick('error')}
                aria-label={`ERROR: ${counts.error}`}
              >
                <XCircle size={12} aria-hidden="true" />
                <span>ERROR</span>
                <span className="alona-logs-pill-badge">{counts.error}</span>
              </button>

              <button
                type="button"
                className={`alona-logs-level-pill alona-pill-warning ${filter.levels.warning && !filter.levels.critical && !filter.levels.error && !filter.levels.info && !filter.levels.debug ? 'alona-is-selected' : ''}`}
                onClick={() => handleLevelPillClick('warning')}
                aria-label={`WARNING: ${counts.warning}`}
              >
                <AlertTriangle size={12} aria-hidden="true" />
                <span>WARNING</span>
                <span className="alona-logs-pill-badge">{counts.warning}</span>
              </button>
            </div>
          )}
        </div>

        <div className="alona-logs-toolbar-center">
          {/* 搜索内容或 trace */}
          <div className="alona-logs-search-wrapper">
            <Search size={15} className="alona-logs-search-icon" />
            <input
              type="text"
              className="alona-logs-search-input"
              placeholder={viewMode === 'trace' ? ui.logsTraceSearchPlaceholder : ui.logsSearchPlaceholder}
              aria-label={viewMode === 'trace' ? ui.logsTraceSearchPlaceholder : ui.logsSearchPlaceholder}
              value={filter.query}
              onChange={e => setFilter({ ...filter, query: e.target.value })}
            />
            {filter.query && (
              <button
                type="button"
                className="alona-logs-search-clear"
                onClick={() => setFilter({ ...filter, query: '' })}
                aria-label={ui.clear}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="alona-logs-toolbar-right alona-logs-desktop-only">
          {/* 实时开关 */}
          {filter.date === 'today' && (
            viewMode === 'trace' ? (
              <Hint content={liveLabel}>
                <button
                  type="button"
                  className={`alona-logs-live-pill ${effectiveStreamState === 'live' ? 'alona-is-live-active' : ''}`}
                  onClick={() => setIsLive(!isLive)}
                  aria-label={liveLabel}
                  aria-pressed={isLive}
                >
                  <Radio size={14} aria-hidden="true" />
                  <span>{ui.logsTraceLiveShort}</span>
                </button>
              </Hint>
            ) : (
              <Hint content={liveLabel}><button
                type="button"
                className={`alona-logs-icon-button ${effectiveStreamState === 'live' ? 'alona-is-live-active' : ''}`}
                onClick={() => setIsLive(!isLive)}
                aria-label={liveLabel}
                aria-pressed={isLive}
              >
                <Radio size={18} />
              </button></Hint>
            )
          )}

          {/* 自动滚动开关：仅今天的终端日志会持续追加 */}
          {viewMode === 'console' && filter.date === 'today' && (
            <Hint content={ui.logsAutoScroll}><button
              type="button"
              className={cn('alona-logs-icon-button', following && 'alona-is-live-active')}
              onClick={() => setFollowing(!following)}
              aria-label={ui.logsAutoScroll}
              aria-pressed={following}
            >
              <ArrowDownToLine size={18} />
            </button></Hint>
          )}

          {/* 清空按钮：仅终端日志显示 */}
          {viewMode === 'console' && (
            <Hint content={ui.logsClearTip}><button
              type="button"
              className="alona-logs-icon-button"
              onClick={handleClearLogs}
              aria-label={ui.logsClear}
            >
              <Trash2 size={18} />
            </button></Hint>
          )}

          {/* 导出诊断包按钮 */}
          <button
            type="button"
            className="alona-logs-export-button"
            onClick={() => setDiagnosticsOpen(true)}
          >
            <Download size={16} />
            <span>{ui.logsExport}</span>
          </button>
        </div>

        {/* 移动端操作按钮收纳到 ⋯ */}
        <div className="alona-logs-toolbar-mobile alona-logs-mobile-only">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                className="alona-logs-icon-button"
                aria-label={ui.logsMoreOptions}
              >
                <MoreHorizontal size={18} />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="alona-dropdown-menu-content" sideOffset={6} align="end">
                {filter.date === 'today' && (
                  <DropdownMenu.Item
                    className="alona-dropdown-menu-item"
                    onSelect={() => setIsLive(!isLive)}
                  >
                    <Radio size={16} />
                    <span>{isLive ? ui.logsLivePaused : ui.logsLiveActive}</span>
                  </DropdownMenu.Item>
                )}
                {viewMode === 'console' && filter.date === 'today' && (
                  <DropdownMenu.CheckboxItem
                    className="alona-dropdown-menu-item"
                    checked={following}
                    onCheckedChange={setFollowing}
                  >
                    <ArrowDownToLine size={16} />
                    <span>{ui.logsAutoScroll}</span>
                    <DropdownMenu.ItemIndicator className="ml-auto"><Check size={14} /></DropdownMenu.ItemIndicator>
                  </DropdownMenu.CheckboxItem>
                )}
                {viewMode === 'console' && (
                  <DropdownMenu.Item
                    className="alona-dropdown-menu-item"
                    onSelect={handleClearLogs}
                  >
                    <Trash2 size={16} />
                    <span>{ui.logsClear}</span>
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Item
                  className="alona-dropdown-menu-item"
                  onSelect={() => setDiagnosticsOpen(true)}
                >
                  <span>{ui.logsExport}</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>

      {[storageError && `${ui.logsStorageError}: ${storageError}`,
        sourcesError && `${ui.logsSourcesError}: ${sourcesError}`,
        copyError && `${ui.logsCopyError}: ${copyError}`].filter(Boolean).map(message => (
          <div key={message as string} className="alona-diagnostics-error-banner" role="alert">{message}</div>
        ))}

      {/* 主视图区域：调用视图 / 终端日志（首次访问后保持挂载，避免切换标签时坍塌或丢失滚动位置） */}
      {visitedTrace && (
        <TraceWorkbench
          active={viewMode === 'trace'}
          filter={filter}
          packages={packages}
          instances={instances}
          isLive={isLive}
          initialTraceId={initialTraceParam}
          onConsumeInitialTraceId={handleConsumeInitialTraceId}
          onCountsChange={setTraceCounts}
          onStreamStateChange={setTraceStreamState}
          onCopyError={setCopyError}
        />
      )}
      {visitedConsole && (
      <Tooltip.Provider delayDuration={150}>
        <div
          className={cn('alona-logs-terminal-viewport', viewMode !== 'console' && 'hidden')}
          ref={viewportRef}
          tabIndex={0}
          aria-busy={loading}
          onScroll={event => {
            const viewport = event.currentTarget;
            const previousTop = consoleScrollTopRef.current;
            consoleScrollTopRef.current = viewport.scrollTop;
            if (filter.date !== 'today') return;
            // 滚动事件晚于内容更新，自动滚到底部后可能又多出几行；只有向上滚动才算离开底部。
            const atBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1;
            if (viewport.scrollTop < previousTop && !atBottom) setFollowing(false);
            else if (viewport.scrollTop > previousTop && atBottom) setFollowing(true);
          }}>
          {/* 异常断流或 overflow 状态横幅 */}
          {(streamError || gap) && (
            <div className="alona-logs-status-banner" role="alert">
              <AlertCircle size={16} className="alona-logs-status-icon" />
              <span className="alona-logs-status-text">
                {streamError ? `${gap ? ui.logsDisconnected : ui.logsLoadFailed}: ${streamError}`
                  : overflowTime ? ui.logsOverflow.replace('{time}', overflowTime) : ui.logsInterruption}
                {gap && <>
                  {(!overflowTime || streamError) && <> · {lastDelivered ? ui.logsLastDelivered.replace('{time}', lastDelivered) : ui.logsNoDelivery}</>}
                  {' · '}{ui.logsGap}
                </>}
              </span>
              <button
                type="button"
                className="alona-logs-reconnect-button"
                onClick={() => {
                  if (filter.date === 'today') setIsLive(true);
                  setReload(value => value + 1);
                }}
              >
                <RefreshCw size={14} />
                <span>{ui.logsReconnect}</span>
              </button>
            </div>
          )}

          {/* 记录列表 */}
          {filteredLogs.length === 0 ? (
            loading ? <div className="alona-logs-loading"><LogsSkeleton /></div> : <div className="alona-logs-empty-view">
              <EmptyState
                title={logs.length === 0 ? ui.logsEmpty : ui.logsNoMatching}
                action={logs.length > 0 && <Button size="sm" variant="soft" onClick={() => setFilter(createDefaultFilterState(filter.date))}>{ui.logsReset}</Button>}
              />
            </div>
          ) : (
            <div className={cn('alona-logs-record-list transition-opacity delay-300 duration-200', loading && 'opacity-55')} role="log">
              {filteredLogs.map((record, index) => {
                const { display: levelDisplay, colorClass } = formatLogLevel(record.level);
                const sourceTag = getRecordSourceTag(record);
                const location = levelDisplay === 'INFO' || levelDisplay === 'DEBUG' ? null : parseSourceLocation(record.attrs);
                const desktopTime = formatLogTimeDesktop(record.time);
                const mobileTime = formatLogTimeMobile(record.time);
                const message = record.message;
                const rowKey = `${record.time}-${index}`;
                const expanded = expandedRows.has(rowKey);

                return (
                  <div key={rowKey} className={`alona-log-row ${colorClass} ${expanded ? 'alona-is-expanded' : ''}`}>
                    {/* 桌面端紧凑单行终端布局 */}
                    <div className="alona-log-row-desktop alona-logs-desktop-only">
                      <button
                        type="button"
                        className="alona-log-expand-btn"
                        aria-expanded={expanded}
                        aria-label={ui.logsDetails}
                        title={ui.logsDetails}
                        onClick={() => toggleRowDetails(rowKey)}
                      >
                        {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </button>
                      <span className="alona-log-col-time">[{desktopTime}]</span>
                      <span className="alona-log-col-source" title={sourceTag}>
                        [{sourceTag}]
                      </span>
                      <span className="alona-log-col-level">[{levelDisplay}]</span>

                      {/* 源码位置：悬停展示函数与完整路径，点击复制 */}
                      {location ? (
                        <Tooltip.Root>
                          <Tooltip.Trigger asChild>
                            <button
                              type="button"
                              className="alona-log-col-location"
                              onClick={() => void handleCopyLocation(location.fullPath)}
                            >
                              [{location.display}]
                            </button>
                          </Tooltip.Trigger>
                          <Tooltip.Portal>
                            <Tooltip.Content
                              className="alona-logs-tooltip-content"
                              side="top"
                              sideOffset={4}
                            >
                              {location.func && (
                                <div className="alona-logs-tooltip-func">{location.func}</div>
                              )}
                              <div className="alona-logs-tooltip-path">{location.fullPath}</div>
                              <div className="alona-logs-tooltip-tip">
                                {copiedLocation === location.fullPath ? (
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
                        <span className="alona-log-col-location" />
                      )}

                      {/* 消息正文：紧凑单行与换行对齐 */}
                      <span className="alona-log-col-msg">{message}</span>
                    </div>

                    {/* 移动端紧凑布局 */}
                    <div className="alona-log-row-mobile alona-logs-mobile-only">
                      <div className="alona-log-mobile-header">
                        <button
                          type="button"
                          className="alona-log-expand-btn"
                          aria-expanded={expanded}
                          aria-label={ui.logsDetails}
                          onClick={() => toggleRowDetails(rowKey)}
                        >
                          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        </button>
                        <span className="alona-log-mobile-time">{mobileTime}</span>
                        <span className="alona-log-mobile-level">{levelDisplay}</span>
                        <span className="alona-log-mobile-source">{sourceTag}</span>
                        {location && (
                          <button
                            type="button"
                            className="alona-log-mobile-location"
                            onClick={() => void handleCopyLocation(location.fullPath)}
                          >
                            {location.display}
                          </button>
                        )}
                      </div>
                      <div className="alona-log-mobile-message">{message}</div>
                    </div>

                    {expanded && (
                      <pre className="alona-log-details-pre">{JSON.stringify(record, null, 2)}</pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Tooltip.Provider>
      )}

      {/* 导出诊断包对话框 */}
      <DiagnosticsDialog
        open={diagnosticsOpen}
        onOpenChange={setDiagnosticsOpen}
      />
    </div>
  );
}

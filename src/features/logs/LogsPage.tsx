import { useCallback, useEffect, useMemo, useRef, useState, useContext, type JSX } from 'react';
import {
  ChartColumn,
  ListChecks,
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
import { useUI } from '../../i18n/UI';
import { SearchContext, type SearchItem } from '../../shell/search';
import { listInstances, type AdapterInstance } from '../../api/instances';
import {
  getRecentLogs,
  getLogHistory,
  subscribeLogs,
  type LogRecord,
  type TraceQueryCounts,
} from '../../api/logs';
import { listPackages, type Package } from '../../api/packages';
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
import { cn } from '../../lib/cn';
import { LiveTasksView } from './LiveTasksView';
import type { LiveOperation } from './liveTasksFormat';
import { UsageStatisticsView } from './UsageStatisticsView';
import { TraceWorkbench } from './TraceWorkbench';
import { Tooltip as Hint } from '../../ui/Tooltip';
import { Button } from '../../ui/Button';

const storageFilterKey = 'alonabot.webui.logs.filters';

export function LogsPage(): JSX.Element {
  const ui = useUI();
  const { register } = useContext(SearchContext);

  // 1. 视图模式（优先恢复上次偏好，URL 带 ?trace= 时强制进入调用视图）与过滤状态
  const [initialTraceParam, setInitialTraceParam] = useState<string | null>(() => {
    const param = new URLSearchParams(window.location.search).get('trace');
    return normalizeTraceId(param);
  });
  const [viewMode, setViewMode] = useState<LogsViewMode>(() => {
    if (initialTraceParam) return 'trace';
    const saved = loadLogsViewMode();
    return (saved === 'usage' || saved === 'tasks') && new URLSearchParams(window.location.search).get('source') ? 'console' : saved;
  });
  const [operations, setOperations] = useState<LiveOperation[]>([]);
  const [traceUnavailable, setTraceUnavailable] = useState(false);
  const [traceFallbackNotice, setTraceFallbackNotice] = useState<string | null>(null);
  const [traceCounts, setTraceCounts] = useState<TraceQueryCounts | null>(null);
  const [traceStreamState, setTraceStreamState] = useState<'waiting' | 'live' | 'paused' | 'disconnected'>('waiting');

  const handleSelectViewMode = (nextMode: LogsViewMode): void => {
    if (nextMode === 'trace' && traceUnavailable) return;
    setViewMode(nextMode);
    saveLogsViewMode(nextMode);
    if (nextMode === 'trace') setTraceFallbackNotice(null);
  };

  const handleTraceUnavailable = useCallback((): void => {
    setTraceUnavailable(true);
    setViewMode(current => current === 'trace' ? 'console' : current);
    setTraceFallbackNotice(ui.logsTraceDisabledFallback);
  }, [ui.logsTraceDisabledFallback]);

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
  const [packages, setPackages] = useState<Package[]>([]);
  const [instances, setInstances] = useState<AdapterInstance[]>([]);
  const [isLive, setIsLive] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [overflowTime, setOverflowTime] = useState<string | null>(null);
  const [lastDelivered, setLastDelivered] = useState<string | null>(null);
  const [gap, setGap] = useState(false);
  const [streamState, setStreamState] = useState<'waiting' | 'live' | 'paused' | 'disconnected'>('waiting');
  const [loading, setLoading] = useState(true);
  const [sourcesError, setSourcesError] = useState<string | null>(null);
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
  const followRef = useRef(true);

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

  // 5. 加载组件与账号列表（用于筛选分组）
  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      listPackages(),
      listInstances(),
    ]).then(([pkgs, insts]) => {
      if (active) {
        const errors: string[] = [];
        if (pkgs.status === 'fulfilled') setPackages(pkgs.value);
        else errors.push(String(pkgs.reason));
        if (insts.status === 'fulfilled') setInstances(insts.value);
        else errors.push(String(insts.reason));
        // ?source=<组件 ID>（例如从「查看原因」跳来）：只看这个组件及其账号的日志，应用后从地址栏移除，刷新不再覆盖筛选。
        const source = new URLSearchParams(window.location.search).get('source');
        if (source) {
          const plugins = pkgs.status === 'fulfilled' ? pkgs.value.map(pkg => pkg.ID) : [];
          setFilter(current => ({
            ...current,
            levels: { ...current.levels, critical: true, error: true, warning: true, info: true },
            sources: {
              core: source === 'core',
              plugins: Object.fromEntries([...plugins, source].map(id => [id, id === source])),
              accounts: Object.fromEntries((insts.status === 'fulfilled' ? insts.value : []).map(instance => [instance.instance_id, instance.package_id === source])),
              other: Object.fromEntries(Object.keys(current.sources.other).map(key => [key, false])),
            },
          }));
          const url = new URL(window.location.href);
          url.searchParams.delete('source');
          window.history.replaceState(window.history.state, '', url);
        }
        setSourcesError(errors.length ? errors.join('\n') : null);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // 6. 终端日志加载与 SSE 订阅调度（仅在终端日志模式下运行，避免双倍订阅）
  useEffect(() => {
    if (viewMode !== 'console') {
      return;
    }
    let active = true;
    let cancelStream: (() => void) | undefined;
    const dateChanged = loadedDateRef.current !== filter.date;
    setStreamState(filter.date === 'today' && isLive ? 'waiting' : 'paused');
    if (dateChanged) {
      logsRef.current = [];
      setLogs([]);
      setLastDelivered(null);
      setGap(false);
      setOverflowTime(null);
    }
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

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport && streamState === 'live' && followRef.current) viewport.scrollTop = viewport.scrollHeight;
  }, [filteredLogs, streamState]);

  // 7. 注册全局搜索操作
  useEffect(() => {
    if (viewMode === 'usage' || viewMode === 'tasks') return;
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
  }, [register, ui, isLive, filter.date, viewMode]);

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
    <div className="logs-mode-segmented" role="group" aria-label={ui.logsViewMode}>
      <button
        type="button"
        aria-pressed={viewMode === 'console'}
        className={cn('logs-mode-btn', viewMode === 'console' && 'is-active')}
        onClick={() => handleSelectViewMode('console')}
      >
        <Terminal size={14} aria-hidden="true" />
        <span>{ui.logsModeConsole}</span>
      </button>
      <Hint content={traceUnavailable ? ui.logsTraceDisabledTip : ui.logsModeTrace}>
        <button
          type="button"
          aria-pressed={viewMode === 'trace'}
          disabled={traceUnavailable}
          className={cn('logs-mode-btn', viewMode === 'trace' && 'is-active')}
          onClick={() => handleSelectViewMode('trace')}
        >
          <GitBranch size={14} aria-hidden="true" />
          <span>{ui.logsModeTrace}</span>
        </button>
      </Hint>
      <button
        type="button"
        aria-pressed={viewMode === 'usage'}
        className={cn('logs-mode-btn', viewMode === 'usage' && 'is-active')}
        onClick={() => handleSelectViewMode('usage')}
      >
        <ChartColumn size={14} aria-hidden="true" />
        <span>{ui.logsModeUsage}</span>
      </button>
      <button type="button" aria-pressed={viewMode === 'tasks'}
        className={cn('logs-mode-btn', viewMode === 'tasks' && 'is-active')}
        onClick={() => handleSelectViewMode('tasks')}>
        <ListChecks size={14} aria-hidden="true" />
        <span>{ui.logsModeTasks}</span>
      </button>
    </div>
  );

  if (viewMode === 'usage' || viewMode === 'tasks') {
    return (
      <div className="logs-page">
        <div className="logs-toolbar">
          <div className="logs-toolbar-left">{modes}</div>
        </div>
        {viewMode === 'usage' ? <UsageStatisticsView /> : <LiveTasksView
          operations={operations}
          onRecord={entry => setOperations(previous => [entry, ...previous])}
          onTrace={traceUnavailable ? undefined : id => {
            setInitialTraceParam(id);
            handleSelectViewMode('trace');
          }}
        />}
      </div>
    );
  }

  return (
    <div className="logs-page">
      {/* 桌面端与移动端工具栏 */}
      <div className="logs-toolbar">
        <div className="logs-toolbar-left">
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

          {/* 级别计数 Pill */}
          <div className="logs-level-pills">
            <button
              type="button"
              className={`logs-level-pill pill-critical ${filter.levels.critical && !filter.levels.error && !filter.levels.warning && !filter.levels.info && !filter.levels.debug ? 'is-selected' : ''}`}
              onClick={() => handleLevelPillClick('critical')}
              aria-label={`CRITICAL: ${counts.critical}`}
            >
              <AlertOctagon size={12} aria-hidden="true" />
              <span>CRITICAL</span>
              <span className="logs-pill-badge">{counts.critical}</span>
            </button>

            <button
              type="button"
              className={`logs-level-pill pill-error ${filter.levels.error && !filter.levels.critical && !filter.levels.warning && !filter.levels.info && !filter.levels.debug ? 'is-selected' : ''}`}
              onClick={() => handleLevelPillClick('error')}
              aria-label={`ERROR: ${counts.error}`}
            >
              <XCircle size={12} aria-hidden="true" />
              <span>ERROR</span>
              <span className="logs-pill-badge">{counts.error}</span>
            </button>

            <button
              type="button"
              className={`logs-level-pill pill-warning ${filter.levels.warning && !filter.levels.critical && !filter.levels.error && !filter.levels.info && !filter.levels.debug ? 'is-selected' : ''}`}
              onClick={() => handleLevelPillClick('warning')}
              aria-label={`WARNING: ${counts.warning}`}
            >
              <AlertTriangle size={12} aria-hidden="true" />
              <span>WARNING</span>
              <span className="logs-pill-badge">{counts.warning}</span>
            </button>
          </div>
        </div>

        <div className="logs-toolbar-center">
          {/* 搜索内容或 trace */}
          <div className="logs-search-wrapper">
            <Search size={15} className="logs-search-icon" />
            <input
              type="text"
              className="logs-search-input"
              placeholder={viewMode === 'trace' ? ui.logsTraceSearchPlaceholder : ui.logsSearchPlaceholder}
              aria-label={viewMode === 'trace' ? ui.logsTraceSearchPlaceholder : ui.logsSearchPlaceholder}
              value={filter.query}
              onChange={e => setFilter({ ...filter, query: e.target.value })}
            />
            {filter.query && (
              <button
                type="button"
                className="logs-search-clear"
                onClick={() => setFilter({ ...filter, query: '' })}
                aria-label={ui.clear}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="logs-toolbar-right logs-desktop-only">
          {/* 实时开关 */}
          {filter.date === 'today' && (
            viewMode === 'trace' ? (
              <Hint content={liveLabel}>
                <button
                  type="button"
                  className={`logs-live-pill ${effectiveStreamState === 'live' ? 'is-live-active' : ''}`}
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
                className={`logs-icon-button ${effectiveStreamState === 'live' ? 'is-live-active' : ''}`}
                onClick={() => setIsLive(!isLive)}
                aria-label={liveLabel}
                aria-pressed={isLive}
              >
                <Radio size={18} />
              </button></Hint>
            )
          )}

          {/* 清空按钮：仅终端日志显示 */}
          {viewMode === 'console' && (
            <Hint content={ui.logsClearTip}><button
              type="button"
              className="logs-icon-button"
              onClick={handleClearLogs}
              aria-label={ui.logsClear}
            >
              <Trash2 size={18} />
            </button></Hint>
          )}

          {/* 导出诊断包按钮 */}
          <button
            type="button"
            className="logs-export-button"
            onClick={() => setDiagnosticsOpen(true)}
          >
            <Download size={16} className="logs-export-icon" />
            <span className="logs-export-label">{ui.logsExport}</span>
          </button>
        </div>

        {/* 移动端操作按钮收纳到 ⋯ */}
        <div className="logs-toolbar-mobile logs-mobile-only">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                className="logs-icon-button"
                aria-label={ui.logsMoreOptions}
              >
                <MoreHorizontal size={18} />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="dropdown-menu-content" sideOffset={6} align="end">
                {filter.date === 'today' && (
                  <DropdownMenu.Item
                    className="dropdown-menu-item"
                    onSelect={() => setIsLive(!isLive)}
                  >
                    <Radio size={16} />
                    <span>{isLive ? ui.logsLivePaused : ui.logsLiveActive}</span>
                  </DropdownMenu.Item>
                )}
                {viewMode === 'console' && (
                  <DropdownMenu.Item
                    className="dropdown-menu-item"
                    onSelect={handleClearLogs}
                  >
                    <Trash2 size={16} />
                    <span>{ui.logsClear}</span>
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Item
                  className="dropdown-menu-item"
                  onSelect={() => setDiagnosticsOpen(true)}
                >
                  <span>{ui.logsExport}</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>

      {traceFallbackNotice && (
        <div className="logs-fallback-banner" role="status">
          <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
          <span className="flex-1">{traceFallbackNotice}</span>
          <button
            type="button"
            className="logs-search-clear"
            aria-label={ui.close}
            onClick={() => setTraceFallbackNotice(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {[storageError && `${ui.logsStorageError}: ${storageError}`,
        sourcesError && `${ui.logsSourcesError}: ${sourcesError}`,
        copyError && `${ui.logsCopyError}: ${copyError}`].filter(Boolean).map(message => (
          <div key={message as string} className="diagnostics-error-banner" role="alert">{message}</div>
        ))}

      {/* 主视图区域：调用视图 / 终端日志 */}
      {viewMode === 'trace' ? (
        <TraceWorkbench
          filter={filter}
          packages={packages}
          instances={instances}
          isLive={isLive}
          initialTraceId={initialTraceParam}
          onConsumeInitialTraceId={handleConsumeInitialTraceId}
          onCountsChange={setTraceCounts}
          onStreamStateChange={setTraceStreamState}
          onTraceUnavailable={handleTraceUnavailable}
          onCopyError={setCopyError}
        />
      ) : (
      <Tooltip.Provider delayDuration={150}>
        <div className="logs-terminal-viewport" ref={viewportRef} tabIndex={0}
          onScroll={event => {
            const viewport = event.currentTarget;
            followRef.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1;
          }}>
          {/* 异常断流或 overflow 状态横幅 */}
          {(streamError || gap) && (
            <div className="logs-status-banner" role="alert">
              <AlertCircle size={16} className="logs-status-icon" />
              <span className="logs-status-text">
                {streamError ? `${gap ? ui.logsDisconnected : ui.logsLoadFailed}: ${streamError}`
                  : overflowTime ? ui.logsOverflow.replace('{time}', overflowTime) : ui.logsInterruption}
                {gap && <>
                  {(!overflowTime || streamError) && <> · {lastDelivered ? ui.logsLastDelivered.replace('{time}', lastDelivered) : ui.logsNoDelivery}</>}
                  {' · '}{ui.logsGap}
                </>}
              </span>
              <button
                type="button"
                className="logs-reconnect-button"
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
            loading ? <div className="logs-loading"><LogsSkeleton /></div> : <div className="logs-empty-view">
              <span>{logs.length === 0 ? ui.logsEmpty : ui.logsNoMatching}</span>
              {logs.length > 0 && <Button size="sm" variant="soft" onClick={() => setFilter(createDefaultFilterState(filter.date))}>{ui.logsReset}</Button>}
            </div>
          ) : (
            <div className="logs-record-list" role="log">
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
                  <div key={rowKey} className={`log-row ${colorClass} ${expanded ? 'is-expanded' : ''}`}>
                    {/* 桌面端紧凑单行终端布局 */}
                    <div className="log-row-desktop logs-desktop-only">
                      <button
                        type="button"
                        className="log-expand-btn"
                        aria-expanded={expanded}
                        aria-label={ui.logsDetails}
                        title={ui.logsDetails}
                        onClick={() => toggleRowDetails(rowKey)}
                      >
                        {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </button>
                      <span className="log-col log-col-time">[{desktopTime}]</span>
                      <span className="log-col log-col-source" title={sourceTag}>
                        [{sourceTag}]
                      </span>
                      <span className="log-col log-col-level">[{levelDisplay}]</span>

                      {/* 源码位置：悬停展示函数与完整路径，点击复制 */}
                      {location ? (
                        <Tooltip.Root>
                          <Tooltip.Trigger asChild>
                            <button
                              type="button"
                              className="log-col log-col-location"
                              onClick={() => void handleCopyLocation(location.fullPath)}
                            >
                              [{location.display}]
                            </button>
                          </Tooltip.Trigger>
                          <Tooltip.Portal>
                            <Tooltip.Content
                              className="logs-tooltip-content"
                              side="top"
                              sideOffset={4}
                            >
                              {location.func && (
                                <div className="logs-tooltip-func">{location.func}</div>
                              )}
                              <div className="logs-tooltip-path">{location.fullPath}</div>
                              <div className="logs-tooltip-tip">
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
                        <span className="log-col log-col-location" />
                      )}

                      {/* 消息正文：紧凑单行与换行对齐 */}
                      <span className="log-col log-col-msg">{message}</span>
                    </div>

                    {/* 移动端紧凑布局 */}
                    <div className="log-row-mobile logs-mobile-only">
                      <div className="log-mobile-header">
                        <button
                          type="button"
                          className="log-expand-btn"
                          aria-expanded={expanded}
                          aria-label={ui.logsDetails}
                          onClick={() => toggleRowDetails(rowKey)}
                        >
                          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        </button>
                        <span className="log-mobile-time">{mobileTime}</span>
                        <span className="log-mobile-level">{levelDisplay}</span>
                        <span className="log-mobile-source">{sourceTag}</span>
                        {location && (
                          <button
                            type="button"
                            className="log-mobile-location"
                            onClick={() => void handleCopyLocation(location.fullPath)}
                          >
                            {location.display}
                          </button>
                        )}
                      </div>
                      <div className="log-mobile-message">{message}</div>
                    </div>

                    {expanded && (
                      <pre className="log-details-pre">{JSON.stringify(record, null, 2)}</pre>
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

/**
 * 调用视图（Trace View）纯逻辑：视图模式持久化、序号去重、耗时与瀑布计算、Span 树组装与筛选映射。
 */

import type { AdapterInstance } from '../../api/instances';
import type {
  GlobalLogLevel,
  SpanCategory,
  SpanSummary,
  TraceLogQueryParams,
  TraceQueryRow,
  TraceSummary,
} from '../../api/logs';
import type { Package } from '../../api/packages';
import type { LogFilterState, LogLevelKey } from './logsFormat';

export type LogsViewMode = 'console' | 'trace' | 'usage' | 'tasks';

export function normalizeTraceId(id: string | null): string | null {
  return id && /^[0-9a-f]{32}$/i.test(id) ? id.toLowerCase() : null;
}

export type TraceEntryCategory = 'agent' | 'command' | 'event' | 'logs_only';
export type TraceEntryFilter = 'all' | 'agent' | 'command' | 'event';

export const VIEW_MODE_STORAGE_KEY = 'alonabot.webui.logs.viewMode';
export const SPLIT_RATIO_STORAGE_KEY = 'alonabot.webui.logs.splitRatio';
export const DEFAULT_SPLIT_RATIO = 41;
export const MIN_SPLIT_RATIO = 28;
export const MAX_SPLIT_RATIO = 68;

export const ALL_SPAN_CATEGORIES: readonly SpanCategory[] = [
  'event',
  'command',
  'hook',
  'service',
  'tool',
  'send',
  'wait',
  'continuation',
] as const;

const LEVEL_KEY_TO_API: Record<LogLevelKey, GlobalLogLevel> = {
  critical: 'critical',
  error: 'error',
  warning: 'warn',
  info: 'info',
  debug: 'debug',
};

const ALL_LEVEL_KEYS: readonly LogLevelKey[] = ['critical', 'error', 'warning', 'info', 'debug'];

/** 读取持久化的日志视图模式，首次或损坏时默认返回调用视图。 */
export function loadLogsViewMode(storage?: Pick<Storage, 'getItem'> | null): LogsViewMode {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === 'console' || raw === 'trace' || raw === 'usage' || raw === 'tasks') return raw;
  } catch {
    // 忽略受限存储环境错误，回退默认值。
  }
  return 'trace';
}

/** 持久化用户显式选择的日志视图模式。 */
export function saveLogsViewMode(
  mode: LogsViewMode,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    (storage ?? globalThis.localStorage)?.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // 忽略受限存储环境错误。
  }
}

/** 限制左右分屏左栏百分比在安全可读区间 [28, 68] 内。 */
export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO;
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, Math.round(ratio * 10) / 10));
}

/** 读取持久化的左右分屏比例，非法值回退默认值。 */
export function loadSplitRatio(storage?: Pick<Storage, 'getItem'> | null): number {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(SPLIT_RATIO_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return clampSplitRatio(parsed);
    }
  } catch {
    // 忽略受限存储环境错误。
  }
  return DEFAULT_SPLIT_RATIO;
}

/** 持久化左右分屏比例。 */
export function saveSplitRatio(
  ratio: number,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    (storage ?? globalThis.localStorage)?.setItem(SPLIT_RATIO_STORAGE_KEY, String(clampSplitRatio(ratio)));
  } catch {
    // 忽略受限存储环境错误。
  }
}

/**
 * 结合已安装 Agent 组件角色识别调用链入口类型，使 Agent 对话不再混在泛化的「事件」中。
 */
export function resolveTraceEntryCategory(
  trace: TraceSummary,
  agentPackageIds: ReadonlySet<string>,
): TraceEntryCategory {
  if (!trace.root_category) return 'logs_only';
  if (trace.root_category === 'command') return 'command';
  if (
    agentPackageIds.has(trace.source)
    || (trace.root_category === 'event' && /\bagent\b|alonabot-agent/i.test(trace.source))
  ) {
    return 'agent';
  }
  return 'event';
}

/** 判断列表行是否命中左栏顶部的快捷类型筛选。 */
export function matchesEntryFilter(
  row: TraceQueryRow,
  entryFilter: TraceEntryFilter,
  agentPackageIds: ReadonlySet<string>,
): boolean {
  if (entryFilter === 'all') return true;
  if (!row.trace) return false;
  return resolveTraceEntryCategory(row.trace, agentPackageIds) === entryFilter;
}

/** 将组件 ID / 适配器来源缩短为高可读显示名，避免在窄栏中被前缀截断。 */
export function formatFriendlySource(source: string, packages: Package[] = []): string {
  if (!source) return '';
  if (source === 'core') return 'Core';
  const matched = packages.find(pkg => pkg.ID === source);
  if (matched?.Name) return matched.Name;
  if (source.startsWith('Adpt:')) return source.slice(5);
  return source
    .replace(/^alonabot-plugin-/, '')
    .replace(/^alonabot-adapter-/, '')
    .replace(/^alonabot-/, '');
}

/** 使用 BigInt 比较十进制字符串序号，确保长序号精确单调。 */
export function compareSeq(a: string | undefined, b: string | undefined): number {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  try {
    const left = BigInt(a);
    const right = BigInt(b);
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
  } catch {
    return a.localeCompare(b);
  }
}

/** 安全解析 RFC3339 时间戳为毫秒数值。 */
export function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

/** 计算开始与结束时间之间的毫秒耗时（负值归零，缺失返回 null）。 */
export function computeDurationMs(
  startedAt: string,
  endedAt: string | null | undefined,
  fallbackEndMs?: number | null,
): number | null {
  const start = parseIsoMs(startedAt);
  if (start === null) return null;
  const end = endedAt ? parseIsoMs(endedAt) : (fallbackEndMs ?? null);
  if (end === null) return null;
  return Math.max(0, end - start);
}

/** 格式化人类可读的等宽耗时字符串。 */
export function formatDurationMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1) return '<1ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms >= 10_000 ? 1 : 2)}s`;
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${secs}s`;
}

/** 格式化相对起点偏移（如 +240ms / +1.64s）。 */
export function formatRelativeOffset(offsetMs: number | null): string {
  if (offsetMs === null || !Number.isFinite(offsetMs)) return '';
  if (offsetMs <= 0) return '+0ms';
  return `+${formatDurationMs(offsetMs)}`;
}

/** 截取 32 位十六进制 ID 的可读短形式（保留前 8 位与后 4 位）。 */
export function shortenTraceId(id: string | null | undefined): string {
  if (!id) return '';
  if (id.length <= 14) return id;
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

/** 从 RFC3339 中提取简洁时间 HH:mm:ss（用于左栏紧凑显示）。 */
export function formatCompactClock(iso: string): string {
  const match = /T(\d{2}:\d{2}:\d{2})/.exec(iso);
  return match ? match[1] : iso;
}

/** 计算调用树瀑布时间轴的范围与 5 档刻度标签。 */
export interface WaterfallScale {
  originMs: number;
  totalMs: number;
  ticks: [string, string, string, string, string];
}

export function computeWaterfallScale(
  trace: TraceSummary | null,
  spans: SpanSummary[],
  nowMs: number = Date.now(),
): WaterfallScale {
  const starts: number[] = [];
  const ends: number[] = [];

  if (trace) {
    const tStart = parseIsoMs(trace.started_at);
    if (tStart !== null) starts.push(tStart);
    const tEnd = parseIsoMs(trace.ended_at);
    if (tEnd !== null) ends.push(tEnd);
  }

  for (const span of spans) {
    const sStart = parseIsoMs(span.started_at);
    if (sStart !== null) starts.push(sStart);
    const sEnd = parseIsoMs(span.ended_at) ?? parseIsoMs(span.observed_at);
    if (sEnd !== null) ends.push(sEnd);
  }

  const originMs = starts.length > 0 ? Math.min(...starts) : nowMs;
  const maxEnd = ends.length > 0 ? Math.max(...ends) : originMs;
  const totalMs = Math.max(1, maxEnd - originMs);

  return {
    originMs,
    totalMs,
    ticks: [
      '0ms',
      formatDurationMs(totalMs * 0.25),
      formatDurationMs(totalMs * 0.5),
      formatDurationMs(totalMs * 0.75),
      formatDurationMs(totalMs),
    ],
  };
}

export interface WaterfallBarGeometry {
  leftPct: number;
  widthPct: number;
  offsetMs: number | null;
  durationMs: number | null;
  labelInside: boolean;
  labelOnLeft: boolean;
}

/** 计算单个 Span 在时间瀑布轴上的起止百分比与标签停靠方向。 */
export function computeSpanBarGeometry(
  span: SpanSummary,
  scale: WaterfallScale,
): WaterfallBarGeometry {
  const start = parseIsoMs(span.started_at);
  const end = parseIsoMs(span.ended_at) ?? parseIsoMs(span.observed_at);
  const offsetMs = start !== null ? Math.max(0, start - scale.originMs) : null;
  const durationMs = start !== null && end !== null ? Math.max(0, end - start) : null;

  if (offsetMs === null) {
    return {
      leftPct: 0,
      widthPct: 2,
      offsetMs: null,
      durationMs: null,
      labelInside: false,
      labelOnLeft: false,
    };
  }

  const rawLeft = (offsetMs / scale.totalMs) * 100;
  const leftPct = Math.min(98, Math.max(0, rawLeft));
  const rawWidth = durationMs !== null ? (durationMs / scale.totalMs) * 100 : 2;
  const widthPct = Math.min(100 - leftPct, Math.max(1.5, rawWidth));
  const labelInside = widthPct >= 26;
  const labelOnLeft = !labelInside && leftPct + widthPct > 78;

  return {
    leftPct,
    widthPct,
    offsetMs,
    durationMs,
    labelInside,
    labelOnLeft,
  };
}

export interface SpanTreeRow {
  span: SpanSummary;
  depth: number;
  /** 每一级祖先是否还有后续兄弟节点，用于在左侧绘制垂直连线。 */
  ancestorHasMore: boolean[];
  isLastSibling: boolean;
  isRoot: boolean;
  isOrphan: boolean;
  hasChildren: boolean;
  expanded: boolean;
  loadingChildren: boolean;
  hasMoreChildren: boolean;
}

const ROOT_BUCKET = '__root__';

/**
 * 将已加载的 Span 节点组织为扁平树行列表，保留正交连接线掩码与孤儿分支标记。
 */
export function buildSpanTreeRows(options: {
  rootSpan: SpanSummary | null;
  spansById: ReadonlyMap<string, SpanSummary>;
  childrenOrderByParent: ReadonlyMap<string, string[]>;
  expandedIds: ReadonlySet<string>;
  loadingParents: ReadonlySet<string>;
  moreCursorByParent: ReadonlyMap<string, string | null>;
}): SpanTreeRow[] {
  const {
    rootSpan,
    spansById,
    childrenOrderByParent,
    expandedIds,
    loadingParents,
    moreCursorByParent,
  } = options;

  const rows: SpanTreeRow[] = [];
  const visited = new Set<string>();

  const getOrderedChildren = (parentKey: string): SpanSummary[] => {
    const orderedIds = childrenOrderByParent.get(parentKey);
    const seen = new Set<string>();
    const list: SpanSummary[] = [];
    if (orderedIds) {
      for (const id of orderedIds) {
        const span = spansById.get(id);
        if (span && !seen.has(id)) {
          seen.add(id);
          list.push(span);
        }
      }
    }
    // 兜底纳入经 SSE 新增但尚未排入父级顺序表的子节点
    for (const span of spansById.values()) {
      if (seen.has(span.span_id)) continue;
      if (rootSpan && span.span_id === rootSpan.span_id) continue;
      const matchesRootBucket = parentKey === ROOT_BUCKET && (
        !span.parent_span_id
        || (rootSpan && span.parent_span_id === rootSpan.span_id)
        || !spansById.has(span.parent_span_id)
      );
      const matchesExplicitParent = parentKey !== ROOT_BUCKET && span.parent_span_id === parentKey;
      if (matchesRootBucket || matchesExplicitParent) {
        seen.add(span.span_id);
        list.push(span);
      }
    }
    list.sort((a, b) => {
      const timeDiff = a.started_at.localeCompare(b.started_at);
      return timeDiff !== 0 ? timeDiff : a.span_id.localeCompare(b.span_id);
    });
    return list;
  };

  const pushSubtree = (
    span: SpanSummary,
    depth: number,
    ancestorHasMore: boolean[],
    isLastSibling: boolean,
    isRoot: boolean,
    isOrphan: boolean,
  ): void => {
    if (visited.has(span.span_id)) return;
    visited.add(span.span_id);

    const childBucket = isRoot ? ROOT_BUCKET : span.span_id;
    const directChildren = getOrderedChildren(childBucket);
    const hasChildren = span.child_count > 0 || directChildren.length > 0;
    const expanded = isRoot || expandedIds.has(span.span_id);

    rows.push({
      span,
      depth,
      ancestorHasMore,
      isLastSibling,
      isRoot,
      isOrphan,
      hasChildren,
      expanded,
      loadingChildren: loadingParents.has(span.span_id),
      hasMoreChildren: Boolean(moreCursorByParent.get(childBucket)),
    });

    if (!expanded || directChildren.length === 0) return;

    const nextMask = depth === 0 ? [] : [...ancestorHasMore, !isLastSibling];
    directChildren.forEach((child, index) => {
      const childIsLast = index === directChildren.length - 1;
      const childIsOrphan = Boolean(
        child.parent_span_id
        && child.parent_span_id !== span.span_id
        && !spansById.has(child.parent_span_id),
      );
      pushSubtree(child, depth + 1, nextMask, childIsLast, false, childIsOrphan);
    });
  };

  if (rootSpan) {
    pushSubtree(rootSpan, 0, [], true, true, false);
  } else {
    const topLevel = getOrderedChildren(ROOT_BUCKET);
    topLevel.forEach((span, index) => {
      const isOrphan = Boolean(span.parent_span_id && !spansById.has(span.parent_span_id));
      pushSubtree(span, 0, [], index === topLevel.length - 1, false, isOrphan);
    });
  }

  return rows;
}

const ABNORMAL_STATUSES = new Set<string>(['failed', 'denied', 'interrupted', 'canceled']);

/** 判断某状态是否为异常态（失败/拒绝/中断/取消）。 */
export function isAbnormalStatus(status: string | null | undefined): boolean {
  return Boolean(status && ABNORMAL_STATUSES.has(status));
}

/** 打开 Trace 时自动挑选默认聚焦步骤：优先首个异常步骤，其次根步骤。 */
export function pickDefaultFocusSpan(
  rootSpan: SpanSummary | null,
  loadedSpans: SpanSummary[],
): SpanSummary | null {
  const ordered = rootSpan
    ? [rootSpan, ...loadedSpans.filter(s => s.span_id !== rootSpan.span_id)]
    : loadedSpans;
  const abnormalChild = ordered.find(span => span.span_id !== rootSpan?.span_id && isAbnormalStatus(span.status));
  if (abnormalChild) return abnormalChild;
  const abnormalAny = ordered.find(span => isAbnormalStatus(span.status));
  if (abnormalAny) return abnormalAny;
  return rootSpan ?? loadedSpans[0] ?? null;
}

export interface SpanReceiptMetrics {
  receipt: string;
  accepted: number;
  rejected: number;
  unknown: number;
  notAttempted: number;
}

/** 提取 send 类步骤的回执状态与四类计数。 */
export function extractSpanReceipt(attrs: Record<string, unknown> | undefined): SpanReceiptMetrics | null {
  if (!attrs || typeof attrs.receipt !== 'string' || !attrs.receipt) return null;
  const readNum = (key: string): number => {
    const val = attrs[key];
    return typeof val === 'number' && Number.isFinite(val) ? val : 0;
  };
  return {
    receipt: attrs.receipt,
    accepted: readNum('accepted'),
    rejected: readNum('rejected'),
    unknown: readNum('unknown'),
    notAttempted: readNum('not_attempted'),
  };
}

export interface SpanExtraAttrs {
  phase: string | null;
  matchedEventId: string | null;
  ackCount: number | null;
}

/** 提取步骤结构化执行属性（阶段、匹配事件 ID、确认计数）。 */
export function extractSpanExtraAttrs(attrs: Record<string, unknown> | undefined): SpanExtraAttrs {
  if (!attrs) return { phase: null, matchedEventId: null, ackCount: null };
  return {
    phase: typeof attrs.phase === 'string' && attrs.phase ? attrs.phase : null,
    matchedEventId: typeof attrs.matched_event_id === 'string' && attrs.matched_event_id ? attrs.matched_event_id : null,
    ackCount: typeof attrs.ack_count === 'number' && Number.isFinite(attrs.ack_count) ? attrs.ack_count : null,
  };
}

/** 将前端 LogFilterState 转换为 /api/v2/logs/query 的请求参数；若来源全部取消勾选则返回 empty=true。 */
export function buildTraceQueryParams(
  filter: LogFilterState,
  packages: Package[],
  instances: AdapterInstance[],
  options: { cursor?: string; limit?: number; traceId?: string; spanId?: string } = {},
): { params: TraceLogQueryParams; empty: boolean; hasServerFilter: boolean } {
  // 1. 级别筛选：全选时省略 level 参数以减少 URL 体积；全不选短路为空。
  const enabledLevels = ALL_LEVEL_KEYS.filter(key => filter.levels[key]);
  if (enabledLevels.length === 0) {
    return { params: { view: 'trace' }, empty: true, hasServerFilter: true };
  }
  const allLevelsEnabled = enabledLevels.length === ALL_LEVEL_KEYS.length;

  // 2. 来源筛选：检查是否有任何显式关闭的来源项。
  const pluginIds = Array.from(new Set([...packages.map(pkg => pkg.ID), ...Object.keys(filter.sources.plugins)]));
  const accountIds = Array.from(new Set([...instances.map(inst => inst.instance_id), ...Object.keys(filter.sources.accounts)]));
  const otherKeys = Object.keys(filter.sources.other);

  const anySourceDisabled = !filter.sources.core
    || pluginIds.some(id => filter.sources.plugins[id] === false)
    || accountIds.some(id => filter.sources.accounts[id] === false)
    || otherKeys.some(key => filter.sources.other[key] === false);

  let sources: string[] | undefined;
  let instanceIds: string[] | undefined;
  if (anySourceDisabled) {
    sources = [];
    instanceIds = [];
    if (filter.sources.core) sources.push('core');
    for (const id of pluginIds) {
      if (filter.sources.plugins[id] ?? true) sources.push(id);
    }
    for (const key of otherKeys) {
      if (filter.sources.other[key] ?? true) sources.push(key);
    }
    for (const id of accountIds) {
      if (filter.sources.accounts[id] ?? true) instanceIds.push(id);
    }
    if (sources.length === 0 && instanceIds.length === 0) {
      return { params: { view: 'trace' }, empty: true, hasServerFilter: true };
    }
  }

  const trimmedQuery = filter.query.trim();
  const params: TraceLogQueryParams = {
    view: 'trace',
    limit: options.limit ?? 50,
  };
  if (filter.date !== 'today') params.date = filter.date;
  if (!allLevelsEnabled) params.levels = enabledLevels.map(key => LEVEL_KEY_TO_API[key]);
  if (sources && sources.length > 0) params.sources = sources;
  if (instanceIds && instanceIds.length > 0) params.instanceIds = instanceIds;
  if (trimmedQuery) params.q = trimmedQuery;
  if (options.traceId) params.traceId = options.traceId;
  if (options.spanId) params.spanId = options.spanId;
  if (filter.rootCategory) params.rootCategory = filter.rootCategory;
  if (filter.containsCategory) params.containsCategory = filter.containsCategory;
  if (options.cursor) params.cursor = options.cursor;

  const hasServerFilter = Boolean(
    filter.date !== 'today'
    || anySourceDisabled
    || trimmedQuery
    || options.traceId
    || options.spanId
    || filter.rootCategory
    || filter.containsCategory
    || !allLevelsEnabled,
  );

  return { params, empty: false, hasServerFilter };
}

/** 统计当前激活的非默认筛选维度数（供筛选按钮徽标使用）。 */
export function countActiveTraceFilters(
  filter: LogFilterState,
  packages: Package[],
  instances: AdapterInstance[],
  viewMode: LogsViewMode,
): number {
  let count = 0;
  const defaults = { critical: true, error: true, warning: true, info: true, debug: false };
  const levelsChanged = ALL_LEVEL_KEYS.some(key => filter.levels[key] !== defaults[key]);
  if (levelsChanged) count++;

  const sourceDisabled = !filter.sources.core
    || packages.some(pkg => filter.sources.plugins[pkg.ID] === false)
    || instances.some(inst => filter.sources.accounts[inst.instance_id] === false)
    || Object.values(filter.sources.other).some(v => v === false);
  if (sourceDisabled) count++;

  if (filter.date !== 'today') count++;
  if (viewMode === 'trace') {
    if (filter.rootCategory) count++;
    if (filter.containsCategory) count++;
    if (filter.showStandalone === false) count++;
  }
  return count;
}

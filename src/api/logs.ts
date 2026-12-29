// 日志级别、日志读取与诊断包。
import { AdminAPIError, request } from './client';

export type GlobalLogLevel = 'debug' | 'info' | 'warn' | 'error' | 'critical';

export interface LogMessageContent {
  readonly message_content: boolean;
}

export async function getLogMessageContent(): Promise<LogMessageContent> {
  return request<LogMessageContent>('/api/v1/logs/message-content');
}

export async function setLogMessageContent(messageContent: boolean): Promise<LogMessageContent> {
  return request<LogMessageContent>('/api/v1/logs/message-content', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message_content: messageContent }),
  });
}

export type SourceLogLevel = 'debug' | 'info' | 'warn' | 'error' | 'critical' | 'off' | 'inherit';

export type LogLevels = {
  global: string;
  sources: Record<string, SourceLogLevel>;
};

/** 获取全局及来源日志级别。 */
export async function getLogLevels(): Promise<LogLevels> {
  return request<LogLevels>('/api/v1/logs/levels');
}

/** 设置特定组件的日志级别。 */
export async function setPackageLogLevel(id: string, level: SourceLogLevel): Promise<LogLevels> {
  return request<LogLevels>('/api/v1/logs/levels', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sources: { [id]: level },
    }),
  });
}

// ----------------------------------------------------------------------------
// 日志与诊断包 API (ADMIN-API §8, §19, CONTRACTS §14)
// ----------------------------------------------------------------------------

export type LogRecord = {
  time: string;
  level: string;
  source: string;
  message: string;
  attrs: Record<string, unknown>;
  trace_id: string;
};

export type DiagnosticsOptions = {
  since: string;
  logs: boolean;
  settings: boolean;
  components: boolean;
  redact: boolean;
};

/** 获取今日最近已缓冲的日志记录（时间升序）。 */
export async function getRecentLogs(): Promise<LogRecord[]> {
  return request<LogRecord[]>('/api/v1/logs/recent');
}

/** 获取指定日期的历史日志记录（按日志文件续写顺序）。 */
export async function getLogHistory(date: string): Promise<LogRecord[]> {
  return request<LogRecord[]>(`/api/v1/logs/history?date=${encodeURIComponent(date)}`);
}

export async function getLogHistoryRange(from: string, to: string, level?: string): Promise<LogRecord[]> {
  const params = new URLSearchParams({ from, to });
  if (level) params.set('level', level);
  return request<LogRecord[]>(`/api/v1/logs/history?${params}`);
}

/** 解析 Content-Disposition 中的 attachment 文件名。 */
function parseContentDispositionFilename(header: string | null): string {
  if (!header) return 'alonabot-diagnostics.zip';
  const starMatch = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (starMatch && starMatch[1]) {
    try {
      return decodeURIComponent(starMatch[1].trim());
    } catch {
      return starMatch[1].trim();
    }
  }
  const match = /filename=(?:"([^"]+)"|([^;\s]+))/i.exec(header);
  if (match) {
    return (match[1] || match[2] || '').trim();
  }
  return 'alonabot-diagnostics.zip';
}

/** 解析并派发单条 SSE 事件块。 */
function parseAndDispatchSSEEvent(
  rawEvent: string,
  handlers: {
    onLog: (record: LogRecord) => void;
    onOverflow: (lastTime: string) => void;
    onError: (error: Error) => void;
  },
): boolean {
  const lines = rawEvent.split(/\r?\n/);
  let eventType = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) {
      continue;
    }
    if (line.startsWith('event:')) {
      eventType = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    } else if (line === 'data') {
      dataLines.push('');
    }
  }

  if (dataLines.length === 0) return false;
  const dataStr = dataLines.join('\n');

  if (eventType === 'log') {
    const record = JSON.parse(dataStr) as LogRecord | null;
    if (!record || !['time', 'level', 'source', 'message', 'trace_id'].every(
      key => typeof record[key as keyof LogRecord] === 'string',
    ) || !record.attrs || typeof record.attrs !== 'object' || Array.isArray(record.attrs)) {
      throw new Error(`Invalid log event: ${dataStr}`);
    }
    handlers.onLog(record);
  } else if (eventType === 'overflow') {
    const lastTime: unknown = JSON.parse(dataStr);
    if (typeof lastTime !== 'string') {
      throw new Error(`Invalid overflow event: ${dataStr}`);
    }
    handlers.onOverflow(lastTime);
    return true;
  }
  return false;
}

/** 订阅实时日志流（text/event-stream），返回取消订阅函数。 */
export function subscribeLogs(handlers: {
  onLog: (record: LogRecord) => void;
  onOverflow: (lastTime: string) => void;
  onError: (error: Error) => void;
}): () => void {
  const abortController = new AbortController();
  let cancelled = false;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

  const startStream = async () => {
    try {
      const response = await request<Response>('/api/v1/logs/stream', {
        headers: { Accept: 'text/event-stream' },
        signal: abortController.signal,
      }, async response => response);
      if (cancelled) return;

      if (!response.body) {
        if (!cancelled) {
          handlers.onError(new Error('ReadableStream not supported'));
        }
        return;
      }

      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!cancelled) {
        const { value, done } = await reader.read();
        if (cancelled) return;
        if (done) throw new Error('Log stream ended');
        buffer += decoder.decode(value, { stream: true });

        let boundaryMatch = buffer.match(/\r?\n\r?\n/);
        while (boundaryMatch && boundaryMatch.index !== undefined) {
          const boundaryIndex = boundaryMatch.index;
          const delimiterLength = boundaryMatch[0].length;
          const rawEvent = buffer.slice(0, boundaryIndex);
          buffer = buffer.slice(boundaryIndex + delimiterLength);
          if (cancelled) return;
          if (parseAndDispatchSSEEvent(rawEvent, handlers)) {
            await reader.cancel();
            return;
          }
          boundaryMatch = buffer.match(/\r?\n\r?\n/);
        }
      }
    } catch (err: unknown) {
      if (cancelled) return;
      handlers.onError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      abortController.abort();
      reader?.releaseLock();
    }
  };

  void startStream();

  return () => {
    cancelled = true;
    abortController.abort();
  };
}

/** 导出诊断包，返回 zip 文件 Blob 与 Content-Disposition 附件名。 */
export async function downloadDiagnostics(
  input: DiagnosticsOptions,
): Promise<{ blob: Blob; filename: string }> {
  return request('/api/v1/diagnostics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }, async response => {
    const filename = parseContentDispositionFilename(response.headers.get('content-disposition'));
    return { blob: await response.blob(), filename };
  });
}

export async function setGlobalLogLevel(level: GlobalLogLevel): Promise<LogLevels> {
  return request<LogLevels>('/api/v1/logs/levels', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ global: level }),
  });
}

// ----------------------------------------------------------------------------
// 调用追踪双视图与实时续传 API (docs/agent/reference/management/logs.md)
// ----------------------------------------------------------------------------

export type SpanCategory =
  | 'command'
  | 'event'
  | 'continuation'
  | 'wait'
  | 'service'
  | 'hook'
  | 'tool'
  | 'send';

export type SpanStatus =
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'denied'
  | 'canceled'
  | 'interrupted';

export type CaptureIndexState = 'ready' | 'catching_up';
export type CaptureWriteState = 'active' | 'stopped';

export interface CaptureStatus {
  index: CaptureIndexState;
  write: CaptureWriteState;
  has_gaps: boolean;
}

export interface CaptureGap {
  reason: string;
  from: string;
  to: string;
  count: number | null;
  scope: 'trace' | 'global' | string;
  trace_id?: string | null;
}

export interface TraceLogRecord {
  record_id: string;
  seq: string;
  time: string;
  level: string;
  source: string;
  message: string;
  attrs: Record<string, unknown>;
  trace_id: string | null;
  span_id: string | null;
}

export interface TraceLogsByLevel {
  debug: number;
  info: number;
  warn: number;
  error: number;
  critical: number;
}

export interface TraceSummary {
  trace_id: string;
  root_span_id: string | null;
  root_category: SpanCategory | string | null;
  title: string;
  source: string;
  started_at: string;
  ended_at: string | null;
  status: SpanStatus | string | null;
  categories: Array<SpanCategory | string>;
  span_count: number;
  log_count: number;
  logs_by_level: TraceLogsByLevel;
  partial_expired: boolean;
  incomplete: boolean;
  /** 空跑的定时检查：没有失败，没写日志，也没有调用任何步骤。 */
  idle: boolean;
  seq: string;
}

export interface SpanSummary {
  span_id: string;
  trace_id: string | null;
  parent_span_id: string | null;
  category: SpanCategory | string;
  operation: string;
  name: string;
  source: string;
  target: string | null;
  started_at: string;
  observed_at: string;
  ended_at: string | null;
  status: SpanStatus | string;
  reason: string | null;
  error_code: string | null;
  partial: boolean;
  attributes: Record<string, unknown>;
  child_count: number;
  seq: string;
}

export interface TraceCoverage {
  spans: 'observed' | 'logs_only' | string;
}

export interface TraceSnapshotMeta {
  snapshot_seq: string;
  resume_cursor: string;
  capture: CaptureStatus;
}

export interface TracePageMeta extends TraceSnapshotMeta {
  prev_cursor: string | null;
  next_cursor: string | null;
}

export interface TraceQueryCounts {
  logs: number;
  traces: number;
  logs_by_level: TraceLogsByLevel;
}

export interface TraceQueryResponse extends TracePageMeta {
  view: 'trace';
  rows: { trace: TraceSummary }[];
  counts?: TraceQueryCounts;
}

export interface TraceDetailResponse extends TraceSnapshotMeta {
  trace: TraceSummary;
  root_span: SpanSummary | null;
  event_id: string | null;
  event_type: string | null;
  observed_at: string;
  reason: string | null;
  coverage: TraceCoverage;
  gaps: CaptureGap[];
  content_state: string;
}

export interface TraceSpansPageResponse extends TracePageMeta {
  spans: SpanSummary[];
  content_state: string;
}

export interface TraceSpanLocateResponse extends TraceSnapshotMeta {
  path: SpanSummary[];
  missing_parent_span_id: string | null;
  content_state: string;
}

export interface TraceLogsPageResponse extends TracePageMeta {
  logs: TraceLogRecord[];
}

export interface TraceLogQueryParams {
  view?: 'trace';
  from?: string;
  to?: string;
  date?: string;
  sources?: string[];
  instanceIds?: string[];
  levels?: GlobalLogLevel[];
  q?: string;
  traceId?: string;
  spanId?: string;
  rootCategory?: string[];
  containsCategory?: string;
  hideIdleJobs?: boolean;
  limit?: number;
  cursor?: string;
}

/** 构造 /api/v1/logs/query 查询串，保留重复筛选维度并确保互斥字段干净。 */
export function buildTraceLogQueryString(params: TraceLogQueryParams): string {
  const search = new URLSearchParams();
  if (params.view) search.set('view', params.view);
  if (params.date) {
    search.set('date', params.date);
  } else {
    if (params.from) search.set('from', params.from);
    if (params.to) search.set('to', params.to);
  }
  if (params.sources) {
    for (const source of params.sources) {
      if (source) search.append('source', source);
    }
  }
  if (params.instanceIds) {
    for (const instanceId of params.instanceIds) {
      if (instanceId) search.append('instance_id', instanceId);
    }
  }
  if (params.levels) {
    for (const level of params.levels) {
      search.append('level', level);
    }
  }
  if (params.q && params.q.trim()) search.set('q', params.q.trim());
  if (params.traceId) search.set('trace_id', params.traceId);
  if (params.spanId) search.set('span_id', params.spanId);
  for (const category of params.rootCategory ?? []) search.append('root_category', category);
  if (params.containsCategory) search.set('contains_category', params.containsCategory);
  if (params.hideIdleJobs) search.set('hide_idle_jobs', 'true');
  if (typeof params.limit === 'number' && params.limit > 0) {
    search.set('limit', String(params.limit));
  }
  if (params.cursor) search.set('cursor', params.cursor);
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

/** 查询调用列表及首屏统计计数。 */
export async function queryTraceLogs(
  params: TraceLogQueryParams = {},
  signal?: AbortSignal,
): Promise<TraceQueryResponse> {
  return request<TraceQueryResponse>(
    `/api/v1/logs/query${buildTraceLogQueryString(params)}`,
    { signal },
  );
}

/** 获取单条 Trace 完整摘要、根步骤、覆盖度及缺口。 */
export async function getTraceDetail(
  traceId: string,
  signal?: AbortSignal,
): Promise<TraceDetailResponse> {
  return request<TraceDetailResponse>(
    `/api/v1/traces/${encodeURIComponent(traceId)}`,
    { signal },
  );
}

/** 分页获取 Trace 第一层或某步骤的直接子步骤。 */
export async function getTraceSpans(
  traceId: string,
  params: { parentSpanId?: string; limit?: number; cursor?: string } = {},
  signal?: AbortSignal,
): Promise<TraceSpansPageResponse> {
  const search = new URLSearchParams();
  if (params.parentSpanId) search.set('parent_span_id', params.parentSpanId);
  if (typeof params.limit === 'number' && params.limit > 0) search.set('limit', String(params.limit));
  if (params.cursor) search.set('cursor', params.cursor);
  const qs = search.toString();
  return request<TraceSpansPageResponse>(
    `/api/v1/traces/${encodeURIComponent(traceId)}/spans${qs ? `?${qs}` : ''}`,
    { signal },
  );
}

/** 按步骤 ID 定位其在 Trace 中的祖先路径。 */
export async function locateTraceSpan(
  traceId: string,
  spanId: string,
  signal?: AbortSignal,
): Promise<TraceSpanLocateResponse> {
  const search = new URLSearchParams({ span_id: spanId });
  return request<TraceSpanLocateResponse>(
    `/api/v1/traces/${encodeURIComponent(traceId)}/spans?${search.toString()}`,
    { signal },
  );
}

/** 获取整条 Trace 或指定步骤（直接/子树）的关联日志。 */
export async function getTraceLogs(
  traceId: string,
  params: { spanId?: string; scope?: 'direct' | 'subtree'; limit?: number; cursor?: string } = {},
  signal?: AbortSignal,
): Promise<TraceLogsPageResponse> {
  const search = new URLSearchParams();
  if (params.spanId) {
    search.set('span_id', params.spanId);
    if (params.scope) search.set('scope', params.scope);
  }
  if (typeof params.limit === 'number' && params.limit > 0) search.set('limit', String(params.limit));
  if (params.cursor) search.set('cursor', params.cursor);
  const qs = search.toString();
  return request<TraceLogsPageResponse>(
    `/api/v1/traces/${encodeURIComponent(traceId)}/logs${qs ? `?${qs}` : ''}`,
    { signal },
  );
}

export interface TraceStreamStatusPayload {
  seq?: string;
  capture: CaptureStatus;
  gap?: CaptureGap;
  reason?: string;
}

export interface TraceStreamHandlers {
  cursor?: string;
  onReady?: (payload: TraceStreamStatusPayload, cursor?: string) => void;
  onTrace?: (trace: TraceSummary, cursor?: string) => void;
  onCapture?: (payload: TraceStreamStatusPayload, cursor?: string) => void;
  onReset?: (reason: string) => void;
  onError: (error: Error) => void;
}

/** 解析单条 format=trace SSE 事件块；若收到 reset 返回 true 以关闭当前流。 */
export function parseAndDispatchTraceSSEEvent(
  rawEvent: string,
  handlers: TraceStreamHandlers,
): boolean {
  const lines = rawEvent.split(/\r?\n/);
  let eventType = 'message';
  let eventId: string | undefined;
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) {
      eventType = line.slice(6).trim();
    } else if (line.startsWith('id:')) {
      const value = line.slice(3).trim();
      if (value) eventId = value;
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    } else if (line === 'data') {
      dataLines.push('');
    }
  }

  if (dataLines.length === 0) return false;
  const dataStr = dataLines.join('\n');
  const parsed: unknown = JSON.parse(dataStr);

  switch (eventType) {
    case 'ready':
      handlers.onReady?.(parsed as TraceStreamStatusPayload, eventId);
      return false;
    case 'trace':
      handlers.onTrace?.(parsed as TraceSummary, eventId);
      return false;
    case 'capture':
      handlers.onCapture?.(parsed as TraceStreamStatusPayload, eventId);
      return false;
    case 'reset': {
      const reason = parsed && typeof parsed === 'object' && 'reason' in parsed
        && typeof (parsed as { reason?: unknown }).reason === 'string'
        ? (parsed as { reason: string }).reason
        : 'cursor_expired';
      handlers.onReset?.(reason);
      return true;
    }
    default:
      return false;
  }
}

/** 订阅追踪实时流（GET /api/v1/logs/stream?format=trace），返回取消函数。 */
export function subscribeTraceStream(handlers: TraceStreamHandlers): () => void {
  const abortController = new AbortController();
  let cancelled = false;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

  const startStream = async () => {
    try {
      const search = new URLSearchParams({ format: 'trace' });
      if (handlers.cursor) search.set('cursor', handlers.cursor);
      const response = await request<Response>(`/api/v1/logs/stream?${search.toString()}`, {
        headers: { Accept: 'text/event-stream' },
        signal: abortController.signal,
      }, async res => res);
      if (cancelled) return;

      if (!response.body) {
        handlers.onError(new Error('ReadableStream not supported'));
        return;
      }

      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!cancelled) {
        const { value, done } = await reader.read();
        if (cancelled) return;
        if (done) throw new Error('Trace log stream ended');
        buffer += decoder.decode(value, { stream: true });

        let boundaryMatch = buffer.match(/\r?\n\r?\n/);
        while (boundaryMatch && boundaryMatch.index !== undefined) {
          const boundaryIndex = boundaryMatch.index;
          const delimiterLength = boundaryMatch[0].length;
          const rawEvent = buffer.slice(0, boundaryIndex);
          buffer = buffer.slice(boundaryIndex + delimiterLength);
          if (cancelled) return;
          if (parseAndDispatchTraceSSEEvent(rawEvent, handlers)) {
            await reader.cancel();
            return;
          }
          boundaryMatch = buffer.match(/\r?\n\r?\n/);
        }
      }
    } catch (err: unknown) {
      if (cancelled) return;
      handlers.onError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      abortController.abort();
      reader?.releaseLock();
    }
  };

  void startStream();

  return () => {
    cancelled = true;
    abortController.abort();
  };
}

export interface ExecutionSettings {
  capture_context: boolean;
  capture_response: boolean;
  capture_tools: boolean;
  execution_max_age_days: number;
  body_max_age_days: number;
  preview_max_age_days: number;
}

export type ExecutionSettingsPatch = Partial<ExecutionSettings>;

const executionSettingsPath = '/api/v1/logs/execution-settings';

export function getExecutionSettings(): Promise<ExecutionSettings> {
  return request<ExecutionSettings>(executionSettingsPath);
}

export function updateExecutionSettings(patch: ExecutionSettingsPatch): Promise<ExecutionSettings> {
  return request<ExecutionSettings>(executionSettingsPath, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export interface ExecutionAttempt {
  target_provider: string;
  target_model: string;
  provider: string;
  model: string;
  key_id?: string;
  cooldown_ms?: number | null;
  first_delta_ms?: number | null;
  http_status?: number;
  rate_limited: boolean;
  fallback_reason?: string;
  input_tokens?: number | null;
  output_tokens?: number | null;
  reasoning_tokens?: number | null;
  cache_read_tokens?: number | null;
  cache_write_tokens?: number | null;
}

export interface ExecutionBody {
  context?: string;
  request?: string;
  response?: string;
  reasoning?: string;
  candidate?: string;
  confirmed?: string;
  arguments?: string;
  result?: string;
  delivery?: string;
  error?: string;
}

export interface ExecutionReport {
  id: string;
  run_id: string;
  turn_id?: string;
  stage: string;
  name?: string;
  status: string;
  error_code?: string;
  started_at_ms: number;
  duration_ms: number;
  attempt?: ExecutionAttempt;
  body?: ExecutionBody;
  preview?: string;
}

export async function getTraceExecutions(traceId: string, signal?: AbortSignal): Promise<ExecutionReport[]> {
  try {
    const reports = await request<ExecutionReport[] | null>(
      `/api/v1/traces/${encodeURIComponent(traceId)}/executions`, { signal },
    );
    return reports ?? [];
  } catch (error) {
    if (error instanceof AdminAPIError && error.status === 404) return [];
    throw error;
  }
}

export interface UsageTokenTotals {
  input: number;
  output: number;
  reasoning: number;
  cache_read: number;
  cache_write: number;
  input_reported: number;
  output_reported: number;
  reasoning_reported: number;
  cache_read_reported: number;
  cache_write_reported: number;
}

export interface UsageBucketMetrics {
  requests: number;
  succeeded: number;
  fallbacks: number;
  rate_limited: number;
  cooldowns: number;
  first_delta_samples: number;
  duration_samples: number;
  first_delta_ms: number | null;
  duration_ms: number | null;
  tokens: UsageTokenTotals;
}

export interface UsageTrendPoint extends UsageBucketMetrics {
  from: number;
  to: number;
}

export interface UsageModelItem extends UsageBucketMetrics {
  provider: string;
  model: string;
}

export interface UsageUserItem extends UsageBucketMetrics {
  instance_id: string;
  user_id: string;
}

export interface UsageChatItem extends UsageBucketMetrics {
  instance_id: string;
  chat_id: string;
}

export interface UsagePluginItem extends UsageBucketMetrics {
  plugin_id: string;
}

export interface UsageKeyItem extends UsageBucketMetrics {
  provider: string;
  key_id: string;
}

export interface UsageStatisticsResponse {
  totals: UsageBucketMetrics;
  trend: UsageTrendPoint[];
  models: UsageModelItem[];
  users: UsageUserItem[];
  chats: UsageChatItem[];
  plugins: UsagePluginItem[];
  keys: UsageKeyItem[];
}

export interface UsageQueryParams {
  from: number;
  to: number;
  bucket: 'hour' | 'day' | 'month';
  timezone?: string;
  instance?: string;
  user?: string;
  chat?: string;
  plugin?: string;
  provider?: string;
  model?: string;
}

interface RawUsageStatisticsResponse {
  totals: UsageBucketMetrics;
  trend?: UsageTrendPoint[];
  groups?: {
    model?: UsageModelItem[];
    user?: UsageUserItem[];
    chat?: UsageChatItem[];
    plugin?: UsagePluginItem[];
    key?: UsageKeyItem[];
  };
}

export async function getUsageStatistics(params: UsageQueryParams, signal?: AbortSignal): Promise<UsageStatisticsResponse> {
  const query = new URLSearchParams();
  for (const [field, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(field, String(value));
  }
  if (!query.has('timezone')) query.set('timezone', Intl.DateTimeFormat().resolvedOptions().timeZone);
  query.set('trend', 'true');
  query.set('group_by', 'model,user,chat,plugin,key');
  const result = await request<RawUsageStatisticsResponse>(`/api/v1/usage?${query}`, { signal });
  return {
    totals: result.totals,
    trend: result.trend ?? [],
    models: result.groups?.model ?? [],
    users: result.groups?.user ?? [],
    chats: result.groups?.chat ?? [],
    plugins: result.groups?.plugin ?? [],
    keys: result.groups?.key ?? [],
  };
}

interface ExecutionSource {
  readonly trace_id: string;
  readonly started_at_ms: number;
  readonly plugin_id: string;
  readonly profile_id: string;
  readonly instance_id: string;
  readonly chat_id: string;
  readonly user_id: string;
}

export interface LiveTask extends ExecutionSource {
  readonly run_id: string;
  readonly turn_id: string;
  readonly status: 'running' | 'queued';
  readonly stage: string;
  readonly target_provider: string;
  readonly target_model: string;
  readonly model: string;
  readonly updated_at_ms: number;
  readonly queue_position: number;
  readonly summary: string;
}

export interface PendingConfirmation extends ExecutionSource {
  readonly id: string;
  readonly tool_name: string;
  readonly detail: string;
}

export interface LiveTasksResponse {
  readonly agent_online: boolean;
  readonly tasks: readonly LiveTask[];
  readonly confirmations: readonly PendingConfirmation[];
}

interface ExecutionResult {
  readonly operator: string;
  readonly handled_at_ms: number;
  readonly status: string;
}

export interface CancelTaskResponse extends ExecutionResult {
  readonly run_id: string;
  readonly detail: string;
}

export interface ConfirmationDecisionResponse extends ExecutionResult {
  readonly id: string;
  readonly decision: 'allow' | 'deny';
}

export async function getLiveTasks(signal?: AbortSignal): Promise<LiveTasksResponse> {
  const result = await request<LiveTasksResponse>('/api/v1/execution/tasks', { signal });
  return { ...result, tasks: result.tasks ?? [], confirmations: result.confirmations ?? [] };
}

export function cancelLiveTask(runId: string): Promise<CancelTaskResponse> {
  return request(`/api/v1/execution/tasks/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
}

export function decideConfirmation(id: string, decision: ConfirmationDecisionResponse['decision']): Promise<ConfirmationDecisionResponse> {
  return request(`/api/v1/execution/confirmations/${encodeURIComponent(id)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision }),
  });
}

export function isConfirmationGone(error: unknown): boolean {
  return error instanceof AdminAPIError && error.status === 409 && error.code === 'CONFIRMATION_GONE';
}

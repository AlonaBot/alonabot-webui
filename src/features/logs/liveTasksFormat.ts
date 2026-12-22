import type {
  TraceSummary, LiveTask, LiveTasksResponse, PendingConfirmation,
} from '../../api/logs';
import type { useUI } from '../../i18n/UI';
import { formatDurationMs, normalizeTraceId } from './traceFormat';

export function liveStage(stage: string, ui: ReturnType<typeof useUI>): string {
  switch (stage) {
    case 'collecting': return ui.liveCollecting;
    case 'queued': return ui.liveQueued;
    case 'waiting_model': return ui.liveWaitingModel;
    case 'executing_tool': return ui.liveExecutingTool;
    case 'waiting_confirmation': return ui.liveWaitingConfirmation;
    case 'streaming': return ui.liveStreaming;
    case 'finishing': return ui.liveFinishing;
    default: return ui.executionUnknown;
  }
}

export function liveResult(status: string, ui: ReturnType<typeof useUI>): string {
  switch (status) {
    case 'allowed': return ui.liveAllowed;
    case 'denied': return ui.liveDenied;
    case 'canceled': return ui.liveCanceled;
    default: return ui.executionUncertain;
  }
}

export function liveDuration(start: number, now: number): string {
  return formatDurationMs(start > 0 && start <= now && Number.isFinite(new Date(start).getTime()) ? now - start : null);
}

/** LiveCall 汇集同一条调用记录下未结束的任务与待确认请求。 */
export interface LiveCall {
  readonly tasks: LiveTask[];
  readonly confirmations: PendingConfirmation[];
}

export interface CallRow {
  id: string;
  trace?: TraceSummary;
  live?: LiveCall;
}

/** callRows 优先展示实时任务。缺少追踪编号时各自保留操作身份。 */
export function callRows(data: LiveTasksResponse | undefined, traces: TraceSummary[]): CallRow[] {
  const rows = new Map<string, CallRow>();
  function pending(id: string): LiveCall {
    const live = rows.get(id)?.live ?? { tasks: [], confirmations: [] };
    rows.set(id, { id, live });
    return live;
  }
  for (const task of data?.tasks ?? []) pending(normalizeTraceId(task.trace_id) ?? 'task:' + task.run_id).tasks.push(task);
  for (const request of data?.confirmations ?? []) pending(normalizeTraceId(request.trace_id) ?? 'confirmation:' + request.id).confirmations.push(request);
  for (const trace of traces) {
    const id = trace.trace_id.toLowerCase();
    rows.set(id, { ...rows.get(id), id, trace });
  }
  return [...rows.values()];
}

/** liveCallPhase 返回一条调用最需要处理的阶段：待确认优先，其次运行，最后排队。 */
export function liveCallPhase({ tasks, confirmations }: LiveCall): 'waiting_confirmation' | 'running' | 'queued' {
  if (confirmations.length > 0 || tasks.some(task => task.stage === 'waiting_confirmation')) return 'waiting_confirmation';
  return tasks.some(task => task.status === 'running') ? 'running' : 'queued';
}

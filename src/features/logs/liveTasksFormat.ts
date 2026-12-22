import type {
  CancelTaskResponse, ConfirmationDecisionResponse, LiveTask, LiveTasksResponse, PendingConfirmation,
} from '../../api/logs';
import type { useUI } from '../../i18n/UI';
import { formatDurationMs, normalizeTraceId } from './traceFormat';

export interface LiveOperation {
  readonly target: string;
  readonly result: CancelTaskResponse | ConfirmationDecisionResponse;
}

export function liveStage(stage: string, ui: ReturnType<typeof useUI>): string {
  switch (stage) {
    case 'collecting': return ui.liveCollecting;
    case 'queued': return ui.liveQueued;
    case 'waiting_model': return ui.liveWaitingModel;
    case 'executing_tool': return ui.liveExecutingTool;
    case 'waiting_confirmation': return ui.liveWaitingConfirmation;
    case 'streaming': return ui.liveStreaming;
    case 'finishing': return ui.liveFinishing;
    default: return stage;
  }
}

export function liveResult(status: string, ui: ReturnType<typeof useUI>): string {
  switch (status) {
    case 'allowed': return ui.liveAllowed;
    case 'denied': return ui.liveDenied;
    case 'canceled': return ui.liveCanceled;
    default: return status;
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

/** liveCalls 按 trace_id 归组，没有有效 trace_id 的条目只在「进行中」面板显示。 */
export function liveCalls(data: LiveTasksResponse | undefined): ReadonlyMap<string, LiveCall> {
  const calls = new Map<string, LiveCall>();
  const callFor = (id: string): LiveCall | undefined => {
    const traceId = normalizeTraceId(id);
    if (!traceId) return undefined;
    const call = calls.get(traceId) ?? { tasks: [], confirmations: [] };
    calls.set(traceId, call);
    return call;
  };
  for (const task of data?.tasks ?? []) callFor(task.trace_id)?.tasks.push(task);
  for (const request of data?.confirmations ?? []) callFor(request.trace_id)?.confirmations.push(request);
  return calls;
}

/** liveCallPhase 返回一条调用最需要处理的阶段：待确认优先，其次运行，最后排队。 */
export function liveCallPhase({ tasks, confirmations }: LiveCall): 'confirming' | 'running' | 'queued' {
  if (confirmations.length > 0 || tasks.some(task => task.stage === 'waiting_confirmation')) return 'confirming';
  return tasks.some(task => task.status === 'running') ? 'running' : 'queued';
}

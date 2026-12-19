import type { CancelTaskResponse, ConfirmationDecisionResponse } from '../../api/logs';
import type { useUI } from '../../i18n/UI';
import { formatDurationMs } from './traceFormat';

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

export function liveDuration(start: number, now: number): string {
  return formatDurationMs(start > 0 && start <= now && Number.isFinite(new Date(start).getTime()) ? now - start : null);
}

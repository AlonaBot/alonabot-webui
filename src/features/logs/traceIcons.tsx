import type { JSX } from 'react';
import {
  AlertTriangle,
  Anchor,
  Ban,
  Bot,
  CheckCircle2,
  Clock,
  CornerDownRight,
  Cpu,
  History,
  Loader2,
  MessageSquare,
  Send,
  ShieldBan,
  Terminal,
  Unplug,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { useUI } from '../../i18n/UI';

type UIMessages = ReturnType<typeof useUI>;

/** 返回步骤类别对应的本地化短名称。 */
export function getCategoryLabel(category: string | null | undefined, ui: UIMessages): string {
  switch (category) {
    case 'agent':
      return ui.logsCatAgent;
    case 'event':
      return ui.logsCatEvent;
    case 'command':
      return ui.logsCatCommand;
    case 'hook':
      return ui.logsCatHook;
    case 'service':
      return ui.logsCatService;
    case 'tool':
      return ui.logsCatTool;
    case 'send':
      return ui.logsCatSend;
    case 'wait':
      return ui.logsCatWait;
    case 'continuation':
      return ui.logsCatContinuation;
    default:
      return category || ui.logsDetails;
  }
}

/** 返回步骤类别对应的 CSS 语义类名。 */
export function getCategoryClass(category: string | null | undefined, isError = false): string {
  if (isError && category === 'tool') return 'alona-trace-cat-tool-err';
  switch (category) {
    case 'agent':
      return 'alona-trace-cat-agent';
    case 'event':
      return 'alona-trace-cat-event';
    case 'command':
      return 'alona-trace-cat-command';
    case 'hook':
      return 'alona-trace-cat-hook';
    case 'service':
      return 'alona-trace-cat-service';
    case 'tool':
      return 'alona-trace-cat-tool';
    case 'send':
      return 'alona-trace-cat-send';
    case 'wait':
      return 'alona-trace-cat-wait';
    case 'continuation':
      return 'alona-trace-cat-continuation';
    default:
      return 'alona-trace-cat-default';
  }
}

/** 渲染 8 类步骤与历史分组的线性图标。 */
export function CategoryIcon(props: { category: string | null | undefined; size?: number }): JSX.Element {
  const { category, size = 12 } = props;
  switch (category) {
    case 'agent':
      return <Bot size={size} aria-hidden="true" />;
    case 'event':
      return <MessageSquare size={size} aria-hidden="true" />;
    case 'command':
      return <Terminal size={size} aria-hidden="true" />;
    case 'hook':
      return <Anchor size={size} aria-hidden="true" />;
    case 'service':
      return <Cpu size={size} aria-hidden="true" />;
    case 'tool':
      return <Wrench size={size} aria-hidden="true" />;
    case 'send':
      return <Send size={size} aria-hidden="true" />;
    case 'wait':
      return <Clock size={size} aria-hidden="true" />;
    case 'continuation':
      return <CornerDownRight size={size} aria-hidden="true" />;
    default:
      return <History size={size} aria-hidden="true" />;
  }
}

/** 返回调用状态对应的语义图标。 */
export function TraceStatusIcon(props: {
  status: string | null | undefined;
  hasErrors?: boolean;
  hasWarnings?: boolean;
  size?: number;
}): JSX.Element {
  const { status, hasErrors, hasWarnings, size = 15 } = props;
  if (status === 'running') {
    return <Loader2 size={size} className="alona-trace-status-icon alona-is-running animate-spin" aria-hidden="true" />;
  }
  if (status === 'failed') {
    return <XCircle size={size} className="alona-trace-status-icon alona-is-failed" aria-hidden="true" />;
  }
  if (status === 'denied') {
    return <ShieldBan size={size} className="alona-trace-status-icon alona-is-denied" aria-hidden="true" />;
  }
  if (status === 'canceled') {
    return <Ban size={size} className="alona-trace-status-icon alona-is-canceled" aria-hidden="true" />;
  }
  if (status === 'interrupted') {
    return <Unplug size={size} className="alona-trace-status-icon alona-is-interrupted" aria-hidden="true" />;
  }
  if (hasErrors || hasWarnings) {
    return <AlertTriangle size={size} className="alona-trace-status-icon alona-is-warning" aria-hidden="true" />;
  }
  if (status === 'succeeded') {
    return <CheckCircle2 size={size} className="alona-trace-status-icon alona-is-succeeded" aria-hidden="true" />;
  }
  return <History size={size} className="alona-trace-status-icon alona-is-muted" aria-hidden="true" />;
}

/** 返回状态的本地化标签。 */
export function getStatusLabel(
  status: string | null | undefined,
  reason: string | null | undefined,
  hasErrors: boolean,
  ui: UIMessages,
): string {
  if (status === 'failed' && reason === 'timeout') return ui.logsStatusTimeout;
  switch (status) {
    case 'running':
      return ui.logsStatusRunning;
    case 'succeeded':
      return hasErrors ? ui.logsStatusSucceededWithError : ui.logsStatusSucceeded;
    case 'failed':
      return ui.logsStatusFailed;
    case 'denied':
      return ui.logsStatusDenied;
    case 'canceled':
      return ui.logsStatusCanceled;
    case 'interrupted':
      return ui.logsStatusInterrupted;
    default:
      return ui.logsTraceCoverageLogsOnly;
  }
}

/** 返回瀑布条对应的语义色类名。 */
export function getWaterfallBarClass(category: string, status: string): string {
  if (status === 'failed') return 'alona-trace-bar-failed';
  if (status === 'denied' || status === 'interrupted') return 'alona-trace-bar-warning';
  if (status === 'canceled') return 'alona-trace-bar-canceled';
  switch (category) {
    case 'event':
      return 'alona-trace-bar-event';
    case 'command':
      return 'alona-trace-bar-command';
    case 'hook':
      return 'alona-trace-bar-hook';
    case 'service':
      return 'alona-trace-bar-service';
    case 'tool':
      return 'alona-trace-bar-tool';
    case 'send':
      return 'alona-trace-bar-send';
    case 'wait':
      return 'alona-trace-bar-wait';
    case 'continuation':
      return 'alona-trace-bar-continuation';
    default:
      return 'alona-trace-bar-default';
  }
}

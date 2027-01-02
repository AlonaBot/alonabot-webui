import type { JSX } from 'react';
import {
  Anchor,
  Bot,
  Clock,
  CornerDownRight,
  Cpu,
  History,
  MessageSquare,
  Send,
  ShieldCheck,
  Terminal,
  Wrench,
} from 'lucide-react';
import type { SpanSummary } from '@/api/logs';
import type { Package } from '@/api/packages';
import type { useUI } from '@i18n/UI';
import { formatFriendlySource } from './traceFormat';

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

/** 渲染调用与执行阶段图标。 */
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
    case 'model':
    case 'service':
      return <Cpu size={size} aria-hidden="true" />;
    case 'tool':
      return <Wrench size={size} aria-hidden="true" />;
    case 'delivery':
    case 'send':
      return <Send size={size} aria-hidden="true" />;
    case 'context':
      return <MessageSquare size={size} aria-hidden="true" />;
    case 'confirmation':
      return <ShieldCheck size={size} aria-hidden="true" />;
    case 'queue':
    case 'wait':
      return <Clock size={size} aria-hidden="true" />;
    case 'continuation':
      return <CornerDownRight size={size} aria-hidden="true" />;
    default:
      return <History size={size} aria-hidden="true" />;
  }
}

export function callTitle(category: string | undefined, title: string | undefined, ui: UIMessages): string {
  if (category === 'agent') return ui.agentConversation;
  if (!title) return getCategoryLabel(category, ui);
  if (category === 'command') return '/' + title.replace(/^(?:cmd\.)?\/?/, '');
  return title === 'message.created' ? ui.receivedMessage : title;
}

const LIVE_STATUSES = new Set([
  'running',
  'queued',
  'collecting',
  'waiting_model',
  'executing_tool',
  'streaming',
  'finishing',
]);

/** isLivePhase 判断状态是否为进行中的实时阶段，供脉冲指示点与强调色共用。 */
export function isLivePhase(status?: string | null): boolean {
  return Boolean(status && LIVE_STATUSES.has(status));
}

export function statusClass(status?: string | null): string {
  if (status === 'failed' || status === 'denied') return 'text-[var(--color-danger)]';
  if (status === 'waiting_confirmation' || status === 'unknown' || status === 'expired' || status === 'interrupted') {
    return 'text-[var(--color-warning-ink)]';
  }
  if (isLivePhase(status)) return 'text-[var(--color-accent-strong)]';
  return 'text-[var(--color-ink-muted)]';
}

/** statusBadgeClass 返回详情头部紧凑状态徽标的底色与文字色类名。 */
export function statusBadgeClass(status?: string | null): string {
  if (status === 'failed' || status === 'denied') {
    return 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]';
  }
  if (status === 'waiting_confirmation' || status === 'unknown' || status === 'expired' || status === 'interrupted') {
    return 'bg-[var(--color-warning-soft)] text-[var(--color-warning-ink)]';
  }
  if (isLivePhase(status)) {
    return 'bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]';
  }
  return 'bg-[var(--color-surface-2)] text-[var(--color-ink-muted)]';
}

/** spanTitle 返回步骤的显示名称，处理步骤显示负责处理的组件。 */
export function spanTitle(span: SpanSummary, ui: UIMessages, packages?: Package[]): string {
  if (span.operation === 'handler.run') return formatFriendlySource(span.source, packages);
  return span.category === 'send' ? ui.logsCatSend : callTitle(span.category, span.name || span.operation, ui);
}

/** isNormalStatus 判断状态是否为正常结束，界面只标出其他状态。 */
export function isNormalStatus(status?: string | null): boolean {
  return status === 'succeeded' || status === 'executed';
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
  if (status === 'failed' || status === 'denied') return 'alona-trace-bar-failed';
  if (status === 'interrupted') return 'alona-trace-bar-warning';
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

import { AlertCircle, AlertTriangle, ChevronRight, FileText, Layers } from 'lucide-react';
import type { JSX } from 'react';
import type { SpanSummary } from '@/api/logs';
import type { Package } from '@/api/packages';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { Paged } from './DetailBlocks';
import { executionStatus, reasonText, showStep, stepStatus, stepTitle, unconfirmedStatuses, type ExecutionStep } from './executionFormat';
import { liveCallPhase, liveDuration, type CallRow } from './liveTasksFormat';
import { computeDurationMs, formatCompactClock, formatDurationMs, formatFriendlySource, resolveTraceEntryCategory, ROOT_BUCKET, type SpanTree } from './traceFormat';
import { CategoryIcon, callTitle, getCategoryClass, getCategoryLabel, isNormalStatus, spanTitle, statusClass, getStatusLabel } from './traceIcons';

interface TraceStreamListProps {
  rows: CallRow[];
  packages: Package[];
  /** 各次 Agent 调用的用户消息，尚未读到的不在其中。 */
  messages: ReadonlyMap<string, string>;
  now: number;
  selected: string | null;
  expanded: boolean;
  activeStep: string | null;
  steps: ExecutionStep[];
  spanTree: SpanTree;
  onCall: (id: string) => void;
  onStep: (id: string) => void;
}

/** StepNode 是调用列表中的一个步骤，children 是由它引出的步骤。 */
interface StepNode {
  id: string;
  category: string;
  name: string;
  /** 需要标出的异常状态。 */
  notice?: string;
  noticeClass?: string;
  duration: string;
  reason?: string;
  children: StepNode[];
}

const stepPageSize = 10;

function StepTree({ nodes, activeStep, onStep }: { nodes: StepNode[]; activeStep: string | null; onStep: (id: string) => void }): JSX.Element {
  return <Paged items={nodes} size={stepPageSize}>{page => <ul>{page.map(node => <li key={node.id}
    className="relative pl-3.5 before:absolute before:top-0 before:left-0 before:h-full before:w-px before:bg-[var(--color-line)] last:before:h-4 after:absolute after:top-4 after:left-0 after:h-px after:w-2.5 after:bg-[var(--color-line)]">
    <button type="button" aria-pressed={activeStep === node.id} onClick={() => onStep(node.id)}
      className="grid w-full cursor-pointer grid-cols-[auto_1fr_auto_auto] items-center gap-x-2 gap-y-0.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--color-surface-2)] aria-pressed:bg-[var(--color-accent-soft)] aria-pressed:text-[var(--color-accent-strong)]">
      <CategoryIcon category={node.category} size={13} />
      <span className="min-w-0 truncate" title={node.name}>{node.name}</span>
      <span className={cn('shrink-0', node.noticeClass)}>{node.notice}</span>
      <span className="shrink-0 tabular-nums text-[var(--color-ink-muted)]">{node.duration}</span>
      {node.reason && <span className="col-span-3 col-start-2 truncate text-[var(--color-warning-ink)]" title={node.reason}>{node.reason}</span>}
    </button>
    {node.children.length > 0 && <div className="pl-2.5"><StepTree nodes={node.children} activeStep={activeStep} onStep={onStep} /></div>}
  </li>)}</ul>}</Paged>;
}

export function TraceStreamList({ rows, packages, messages, now, selected, expanded, activeStep, steps, spanTree, onCall, onStep }: TraceStreamListProps): JSX.Element {
  const ui = useUI();
  const agents = new Set(packages.filter(pkg => pkg.Role === 'agent').map(pkg => pkg.ID));

  function executionNode(step: ExecutionStep): StepNode {
    const { id, stage, attempt, duration_ms, error_code } = step.report;
    const status = stepStatus(step);
    return { id, category: stage, name: stepTitle(step, ui), duration: formatDurationMs(duration_ms), children: [],
      notice: isNormalStatus(status) ? undefined : executionStatus(status, ui), noticeClass: statusClass(status),
      reason: [attempt?.fallback_reason && `${ui.executionFallback} · ${reasonText(attempt.fallback_reason, ui)}`,
        error_code && !unconfirmedStatuses.has(status) && reasonText(error_code, ui)].filter(Boolean).join(' · ') };
  }
  function spanNode(span: SpanSummary): StepNode {
    return { id: 'span:' + span.span_id, category: span.category, name: spanTitle(span, ui, packages),
      duration: formatDurationMs(computeDurationMs(span.started_at, span.ended_at)), children: (spanTree[span.span_id] ?? []).map(spanNode),
      notice: isNormalStatus(span.status) ? undefined : getStatusLabel(span.status, span.reason, false, ui), noticeClass: statusClass(span.status),
      reason: span.error_code ?? span.reason ?? undefined };
  }
  // 工具和发送由之前最近一次模型请求引出，归到它下面。
  const runs = new Map<string, StepNode[]>();
  let model: StepNode | undefined;
  let modelRun: string | undefined;
  for (const step of steps) {
    if (!showStep(step)) continue;
    const { run_id, stage } = step.report;
    const node = executionNode(step);
    const group = runs.get(run_id) ?? [];
    runs.set(run_id, group);
    if (stage !== 'model' && model && modelRun === run_id && ['tool', 'confirmation', 'delivery'].includes(stage)) model.children.push(node);
    else group.push(node);
    if (stage === 'model') [model, modelRun] = [node, run_id];
  }

  return <ul aria-label={ui.logsTraceStreamTitle} className="space-y-2 p-3 text-xs [overflow-wrap:anywhere]">
    {rows.map(({ id, trace, live }) => {
      const source = live?.tasks[0] ?? live?.confirmations[0];
      const category = live ? 'agent' : trace && resolveTraceEntryCategory(trace, agents);
      const phase = live && liveCallPhase(live);
      const start = source ? new Date(source.started_at_ms).toISOString() : trace?.started_at;
      const errors = (trace?.logs_by_level.error ?? 0) + (trace?.logs_by_level.critical ?? 0);
      const warnings = trace?.logs_by_level.warn ?? 0;
      const open = selected === id && expanded;
      const title = messages.get(id) || callTitle(category, trace?.title, ui);
      const stages = [...new Set(trace?.categories)].filter(name => name !== trace?.root_category && name !== 'continuation');
      const pending: StepNode[] = (live?.confirmations ?? []).map(request => ({ id: 'pending:' + request.id, category: 'confirmation', name: request.tool_name,
        notice: ui.livePending, noticeClass: statusClass('waiting_confirmation'), duration: liveDuration(request.started_at_ms, now), children: [] }));
      const groups = runs.size ? [...runs] : [['', steps.length || live ? [] : (spanTree[ROOT_BUCKET] ?? []).map(spanNode)] as const];
      return <li
        key={id}
        data-call={id}
        className={cn(
          'relative overflow-hidden rounded-xl border bg-[var(--color-surface)] transition-colors',
          selected === id
            ? 'border-[color-mix(in_srgb,var(--color-accent)_48%,var(--color-line))] shadow-[var(--shadow-card)] before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-[var(--color-accent-bright)]'
            : 'border-[var(--color-line)] hover:border-[color-mix(in_srgb,var(--color-ink-muted)_30%,var(--color-line))]',
        )}
      >
        <button type="button" className="flex w-full cursor-pointer items-start gap-2 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-2)]/65" aria-expanded={open} onClick={() => onCall(id)}>
          <ChevronRight size={14} aria-hidden="true" className={cn('mt-1 shrink-0 text-[var(--color-ink-muted)] transition-transform', open && 'rotate-90')} />
          <span className={cn('alona-trace-cat-icon-badge', getCategoryClass(category))}><CategoryIcon category={category} size={13} /></span>
          <span className="@container min-w-0 flex-1 space-y-1.5">
            <span className="flex items-center gap-2">
              <strong className="min-w-0 flex-1 truncate text-sm font-medium" title={title}>{title}</strong>
              {(phase || (trace && (errors > 0 || !isNormalStatus(trace.status)))) && <span className={cn('shrink-0', statusClass(phase ?? trace?.status))}>
                {phase ? executionStatus(phase, ui) : trace && getStatusLabel(trace.status, null, errors > 0, ui)}
              </span>}
              <span className="shrink-0 tabular-nums text-[var(--color-ink-muted)]">{start && formatCompactClock(start)}</span>
            </span>
            <span className="flex items-center gap-2 text-xs text-[var(--color-ink-muted)]">
              <span className={cn('shrink-0 rounded px-1.5 py-0.5 font-medium', getCategoryClass(category))}>{getCategoryLabel(category, ui)}</span>
              {trace && category !== 'agent' && <span className="min-w-0 truncate" title={trace.source}>{formatFriendlySource(trace.source, packages)}</span>}
              {stages.length > 0 && <span className="hidden shrink-0 items-center gap-1.5 @[290px]:flex" title={stages.map(name => getCategoryLabel(name, ui)).join(' · ')}>
                {stages.map(name => <CategoryIcon key={name} category={name} size={11} />)}</span>}
              {trace && <span className="ml-auto flex shrink-0 items-center gap-2 tabular-nums">
                {errors > 0 && <span className="flex items-center gap-0.5 text-[var(--color-danger)]" title="ERROR"><AlertCircle size={11} aria-hidden="true" />{errors}</span>}
                {warnings > 0 && <span className="flex items-center gap-0.5 text-[var(--color-warning-ink)]" title="WARNING"><AlertTriangle size={11} aria-hidden="true" />{warnings}</span>}
                <span className="flex items-center gap-0.5" title={ui.logsTraceStepsCount.replace('{count}', String(trace.span_count))}><Layers size={11} aria-hidden="true" />{trace.span_count}</span>
                <span className="flex items-center gap-0.5" title={ui.logsTraceLogsCount.replace('{count}', String(trace.log_count))}><FileText size={11} aria-hidden="true" />{trace.log_count}</span>
                <span>{formatDurationMs(computeDurationMs(trace.started_at, trace.ended_at, live ? now : null))}</span>
              </span>}
            </span>
          </span>
        </button>
        {open && <div className="border-t border-[var(--color-line)]/65 bg-[color-mix(in_srgb,var(--color-surface-2)_35%,var(--color-surface))] py-2 pr-2.5 pl-6">
          {groups.map(([run, nodes], index) => <section key={run}>
            {groups.length > 1 && <h4 className="py-2 text-[var(--color-ink-muted)]">{ui.executionRunId} · {run}</h4>}
            <StepTree nodes={index === groups.length - 1 ? [...nodes, ...pending] : nodes} activeStep={activeStep} onStep={onStep} />
          </section>)}
        </div>}
      </li>;
    })}
  </ul>;
}

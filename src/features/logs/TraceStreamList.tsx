import { AlertCircle, AlertTriangle, ChevronRight } from 'lucide-react';
import { useEffect, useState, type JSX } from 'react';
import type { SpanSummary } from '@/api/logs';
import type { Package } from '@/api/packages';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { PulseDot } from '@/ui/PulseDot';
import { Paged } from './DetailBlocks';
import { executionStatus, reasonText, showStep, stepStatus, stepTitle, unconfirmedStatuses, type ExecutionStep } from './executionFormat';
import { liveCallPhase, liveDuration, type CallRow } from './liveTasksFormat';
import { computeDurationMs, formatCompactClock, formatDurationMs, formatFriendlySource, resolveTraceEntryCategory, ROOT_BUCKET, type SpanTree } from './traceFormat';
import { CategoryIcon, callTitle, getCategoryClass, getCategoryLabel, getStatusLabel, isLivePhase, isNormalStatus, spanTitle, statusClass } from './traceIcons';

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

function StepTree({
  nodes,
  activeStep,
  expandedSteps,
  onStep,
  onToggleStep,
}: {
  nodes: StepNode[];
  activeStep: string | null;
  expandedSteps: ReadonlySet<string>;
  onStep: (id: string) => void;
  onToggleStep: (id: string, forceOpen?: boolean) => void;
}): JSX.Element {
  return (
    <Paged items={nodes} size={stepPageSize}>
      {page => (
        <ul className="border-l border-[var(--color-line)]/80">
          {page.map(node => {
            const isActive = activeStep === node.id;
            const hasChildren = node.children.length > 0;
            const isOpen = hasChildren && expandedSteps.has(node.id);
            return (
              <li key={node.id}>
                <button
                  type="button"
                  aria-pressed={isActive}
                  aria-expanded={hasChildren ? isOpen : undefined}
                  onClick={() => {
                    onStep(node.id);
                    if (hasChildren) onToggleStep(node.id, isActive ? undefined : true);
                  }}
                  className={cn(
                    'alona-trace-step-row focus-visible:-outline-offset-2',
                    isActive && 'alona-is-active',
                  )}
                >
                  {hasChildren ? (
                    <ChevronRight
                      size={12}
                      aria-hidden="true"
                      className={cn('shrink-0 text-[var(--color-ink-muted)] transition-transform duration-150', isOpen && 'rotate-90')}
                    />
                  ) : (
                    <span className="h-3 w-3 shrink-0" aria-hidden="true" />
                  )}
                  <span className="inline-flex shrink-0 text-[var(--color-ink-muted)]">
                    <CategoryIcon category={node.category} size={13} />
                  </span>
                  <span className="min-w-0 truncate font-medium" title={node.name}>{node.name}</span>
                  <span className={cn('shrink-0 font-medium', node.noticeClass)}>{node.notice}</span>
                  <span className="shrink-0 tabular-nums text-[var(--color-ink-muted)]">{node.duration}</span>
                  {node.reason && (
                    <span className="col-span-3 col-start-3 truncate text-[var(--color-warning-ink)]" title={node.reason}>
                      {node.reason}
                    </span>
                  )}
                </button>
                {isOpen && (
                  <div className="pl-4">
                    <StepTree
                      nodes={node.children}
                      activeStep={activeStep}
                      expandedSteps={expandedSteps}
                      onStep={onStep}
                      onToggleStep={onToggleStep}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Paged>
  );
}

/** TraceStreamList 以全宽细分割线流展示调用记录及其逐层展开的子步骤树。 */
export function TraceStreamList({ rows, packages, messages, now, selected, expanded, activeStep, steps, spanTree, onCall, onStep }: TraceStreamListProps): JSX.Element {
  const ui = useUI();
  const agents = new Set(packages.filter(pkg => pkg.Role === 'agent').map(pkg => pkg.ID));
  const [expandedSteps, setExpandedSteps] = useState<ReadonlySet<string>>(() => new Set());

  // 切换调用时重置子步骤展开状态，保证每次进入调用都从第一层开始逐级展开。
  useEffect(() => {
    setExpandedSteps(new Set());
  }, [selected]);

  const toggleStep = (id: string, forceOpen?: boolean): void => {
    setExpandedSteps(previous => {
      const next = new Set(previous);
      if (forceOpen === true) next.add(id);
      else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  function executionNode(step: ExecutionStep): StepNode {
    const { id, stage, attempt, duration_ms, error_code } = step.report;
    const status = stepStatus(step);
    return {
      id,
      category: stage,
      name: stepTitle(step, ui),
      duration: formatDurationMs(duration_ms),
      children: [],
      notice: isNormalStatus(status) ? undefined : executionStatus(status, ui),
      noticeClass: statusClass(status),
      reason: [
        attempt?.fallback_reason && `${ui.executionFallback} · ${reasonText(attempt.fallback_reason, ui)}`,
        error_code && !unconfirmedStatuses.has(status) && reasonText(error_code, ui),
      ].filter(Boolean).join(' · '),
    };
  }

  function spanNode(span: SpanSummary): StepNode {
    return {
      id: 'span:' + span.span_id,
      category: span.category,
      name: spanTitle(span, ui, packages),
      duration: formatDurationMs(computeDurationMs(span.started_at, span.ended_at)),
      children: (spanTree[span.span_id] ?? []).map(spanNode),
      notice: isNormalStatus(span.status) ? undefined : getStatusLabel(span.status, span.reason, false, ui),
      noticeClass: statusClass(span.status),
      reason: span.error_code ?? span.reason ?? undefined,
    };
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

  return (
    <ul
      aria-label={ui.logsTraceStreamTitle}
      className="divide-y divide-[color-mix(in_srgb,var(--color-line)_65%,transparent)] text-xs [overflow-wrap:anywhere]"
    >
      {rows.map(({ id, trace, live }) => {
        const source = live?.tasks[0] ?? live?.confirmations[0];
        const category = live ? 'agent' : trace && resolveTraceEntryCategory(trace, agents);
        const phase = live && liveCallPhase(live);
        const statusValue = phase ?? trace?.status;
        const start = source ? new Date(source.started_at_ms).toISOString() : trace?.started_at;
        const errors = (trace?.logs_by_level.error ?? 0) + (trace?.logs_by_level.critical ?? 0);
        const warnings = trace?.logs_by_level.warn ?? 0;
        const isRowSelected = selected === id;
        const open = isRowSelected && expanded;
        const isDirectSelected = isRowSelected && activeStep === null;
        const isBranchActive = isRowSelected && activeStep !== null;
        const title = messages.get(id) || callTitle(category, trace?.title, ui);
        const sourceLabel = category === 'agent'
          ? getCategoryLabel(category, ui)
          : trace
            ? formatFriendlySource(trace.source, packages)
            : getCategoryLabel(category, ui);
        const stepSummary = trace && trace.span_count > 0
          ? ui.logsTraceStepsCount.replace('{count}', String(trace.span_count))
          : null;
        const pending: StepNode[] = (live?.confirmations ?? []).map(request => ({
          id: 'pending:' + request.id,
          category: 'confirmation',
          name: request.tool_name,
          notice: ui.livePending,
          noticeClass: statusClass('waiting_confirmation'),
          duration: liveDuration(request.started_at_ms, now),
          children: [],
        }));
        const groups = runs.size ? [...runs] : [['', steps.length || live ? [] : (spanTree[ROOT_BUCKET] ?? []).map(spanNode)] as const];
        const showStatus = Boolean(phase || (trace && (errors > 0 || !isNormalStatus(trace.status))));

        return (
          <li
            key={id}
            data-call={id}
            className={cn(
              'alona-trace-stream-row',
              isDirectSelected && 'alona-is-selected',
              isBranchActive && 'alona-is-branch',
            )}
          >
            <button
              type="button"
              className="flex w-full cursor-pointer items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--color-surface-2)_55%,transparent)] focus-visible:-outline-offset-2"
              aria-expanded={open}
              aria-current={isDirectSelected ? 'true' : undefined}
              onClick={() => onCall(id)}
            >
              <ChevronRight
                size={14}
                aria-hidden="true"
                className={cn('mt-0.5 shrink-0 text-[var(--color-ink-muted)] transition-transform duration-150', open && 'rotate-90')}
              />
              <span className={cn('alona-trace-cat-icon-badge mt-0.5', getCategoryClass(category))}>
                <CategoryIcon category={category} size={12} />
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex items-center gap-2">
                  <strong className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--color-ink)]" title={title}>
                    {title}
                  </strong>
                  {showStatus && (
                    <span className={cn('inline-flex shrink-0 items-center gap-1 font-medium', statusClass(statusValue))}>
                      {isLivePhase(statusValue) && <PulseDot tone="running" size="sm" />}
                      <span>{phase ? executionStatus(phase, ui) : trace && getStatusLabel(trace.status, null, errors > 0, ui)}</span>
                    </span>
                  )}
                  <span className="shrink-0 tabular-nums text-[var(--color-ink-muted)]">{start && formatCompactClock(start)}</span>
                </span>
                <span className="flex items-center gap-2 text-xs text-[var(--color-ink-muted)]">
                  <span className="min-w-0 truncate" title={trace?.source ?? sourceLabel}>
                    {stepSummary ? `${sourceLabel} · ${stepSummary}` : sourceLabel}
                  </span>
                  {trace && (
                    <span className="ml-auto flex shrink-0 items-center gap-2 tabular-nums">
                      {errors > 0 && (
                        <span className="inline-flex items-center gap-0.5 font-medium text-[var(--color-danger)]" title="ERROR">
                          <AlertCircle size={11} aria-hidden="true" />
                          {errors}
                        </span>
                      )}
                      {warnings > 0 && (
                        <span className="inline-flex items-center gap-0.5 font-medium text-[var(--color-warning-ink)]" title="WARNING">
                          <AlertTriangle size={11} aria-hidden="true" />
                          {warnings}
                        </span>
                      )}
                      <span>{formatDurationMs(computeDurationMs(trace.started_at, trace.ended_at, live ? now : null))}</span>
                    </span>
                  )}
                </span>
              </span>
            </button>
            {open && (
              <div className="border-t border-[color-mix(in_srgb,var(--color-line)_55%,transparent)] bg-[color-mix(in_srgb,var(--color-surface-2)_26%,var(--color-surface))] py-1 pl-7">
                {groups.map(([run, nodes], index) => (
                  <section key={run}>
                    {groups.length > 1 && <h4 className="px-2.5 py-1.5 text-[var(--color-ink-muted)]">{ui.executionRunId} · {run}</h4>}
                    <StepTree
                      nodes={index === groups.length - 1 ? [...nodes, ...pending] : nodes}
                      activeStep={activeStep}
                      expandedSteps={expandedSteps}
                      onStep={onStep}
                      onToggleStep={toggleStep}
                    />
                  </section>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

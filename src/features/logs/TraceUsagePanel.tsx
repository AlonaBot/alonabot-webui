import { ChartColumn } from 'lucide-react';
import type { JSX } from 'react';
import type { ExecutionReport } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { EmptyState } from '../../ui/EmptyState';
import { executionStatus } from './executionFormat';
import { ModelAttempt } from './ExecutionTimelinePanel';
import { TokenCards } from './UsageStatisticsView';
import { attemptMetrics, latency } from './usageFormat';

/** TraceUsagePanel 汇总一条调用的模型请求、Token 与耗时，并逐次列出供应商和模型。 */
export function TraceUsagePanel({ reports }: { reports: readonly ExecutionReport[] }): JSX.Element {
  const ui = useUI();
  const attempts = reports.flatMap(({ attempt, ...report }) => attempt ? [{ ...report, attempt }] : []);
  if (!attempts.length) {
    return <EmptyState icon={<ChartColumn />} title={ui.traceUsageEmpty}
      description={reports.length ? ui.traceUsageNoModel : ui.executionEmpty} />;
  }
  return (
    <div className="@container space-y-3 text-xs text-[var(--color-ink)] [overflow-wrap:anywhere]">
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums">
        <div><dt className="inline text-[var(--color-ink-muted)]">{ui.usageRequests} </dt><dd className="inline font-semibold">{attempts.length}</dd></div>
        <div>
          <dt className="inline text-[var(--color-ink-muted)]">{ui.traceUsageDuration} </dt>
          <dd className="inline font-semibold">{latency(attempts.reduce((sum, { duration_ms }) => sum + duration_ms, 0))}</dd>
        </div>
      </dl>
      <TokenCards metrics={attemptMetrics(attempts.map(({ attempt }) => attempt))} />
      <p className="text-[var(--color-ink-muted)]">{ui.usageParts}</p>
      <ol aria-label={ui.executionModel} className="space-y-3">
        {attempts.map(({ id, status, error_code, duration_ms, attempt }, index) => (
          <li key={id} className="space-y-1.5">
            <p className="tabular-nums text-[var(--color-ink-muted)]">
              <strong className="text-[var(--color-ink)]">{ui.executionModel} {index + 1}</strong>
              {' · '}{executionStatus(status, ui)}{error_code && <> · <code className="text-[var(--color-danger)]">{error_code}</code></>}
              {' · '}{latency(duration_ms)}
            </p>
            <ModelAttempt attempt={attempt} />
          </li>
        ))}
      </ol>
    </div>
  );
}

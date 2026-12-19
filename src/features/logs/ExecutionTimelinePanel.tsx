import { useState, type JSX } from 'react';
import type { ExecutionAttempt, ExecutionBody, ExecutionReport } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { executionPreviewUrl, executionRuns } from './executionFormat';
import { formatDurationMs } from './traceFormat';

interface ExecutionTimelinePanelProps {
  readonly reports: ExecutionReport[];
  readonly onCopyText: (value: string, label: string) => void;
  readonly copiedValue: string | null;
}

function duration(ms: number | null | undefined, unknown: string): string {
  if (ms == null) return unknown;
  return ms === 0 ? '0ms' : formatDurationMs(ms);
}

function ModelAttempt({ attempt }: { attempt: ExecutionAttempt }): JSX.Element {
  const ui = useUI();
  const fallback = attempt.target_provider !== attempt.provider || attempt.target_model !== attempt.model;
  const metrics = [
    [ui.executionKey, attempt.key_id],
    [ui.executionHttp, attempt.http_status],
    [ui.executionCooldown, duration(attempt.cooldown_ms, ui.executionUnknown)],
    [ui.executionFirst, duration(attempt.first_delta_ms, ui.executionUnknown)],
  ];
  return (
    <div className="space-y-2 rounded-[var(--radius-sm)] bg-[var(--color-surface-2)] p-3">
      <div className="flex flex-wrap items-center gap-x-2 font-medium">
        <span>
          {ui.executionTarget} {attempt.target_provider || ui.executionUnknown} /{' '}
          {attempt.target_model || ui.executionUnknown}
        </span>
        <span aria-hidden="true">→</span>
        <span className={cn(fallback && 'text-[var(--color-warning-ink)]')}>
          {ui.executionActual} {attempt.provider || ui.executionUnknown} / {attempt.model || ui.executionUnknown}
        </span>
      </div>
      {(fallback || attempt.fallback_reason) && (
        <p className="text-[var(--color-warning-ink)]">
          {ui.executionFallback}: {attempt.fallback_reason || ui.executionUnknown}
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span className={cn(attempt.rate_limited && 'font-semibold text-[var(--color-danger)]')}>
          {attempt.rate_limited ? ui.executionLimited : ui.executionUnlimited}
        </span>
        {metrics.map(([label, value]) => (
          <span key={label}>
            <span className="text-[var(--color-ink-muted)]">{label} </span>
            {value ?? ui.executionUnknown}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-[var(--color-line)] pt-2">
        <div>
          <strong>
            {ui.executionInput} {attempt.input_tokens ?? ui.executionUnknown}
          </strong>
          <p className="text-[var(--color-ink-muted)]">
            {ui.executionRead} {attempt.cache_read_tokens ?? ui.executionUnknown} · {ui.executionWrite}{' '}
            {attempt.cache_write_tokens ?? ui.executionUnknown}
          </p>
        </div>
        <div>
          <strong>
            {ui.executionOutput} {attempt.output_tokens ?? ui.executionUnknown}
          </strong>
          <p className="text-[var(--color-ink-muted)]">
            {ui.executionReasoningTokens} {attempt.reasoning_tokens ?? ui.executionUnknown}
          </p>
        </div>
      </div>
    </div>
  );
}

function MediaPreview({ preview }: { preview: string }): JSX.Element {
  const ui = useUI();
  const [failed, setFailed] = useState(false);
  const url = executionPreviewUrl(preview);
  if (!url || failed) return <p role="alert">{ui.executionInvalidPreview}</p>;
  return (
    <details className="group/preview">
      <summary className="cursor-pointer text-[var(--color-accent-strong)]">
        {ui.executionPreview}
        <img
          className="mt-1 max-h-20 rounded group-open/preview:hidden"
          src={url}
          alt={ui.executionPreview}
          onError={() => setFailed(true)}
        />
      </summary>
      <img className="mt-2 max-w-full" src={url} alt={ui.executionPreview} />
    </details>
  );
}

export function ExecutionTimelinePanel({
  reports,
  onCopyText,
  copiedValue,
}: ExecutionTimelinePanelProps): JSX.Element {
  const ui = useUI();
  if (!reports.length) return <p className="text-sm text-[var(--color-ink-muted)]">{ui.executionEmpty}</p>;
  const stages = new Map([
    ['queue', ui.executionQueue],
    ['context', ui.executionBuildContext],
    ['model', ui.executionModel],
    ['tool', ui.executionTool],
    ['confirmation', ui.executionConfirmation],
    ['delivery', ui.executionDelivery],
    ['run', ui.executionRun],
  ]);
  const statuses = new Map([
    ['succeeded', ui.logsStatusSucceeded],
    ['silent', ui.executionSilent],
    ['canceled', ui.logsStatusCanceled],
    ['skipped', ui.executionSkipped],
    ['unknown', ui.executionUncertain],
    ['partial', ui.executionPartial],
    ['failed', ui.logsStatusFailed],
  ]);
  const fields: [keyof ExecutionBody, string][] = [
    ['context', ui.executionContext],
    ['request', ui.executionRequest],
    ['response', ui.executionReply],
    ['reasoning', ui.executionReasoning],
    ['candidate', ui.executionCandidate],
    ['confirmed', ui.executionConfirmed],
    ['arguments', ui.executionArguments],
    ['result', ui.executionResult],
    ['delivery', ui.executionDelivered],
    ['error', ui.executionError],
  ];
  return (
    <div className="space-y-4 text-xs leading-relaxed text-[var(--color-ink)] [overflow-wrap:anywhere]">
      {Array.from(executionRuns(reports), ([runId, events]) => (
        <section key={runId}>
          <h4 className="font-semibold">
            {ui.executionRunId} <code>{runId}</code>
          </h4>
          <ol className="ml-1.5 border-l border-[var(--color-line)] pl-4">
            {events.map(event => {
              const date = new Date(event.started_at_ms);
              const startedAt = Number.isFinite(date.getTime())
                ? date.toISOString().replace('T', ' ')
                : event.started_at_ms;
              const body = fields.flatMap(([key, label]) => {
                const text = event.body?.[key];
                return text ? [{ key, label, text }] : [];
              });
              return (
                <li key={event.id} className="relative space-y-1.5 py-2">
                  <div className="absolute top-4 -left-[21px] size-2 rounded-full bg-[var(--color-accent)]" />
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <strong>{stages.get(event.stage) ?? event.stage}</strong>
                    {event.name}
                    <span
                      className={cn(
                        'rounded-full px-2 font-medium',
                        event.status === 'failed'
                          ? 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]'
                          : event.status === 'succeeded'
                            ? 'bg-[var(--color-success-soft)] text-[var(--color-success)]'
                            : event.status === 'partial' || event.status === 'unknown'
                              ? 'bg-[var(--color-warning-soft)] text-[var(--color-warning-ink)]'
                              : 'bg-[var(--color-surface-2)] text-[var(--color-ink-muted)]',
                      )}
                    >
                      {statuses.get(event.status) ?? event.status}
                    </span>
                    {event.error_code && <code className="text-[var(--color-danger)]">{event.error_code}</code>}
                    <span className="text-[var(--color-ink-muted)]">
                      {startedAt} · {ui.executionDuration}{' '}
                      {duration(event.duration_ms, ui.executionUnknown)}
                    </span>
                    {event.turn_id && (
                      <span>
                        {ui.executionTurn} {event.turn_id}
                      </span>
                    )}
                  </div>
                  {event.attempt && <ModelAttempt attempt={event.attempt} />}
                  {body.length ? (
                    <details>
                      <summary className="cursor-pointer text-[var(--color-accent-strong)]">
                        {ui.executionBody} ({body.length})
                      </summary>
                      {body.map(({ key, label, text }) => (
                        <div key={key} className="mt-2">
                          <div className="flex items-center justify-between">
                            <strong>{label}</strong>
                            <Button size="sm" variant="ghost" onClick={() => onCopyText(text, label)}>
                              {copiedValue === text ? ui.copied : ui.executionCopy}
                            </Button>
                          </div>
                          <pre className="rounded-[var(--radius-sm)] bg-[var(--color-surface-2)] p-2 whitespace-pre-wrap">
                            {text}
                          </pre>
                        </div>
                      ))}
                    </details>
                  ) : (
                    <p className="text-[var(--color-ink-muted)]">{ui.executionNoBody}</p>
                  )}
                  {event.preview && <MediaPreview preview={event.preview} />}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

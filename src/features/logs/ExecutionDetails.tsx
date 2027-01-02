import { AlertCircle, Check, Copy, ShieldCheck } from 'lucide-react';
import { useState, type JSX } from 'react';
import type { ExecutionAttempt } from '@/api/logs';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Fields, Paged, Panel, Payload, type Field } from './DetailBlocks';
import { executionPreviewUrl, executionStatus, promptContexts, reasonText, stepStatus, stepTitle, unconfirmedStatuses, type DetailTab, type ExecutionStep } from './executionFormat';
import { attemptMetrics, cacheHitRate, tokenMetric } from '@/features/models/usageFormat';
import { isNormalStatus, statusClass } from './traceIcons';
import { Tokens } from '@/features/models/UsageStatisticsView';
import { formatDurationMs } from './traceFormat';

type UI = ReturnType<typeof useUI>;

/** usageFields 列出缓存命中率与 Token，全部未上报时只保留一行。 */
function usageFields(attempts: ExecutionAttempt[], ui: UI): Field[] {
  const metrics = attemptMetrics(attempts);
  const hitRate: Field = [ui.cacheHitRate, cacheHitRate(attempts) ?? ui.cacheUnreported, 'font-semibold text-[var(--color-accent-strong)]'];
  if (tokenMetric(metrics, 'input').value === null && tokenMetric(metrics, 'output').value === null) return [hitRate];
  return [hitRate, [ui.executionInput, <Tokens key="input" metrics={metrics} field="input" />],
    [ui.executionOutput, <Tokens key="output" metrics={metrics} field="output" />]];
}

/** attemptFields 列出一次模型请求的模型与用量，Key、状态码和冷却只在请求出错或限流时列出。 */
function attemptFields(attempt: ExecutionAttempt, ui: UI): Field[] {
  const target = [attempt.target_provider, attempt.target_model].filter(Boolean).join(' / ');
  const actual = [attempt.provider, attempt.model].filter(Boolean).join(' / ');
  const warning = 'text-[var(--color-warning-ink)]';
  const fields: Field[] = target && actual && target !== actual
    ? [[ui.executionTarget, target], [ui.executionActual, actual, warning]] : [[ui.sectionModel, actual || target]];
  if (attempt.fallback_reason) fields.push([ui.executionFallback, reasonText(attempt.fallback_reason, ui), warning]);
  fields.push(...usageFields([attempt], ui));
  if (attempt.first_delta_ms != null) fields.push([ui.executionFirst, formatDurationMs(attempt.first_delta_ms)]);
  if (attempt.rate_limited || (attempt.http_status ?? 0) >= 400) {
    if (attempt.http_status) fields.push([ui.executionHttp, attempt.http_status, 'text-[var(--color-danger)]']);
    if (attempt.key_id) fields.push([ui.executionKey, attempt.key_id]);
    if (attempt.cooldown_ms) fields.push([ui.executionCooldown, formatDurationMs(attempt.cooldown_ms)]);
  }
  return fields;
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

interface Section {
  label: string;
  text?: string;
  empty?: string;
  /** 对话文字按原文显示，不解析成树。 */
  prose?: boolean;
  copyable?: boolean;
}

interface ExecutionDetailsProps {
  tab: DetailTab;
  steps: ExecutionStep[];
  message?: string;
  reason?: string | null;
  selected?: ExecutionStep;
  running: boolean;
  /** 概览末尾的附加信息。 */
  facts: Field[];
  copied: string | null;
  copy: (text: string) => void;
}

/** ExecutionDetails 显示整次调用或选中步骤的概览、请求与响应。 */
export function ExecutionDetails({ tab, steps, message, reason, selected, running, facts, copied, copy }: ExecutionDetailsProps): JSX.Element {
  const ui = useUI();
  const report = selected?.report;
  const body = report?.body;
  const records = steps.map(step => step.report);
  const models = records.filter(record => record.stage === 'model');
  const scope = selected ? [selected] : steps;
  const errors = scope.filter(step => !unconfirmedStatuses.has(stepStatus(step))
    && (step.report.body?.error || step.report.error_code));
  const notices = <>
    {!report && reason && (
      <p className="flex gap-2 rounded-lg border border-[color-mix(in_srgb,var(--color-danger)_24%,transparent)] bg-[var(--color-danger-soft)]/80 px-3 py-2 text-xs text-[var(--color-danger)]">
        <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span className="min-w-0 whitespace-pre-wrap">{reason}</span>
      </p>
    )}
    {scope.filter(step => stepStatus(step) === 'expired').map(step => <p key={step.report.id}
      className="flex gap-2 rounded-lg bg-[var(--color-warning-soft)] px-3 py-2 text-[var(--color-warning-ink)]">
      <ShieldCheck size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span className="min-w-0">{!selected && `${stepTitle(step, ui)} · `}{ui.confirmationExpiredDetail.replace('{duration}', formatDurationMs(step.report.duration_ms))}</span></p>)}
    {errors.length > 0 && <Paged items={errors} size={3}>{page => page.map(step => <p className="flex gap-2 rounded-lg bg-[var(--color-danger-soft)] px-3 py-2 text-[var(--color-danger)]" key={step.report.id}>
      <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span className="min-w-0 whitespace-pre-wrap">{!selected && `${stepTitle(step, ui)} · `}{step.report.body?.error || step.report.error_code}</span></p>)}</Paged>}
  </>;

  if (tab === 'overview') {
    const fields: Field[] = [];
    if (report?.attempt) fields.push(...attemptFields(report.attempt, ui));
    for (const record of selected?.confirmations ?? []) {
      const status = selected && record.status === 'unknown' ? stepStatus(selected) : record.status;
      const result = status === 'succeeded' ? ui.liveAllowed : executionStatus(status, ui);
      const handler = selected?.adminDecisions.has(record.id) ? ui.adminHandled : ['succeeded', 'denied'].includes(record.status) ? ui.chatHandled : '';
      fields.push([ui.executionConfirmation, <span key={record.id} className={cn('inline-flex items-center gap-1.5', statusClass(status))}>
        <ShieldCheck size={15} aria-hidden="true" />{[result, handler].filter(Boolean).join(' · ')}</span>]);
    }
    if (!report) {
      const attempts = models.flatMap(record => record.attempt ?? []);
      if (attempts.length) fields.push(...usageFields(attempts, ui), [ui.modelRequests, models.length]);
      const counts = new Map<string, number>();
      for (const step of steps) {
        if (step.report.stage === 'tool') counts.set(stepStatus(step), (counts.get(stepStatus(step)) ?? 0) + 1);
      }
      if (counts.size) fields.push([ui.executionTool, <span key="tools" className="flex flex-wrap gap-x-3">{Array.from(counts, ([status, count]) =>
        <span key={status} className={isNormalStatus(status) ? undefined : statusClass(status)}>{executionStatus(status, ui)} {count}</span>)}</span>]);
    }
    return <div className="space-y-4">{notices}<Fields rows={[...fields, ...facts]} /></div>;
  }

  const sections: Section[] = [];
  if (tab === 'request') {
    if (!report) {
      if (message) sections.push({ label: ui.callMessage, text: message, prose: true, copyable: false });
      const contexts = promptContexts(records);
      sections.push(...contexts.length ? contexts.map(text => ({ label: ui.executionContext, text, copyable: false })) : [{ label: ui.executionContext }]);
    } else if (report.stage === 'model') sections.push({ label: ui.executionRequest, text: body?.request });
    else if (report.stage === 'tool') sections.push({ label: ui.executionArguments, text: body?.arguments });
    else if (report.stage === 'delivery') sections.push({ label: ui.executionDelivered, text: body?.delivery, prose: true });
    else sections.push({ label: ui.executionContext, text: body?.context });
  } else if (!report) {
    const runs = records.filter(record => record.stage === 'run');
    const response = records.filter(record => record.stage === 'delivery').map(record => record.body?.confirmed || record.body?.delivery).filter(Boolean).join('\n')
      || runs.map(record => record.body?.confirmed || record.body?.response).filter(Boolean).join('\n')
      || (runs.length ? undefined : models.at(-1)?.body?.response);
    sections.push({ label: ui.callReply, text: response, prose: true,
      empty: running ? ui.liveRunning : models.at(-1)?.body?.request ? ui.noTextReply : ui.bodyMissing });
  } else if (report.stage === 'model') {
    sections.push({ label: ui.executionReply, text: body?.response, prose: true, empty: body?.request ? ui.noTextReply : ui.bodyMissing });
    if (body?.reasoning?.trim()) sections.push({ label: ui.executionReasoning, text: body.reasoning, prose: true });
  } else if (report.stage === 'tool') {
    const status = stepStatus(selected);
    sections.push({ label: ui.executionResult, text: body?.result, empty: isNormalStatus(status) ? ui.bodyMissing : executionStatus(status, ui) });
  } else sections.push({ label: ui.executionConfirmed, text: body?.confirmed, prose: true });
  if (tab === 'response' && body?.candidate) sections.push({ label: ui.executionCandidate, text: body.candidate, prose: true });
  return <div className="space-y-4">
    {tab === 'response' && notices}
    {sections.map(({ label, text, empty = ui.bodyMissing, prose, copyable = true }, index) => <Panel key={index} title={label}
      action={copyable && text && <CopyButton text={text} copied={copied} copy={copy} />}>
      {!text ? <p className="text-[var(--color-ink-muted)]">{empty}</p>
        : prose ? <p className="whitespace-pre-wrap leading-relaxed">{text}</p> : <Payload text={text} />}
    </Panel>)}
    {tab === 'response' && report?.preview && <Panel><MediaPreview preview={report.preview} /></Panel>}
  </div>;
}

/** CopyButton 复制原文，成功后换成对勾。 */
function CopyButton({ text, copied, copy }: { text: string; copied: string | null; copy: (text: string) => void }): JSX.Element {
  const ui = useUI();
  return <Button size="sm" variant="ghost" iconOnly aria-label={copied === text ? ui.copied : ui.executionCopy} onClick={() => copy(text)}>
    {copied === text ? <Check size={14} /> : <Copy size={14} />}</Button>;
}

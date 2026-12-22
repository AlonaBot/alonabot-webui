import type { SpanSummary } from '../../api/logs';
import type { useUI } from '../../i18n/UI';
import type { Field } from './DetailBlocks';
import { computeDurationMs, extractSpanReceipt, formatDurationMs, formatPreciseClock, parseIsoMs } from './traceFormat';
import { getCategoryLabel, getStatusLabel, statusClass } from './traceIcons';

const receiptKeys = new Set(['receipt', 'accepted', 'rejected', 'unknown', 'not_attempted']);

/** spanFields 列出一个调用步骤的状态、来源、时间、发送回执和其余属性。 */
export function spanFields(span: SpanSummary, ui: ReturnType<typeof useUI>): Field[] {
  const duration = formatDurationMs(computeDurationMs(span.started_at, span.ended_at, parseIsoMs(span.observed_at)));
  const fields: Field[] = [
    [ui.status, [getStatusLabel(span.status, span.reason, false, ui), span.error_code, span.reason, span.partial && ui.logsTracePartialResult].filter(Boolean).join(' · '),
      span.status !== 'succeeded' ? statusClass(span.status) : span.partial ? 'text-[var(--color-warning-ink)]' : undefined],
    [ui.logsTraceOperation, `${span.operation || span.name} · ${getCategoryLabel(span.category, ui)}`],
    [ui.logsTraceCallDirection, [span.source || 'core', span.target].filter(Boolean).join(' → ')],
    [ui.logsTraceTimeWindow, `${formatPreciseClock(span.started_at)} → ${span.ended_at ? formatPreciseClock(span.ended_at) : ui.logsTraceUnobservedEnd} · ${duration}`],
  ];
  const receipt = extractSpanReceipt(span.attributes);
  if (receipt) {
    const counts: [string, number][] = [[ui.logsTraceReceiptAccepted, receipt.accepted], [ui.logsTraceReceiptRejected, receipt.rejected],
      [ui.logsTraceReceiptUnknown, receipt.unknown], [ui.logsTraceReceiptNotAttempted, receipt.notAttempted]];
    fields.push([ui.logsTraceReceiptTitle, counts.filter(([, count]) => count).map(([label, count]) => `${label} ${count}`).join(' · ') || receipt.receipt]);
  }
  for (const [name, value] of Object.entries(span.attributes)) {
    if (receipt && receiptKeys.has(name)) continue;
    fields.push([name, typeof value === 'string' ? value : JSON.stringify(value), 'font-mono text-xs']);
  }
  return fields;
}

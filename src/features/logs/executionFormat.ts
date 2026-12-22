import type { ExecutionReport, SpanSummary } from '../../api/logs';
import type { useUI } from '../../i18n/UI';

export function executionStatus(status: string, ui: ReturnType<typeof useUI>): string {
  switch (status) {
    case 'running': return ui.liveRunning;
    case 'queued': return ui.liveQueued;
    case 'waiting_confirmation': return ui.livePending;
    case 'denied': return ui.logsStatusDenied;
    case 'expired': return ui.confirmationExpired;
    case 'succeeded': return ui.logsStatusSucceeded;
    case 'executed': return ui.toolExecuted;
    case 'silent': return ui.executionSilent;
    case 'canceled': return ui.logsStatusCanceled;
    case 'skipped': return ui.executionSkipped;
    case 'partial': return ui.executionPartial;
    case 'failed': return ui.logsStatusFailed;
    default: return ui.executionUncertain;
  }
}

export function executionPreviewUrl(preview: string): string | null {
  const payload = preview.replace(/^data:image\/(?:png|jpeg|webp|gif);base64,/i, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return null;
  let header: string;
  try {
    header = atob(payload.slice(0, 16));
  } catch {
    return null;
  }
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return `data:image/png;base64,${payload}`;
  if (header.startsWith('\xff\xd8\xff')) return `data:image/jpeg;base64,${payload}`;
  if (/^GIF8[79]a/.test(header)) return `data:image/gif;base64,${payload}`;
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return `data:image/webp;base64,${payload}`;
  return null;
}

export function userMessage(reports: ExecutionReport[]): string | undefined {
  for (const { body } of reports) {
    if (!body?.context) continue;
    let context: unknown;
    try {
      context = JSON.parse(body.context);
    } catch {
      // 系统提示也会以纯文本写入 context。
      continue;
    }
    if (!context || typeof context !== 'object' || !('messages' in context) || !Array.isArray(context.messages)) continue;
    for (let i = context.messages.length - 1; i >= 0; i--) {
      const message = context.messages[i];
      if (message?.role === 'user' && typeof message.text === 'string') {
        return message.text.replace(/^\[Event [^\r\n]*\]\r?\n\[Message;[^\r\n]*\](?:\r?\n|$)/gm, '');
      }
    }
  }
}

/** parsePayload 解析 JSON 对象或数组，其他内容或空容器返回 null。 */
export function parsePayload(text: string): object | null {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return null;
  }
  return payload && typeof payload === 'object' && Object.keys(payload).length ? payload : null;
}

const previewLength = 200;

/** payloadPreview 用一行概括默认收起的内容，短文本、数字和空值不需要收起，返回 null。 */
export function payloadPreview(value: unknown): string | null {
  if (typeof value === 'string') return value.length > previewLength || value.includes('\n') ? value.slice(0, previewLength) : null;
  if (!value || typeof value !== 'object' || !Object.keys(value).length) return null;
  if (Array.isArray(value)) return `[${value.length}]`;
  return Object.entries(value).map(([name, child]) => `${name}: ${Array.isArray(child) ? `[${child.length}]`
    : child && typeof child === 'object' ? '{…}' : String(child).slice(0, previewLength)}`).join(', ').slice(0, previewLength);
}

/** promptContexts 取出各轮上下文，去掉重复以及已包含在结构化上下文里的系统提示词。 */
export function promptContexts(reports: ExecutionReport[]): string[] {
  const contexts = [...new Set(reports.flatMap(report => report.body?.context ?? []))];
  const systems = new Set(contexts.map(text => {
    const context = parsePayload(text);
    return context && 'system' in context ? context.system : null;
  }));
  return contexts.filter(text => !systems.has(text));
}

export type DetailTab = 'overview' | 'request' | 'response' | 'chain' | 'logs';

/** stepTabs 返回步骤可用的标签页，只有工具步骤能对应到调用链和日志。 */
export function stepTabs(stage: string): DetailTab[] {
  switch (stage) {
    case 'tool': return ['overview', 'request', 'response', 'chain', 'logs'];
    case 'model':
    case 'delivery': return ['overview', 'request', 'response'];
    case 'context': return ['overview', 'request'];
    default: return ['overview'];
  }
}

/** reasonText 把限流原因码换成界面文案，其他原因码原样返回。 */
export function reasonText(code: string, ui: ReturnType<typeof useUI>): string {
  return code === 'rate_limited' ? ui.executionLimited : code;
}

export function stageLabel(stage: string, ui: ReturnType<typeof useUI>): string {
  switch (stage) {
    case 'queue': return ui.executionQueue;
    case 'context': return ui.executionBuildContext;
    case 'model': return ui.executionModel;
    case 'tool': return ui.executionTool;
    case 'confirmation': return ui.executionConfirmation;
    case 'delivery': return ui.logsCatSend;
    case 'run': return ui.executionRun;
    default: return stage;
  }
}

export interface ExecutionStep {
  report: ExecutionReport;
  confirmations: ExecutionReport[];
  adminDecisions: ReadonlySet<string>;
  deliveryNumber?: number;
}

/** 确认阶段就结束的状态，工具没有执行，也不是执行出错。 */
export const unconfirmedStatuses: ReadonlySet<string> = new Set(['denied', 'canceled', 'expired']);

export function stepStatus({ report, confirmations }: ExecutionStep): string {
  if (report.stage === 'tool') {
    if (report.status === 'skipped' && confirmations.some(record => record.status === 'denied')) return 'denied';
    if (report.status === 'unknown' && confirmations.some(record => record.status === 'canceled')) return 'canceled';
    if (report.status === 'unknown' && report.error_code?.endsWith('DEADLINE_EXCEEDED') && confirmations.some(record => record.status === 'unknown')) return 'expired';
  }
  return report.status;
}

export function stepTitle({ report, deliveryNumber }: ExecutionStep, ui: ReturnType<typeof useUI>): string {
  if (report.stage === 'delivery') return deliveryNumber ? `${ui.logsCatSend} ${deliveryNumber}` : ui.logsCatSend;
  if (report.stage === 'tool' || report.stage === 'model') {
    return report.attempt?.model || report.attempt?.target_model || report.name || stageLabel(report.stage, ui);
  }
  return stageLabel(report.stage, ui);
}

const noticeableDurationMs = 1000;
// Agent 收到管理员决定后才写入结果，实测会晚 10 毫秒以上。
const auditToleranceMs = 1000;

/** executionSteps 合并同一运行的开始与结果，确认只归入唯一覆盖其时间区间的工具。 */
export function executionSteps(reports: ExecutionReport[], hasPending = false): ExecutionStep[] {
  const steps: ExecutionStep[] = [];
  const approvals = new Map<string, ExecutionReport[]>();
  const audits: ExecutionReport[] = [];
  const adminDecisions = new Set<string>();
  for (const report of reports) {
    const { stage, status, name, run_id, duration_ms } = report;
    if (name === 'admin' && (stage === 'confirmation' || stage === 'run')) {
      if (stage === 'confirmation') audits.push(report);
    } else if (stage === 'confirmation') {
      const key = JSON.stringify([run_id, name]);
      const records = approvals.get(key) ?? [];
      records.push(report);
      approvals.set(key, records);
    } else {
      if ((stage === 'run' && status === 'running') || (stage === 'queue' && status === 'queued')) {
        if (stage === 'queue' && duration_ms < noticeableDurationMs) continue;
        if (reports.some(other => other.run_id === run_id && other.stage === stage && other.name !== 'admin' && other.status !== status)) continue;
      }
      steps.push({ report, confirmations: [], adminDecisions });
    }
  }
  // Core 和 Agent 各自生成确认编号，按结果和结束时刻就近配对。
  const candidates: { decision: ExecutionReport; audit: ExecutionReport; gap: number }[] = [];
  for (const records of approvals.values()) {
    const decision = records.find(record => record.status !== 'waiting_confirmation') ?? records[0];
    if (hasPending && decision.status === 'waiting_confirmation') continue;
    if (decision.status === 'succeeded' || decision.status === 'denied') {
      const expected = decision.status === 'succeeded' ? 'allowed' : 'denied';
      for (const audit of audits) {
        if (audit.status !== expected || audit.started_at_ms < decision.started_at_ms) continue;
        const gap = Math.abs(audit.started_at_ms - (decision.started_at_ms + decision.duration_ms));
        if (gap <= auditToleranceMs) candidates.push({ decision, audit, gap });
      }
    }
    const matches = steps.filter(({ report }) => report.stage === 'tool' && report.run_id === decision.run_id
      && records.every(record => record.started_at_ms >= report.started_at_ms
        && record.started_at_ms + record.duration_ms <= report.started_at_ms + report.duration_ms));
    if (matches.length === 1) matches[0].confirmations.push(decision);
    else steps.push({ report: decision, confirmations: [decision], adminDecisions });
  }
  const used = new Set<ExecutionReport>();
  for (const { decision, audit } of candidates.sort((a, b) => a.gap - b.gap)) {
    if (adminDecisions.has(decision.id) || used.has(audit)) continue;
    adminDecisions.add(decision.id);
    used.add(audit);
  }
  steps.sort((a, b) => a.report.started_at_ms - b.report.started_at_ms);
  const deliveries = steps.filter(step => step.report.stage === 'delivery');
  if (deliveries.length > 1) deliveries.forEach((step, index) => { step.deliveryNumber = index + 1; });
  return steps;
}

export function showStep({ report }: ExecutionStep): boolean {
  if (report.stage === 'run') return false;
  return !['queue', 'context'].includes(report.stage) || report.status === 'failed' || report.duration_ms >= noticeableDurationMs;
}

export function matchingToolSpan(report: ExecutionReport, spans: SpanSummary[]): SpanSummary | undefined {
  if (report.stage !== 'tool' || !report.name) return;
  const matches = spans.filter(span => span.category === 'tool' && span.name === report.name
    && Date.parse(span.started_at) <= report.started_at_ms + report.duration_ms
    && Date.parse(span.ended_at ?? span.observed_at) >= report.started_at_ms);
  return matches.length === 1 ? matches[0] : undefined;
}

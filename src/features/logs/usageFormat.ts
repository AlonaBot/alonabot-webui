import type { ExecutionAttempt, UsageBucketMetrics, UsageQueryParams } from '../../api/logs';

export type UsagePreset = 'today' | 'week' | 'custom';
export type Bucket = UsageQueryParams['bucket'];
export const tokenFields = ['input', 'output', 'reasoning', 'cache_read', 'cache_write'] as const;
export type TokenField = typeof tokenFields[number];
export type TokenMetrics = Pick<UsageBucketMetrics, 'requests' | 'tokens'>;

export const usageFilterFields = ['plugin', 'provider', 'model', 'instance', 'user', 'chat'] as const;
export type UsageFilters = Pick<UsageQueryParams, typeof usageFilterFields[number]>;

export function presetRange(preset: Exclude<UsagePreset, 'custom'>, now = new Date()): UsageQueryParams {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (preset === 'week') start.setDate(start.getDate() - 6);
  return { from: start.getTime(), to: now.getTime(), bucket: preset === 'today' ? 'hour' : 'day' };
}

export function localDateTime(ms: number): string {
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function customRange(start: string, end: string, bucket?: Bucket): UsageQueryParams | null {
  const from = Date.parse(start);
  const to = Date.parse(end);
  if (!(from >= 0 && from < to)) return null;
  return { from, to, bucket: bucket ?? (to - from <= 24 * 60 * 60_000 ? 'hour' : 'day') };
}

function formatTime(ms: number, formatter: Intl.DateTimeFormat): string {
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? '—' : formatter.format(date);
}

export function bucketTime(ms: number, timeZone?: string): string {
  return formatTime(ms, new Intl.DateTimeFormat(undefined, {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset',
  }));
}

export function bucketLabels(times: readonly number[], bucket: Bucket, timeZone?: string): string[] {
  const formatter = new Intl.DateTimeFormat(undefined, {
    timeZone, month: '2-digit', day: '2-digit',
    ...(bucket === 'hour' && { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  });
  const labels = times.map(ms => formatTime(ms, formatter));
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const label of labels) {
    if (seen.has(label)) repeated.add(label);
    seen.add(label);
  }
  return labels.map((label, i) => repeated.has(label) ? bucketTime(times[i], timeZone) : label);
}

export function usageRate(count: number, requests: number): number | null {
  return requests > 0 ? count / requests : null;
}

/** attemptMetrics 汇总各次尝试的 Token，未上报的计数不计入总量，也不计入已上报请求数。 */
export function attemptMetrics(attempts: readonly ExecutionAttempt[]): TokenMetrics {
  const tokens = {
    input: 0, output: 0, reasoning: 0, cache_read: 0, cache_write: 0,
    input_reported: 0, output_reported: 0, reasoning_reported: 0, cache_read_reported: 0, cache_write_reported: 0,
  };
  for (const attempt of attempts) {
    for (const field of tokenFields) {
      const count = attempt[`${field}_tokens`];
      if (count == null) continue;
      tokens[field] += count;
      tokens[`${field}_reported`] += 1;
    }
  }
  return { requests: attempts.length, tokens };
}

/** attemptFilters 只在各次尝试的取值一致时预填，混用多个模型时留空。 */
export function attemptFilters(attempts: readonly ExecutionAttempt[]): UsageFilters {
  const shared = (field: 'provider' | 'model'): string | undefined => {
    const values = new Set(attempts.map(attempt => attempt[field]));
    return values.size === 1 ? attempts[0][field] : undefined;
  };
  return { provider: shared('provider'), model: shared('model') };
}

export function tokenMetric({ tokens, requests }: TokenMetrics, field: TokenField): {
  value: number | null;
  reported: number;
  partial: boolean;
} {
  const reported = tokens[`${field}_reported`];
  return { value: requests > 0 && reported === 0 ? null : tokens[field], reported, partial: reported < requests };
}

export function latency(ms: number | null): string {
  return ms === null ? '—' : `${ms.toLocaleString()} ms`;
}

import { getUsageStatistics, type ExecutionAttempt, type UsageBucketMetrics, type UsageQueryParams } from '../../api/logs';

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

export async function todayUsage(signal: AbortSignal): Promise<Map<string, number>> {
  const { models } = await getUsageStatistics(presetRange('today'), signal);
  const totals = new Map<string, number>();
  for (const { model, tokens } of models) {
    totals.set(model, (totals.get(model) ?? 0) + tokens.input + tokens.output);
  }
  return totals;
}

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });

/** cacheHitRate 只累计上报缓存读取的请求或模型行，输入已包含缓存读取。 */
export function cacheHitRate(rows: readonly (ExecutionAttempt | TokenMetrics)[]): string | null {
  let input = 0;
  let read = 0;
  let reported = false;
  for (const row of rows) {
    if ('tokens' in row) {
      if (!row.tokens.cache_read_reported) continue;
      input += row.tokens.input;
      read += row.tokens.cache_read;
    } else {
      if (row.cache_read_tokens == null || row.input_tokens == null) continue;
      input += row.input_tokens;
      read += row.cache_read_tokens;
    }
    reported = true;
  }
  if (!reported) return null;
  return input > 0 ? percent.format(read / input) : read === 0 ? percent.format(0) : '—';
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
  return ms === null ? '—' : `${Math.round(ms).toLocaleString()} ms`;
}

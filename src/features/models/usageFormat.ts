import { getUsageStatistics, type ExecutionAttempt, type UsageBucketMetrics, type UsageQueryParams } from '@/api/logs';

export type UsagePreset = 'today' | '7d' | '30d' | '90d' | '1y' | 'custom';
export type Bucket = UsageQueryParams['bucket'];
export const tokenFields = ['input', 'output', 'reasoning', 'cache_read', 'cache_write'] as const;
export type TokenField = typeof tokenFields[number];
export type TokenMetrics = Pick<UsageBucketMetrics, 'requests' | 'tokens'>;

export const usageFilterFields = ['plugin', 'provider', 'model', 'instance', 'user', 'chat'] as const;
export type UsageFilterField = typeof usageFilterFields[number];
export type UsageFilters = Pick<UsageQueryParams, UsageFilterField>;

export function presetRange(preset: Exclude<UsagePreset, 'custom'>, now = new Date()): UsageQueryParams {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  switch (preset) {
    case 'today':
      return { from: start.getTime(), to: now.getTime(), bucket: 'hour' };
    case '7d':
      start.setDate(start.getDate() - 6);
      return { from: start.getTime(), to: now.getTime(), bucket: 'day' };
    case '30d':
      start.setDate(start.getDate() - 29);
      return { from: start.getTime(), to: now.getTime(), bucket: 'day' };
    case '90d':
      start.setDate(start.getDate() - 89);
      return { from: start.getTime(), to: now.getTime(), bucket: 'day' };
    case '1y': {
      const monthStart = new Date(now.getFullYear(), now.getMonth() - 11, 1, 0, 0, 0, 0);
      return { from: monthStart.getTime(), to: now.getTime(), bucket: 'month' };
    }
  }
}

export function localDateTime(ms: number): string {
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function customRange(start: string, end: string, bucket?: Bucket): UsageQueryParams | null {
  const from = Date.parse(start);
  const to = Date.parse(end);
  if (!(from >= 0 && from < to)) return null;
  const span = to - from;
  const fallback: Bucket = span <= 24 * 60 * 60_000 ? 'hour' : span <= 120 * 24 * 60 * 60_000 ? 'day' : 'month';
  return { from, to, bucket: bucket ?? fallback };
}

function formatTime(ms: number, formatter: Intl.DateTimeFormat): string {
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? '—' : formatter.format(date);
}

export function bucketTime(ms: number, bucket: Bucket = 'hour', timeZone?: string): string {
  if (bucket === 'month') {
    return formatTime(ms, new Intl.DateTimeFormat(undefined, { timeZone, year: 'numeric', month: '2-digit' }));
  }
  if (bucket === 'day') {
    return formatTime(ms, new Intl.DateTimeFormat(undefined, { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }));
  }
  return formatTime(ms, new Intl.DateTimeFormat(undefined, {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset',
  }));
}

export function bucketLabels(times: readonly number[], bucket: Bucket, timeZone?: string): string[] {
  if (bucket === 'month') {
    const formatter = new Intl.DateTimeFormat(undefined, { timeZone, year: 'numeric', month: '2-digit' });
    return times.map(ms => formatTime(ms, formatter));
  }
  const formatter = new Intl.DateTimeFormat(undefined, {
    timeZone,
    ...(bucket === 'hour'
      ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
      : { month: '2-digit', day: '2-digit' }),
  });
  const labels = times.map(ms => formatTime(ms, formatter));
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const label of labels) {
    if (seen.has(label)) repeated.add(label);
    seen.add(label);
  }
  if (repeated.size === 0) return labels;
  const disambiguate = new Intl.DateTimeFormat(undefined, {
    timeZone,
    ...(bucket === 'hour'
      ? { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
      : { year: 'numeric', month: '2-digit', day: '2-digit' }),
  });
  return labels.map((label, i) => (repeated.has(label) ? formatTime(times[i], disambiguate) : label));
}

export function usageRate(count: number, requests: number): number | null {
  return requests > 0 ? count / requests : null;
}

/** compactNumber 将大额 Token 数压缩为易读单位（K / M / B），便于 Hero 看板扫读。 */
export function compactNumber(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '')}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return Math.round(value).toLocaleString();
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
  if (ms === null) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2).replace(/\.?0+$/, '')} s`;
  return `${Math.round(ms).toLocaleString()} ms`;
}

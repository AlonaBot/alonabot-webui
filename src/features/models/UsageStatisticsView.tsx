import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChartColumn, RefreshCw } from 'lucide-react';
import { useState, type JSX } from 'react';
import { getUsageStatistics, type UsageBucketMetrics, type UsageModelItem, type UsageStatisticsResponse } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { EmptyState, LoadingRows } from '../../ui/EmptyState';
import { Input } from '../../ui/Input';
import { ModelDistribution, TokenTrend } from './UsageCharts';
import {
  cacheHitRate, customRange, latency, localDateTime, presetRange, tokenMetric, usageFilterFields, usageRate,
  type Bucket, type TokenField, type TokenMetrics, type UsageFilters, type UsagePreset,
} from './usageFormat';

const usagePanel = 'rounded-[var(--radius-lg)] border border-[var(--color-line)] bg-[var(--color-surface)] p-4';
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });

function rate(count: number, requests: number): string {
  const ratio = usageRate(count, requests);
  return ratio === null ? '—' : percent.format(ratio);
}

/** Tokens 显示一项 Token 数，全部未上报时显示未知，部分上报时注明覆盖的请求数。 */
export function Tokens({ metrics, field }: { metrics: TokenMetrics; field: TokenField }): JSX.Element {
  const ui = useUI();
  const { value, reported, partial } = tokenMetric(metrics, field);
  return <span>
    {value?.toLocaleString() ?? ui.executionUnknown}
    {partial && <span className="block text-xs font-normal text-[var(--color-ink-muted)]">
      {ui.usageCoverage.replace('{count}', String(reported)).replace('{total}', String(metrics.requests))}
    </span>}
  </span>;
}

/** TokenCards 显示输入与输出总量及其子项，未知与 0 分开，部分上报时注明覆盖的请求数。 */
function TokenCards({ metrics, hitRate }: { metrics: TokenMetrics; hitRate?: string | null }): JSX.Element {
  const ui = useUI();
  return (
    <dl className="grid gap-3 tabular-nums @md:grid-cols-2">
      {(['input', 'output'] as const).map(field => (
        <div key={field} className={usagePanel}>
          <dt className="text-xs text-[var(--color-ink-muted)]">{field === 'input' ? ui.executionInput : ui.executionOutput}</dt>
          <dd className="mt-1 text-xl font-semibold"><Tokens metrics={metrics} field={field} /></dd>
          <dd className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
            {field === 'input' ? <>
              <span>{ui.usageRead} · <Tokens metrics={metrics} field="cache_read" /></span>
              {hitRate !== undefined && <span>{ui.cacheHitRate} · {hitRate ?? ui.cacheUnreported}</span>}
              {metrics.tokens.cache_write_reported > 0 && <span>{ui.usageWrite} · <Tokens metrics={metrics} field="cache_write" /></span>}
            </> : <span>{ui.usageReasoning} · <Tokens metrics={metrics} field="reasoning" /></span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Summary({ totals, models }: UsageStatisticsResponse): JSX.Element {
  const ui = useUI();
  const metrics = [
    [ui.usageRequests, totals.requests.toLocaleString()],
    [ui.usageSuccess, rate(totals.succeeded, totals.requests)],
    [ui.usageFallback, rate(totals.fallbacks, totals.requests)],
    [ui.usageLimits, `${totals.rate_limited} / ${totals.cooldowns}`],
    [ui.usageFirst, totals.first_delta_ms === null ? ui.usageNoSamples : latency(totals.first_delta_ms)],
    [ui.usageDuration, totals.duration_ms === null ? ui.usageNoSamples : latency(totals.duration_ms)],
  ];
  return <>
    <dl className="grid grid-cols-2 gap-3 tabular-nums @lg:grid-cols-3">
      {metrics.map(([label, value]) => <div className={usagePanel} key={label}>
        <dt className="text-xs text-[var(--color-ink-muted)]">{label}</dt>
        <dd className="mt-1 text-lg font-semibold">{value}</dd>
      </div>)}
    </dl>
    <TokenCards metrics={totals} hitRate={cacheHitRate(models)} />
  </>;
}

interface MetricRow {
  label: string;
  metrics: UsageBucketMetrics;
  select?: () => void;
}

function MetricsTable({ title, rows, keys = false, models = false }: { models?: boolean; title: string; rows: MetricRow[]; keys?: boolean }): JSX.Element {
  const ui = useUI();
  const columns = [title, ui.usageRequests, ui.usageSuccess, keys ? ui.usageLimits : ui.usageFallback,
    ui.usageDuration, ...(keys ? [ui.usageFirst] : [ui.executionInput, ui.executionOutput]), ...(models ? [ui.cacheHitRate] : [])];
  if (!rows.length) return <EmptyState title={ui.usageEmpty} />;
  return (
    <table aria-label={title} className="block w-full table-fixed text-xs tabular-nums @2xl:table">
      <thead className="hidden text-[var(--color-ink-muted)] @2xl:table-header-group"><tr>
        {columns.map(label => <th key={label} scope="col" className="px-2 py-3 text-right font-medium first:w-1/4 first:text-left">{label}</th>)}
      </tr></thead>
      <tbody className="block @2xl:table-row-group">
        {rows.map(({ label, metrics: m, select }, index) => (
          <tr key={`${index}:${label}`} className="grid grid-cols-2 gap-3 border-t border-[var(--color-line)] py-3 @2xl:table-row">
            <th scope="row" className="col-span-full text-left font-medium @2xl:p-2">
              {select ? <button type="button" className="cursor-pointer text-left text-[var(--color-accent-strong)] hover:underline" onClick={select}>{label}</button> : label}
            </th>
            {[m.requests.toLocaleString(), rate(m.succeeded, m.requests), keys ? `${m.rate_limited} / ${m.cooldowns}` : rate(m.fallbacks, m.requests),
              latency(m.duration_ms), ...(keys ? [latency(m.first_delta_ms)] : [<Tokens key="input" metrics={m} field="input" />, <Tokens key="output" metrics={m} field="output" />]),
              ...(models ? [cacheHitRate([m]) ?? ui.cacheUnreported] : [])]
              .map((value, i) => <td key={columns[i + 1]} className="@2xl:p-2 @2xl:text-right">
                <span className="block text-[var(--color-ink-muted)] @2xl:hidden">{columns[i + 1]}</span>{value}
              </td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Rankings({ data }: { data: UsageStatisticsResponse }): JSX.Element {
  const ui = useUI();
  const [tab, setTab] = useState<'users' | 'chats' | 'plugins' | 'keys'>('users');
  const titles = { users: ui.usageUsers, chats: ui.usageChats, plugins: ui.usagePlugins, keys: ui.usageKeys };
  const rows = data[tab].map(metrics => {
    let label: string;
    if ('key_id' in metrics) label = `${metrics.provider} / ${metrics.key_id}`;
    else if ('plugin_id' in metrics) label = metrics.plugin_id;
    else {
      const id = 'user_id' in metrics ? metrics.user_id : metrics.chat_id;
      label = [metrics.instance_id, id || ui.usageBackground].filter(Boolean).join(' / ');
    }
    return { metrics, label };
  }).sort((a, b) => b.metrics.requests - a.metrics.requests);
  return <section className={usagePanel}>
    <div className="mb-3 flex flex-wrap gap-1">
      {(['users', 'chats', 'plugins', 'keys'] as const).map(key => (
        <Button key={key} size="sm" variant={tab === key ? 'soft' : 'ghost'} aria-pressed={tab === key} onClick={() => setTab(key)}>{titles[key]}</Button>
      ))}
    </div>
    <MetricsTable rows={rows} title={tab === 'keys' ? ui.usageKey : titles[tab]} keys={tab === 'keys'} />
  </section>;
}

function UsageResults({ data, bucket, select }: {
  data: UsageStatisticsResponse;
  bucket: Bucket;
  select: (model: UsageModelItem) => void;
}): JSX.Element {
  const ui = useUI();
  if (!data.totals.requests) return <EmptyState icon={<ChartColumn />} title={ui.usageEmpty} description={ui.usageHint} />;
  const models = [...data.models].sort((a, b) => b.requests - a.requests);
  return <>
    <Summary {...data} />
    <section className={usagePanel}>
      <div className="grid gap-5 @2xl:grid-cols-[3fr_2fr]">
        <div className="min-w-0">
          {data.trend.length ? <TokenTrend points={data.trend} bucket={bucket} /> : <EmptyState title={ui.usageEmpty} />}
          <p className="text-xs text-[var(--color-ink-muted)]">{ui.usageParts}</p>
        </div>
        <div className="min-w-0">
          <h3 className="mb-3 text-sm font-semibold">{ui.usageModels} · {ui.usageRequests}</h3>
          {models.length > 0 && <ModelDistribution models={models} select={select} />}
        </div>
      </div>
      <div className="mt-4">
        <MetricsTable models title={ui.usageModels} rows={models.map(metrics => ({
          label: `${metrics.provider} / ${metrics.model}`, metrics, select: () => select(metrics),
        }))} />
      </div>
    </section>
    <Rankings data={data} />
  </>;
}

export function UsageStatisticsView(): JSX.Element {
  const ui = useUI();
  const [preset, setPreset] = useState<UsagePreset>('today');
  const [start, setStart] = useState(() => localDateTime(presetRange('today').from));
  const [end, setEnd] = useState(() => localDateTime(Date.now()));
  const [granularity, setGranularity] = useState<Bucket>();
  const [filters, setFilters] = useState<UsageFilters>({});
  const [draft, setDraft] = useState<UsageFilters>({});
  function apply(next: UsageFilters): void {
    setFilters(next);
    setDraft(next);
  }
  const range = preset === 'custom' ? customRange(start, end, granularity) : presetRange(preset);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const query = useQuery({
    queryKey: ['usage-statistics', preset, preset === 'custom' ? range : range?.from, timezone, filters],
    enabled: range !== null,
    throwOnError: false,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      if (!range) throw new Error(ui.usageInvalid);
      const currentRange = preset === 'custom' ? range : presetRange(preset);
      const stats = await getUsageStatistics({ ...currentRange, timezone, ...filters }, signal);
      return { stats, bucket: currentRange.bucket };
    },
  });
  const data = query.data?.stats;
  const activeBucket = query.data?.bucket ?? range?.bucket ?? 'hour';
  const labels = { plugin: ui.usagePlugin, provider: ui.modelProvider, model: ui.sectionModel,
    instance: ui.usageInstance, user: ui.usageUser, chat: ui.usageChat };
  const suggestions = {
    plugin: data?.plugins.map(row => row.plugin_id), provider: data?.models.map(row => row.provider),
    model: data?.models.map(row => row.model), instance: [...(data?.users ?? []), ...(data?.chats ?? [])].map(row => row.instance_id),
    user: data?.users.map(row => row.user_id), chat: data?.chats.map(row => row.chat_id),
  };
  const presets = { today: ui.usageToday, week: ui.usageWeek, custom: ui.usageCustom };
  return (
    <div className="@container space-y-3 text-[var(--color-ink)] [overflow-wrap:anywhere]">
      <section className={usagePanel}>
        <div className="flex flex-wrap items-center gap-1">
          {(['today', 'week', 'custom'] as const).map(key => (
            <Button key={key} size="sm" variant={preset === key ? 'soft' : 'ghost'} aria-pressed={preset === key}
              onClick={() => setPreset(key)}>{presets[key]}</Button>
          ))}
          <span className="ml-auto px-2 text-xs text-[var(--color-ink-muted)]">{timezone}</span>
          <Button size="sm" icon={<RefreshCw size={14} />} disabled={!range || query.isFetching} onClick={() => void query.refetch()}>{ui.refresh}</Button>
        </div>
        {preset === 'custom' && <div className="mt-3 flex flex-wrap items-end gap-2 text-xs">
          <label className="min-w-0">{ui.usageFrom}<Input type="datetime-local" value={start} onChange={e => { setStart(e.target.value); setGranularity(undefined); }} /></label>
          <label className="min-w-0">{ui.usageTo}<Input type="datetime-local" value={end} onChange={e => { setEnd(e.target.value); setGranularity(undefined); }} /></label>
          {(['hour', 'day'] as const).map(unit => <Button key={unit} size="sm" variant={range?.bucket === unit ? 'soft' : 'ghost'}
            aria-pressed={range?.bucket === unit} onClick={() => setGranularity(unit)}>{unit === 'hour' ? ui.usageHour : ui.usageDay}</Button>)}
          {!range && <p role="alert" className="text-[var(--color-danger)]">{ui.usageInvalid}</p>}
        </div>}
        <form className="mt-3 grid grid-cols-2 items-end gap-2 @lg:grid-cols-3"
          onSubmit={event => {
            event.preventDefault();
            apply(draft);
          }}>
          {usageFilterFields.map(field => <label key={field} className="min-w-0 text-xs text-[var(--color-ink-muted)]">
            {labels[field]}
            <Input className="mt-1" size="sm" name={field} type="search" list={`usage-${field}`} value={draft[field] ?? ''}
              onChange={event => setDraft({ ...draft, [field]: event.target.value })} />
            <datalist id={`usage-${field}`}>
              {Array.from(new Set(suggestions[field])).filter(Boolean).map(value => <option key={value} value={value} />)}
            </datalist>
          </label>)}
          <div className="col-span-full flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => apply({})}>{ui.usageClear}</Button>
            <Button type="submit" size="sm" variant="primary">{ui.usageFilter}</Button>
          </div>
        </form>
      </section>
      {range && (query.isError ? <EmptyState tone="error" title={ui.usageError} description={query.error.message}
        action={<Button onClick={() => void query.refetch()}>{ui.retry}</Button>} />
        : data ? (
          <div className={cn('space-y-3 transition-opacity duration-200', query.isPlaceholderData && 'opacity-65')} data-refreshing={query.isFetching || undefined}>
            <UsageResults data={data} bucket={activeBucket} select={({ provider, model }) => apply({ ...filters, provider, model })} />
          </div>
        ) : <LoadingRows height={110} />)}
    </div>
  );
}

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Activity, ChartColumn, Clock, Coins, ShieldAlert, Zap } from 'lucide-react';
import { useMemo, useRef, useState, type JSX } from 'react';
import { listChats } from '@/api/conversations';
import { getUsageStatistics, type UsageBucketMetrics, type UsageStatisticsResponse } from '@/api/logs';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { installed, usePackages } from '@/queries/packages';
import { useInstances } from '@/queries/plugins';
import { usePluginConfig } from '@/queries/resources';
import { Button } from '@/ui/Button';
import { EmptyState, LoadingRows } from '@/ui/EmptyState';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { TabBar } from '@/ui/Tabs';
import { packageName } from '@/features/plugins/usePackageActions';
import { useUsers } from '@/features/users/users';
import { editingConfig, parseModels, parseProviders } from './modelConfig';
import { ModelDistribution, TokenTrend } from './UsageCharts';
import { UsageFilterBar, type UsageFilterOptions } from './UsageFilterBar';
import {
  cacheHitRate, compactNumber, customRange, latency, localDateTime, presetRange, tokenMetric, usageRate,
  type Bucket, type TokenField, type TokenMetrics, type UsageFilterField, type UsageFilters, type UsagePreset,
} from './usageFormat';

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });

function rate(count: number, requests: number): string {
  const ratio = usageRate(count, requests);
  return ratio === null ? '—' : percent.format(ratio);
}

/** 从带平台前缀的标识（如 telegram:10086 或 onebot11:group:88888）中提取原始维度 ID。 */
function stripPrefix(raw: string): string {
  const idx = raw.lastIndexOf(':');
  return idx >= 0 ? raw.slice(idx + 1) : raw;
}

/** Tokens 显示一项 Token 数，全部未上报时显示未知，部分上报时注明覆盖的请求数。 */
export function Tokens({ metrics, field, compact = false }: {
  metrics: TokenMetrics;
  field: TokenField;
  compact?: boolean;
}): JSX.Element {
  const ui = useUI();
  const { value, reported, partial } = tokenMetric(metrics, field);
  const exact = value?.toLocaleString() ?? ui.executionUnknown;
  const shown = value === null ? ui.executionUnknown : compact ? compactNumber(value) : exact;
  return (
    <span title={value !== null && compact ? exact : undefined}>
      {shown}
      {partial && (
        <span className="block text-[11px] font-normal text-[var(--color-ink-muted)]">
          {ui.usageCoverage.replace('{count}', String(reported)).replace('{total}', String(metrics.requests))}
        </span>
      )}
    </span>
  );
}

function HeroCards({ totals, models }: UsageStatisticsResponse): JSX.Element {
  const ui = useUI();
  const input = tokenMetric(totals, 'input');
  const output = tokenMetric(totals, 'output');
  const totalTokens = input.value === null && output.value === null ? null : (input.value ?? 0) + (output.value ?? 0);
  const inputShare = totalTokens && input.value !== null ? Math.round((input.value / totalTokens) * 100) : 0;
  const outputShare = totalTokens ? 100 - inputShare : 0;
  const hitRate = cacheHitRate(models);

  const successRatio = usageRate(totals.succeeded, totals.requests);
  const hasLimits = totals.rate_limited > 0 || totals.cooldowns > 0;
  const healthTone = successRatio !== null && successRatio < 0.9 ? 'danger' : hasLimits || (successRatio !== null && successRatio < 0.98) ? 'warning' : 'success';

  const successBadgeClass =
    healthTone === 'danger'
      ? 'border-[color-mix(in_srgb,var(--color-danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_11%,transparent)] text-[var(--color-danger)]'
      : healthTone === 'warning'
        ? 'border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_12%,transparent)] text-[var(--color-warning-ink)]'
        : 'border-[color-mix(in_srgb,var(--color-success)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-success)_10%,transparent)] text-[var(--color-success)]';

  return (
    <div className="grid grid-cols-1 gap-3 tabular-nums @lg:grid-cols-12">
      <SpotlightCard glowTone="accent" className="p-4 @lg:col-span-5" contentClassName="flex h-full flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)]">
              <Coins size={14} className="text-[var(--color-accent)]" aria-hidden="true" />
              <span>{ui.usageTotalTokens}</span>
            </div>
            <div
              className="mt-1.5 font-mono text-3xl font-bold tracking-tight text-[var(--color-ink)]"
              title={totalTokens !== null ? totalTokens.toLocaleString() : undefined}
            >
              {totalTokens !== null ? compactNumber(totalTokens) : ui.executionUnknown}
            </div>
          </div>
          {hitRate && (
            <span className="inline-flex items-center rounded-full border border-[color-mix(in_srgb,var(--color-success)_30%,transparent)] bg-[color-mix(in_srgb,var(--color-success)_10%,transparent)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--color-success)]">
              {ui.cacheHitRate} {hitRate}
            </span>
          )}
        </div>

        {totalTokens !== null && totalTokens > 0 && (
          <div className="flex h-1.5 overflow-hidden rounded-full bg-[var(--color-surface-2)]">
            <div className="bg-[var(--color-chart-1)]" style={{ width: `${inputShare}%` }} />
            <div className="bg-[var(--color-chart-2)]" style={{ width: `${outputShare}%` }} />
          </div>
        )}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs @sm:grid-cols-4">
          <div>
            <dt className="flex items-center gap-1 text-[var(--color-ink-muted)]">
              <span className="size-1.5 rounded-full bg-[var(--color-chart-1)]" />
              {ui.executionInput}
            </dt>
            <dd className="mt-0.5 font-mono font-semibold text-[var(--color-ink)]"><Tokens metrics={totals} field="input" compact /></dd>
          </div>
          <div>
            <dt className="flex items-center gap-1 text-[var(--color-ink-muted)]">
              <span className="size-1.5 rounded-full bg-[var(--color-chart-2)]" />
              {ui.executionOutput}
            </dt>
            <dd className="mt-0.5 font-mono font-semibold text-[var(--color-ink)]"><Tokens metrics={totals} field="output" compact /></dd>
          </div>
          <div>
            <dt className="text-[var(--color-ink-muted)]">{ui.usageRead}</dt>
            <dd className="mt-0.5 font-mono font-medium text-[var(--color-ink)]"><Tokens metrics={totals} field="cache_read" compact /></dd>
          </div>
          <div>
            <dt className="text-[var(--color-ink-muted)]">{ui.usageReasoning}</dt>
            <dd className="mt-0.5 font-mono font-medium text-[var(--color-ink)]"><Tokens metrics={totals} field="reasoning" compact /></dd>
          </div>
          {totals.tokens.cache_write_reported > 0 && (
            <div>
              <dt className="text-[var(--color-ink-muted)]">{ui.usageWrite}</dt>
              <dd className="mt-0.5 font-mono font-medium text-[var(--color-ink)]"><Tokens metrics={totals} field="cache_write" compact /></dd>
            </div>
          )}
        </dl>
      </SpotlightCard>

      <SpotlightCard glowTone={healthTone} className="p-4 @lg:col-span-4" contentClassName="flex h-full flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)]">
              <Activity size={14} className="text-[var(--color-success)]" aria-hidden="true" />
              <span>{ui.usageRequestsHealth}</span>
            </div>
            <div className="mt-1.5 font-mono text-3xl font-bold tracking-tight text-[var(--color-ink)]">
              {totals.requests.toLocaleString()}
            </div>
          </div>
          <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium', successBadgeClass)}>
            {ui.usageSuccess} {rate(totals.succeeded, totals.requests)}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--color-surface-2)]/65 p-2.5 text-xs">
          <div>
            <dt className="text-[var(--color-ink-muted)]">{ui.usageFallback}</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-[var(--color-ink)]">
              {rate(totals.fallbacks, totals.requests)}
            </dd>
          </div>
          <div>
            <dt className="flex items-center gap-1 text-[var(--color-ink-muted)]">
              {hasLimits && <ShieldAlert size={12} className="text-[var(--color-warning)]" aria-hidden="true" />}
              {ui.usageLimits}
            </dt>
            <dd className={cn('mt-0.5 font-mono text-sm font-semibold', hasLimits ? 'text-[var(--color-warning-ink)]' : 'text-[var(--color-ink)]')}>
              {totals.rate_limited} / {totals.cooldowns}
            </dd>
          </div>
        </dl>
      </SpotlightCard>

      <SpotlightCard glowTone="indigo" className="p-4 @lg:col-span-3" contentClassName="flex h-full flex-col justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)]">
          <Clock size={14} className="text-[var(--color-chart-2)]" aria-hidden="true" />
          <span>{ui.usageLatency}</span>
        </div>
        <dl className="grid grid-cols-2 gap-2.5 @lg:grid-cols-1">
          <div className="rounded-xl bg-[var(--color-surface-2)]/65 px-3 py-2">
            <dt className="flex items-center gap-1 text-[11px] text-[var(--color-ink-muted)]">
              <Zap size={11} className="text-[var(--color-accent)]" aria-hidden="true" />
              {ui.usageFirst}
            </dt>
            <dd className="mt-0.5 font-mono text-lg font-semibold text-[var(--color-ink)]">
              {totals.first_delta_ms === null ? ui.usageNoSamples : latency(totals.first_delta_ms)}
            </dd>
          </div>
          <div className="rounded-xl bg-[var(--color-surface-2)]/65 px-3 py-2">
            <dt className="text-[11px] text-[var(--color-ink-muted)]">{ui.usageDuration}</dt>
            <dd className="mt-0.5 font-mono text-lg font-semibold text-[var(--color-ink)]">
              {totals.duration_ms === null ? ui.usageNoSamples : latency(totals.duration_ms)}
            </dd>
          </div>
        </dl>
      </SpotlightCard>
    </div>
  );
}

interface MetricRow {
  readonly key: string;
  readonly label: string;
  readonly sublabel?: string;
  readonly metrics: UsageBucketMetrics;
  readonly select?: () => void;
}

function MetricsTable({
  title,
  rows,
  totalRequests,
  keys = false,
  models = false,
}: {
  title: string;
  rows: readonly MetricRow[];
  totalRequests: number;
  keys?: boolean;
  models?: boolean;
}): JSX.Element {
  const ui = useUI();
  const safeTotal = totalRequests > 0 ? totalRequests : 1;
  const columns = [
    title,
    ui.usageRequests,
    ui.usageSuccess,
    keys ? ui.usageLimits : ui.usageFallback,
    ui.usageDuration,
    ...(keys ? [ui.usageFirst] : [ui.executionInput, ui.executionOutput]),
    ...(models ? [ui.cacheHitRate] : []),
  ];

  if (!rows.length) return <EmptyState title={ui.usageEmpty} />;

  return (
    <div className="overflow-x-auto">
      <table aria-label={title} className="block w-full text-xs tabular-nums @2xl:table">
        <thead className="hidden text-[var(--color-ink-muted)] @2xl:table-header-group">
          <tr>
            {columns.map(label => (
              <th key={label} scope="col" className="px-2.5 py-2.5 text-right font-medium first:w-[28%] first:text-left">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="block @2xl:table-row-group">
          {rows.map(({ key, label, sublabel, metrics: m, select }) => {
            const share = Math.min(100, Math.round((m.requests / safeTotal) * 100));
            return (
              <tr
                key={key}
                className="grid grid-cols-2 gap-3 border-t border-[var(--color-line)]/75 py-3 transition-colors hover:bg-[var(--color-surface-2)]/45 @2xl:table-row"
              >
                <th scope="row" className="col-span-full text-left font-medium @2xl:px-2.5 @2xl:py-2.5">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-baseline gap-2">
                      {select ? (
                        <button
                          type="button"
                          onClick={select}
                          className="cursor-pointer truncate text-left font-medium text-[var(--color-accent-strong)] hover:underline"
                        >
                          {label}
                        </button>
                      ) : (
                        <span className="truncate font-medium text-[var(--color-ink)]">{label}</span>
                      )}
                      {sublabel && <span className="truncate font-mono text-[11px] font-normal text-[var(--color-ink-muted)]">{sublabel}</span>}
                    </div>
                    <div className="h-1 w-full max-w-[180px] overflow-hidden rounded-full bg-[var(--color-surface-2)]">
                      <div className="h-full rounded-full bg-[var(--color-accent)]/70" style={{ width: `${Math.max(share, 2)}%` }} />
                    </div>
                  </div>
                </th>
                {[
                  <span key="req" className="font-mono font-medium">{m.requests.toLocaleString()}</span>,
                  rate(m.succeeded, m.requests),
                  keys ? `${m.rate_limited} / ${m.cooldowns}` : rate(m.fallbacks, m.requests),
                  latency(m.duration_ms),
                  ...(keys
                    ? [latency(m.first_delta_ms)]
                    : [<Tokens key="input" metrics={m} field="input" compact />, <Tokens key="output" metrics={m} field="output" compact />]),
                  ...(models ? [cacheHitRate([m]) ?? ui.cacheUnreported] : []),
                ].map((value, i) => (
                  <td key={columns[i + 1]} className="@2xl:px-2.5 @2xl:py-2.5 @2xl:text-right">
                    <span className="block text-[11px] text-[var(--color-ink-muted)] @2xl:hidden">{columns[i + 1]}</span>
                    {value}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

type DetailTab = 'models' | 'users' | 'chats' | 'plugins' | 'keys';

function DetailBreakdown({
  data,
  pluginLabels,
  userLabels,
  chatLabels,
  onDrillDown,
}: {
  data: UsageStatisticsResponse;
  pluginLabels: ReadonlyMap<string, string>;
  userLabels: ReadonlyMap<string, string>;
  chatLabels: ReadonlyMap<string, string>;
  onDrillDown: (patch: Partial<UsageFilters>) => void;
}): JSX.Element {
  const ui = useUI();
  const [tab, setTab] = useState<DetailTab>('models');

  const rows: MetricRow[] = useMemo(() => {
    switch (tab) {
      case 'models':
        return [...data.models]
          .sort((a, b) => b.requests - a.requests)
          .map(metrics => ({
            key: `${metrics.provider}:${metrics.model}`,
            label: metrics.model,
            sublabel: metrics.provider,
            metrics,
            select: () => onDrillDown({ provider: metrics.provider, model: metrics.model }),
          }));
      case 'users':
        return [...data.users]
          .sort((a, b) => b.requests - a.requests)
          .map(metrics => {
            const friendly = metrics.user_id ? userLabels.get(metrics.user_id) : undefined;
            return {
              key: `${metrics.instance_id}:${metrics.user_id}`,
              label: friendly || metrics.user_id || ui.usageBackground,
              sublabel: [metrics.instance_id, friendly ? metrics.user_id : ''].filter(Boolean).join(' · ') || undefined,
              metrics,
              select: metrics.user_id
                ? () => onDrillDown({ instance: metrics.instance_id || undefined, user: metrics.user_id })
                : undefined,
            };
          });
      case 'chats':
        return [...data.chats]
          .sort((a, b) => b.requests - a.requests)
          .map(metrics => {
            const friendly = metrics.chat_id ? chatLabels.get(metrics.chat_id) : undefined;
            return {
              key: `${metrics.instance_id}:${metrics.chat_id}`,
              label: friendly || metrics.chat_id || ui.usageBackground,
              sublabel: [metrics.instance_id, friendly ? metrics.chat_id : ''].filter(Boolean).join(' · ') || undefined,
              metrics,
              select: metrics.chat_id
                ? () => onDrillDown({ instance: metrics.instance_id || undefined, chat: metrics.chat_id })
                : undefined,
            };
          });
      case 'plugins':
        return [...data.plugins]
          .sort((a, b) => b.requests - a.requests)
          .map(metrics => ({
            key: metrics.plugin_id,
            label: pluginLabels.get(metrics.plugin_id) ?? metrics.plugin_id,
            sublabel: pluginLabels.has(metrics.plugin_id) && pluginLabels.get(metrics.plugin_id) !== metrics.plugin_id ? metrics.plugin_id : undefined,
            metrics,
            select: metrics.plugin_id ? () => onDrillDown({ plugin: metrics.plugin_id }) : undefined,
          }));
      case 'keys':
        return [...data.keys]
          .sort((a, b) => b.requests - a.requests)
          .map(metrics => ({
            key: `${metrics.provider}:${metrics.key_id}`,
            label: metrics.key_id || '—',
            sublabel: metrics.provider,
            metrics,
          }));
    }
  }, [tab, data, pluginLabels, userLabels, chatLabels, onDrillDown, ui.usageBackground]);

  const titleByTab: Record<DetailTab, string> = {
    models: ui.usageModels,
    users: ui.usageUsers,
    chats: ui.usageChats,
    plugins: ui.usagePlugins,
    keys: ui.usageKey,
  };

  return (
    <SpotlightCard className="p-4" contentClassName="space-y-3">
      <TabBar
        variant="pill"
        value={tab}
        onValueChange={next => setTab(next as DetailTab)}
        items={[
          { value: 'models', label: ui.usageModels, count: data.models.length },
          { value: 'users', label: ui.usageUsers, count: data.users.length },
          { value: 'chats', label: ui.usageChats, count: data.chats.length },
          { value: 'plugins', label: ui.usagePlugins, count: data.plugins.length },
          { value: 'keys', label: ui.usageKeys, count: data.keys.length },
        ]}
      />
      <MetricsTable
        title={titleByTab[tab]}
        rows={rows}
        totalRequests={data.totals.requests}
        keys={tab === 'keys'}
        models={tab === 'models'}
      />
    </SpotlightCard>
  );
}

export function UsageStatisticsView({ agentID }: { agentID?: string } = {}): JSX.Element {
  const ui = useUI();
  const [preset, setPreset] = useState<UsagePreset>('30d');
  const [start, setStart] = useState(() => localDateTime(presetRange('30d').from));
  const [end, setEnd] = useState(() => localDateTime(Date.now()));
  const [granularity, setGranularity] = useState<Bucket>();
  const [filters, setFilters] = useState<UsageFilters>({});

  // 合并系统目录数据源（仅用于提供候选下拉项，失败静默降级）。
  const packagesQuery = usePackages();
  const agentConfigQuery = usePluginConfig(agentID ?? '', Boolean(agentID));
  const instancesQuery = useInstances();
  const usersQuery = useUsers({ throwOnError: false });
  const chatsQuery = useQuery({ queryKey: ['chats'], queryFn: listChats, throwOnError: false });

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
  const activeBucket = query.data?.bucket ?? range?.bucket ?? 'day';

  // 缓存历次查询中见过的维度值，避免选中某一筛选后其余候选项从下拉中消失。
  const seenRef = useRef({
    providers: new Set<string>(),
    modelsByProvider: new Map<string, Set<string>>(),
    plugins: new Set<string>(),
    instances: new Set<string>(),
    users: new Set<string>(),
    chats: new Set<string>(),
  });
  if (data) {
    for (const row of data.models) {
      if (row.provider) seenRef.current.providers.add(row.provider);
      if (row.model) {
        const key = row.provider || '';
        const bucketSet = seenRef.current.modelsByProvider.get(key) ?? new Set<string>();
        bucketSet.add(row.model);
        seenRef.current.modelsByProvider.set(key, bucketSet);
      }
    }
    for (const row of data.plugins) if (row.plugin_id) seenRef.current.plugins.add(row.plugin_id);
    for (const row of data.users) {
      if (row.instance_id) seenRef.current.instances.add(row.instance_id);
      if (row.user_id) seenRef.current.users.add(row.user_id);
    }
    for (const row of data.chats) {
      if (row.instance_id) seenRef.current.instances.add(row.instance_id);
      if (row.chat_id) seenRef.current.chats.add(row.chat_id);
    }
  }

  const pluginLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const pkg of installed(packagesQuery.data)) {
      map.set(pkg.ID, packageName(pkg));
    }
    return map;
  }, [packagesQuery.data]);

  const userLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const user of usersQuery.data ?? []) {
      const id = stripPrefix(user.user);
      if (user.display_name) map.set(id, user.display_name);
    }
    return map;
  }, [usersQuery.data]);

  const chatLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const chat of chatsQuery.data ?? []) {
      const id = stripPrefix(chat.session);
      if (chat.title) map.set(id, chat.title);
    }
    return map;
  }, [chatsQuery.data]);

  const configuredProviders = useMemo(() => {
    if (!agentConfigQuery.data) return [];
    return parseProviders(editingConfig(agentConfigQuery.data));
  }, [agentConfigQuery.data]);

  const configuredModels = useMemo(() => {
    if (!agentConfigQuery.data) return [];
    return parseModels(editingConfig(agentConfigQuery.data));
  }, [agentConfigQuery.data]);

  const filterOptions: UsageFilterOptions = useMemo(() => {
    const providerSet = new Set<string>(seenRef.current.providers);
    for (const p of configuredProviders) if (p.name) providerSet.add(p.name);
    if (filters.provider) providerSet.add(filters.provider);

    const modelSet = new Set<string>();
    const selectedProvider = filters.provider;
    for (const [prov, set] of seenRef.current.modelsByProvider) {
      if (!selectedProvider || prov === selectedProvider) {
        for (const m of set) modelSet.add(m);
      }
    }
    for (const m of configuredModels) {
      if (!selectedProvider || m.provider === selectedProvider) {
        if (m.model) modelSet.add(m.model);
      }
    }
    if (filters.model) modelSet.add(filters.model);

    const pluginSet = new Set<string>(seenRef.current.plugins);
    for (const pkg of installed(packagesQuery.data)) pluginSet.add(pkg.ID);
    if (filters.plugin) pluginSet.add(filters.plugin);

    const instanceSet = new Set<string>(seenRef.current.instances);
    for (const inst of instancesQuery.data ?? []) instanceSet.add(inst.instance_id);
    if (filters.instance) instanceSet.add(filters.instance);

    const userMap = new Map<string, { label: string; description?: string }>();
    for (const u of usersQuery.data ?? []) {
      const id = stripPrefix(u.user);
      if (id) userMap.set(id, { label: u.display_name || id, description: u.display_name ? id : undefined });
    }
    for (const id of seenRef.current.users) {
      if (!userMap.has(id)) userMap.set(id, { label: id });
    }

    const chatMap = new Map<string, { label: string; description?: string }>();
    for (const c of chatsQuery.data ?? []) {
      const id = stripPrefix(c.session);
      if (id) chatMap.set(id, { label: c.title || id, description: c.title ? id : undefined });
    }
    for (const id of seenRef.current.chats) {
      if (!chatMap.has(id)) chatMap.set(id, { label: id });
    }

    return {
      providers: [...providerSet].sort().map(value => ({ value, label: value })),
      models: [...modelSet].sort().map(value => ({ value, label: value })),
      plugins: [...pluginSet].sort().map(value => ({ value, label: pluginLabels.get(value) ?? value })),
      instances: [...instanceSet].sort().map(value => ({ value, label: value })),
      users: [...userMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([value, meta]) => ({ value, ...meta })),
      chats: [...chatMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([value, meta]) => ({ value, ...meta })),
    };
  }, [configuredProviders, configuredModels, packagesQuery.data, instancesQuery.data, usersQuery.data, chatsQuery.data, pluginLabels, filters.provider, filters.model, filters.plugin, filters.instance, data]);

  const handleFilterChange = (patch: Partial<UsageFilters>): void => {
    setFilters(previous => {
      const next: UsageFilters = { ...previous, ...patch };
      // 切换提供商时，若当前已选模型不属于新提供商，则一并清除避免产生空查询。
      if ('provider' in patch && patch.provider && next.model) {
        const belongsToNew =
          seenRef.current.modelsByProvider.get(patch.provider)?.has(next.model) ||
          configuredModels.some(m => m.provider === patch.provider && m.model === next.model);
        if (!belongsToNew) next.model = undefined;
      }
      return next;
    });
  };

  const handleDrillDown = (patch: Partial<UsageFilters>): void => {
    setFilters(previous => ({ ...previous, ...patch }));
  };

  const labelFor = (field: UsageFilterField, value: string): string => {
    if (field === 'plugin') return pluginLabels.get(value) ?? value;
    if (field === 'user') return userLabels.get(value) ?? value;
    if (field === 'chat') return chatLabels.get(value) ?? value;
    return value;
  };

  const sortedModels = useMemo(() => [...(data?.models ?? [])].sort((a, b) => b.requests - a.requests), [data?.models]);

  return (
    <div className="@container space-y-3.5 text-[var(--color-ink)] [overflow-wrap:anywhere]">
      <UsageFilterBar
        preset={preset}
        onPresetChange={next => {
          setPreset(next);
          if (next === 'custom' && range) {
            setStart(localDateTime(range.from));
            setEnd(localDateTime(range.to));
            setGranularity(undefined);
          }
        }}
        start={start}
        end={end}
        onStartChange={value => {
          setStart(value);
          setGranularity(undefined);
        }}
        onEndChange={value => {
          setEnd(value);
          setGranularity(undefined);
        }}
        bucket={range?.bucket ?? 'day'}
        onBucketChange={setGranularity}
        rangeValid={range !== null}
        filters={filters}
        onFilterChange={handleFilterChange}
        onClearFilters={() => setFilters({})}
        onQuery={() => void query.refetch()}
        fetching={query.isFetching}
        options={filterOptions}
        labelFor={labelFor}
      />

      {range && (query.isError ? (
        <SpotlightCard className="p-6">
          <EmptyState
            tone="error"
            title={ui.usageError}
            description={query.error.message}
            action={<Button variant="primary" onClick={() => void query.refetch()}>{ui.retry}</Button>}
          />
        </SpotlightCard>
      ) : data ? (
        <div
          className={cn('space-y-3.5 transition-opacity duration-200', query.isPlaceholderData && 'opacity-65')}
          data-refreshing={query.isFetching || undefined}
        >
          {!data.totals.requests ? (
            <SpotlightCard className="p-8">
              <EmptyState icon={<ChartColumn />} title={ui.usageEmpty} description={ui.usageHint} />
            </SpotlightCard>
          ) : (
            <>
              <HeroCards {...data} />
              <div className="grid grid-cols-1 gap-3.5 @2xl:grid-cols-12">
                <SpotlightCard className="p-4 @2xl:col-span-7" contentClassName="h-full">
                  {data.trend.length ? (
                    <TokenTrend points={data.trend} bucket={activeBucket} />
                  ) : (
                    <EmptyState title={ui.usageEmpty} />
                  )}
                </SpotlightCard>
                <SpotlightCard className="p-4 @2xl:col-span-5" contentClassName="h-full">
                  {sortedModels.length > 0 ? (
                    <ModelDistribution
                      models={sortedModels}
                      totalRequests={data.totals.requests}
                      select={({ provider, model }) => handleDrillDown({ provider, model })}
                    />
                  ) : (
                    <EmptyState title={ui.usageEmpty} />
                  )}
                </SpotlightCard>
              </div>
              <DetailBreakdown
                data={data}
                pluginLabels={pluginLabels}
                userLabels={userLabels}
                chatLabels={chatLabels}
                onDrillDown={handleDrillDown}
              />
            </>
          )}
        </div>
      ) : (
        <LoadingRows height={120} />
      ))}
    </div>
  );
}

import { useMemo, useState, type JSX } from 'react';
import type { UsageModelItem, UsageTrendPoint } from '@/api/logs';
import { EChart, readThemeColors, useThemeVersion, type EChartOption } from '@/components/charts/EChart';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { bucketLabels, bucketTime, compactNumber, latency, tokenFields, tokenMetric, type Bucket } from './usageFormat';

export function TokenTrend({ points, bucket }: { points: UsageTrendPoint[]; bucket: Bucket }): JSX.Element {
  const ui = useUI();
  const [parts, setParts] = useState(false);
  const themeVersion = useThemeVersion();
  const palette = useMemo(() => readThemeColors(), [themeVersion]);
  const labels = useMemo(
    () => ({
      input: ui.executionInput,
      output: ui.executionOutput,
      reasoning: ui.usageReasoning,
      cache_read: ui.usageRead,
      cache_write: ui.usageWrite,
    }),
    [ui],
  );
  const colors = parts ? palette.series.slice(2) : palette.series.slice(0, 2);
  const fields = parts ? tokenFields.slice(2) : tokenFields.slice(0, 2);

  const option = useMemo<EChartOption>(() => {
    const xLabels = bucketLabels(points.map(point => point.from), bucket);
    return {
      color: colors,
      grid: { top: 14, bottom: 26, left: 6, right: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: xLabels,
        axisTick: { show: false },
        axisLabel: { color: palette.muted, fontSize: palette.fontSize, hideOverlap: true },
        axisLine: { lineStyle: { color: palette.line } },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        axisLabel: {
          color: palette.muted,
          fontSize: palette.fontSize,
          formatter: (value: number) => compactNumber(value),
        },
        splitLine: { lineStyle: { color: palette.line, type: 'dashed' } },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        confine: true,
        renderMode: 'richText',
        backgroundColor: palette.surface,
        borderColor: palette.line,
        textStyle: { color: palette.ink, fontSize: palette.fontSize },
        formatter(params) {
          const point = points[(Array.isArray(params) ? params[0] : params).dataIndex];
          return [
            bucketTime(point.from, bucket),
            `${ui.usageRequests}: ${point.requests.toLocaleString()}`,
            ...tokenFields.map(field => {
              const { value, reported } = tokenMetric(point, field);
              return `${labels[field]}: ${value?.toLocaleString() ?? ui.executionUnknown} (${reported}/${point.requests})`;
            }),
            `${ui.usageFirst}: ${latency(point.first_delta_ms)}`,
            `${ui.usageDuration}: ${latency(point.duration_ms)}`,
          ].join('\n');
        },
      },
      series: fields.map((field, index) => ({
        type: 'bar',
        stack: parts ? undefined : 'tokens',
        name: labels[field],
        barMaxWidth: 28,
        itemStyle: {
          borderRadius: parts || index === fields.length - 1 ? [5, 5, 0, 0] : [0, 0, 0, 0],
        },
        data: points.map(point => tokenMetric(point, field).value ?? '-'),
      })),
    };
  }, [points, bucket, parts, palette, labels, colors, fields, ui]);

  return (
    <section className="flex h-full min-w-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-ink)]">{ui.usageTrend}</h3>
          <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">{ui.usageParts.replace('\n', ' ')}</p>
        </div>
        <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 p-0.5">
          {[ui.usageTotals, ui.usageBreakdown].map((label, index) => {
            const active = parts === Boolean(index);
            return (
              <button
                key={label}
                type="button"
                aria-pressed={active}
                onClick={() => setParts(Boolean(index))}
                className={cn(
                  'rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-[var(--color-surface)] text-[var(--color-accent-strong)] shadow-xs'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-[var(--color-ink-muted)]">
        {fields.map((field, index) => (
          <span key={field} className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: colors[index] }} />
            {labels[field]}
          </span>
        ))}
      </div>
      <div className="mt-2 min-w-0 flex-1">
        <EChart option={option} ariaLabel={ui.usageTrend} height={268} />
      </div>
    </section>
  );
}

export function ModelDistribution({ models, totalRequests, select }: {
  models: UsageModelItem[];
  totalRequests: number;
  select: (model: UsageModelItem) => void;
}): JSX.Element {
  const ui = useUI();
  const themeVersion = useThemeVersion();

  const option = useMemo<EChartOption>(() => {
    const palette = readThemeColors();
    const safeTotal = totalRequests > 0 ? totalRequests : 1;
    return {
      grid: { top: 6, bottom: 6, left: 132, right: 82 },
      tooltip: {
        confine: true,
        backgroundColor: palette.surface,
        borderColor: palette.line,
        textStyle: { color: palette.ink, fontSize: palette.fontSize },
        formatter(params) {
          const item = Array.isArray(params) ? params[0] : params;
          const row = models[item.dataIndex];
          if (!row) return '';
          const pct = ((row.requests / safeTotal) * 100).toFixed(1);
          return `${row.provider} / ${row.model}\n${ui.usageRequests}: ${row.requests.toLocaleString()} (${pct}%)`;
        },
      },
      xAxis: { type: 'value', show: false },
      yAxis: {
        type: 'category',
        inverse: true,
        data: models.map(row => row.model),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: palette.ink, fontSize: palette.fontSize, interval: 0, overflow: 'truncate', width: 122 },
      },
      series: [{
        type: 'bar',
        name: ui.usageRequests,
        barMaxWidth: 16,
        showBackground: true,
        backgroundStyle: { color: palette.line, opacity: 0.35, borderRadius: [0, 6, 6, 0] },
        data: models.map((row, index) => ({
          value: row.requests,
          itemStyle: {
            color: palette.series[index % palette.series.length],
            borderRadius: [0, 6, 6, 0],
          },
        })),
        label: {
          show: true,
          position: 'right',
          color: palette.muted,
          fontSize: palette.fontSize,
          formatter(params) {
            const count = Number(params.value ?? 0);
            const pct = ((count / safeTotal) * 100).toFixed(0);
            return `${compactNumber(count)} · ${pct}%`;
          },
        },
      }],
    };
  }, [models, totalRequests, themeVersion, ui.usageRequests]);

  return (
    <section className="flex h-full min-w-0 flex-col">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--color-ink)]">{ui.usageModels}</h3>
        <span className="text-xs text-[var(--color-ink-muted)]">{ui.usageClickToDrill}</span>
      </div>
      <div className="mt-3 max-h-[304px] flex-1 overflow-y-auto">
        <EChart
          option={option}
          height={Math.max(180, models.length * 40 + 14)}
          ariaLabel={`${ui.usageModels} · ${ui.usageRequests}`}
          onBarClick={index => {
            const target = models[index];
            if (target) select(target);
          }}
        />
      </div>
    </section>
  );
}

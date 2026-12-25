import { useMemo, useState, type JSX } from 'react';
import type { UsageModelItem, UsageTrendPoint } from '../../api/logs';
import { EChart, readThemeColors, useThemeVersion, type EChartOption } from '../../components/charts/EChart';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { bucketLabels, bucketTime, latency, tokenFields, tokenMetric, type Bucket } from './usageFormat';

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
  const option = useMemo<EChartOption>(() => ({
    color: colors,
    grid: { top: 18, bottom: 32, left: 4, right: 8, containLabel: true },
    xAxis: { type: 'category', data: bucketLabels(points.map(point => point.from), bucket),
      axisLabel: { color: palette.muted, hideOverlap: true }, axisLine: { lineStyle: { color: palette.line } } },
    yAxis: { type: 'value', minInterval: 1, axisLabel: { color: palette.muted }, splitLine: { lineStyle: { color: palette.line } } },
    tooltip: {
      trigger: 'axis', confine: true, renderMode: 'richText', backgroundColor: palette.surface,
      borderColor: palette.line, textStyle: { color: palette.ink, fontSize: 12 },
      formatter(params) {
        const point = points[(Array.isArray(params) ? params[0] : params).dataIndex];
        return [
          bucketTime(point.from),
          ...tokenFields.map(field => {
            const { value, reported } = tokenMetric(point, field);
            return `${labels[field]}: ${value?.toLocaleString() ?? ui.executionUnknown} (${reported}/${point.requests})`;
          }),
          `${ui.usageFirst}: ${latency(point.first_delta_ms)}`,
          `${ui.usageDuration}: ${latency(point.duration_ms)}`,
          ui.usageReported,
          ui.usageParts,
        ].join('\n');
      },
    },
    series: fields.map(field => ({
      type: 'bar', name: labels[field], barMaxWidth: 36, itemStyle: { borderRadius: [4, 4, 0, 0] },
      data: points.map(point => tokenMetric(point, field).value ?? '-'),
    })),
  }), [points, bucket, parts, palette, labels, colors, fields, ui]);
  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{ui.usageTrend}</h3>
        <div className="flex">
          {[ui.usageTotals, ui.usageBreakdown].map((label, index) => (
            <Button key={label} size="sm" variant={parts === Boolean(index) ? 'soft' : 'ghost'}
              aria-pressed={parts === Boolean(index)} onClick={() => setParts(Boolean(index))}>{label}</Button>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs">
        {fields.map((field, index) => <span key={field} className="flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ backgroundColor: colors[index] }} />{labels[field]}
        </span>)}
      </div>
      <EChart option={option} ariaLabel={ui.usageTrend} height={260} />
    </section>
  );
}

export function ModelDistribution({ models, select }: {
  models: UsageModelItem[];
  select: (model: UsageModelItem) => void;
}): JSX.Element {
  const ui = useUI();
  const themeVersion = useThemeVersion();
  const option = useMemo<EChartOption>(() => {
    const palette = readThemeColors();
    return {
      grid: { top: 8, bottom: 8, left: 108, right: 60 },
      tooltip: { confine: true, backgroundColor: palette.surface, borderColor: palette.line, textStyle: { color: palette.ink } },
      xAxis: { type: 'value', show: false },
      yAxis: {
        type: 'category', inverse: true, data: models.map(row => `${row.provider} / ${row.model}`),
        axisLine: { show: false }, axisTick: { show: false },
        axisLabel: { color: palette.ink, interval: 0, overflow: 'truncate', width: 100 },
      },
      series: [{ type: 'bar', name: ui.usageRequests, data: models.map(row => row.requests), barMaxWidth: 18,
        label: { show: true, position: 'right', color: palette.ink },
        itemStyle: { color: palette.series[0], borderRadius: [0, 5, 5, 0] } }],
    };
  }, [models, themeVersion, ui.usageRequests]);
  return (
    <div className="max-h-72 overflow-y-auto">
      <EChart option={option} height={models.length * 36 + 16} ariaLabel={`${ui.usageModels} · ${ui.usageRequests}`}
        onBarClick={index => select(models[index])} />
    </div>
  );
}

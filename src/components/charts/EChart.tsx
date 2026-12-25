import { useEffect, useState, useRef, type JSX } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart, type BarSeriesOption, type LineSeriesOption, type PieSeriesOption } from 'echarts/charts';
import { GridComponent, MarkPointComponent, TooltipComponent, type GridComponentOption, type MarkPointComponentOption, type TooltipComponentOption } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { cn } from '../../lib/cn';

echarts.use([LineChart, BarChart, PieChart, GridComponent, TooltipComponent, MarkPointComponent, CanvasRenderer]);

export type EChartOption = echarts.ComposeOption<
  LineSeriesOption | BarSeriesOption | PieSeriesOption | GridComponentOption | TooltipComponentOption | MarkPointComponentOption
>;

export interface EChartProps {
  readonly option: EChartOption;
  readonly height?: number;
  readonly className?: string;
  readonly onBarClick?: (index: number) => void;
  readonly ariaLabel?: string;
}

/** 监听根节点 data-theme 变更并返回递增版本号，驱动 ECharts 实时同步亮/暗配色。 */
export function useThemeVersion(): number {
  const [ver, setVer] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => setVer(v => v + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return ver;
}

/** 读取当前根元素已解析的主题 CSS 变量，供 ECharts 亮暗切换实时取色。 */
export function readThemeColors(): {
  readonly ink: string;
  readonly muted: string;
  readonly line: string;
  readonly surface: string;
  readonly accent: string;
  readonly series: readonly string[];
  readonly danger: string;
  readonly fontMono: string;
} {
  const style = getComputedStyle(document.documentElement);
  const pick = (name: string): string => style.getPropertyValue(name).trim();
  return {
    ink: pick('--color-ink'),
    muted: pick('--color-ink-muted'),
    line: pick('--color-line'),
    surface: pick('--color-surface'),
    accent: pick('--color-accent'),
    series: [1, 2, 3, 4, 5].map(slot => pick(`--color-chart-${slot}`)),
    danger: pick('--color-danger'),
    fontMono: pick('--font-mono'),
  };
}

/**
 * EChart 封装按需导入的 ECharts Canvas 实例：自动响应容器尺寸变化，
 * 并在 `data-theme` 变化时重新渲染配色。
 */
export function EChart({ option, height = 220, className, ariaLabel, onBarClick }: EChartProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) {
      return undefined;
    }
    const chart = echarts.init(node, undefined, { renderer: 'canvas' });
    instanceRef.current = chart;

    const observer = new ResizeObserver(() => {
      // 容器隐藏或尺寸暂为零时不收缩画布，避免重新显现时闪烁重绘。
      if (node.clientWidth > 0 && node.clientHeight > 0) {
        chart.resize();
      }
    });
    observer.observe(node);

    return () => {
      observer.disconnect();
      chart.dispose();
      instanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    instanceRef.current?.setOption(option, { notMerge: true, lazyUpdate: true });
  }, [option]);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart || !onBarClick) return;
    const select = ({ dataIndex }: { dataIndex: number }): void => onBarClick(dataIndex);
    chart.on('click', 'series.bar', select);
    // 卸载时创建图表的 effect 先清理，此时实例已销毁。
    return () => { instanceRef.current?.off('click', select); };
  }, [onBarClick]);

  return (
    <div
      ref={containerRef}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      className={cn('w-full', className)}
      style={{ height }}
    />
  );
}

import { useEffect, useRef, type JSX } from 'react';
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

/**
 * ChartCanvas 封装按需导入的 ECharts Canvas 实例：自动响应容器尺寸变化，
 * 并在 `data-theme` 变化时重新渲染配色。
 */
export function ChartCanvas({ option, height, className, ariaLabel, onBarClick }: EChartProps): JSX.Element {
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

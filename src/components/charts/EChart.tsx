import { Suspense, useEffect, useState, type JSX } from 'react';
import { defaultFontSize } from '@/theme/fontSize';
import { loadComponent } from '@/ui/loadComponent';
import type { EChartProps } from './ChartCanvas';

export type { EChartOption, EChartProps } from './ChartCanvas';

export const ChartCanvas = loadComponent(() => import('./ChartCanvas').then(module => module.ChartCanvas));

/** 监听根节点主题与字号变更并返回递增版本号，驱动 ECharts 实时同步配色和字号。 */
export function useThemeVersion(): number {
  const [ver, setVer] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => setVer(v => v + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    return () => observer.disconnect();
  }, []);
  return ver;
}

/** 读取当前根元素已解析的主题 CSS 变量与最小一档字号，供 ECharts 使用。 */
export function readThemeColors(): {
  readonly ink: string;
  readonly muted: string;
  readonly line: string;
  readonly surface: string;
  readonly accent: string;
  readonly series: readonly string[];
  readonly danger: string;
  readonly fontMono: string;
  readonly fontSize: number;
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
    fontSize: Number.parseFloat(style.fontSize) * 12 / defaultFontSize,
  };
}

/** EChart 按图表实际高度占位，加载画布期间允许外层 ContentSwap 展示其余内容。 */
export function EChart({ height = 220, ...props }: EChartProps): JSX.Element {
  return (
    <Suspense fallback={<div className="alona-skeleton w-full" style={{ height }} aria-hidden="true" />}>
      <ChartCanvas {...props} height={height} />
    </Suspense>
  );
}

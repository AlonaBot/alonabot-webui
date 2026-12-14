import type { ChangeEvent, JSX } from 'react';
import { cn } from '../lib/cn';

export interface SliderProps {
  id?: string;
  value: number | '' | undefined;
  min: number;
  max: number;
  step?: number | 'any';
  disabled?: boolean;
  required?: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  onChange: (value: number) => void;
  formatValue?: (value: number) => string;
}

/**
 * Slider 渲染带已填充进度条、自定义手柄与等宽数值胶囊的滑块控件组。
 *
 * 默认宽度收敛在 max-w-[360px]，底层复用原生 input[type="range"] 以保留完整键盘与读屏交互。
 */
export function Slider({
  id,
  value,
  min,
  max,
  step = 1,
  disabled = false,
  required,
  className,
  onChange,
  formatValue,
  ...aria
}: SliderProps): JSX.Element {
  const numericValue = typeof value === 'number' && Number.isFinite(value) ? value : min;
  const span = max - min;
  const clamped = Math.min(Math.max(numericValue, min), max);
  const percent = span > 0 ? ((clamped - min) / span) * 100 : 0;
  const displayValue = typeof value === 'number' && Number.isFinite(value)
    ? (formatValue ? formatValue(value) : String(value))
    : '—';

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const next = event.currentTarget.valueAsNumber;
    if (Number.isFinite(next)) onChange(next);
  };

  return (
    <div className={cn('flex w-full max-w-[360px] items-center gap-3', className)}>
      <div className="relative flex h-7 min-w-0 flex-1 items-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 h-1.5 rounded-full bg-[var(--color-line)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 h-1.5 rounded-full bg-[var(--color-accent)] transition-[width] duration-75"
          style={{ width: `${percent}%` }}
        />
        <input
          {...aria}
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          required={required}
          value={typeof value === 'number' && Number.isFinite(value) ? value : min}
          onChange={handleChange}
          className="alona-slider-input relative z-10 h-7 w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
        />
      </div>
      <output
        htmlFor={id}
        className="tabular-nums inline-flex h-8 min-w-[56px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-input-bg)] px-2.5 font-mono text-xs font-semibold text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)]"
      >
        {displayValue}
      </output>
    </div>
  );
}

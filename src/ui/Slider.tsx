import type { ChangeEvent, JSX } from 'react';
import { cn } from '../lib/cn';

interface RangeSliderProps extends Pick<SliderProps, 'min' | 'max' | 'step' | 'aria-describedby' | 'aria-invalid'> {
  id: string;
  value: [number, number];
  labels: [string, string];
  onChange: (value: [number, number]) => void;
}

/** RangeSlider 为两个端点各保留一个手柄宽度，等值时仍可分别拖动。 */
export function RangeSlider({ id, value, labels, min, max, step, onChange, ...aria }: RangeSliderProps): JSX.Element {
  const [low, high] = value;
  const percent = (n: number) => `${((n - min) / (max - min)) * 100}%`;
  // 在两柄中心的中点分割命中区，避免上层 input 截获另一端的拖动。
  const middle = ((low + high) / 2 - min) / (max - min);
  const split = `calc((100% - 18px) * ${middle})`;
  return (
    <div className="w-full min-w-0">
      <output htmlFor={`${id} ${id}-upper`} className="flex justify-between gap-2 break-all font-mono text-xs font-semibold tabular-nums">
        <span>{low}</span><span>{high}</span>
      </output>
      <div className="relative flex h-9 items-center">
        <div className="absolute inset-x-[9px] h-1.5 rounded-full bg-[var(--color-line)]" />
        <div className="absolute inset-x-[18px] h-1.5">
          <div className="absolute -mx-[9px] h-full bg-[var(--color-accent-bright)]" style={{ left: percent(low), right: `calc(100% - ${percent(high)})` }} />
        </div>
        {value.map((current, index) => (
          <input
            {...aria}
            key={labels[index]}
            id={index === 0 ? id : `${id}-upper`}
            type="range"
            min={min}
            max={max}
            step={step}
            value={current}
            aria-label={labels[index]}
            aria-valuenow={current}
            aria-valuemin={index === 0 ? min : low}
            aria-valuemax={index === 0 ? high : max}
            className={cn('alona-slider-input absolute h-9 w-[calc(100%-18px)] cursor-pointer', index === 0 ? 'left-0' : 'right-0')}
            style={{ clipPath: index === 0 ? `inset(0 calc(100% - 18px - ${split}) 0 0)` : `inset(0 0 0 ${split})` }}
            onChange={event => {
              const next = event.currentTarget.valueAsNumber;
              onChange(index === 0 ? [Math.min(next, high), high] : [low, Math.max(next, low)]);
            }}
          />
        ))}
      </div>
    </div>
  );
}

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
          className="pointer-events-none absolute left-0 h-1.5 rounded-full bg-[var(--color-accent-bright)] transition-[width] duration-75"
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

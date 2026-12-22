import type { InputHTMLAttributes, JSX, Ref } from 'react';
import { cn } from '../lib/cn';

const sizeClasses: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-9 px-3 text-sm',
  lg: 'h-11 px-3.5 text-sm',
};

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  ref?: Ref<HTMLInputElement>;
  size?: 'sm' | 'md' | 'lg';
  invalid?: boolean;
  mono?: boolean;
}

/** Input 渲染与 AlonaBot 设计系统对齐的单行文本输入框。 */
export function Input({
  ref,
  size = 'md',
  invalid,
  mono = false,
  className,
  ...props
}: InputProps): JSX.Element {
  const isInvalid = invalid || props['aria-invalid'] === true || props['aria-invalid'] === 'true';

  return (
    <input
      ref={ref}
      aria-invalid={isInvalid || undefined}
      className={cn(
        'w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-control-line)] bg-[var(--color-input-bg)] text-[var(--color-ink)] shadow-[0_1px_2px_rgba(31,42,68,0.04)] placeholder:text-[var(--color-ink-muted)] outline-none transition-[border-color,background-color,box-shadow] duration-150 hover:border-[color-mix(in_srgb,var(--color-ink-muted)_42%,var(--color-control-line))] focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_16%,transparent)] disabled:cursor-not-allowed disabled:bg-[var(--color-input-bg-disabled)] disabled:text-[var(--color-ink-muted)] disabled:opacity-70',
        sizeClasses[size],
        mono && 'font-mono text-[13px]',
        isInvalid && 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-danger)_18%,transparent)]',
        className,
      )}
      {...props}
    />
  );
}

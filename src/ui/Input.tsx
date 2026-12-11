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

/** Input 渲染与 AlonaBot 设计系统对齐的单行文本与数字输入框。 */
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
        'w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface-2)] text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] outline-none transition-[border-color,background-color,box-shadow] duration-150 focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_18%,transparent)] disabled:cursor-not-allowed disabled:opacity-55',
        sizeClasses[size],
        mono && 'font-mono text-[13px]',
        isInvalid && 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-danger)_18%,transparent)]',
        className,
      )}
      {...props}
    />
  );
}

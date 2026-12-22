import type { JSX, Ref, TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: Ref<HTMLTextAreaElement>;
  invalid?: boolean;
  mono?: boolean;
}

/** Textarea 渲染与 AlonaBot 设计系统对齐的多行文本与代码编辑框。 */
export function Textarea({
  ref,
  invalid,
  mono = false,
  rows = 3,
  className,
  ...props
}: TextareaProps): JSX.Element {
  const isInvalid = invalid || props['aria-invalid'] === true || props['aria-invalid'] === 'true';

  return (
    <textarea
      ref={ref}
      rows={rows}
      aria-invalid={isInvalid || undefined}
      className={cn(
        'block w-full min-w-0 min-h-[76px] resize-y overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--color-control-line)] bg-[var(--color-input-bg)] px-3 py-2 text-sm leading-relaxed text-[var(--color-ink)] shadow-[0_1px_2px_rgba(31,42,68,0.04)] placeholder:text-[var(--color-ink-muted)] outline-none transition-[border-color,background-color,box-shadow] duration-150 hover:border-[color-mix(in_srgb,var(--color-ink-muted)_42%,var(--color-control-line))] focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_16%,transparent)] disabled:cursor-not-allowed disabled:resize-none disabled:bg-[var(--color-input-bg-disabled)] disabled:text-[var(--color-ink-muted)] disabled:opacity-70',
        mono && 'font-mono text-[12.5px]',
        isInvalid && 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-danger)_18%,transparent)]',
        className,
      )}
      {...props}
    />
  );
}

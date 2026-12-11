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
  className,
  ...props
}: TextareaProps): JSX.Element {
  const isInvalid = invalid || props['aria-invalid'] === true || props['aria-invalid'] === 'true';

  return (
    <textarea
      ref={ref}
      aria-invalid={isInvalid || undefined}
      className={cn(
        'w-full min-w-0 min-h-[96px] resize-y rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm leading-relaxed text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] outline-none transition-[border-color,background-color,box-shadow] duration-150 focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_18%,transparent)] disabled:cursor-not-allowed disabled:opacity-55',
        mono && 'font-mono text-[12.5px]',
        isInvalid && 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-danger)_18%,transparent)]',
        className,
      )}
      {...props}
    />
  );
}

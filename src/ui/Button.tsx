import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { trackBusyButton } from '@/lib/slowRequests';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  /** 返回 Promise 时，按钮在它结束前保持加载状态并锁定。 */
  readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => unknown;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly loading?: boolean;
  readonly icon?: ReactNode;
  readonly iconOnly?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'border border-transparent bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold shadow-[var(--shadow-glow-accent)] hover:bg-[var(--color-accent-strong)] active:scale-[0.985]',
  secondary:
    'border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink)] shadow-[0_1px_2px_rgba(31,42,68,0.05)] hover:border-[color-mix(in_srgb,var(--color-accent)_48%,var(--color-line))] hover:bg-[var(--color-surface-2)] active:scale-[0.985]',
  soft:
    'border border-[color-mix(in_srgb,var(--color-accent)_26%,transparent)] bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)] hover:border-[color-mix(in_srgb,var(--color-accent)_48%,transparent)] active:scale-[0.985]',
  ghost:
    'border border-transparent bg-transparent text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)] active:scale-[0.985]',
  danger:
    'border border-[color-mix(in_srgb,var(--color-danger)_36%,transparent)] bg-[var(--color-danger-soft)] text-[var(--color-danger)] hover:bg-[var(--color-danger)] hover:text-[var(--color-surface)] active:scale-[0.985]',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-[var(--radius-sm)]',
  md: 'h-9 px-3.5 text-sm gap-2 rounded-[10px]',
  lg: 'h-11 px-5 text-sm gap-2 rounded-[12px]',
};

const iconOnlyClasses: Record<ButtonSize, string> = {
  sm: 'h-8 w-8 p-0 rounded-[var(--radius-sm)]',
  md: 'h-9 w-9 p-0 rounded-[10px]',
  lg: 'h-11 w-11 p-0 rounded-[12px]',
};

/** 统一按钮原语。加载时底色流光、图标原地动，内容和宽度都不变。 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading = false, icon, iconOnly = false, disabled, className, children, type = 'button', onClick, ...rest },
  ref,
) {
  const [pending, setPending] = useState(false);
  const busy = loading || pending;
  useEffect(() => (busy ? trackBusyButton() : undefined), [busy]);

  const handleClick = (event: MouseEvent<HTMLButtonElement>): void => {
    const result = onClick?.(event);
    if (!(result instanceof Promise)) return;
    setPending(true);
    void result.finally(() => setPending(false));
  };

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium transition-all duration-150 ease-[var(--ease-out)] disabled:pointer-events-none cursor-pointer',
        busy ? ['relative', styles.busy, styles[variant], iconOnly && styles.iconOnly] : 'disabled:opacity-45',
        variantClasses[variant],
        iconOnly ? iconOnlyClasses[size] : sizeClasses[size],
        className,
      )}
      {...rest}
      onClick={handleClick}
    >
      {icon}
      {children}
    </button>
  );
});

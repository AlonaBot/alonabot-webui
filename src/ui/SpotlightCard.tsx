import { useRef, type HTMLAttributes, type JSX, type MouseEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface SpotlightCardProps extends HTMLAttributes<HTMLDivElement> {
  readonly children: ReactNode;
  readonly glowTone?: 'accent' | 'indigo' | 'success' | 'warning' | 'danger';
  readonly interactive?: boolean;
  readonly contentClassName?: string;
}

const glowToneMap: Record<NonNullable<SpotlightCardProps['glowTone']>, string> = {
  accent: 'color-mix(in srgb, var(--color-accent-bright) 8.5%, transparent)',
  indigo: 'color-mix(in srgb, var(--color-chart-2) 8.5%, transparent)',
  success: 'color-mix(in srgb, var(--color-success) 8%, transparent)',
  warning: 'color-mix(in srgb, var(--color-warning) 8%, transparent)',
  danger: 'color-mix(in srgb, var(--color-danger) 8.5%, transparent)',
};

/**
 * Alona 清透卡片容器：高辨识度细边与微光跟随（直接操作 DOM ref 零重渲染）。
 */
export function SpotlightCard({
  children,
  className,
  contentClassName,
  glowTone = 'accent',
  interactive = false,
  onMouseMove,
  onMouseLeave,
  ...rest
}: SpotlightCardProps): JSX.Element {
  const cardRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const glowColor = glowToneMap[glowTone];

  const handleMove = (event: MouseEvent<HTMLDivElement>): void => {
    const el = cardRef.current;
    const glow = glowRef.current;
    if (el && glow) {
      const rect = el.getBoundingClientRect();
      glow.style.background = `radial-gradient(280px circle at ${event.clientX - rect.left}px ${event.clientY - rect.top}px, ${glowColor}, transparent 72%)`;
      glow.style.opacity = '1';
    }
    onMouseMove?.(event);
  };

  const handleLeave = (event: MouseEvent<HTMLDivElement>): void => {
    if (glowRef.current) {
      glowRef.current.style.opacity = '0';
    }
    onMouseLeave?.(event);
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={cn(
        'alona-glass relative overflow-hidden rounded-[var(--radius-lg)] transition-[border-color,box-shadow] duration-200 ease-[var(--ease-out)]',
        interactive && 'cursor-pointer hover:border-[color-mix(in_srgb,var(--color-accent)_48%,var(--color-line))] hover:shadow-[var(--shadow-popover)]',
        className,
      )}
      {...rest}
    >
      <div
        ref={glowRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300"
      />
      <div className={cn('relative z-10', contentClassName)}>{children}</div>
    </div>
  );
}

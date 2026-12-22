import type { JSX } from 'react';
import { cn } from '../lib/cn';

const ARC_D =
  'M 33.90 6.60 L 50.32 16.08 Q 54.95 18.75 54.95 24.10 L 54.95 43.06 L 44.56 37.06 L 44.56 26.23 Q 44.56 24.75 43.28 24.01 L 33.90 18.60 Z';

/**
 * AlonaBot 矢量标识（供侧栏、顶栏、关于弹窗和登录页使用，与 src/assets/mark.svg 保持一致）。
 */
export function BrandMark({
  size = 28,
  badge = false,
  className,
}: {
  size?: number;
  badge?: boolean;
  className?: string;
}): JSX.Element {
  const glyphSize = badge ? Math.round(size * 0.68) : size;

  const svg = (
    <svg
      width={glyphSize}
      height={glyphSize}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('block shrink-0', !badge && className)}
    >
      <path d={ARC_D} fill="#22B8CF" />
      <path d={ARC_D} fill="var(--color-ink)" transform="rotate(120 32 32)" />
      <path d={ARC_D} fill="#FF8A2B" transform="rotate(240 32 32)" />
    </svg>
  );

  if (!badge) return svg;

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[10px] border border-[color-mix(in_srgb,var(--color-accent)_28%,var(--color-line))] bg-[linear-gradient(145deg,color-mix(in_srgb,var(--color-accent-bright)_14%,var(--color-surface)),var(--color-surface))] shadow-[0_1px_2px_rgba(31,42,68,0.06),0_4px_12px_-6px_color-mix(in_srgb,var(--color-accent-bright)_28%,transparent)]',
        className,
      )}
      style={{ width: size, height: size }}
    >
      {svg}
    </span>
  );
}

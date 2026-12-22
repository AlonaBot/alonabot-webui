import type { JSX, ReactNode } from 'react';

/** Row 是设置卡片中的一行：左侧标题与说明，右侧控件。 */
export function Row({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="flex flex-col justify-between gap-3 border-t border-[var(--color-line)]/70 py-3.5 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <strong className="block text-sm font-semibold text-[var(--color-ink)]">{title}</strong>
        {description && <span className="mt-0.5 block text-xs leading-relaxed text-[var(--color-ink-muted)]">{description}</span>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div>
    </div>
  );
}

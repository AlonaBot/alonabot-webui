import { useEffect, useId, useState, type JSX } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useUI } from '../i18n/UI';
import { cn } from '../lib/cn';

/** 数字分页：展示页码摘要、首页/末页与当前页邻域及直接跳页；仅有一页时不渲染。 */
export function Pagination({
  page,
  total,
  size,
  onChange,
  disabled = false,
}: {
  page: number;
  total: number;
  size: number;
  onChange: (page: number) => void;
  disabled?: boolean;
}): JSX.Element | null {
  const ui = useUI();
  const jumpId = useId();
  const count = Math.ceil(total / size);
  const [draft, setDraft] = useState(String(page));

  useEffect(() => {
    setDraft(String(page));
  }, [page]);

  if (count < 2) {
    return null;
  }

  const pages = Array.from({ length: count }, (_, i) => i + 1).filter(n => n === 1 || n === count || Math.abs(n - page) <= 2);
  const statusText = ui.paginationPageStatus
    .replace('{page}', String(page))
    .replace('{pages}', String(count))
    .replace('{total}', String(total));

  const submitJump = (event: React.FormEvent): void => {
    event.preventDefault();
    if (disabled) return;
    const parsed = Number(draft);
    if (!Number.isFinite(parsed)) {
      setDraft(String(page));
      return;
    }
    const target = Math.min(count, Math.max(1, Math.trunc(parsed)));
    setDraft(String(target));
    if (target !== page) {
      onChange(target);
    }
  };

  return (
    <nav
      className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-3 border-t border-[var(--color-line)]/75 pt-4 text-xs text-[var(--color-ink-muted)] sm:justify-between"
      aria-label={ui.pagination}
    >
      <span className="tabular-nums whitespace-nowrap" role="status">
        {statusText}
      </span>

      <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
        <button
          type="button"
          disabled={disabled || page === 1}
          onClick={() => onChange(page - 1)}
          aria-label={ui.previousPage}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] transition-colors hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent-strong)] disabled:pointer-events-none disabled:opacity-40"
        >
          <ChevronLeft size={16} />
        </button>
        {pages.map((n, i) => (
          <span key={n} className="inline-flex items-center gap-1.5">
            {i > 0 && n - pages[i - 1] > 1 && (
              <span className="min-w-5 select-none text-center text-xs text-[var(--color-ink-muted)]" aria-hidden="true">
                …
              </span>
            )}
            <button
              type="button"
              disabled={disabled}
              aria-current={page === n ? 'page' : undefined}
              onClick={() => onChange(n)}
              className={cn(
                'tabular-nums inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-lg border px-2.5 text-xs font-semibold transition-all disabled:pointer-events-none disabled:opacity-40',
                page === n
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-white shadow-[var(--shadow-glow-accent)] dark:text-[#0B1322]'
                  : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent-strong)]',
              )}
            >
              {n}
            </button>
          </span>
        ))}
        <button
          type="button"
          disabled={disabled || page >= count}
          onClick={() => onChange(page + 1)}
          aria-label={ui.nextPage}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] transition-colors hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent-strong)] disabled:pointer-events-none disabled:opacity-40"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      <form className="inline-flex items-center gap-2" onSubmit={submitJump}>
        <label htmlFor={jumpId} className="whitespace-nowrap text-xs text-[var(--color-ink-muted)]">
          {ui.paginationJump}
        </label>
        <div className="inline-flex h-8 items-stretch overflow-hidden rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] transition-all focus-within:border-[var(--color-accent)] focus-within:ring-2 focus-within:ring-[var(--color-accent)]/20">
          <input
            id={jumpId}
            type="number"
            inputMode="numeric"
            min={1}
            max={count}
            disabled={disabled}
            value={draft}
            aria-label={ui.paginationJump}
            onChange={event => setDraft(event.target.value)}
            className="tabular-nums w-14 bg-transparent px-2 text-center text-xs font-medium text-[var(--color-ink)] outline-none [appearance:textfield] disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <button
            type="submit"
            disabled={disabled}
            className="cursor-pointer whitespace-nowrap border-l border-[var(--color-line)] bg-[var(--color-surface-2)] px-2.5 text-[11px] font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent-strong)] disabled:pointer-events-none disabled:opacity-40"
          >
            {ui.paginationJumpGo}
          </button>
        </div>
      </form>
    </nav>
  );
}

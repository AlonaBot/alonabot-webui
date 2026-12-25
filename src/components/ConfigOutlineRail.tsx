import { useEffect, useRef, type JSX } from 'react';
import { Search, X } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';

export type ConfigFilterMode = 'all' | 'modified';

export interface ConfigOutlineEntry {
  readonly key: string;
  readonly label: string;
  readonly modified: boolean;
  readonly count?: number;
}

export interface ConfigFilterBarProps {
  readonly searchQuery: string;
  readonly onSearchChange: (value: string) => void;
  readonly filterMode: ConfigFilterMode;
  readonly onFilterModeChange: (mode: ConfigFilterMode) => void;
  readonly totalCount: number;
  readonly modifiedCount: number;
  readonly modifiedLabel: string;
  readonly className?: string;
}

/**
 * ConfigFilterBar 提供紧凑的关键词筛选与「全部 / 已修改」切换，
 * 用于快捷配置弹窗（QuickInspector）与窄屏配置页顶部。
 */
export function ConfigFilterBar({
  searchQuery,
  onSearchChange,
  filterMode,
  onFilterModeChange,
  totalCount,
  modifiedCount,
  modifiedLabel,
  className,
}: ConfigFilterBarProps): JSX.Element {
  const ui = useUI();

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <div className="relative min-w-[160px] flex-1">
        <Search
          size={14}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
        />
        <input
          type="search"
          value={searchQuery}
          placeholder={ui.filterConfigFields}
          aria-label={ui.filterConfigFields}
          onChange={event => onSearchChange(event.currentTarget.value)}
          className="h-8.5 w-full rounded-lg border border-[var(--color-control-line)] bg-[var(--color-input-bg)] pr-7 pl-8 text-xs text-[var(--color-ink)] shadow-[0_1px_2px_rgba(31,42,68,0.04)] placeholder:text-[var(--color-ink-muted)] outline-none transition-colors hover:border-[color-mix(in_srgb,var(--color-ink-muted)_42%,var(--color-control-line))] focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label={ui.clearFilter}
            onClick={() => onSearchChange('')}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer"
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div
        role="group"
        aria-label={ui.filterConfigFields}
        className="inline-flex shrink-0 items-center rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 p-0.5"
      >
        <button
          type="button"
          aria-pressed={filterMode === 'all'}
          onClick={() => onFilterModeChange('all')}
          className={cn(
            'tabular-nums inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed',
            filterMode === 'all'
              ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
          )}
        >
          <span>{ui.configFilterAll}</span>
          <span className="font-mono text-[11px] opacity-75">{totalCount}</span>
        </button>
        <button
          type="button"
          aria-pressed={filterMode === 'modified'}
          onClick={() => onFilterModeChange('modified')}
          className={cn(
            'tabular-nums inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed',
            filterMode === 'modified'
              ? 'bg-[var(--color-surface)] text-[var(--color-accent-strong)] shadow-xs'
              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
          )}
        >
          <span>{modifiedLabel}</span>
          <span className="font-mono text-[11px] opacity-75">{modifiedCount}</span>
        </button>
      </div>
    </div>
  );
}

export interface ConfigOutlineRailProps extends ConfigFilterBarProps {
  readonly entries: readonly ConfigOutlineEntry[];
  readonly activeKey: string | null;
  readonly onJump: (key: string) => void;
}

/**
 * ConfigOutlineRail 常驻在定高双栏插件配置页右侧，
 * 顶部搜索与筛选固定不动，下方字段导览目录独立滚动。
 */
export function ConfigOutlineRail({
  entries,
  activeKey,
  searchQuery,
  onSearchChange,
  filterMode,
  onFilterModeChange,
  totalCount,
  modifiedCount,
  modifiedLabel,
  onJump,
}: ConfigOutlineRailProps): JSX.Element {
  const ui = useUI();
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || !activeKey) return;
    const activeButton = nav.querySelector<HTMLElement>(`[data-outline-key="${CSS.escape(activeKey)}"]`);
    if (!activeButton) return;
    const navRect = nav.getBoundingClientRect();
    const btnRect = activeButton.getBoundingClientRect();
    if (btnRect.top < navRect.top + 8) {
      nav.scrollTo({ top: Math.max(0, nav.scrollTop - (navRect.top + 8 - btnRect.top)), behavior: 'smooth' });
    } else if (btnRect.bottom > navRect.bottom - 8) {
      nav.scrollTo({ top: nav.scrollTop + (btnRect.bottom - navRect.bottom + 8), behavior: 'smooth' });
    }
  }, [activeKey]);

  return (
    <aside
      aria-label={ui.configOutlineTitle}
      data-scrollspy-nav
      className="flex h-full min-h-0 flex-col gap-3 border-l border-[var(--color-line)]/80 pl-5"
    >
      <div className="relative shrink-0">
        <Search
          size={14}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
        />
        <input
          type="search"
          value={searchQuery}
          placeholder={ui.filterConfigFields}
          aria-label={ui.filterConfigFields}
          onChange={event => onSearchChange(event.currentTarget.value)}
          className="h-8.5 w-full rounded-lg border border-[var(--color-control-line)] bg-[var(--color-input-bg)] pr-7 pl-8 text-xs text-[var(--color-ink)] shadow-[0_1px_2px_rgba(31,42,68,0.04)] placeholder:text-[var(--color-ink-muted)] outline-none transition-colors hover:border-[color-mix(in_srgb,var(--color-ink-muted)_42%,var(--color-control-line))] focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label={ui.clearFilter}
            onClick={() => onSearchChange('')}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer"
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div
        role="group"
        aria-label={ui.filterConfigFields}
        className="grid shrink-0 grid-cols-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 p-0.5"
      >
        <button
          type="button"
          aria-pressed={filterMode === 'all'}
          onClick={() => onFilterModeChange('all')}
          className={cn(
            'tabular-nums inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed',
            filterMode === 'all'
              ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
          )}
        >
          <span>{ui.configFilterAll}</span>
          <span className="font-mono text-[11px] opacity-75">{totalCount}</span>
        </button>
        <button
          type="button"
          aria-pressed={filterMode === 'modified'}
          onClick={() => onFilterModeChange('modified')}
          className={cn(
            'tabular-nums inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed',
            filterMode === 'modified'
              ? 'bg-[var(--color-surface)] text-[var(--color-accent-strong)] shadow-xs'
              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
          )}
        >
          <span>{modifiedLabel}</span>
          <span className="font-mono text-[11px] opacity-75">{modifiedCount}</span>
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-1.5">
        <div className="shrink-0 px-2 text-[11.5px] font-semibold text-[var(--color-ink-muted)]">
          {ui.configOutlineTitle}
        </div>
        <nav ref={navRef} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
          {entries.map(entry => {
            const active = activeKey === entry.key;
            return (
              <button
                key={entry.key}
                type="button"
                data-outline-key={entry.key}
                aria-current={active ? 'location' : undefined}
                onClick={() => onJump(entry.key)}
                className={cn(
                  'group relative flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer disabled:cursor-not-allowed',
                  active
                    ? 'bg-[var(--color-accent-soft)]/80 font-semibold text-[var(--color-accent-strong)]'
                    : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-2)]/75 hover:text-[var(--color-ink)]',
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 bottom-1.5 left-0 w-[2.5px] rounded-r-full bg-[var(--color-accent-bright)]"
                  />
                )}
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                {entry.modified && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-accent-bright)]"
                  />
                )}
                {entry.count !== undefined && (
                  <span className="tabular-nums shrink-0 font-mono text-[11px] opacity-75">
                    {entry.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}

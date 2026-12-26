import { useMemo, useState, type JSX } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';

export interface ComboboxOption {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
}

/**
 * 可搜索下拉选择器：优先从已知选项点选，同时支持直接输入历史 ID 回车筛选。
 */
export function UsageCombobox({
  value,
  onChange,
  options,
  label,
  allLabel,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly ComboboxOption[];
  label: string;
  allLabel: string;
  className?: string;
}): JSX.Element {
  const ui = useUI();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = useMemo(() => options.find(option => option.value === value), [options, value]);
  const trimmed = query.trim();
  const filtered = useMemo(() => {
    if (!trimmed) return options;
    const needle = trimmed.toLowerCase();
    return options.filter(
      option =>
        option.value.toLowerCase().includes(needle) ||
        option.label.toLowerCase().includes(needle) ||
        option.description?.toLowerCase().includes(needle),
    );
  }, [options, trimmed]);

  const exactMatch = trimmed !== '' && options.some(option => option.value === trimmed);

  const pick = (next: string): void => {
    onChange(next);
    setQuery('');
    setOpen(false);
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={next => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <div className={cn('relative flex items-center', className)}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={label}
            className={cn(
              'inline-flex h-8 w-full min-w-[132px] items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-control-line)] bg-[var(--color-input-bg)] px-2.5 text-xs text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] transition-all duration-150 outline-none hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-control-line))] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--color-accent)_22%,transparent)] cursor-pointer',
              value && 'pr-7',
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              <span className="shrink-0 text-[var(--color-ink-muted)]">{label}</span>
              <span className={cn('truncate', value ? 'font-medium text-[var(--color-ink)]' : 'text-[var(--color-ink-muted)]')}>
                {selected ? selected.label : value || allLabel}
              </span>
            </span>
            {!value && <ChevronDown size={14} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />}
          </button>
        </Popover.Trigger>
        {value && (
          <button
            type="button"
            aria-label={`${ui.close} ${label}`}
            onClick={event => {
              event.stopPropagation();
              onChange('');
            }}
            className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)] cursor-pointer"
          >
            <X size={12} />
          </button>
        )}
      </div>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="alona-glass-elevated z-[var(--z-popover)] w-[min(280px,calc(100vw-32px))] overflow-hidden rounded-[14px] p-1.5 text-xs text-[var(--color-ink)] shadow-[var(--shadow-popover)]"
        >
          <div className="flex items-center gap-1.5 rounded-[10px] border border-[var(--color-control-line)] bg-[var(--color-input-bg)] px-2.5 py-1.5">
            <Search size={13} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && trimmed) {
                  event.preventDefault();
                  pick(filtered[0]?.value === trimmed ? filtered[0].value : trimmed);
                }
              }}
              placeholder={ui.usageSearchOrInput}
              className="w-full min-w-0 bg-transparent text-xs text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-muted)]"
            />
          </div>
          <div className="mt-1 max-h-[240px] overflow-y-auto p-0.5">
            {!trimmed && (
              <button
                type="button"
                onClick={() => pick('')}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent-strong)] cursor-pointer',
                  !value && 'bg-[var(--color-accent-soft)]/70 font-medium text-[var(--color-accent-strong)]',
                )}
              >
                <span>{allLabel}</span>
                {!value && <Check size={14} className="shrink-0 text-[var(--color-accent)]" />}
              </button>
            )}
            {filtered.map(option => {
              const active = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => pick(option.value)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent-strong)] cursor-pointer',
                    active && 'bg-[var(--color-accent-soft)]/70 font-medium text-[var(--color-accent-strong)]',
                  )}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{option.label}</span>
                    {option.description && option.description !== option.label && (
                      <span className="truncate font-mono text-[11px] text-[var(--color-ink-muted)]">{option.description}</span>
                    )}
                  </span>
                  {active && <Check size={14} className="shrink-0 text-[var(--color-accent)]" />}
                </button>
              );
            })}
            {trimmed && !exactMatch && (
              <button
                type="button"
                onClick={() => pick(trimmed)}
                className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left font-medium text-[var(--color-accent-strong)] transition-colors hover:bg-[var(--color-accent-soft)] cursor-pointer"
              >
                <span className="truncate">{ui.usageUseInput.replace('{value}', trimmed)}</span>
              </button>
            )}
            {!trimmed && filtered.length === 0 && (
              <p className="px-2.5 py-3 text-center text-[11px] text-[var(--color-ink-muted)]">{ui.usageNoOptions}</p>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

import { useState, type JSX } from 'react';
import { Calendar, Search, SlidersHorizontal, X } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import { Select, type SelectOption } from '@/ui/Select';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { UsageCombobox, type ComboboxOption } from './UsageCombobox';
import type { Bucket, UsageFilterField, UsageFilters, UsagePreset } from './usageFormat';

export interface UsageFilterOptions {
  readonly providers: readonly SelectOption[];
  readonly models: readonly SelectOption[];
  readonly plugins: readonly SelectOption[];
  readonly instances: readonly SelectOption[];
  readonly users: readonly ComboboxOption[];
  readonly chats: readonly ComboboxOption[];
}

/**
 * 模型用量单行主工具栏：下拉时间范围（今日/近 7 天/30 天/90 天/1 年/自定义）、
 * 联动提供商/模型/插件下拉、折叠「更多筛选」（实例/用户/会话）与显式「查询」按钮。
 */
export function UsageFilterBar({
  preset,
  onPresetChange,
  start,
  end,
  onStartChange,
  onEndChange,
  bucket,
  onBucketChange,
  rangeValid,
  filters,
  onFilterChange,
  onClearFilters,
  onQuery,
  fetching,
  options,
  labelFor,
}: {
  preset: UsagePreset;
  onPresetChange: (preset: UsagePreset) => void;
  start: string;
  end: string;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
  bucket: Bucket;
  onBucketChange: (bucket: Bucket) => void;
  rangeValid: boolean;
  filters: UsageFilters;
  onFilterChange: (patch: Partial<UsageFilters>) => void;
  onClearFilters: () => void;
  onQuery: () => void;
  fetching: boolean;
  options: UsageFilterOptions;
  labelFor: (field: UsageFilterField, value: string) => string;
}): JSX.Element {
  const ui = useUI();
  const [moreOpen, setMoreOpen] = useState(false);

  const secondaryCount = [filters.instance, filters.user, filters.chat].filter(Boolean).length;
  const activeChips = (['provider', 'model', 'plugin', 'instance', 'user', 'chat'] as const)
    .map(field => {
      const value = filters[field];
      return value ? { field, value } : null;
    })
    .filter((entry): entry is { field: UsageFilterField; value: string } => entry !== null);

  const fieldNames: Record<UsageFilterField, string> = {
    provider: ui.modelProvider,
    model: ui.sectionModel,
    plugin: ui.usagePlugin,
    instance: ui.usageInstance,
    user: ui.usageUser,
    chat: ui.usageChat,
  };

  const presetOptions: SelectOption[] = [
    { value: 'today', label: ui.usageToday },
    { value: '7d', label: ui.usageWeek },
    { value: '30d', label: ui.usageMonth },
    { value: '90d', label: ui.usageQuarter },
    { value: '1y', label: ui.usageYear },
    { value: 'custom', label: ui.usageCustom },
  ];

  const withAll = (list: readonly SelectOption[], prefix: string): SelectOption[] => [
    { value: '', label: `${prefix} · ${ui.usageAllOptions}` },
    ...list,
  ];

  return (
    <SpotlightCard className="p-3.5" contentClassName="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex items-center">
          <Calendar size={14} className="pointer-events-none absolute left-2.5 z-10 text-[var(--color-accent)]" aria-hidden="true" />
          <Select
            size="sm"
            value={preset}
            onValueChange={next => onPresetChange(next as UsagePreset)}
            options={presetOptions}
            aria-label={ui.usageTimeRange}
            className="min-w-[126px] pl-8 font-medium"
          />
        </div>

        <Select
          size="sm"
          value={filters.provider ?? ''}
          onValueChange={value => onFilterChange({ provider: value || undefined })}
          options={withAll(options.providers, ui.modelProvider)}
          aria-label={ui.modelProvider}
          className="min-w-[136px] max-w-[200px]"
        />

        <Select
          size="sm"
          value={filters.model ?? ''}
          onValueChange={value => onFilterChange({ model: value || undefined })}
          options={withAll(options.models, ui.sectionModel)}
          aria-label={ui.sectionModel}
          className="min-w-[152px] max-w-[240px]"
        />

        <Select
          size="sm"
          value={filters.plugin ?? ''}
          onValueChange={value => onFilterChange({ plugin: value || undefined })}
          options={withAll(options.plugins, ui.usagePlugin)}
          aria-label={ui.usagePlugin}
          className="min-w-[144px] max-w-[220px]"
        />

        <Button
          type="button"
          size="sm"
          variant={moreOpen || secondaryCount > 0 ? 'soft' : 'ghost'}
          aria-expanded={moreOpen}
          icon={<SlidersHorizontal size={13} />}
          onClick={() => setMoreOpen(open => !open)}
        >
          <span>{ui.usageMoreFilters}</span>
          {secondaryCount > 0 && (
            <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--color-accent)] px-1 font-mono text-[10px] font-semibold text-white">
              {secondaryCount}
            </span>
          )}
        </Button>

        <Button
          type="button"
          size="sm"
          variant="primary"
          className="ml-auto"
          icon={<Search size={13} />}
          loading={fetching}
          disabled={!rangeValid}
          onClick={onQuery}
        >
          {ui.usageFilter}
        </Button>
      </div>

      {preset === 'custom' && (
        <div className="flex flex-wrap items-end gap-2.5 rounded-xl border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/50 p-2.5 text-xs">
          <label className="flex min-w-[190px] flex-1 flex-col gap-1 text-[var(--color-ink-muted)] @md:flex-initial">
            <span>{ui.usageFrom}</span>
            <Input size="sm" type="datetime-local" value={start} onChange={event => onStartChange(event.target.value)} />
          </label>
          <label className="flex min-w-[190px] flex-1 flex-col gap-1 text-[var(--color-ink-muted)] @md:flex-initial">
            <span>{ui.usageTo}</span>
            <Input size="sm" type="datetime-local" value={end} onChange={event => onEndChange(event.target.value)} />
          </label>
          <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--color-control-line)] bg-[var(--color-surface)] p-0.5">
            {([
              ['hour', ui.usageHour],
              ['day', ui.usageDay],
              ['month', ui.usageByMonth],
            ] as const).map(([unit, text]) => (
              <button
                key={unit}
                type="button"
                aria-pressed={bucket === unit}
                onClick={() => onBucketChange(unit)}
                className={cn(
                  'rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                  bucket === unit
                    ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
                )}
              >
                {text}
              </button>
            ))}
          </div>
          {!rangeValid && (
            <p role="alert" className="w-full text-xs text-[var(--color-danger)]">
              {ui.usageInvalid}
            </p>
          )}
        </div>
      )}

      {moreOpen && (
        <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/45 p-2.5 @md:grid-cols-3">
          <Select
            size="sm"
            value={filters.instance ?? ''}
            onValueChange={value => onFilterChange({ instance: value || undefined })}
            options={withAll(options.instances, ui.usageInstance)}
            aria-label={ui.usageInstance}
            className="w-full"
          />
          <UsageCombobox
            value={filters.user ?? ''}
            onChange={value => onFilterChange({ user: value || undefined })}
            options={options.users}
            label={ui.usageUser}
            allLabel={ui.usageAllOptions}
          />
          <UsageCombobox
            value={filters.chat ?? ''}
            onChange={value => onFilterChange({ chat: value || undefined })}
            options={options.chats}
            label={ui.usageChat}
            allLabel={ui.usageAllOptions}
          />
        </div>
      )}

      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--color-line)]/70 pt-2.5 text-xs">
          {activeChips.map(({ field, value }) => (
            <span
              key={field}
              className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--color-accent)_28%,var(--color-line))] bg-[var(--color-accent-soft)]/70 py-0.5 pr-1.5 pl-2.5 text-[var(--color-accent-strong)]"
            >
              <span className="text-[var(--color-ink-muted)]">{fieldNames[field]}</span>
              <span className="max-w-[180px] truncate font-medium">{labelFor(field, value)}</span>
              <button
                type="button"
                aria-label={`${ui.close} ${fieldNames[field]}`}
                onClick={() => onFilterChange({ [field]: undefined })}
                className="inline-flex h-4 w-4 items-center justify-center rounded-full transition-colors hover:bg-[color-mix(in_srgb,var(--color-accent)_18%,transparent)] cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={onClearFilters}
            className="ml-1 text-xs text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)] cursor-pointer"
          >
            {ui.usageClear}
          </button>
        </div>
      )}
    </SpotlightCard>
  );
}

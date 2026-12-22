import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, JSX, KeyboardEvent, ReactNode, RefObject } from 'react';
import { AlertTriangle, ChevronRight, Plus, Search, Trash2, X } from 'lucide-react';
import { fieldText, templateText } from '../i18n/catalog';
import { useUI } from '../i18n/UI';
import { cn } from '../lib/cn';
import type { Field, Template } from '../schema/model';
import { isSecretSet } from '../schema/patch';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { OptionSelect } from '../ui/NativeAdapters';
import { Sheet } from '../ui/Sheet';
import { Textarea } from '../ui/Textarea';
import { PendingEditsProvider, usePendingEdit, usePendingEdits } from './UnsavedChanges';

export const COLLAPSED_TAG_LIMIT = 6;
export const TAG_SEARCH_THRESHOLD = 12;
export const PREVIEW_CHIP_LIMIT = 3;
export const COLLECTION_SEARCH_THRESHOLD = 5;

export interface TagListControlProps {
  readonly id: string;
  readonly values: readonly string[];
  readonly required: boolean;
  readonly disabled?: boolean;
  readonly label: string;
  readonly onChange: (next: string[]) => void;
}

/**
 * TagListControl 以紧凑的标签输入形态编辑纯字符串列表；
 * 超出默认阈值时自动收起为「+N 项」，避免大量条目撑长配置页。
 */
export function TagListControl({
  id,
  values,
  required,
  disabled = false,
  label,
  onChange,
}: TagListControlProps): JSX.Element {
  const ui = useUI();
  const [draft, setDraft] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState('');

  const overflowCount = Math.max(0, values.length - COLLAPSED_TAG_LIMIT);
  const showAll = expanded || overflowCount === 0;
  const query = filter.trim().toLowerCase();

  const visibleEntries = useMemo(() => {
    const indexed = values.map((entry, index) => ({ entry, index }));
    if (showAll && query) {
      return indexed.filter(item => item.entry.toLowerCase().includes(query));
    }
    return showAll ? indexed : indexed.slice(0, COLLAPSED_TAG_LIMIT);
  }, [values, showAll, query]);

  const commitDraft = (): void => {
    const value = draft.trim();
    if (!value || disabled) return;
    onChange([...values, value]);
    setDraft('');
  };
  // 没按回车的文字也算未保存修改，保存时一并加入列表。
  usePendingEdit(!disabled && draft.trim() !== '', () => {
    commitDraft();
    return true;
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitDraft();
    } else if (event.key === 'Backspace' && draft === '' && values.length > 0 && !disabled) {
      event.preventDefault();
      onChange(values.slice(0, -1));
    }
  };

  return (
    <div id={id} className="w-full space-y-2">
      <div
        className={cn(
          'rounded-[var(--radius-sm)] border border-[var(--color-control-line)] bg-[var(--color-input-bg)] p-2 shadow-[0_1px_2px_rgba(31,42,68,0.04)] transition-[border-color,background-color,box-shadow] duration-150 hover:border-[color-mix(in_srgb,var(--color-ink-muted)_42%,var(--color-line))] focus-within:border-[var(--color-accent)] focus-within:bg-[var(--color-surface)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_16%,transparent)]',
          disabled && 'bg-[var(--color-input-bg-disabled)] opacity-70',
        )}
      >
        {showAll && values.length >= TAG_SEARCH_THRESHOLD && (
          <div className="mb-2 flex items-center gap-1.5 border-b border-[var(--color-line)]/70 pb-2">
            <Search size={13} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
            <input
              type="text"
              value={filter}
              onChange={event => setFilter(event.currentTarget.value)}
              placeholder={ui.searchCollectionItems}
              aria-label={ui.searchCollectionItems}
              className="min-w-0 flex-1 border-0 bg-transparent text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] outline-none"
            />
            {filter && (
              <button
                type="button"
                aria-label={ui.clearFilter}
                onClick={() => setFilter('')}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)] cursor-pointer disabled:cursor-not-allowed"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}

        {values.length > 0 && (
          <div
            className={cn(
              'mb-2 flex flex-wrap items-center gap-1.5',
              showAll && values.length > COLLAPSED_TAG_LIMIT && 'max-h-[196px] overflow-y-auto pr-1',
            )}
          >
            {visibleEntries.map(({ entry, index }) => (
              <span
                key={`${index}:${entry}`}
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink)] shadow-[0_1px_1px_rgba(31,42,68,0.03)]"
              >
                <span className="truncate font-mono text-[12px]">{entry}</span>
                {!disabled && (
                  <button
                    type="button"
                    aria-label={`${ui.removeRow} ${entry}`}
                    onClick={() => onChange(values.filter((_, at) => at !== index))}
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)] cursor-pointer disabled:cursor-not-allowed"
                  >
                    <X size={11} />
                  </button>
                )}
              </span>
            ))}

            {!showAll && overflowCount > 0 && (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="inline-flex items-center rounded-md bg-[var(--color-accent-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--color-accent-strong)] transition-colors hover:brightness-95 cursor-pointer disabled:cursor-not-allowed"
              >
                {ui.moreItems.replace('{count}', String(overflowCount))}
              </button>
            )}

            {expanded && overflowCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  setFilter('');
                }}
                className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)] cursor-pointer disabled:cursor-not-allowed"
              >
                {ui.collapseItems}
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            disabled={disabled}
            placeholder={ui.tagInputPlaceholder}
            aria-label={label}
            onChange={event => setDraft(event.currentTarget.value)}
            onKeyDown={handleKeyDown}
            className="h-7 min-w-0 flex-1 border-0 bg-transparent px-1 text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] outline-none"
          />
          <button
            type="button"
            disabled={disabled || draft.trim() === ''}
            aria-label={ui.addItem}
            onClick={commitDraft}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 text-xs font-medium text-[var(--color-ink)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-accent-strong)] disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
          >
            <Plus size={12} aria-hidden="true" />
            <span>{ui.addItem}</span>
          </button>
        </div>
      </div>

      {required && values.length === 0 && draft.trim() === '' && (
        <input
          required
          value=""
          aria-label={ui.emptyCollection}
          onChange={() => {}}
          className="sr-only"
        />
      )}
    </div>
  );
}

// 抽屉里的修改登记为未并入的编辑；返回的函数供「完成」与外层保存共用，未通过校验时返回 false。
function useCollectionDraft(
  modified: boolean,
  edits: ReturnType<typeof usePendingEdits>,
  form: RefObject<HTMLFormElement | null>,
  accept: () => boolean,
): () => boolean {
  const latest = useRef(accept);
  useLayoutEffect(() => { latest.current = accept; });
  const apply = (): boolean => edits.commit() && form.current !== null && form.current.reportValidity() && latest.current();
  usePendingEdit(modified || edits.active, apply);
  return apply;
}

interface AccordionRowProps {
  readonly rowId: number;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly summary: string;
  readonly badge?: string;
  readonly hint?: string;
  readonly hasError?: boolean;
  readonly disabled?: boolean;
  readonly onRemove: () => void;
  readonly children: ReactNode;
}

function CollectionRowCard({
  rowId,
  open,
  onToggle,
  summary,
  badge,
  hint,
  hasError = false,
  disabled = false,
  onRemove,
  children,
}: AccordionRowProps): JSX.Element {
  const ui = useUI();
  const bodyId = useId();
  return (
    <div
      data-collection-row-id={rowId}
      data-open={open || undefined}
      className={cn(
        'rounded-xl border bg-[var(--color-surface)] transition-colors',
        hasError
          ? 'border-[color-mix(in_srgb,var(--color-danger)_55%,var(--color-line))]'
          : open
            ? 'border-[color-mix(in_srgb,var(--color-accent)_40%,var(--color-line))] shadow-[var(--shadow-card)]'
            : 'border-[var(--color-line)] hover:border-[color-mix(in_srgb,var(--color-ink-muted)_40%,var(--color-line))]',
      )}
    >
      <div className="flex items-center gap-1.5 px-3 py-2.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium text-[var(--color-ink)] cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronRight
            size={15}
            aria-hidden="true"
            className={cn(
              'shrink-0 text-[var(--color-ink-muted)] transition-transform duration-150',
              open && 'rotate-90 text-[var(--color-accent)]',
            )}
          />
          <span className="truncate font-semibold">{summary}</span>
          {badge && (
            <span className="shrink-0 rounded-md bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--color-ink-muted)]">
              {badge}
            </span>
          )}
          {hasError && (
            <AlertTriangle size={14} className="shrink-0 text-[var(--color-danger)]" aria-hidden="true" />
          )}
          {hint && !open && (
            <span className="ml-auto hidden truncate text-xs font-normal text-[var(--color-ink-muted)] sm:inline">
              {hint}
            </span>
          )}
        </button>

        {!disabled && (
          <button
            type="button"
            aria-label={ui.removeRow}
            title={ui.removeRow}
            onClick={onRemove}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)] cursor-pointer disabled:cursor-not-allowed"
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        id={bodyId}
        inert={!open || undefined}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-180 ease-[var(--ease-out)]',
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="overflow-hidden">
          <div className="border-t border-[var(--color-line)]/75 bg-[color-mix(in_srgb,var(--color-surface-2)_32%,var(--color-surface))] px-3.5 py-3">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

interface SummaryBarProps {
  readonly id: string;
  readonly count: number;
  readonly previews: readonly string[];
  readonly hasError: boolean;
  readonly required: boolean;
  readonly disabled?: boolean;
  readonly onManage: () => void;
  readonly onAdd: () => void;
}

function CollectionSummaryBar({
  id,
  count,
  previews,
  hasError,
  required,
  disabled = false,
  onManage,
  onAdd,
}: SummaryBarProps): JSX.Element {
  const ui = useUI();
  const visiblePreviews = previews.slice(0, PREVIEW_CHIP_LIMIT);
  const overflow = Math.max(0, count - visiblePreviews.length);

  return (
    <div id={id} className="w-full">
      <div
        className={cn(
          'flex flex-col gap-2.5 rounded-xl border px-3.5 py-2.5 transition-colors sm:flex-row sm:flex-wrap sm:items-center sm:justify-between',
          hasError
            ? 'border-[color-mix(in_srgb,var(--color-danger)_50%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-danger)_6%,var(--color-surface))]'
            : 'border-[var(--color-line)] bg-[color-mix(in_srgb,var(--color-surface-2)_52%,var(--color-surface))]',
        )}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'tabular-nums inline-flex shrink-0 items-center rounded-md px-2 py-0.5 font-mono text-[11.5px] font-semibold',
              count > 0
                ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]'
                : 'bg-[var(--color-surface-2)] text-[var(--color-ink-muted)]',
            )}
          >
            {count > 0 ? ui.collectionCount.replace('{count}', String(count)) : ui.collectionEmpty}
          </span>

          {visiblePreviews.map((label, index) => (
            <span
              key={`${index}:${label}`}
              className="max-w-[200px] truncate rounded-md border border-[var(--color-line)]/85 bg-[var(--color-surface)] px-2 py-0.5 text-xs text-[var(--color-ink)]"
            >
              {label}
            </span>
          ))}

          {overflow > 0 && (
            <span className="tabular-nums font-mono text-[11px] font-medium text-[var(--color-ink-muted)]">
              {ui.moreItems.replace('{count}', String(overflow))}
            </span>
          )}

          {hasError && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-danger)]">
              <AlertTriangle size={13} aria-hidden="true" />
              <span>{ui.collectionHasErrors}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1.5">
          {!disabled && (
            <Button size="sm" variant="ghost" icon={<Plus size={13} />} onClick={onAdd}>
              {ui.addItem}
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={onManage}
            className="gap-1"
          >
            <span>{ui.manageCollection}</span>
            <ChevronRight size={13} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {required && count === 0 && (
        <input
          required
          value=""
          aria-label={ui.emptyCollection}
          onChange={() => {}}
          className="sr-only"
        />
      )}
    </div>
  );
}

export function objectItemSummary(
  row: Record<string, unknown>,
  children: readonly Field[],
  index: number,
  fallback: string,
): { title: string; badge?: string } {
  const priorityKeys = ['name', 'id', 'title', 'label', 'model', 'url', 'command'];
  let titleValue = '';
  let badgeValue: string | undefined;

  for (const candidate of priorityKeys) {
    const field = children.find(child => child.key === candidate && !child.secret);
    if (!field) continue;
    const raw = row[candidate];
    if (typeof raw === 'string' && raw.trim() !== '') {
      if (!titleValue) {
        titleValue = raw.trim();
      } else if (!badgeValue && candidate !== 'url') {
        badgeValue = raw.trim();
      }
    }
  }

  if (!titleValue) {
    for (const child of children) {
      if (child.secret) continue;
      const raw = row[child.key];
      if (typeof raw === 'string' && raw.trim() !== '') {
        titleValue = raw.trim();
        break;
      }
    }
  }

  if (!badgeValue) {
    const typeField = children.find(child => (child.key === 'type' || child.key === 'transport' || child.key === 'provider') && !child.secret);
    const rawBadge = typeField ? row[typeField.key] : undefined;
    if (typeof rawBadge === 'string' && rawBadge.trim() !== '' && rawBadge.trim() !== titleValue) {
      badgeValue = rawBadge.trim();
    }
  }

  return {
    title: titleValue || fallback.replace('{index}', String(index + 1)),
    badge: badgeValue,
  };
}

export function templateItemSummary(
  field: Field,
  value: Record<string, unknown> | undefined,
  messages: Record<string, unknown>,
  chooseTemplateLabel: string,
): { template?: Template; title: string; badge?: string; hint?: string } {
  const template = (field.templates ?? []).find(candidate => value && Object.hasOwn(value, candidate.key));
  if (!template) {
    return { title: chooseTemplateLabel };
  }
  const text = templateText(messages, template);
  const templateName = text.name ?? template.key;
  const hint = text.hint && !template.hideHintInList ? text.hint : undefined;

  if (!template.displayItem) {
    return { template, title: templateName, hint };
  }

  const parts = template.displayItem.split('.');
  let current = value?.[template.key] as Record<string, unknown> | undefined;
  let children = template.children;
  let leaf: Field | undefined;
  for (const part of parts) {
    leaf = children.find(child => child.key === part);
    if (!leaf || leaf.secret) return { template, title: templateName, hint };
    current = current && Object.hasOwn(current, part) ? (current[part] as Record<string, unknown>) : undefined;
    children = leaf.children ?? [];
  }
  if (current && leaf) {
    return {
      template,
      title: `${templateName} · ${String(current)}`,
      badge: templateName,
      hint,
    };
  }
  return { template, title: templateName, hint };
}

export interface ObjectListSheetControlProps {
  readonly id: string;
  readonly field: Field;
  readonly values: readonly Record<string, unknown>[];
  readonly path: string[];
  readonly messages: Record<string, unknown>;
  readonly missing: readonly string[];
  readonly disabled?: boolean;
  readonly createEmptyRow: () => Record<string, unknown>;
  readonly getOriginal: (row: object) => Record<string, unknown> | undefined;
  readonly preserveOriginal: (next: object, previous: object | undefined) => void;
  readonly hasMissingInRow: (index: number) => boolean;
  readonly renderRowFields: (args: {
    fields: Field[];
    value: Record<string, unknown>;
    original: Record<string, unknown> | undefined;
    path: string[];
    onChange: (next: Record<string, unknown>) => void;
  }) => ReactNode;
  readonly onChange: (next: Record<string, unknown>[]) => void;
}

/**
 * ObjectListSheetControl 将对象数组在主表单中折叠为单行摘要条，
 * 点击「管理」或「添加」后在二级抽屉中支持搜索、折叠编辑与校验后原子提交。
 */
export function ObjectListSheetControl({
  id,
  field,
  values,
  path,
  messages,
  disabled = false,
  createEmptyRow,
  getOriginal,
  preserveOriginal,
  hasMissingInRow,
  renderRowFields,
  onChange,
}: ObjectListSheetControlProps): JSX.Element {
  const ui = useUI();
  const text = fieldText(messages, field);
  const children = field.children ?? [];
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const edits = usePendingEdits();
  const serial = useRef(0);

  const [open, setOpen] = useState(false);
  const [draftRows, setDraftRows] = useState<{ rowId: number; value: Record<string, unknown> }[]>([]);
  const [openedRows, setOpenedRows] = useState(draftRows);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const [query, setQuery] = useState('');
  const search = (next: string): void => {
    // 被筛掉的行会卸载，先并入其中没按回车的文字。
    if (edits.commit()) setQuery(next);
  };

  const hasError = values.some((_, index) => hasMissingInRow(index));
  const previews = useMemo(
    () => values.map((row, index) => objectItemSummary(row, children, index, ui.itemLabelFallback).title),
    [values, children, ui.itemLabelFallback],
  );

  const openSheet = (startAdding: boolean): void => {
    const initial = values.map(value => ({ rowId: serial.current++, value }));
    const openSet = new Set<number>();
    initial.forEach((entry, index) => {
      if (hasMissingInRow(index)) openSet.add(entry.rowId);
    });
    if (startAdding) {
      const added = { rowId: serial.current++, value: createEmptyRow() };
      initial.push(added);
      openSet.add(added.rowId);
    }
    setDraftRows(initial);
    setOpenedRows(initial);
    setExpanded(openSet);
    setQuery('');
    setOpen(true);
  };

  const addDraftRow = (): void => {
    const added = { rowId: serial.current++, value: createEmptyRow() };
    setDraftRows(prev => [...prev, added]);
    setExpanded(prev => new Set(prev).add(added.rowId));
    setQuery('');
  };

  const toggleRow = (rowId: number): void => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return draftRows
      .map((entry, index) => {
        const info = objectItemSummary(entry.value, children, index, ui.itemLabelFallback);
        return { entry, index, info };
      })
      .filter(({ info, entry }) => {
        if (!q) return true;
        if (info.title.toLowerCase().includes(q) || info.badge?.toLowerCase().includes(q)) return true;
        return Object.values(entry.value).some(val => typeof val === 'string' && val.toLowerCase().includes(q));
      });
  }, [draftRows, children, query, ui.itemLabelFallback]);

  const apply = useCollectionDraft(open && draftRows !== openedRows, edits, form, () => {
    onChange(draftRows.map(entry => entry.value));
    setOpen(false);
    return true;
  });

  return (
    <PendingEditsProvider value={edits}>
      <CollectionSummaryBar
        id={id}
        count={values.length}
        previews={previews}
        hasError={hasError}
        required={field.required}
        disabled={disabled}
        onManage={() => openSheet(false)}
        onAdd={() => openSheet(true)}
      />

      <Sheet
        open={open}
        onOpenChange={setOpen}
        width="lg"
        nested
        title={
          <span className="inline-flex items-center gap-2">
            <span className="truncate">{text.description ?? field.key}</span>
            <span className="tabular-nums rounded-md bg-[var(--color-surface-2)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--color-ink-muted)]">
              {draftRows.length}
            </span>
          </span>
        }
        description={text.hint}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {ui.cancel}
            </Button>
            {!disabled && (
              <Button type="submit" form={formId} variant="primary">
                {ui.done}
              </Button>
            )}
          </>
        }
      >
        <form
          ref={form}
          id={formId}
          onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            apply();
          }}
          onInvalidCapture={event => {
            const container = (event.target as HTMLElement).closest<HTMLElement>('[data-collection-row-id]');
            const rawId = container?.dataset.collectionRowId;
            if (rawId) {
              const rowId = Number(rawId);
              setExpanded(prev => (prev.has(rowId) ? prev : new Set(prev).add(rowId)));
            }
          }}
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {draftRows.length >= COLLECTION_SEARCH_THRESHOLD ? (
              <div className="relative min-w-[180px] flex-1">
                <Search
                  size={14}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
                />
                <Input
                  size="sm"
                  value={query}
                  placeholder={ui.searchCollectionItems}
                  aria-label={ui.searchCollectionItems}
                  onChange={event => search(event.currentTarget.value)}
                  className="pl-8 pr-7"
                />
                {query && (
                  <button
                    type="button"
                    aria-label={ui.clearFilter}
                    onClick={() => setQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer disabled:cursor-not-allowed"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            ) : (
              <span className="text-xs text-[var(--color-ink-muted)]">
                {draftRows.length > 0 ? ui.collectionCount.replace('{count}', String(draftRows.length)) : ui.collectionEmpty}
              </span>
            )}
            {!disabled && (
              <Button size="sm" variant="soft" icon={<Plus size={14} />} onClick={addDraftRow}>
                {ui.addRow}
              </Button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-line)] px-4 py-8 text-center text-xs text-[var(--color-ink-muted)]">
              {query ? ui.noMatchingConfigFields : ui.collectionEmpty}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map(({ entry, index, info }) => (
                <CollectionRowCard
                  key={entry.rowId}
                  rowId={entry.rowId}
                  open={expanded.has(entry.rowId)}
                  onToggle={() => toggleRow(entry.rowId)}
                  summary={info.title}
                  badge={info.badge}
                  hasError={hasMissingInRow(index)}
                  disabled={disabled}
                  onRemove={() => setDraftRows(prev => prev.filter(item => item.rowId !== entry.rowId))}
                >
                  <div className="alona-config-nested-fields">
                    {renderRowFields({
                      fields: children,
                      value: entry.value,
                      original: getOriginal(entry.value),
                      path: [...path, String(index)],
                      onChange: next => {
                        preserveOriginal(next, entry.value);
                        setDraftRows(prev =>
                          prev.map(item => (item.rowId === entry.rowId ? { ...item, value: next } : item)),
                        );
                      },
                    })}
                  </div>
                </CollectionRowCard>
              ))}
            </div>
          )}

          {field.required && draftRows.length === 0 && (
            <input
              required
              value=""
              aria-label={ui.emptyCollection}
              onChange={() => {}}
              className="sr-only"
            />
          )}
        </form>
      </Sheet>
    </PendingEditsProvider>
  );
}

export interface TemplateListSheetControlProps {
  readonly id: string;
  readonly field: Field;
  readonly values: readonly Record<string, unknown>[];
  readonly path: string[];
  readonly messages: Record<string, unknown>;
  readonly disabled?: boolean;
  readonly templateDefaults: (fields: Field[]) => Record<string, unknown>;
  readonly getOriginal: (row: object) => Record<string, unknown> | undefined;
  readonly preserveOriginal: (next: object, previous: object | undefined) => void;
  readonly hasMissingInRow: (index: number) => boolean;
  readonly renderTemplateFields: (args: {
    template: Template;
    value: Record<string, unknown> | undefined;
    original: Record<string, unknown> | undefined;
    path: string[];
    onChange: (next: Record<string, unknown>) => void;
  }) => ReactNode;
  readonly onChange: (next: Record<string, unknown>[]) => void;
}

/**
 * TemplateListSheetControl 将模板列表（如 providers）在主表单中折叠为单行摘要条，
 * 在二级抽屉中提供模板选择、搜索过滤、折叠编辑与原子提交。
 */
export function TemplateListSheetControl({
  id,
  field,
  values,
  path,
  messages,
  disabled = false,
  templateDefaults,
  getOriginal,
  preserveOriginal,
  hasMissingInRow,
  renderTemplateFields,
  onChange,
}: TemplateListSheetControlProps): JSX.Element {
  const ui = useUI();
  const text = fieldText(messages, field);
  const templates = field.templates ?? [];
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const edits = usePendingEdits();
  const serial = useRef(0);

  const [open, setOpen] = useState(false);
  const [draftRows, setDraftRows] = useState<{ rowId: number; value: Record<string, unknown> }[]>([]);
  const [openedRows, setOpenedRows] = useState(draftRows);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const [query, setQuery] = useState('');
  const search = (next: string): void => {
    // 被筛掉的行会卸载，先并入其中没按回车的文字。
    if (edits.commit()) setQuery(next);
  };

  const hasError = values.some((_, index) => hasMissingInRow(index));
  const previews = useMemo(
    () => values.map(row => templateItemSummary(field, row, messages, ui.chooseTemplate).title),
    [field, values, messages, ui.chooseTemplate],
  );

  const openSheet = (startAdding: boolean): void => {
    const initial = values.map(value => ({ rowId: serial.current++, value }));
    const openSet = new Set<number>();
    initial.forEach((entry, index) => {
      const info = templateItemSummary(field, entry.value, messages, ui.chooseTemplate);
      if (hasMissingInRow(index) || !info.template) openSet.add(entry.rowId);
    });
    if (startAdding) {
      const added = { rowId: serial.current++, value: {} };
      initial.push(added);
      openSet.add(added.rowId);
    }
    setDraftRows(initial);
    setOpenedRows(initial);
    setExpanded(openSet);
    setQuery('');
    setOpen(true);
  };

  const addDraftRow = (): void => {
    const added = { rowId: serial.current++, value: {} };
    setDraftRows(prev => [...prev, added]);
    setExpanded(prev => new Set(prev).add(added.rowId));
    setQuery('');
  };

  const toggleRow = (rowId: number): void => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const updateRow = (rowId: number, next: Record<string, unknown>): void => {
    setDraftRows(prev =>
      prev.map(item => {
        if (item.rowId !== rowId) return item;
        preserveOriginal(next, item.value);
        return { ...item, value: next };
      }),
    );
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return draftRows
      .map((entry, index) => ({
        entry,
        index,
        info: templateItemSummary(field, entry.value, messages, ui.chooseTemplate),
      }))
      .filter(({ info }) => {
        if (!q) return true;
        return info.title.toLowerCase().includes(q) || (info.hint?.toLowerCase().includes(q) ?? false);
      });
  }, [draftRows, field, messages, query, ui.chooseTemplate]);

  const apply = useCollectionDraft(open && draftRows !== openedRows, edits, form, () => {
    onChange(draftRows.map(entry => entry.value));
    setOpen(false);
    return true;
  });

  return (
    <PendingEditsProvider value={edits}>
      <CollectionSummaryBar
        id={id}
        count={values.length}
        previews={previews}
        hasError={hasError}
        required={field.required}
        disabled={disabled}
        onManage={() => openSheet(false)}
        onAdd={() => openSheet(true)}
      />

      <Sheet
        open={open}
        onOpenChange={setOpen}
        width="lg"
        nested
        title={
          <span className="inline-flex items-center gap-2">
            <span className="truncate">{text.description ?? field.key}</span>
            <span className="tabular-nums rounded-md bg-[var(--color-surface-2)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--color-ink-muted)]">
              {draftRows.length}
            </span>
          </span>
        }
        description={text.hint}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {ui.cancel}
            </Button>
            {!disabled && (
              <Button type="submit" form={formId} variant="primary">
                {ui.done}
              </Button>
            )}
          </>
        }
      >
        <form
          ref={form}
          id={formId}
          onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            apply();
          }}
          onInvalidCapture={event => {
            const container = (event.target as HTMLElement).closest<HTMLElement>('[data-collection-row-id]');
            const rawId = container?.dataset.collectionRowId;
            if (rawId) {
              const rowId = Number(rawId);
              setExpanded(prev => (prev.has(rowId) ? prev : new Set(prev).add(rowId)));
            }
          }}
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {draftRows.length >= COLLECTION_SEARCH_THRESHOLD ? (
              <div className="relative min-w-[180px] flex-1">
                <Search
                  size={14}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
                />
                <Input
                  size="sm"
                  value={query}
                  placeholder={ui.searchCollectionItems}
                  aria-label={ui.searchCollectionItems}
                  onChange={event => search(event.currentTarget.value)}
                  className="pl-8 pr-7"
                />
                {query && (
                  <button
                    type="button"
                    aria-label={ui.clearFilter}
                    onClick={() => setQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer disabled:cursor-not-allowed"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            ) : (
              <span className="text-xs text-[var(--color-ink-muted)]">
                {draftRows.length > 0 ? ui.collectionCount.replace('{count}', String(draftRows.length)) : ui.collectionEmpty}
              </span>
            )}
            {!disabled && (
              <Button size="sm" variant="soft" icon={<Plus size={14} />} onClick={addDraftRow}>
                {ui.addRow}
              </Button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-line)] px-4 py-8 text-center text-xs text-[var(--color-ink-muted)]">
              {query ? ui.noMatchingConfigFields : ui.collectionEmpty}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map(({ entry, index, info }) => {
                const chosen = info.template;
                const chosenText = chosen ? templateText(messages, chosen) : undefined;
                const original = getOriginal(entry.value);
                return (
                  <CollectionRowCard
                    key={entry.rowId}
                    rowId={entry.rowId}
                    open={expanded.has(entry.rowId)}
                    onToggle={() => toggleRow(entry.rowId)}
                    summary={info.title}
                    hint={info.hint}
                    hasError={hasMissingInRow(index)}
                    disabled={disabled}
                    onRemove={() => setDraftRows(prev => prev.filter(item => item.rowId !== entry.rowId))}
                  >
                    <div className="space-y-3">
                      <OptionSelect
                        aria-label={text.description ?? field.key}
                        className="w-full"
                        required
                        disabled={disabled}
                        value={chosen?.key ?? ''}
                        onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                          const nextTemplate = templates.find(candidate => candidate.key === event.currentTarget.value);
                          updateRow(entry.rowId, nextTemplate ? { [nextTemplate.key]: templateDefaults(nextTemplate.children) } : {});
                        }}
                      >
                        <option value="">{ui.chooseTemplate}</option>
                        {templates.map(candidate => (
                          <option key={candidate.key} value={candidate.key}>
                            {templateText(messages, candidate).name}
                          </option>
                        ))}
                      </OptionSelect>

                      {chosenText?.hint && <p className="alona-field-hint m-0">{chosenText.hint}</p>}

                      {chosen && (
                        <div className="alona-config-nested-fields">
                          {renderTemplateFields({
                            template: chosen,
                            value: entry.value[chosen.key] as Record<string, unknown> | undefined,
                            original: (original && Object.hasOwn(original, chosen.key)
                              ? original[chosen.key]
                              : undefined) as Record<string, unknown> | undefined,
                            path: [...path, String(index), chosen.key],
                            onChange: next => updateRow(entry.rowId, { [chosen.key]: next }),
                          })}
                        </div>
                      )}
                    </div>
                  </CollectionRowCard>
                );
              })}
            </div>
          )}

          {field.required && draftRows.length === 0 && (
            <input
              required
              value=""
              aria-label={ui.emptyCollection}
              onChange={() => {}}
              className="sr-only"
            />
          )}
        </form>
      </Sheet>
    </PendingEditsProvider>
  );
}

interface DictRow {
  readonly id: number;
  readonly key: string;
  readonly kind: 'string' | 'number' | 'boolean' | 'json' | 'secret';
  readonly text: string;
  readonly editingSecret: boolean;
  readonly stored: unknown;
}

function toDictRow(key: string, value: unknown, id: number): DictRow {
  const kind: DictRow['kind'] = isSecretSet(value)
    ? 'secret'
    : typeof value === 'string'
      ? 'string'
      : typeof value === 'number'
        ? 'number'
        : typeof value === 'boolean'
          ? 'boolean'
          : 'json';
  return {
    id,
    key,
    kind,
    text: kind === 'secret' ? '' : kind === 'string' ? (value as string) : JSON.stringify(value),
    editingSecret: false,
    stored: value,
  };
}

function parseDictValue(row: DictRow): unknown {
  switch (row.kind) {
    case 'secret':
      return row.stored;
    case 'string':
      return row.text;
    case 'boolean':
      return row.text === 'true';
    case 'number': {
      const parsed = Number(row.text);
      if (!row.text.trim() || !Number.isFinite(parsed)) throw new Error('expected a finite number');
      return parsed;
    }
    case 'json':
      return JSON.parse(row.text);
  }
}

export interface DictSheetControlProps {
  readonly id: string;
  readonly field: Field;
  readonly value: Record<string, unknown>;
  readonly messages: Record<string, unknown>;
  readonly disabled?: boolean;
  readonly onChange: (next: Record<string, unknown>) => void;
}

/**
 * DictSheetControl 将键值对字典在主表单中折叠为单行摘要条，
 * 在二级抽屉中支持搜索、折叠行编辑、重复键/类型校验与原子提交。
 */
export function DictSheetControl({
  id,
  field,
  value,
  messages,
  disabled = false,
  onChange,
}: DictSheetControlProps): JSX.Element {
  const ui = useUI();
  const text = fieldText(messages, field);
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const edits = usePendingEdits();
  const serial = useRef(0);

  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<DictRow[]>([]);
  const [openedRows, setOpenedRows] = useState(rows);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const [query, setQuery] = useState('');
  const search = (next: string): void => {
    // 被筛掉的行会卸载，先并入其中没按回车的文字。
    if (edits.commit()) setQuery(next);
  };

  const entries = Object.entries(value ?? {});
  const previews = useMemo(() => entries.map(([key]) => key || '(empty)'), [entries]);

  const openSheet = (startAdding: boolean): void => {
    const initial = Object.entries(value ?? {}).map(([key, entry]) => toDictRow(key, entry, serial.current++));
    const openSet = new Set<number>();
    if (startAdding) {
      let nextKey = '';
      while (initial.some(row => row.key === nextKey)) nextKey += '_';
      const added = toDictRow(nextKey, '', serial.current++);
      initial.push(added);
      openSet.add(added.id);
    }
    setRows(initial);
    setOpenedRows(initial);
    setExpanded(openSet);
    setQuery('');
    setOpen(true);
  };

  const addDraftRow = (): void => {
    let nextKey = '';
    while (rows.some(row => row.key === nextKey)) nextKey += '_';
    const added = toDictRow(nextKey, '', serial.current++);
    setRows(prev => [...prev, added]);
    setExpanded(prev => new Set(prev).add(added.id));
    setQuery('');
  };

  const toggleRow = (rowId: number): void => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const updateRow = (rowId: number, changes: Partial<DictRow>): void => {
    setRows(prev => prev.map(row => (row.id === rowId ? { ...row, ...changes } : row)));
  };

  const kindLabel = (kind: DictRow['kind']): string => {
    switch (kind) {
      case 'string':
        return ui.stringValue;
      case 'number':
        return ui.numberValue;
      case 'boolean':
        return ui.booleanValue;
      case 'json':
        return ui.jsonValue;
      case 'secret':
        return ui.secretSet;
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => {
        if (!q) return true;
        return row.key.toLowerCase().includes(q) || row.text.toLowerCase().includes(q);
      });
  }, [rows, query]);

  const apply = useCollectionDraft(open && rows !== openedRows, edits, form, () => {
    if (rows.some((row, index) => rows.findIndex(other => other.key === row.key) !== index)) return false;
    const output: [string, unknown][] = [];
    for (const row of rows) {
      try {
        output.push([row.key, parseDictValue(row)]);
      } catch (err) {
        if (!(err instanceof Error)) throw err;
        return false;
      }
    }
    onChange(Object.fromEntries(output));
    setOpen(false);
    return true;
  });

  return (
    <PendingEditsProvider value={edits}>
      <CollectionSummaryBar
        id={id}
        count={entries.length}
        previews={previews}
        hasError={false}
        required={field.required}
        disabled={disabled}
        onManage={() => openSheet(false)}
        onAdd={() => openSheet(true)}
      />

      <Sheet
        open={open}
        onOpenChange={setOpen}
        width="lg"
        nested
        title={
          <span className="inline-flex items-center gap-2">
            <span className="truncate">{text.description ?? field.key}</span>
            <span className="tabular-nums rounded-md bg-[var(--color-surface-2)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--color-ink-muted)]">
              {rows.length}
            </span>
          </span>
        }
        description={text.hint}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {ui.cancel}
            </Button>
            {!disabled && (
              <Button type="submit" form={formId} variant="primary">
                {ui.done}
              </Button>
            )}
          </>
        }
      >
        <form
          ref={form}
          id={formId}
          onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            apply();
          }}
          onInvalidCapture={event => {
            const container = (event.target as HTMLElement).closest<HTMLElement>('[data-collection-row-id]');
            const rawId = container?.dataset.collectionRowId;
            if (rawId) {
              const rowId = Number(rawId);
              setExpanded(prev => (prev.has(rowId) ? prev : new Set(prev).add(rowId)));
            }
          }}
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {rows.length >= COLLECTION_SEARCH_THRESHOLD ? (
              <div className="relative min-w-[180px] flex-1">
                <Search
                  size={14}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
                />
                <Input
                  size="sm"
                  value={query}
                  placeholder={ui.searchCollectionItems}
                  aria-label={ui.searchCollectionItems}
                  onChange={event => search(event.currentTarget.value)}
                  className="pl-8 pr-7"
                />
                {query && (
                  <button
                    type="button"
                    aria-label={ui.clearFilter}
                    onClick={() => setQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer disabled:cursor-not-allowed"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            ) : (
              <span className="text-xs text-[var(--color-ink-muted)]">
                {rows.length > 0 ? ui.collectionCount.replace('{count}', String(rows.length)) : ui.collectionEmpty}
              </span>
            )}
            {!disabled && (
              <Button size="sm" variant="soft" icon={<Plus size={14} />} onClick={addDraftRow}>
                {ui.addRow}
              </Button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-line)] px-4 py-8 text-center text-xs text-[var(--color-ink-muted)]">
              {query ? ui.noMatchingConfigFields : ui.collectionEmpty}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map(({ row, index }) => {
                const duplicate = rows.some(other => other.id !== row.id && other.key === row.key);
                let parseError: string | undefined;
                try {
                  parseDictValue(row);
                } catch (err) {
                  if (!(err instanceof Error)) throw err;
                  parseError = err.message;
                }
                const title = row.key || ui.itemLabelFallback.replace('{index}', String(index + 1));

                return (
                  <CollectionRowCard
                    key={row.id}
                    rowId={row.id}
                    open={expanded.has(row.id)}
                    onToggle={() => toggleRow(row.id)}
                    summary={title}
                    badge={kindLabel(row.kind)}
                    hasError={duplicate || Boolean(parseError)}
                    disabled={disabled}
                    onRemove={() => setRows(prev => prev.filter(item => item.id !== row.id))}
                  >
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
                        <label className="flex flex-col gap-1 text-xs font-medium text-[var(--color-ink-muted)]">
                          <span>{ui.key}</span>
                          <Input
                            mono
                            value={row.key}
                            disabled={disabled}
                            invalid={duplicate}
                            ref={(input: HTMLInputElement | null) => {
                              input?.setCustomValidity(duplicate ? ui.duplicateKey : '');
                            }}
                            onChange={event => updateRow(row.id, { key: event.currentTarget.value })}
                          />
                        </label>

                        {row.kind !== 'secret' && (
                          <label className="flex flex-col gap-1 text-xs font-medium text-[var(--color-ink-muted)]">
                            <span>{ui.valueType}</span>
                            <OptionSelect
                              className="w-full"
                              disabled={disabled}
                              value={row.kind}
                              onChange={event => {
                                const kind = event.currentTarget.value as DictRow['kind'];
                                updateRow(row.id, {
                                  kind,
                                  text:
                                    kind === 'string'
                                      ? ''
                                      : kind === 'number'
                                        ? '0'
                                        : kind === 'boolean'
                                          ? 'false'
                                          : '{}',
                                });
                              }}
                            >
                              <option value="string">{ui.stringValue}</option>
                              <option value="number">{ui.numberValue}</option>
                              <option value="boolean">{ui.booleanValue}</option>
                              <option value="json">{ui.jsonValue}</option>
                            </OptionSelect>
                          </label>
                        )}
                      </div>

                      {duplicate && (
                        <p role="alert" className="alona-form-error-inline m-0">
                          {ui.duplicateKey}
                        </p>
                      )}

                      {row.kind === 'secret' ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-[var(--color-ink-muted)]">
                            {isSecretSet(row.stored) || row.stored !== '' ? ui.secretSet : ui.secretUnset}
                          </span>
                          {row.editingSecret ? (
                            <Input
                              type="password"
                              mono
                              disabled={disabled}
                              aria-label={ui.value}
                              autoComplete="new-password"
                              onChange={event =>
                                updateRow(row.id, {
                                  stored: event.currentTarget.value,
                                  text: event.currentTarget.value,
                                })
                              }
                            />
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={disabled}
                              onClick={() => updateRow(row.id, { editingSecret: true })}
                            >
                              {ui.modify}
                            </Button>
                          )}
                        </div>
                      ) : (
                        <label className="flex flex-col gap-1 text-xs font-medium text-[var(--color-ink-muted)]">
                          <span>{ui.value}</span>
                          {row.kind === 'boolean' ? (
                            <OptionSelect
                              className="w-full"
                              disabled={disabled}
                              value={row.text}
                              onChange={event => updateRow(row.id, { text: event.currentTarget.value })}
                            >
                              <option value="true">{ui.trueValue}</option>
                              <option value="false">{ui.falseValue}</option>
                            </OptionSelect>
                          ) : row.kind === 'json' ? (
                            <Textarea
                              mono
                              disabled={disabled}
                              value={row.text}
                              invalid={Boolean(parseError)}
                              ref={(textarea: HTMLTextAreaElement | null) => {
                                textarea?.setCustomValidity(parseError ? ui.invalidJSON : '');
                              }}
                              onChange={event => updateRow(row.id, { text: event.currentTarget.value })}
                            />
                          ) : (
                            <Input
                              mono={row.kind === 'number'}
                              disabled={disabled}
                              value={row.text}
                              invalid={Boolean(parseError)}
                              ref={(input: HTMLInputElement | null) => {
                                input?.setCustomValidity(parseError ? ui.invalidNumber : '');
                              }}
                              onChange={event => updateRow(row.id, { text: event.currentTarget.value })}
                            />
                          )}
                        </label>
                      )}

                      {parseError && (
                        <p role="alert" className="alona-form-error-inline m-0">
                          {row.kind === 'number' ? ui.invalidNumber : ui.invalidJSON} <code>{parseError}</code>
                        </p>
                      )}
                    </div>
                  </CollectionRowCard>
                );
              })}
            </div>
          )}

          {field.required && rows.length === 0 && (
            <input
              required
              value=""
              aria-label={ui.emptyCollection}
              onChange={() => {}}
              className="sr-only"
            />
          )}
        </form>
      </Sheet>
    </PendingEditsProvider>
  );
}

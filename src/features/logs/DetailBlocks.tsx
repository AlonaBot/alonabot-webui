import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type JSX, type ReactNode } from 'react';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { payloadPreview, parsePayload } from './executionFormat';

export type Field = [label: string, value: ReactNode, className?: string];

/** Panel 是详情区的内容面板，标题栏可带操作按钮。 */
export function Panel({ title, action, className, children }: { title?: string; action?: ReactNode; className?: string; children: ReactNode }): JSX.Element {
  return <section className="overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)]">
    {title && <header className="flex min-h-10 items-center justify-between gap-2 border-b border-[var(--color-line)] py-1 pr-1.5 pl-4">
      <h3 className="text-xs font-semibold text-[var(--color-ink-muted)]">{title}</h3>{action}
    </header>}
    <div className={cn('px-4 py-3', className)}>{children}</div>
  </section>;
}

/** Pager 显示当前页并前后翻页，总页数未知时只显示页码。 */
export function Pager({ page, count, hasNext = page < (count ?? 1), onChange }: { page: number; count?: number; hasNext?: boolean; onChange: (page: number) => void }): JSX.Element | null {
  const ui = useUI();
  if (page === 1 && !hasNext) return null;
  return <nav aria-label={ui.pagination} className="flex items-center justify-center gap-2 font-sans text-xs tabular-nums text-[var(--color-ink-muted)]">
    <Button size="sm" variant="ghost" iconOnly aria-label={ui.previousPage} disabled={page === 1} onClick={() => onChange(page - 1)}><ChevronLeft size={14} /></Button>
    <span>{page}{count !== undefined && ` / ${count}`}</span>
    <Button size="sm" variant="ghost" iconOnly aria-label={ui.nextPage} disabled={!hasNext} onClick={() => onChange(page + 1)}><ChevronRight size={14} /></Button>
  </nav>;
}

/** Paged 把已加载的长列表分页显示，不足一页时不显示翻页。 */
export function Paged<T>({ items, size, children }: { items: T[]; size: number; children: (items: T[]) => ReactNode }): JSX.Element {
  const [page, setPage] = useState(1);
  const count = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, count);
  return <>{children(items.slice((current - 1) * size, current * size))}<Pager page={current} count={count} onChange={setPage} /></>;
}

/** Fields 把「名称 + 内容」排成带分隔线的表格面板，名称列对齐。 */
export function Fields({ title, rows }: { title?: string; rows: Field[] }): JSX.Element {
  return <Panel title={title} className="p-0"><dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-8">
    {rows.map(([label, value, className]) => <div key={label} className="col-span-2 grid grid-cols-subgrid items-baseline border-b border-[var(--color-line)] px-4 py-2.5 last:border-b-0">
      <dt className="text-[var(--color-ink-muted)]">{label}</dt><dd className={cn('tabular-nums', className)}>{value}</dd>
    </div>)}
  </dl></Panel>;
}

function JsonEntry({ name, value }: { name: string; value: unknown }): JSX.Element {
  const [open, setOpen] = useState(false);
  const label = <span className="max-w-[45%] shrink-0 text-[var(--color-accent-strong)]">{name}</span>;
  const preview = payloadPreview(value);
  if (preview === null) {
    return <li className="flex gap-3 py-0.5 pl-5">{label}
      <span className={cn('min-w-0 whitespace-pre-wrap', typeof value !== 'string' && 'text-[var(--color-ink-muted)]')}>
        {typeof value === 'string' && value ? value : JSON.stringify(value)}</span>
    </li>;
  }
  return <li>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
      className="flex w-full cursor-pointer items-start gap-1.5 rounded py-0.5 text-left hover:bg-[var(--color-surface-2)]">
      <ChevronRight size={14} aria-hidden="true" className={cn('mt-0.5 shrink-0 text-[var(--color-ink-muted)] transition-transform', open && 'rotate-90')} />
      {label}{!open && <span className="ml-1.5 min-w-0 truncate text-[var(--color-ink-muted)]">{preview}</span>}
    </button>
    {open && <div className="ml-[6px] border-l border-[var(--color-line)] pl-2">
      {typeof value === 'string' ? <p className="max-h-80 overflow-auto whitespace-pre-wrap py-1 pl-3">{value}</p> : <JsonTree value={value as object} />}</div>}
  </li>;
}

const jsonPageSize = 10;

/** JsonTree 逐层展开 JSON，下级和长文本默认收起并显示一行摘要，条目多时分页。 */
export function JsonTree({ value }: { value: object }): JSX.Element {
  return <Paged items={Object.entries(value)} size={jsonPageSize}>{entries => <ul className="font-mono text-xs leading-relaxed">
    {entries.map(([name, child]) => <JsonEntry key={name} name={name} value={child} />)}
  </ul>}</Paged>;
}

/** Payload 把 JSON 显示成树，其他内容按原文显示。 */
export function Payload({ text }: { text: string }): JSX.Element {
  const value = parsePayload(text);
  return value ? <JsonTree value={value} /> : <p className="whitespace-pre-wrap leading-relaxed">{text}</p>;
}

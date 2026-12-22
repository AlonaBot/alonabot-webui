import { useEffect, useRef, type JSX } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Plus } from 'lucide-react';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { Select } from '../../ui/Select';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { hasProviderKey, type ConfiguredProvider } from './modelConfig';
import styles from './Models.module.css';
import { ProviderLabel, ProviderLogo } from './ProviderLogo';

export interface ProviderListProps {
  readonly providers: readonly ConfiguredProvider[];
  readonly current: string;
  /** 每个提供商在当前类型标签下的模型数量。 */
  readonly countOf: (provider: string) => number;
  readonly canAdd: boolean;
  readonly onSelect: (provider: string) => void;
  readonly onAdd: () => void;
}

/** ProviderList 切换当前提供商：宽度足够时是吸附的左侧列表，否则收成一个下拉框。 */
export function ProviderList({ providers, current, countOf, canAdd, onSelect, onAdd }: ProviderListProps): JSX.Element {
  const ui = useUI();
  const reduced = useReducedMotion();
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => { active.current?.scrollIntoView({ block: 'nearest' }); }, [current]);

  const summary = (provider: ConfiguredProvider): string =>
    [ui.modelCount.replace('{count}', String(countOf(provider.name))), !hasProviderKey(provider) && ui.providerNoKey].filter(Boolean).join(' · ');

  return <>
    <div className={styles.providerSelect}>
      <Select className="min-w-0 flex-1" aria-label={ui.modelProvider} value={current} onValueChange={onSelect}
        options={providers.map(provider => ({ value: provider.name, label: <ProviderLabel provider={provider} />, description: summary(provider) }))} />
      <Button variant="soft" icon={<Plus size={15} />} disabled={!canAdd} onClick={onAdd}>{ui.addProvider}</Button>
    </div>
    <aside className={styles.providerAside} aria-label={ui.providers}>
      <SpotlightCard contentClassName="flex max-h-[calc(100dvh-100px)] flex-col p-3">
        <div className="mb-2.5 flex items-center justify-between gap-2 pl-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-[var(--color-ink)]">{ui.providers}</h2>
            <span className="tabular-nums rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-ink-muted)]">{providers.length}</span>
          </div>
          <Button size="sm" variant="soft" icon={<Plus size={14} />} aria-label={ui.addProvider} disabled={!canAdd} onClick={onAdd}>{ui.add}</Button>
        </div>
        <div className="min-h-0 space-y-1 overflow-y-auto">
          {providers.map(provider => {
            const selected = provider.name === current;
            return <button
              key={provider.name}
              ref={selected ? active : undefined}
              type="button"
              title={provider.name}
              aria-current={selected ? 'page' : undefined}
              onClick={() => onSelect(provider.name)}
              className={cn(
                'relative flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 focus-visible:-outline-offset-2',
                selected ? 'text-[var(--color-ink)]' : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-2)]/70 hover:text-[var(--color-ink)]',
              )}
            >
              {selected && <motion.span
                layoutId="provider-active-rail"
                layoutDependency={current}
                transition={reduced ? { duration: 0.01 } : { type: 'spring', stiffness: 460, damping: 36 }}
                className="absolute inset-0 rounded-xl border border-[color-mix(in_srgb,var(--color-accent)_32%,var(--color-glass-border))] bg-[var(--color-accent-soft)]"
                aria-hidden="true"
              />}
              <ProviderLogo provider={provider} />
              <span className="relative z-10 min-w-0 flex-1">
                <span className="line-clamp-2 text-sm font-semibold [overflow-wrap:anywhere]">{provider.name}</span>
                <span className="block text-[11px] text-[var(--color-ink-muted)]">{summary(provider)}</span>
              </span>
            </button>;
          })}
        </div>
      </SpotlightCard>
    </aside>
  </>;
}

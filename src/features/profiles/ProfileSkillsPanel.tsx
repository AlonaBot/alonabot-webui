import { useState, type JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, ChevronDown, ChevronRight, RotateCcw, Search } from 'lucide-react';
import { getAgentSkills, type AgentSkill } from '../../api/agent';
import { useUI } from '../../i18n/UI';
import { useGroupExpansion } from '../../lib/useGroupExpansion';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { EmptyState, Skeleton } from '../../ui/EmptyState';
import { Select } from '../../ui/Select';
import { SelectionTools, toggle } from '../../ui/SelectionTools';
import { Switch } from '../../ui/Switch';
import { errorMessage } from '../../ui/toast';

/** 技能名到启用状态的映射；没有列出的技能跟随上一层，默认配置文件之上没有设置时启用。 */
export type SkillStates = Readonly<Record<string, boolean>>;

/** ProfileSkillsPanel 编辑一个配置文件可用的技能，修改写入所在表单的草稿。 */
export function ProfileSkillsPanel({
  agentID,
  own,
  defaults,
  onChange,
}: {
  agentID: string;
  /** 这个配置文件自己的设置。 */
  own: SkillStates;
  /** 默认配置文件的设置；编辑默认配置文件时不传。 */
  defaults?: SkillStates;
  onChange: (next: SkillStates) => void;
}): JSX.Element {
  const ui = useUI();
  const skills = useQuery({ queryKey: ['agent-skills', agentID], queryFn: () => getAgentSkills(agentID), refetchOnMount: 'always' });
  const [filter, setFilter] = useState('');
  const [state, setState] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const enabled = (skill: AgentSkill): boolean => skill.enabled && (own[skill.name] ?? defaults?.[skill.name] ?? true);
  const overridden = (skill: AgentSkill): boolean => defaults !== undefined && Object.hasOwn(own, skill.name);
  const apply = (names: readonly string[], on: boolean | null): void => {
    const next = { ...own };
    for (const name of names) {
      if (on === null) delete next[name];
      else next[name] = on;
    }
    onChange(next);
    setSelected(new Set());
  };

  const term = filter.trim().toLowerCase();
  const groups = useGroupExpansion(Boolean(term || state));
  const open = groups.isOpen(agentID);
  const all = skills.data?.skills ?? [];
  const visible = all.filter(skill =>
    `${skill.name} ${skill.description}`.toLowerCase().includes(term) &&
    (state === '' || (state === 'overridden' ? overridden(skill) : enabled(skill) === (state === 'enabled'))));
  const selectable = open ? visible.filter(skill => skill.enabled).map(skill => skill.name) : [];
  const chosen = selectable.filter(name => selected.has(name));

  if (skills.isLoading) return <Skeleton height={110} />;
  if (skills.error) {
    return (
      <div className="alona-plugins-error-banner flex flex-wrap items-center justify-between gap-2">
        <p role="alert">{errorMessage(skills.error)}</p>
        <Button size="sm" onClick={() => void skills.refetch()}>{ui.retry}</Button>
      </div>
    );
  }
  if (all.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/35 py-4">
        <EmptyState icon={<BookOpen size={20} />} title={ui.skillsNone} />
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-[160px] flex-1 sm:max-w-[280px]">
          <Search size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]" />
          <input
            type="search"
            aria-label={ui.searchSkills}
            placeholder={ui.searchSkills}
            value={filter}
            onChange={event => {
              setFilter(event.target.value);
              groups.resetFilter();
              setSelected(new Set());
            }}
            onKeyDown={event => {
              if (event.key === 'Enter') event.preventDefault();
            }}
            className="h-9 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] pr-3 pl-8.5 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
          />
        </div>
        <Select
          size="sm"
          variant="filled"
          aria-label={ui.skillStateFilter}
          value={state}
          onValueChange={next => {
            setState(next);
            groups.resetFilter();
            setSelected(new Set());
          }}
          options={[
            { value: '', label: ui.allSkills },
            { value: 'enabled', label: ui.skillEnabled },
            { value: 'disabled', label: ui.skillDisabled },
            ...(defaults ? [{ value: 'overridden', label: ui.toolStatusOverridden }] : []),
          ]}
        />
        <SelectionTools keys={selectable} selected={selected} onChange={setSelected} />
      </div>

      {chosen.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--color-accent)_35%,transparent)] bg-[var(--color-accent-soft)] px-3 py-2 text-xs">
          <span className="font-semibold text-[var(--color-accent-strong)]">{ui.selectedItems.replace('{count}', String(chosen.length))}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => apply(chosen, true)}>{ui.enableSkills}</Button>
            <Button size="sm" variant="secondary" onClick={() => apply(chosen, false)}>{ui.disableSkills}</Button>
            {defaults && (
              <Button size="sm" variant="secondary" icon={<RotateCcw size={13} />} onClick={() => apply(chosen, null)}>{ui.followDefault}</Button>
            )}
          </div>
        </div>
      )}

      {visible.length === 0 ? (
        <div className="rounded-xl border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/35 py-4">
          <EmptyState icon={<BookOpen size={20} />} title={ui.noEntries} />
        </div>
      ) : (
        <section aria-label={ui.sectionSkills} className="overflow-hidden rounded-xl border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/35">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => groups.setOpen([agentID], !open)}
            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--color-surface-2)]/65"
          >
            <span className="text-[var(--color-ink-muted)]">
              {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </span>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--color-line)] bg-[var(--color-surface)]">
              <BookOpen size={14} aria-hidden="true" />
            </span>
            <span className="truncate text-xs font-semibold text-[var(--color-ink)]">{ui.sectionSkills}</span>
            <span className="tabular-nums shrink-0 rounded-full bg-[var(--color-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-ink-muted)]">
              {visible.length}
            </span>
          </button>
          {open && (
            <div className="max-h-[min(440px,60dvh)] divide-y divide-[var(--color-line)]/70 overflow-y-auto border-t border-[var(--color-line)]/70 bg-[var(--color-surface)]/55 px-3.5">
              {visible.map(skill => (
                <div key={skill.name} className="flex items-center justify-between gap-3 py-2.5">
                  <Checkbox
                    className="min-w-0 flex-1"
                    aria-label={skill.name}
                    disabled={!skill.enabled}
                    checked={skill.enabled && selected.has(skill.name)}
                    onCheckedChange={on => setSelected(toggle(selected, skill.name, on))}
                    label={<span className="block min-w-0 space-y-0.5">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <code className="truncate font-mono text-xs font-semibold text-[var(--color-ink)]">{skill.name}</code>
                        {!skill.enabled && (
                          <span className="rounded-full bg-[var(--color-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-ink-muted)]">{ui.skillDisabledGlobally}</span>
                        )}
                      </span>
                      <span className="block truncate text-[11px] text-[var(--color-ink-muted)]" title={skill.description}>{skill.description}</span>
                    </span>}
                  />
                  {overridden(skill) && (
                    <Button size="sm" variant="ghost" iconOnly aria-label={`${ui.followDefault} ${skill.name}`} title={ui.followDefault} onClick={() => apply([skill.name], null)}>
                      <RotateCcw size={13} />
                    </Button>
                  )}
                  <Switch
                    size="sm"
                    aria-label={`${ui.skillEnabled} ${skill.name}`}
                    checked={enabled(skill)}
                    disabled={!skill.enabled}
                    onCheckedChange={on => apply([skill.name], on)}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

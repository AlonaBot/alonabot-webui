import { useCallback, useEffect, useState, type JSX } from 'react';
import { Plus, Search } from 'lucide-react';
import { listChats, type Chat } from '@/api/conversations';
import { listInstances, type AdapterInstance } from '@/api/instances';
import {
  assignInstanceProfile,
  assignSessionProfile,
  getProfileAssignments,
  listProfiles,
  type Profile,
  type ProfileAssignments,
} from '@/api/profiles';
import { useUI } from '@i18n/UI';
import { Button } from '@/ui/Button';
import { Dialog as SharedDialog } from '@/ui/Dialog';
import { EmptyState, Skeleton } from '@/ui/EmptyState';
import { Select } from '@/ui/Select';
import { errorMessage, toast } from '@/ui/toast';
import { profileLabel } from './profileLabel';

export function ProfileAssignmentsDialog({
  profile, initialAccount,
  open,
  onOpenChange,
  onChanged,
}: {
  profile?: Profile;
  initialAccount?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}): JSX.Element {
  const ui = useUI();
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [instances, setInstances] = useState<AdapterInstance[]>([]);
  const [assignments, setAssignments] = useState<ProfileAssignments | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [account, setAccount] = useState('');
  const [accountQuery, setAccountQuery] = useState('');
  const [manualProfile, setManualProfile] = useState('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [session, setSession] = useState('');

  const revealAccount = useCallback((element: HTMLButtonElement | null) => {
    element?.scrollIntoView({ block: 'nearest' });
  }, []);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoadError(null);
    try {
      const [accounts, assigned, directory, allProfiles] = await Promise.all([
        listInstances(), getProfileAssignments(), listChats(), listProfiles(),
      ]);
      if (signal?.aborted) return;
      setInstances(accounts);
      setAssignments(assigned);
      setChats(directory);
      setProfiles(allProfiles);
    } catch (error) {
      if (signal?.aborted) return;
      setLoadError(errorMessage(error));
      toast.error(error);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setAssignments(null);
    setLoadError(null);
    setAccount(initialAccount ?? '');
    setAccountQuery('');
    setManualProfile(profile?.id ?? '');
    setAdding(false);
    setQuery('');
    setSession('');
    void load(controller.signal);
    return () => controller.abort();
  }, [open, profile?.id, initialAccount, load]);

  async function mutate(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    const errors: string[] = [];
    try {
      await action();
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    try {
      setAssignments(await getProfileAssignments());
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    onChanged();
    if (errors.length) toast.error(errors.join('\n'));
    setBusy(false);
  }

  const filtered = instances.filter(item => `${item.instance_id} ${item.adapter_id}`.toLowerCase().includes(accountQuery.trim().toLowerCase()));
  const current = filtered.find(item => item.instance_id === account)?.instance_id ?? filtered[0]?.instance_id;
  const options = profiles.map(item => ({ value: item.id, label: profileLabel(item, ui.defaultProfile) }));
  const fallback = current && assignments && Object.hasOwn(assignments.instances, current) ? assignments.instances[current] : 'default';
  const inherited = options.find(item => item.value === fallback)?.label ?? fallback;
  const assigned = new Map(assignments?.sessions.map(item => [item.session, item.profile]));
  const sessions = new Map(chats.filter(chat => chat.instance_id === current).map(chat => [chat.session, chat.title]));
  for (const sid of assigned.keys()) {
    if (sid.startsWith(`${current}:`) && !sessions.has(sid)) sessions.set(sid, '');
  }
  const visible = [...sessions].filter(([sid, title]) => `${sid} ${title}`.toLowerCase().includes(query.trim().toLowerCase()));
  const scopeCount = profile && [...sessions.keys()].filter(sid => (assigned.get(sid) ?? fallback) === profile.id).length;
  const choose = (id: string) => { setAccount(id); setManualProfile(profile?.id ?? ''); setSession(''); setQuery(''); setAdding(false); };
  const search = (value: string, change: (value: string) => void, label: string) => (
    <label className="relative block">
      <Search size={14} aria-hidden className="absolute top-3 left-3 text-[var(--color-ink-muted)]" />
      <input type="search" value={value} onChange={event => change(event.target.value)} aria-label={label} placeholder={label}
        className="h-9 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] pr-3 pl-9 text-sm focus:border-[var(--color-accent)]" />
    </label>
  );
  return (
    <SharedDialog
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      anchorTop
      title={!profile ? ui.sessionProfiles : ui.scopeDialogTitle.replace('{name}', profileLabel(profile, ui.defaultProfile))}
      footer={
        <Button variant="primary" onClick={() => onOpenChange(false)}>
          {ui.done}
        </Button>
      }
    >
      {!assignments ? (
        loadError ? (
          <EmptyState
            size="sm"
            tone="error"
            title={ui.configLoadFailed}
            description={loadError}
            action={<Button size="sm" onClick={() => void load()}>{ui.retry}</Button>}
          />
        ) : (
          <Skeleton height={160} />
        )
      ) : (
        <fieldset disabled={busy} className="grid h-[min(60dvh,540px)] min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-4 border-0 p-0 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:grid-rows-1">
          <aside className="hidden min-h-0 flex-col gap-3 border-r border-[var(--color-line)] pr-4 md:flex">
            {search(accountQuery, value => { setAccountQuery(value); setAdding(false); setSession(''); }, ui.findAccount)}
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              {filtered.map(item => {
                const id = item.instance_id;
                const selected = id === current;
                const effective = Object.hasOwn(assignments.instances, id) ? assignments.instances[id] : 'default';
                return <button key={id} type="button" aria-pressed={selected} onClick={() => choose(id)}
                  ref={selected && initialAccount === id && !accountQuery ? revealAccount : undefined}
                  className="block w-full rounded-xl px-3 py-2 text-left hover:bg-[var(--color-surface-2)] aria-pressed:bg-[color-mix(in_srgb,var(--color-accent)_12%,transparent)] aria-pressed:text-[var(--color-accent)]">
                  <span className="block truncate text-sm font-semibold">{id}</span>
                  <span className="block truncate text-xs text-[var(--color-ink-muted)]">{item.adapter_id} · {options.find(option => option.value === effective)?.label ?? effective}</span>
                </button>;
              })}
              {!filtered.length && <EmptyState size="sm" title={ui.noEntries} />}
            </div>
          </aside>
          <div className="md:hidden">{!instances.length ? <EmptyState size="sm" title={ui.noEntries} /> : <Select className="w-full" aria-label={ui.findAccount} value={current ?? ''} options={instances.map(item => ({ value: item.instance_id, label: item.instance_id }))} onValueChange={id => { setAccountQuery(''); choose(id); }} />}</div>
          {current && <section className="flex min-h-0 min-w-0 flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0"><h3 className="truncate text-sm font-semibold">{current}</h3><span className="block truncate text-xs text-[var(--color-ink-muted)]">{ui.accountDefault}{profile && ` · ${ui.sessionCount.replace('{count}', String(scopeCount))} · ${profileLabel(profile, ui.defaultProfile)}`}</span></div>
              <Select size="sm" className="max-w-[55%]" aria-label={ui.accountDefault} disabled={busy} value={fallback} options={options}
                onValueChange={id => void mutate(() => assignInstanceProfile(current, id === 'default' ? null : id))} />
            </div>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">{search(query, setQuery, ui.findSession)}</div>
              <Button size="sm" variant="soft" icon={<Plus size={13} />} onClick={() => setAdding(!adding)}>{ui.addSession}</Button>
            </div>
            <div className="min-h-0 flex-1 divide-y divide-[var(--color-line)] overflow-y-auto overscroll-contain" key={`${current}-${adding}`}>
              {adding && <form className="space-y-2 pb-3" onSubmit={event => {
                event.preventDefault();
                void mutate(async () => {
                  await assignSessionProfile({ session: session.trim(), profile: manualProfile || fallback });
                  setSession(''); setAdding(false);
                });
              }}>
                <input required aria-label={ui.manualSession} placeholder={`${current}:group:123`} value={session} onChange={event => setSession(event.target.value)} className="h-9 w-full rounded-lg border border-[var(--color-control-line)] bg-[var(--color-surface)] px-3 font-mono text-xs" />
                <div className="flex flex-wrap justify-end gap-2">
                  <Select aria-label={ui.configProfile} size="sm" value={manualProfile || fallback} options={options} onValueChange={setManualProfile} />
                  <Button type="submit" size="sm" variant="primary" disabled={!session.trim().startsWith(`${current}:`)}>{ui.addSession}</Button>
                </div>
              </form>}
              {visible.map(([sid, title]) => <div key={sid} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0 flex-[1_1_10rem]"><p className="truncate text-sm font-medium" title={title || sid}>{title || sid}</p>
                  <p title={sid} className="truncate font-mono text-xs text-[var(--color-ink-muted)]">{sid}</p></div>
                <Select aria-label={`${ui.configProfile} ${sid}`} size="sm" className="w-48 max-w-full" disabled={busy} value={assigned.get(sid) ?? ''}
                  options={[{ value: '', label: `${ui.inheritAccount} · ${inherited}` }, ...options]}
                  onValueChange={id => void mutate(() => assignSessionProfile({ session: sid, profile: id || null }))} />
              </div>)}
              {!visible.length && <EmptyState size="sm" title={ui.noEntries} />}
            </div>
          </section>}
        </fieldset>
      )}
    </SharedDialog>
  );
}

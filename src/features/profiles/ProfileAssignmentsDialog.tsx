import { useCallback, useEffect, useState, type JSX } from 'react';
import { Plus, Search, X } from 'lucide-react';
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
import { Switch } from '@/ui/Switch';
import { errorMessage, toast } from '@/ui/toast';
import { chatProfile } from '@/features/accounts/accountState';
import { profileLabel } from './profileLabel';

export function ProfileAssignmentsDialog({
  profile,
  open,
  onOpenChange,
  onChanged,
}: {
  profile: Profile;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}): JSX.Element {
  const ui = useUI();
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [instances, setInstances] = useState<AdapterInstance[]>([]);
  const [assignments, setAssignments] = useState<ProfileAssignments | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [session, setSession] = useState('');

  const load = useCallback(async (): Promise<void> => {
    setLoadError(null);
    const [insts, assigned, directory, allProfiles] = await Promise.all([
      listInstances(),
      getProfileAssignments(),
      listChats(),
      listProfiles(),
    ]);
    setInstances(insts);
    setAssignments(assigned);
    setChats(directory);
    setProfiles(allProfiles);
  }, []);

  const reload = useCallback(async (): Promise<void> => {
    try {
      await load();
    } catch (error) {
      setLoadError(errorMessage(error));
      toast.error(error);
    }
  }, [load]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setAssignments(null);
    setLoadError(null);
    setAdding(false);
    setQuery('');
    setSession('');
    void Promise.all([
      listInstances(),
      getProfileAssignments(),
      listChats(),
      listProfiles(),
    ]).then(
      ([insts, assigned, directory, allProfiles]) => {
        if (!active) return;
        setInstances(insts);
        setAssignments(assigned);
        setChats(directory);
        setProfiles(allProfiles);
      },
      error => {
        if (!active) return;
        setLoadError(errorMessage(error));
        toast.error(error);
      },
    );
    return () => {
      active = false;
    };
  }, [open, profile.id]);

  async function mutate(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    const errors: string[] = [];
    try {
      await action();
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    try {
      await load();
      onChanged();
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    if (errors.length) toast.error(errors.join('\n'));
    setBusy(false);
  }

  const matches = (text: string): boolean => text.toLowerCase().includes(query.trim().toLowerCase());
  const dedicated =
    assignments?.sessions.filter(item => item.profile === profile.id && matches(item.session)) ?? [];
  const inherited = assignments
    ? chats.filter(
        chat =>
          chatProfile(assignments, chat) === profile.id &&
          !assignments.sessions.some(item => item.session === chat.session) &&
          matches(`${chat.session} ${chat.title}`),
      )
    : [];

  return (
    <SharedDialog
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      anchorTop
      title={ui.scopeDialogTitle.replace('{name}', profileLabel(profile, ui.defaultProfile))}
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
            action={<Button size="sm" onClick={() => reload()}>{ui.retry}</Button>}
          />
        ) : (
          <Skeleton height={160} />
        )
      ) : (
        <fieldset disabled={busy} className="m-0 space-y-5 border-0 p-0">
          <div className="relative">
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]"
            />
            <input
              type="search"
              aria-label={ui.searchScope}
              placeholder={ui.searchScope}
              value={query}
              onChange={event => setQuery(event.target.value)}
              className="h-9 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] pr-3 pl-8.5 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
            />
          </div>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold tracking-wider text-[var(--color-ink-muted)] uppercase">
              {ui.accountDefault}
            </h3>
            <div className="divide-y divide-[var(--color-line)]/70 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/50 px-3">
              {instances
                .filter(inst => matches(inst.instance_id))
                .map(inst => {
                  const assigned = assignments.instances[inst.instance_id];
                  const assignedProfile = profiles.find(p => p.id === (assigned ?? 'default'));
                  const assignedName = assignedProfile ? profileLabel(assignedProfile, ui.defaultProfile) : (assigned ?? ui.defaultProfile);
                  return (
                    <div key={inst.instance_id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-sm font-medium text-[var(--color-ink)]">
                          {inst.instance_id}
                        </p>
                        <p className="text-xs text-[var(--color-ink-muted)]">
                          {ui.accountDefaultDesc
                            .replace('{count}', String(chats.filter(chat => chat.instance_id === inst.instance_id).length))
                            .replace('{profile}', assignedName)}
                        </p>
                      </div>
                      <Switch
                        aria-label={inst.instance_id}
                        checked={assigned === profile.id}
                        onCheckedChange={checked =>
                          void mutate(() => assignInstanceProfile(inst.instance_id, checked ? profile.id : null))
                        }
                      />
                    </div>
                  );
                })}
              {instances.length === 0 && (
                <EmptyState size="sm" title={ui.noEntries} />
              )}
            </div>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-wider text-[var(--color-ink-muted)] uppercase">
                {ui.dedicatedSessions}
              </h3>
              <Button size="sm" variant="soft" icon={<Plus size={13} />} onClick={() => setAdding(!adding)}>
                {ui.addSession}
              </Button>
            </div>

            {adding && (
              <form
                className="space-y-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 p-3"
                onSubmit={event => {
                  event.preventDefault();
                  setSubmitting(true);
                  void mutate(async () => {
                    await assignSessionProfile({ session, profile: profile.id });
                    setAdding(false);
                  }).finally(() => setSubmitting(false));
                }}
              >
                <label className="block space-y-1 text-xs font-medium text-[var(--color-ink-muted)]">
                  <span className="block">{ui.manualSession}</span>
                  <input
                    required
                    list="profile-session-directory"
                    placeholder={ui.manualSessionExample}
                    value={session}
                    onChange={event => setSession(event.target.value)}
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--color-control-line)] bg-[var(--color-surface)] px-3 font-mono text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                  />
                </label>
                <datalist id="profile-session-directory">
                  {chats.map(chat => (
                    <option key={chat.session} value={chat.session}>
                      {chat.title}
                    </option>
                  ))}
                </datalist>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" variant="primary" loading={submitting} disabled={!session.trim()}>
                    {ui.addSession}
                  </Button>
                </div>
              </form>
            )}

            <div className="divide-y divide-[var(--color-line)]/70 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/50 px-3">
              {dedicated.map(item => (
                <div
                  key={item.session}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--color-ink)]">
                      {chats.find(chat => chat.session === item.session)?.title ||
                        item.session}
                    </p>
                    <p className="truncate font-mono text-xs text-[var(--color-ink-muted)]">
                      {item.session}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    iconOnly
                    aria-label={`${ui.removeRow} ${item.session}`}
                    onClick={() =>
                      mutate(() =>
                        assignSessionProfile({ session: item.session, profile: null }),
                      )
                    }
                  >
                    <X size={15} />
                  </Button>
                </div>
              ))}
              {dedicated.length === 0 && (
                <EmptyState size="sm" title={ui.noDedicatedSessions} />
              )}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold tracking-wider text-[var(--color-ink-muted)] uppercase">
              {ui.inheritedSessions}
            </h3>
            <div className="divide-y divide-[var(--color-line)]/70 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/50 px-3">
              {inherited.map(chat => (
                <div key={chat.session} className="py-2.5">
                  <p className="truncate text-sm font-medium text-[var(--color-ink)]">{chat.title || chat.session}</p>
                  <p className="truncate font-mono text-xs text-[var(--color-ink-muted)]">
                    {chat.instance_id} · {chat.session}
                  </p>
                </div>
              ))}
              {inherited.length === 0 && (
                <EmptyState size="sm" title={ui.noEntries} />
              )}
            </div>
          </section>
        </fieldset>
      )}
    </SharedDialog>
  );
}

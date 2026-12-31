import { useState, type JSX } from 'react';
import { Search } from 'lucide-react';
import type { AdapterInstance } from '@/api/instances';
import { assignSessionProfile } from '@/api/profiles';
import { profileLabel } from '@/features/profiles/profileLabel';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { relativeTime } from '@/lib/relativeTime';
import { useUISettings } from '@/shell/settings';
import { EmptyState } from '@/ui/EmptyState';
import { Pagination } from '@/ui/Pagination';
import { Select } from '@/ui/Select';
import { Sheet } from '@/ui/Sheet';
import { TabBar } from '@/ui/Tabs';
import { AccountAvatar, AccountStatus, ChatTypeIcon, profileOptions, useAssignProfile, type AccountDirectory } from './AccountCard';
import { accountProfile, accountSessions, unknownSession } from './accountState';

/** 桌面弹窗不滚动就能连同分页一起显示的会话数。 */
const pageSize = 7;

interface AccountSessionsDialogProps {
  readonly instance: AdapterInstance;
  readonly directory: AccountDirectory;
  readonly onClose: () => void;
}

/** AccountSessionsDialog 列出账号的全部会话并逐个选择配置文件，选完立即保存。 */
export function AccountSessionsDialog({ instance, directory: { chats, profiles, assignments }, onClose }: AccountSessionsDialogProps): JSX.Element {
  const ui = useUI();
  const { locale } = useUISettings();
  const assign = useAssignProfile();
  const [query, setQuery] = useState('');
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const { instance_id: id } = instance;

  const sessions = accountSessions(chats, assignments, id);
  const assigned = new Map(assignments.sessions.map(item => [item.session, item.profile]));
  const own = sessions.filter(item => assigned.has(item.session));
  const typed = query.trim();
  const visible = (assignedOnly ? own : sessions).filter(item => `${item.title} ${item.session}`.toLowerCase().includes(typed.toLowerCase()));
  // 粘贴完整会话 ID 时，还没聊过的会话也能直接选择配置文件。
  if (!assignedOnly && typed.startsWith(`${id}:`) && typed.length > id.length + 1 && !sessions.some(item => item.session === typed)) visible.push(unknownSession(typed));
  const current = Math.min(page, Math.max(1, Math.ceil(visible.length / pageSize)));

  const options = profileOptions(profiles, ui.defaultProfile);
  const fallback = accountProfile(assignments, id);
  const inherited = profileLabel(profiles.find(profile => profile.id === fallback) ?? { id: fallback, name: fallback }, ui.defaultProfile);

  return <Sheet open centered onOpenChange={open => { if (!open) onClose(); }} description={<AccountStatus instance={instance} />}
    title={<span className="flex items-center gap-2.5"><AccountAvatar instance={instance} size={32} /><span className="truncate">{ui.accountSessionsTitle.replace('{name}', id)}</span></span>}>
    <div className="flex flex-wrap items-center gap-2 pb-2">
      <label className="relative block min-w-[200px] flex-1">
        <Search size={14} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-muted)]" />
        <input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} aria-label={ui.findAccountSession} placeholder={ui.findAccountSession}
          className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--color-control-line)] bg-[var(--color-input-bg)] pr-3 pl-9 text-sm focus:border-[var(--color-accent)]" />
      </label>
      <TabBar variant="pill" aria-label={ui.configProfile} value={assignedOnly ? 'assigned' : 'all'} onValueChange={value => { setAssignedOnly(value === 'assigned'); setPage(1); }}
        items={[{ value: 'all', label: ui.all, count: sessions.length }, { value: 'assigned', label: ui.assignedSessions, count: own.length }]} />
    </div>
    <ul className="divide-y divide-[var(--color-line)]">
      {visible.slice((current - 1) * pageSize, current * pageSize).map(item => <li key={item.session} className="flex items-center gap-3 py-2.5">
        <ChatTypeIcon type={item.chat_type} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={item.title || item.session}>{item.title || item.session}</p>
          {item.title && <p className="truncate font-mono text-xs text-[var(--color-ink-muted)]" title={item.session}>{item.session}</p>}
        </div>
        {item.last_active_at && <time className="hidden shrink-0 text-xs text-[var(--color-ink-muted)] sm:block" dateTime={item.last_active_at}>{relativeTime(item.last_active_at, locale)}</time>}
        <Select size="sm" className={cn('w-40 shrink-0 sm:w-44', !assigned.has(item.session) && 'text-[var(--color-ink-muted)]')} aria-label={`${item.session} ${ui.configProfile}`}
          value={assigned.get(item.session) ?? ''} options={[{ value: '', label: `${ui.inheritAccount} · ${inherited}` }, ...options]}
          onValueChange={profile => void assign(() => assignSessionProfile({ session: item.session, profile: profile || null }))} />
      </li>)}
    </ul>
    {!visible.length && <EmptyState size="sm" title={typed || assignedOnly ? ui.noMatchingConversations : ui.noAccountChatsHint} />}
    <Pagination page={current} total={visible.length} size={pageSize} onChange={setPage} />
  </Sheet>;
}

import { useState, type JSX, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Hash, MessageSquare, MoreHorizontal, Settings2, Star, Trash2, User, Users } from 'lucide-react';
import type { Chat } from '@/api/conversations';
import type { AdapterInstance } from '@/api/instances';
import { assignInstanceProfile, type Profile, type ProfileAssignments } from '@/api/profiles';
import { profileColorToken } from '@/features/profiles/profileColors';
import { profileLabel } from '@/features/profiles/profileLabel';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { relativeTime } from '@/lib/relativeTime';
import { useUISettings } from '@/shell/settings';
import { Button } from '@/ui/Button';
import { Skeleton } from '@/ui/EmptyState';
import { Menu, MenuItem, MenuSeparator } from '@/ui/Menu';
import { PulseDot } from '@/ui/PulseDot';
import { Select, type SelectOption } from '@/ui/Select';
import { Switch } from '@/ui/Switch';
import { toast } from '@/ui/toast';
import { accountProfile, accountSessions, adapterReady } from './accountState';
import { AdapterIcon, adapterLabel } from './AddAccountDialog';

/** 账号状态的样式与文案；适配器不可用时另行提示。 */
const instanceStates = {
  running: { tone: 'running', label: 'statusOnline' },
  reconnecting: { tone: 'waking', label: 'statusReconnecting' },
  failed: { tone: 'danger', label: 'statusFailed' },
  stopped: { tone: 'off', label: 'statusStopped' },
} as const;

const toneText = {
  running: 'text-[var(--color-success)]',
  waking: 'text-[var(--color-warning-ink)]',
  danger: 'text-[var(--color-danger)]',
  off: 'text-[var(--color-ink-muted)]',
} as const;

/** 账号当前的问题，action 是可以就地处理它的按钮。 */
export interface AccountIssue {
  readonly text: string;
  readonly action?: ReactNode;
}

/** 卡片和会话弹窗共用的会话与配置文件，三项都读到后才可用。 */
export interface AccountDirectory {
  readonly chats: Chat[];
  readonly profiles: Profile[];
  readonly assignments: ProfileAssignments;
}

/** AccountCardFrame 提供账号卡片的外框，读取期间的占位也使用它。 */
export function AccountCardFrame({ children, onClick }: { children: ReactNode; onClick?: () => void }): JSX.Element {
  return <article
    className={cn('flex min-h-[150px] min-w-0 flex-col gap-3 rounded-[18px] border border-[var(--color-glass-border)] bg-[var(--color-glass-surface)] p-4 shadow-[var(--shadow-card)] transition-colors duration-150',
      onClick && 'cursor-pointer hover:border-[color-mix(in_srgb,var(--color-accent)_40%,var(--color-line))]')}
    onClick={event => {
      const target = event.target as Element;
      // 菜单等 Portal 内容的点击也会沿 React 树冒泡到这里，须排除卡片 DOM 之外的目标。
      if (event.currentTarget.contains(target) && !target.closest('a, button')) onClick?.();
    }}>
    {children}
  </article>;
}

export function AccountAvatar({ instance, size }: { instance: AdapterInstance; size: number }): JSX.Element {
  return <span className={cn('grid shrink-0 place-items-center rounded-xl bg-[var(--color-surface-2)]', instance.state === 'stopped' && 'opacity-55')} style={{ width: size, height: size }}>
    <AdapterIcon adapterID={instance.adapter_id} size={size / 2} />
  </span>;
}

/** AccountStatus 显示平台名与账号状态；适配器不可用时状态固定为不可用。 */
export function AccountStatus({ instance }: { instance: AdapterInstance }): JSX.Element {
  const ui = useUI();
  const { tone, label } = adapterReady(instance) ? instanceStates[instance.state] : { tone: 'waking', label: 'statusUnavailable' } as const;
  return <span className="flex min-w-0 items-center gap-2 text-xs text-[var(--color-ink-muted)]">
    <span className="truncate">{adapterLabel(ui, instance.adapter_id)}</span>
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 font-medium', toneText[tone])}><PulseDot tone={tone} size="sm" />{ui[label]}</span>
  </span>;
}

/** AccountIssueLine 让报错只占一行，点击后展开全文，避免撑高同排的卡片。 */
export function AccountIssueLine({ issue, danger }: { issue: AccountIssue; danger: boolean }): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  return <div className={cn('flex min-h-9 items-center gap-2 rounded-[10px] py-1 pr-1 pl-3 text-xs',
    danger ? 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]' : 'bg-[var(--color-warning-soft)] text-[var(--color-warning-ink)]')}>
    <button type="button" aria-expanded={expanded} title={issue.text} onClick={() => setExpanded(!expanded)}
      className={cn('min-w-0 flex-1 cursor-pointer text-left', expanded ? '[overflow-wrap:anywhere]' : 'truncate')}>{issue.text}</button>
    {issue.action}
  </div>;
}

export function ChatTypeIcon({ type }: { type: Chat['chat_type'] }): JSX.Element {
  const Icon = { group: Users, private: User, channel: Hash, other: MessageSquare }[type];
  return <Icon size={15} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden />;
}

/** profileOptions 返回带颜色点的配置文件选项。 */
export function profileOptions(profiles: Profile[], defaultName: string): SelectOption[] {
  return profiles.map(profile => ({
    value: profile.id,
    label: <span className="inline-flex max-w-full items-center gap-1.5">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: profileColorToken(profile.color).dot }} aria-hidden />
      <span className="truncate">{profileLabel(profile, defaultName)}</span>
    </span>,
  }));
}

/** useAssignProfile 执行一次指派并重新读取指派结果，失败时提示原因。 */
export function useAssignProfile(): (assign: () => Promise<void>) => Promise<void> {
  const client = useQueryClient();
  return async assign => {
    try { await assign(); } catch (error) { toast.error(error); }
    await client.invalidateQueries({ queryKey: ['profile-assignments'] });
  };
}

interface AccountCardProps {
  readonly instance: AdapterInstance;
  /** 尚未读到时为 undefined。 */
  readonly directory?: AccountDirectory;
  readonly directoryIssue: AccountIssue | null;
  readonly issue: AccountIssue | null;
  readonly pending: boolean;
  readonly onPower: (on: boolean) => void;
  readonly onConnection: () => void;
  readonly onSessions: () => void;
  readonly onDelete: () => void;
}

/** AccountCard 显示一个账号的状态、最近会话或报错、配置文件与会话数。 */
export function AccountCard({ instance, directory, directoryIssue, issue, pending, onPower, onConnection, onSessions, onDelete }: AccountCardProps): JSX.Element {
  const ui = useUI();
  const { locale } = useUISettings();
  const assign = useAssignProfile();
  const { instance_id: id } = instance;
  const sessions = directory && accountSessions(directory.chats, directory.assignments, id);
  const latest = sessions?.find(session => session.last_active_at);

  return <AccountCardFrame onClick={onConnection}>
    <header className="flex items-center gap-3">
      <AccountAvatar instance={instance} size={40} />
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-1.5 text-base font-semibold">
          <span className="truncate" title={id}>{id}</span>
          {instance.default && <span role="img" aria-label={ui.defaultAccount} title={ui.defaultAccount} className="shrink-0 text-[var(--color-ink-muted)]"><Star size={13} aria-hidden /></span>}
        </h3>
        <AccountStatus instance={instance} />
      </div>
      <Switch size="sm" checked={instance.state !== 'stopped'} pending={pending} disabled={!adapterReady(instance)} onCheckedChange={onPower} aria-label={`${id} ${ui.actionStart}`} />
      <Menu trigger={<Button size="sm" variant="ghost" iconOnly aria-label={`${id} ${ui.actions}`}><MoreHorizontal size={16} /></Button>}>
        <MenuItem icon={<Settings2 size={16} />} onSelect={onConnection}>{ui.connectionSettings}</MenuItem>
        <MenuSeparator />
        <MenuItem icon={<Trash2 size={16} />} tone="danger" onSelect={onDelete}>{ui.actionDelete}</MenuItem>
      </Menu>
    </header>
    {issue ? <AccountIssueLine issue={issue} danger={adapterReady(instance) && instance.state === 'failed'} />
      : !directoryIssue && <p className="flex min-h-9 items-center gap-2 text-xs text-[var(--color-ink-muted)]">
        {!sessions ? <Skeleton height={14} width="60%" /> : latest ? <>
          <ChatTypeIcon type={latest.chat_type} />
          <span className="min-w-0 flex-1 truncate" title={latest.session}>{latest.title || latest.session}</span>
          <time className="shrink-0" dateTime={latest.last_active_at}>{relativeTime(latest.last_active_at, locale)}</time>
        </> : ui.noAccountChatsHint}
      </p>}
    {directoryIssue ? <AccountIssueLine issue={directoryIssue} danger /> : <footer className="mt-auto flex min-h-8 items-center justify-between gap-3">
      {directory && sessions ? <>
        <span className="flex min-w-0 items-center gap-2 text-xs text-[var(--color-ink-muted)]">
          <span className="shrink-0">{ui.configProfile}</span>
          <Select size="sm" className="w-32 min-w-0" aria-label={`${id} ${ui.configProfile}`} value={accountProfile(directory.assignments, id)} options={profileOptions(directory.profiles, ui.defaultProfile)}
            onValueChange={profile => void assign(() => assignInstanceProfile(id, profile === 'default' ? null : profile))} />
        </span>
        <button type="button" onClick={onSessions} className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 text-sm font-medium text-[var(--color-accent-strong)] hover:underline">
          {ui.sessionCount.replace('{count}', String(sessions.length))}<ChevronRight size={14} aria-hidden />
        </button>
      </> : <Skeleton height={14} width="45%" />}
    </footer>}
  </AccountCardFrame>;
}

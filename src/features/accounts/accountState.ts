import type { Chat } from '@/api/conversations';
import type { AdapterInstance } from '@/api/instances';
import type { ProfileAssignments } from '@/api/profiles';

/** 账号下的一个会话；只被指派过配置文件、还没聊过的会话没有名称和活跃时间。 */
export type AccountSession = Pick<Chat, 'session' | 'title' | 'chat_type' | 'last_active_at'>;

/** unknownSession 表示聊天目录里没有记录的会话。 */
export function unknownSession(session: string): AccountSession {
  return { session, title: '', chat_type: 'other', last_active_at: '' };
}

/** accountSessions 先按最近活跃列出聊过的会话，再补上只在指派记录里出现的会话。 */
export function accountSessions(chats: Chat[], assignments: ProfileAssignments, instanceID: string): AccountSession[] {
  const recent = chats.filter(chat => chat.instance_id === instanceID);
  const known = new Set(recent.map(chat => chat.session));
  return [...recent, ...assignments.sessions
    .filter(item => item.session.startsWith(`${instanceID}:`) && !known.has(item.session))
    .map(item => unknownSession(item.session))];
}

/** adapterReady 返回账号所属适配器组件是否已安装并启用。 */
export function adapterReady({ package_state }: AdapterInstance): boolean {
  return package_state !== 'disabled' && package_state !== 'not_installed';
}

/** accountProfile 返回账号使用的配置文件，没有指定时为默认配置文件。 */
export function accountProfile(assignments: ProfileAssignments, instanceID: string): string {
  return Object.hasOwn(assignments.instances, instanceID) ? assignments.instances[instanceID] : 'default';
}

/** chatProfile 按会话指定、实例缺省、默认配置文件的顺序解析。 */
export function chatProfile(assignments: ProfileAssignments, chat: Chat): string {
  return assignments.sessions.find(item => item.session === chat.session)?.profile
    ?? accountProfile(assignments, chat.instance_id);
}

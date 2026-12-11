import type { Chat } from '../../api/conversations';
import type { ProfileAssignments } from '../../api/profiles';

/** accountChats 只使用聊天目录实际记录的账号归属，保留最近活跃顺序。 */
export function accountChats(chats: Chat[], instanceID: string): Chat[] {
  return chats.filter(chat => chat.instance_id === instanceID);
}

/** chatProfile 按会话指定、实例缺省、默认配置文件的顺序解析。 */
export function chatProfile(assignments: ProfileAssignments, chat: Chat): string {
  return assignments.sessions.find(item => item.session === chat.session)?.profile
    ?? (Object.hasOwn(assignments.instances, chat.instance_id) ? assignments.instances[chat.instance_id] : 'default');
}

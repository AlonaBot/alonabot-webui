import {
  clearPluginConversation,
  deleteAgentChatMemory,
  deleteChat,
  type Chat,
  type ConversationRecord,
} from '@/api/conversations';
import type { ProfileAssignments } from '@/api/profiles';
import { accountProfile } from '@/features/accounts/accountState';

export interface ConversationRow {
  key: string;
  session?: string;
  memoryScope?: string;
  title: string;
  type?: Chat['chat_type'];
  instance: string;
  profile: string;
  entries: number;
  records: string[];
  active: string;
}

// SID 和 Agent 的存储键使用相同的 %25、%23 转义，保留编码后的 ID 和话题。
function agentScope(session: string, platform: string): string | undefined {
  const sid = /^([^:]+):([^:]+):(.+)$/s.exec(session);
  if (!sid) return undefined;
  const [, instance, type, address] = sid;
  let chat = address;
  if (platform === 'qq' && type === 'private') {
    if (!address.startsWith('dm:')) chat = 'c2c:' + address;
  } else if (platform !== 'telegram') {
    chat = type + ':' + address;
  }
  return `${platform}:${chat}@${instance}`;
}

interface AgentHistoryScope {
  platform: string;
  instance: string;
  memory: string;
}

// 聊天 ID 和用户 ID 均可含 @。有多个合法切分时，只保留原历史键供单独清理。
function agentHistoryScope(key: string): AgentHistoryScope | undefined {
  const platform = /^([a-z][a-z0-9_-]*):/.exec(key)?.[1];
  if (!platform) return undefined;
  let scope: AgentHistoryScope | undefined;
  for (const delimiter of key.matchAll(/@([A-Za-z0-9_-]+)(?=@|$)/g)) {
    const at = delimiter.index;
    if (at === undefined || at <= platform.length + 1) continue;
    const end = at + delimiter[0].length;
    const member = key.slice(end);
    const memberPrefix = '@' + platform + ':';
    if (member && (!member.startsWith(memberPrefix) || member.length === memberPrefix.length)) continue;
    if (scope) return undefined;
    scope = { platform, instance: delimiter[1], memory: key.slice(0, end) };
  }
  return scope;
}

/** conversationRows 按完整作用域关联会话，保留没有独立目录条目的话题历史。 */
export function conversationRows(
  chats: readonly Chat[],
  assignments: ProfileAssignments,
  records: readonly ConversationRecord[],
): ConversationRow[] {
  const assigned = new Map(assignments.sessions.map(entry => [entry.session, entry.profile]));
  const directoryScopes = new Map<string, ConversationRow | null>();
  const directory = chats.map(chat => {
    const scope = agentScope(chat.session, chat.adapter_id);
    const row: ConversationRow = {
      key: chat.session,
      session: chat.session,
      memoryScope: scope,
      title: chat.title || chat.session,
      type: chat.chat_type,
      instance: chat.instance_id,
      profile: assigned.get(chat.session) ?? accountProfile(assignments, chat.instance_id),
      entries: 0,
      records: [],
      active: chat.last_active_at,
    };
    if (scope) directoryScopes.set(scope, directoryScopes.has(scope) ? null : row);
    return row;
  });
  for (const row of directory) {
    if (row.memoryScope && directoryScopes.get(row.memoryScope) === null) row.memoryScope = undefined;
  }

  // Telegram 的旧键省略会话类型，多个指派冲突时显示账号的配置文件。
  const historyProfiles = new Map<string, Map<string, string | null>>();
  const historyProfile = ({ platform, instance, memory }: AgentHistoryScope): string => {
    let profiles = historyProfiles.get(platform);
    if (!profiles) {
      profiles = new Map();
      for (const [session, profile] of assigned) {
        const scope = agentScope(session, platform);
        if (!scope) continue;
        const previous = profiles.get(scope);
        profiles.set(scope, previous === undefined || previous === profile ? profile : null);
      }
      historyProfiles.set(platform, profiles);
    }
    return profiles.get(memory) ?? accountProfile(assignments, instance);
  };

  const standalone: ConversationRow[] = [];
  for (const record of records) {
    const scope = agentHistoryScope(record.key);
    const row = scope && directoryScopes.get(scope.memory);
    if (row) {
      row.entries += record.entries;
      row.records.push(record.key);
      if (record.updated_at > row.active) row.active = record.updated_at;
      continue;
    }
    standalone.push({
      key: record.key,
      memoryScope: scope?.memory,
      title: record.key,
      instance: scope?.instance ?? '',
      profile: scope ? historyProfile(scope) : 'default',
      entries: record.entries,
      records: [record.key],
      active: record.updated_at,
    });
  }
  return [...directory, ...standalone].sort((a, b) => b.active.localeCompare(a.active));
}

/** removeConversation 清理原历史键和选定的笔记作用域，最后按 SID 删除目录条目。 */
export async function removeConversation(row: ConversationRow, agentID: string | undefined, clearMemory: boolean): Promise<void> {
  if (agentID) {
    for (const key of row.records) await clearPluginConversation(agentID, key);
    if (clearMemory && row.memoryScope) {
      await deleteAgentChatMemory(agentID, row.memoryScope, row.instance);
    }
  }
  if (row.session) await deleteChat(row.session);
}

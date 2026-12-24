// 会话列表与插件会话记录。
import { AdminAPIError, jsonBody, request } from './client';

export interface Chat {
  session: string;
  title: string;
  chat_type: 'private' | 'group' | 'channel' | 'other';
  adapter_id: string;
  instance_id: string;
  last_active_at: string;
}

/** listChats 读取完整聊天目录，再按实例归组，避免把单页或 Adapter 总数当成账号会话数。 */
export async function listChats(): Promise<Chat[]> {
  const chats: Chat[] = [];
  let total: number;
  do {
    const page = await request<{ chats: Chat[]; total: number }>(`/api/v3/chats?offset=${chats.length}&limit=50`);
    chats.push(...page.chats);
    total = page.total;
  } while (chats.length < total);
  return chats;
}

export interface ConversationRecord {
  key: string;
  entries: number;
  updated_at: string;
}

export async function listPluginConversations(id: string): Promise<ConversationRecord[]> {
  return request<ConversationRecord[]>(
    `/api/v3/plugins/${encodeURIComponent(id)}/conversations`,
  );
}

/** clearPluginConversation 优先由 Agent 清除，它会停掉正在生成的回复并删除图片；Agent 未运行或没有此接口时只清除 Core 条目。 */
export async function clearPluginConversation(id: string, key: string): Promise<void> {
  try {
    await request<unknown>(`/plugins/${encodeURIComponent(id)}/pages/api/conversation?${new URLSearchParams({ key })}`, { method: 'DELETE' });
    return;
  } catch (error) {
    if (!(error instanceof AdminAPIError) || (error.status !== 404 && error.status !== 503)) throw error;
  }
  await request<void>(
    `/api/v3/plugins/${encodeURIComponent(id)}/conversations/${encodeURIComponent(key)}`,
    {
      method: 'DELETE',
    },
  );
}

/** deleteChat 删除 Core 聊天目录条目及该会话的单独 Profile 绑定。 */
export async function deleteChat(session: string): Promise<void> {
  const params = new URLSearchParams({ session });
  await request<void>(`/api/v3/chats?${params}`, { method: 'DELETE' });
}

/** deleteAgentChatMemory 清除指定会话在 Agent 中的会话笔记（memory_record）。 */
export async function deleteAgentChatMemory(agentID: string, scope: string, instance: string): Promise<void> {
  await request<void>(
    `/plugins/${encodeURIComponent(agentID)}/pages/api/memory`,
    jsonBody({ target: 'memory', scope, instance }, 'DELETE'),
  );
}

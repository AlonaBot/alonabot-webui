// Core 后台任务（源码构建等长时间管理操作）。
import { AdminAPIError, request } from './client';

export type Task<T = unknown> = {
  id: string;
  action: string;
  status: 'running' | 'succeeded' | 'failed';
  created_at: string;
  finished_at?: string;
  log?: string;
  result?: T;
  http_status?: number;
  error?: { code?: string; safe_message?: string; affected?: string[] };
};

export function getTask<T>(id: string, signal?: AbortSignal): Promise<Task<T>> {
  return request<Task<T>>(`/api/v1/tasks/${encodeURIComponent(id)}`, { signal });
}

/** cancelTask 请求 Core 取消正在运行的后台任务。 */
export function cancelTask(id: string): Promise<void> {
  return request<void>(`/api/v1/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** TaskResultUnknown 保留查询失败的原因，任务可能仍在 Core 中运行。 */
export class TaskResultUnknown extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

const pollInterval = 1000;

/** waitTask 查询到终态后返回结果或抛出任务错误，取消请求失败时继续跟踪原任务。 */
export async function waitTask<T>(
  id: string,
  onLog?: (log: string) => void,
  signal?: AbortSignal,
  onCancelError?: (error: unknown) => void,
): Promise<T> {
  let cancelRequested = false;
  for (;;) {
    let task: Task<T>;
    try {
      task = await getTask<T>(id);
    } catch (error) {
      throw new TaskResultUnknown(error);
    }
    if (task.log !== undefined) onLog?.(task.log);
    if (task.status === 'succeeded') return task.result as T;
    if (task.status === 'failed') {
      const error = task.error ?? {};
      const failure = new AdminAPIError(task.http_status ?? 500, error.safe_message ?? 'task failed', error.code, error.affected);
      failure.result = task.result;
      throw failure;
    }
    // DELETE 也会移除已结束的记录，先读状态，取消后继续用独立请求核实结果。
    if (signal?.aborted && !cancelRequested) {
      cancelRequested = true;
      try {
        await cancelTask(id);
      } catch (error) {
        if (!onCancelError) throw error;
        onCancelError(error);
      }
      continue;
    }
    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }
}

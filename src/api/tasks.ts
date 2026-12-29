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

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 每秒查询一次任务直到结束，期间把完整日志交给 onLog。失败时抛出与同步接口相同形状的
 * AdminAPIError（含 409 的 affected），调用方可以沿用同一套确认流程；收到中止信号时
 * 同步请求 Core 取消该后台任务。
 */
export async function waitTask<T>(id: string, onLog?: (log: string) => void, signal?: AbortSignal): Promise<T> {
  let cancelRequested = false;
  const triggerCancel = (): void => {
    if (cancelRequested) return;
    cancelRequested = true;
    void cancelTask(id).catch(() => {});
  };
  if (signal) {
    if (signal.aborted) {
      triggerCancel();
      throw createAbortError();
    }
    signal.addEventListener('abort', triggerCancel, { once: true });
  }
  try {
    for (;;) {
      if (signal?.aborted) throw createAbortError();
      const task = await getTask<T>(id, signal);
      if (task.log !== undefined) onLog?.(task.log);
      if (task.status === 'succeeded') return task.result as T;
      if (task.status === 'failed') {
        const error = task.error ?? {};
        throw new AdminAPIError(task.http_status ?? 500, error.safe_message ?? 'task failed', error.code, error.affected);
      }
      await sleepWithAbort(1000, signal);
    }
  } finally {
    signal?.removeEventListener('abort', triggerCancel);
  }
}

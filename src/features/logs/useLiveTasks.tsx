import { useMutation, useMutationState, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState, type JSX } from 'react';
import { AdminAPIError } from '../../api/client';
import {
  cancelLiveTask, decideConfirmation, getLiveTasks, isConfirmationGone,
  type ConfirmationDecisionResponse, type LiveTasksResponse,
} from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { ConfirmDialog } from '../../ui/Dialog';
import { toast } from '../../ui/toast';
import { liveResult, type LiveOperation } from './liveTasksFormat';

const tasksKey = ['live-tasks'];
const mutationKey = ['live-task-action'];
const pollInterval = 3000;
export const detailStyle = 'whitespace-pre-wrap rounded-lg bg-[var(--color-surface-2)] p-3 font-mono text-xs [overflow-wrap:anywhere]';

export interface LiveAction {
  readonly choice: 'cancel' | ConfirmationDecisionResponse['decision'];
  readonly id: string;
  readonly target: string;
  readonly detail: string;
}

export interface LiveTasks {
  readonly query: UseQueryResult<LiveTasksResponse>;
  /** 最近一次成功读取的快照；读取失败时为空，避免对过期任务操作。 */
  readonly data: LiveTasksResponse | undefined;
  readonly auto: boolean;
  readonly setAuto: (auto: boolean) => void;
  readonly labels: Record<LiveAction['choice'], string>;
  readonly isActing: (action: Pick<LiveAction, 'choice' | 'id'>) => boolean;
  /** 打开二次确认框，确认后才提交。 */
  readonly request: (action: LiveAction) => void;
  readonly dialog: JSX.Element | null;
}

function actionKey({ choice, id }: Pick<LiveAction, 'choice' | 'id'>): string {
  return choice === 'cancel' ? `cancel:${id}` : `confirm:${id}`;
}

/** useReturnFocus 在弹层关闭后把焦点还给打开它的控件；返回的函数须在打开前调用。 */
export function useReturnFocus(open: boolean): () => void {
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    // Radix 只会还给 Dialog.Trigger，这些弹层由状态控制，没有 Trigger。
    if (!open && opener.current instanceof HTMLElement) opener.current.focus();
  }, [open]);
  return () => { opener.current = document.activeElement; };
}

/**
 * useLiveTasks 轮询实时任务并提供取消与确认操作。
 *
 * 每个使用者都会各自计时，因此整个调用视图只调用一次，再把结果传给列表、详情和面板。
 */
export function useLiveTasks(onRecord: (entry: LiveOperation) => void): LiveTasks {
  const ui = useUI();
  const client = useQueryClient();
  const [auto, setAuto] = useState(true);
  const [action, setAction] = useState<LiveAction | null>(null);
  const rememberFocus = useReturnFocus(action !== null);
  const labels = { allow: ui.liveAllow, deny: ui.liveDeny, cancel: ui.liveCancel };
  const actingKeys = new Set(useMutationState({
    filters: { mutationKey, exact: true, status: 'pending' },
    select: mutation => actionKey(mutation.state.variables as LiveAction),
  }));
  const query = useQuery({
    queryKey: tasksKey, queryFn: ({ signal }) => getLiveTasks(signal), staleTime: 0,
    refetchInterval: auto ? pollInterval : false, refetchOnWindowFocus: auto,
    // 任务接口无权访问时只影响任务入口，调用记录仍可查看。
    throwOnError: false,
  });
  const mutation = useMutation({
    mutationKey,
    meta: { toast: false },
    mutationFn: async ({ choice, id }: LiveAction) => choice === 'cancel' ? cancelLiveTask(id) : decideConfirmation(id, choice),
    onSuccess: (result, { target, choice }) => {
      onRecord({ target, result });
      toast.success(`${result.operator} · ${labels[choice]} · ${liveResult(result.status, ui)}`, target);
    },
    onError: (error, { choice }) => {
      let title = ui.liveFailed;
      if (choice !== 'cancel' && isConfirmationGone(error)) title = ui.liveGone;
      if (choice === 'cancel' && error instanceof AdminAPIError) {
        if (error.status === 404) title = ui.liveEnded;
        if (error.status === 503) title = ui.liveUnsupported;
      }
      toast.error(error, title);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: tasksKey });
    },
  });
  const isActing: LiveTasks['isActing'] = target => actingKeys.has(actionKey(target));
  return {
    query, data: query.isError ? undefined : query.data, auto, setAuto, labels, isActing,
    request: next => {
      rememberFocus();
      setAction(next);
    },
    dialog: action && <ConfirmDialog open title={labels[action.choice]} confirmLabel={labels[action.choice]}
      tone={action.choice === 'allow' ? 'default' : 'danger'} pending={isActing(action)}
      onOpenChange={open => { if (!open) setAction(null); }} onConfirm={() => {
        setAction(null);
        mutation.mutate(action);
      }}>
      <p className="mb-2 font-mono [overflow-wrap:anywhere]">{action.target}{action.choice !== 'cancel' && ` (${action.id})`}</p>
      <pre className={detailStyle}>{action.detail}</pre>
    </ConfirmDialog>,
  };
}

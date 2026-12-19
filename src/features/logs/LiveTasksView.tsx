import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState, type JSX } from 'react';
import { AdminAPIError } from '../../api/client';
import {
  cancelLiveTask, decideConfirmation, getLiveTasks, isConfirmationGone,
  type LiveTask, type PendingConfirmation, type ConfirmationDecisionResponse,
} from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/Dialog';
import { EmptyState, LoadingRows } from '../../ui/EmptyState';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/toast';
import { liveDuration, liveStage, type LiveOperation } from './liveTasksFormat';
import { normalizeTraceId } from './traceFormat';
import { bucketTime } from './usageFormat';

const tasksKey = ['live-tasks'];
const mutationKey = ['live-task-action'];
const pollInterval = 3000;
const panel = 'rounded-[var(--radius-lg)] border border-[var(--color-line)] bg-[var(--color-surface)]';
const muted = 'text-xs text-[var(--color-ink-muted)]';
const badge = 'rounded-full px-2 py-1 text-xs font-medium';
const detailStyle = 'whitespace-pre-wrap rounded-lg bg-[var(--color-surface-2)] p-3 font-mono text-xs [overflow-wrap:anywhere]';

interface LiveTasksProps {
  readonly onTrace?: (id: string) => void;
  readonly operations: readonly LiveOperation[];
  readonly onRecord: (entry: LiveOperation) => void;
}

interface Action {
  readonly choice: 'cancel' | ConfirmationDecisionResponse['decision'];
  readonly id: string;
  readonly target: string;
  readonly detail: string;
}

function actionKey({ choice, id }: Action): string {
  return choice === 'cancel' ? `cancel:${id}` : `confirm:${id}`;
}

function Source({ source, onTrace }: Pick<LiveTasksProps, 'onTrace'> & { source: LiveTask | PendingConfirmation }): JSX.Element {
  const ui = useUI();
  const trace = normalizeTraceId(source.trace_id);
  const fields = [[ui.usagePlugin, source.plugin_id], [ui.profile, source.profile_id], [ui.usageInstance, source.instance_id],
    [ui.usageChat, source.chat_id], [ui.usageUser, source.user_id]];
  return <div className={cn(muted, 'flex flex-wrap items-center gap-x-5 gap-y-2')}>
    <dl className="flex flex-wrap gap-x-4 gap-y-1">
      {fields.map(([label, value]) => <div key={label}>
        <dt className="inline">{label} </dt><dd className="inline font-mono text-[var(--color-ink)]">{value || '—'}</dd>
      </div>)}
    </dl>
    {trace && onTrace ? <button type="button" className="text-left text-[var(--color-accent-strong)] hover:underline"
      onClick={() => onTrace(trace)}>{ui.liveTrace} · <code>{trace}</code></button> : <code>{source.trace_id}</code>}
  </div>;
}

export function LiveTasksView({ onTrace, operations, onRecord }: LiveTasksProps): JSX.Element {
  const ui = useUI();
  const [auto, setAuto] = useState(true);
  const [action, setAction] = useState<Action | null>(null);
  const labels = { allow: ui.liveAllow, deny: ui.liveDeny, cancel: ui.liveCancel };
  const statusLabel = (status: string): string => {
    switch (status) {
      case 'allowed': return ui.liveAllowed;
      case 'denied': return ui.liveDenied;
      case 'canceled': return ui.liveCanceled;
      default: return status;
    }
  };
  const client = useQueryClient();
  const pendingIds = new Set(useMutationState({
    filters: { mutationKey, exact: true, status: 'pending' },
    select: mutation => actionKey(mutation.state.variables as Action),
  }));
  const query = useQuery({
    queryKey: tasksKey, queryFn: ({ signal }) => getLiveTasks(signal), staleTime: 0,
    refetchInterval: auto ? pollInterval : false, refetchOnWindowFocus: auto,
  });
  const mutation = useMutation({
    mutationKey,
    meta: { toast: false },
    mutationFn: async ({ choice, id }: Action) => choice === 'cancel' ? cancelLiveTask(id) : decideConfirmation(id, choice),
    onSuccess: (result, { target, choice }) => {
      onRecord({ target, result });
      toast.success(`${result.operator} · ${labels[choice]} · ${statusLabel(result.status)}`, target);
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
  const data = query.isError ? undefined : query.data;
  const running = data?.tasks.filter(task => task.status === 'running').length ?? 0;
  return <div className="min-h-0 space-y-3 overflow-y-auto pb-4 text-sm text-[var(--color-ink)] [overflow-wrap:anywhere]">
    <div className={cn(panel, 'flex flex-wrap items-center gap-x-5 gap-y-3 p-4 tabular-nums')}>
      {data && <>
        <span className={cn(badge, data.agent_online ? 'bg-[var(--color-success-soft)]' : 'bg-[var(--color-warning-soft)] text-[var(--color-warning-ink)]')}>
          {data.agent_online ? ui.liveOnline : ui.liveOffline}
        </span>
        <span>{ui.liveRunning} <strong>{running}</strong></span>
        <span>{ui.liveQueued} <strong>{data.tasks.length - running}</strong></span>
        <span>{ui.livePending} <strong>{data.confirmations.length}</strong></span>
      </>}
      <div className="ml-auto flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs"><Switch size="sm" checked={auto} onCheckedChange={setAuto} aria-label={ui.liveAuto} />{ui.liveAuto}</label>
        <Button size="sm" disabled={query.isFetching} icon={<RefreshCw size={14} />} onClick={() => void query.refetch()}>{ui.refresh}</Button>
      </div>
    </div>
    {query.isPending && <LoadingRows height={100} />}
    {query.isError && <EmptyState tone="error" title={ui.liveLoadError} description={query.error.message} />}
    {data && <>
      <section className={panel}>
        <h2 className="p-4 font-semibold">{ui.liveConfirmations} · {data.confirmations.length}</h2>
        {!data.confirmations.length && <p className={cn(muted, 'px-4 pb-4')}>{ui.liveEmpty}</p>}
        {data.confirmations.map(request => <article className="space-y-3 border-t border-[var(--color-line)] p-4" key={request.id}>
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="font-mono font-semibold">{request.tool_name}</h3>
            <span className={cn(badge, 'bg-[var(--color-warning-soft)] text-[var(--color-warning-ink)]')}>{ui.liveWait} {liveDuration(request.started_at_ms, query.dataUpdatedAt)}</span>
            <div className="ml-auto flex gap-2">
              {(['deny', 'allow'] as const).map(choice => <Button key={choice} size="sm" variant={choice === 'allow' ? 'primary' : 'danger'}
                disabled={pendingIds.has(`confirm:${request.id}`)} onClick={() => setAction({ choice, id: request.id, target: request.tool_name, detail: request.detail })}>
                {labels[choice]}
              </Button>)}
            </div>
          </div>
          <pre className={detailStyle}>{request.detail}</pre>
          <Source source={request} onTrace={onTrace} />
        </article>)}
      </section>
      <section className={panel}>
        <h2 className="p-4 font-semibold">{ui.logsModeTasks} · {data.tasks.length}</h2>
        {!data.tasks.length && data.agent_online && <p className={cn(muted, 'px-4 pb-4')}>{ui.liveTasksEmpty}</p>}
        {data.tasks.map(task => {
          const queued = task.status === 'queued';
          const target = [task.target_provider, task.target_model].filter(Boolean).join('/');
          return <article className="space-y-3 border-t border-[var(--color-line)] p-4" key={task.run_id}>
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="font-semibold">{queued ? ui.liveQueued : ui.liveRunning}</h3>
              {queued && <span className={cn(badge, 'bg-[var(--color-surface-2)]')}>{ui.livePosition} {task.queue_position}</span>}
              {task.stage !== task.status && <span className={cn(badge, 'bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]')}>{liveStage(task.stage, ui)}</span>}
              <span className={muted}>{queued ? ui.liveWait : ui.liveElapsed} {liveDuration(task.started_at_ms, query.dataUpdatedAt)}</span>
              <Button className="ml-auto" size="sm" variant="danger" disabled={pendingIds.has(`cancel:${task.run_id}`)}
                onClick={() => setAction({ choice: 'cancel', id: task.run_id, target: task.run_id, detail: task.summary })}>{ui.liveCancel}</Button>
            </div>
            <p><code>{task.run_id}</code> · {ui.sectionModel} <code>{target || '—'} → {task.model || '—'}</code></p>
            {task.summary && <p className="whitespace-pre-wrap">{task.summary}</p>}
            <Source source={task} onTrace={onTrace} />
          </article>;
        })}
      </section>
    </>}
    {operations.length > 0 && <section className={cn(panel, 'space-y-2 p-4')}>
      <h2 className="font-semibold">{ui.liveHistory}</h2>
      <ol className="space-y-2 text-xs">
        {operations.map(({ target, result }) => {
          const id = 'id' in result ? result.id : result.run_id;
          return <li key={`${id}:${result.handled_at_ms}`}>
            <span className={muted}>{bucketTime(result.handled_at_ms)}</span> · <strong>{result.operator}</strong> · {'decision' in result ? labels[result.decision] : ui.liveCancel} · <code>{target}{'id' in result && ` (${id})`}</code> · {statusLabel(result.status)}
          </li>;
        })}
      </ol>
    </section>}
    {action && <ConfirmDialog open title={labels[action.choice]} confirmLabel={labels[action.choice]}
      tone={action.choice === 'allow' ? 'default' : 'danger'} pending={pendingIds.has(actionKey(action))}
      onOpenChange={open => { if (!open) setAction(null); }} onConfirm={() => {
        setAction(null);
        mutation.mutate(action);
      }}>
      <p className="mb-2 font-mono [overflow-wrap:anywhere]">{action.target}{action.choice !== 'cancel' && ` (${action.id})`}</p>
      <pre className={detailStyle}>{action.detail}</pre>
    </ConfirmDialog>}
  </div>;
}

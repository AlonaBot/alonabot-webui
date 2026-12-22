import { ShieldCheck } from 'lucide-react';
import type { JSX } from 'react';
import type { LiveTask, PendingConfirmation } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { liveDuration, liveStage, type LiveCall } from './liveTasksFormat';
import { Payload } from './DetailBlocks';
import type { LiveTasks } from './useLiveTasks';

const muted = 'text-xs text-[var(--color-ink-muted)]';
const badge = 'rounded-full px-2 py-1 text-xs font-medium';

function Source({ source }: { source: LiveTask | PendingConfirmation }): JSX.Element {
  const ui = useUI();
  const fields = [[ui.usageInstance, source.instance_id], [ui.usageChat, source.chat_id], [ui.usageUser, source.user_id]];
  return <dl className={cn(muted, 'flex flex-wrap gap-x-4 gap-y-1')}>
    {fields.map(([label, value]) => value && <div key={label}>
      <dt className="inline">{label} </dt><dd className="inline font-mono text-[var(--color-ink)]">{value}</dd>
    </div>)}
  </dl>;
}

function ConfirmationControls({ request, live }: { request: PendingConfirmation; live: LiveTasks }): JSX.Element {
  return <div className="flex flex-wrap items-center gap-3">
    <h3 className="flex min-w-0 items-center gap-2 font-semibold"><ShieldCheck size={16} aria-hidden="true" className="shrink-0 text-[var(--color-warning-ink)]" />{request.tool_name}</h3>
    <div className="ml-auto flex gap-2">
      {(['deny', 'allow'] as const).map(choice => <Button key={choice} size="sm" variant={choice === 'allow' ? 'primary' : 'danger'}
        disabled={live.isActing({ choice, id: request.id })} onClick={() => live.request({ choice, id: request.id, target: request.tool_name, detail: request.detail })}>
        {live.labels[choice]}
      </Button>)}
    </div>
  </div>;
}

function TaskControls({ task, request, live }: { task: LiveTask; request?: PendingConfirmation; live: LiveTasks }): JSX.Element {
  const ui = useUI();
  const queued = task.status === 'queued';
  const summary = task.summary === task.stage || task.summary === task.status ? liveStage(task.stage, ui) : task.summary;
  const cancel = <Button className="ml-auto" size="sm" variant="ghost" disabled={live.isActing({ choice: 'cancel', id: task.run_id })}
    onClick={() => live.request({ choice: 'cancel', id: task.run_id, target: task.run_id, detail: summary })}>{ui.liveCancel}</Button>;
  if (request) return <div className="flex flex-wrap items-center gap-3 border-t border-[var(--color-line)] pt-3"><Source source={request} />{cancel}</div>;
  return <div className="flex flex-wrap items-center gap-3">
    <h3 className="font-semibold">{queued ? ui.liveQueued : ui.liveRunning}</h3>
    {queued && <span className={cn(badge, 'bg-[var(--color-surface-2)]')}>{ui.livePosition} {task.queue_position}</span>}
    {task.stage !== task.status && <span className={cn(badge, 'bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]')}>{liveStage(task.stage, ui)}</span>}
    <span className={muted}>{queued ? ui.liveWait : ui.liveElapsed} {liveDuration(task.started_at_ms, live.query.dataUpdatedAt)}</span>
    {cancel}
  </div>;
}

export function LiveControls({ call, live }: { call: LiveCall; live: LiveTasks }): JSX.Element {
  const ui = useUI();
  return <section className="space-y-4 rounded-xl border border-[var(--color-line)] p-4">
    {call.confirmations.map(request => <article className="space-y-3" key={request.id}>
      <ConfirmationControls request={request} live={live} />
      {request.detail ? <Payload text={request.detail} /> : <p>{ui.bodyMissing}</p>}
      {!call.tasks.length && <Source source={request} />}
    </article>)}
    {call.tasks.map(task => <article className="space-y-2" key={task.run_id}>
      <TaskControls task={task} request={call.confirmations[0]} live={live} />
      {!call.confirmations.length && <p>{ui.sectionModel} {[task.target_provider, task.target_model].filter(Boolean).join(' / ')}{task.model && task.model !== task.target_model && ` → ${task.model}`}</p>}
      {task.summary && task.summary !== task.stage && task.summary !== task.status && <p className="whitespace-pre-wrap">{task.summary}</p>}
      {!call.confirmations.length && <Source source={task} />}
    </article>)}
  </section>;
}
